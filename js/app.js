/* Battle-Map-Forge: table state, map rendering, input and panels. */
(function (B) {
  'use strict';
  const U = B.util;
  const $ = id => document.getElementById(id);
  const GROUP_KEY = 'bmf.groups', MAX_GROUPS = 40, MAX_GROUP_ITEMS = 200;
  const SAVE_KEY = 'bmf.table.v1', PENDING_KEY = 'bmf.pending', LEFT = 'bmf.left.', LEFT_REV = 'bmf.leftrev.', NAME_KEY = 'bmf.name', DEFAULT_NAME = 'Untitled table', MAX_TABLES = 40;
  const MAX_WALLS = B.io.MAX_WALLS;
  const DISPLAY = /[?&]display=1(&|$)/.test(location.search); // this window is the player display
  const BLOCKERS = { pillar: 1, statue: 1, rock: 1, tree: 1, pine: 1 }; // objects that block sight when first placed
  const FEET = 5, SHAPES = ['ruler', 'circle', 'cone', 'line', 'cube'];
  const HINTS = {
    measure: 'Drag on the map to measure. Each cell is 5 feet. A click clears the measurement.',
    move: 'Drag a token to move it. Drag its corner handle to resize it. Drag empty space to pan.',
    walls: 'Drag from one grid corner to another to draw a wall or a door. In Move mode, click a door to open or close it.',
    erase: 'Click a wall or a door to delete it.'
  };

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { localStorage.setItem(k, v); },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } }
  };

  let S = null;            // the table
  let active = false;      // true while the table screen is showing
  let ver = 0;             // bumped on every table change; caches key off it
  let playerName = (store.get(NAME_KEY) || '').trim() || 'Dungeon Master';
  const ui = { mode: 'move', sel: null, hover: null, hoverWall: null, pv: false, tab: 'notes', psels: [], phover: null,
    get psel() { return this.psels.length ? this.psels[this.psels.length - 1] : null; },
    set psel(id) { this.psels = id ? [id] : []; }, measure: null, shape: 'ruler', wallKind: 'wall',
    build: { tool: 'select', key: null, several: false, snap: true, keep: true, size: 1, box: false } };
  const K = B.kit;
  const view = { x: 0, y: 0, z: 32 };
  let cw = 1, ch = 1, dpr = 1, autoFit = true; // autoFit: refit on resize until the user pans or zooms
  const wrap = $('mapWrap'), canvas = $('map'), ctx = canvas.getContext('2d');
  const rpos = new Map();  // token id -> drawn position, which glides toward the grid position
  const ptrs = new Map();
  let gesture = null;
  let bgImg = null;
  const phone = window.matchMedia('(max-width: 860px)');

  /* The rules a new table uses for built-in monsters: the last choice made in the monster library, else the 2024 set. */
  function defaultRules() { try { return localStorage.getItem('bmf.rules') === '5.1' ? '5.1' : '5.2'; } catch (e) { return '5.2'; } }
  function blank() {
    return { v: 1, id: U.uid(), name: DEFAULT_NAME, cols: 22, rows: 17, tokens: [], walls: [], map: { id: 'dungeon', name: 'Dungeon', src: null }, fog: false, initCurrent: null, initAsc: false, notes: [], ended: false, log: [], tiles: {}, props: [], assets: [], rules: defaultRules() };
  }
  const tok = id => (id && S ? S.tokens.find(t => t.id === id) : null) || null;

  /* ---------- Saving ---------- */
  let saveTimer = 0, saveWarned = false, saveChain = Promise.resolve(), tables = [], writing = 0;
  /* A table nobody has touched is not worth a place in the saved list. */
  const pristine = s => !s.tokens.length && !s.walls.length && !hasDesign(s) && !s.assets.length && !s.notes.length && s.map.id === 'dungeon' && !s.fog && !s.ended && s.cols === 22 && s.rows === 17 && s.name === DEFAULT_NAME;
  const summary = s => ({ id: s.id, name: s.name, updated: Date.now(), tokens: s.tokens.length, cols: s.cols, rows: s.rows, map: s.map.id });
  function save() { if (!S || DISPLAY) return; clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 200); }
  /* Writes run one after another, so an older copy never lands on top of a newer one. */
  function saveNow() {
    clearTimeout(saveTimer); saveTimer = 0;
    if (!S || DISPLAY) return saveChain;
    const s = S, n = ++saveSeq;
    writing++;
    saveChain = saveChain.then(() => stale ? SKIPPED : pristine(s) ? B.db.remove(s.id) : B.db.save(summary(s), s)).then(r => {
      if (r === SKIPPED) return;
      saveWarned = false;
      /* Only a save that began after the leave-time copy was written holds everything in it. */
      if (leftSeq.get(s.id) < n) { leftSeq.delete(s.id); store.del(LEFT + s.id + PAGE); store.del(LEFT_REV + s.id + PAGE); }
    }, e => {
      if (e && e.code === 'conflict') { if (!stale) { stale = true; conflict(s); } return; }
      if (!saveWarned) { saveWarned = true; toast(B.net.on ? 'The server did not save the table. Export a scene file to keep it.' : 'This device is out of storage, so the table was not saved. Export a scene file to keep it.', true); }
    }).then(() => { writing--; });
    return saveChain;
  }
  /* The server refused a save because another device saved this table after this one opened it. The dungeon master picks which copy stays. */
  let stale = false, saveSeq = 0;
  const SKIPPED = {}, PAGE = '.' + U.uid(), leftSeq = new Map(); // leftSeq: for each table, the point in the order of saves at which its leave-time copy was written
  const HERE = B.net.on ? 'The server' : 'This device', WHERE = B.net.on ? 'on the server' : 'on this device';
  async function conflict(s) {
    const keep = await ask('"' + s.name + '" was saved from another device after this one opened it. Keep the copy on this device and replace the other one?', 'Keep this copy');
    if (S !== s) return;
    if (!keep) return toast('Changes made here are no longer saved. Open the table again from the start screen to get the other copy.', true);
    try { await B.db.save(summary(s), s, true); stale = false; toast('This copy replaced the other one'); }
    catch (e) { toast('The server did not save the table. Export a scene file to keep it.', true); }
  }
  /* A page that is closing may not finish a write. A copy in localStorage covers that, and the next visit moves it into the saved list.
     Each page load writes under its own key, so it never replaces or clears a copy that an earlier visit left and could not store. */
  function saveOnLeave() {
    if (!S || stale || !(saveTimer || writing)) return;
    try { if (!pristine(S)) { store.set(LEFT + S.id + PAGE, JSON.stringify(S)); store.set(LEFT_REV + S.id + PAGE, JSON.stringify({ rev: B.db.rev(S.id), at: Date.now() })); leftSeq.set(S.id, ++saveSeq); } } catch (e) { /* too large for localStorage: the database write still runs */ }
    saveNow();
  }
  /* Turns stored data into a valid table, or null when it is not one. */
  function normalise(o) {
    try {
      if (!o || !Array.isArray(o.tokens) || !Array.isArray(o.walls)) return null;
      const b = blank(), cols = U.int(o.cols, B.io.MIN_SIDE, B.io.MAX_SIDE, 22), rows = U.int(o.rows, B.io.MIN_SIDE, B.io.MAX_SIDE, 17);
      return Object.assign(b, o, {
        id: typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id) ? o.id : b.id,
        name: (typeof o.name === 'string' && o.name.trim().slice(0, 40)) || DEFAULT_NAME,
        cols, rows, tokens: o.tokens.map(t => U.token(t, cols, rows)),
        map: o.map && o.map.id ? o.map : b.map,
        rules: o.rules === '5.1' || o.rules === '5.2' ? o.rules : b.rules,
        notes: Array.isArray(o.notes) ? o.notes : [], log: Array.isArray(o.log) ? o.log : []
      }, K.clean(o, cols, rows));
    } catch (e) { return null; }
  }
  /* Moves the single table of earlier versions into the saved list. */
  async function migrate() {
    let left = [];
    try { left = Object.keys(localStorage).filter(k => k.indexOf(LEFT) === 0); } catch (e) { /* storage unavailable */ }
    const now = left.length ? await B.db.list().catch(() => []) : [], stored = new Set(); // stored: tables a copy went into during this pass
    for (const key of [SAVE_KEY, PENDING_KEY].concat(left)) {
      const old = store.get(key), revKey = key.indexOf(LEFT) === 0 ? LEFT_REV + key.slice(LEFT.length) : null;
      if (!old) continue;
      let s = null;
      try { s = normalise(JSON.parse(old)); } catch (e) { /* unreadable save */ }
      try {
        if (s && !pristine(s)) {
          if (key === SAVE_KEY && s.name === DEFAULT_NAME) s.name = 'My table';
          let made = {};
          try { made = (revKey && JSON.parse(store.get(revKey))) || {}; } catch (e) { /* no record of when the copy was made */ }
          if (key !== SAVE_KEY) B.db.setRev(s.id, made.rev); // the revision this copy was made from, when it is known
          try {
            /* A table saved after the copy was made is newer than the copy, in the browser's own store as well as on a server. */
            /* Two copies of one table can wait at once. The first is stored and the second becomes a table of its own. */
            if (revKey && (stored.has(s.id) || now.some(m => m.id === s.id && (m.updated || 0) > U.num(made.at, 0)))) throw Object.assign(new Error('the saved table is newer'), { code: 'conflict' });
            await B.db.save(summary(s), s);
            stored.add(s.id);
          } catch (e) {
            if (e.code !== 'conflict') throw e;
            /* The saved table moved on. When it already holds these exact edits the copy is spent. Otherwise it becomes a table of its own, so neither side is lost. */
            const cur = await B.db.load(s.id);
            if (JSON.stringify(cur) !== old) { s.id = U.uid(); s.name = s.name.slice(0, 28) + ' (recovered)'; await B.db.add(summary(s), s); }
          }
        }
        store.del(key); if (revKey) store.del(revKey);
      } catch (e) { /* the copy stays where it is, and the next visit tries again */ }
    }
  }
  function changed() { ver++; save(); requestRender(); queueDisplay(); }

  /* ---------- Player display: a second window on this device, fed by window messages ---------- */
  let disp = null, dispSent = null, dispTimer = 0;
  const displayOpen = () => !!disp && !disp.closed;
  function syncDisplayBtn() { $('btnDisplay').setAttribute('aria-pressed', String(displayOpen())); }
  function queueDisplay() { if (DISPLAY) return; if (displayOpen() && !dispTimer) dispTimer = setTimeout(pushDisplay, 40); queueNet(); }
  /* What players may see, as one message. sent remembers which images the receiver already holds. */
  function displayMsg(sent) {
    const msg = { bmf: 'state', table: S.id, measure: ui.measure, S: { cols: S.cols, rows: S.rows, walls: S.walls, fog: S.fog, initCurrent: S.initCurrent, initAsc: S.initAsc, tiles: S.tiles, props: S.props,
      tokens: S.tokens.map(t => Object.assign({}, t, { hp: 0, sb: '' })), map: { id: S.map.id } } };
    if (sent.src !== S.map.src) { msg.src = S.map.src || null; sent.src = S.map.src; }
    const rkey = B.media.revealKey();
    if (sent.reveal !== rkey) { msg.reveal = B.media.reveal(); sent.reveal = rkey; } // the picture shown over the map, sent when it changes
    const akey = S.assets.map(a => a.id).join();
    if (sent.akey !== akey) { msg.assets = S.assets; sent.akey = akey; }
    return msg;
  }
  /* With a server behind the page, the same picture goes there too, so a display on another device can follow it. */
  let netSent = null, netTimer = 0, netBusy = false, netAgain = false, netTable = '';
  function queueNet() { if (!DISPLAY && B.net.on && B.net.info && B.net.info.authed && !netTimer) netTimer = setTimeout(pushNet, 150); }
  async function pushNet() {
    netTimer = 0;
    if (netBusy) { netAgain = true; return; }
    netBusy = true;
    try {
      let msg;
      if (!S || !active) { netSent = null; msg = { bmf: 'idle', table: netTable }; }
      else { netTable = S.id; msg = displayMsg(netSent || (netSent = { src: undefined, akey: null })); }
      const r = await B.net.api('display', { method: 'PUT', body: msg });
      if (r && r.resend) { netSent = null; netAgain = true; } // the server restarted and needs the images again
      if (r && 'reveal' in r) B.media.confirm(r.reveal);
    } catch (e) { netSent = null; } // the next change sends a full picture
    netBusy = false;
    if (netAgain) { netAgain = false; queueNet(); }
  }
  /* Sends what players may see. Notes, the log and hit points stay in this window. Large images go only when they change. */
  function pushDisplay(full) {
    clearTimeout(dispTimer); dispTimer = 0;
    if (!displayOpen()) return syncDisplayBtn();
    try {
      if (!S || !active) { dispSent = null; disp.postMessage({ bmf: 'idle' }, '*'); return; }
      if (full === true || !dispSent) dispSent = { src: undefined, akey: null };
      disp.postMessage(displayMsg(dispSent), '*');
    } catch (e) { /* the display window went away */ }
  }
  function toggleDisplay() {
    if (displayOpen()) { try { disp.close(); } catch (e) { /* already closed */ } disp = null; syncDisplayBtn(); toast('Player display closed'); return; }
    disp = window.open(location.href.split(/[?#]/)[0] + '?display=1', 'bmfDisplay', 'popup,width=1280,height=760');
    dispSent = null;
    if (!disp) { toast('The browser blocked the new window. Allow pop-ups for this page, then try again.', true); return; }
    syncDisplayBtn(); toast('Player display opened. Move it to the second screen and press F11 there.');
  }
  function cleanMeasure(m) {
    if (!m || typeof m !== 'object' || SHAPES.indexOf(m.shape) < 0) return null;
    const v = [m.x1, m.y1, m.x2, m.y2].map(n => U.num(n, NaN));
    return v.some(n => !Number.isFinite(n) || Math.abs(n) > 1000) ? null : { shape: m.shape, x1: v[0], y1: v[1], x2: v[2], y2: v[3] };
  }
  function startDisplay() {
    const hint = $('displayHint'), WAIT = 'Waiting for the dungeon master to open a table.', keep = { src: null, assets: [] };
    let hideTimer = 0;
    document.title = 'Battle-Map-Forge player display';
    $('lobby').hidden = true; $('table').hidden = false;
    hint.textContent = WAIT; hint.hidden = false;
    window.addEventListener('message', e => { if (window.opener && e.source === window.opener) apply(e.data); });
    /* Opened on another device there is no table window to listen to, so the picture comes from the server. */
    if (B.net.on && !window.opener) {
      const k = (/[?&]k=([\w-]+)/.exec(location.search) || [])[1];
      const feed = new EventSource('api/display/events' + (k ? '?k=' + k : ''));
      feed.onmessage = e => { try { apply(JSON.parse(e.data)); } catch (err) { /* not a display message */ } };
      feed.onerror = () => {
        S = null; active = false; clearTimeout(hideTimer); hint.hidden = false;
        hint.textContent = feed.readyState === 2 ? 'The server refused this display address. Copy it again from the Session tab of the table.' : 'The connection to the server dropped. Trying again.';
      };
    }
    function apply(d) {
      if (!d || typeof d !== 'object') return;
      if (d.bmf === 'idle') {
        B.media.present(null);
        S = null; active = false; clearTimeout(hideTimer); hint.textContent = WAIT; hint.hidden = false;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#08060d'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        return;
      }
      if (d.bmf !== 'state' || !d.S || typeof d.S !== 'object') return;
      if ('reveal' in d) B.media.present(d.reveal);
      if ('src' in d) keep.src = typeof d.src === 'string' ? d.src : null;
      if (Array.isArray(d.assets)) { keep.assets = d.assets; for (const k of [...bmpCache.keys()]) if (k.indexOf('a:') === 0) bmpCache.delete(k); }
      const id = d.S.map && B.maps.isBuiltIn(d.S.map.id) ? d.S.map.id : keep.src ? 'custom' : 'dungeon';
      const s = normalise(Object.assign({}, d.S, { map: { id, name: '', src: id === 'custom' ? keep.src : null }, assets: keep.assets, notes: [], log: [], name: 'Display' }));
      if (!s) return;
      const old = S, sized = !old || old.cols !== s.cols || old.rows !== s.rows, mapChanged = !old || old.map.id !== s.map.id || old.map.src !== s.map.src;
      S = s; active = true; ui.pv = true; ui.sel = null; ui.measure = cleanMeasure(d.measure); ver++; tileDirty = true;
      if (sized) { rpos.clear(); autoFit = true; resize(); fit(); }
      if (mapChanged) refreshBg();
      if (!old) { hint.textContent = 'Player display. Press F11 for full screen. Drag to pan, scroll to zoom, F to fit.'; clearTimeout(hideTimer); hideTimer = setTimeout(() => { hint.hidden = true; }, 7000); }
      requestRender();
    }
    const hello = () => { try { if (window.opener) window.opener.postMessage({ bmf: 'hello', have: !!S }, '*'); } catch (e) { /* the opener went away */ } };
    hello(); setInterval(hello, 2500);
  }
  if (!DISPLAY) window.addEventListener('message', e => {
    const d = e.data;
    if (!d || d.bmf !== 'hello' || !e.source) return;
    if (e.source !== disp) { if (e.origin !== window.origin) return; disp = e.source; dispSent = null; } // a reloaded table adopts its display again
    if (!d.have) dispSent = null;
    if (!dispSent) pushDisplay(true);
    syncDisplayBtn();
  });

  /* ---------- Measuring: a ruler and area templates ---------- */
  /* Returns the label, outline and covered cells of a measurement. Distances count a diagonal step as one cell. */
  function measureInfo(m) {
    const dx = m.x2 - m.x1, dy = m.y2 - m.y1, d = Math.hypot(dx, dy), n = Math.max(1, Math.round(d)), ux = d ? dx / d : 1, uy = d ? dy / d : 0;
    if (m.shape === 'ruler') { const c = Math.round(Math.max(Math.abs(dx), Math.abs(dy))); return { label: c * FEET + ' ft · ' + c + (c === 1 ? ' cell' : ' cells'), cells: [] }; }
    let poly = null, r = 0, label;
    if (m.shape === 'circle') { r = n; label = n * FEET + ' ft radius'; }
    else if (m.shape === 'cone') { poly = [[m.x1, m.y1], [m.x1 + ux * n - uy * n / 2, m.y1 + uy * n + ux * n / 2], [m.x1 + ux * n + uy * n / 2, m.y1 + uy * n - ux * n / 2]]; label = n * FEET + ' ft cone'; }
    else if (m.shape === 'line') { poly = [[m.x1 - uy / 2, m.y1 + ux / 2], [m.x1 + ux * n - uy / 2, m.y1 + uy * n + ux / 2], [m.x1 + ux * n + uy / 2, m.y1 + uy * n - ux / 2], [m.x1 + uy / 2, m.y1 - ux / 2]]; label = n * FEET + ' ft line'; }
    else { const s = Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)))), ex = m.x1 + (dx < 0 ? -s : s), ey = m.y1 + (dy < 0 ? -s : s); poly = [[m.x1, m.y1], [ex, m.y1], [ex, ey], [m.x1, ey]]; label = s * FEET + ' ft cube'; }
    const xs = poly ? poly.map(p => p[0]) : [m.x1 - r, m.x1 + r], ys = poly ? poly.map(p => p[1]) : [m.y1 - r, m.y1 + r], cells = [];
    const inside = (px, py) => {
      if (!poly) return (px - m.x1) * (px - m.x1) + (py - m.y1) * (py - m.y1) <= r * r + 1e-9;
      let sign = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], c = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
        if (Math.abs(c) < 1e-9) return false; // a centre on the outline is outside
        if (sign && (c > 0) !== (sign > 0)) return false;
        sign = c;
      }
      return true;
    };
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(S.rows, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(S.cols, Math.ceil(Math.max(...xs))); x++) if (inside(x + 0.5, y + 0.5)) cells.push(x, y);
    return { label, cells, poly, r };
  }
  function drawMeasure(c, z) {
    const m = ui.measure;
    if (!m) return;
    const i = measureInfo(m), ruler = m.shape === 'ruler';
    c.fillStyle = 'rgba(232,92,60,.3)';
    for (let k = 0; k < i.cells.length; k += 2) c.fillRect(i.cells[k] * z, i.cells[k + 1] * z, z, z);
    c.lineWidth = Math.max(2, z * 0.07); c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = ruler ? '#f0d98a' : '#ffb09a';
    c.beginPath();
    if (ruler) { c.moveTo(m.x1 * z, m.y1 * z); c.lineTo(m.x2 * z, m.y2 * z); }
    else if (i.poly) { i.poly.forEach((p, k) => (k ? c.lineTo(p[0] * z, p[1] * z) : c.moveTo(p[0] * z, p[1] * z))); c.closePath(); }
    else c.arc(m.x1 * z, m.y1 * z, i.r * z, 0, Math.PI * 2);
    c.save(); c.strokeStyle = 'rgba(12,8,18,.8)'; c.lineWidth += 3; c.stroke(); c.restore(); c.stroke();
    c.fillStyle = c.strokeStyle;
    for (const p of ruler ? [[m.x1, m.y1], [m.x2, m.y2]] : [[m.x1, m.y1]]) { c.beginPath(); c.arc(p[0] * z, p[1] * z, Math.max(3.5, z * 0.11), 0, Math.PI * 2); c.fill(); }
    const fs = U.clamp(z * 0.36, 12, 18), lx = (ruler ? m.x2 : m.x1) * z, ly = (ruler ? m.y2 : m.y1) * z - fs * 1.5;
    c.font = '700 ' + fs + 'px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const w = c.measureText(i.label).width + fs, h = fs + 8;
    c.fillStyle = 'rgba(12,8,18,.92)'; rr(c, lx - w / 2, ly - h / 2, w, h, h / 2); c.fill();
    c.strokeStyle = ruler ? '#f0d98a' : '#ffb09a'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#fff'; c.fillText(i.label, lx, ly + 0.5);
    c.lineCap = 'butt'; c.lineJoin = 'miter';
  }
  function setMeasure(m) { ui.measure = m; $('btnMeasureClear').disabled = !m; requestRender(); queueDisplay(); }
  function setShape(s) {
    ui.shape = s;
    for (const b of $('shapeSeg').children) b.classList.toggle('on', b.dataset.shape === s);
  }
  /* A ruler runs between cell centres. A line starts on a half cell, so it can leave the middle of a cell edge. Other templates start on a grid corner. */
  function measureStart(w) {
    const x = U.clamp(w.x, 0, S.cols), y = U.clamp(w.y, 0, S.rows);
    if (ui.shape === 'line') return { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 };
    return ui.shape === 'ruler' ? { x: Math.min(S.cols - 1, Math.floor(x)) + 0.5, y: Math.min(S.rows - 1, Math.floor(y)) + 0.5 } : { x: Math.round(x), y: Math.round(y) };
  }

  /* ---------- Toasts, dialogs, log ---------- */
  function toast(msg, err) {
    const box = $('toasts'), el = document.createElement('div');
    el.className = 'toast' + (err ? ' err' : '');
    el.textContent = msg;
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, err ? 4200 : 2400);
  }
  let confirmDone = null;
  /* Asks a yes or no question. With input set, asks for one line of text and resolves to it, or to false. */
  function ask(text, yesLabel, input) {
    return new Promise(res => {
      if (confirmDone) confirmDone(false);
      const naming = typeof input === 'string', box = $('confirmInput');
      $('confirmTitle').textContent = naming ? 'Name it' : 'Are you sure?';
      $('confirmText').textContent = text;
      $('btnConfirmYes').textContent = yesLabel || 'Confirm';
      $('btnConfirmYes').className = naming ? 'btn gold' : 'btn danger';
      box.hidden = !naming; box.value = naming ? input : '';
      $('helpDlg').hidden = true; $('confirmDlg').hidden = false; $('modalBack').hidden = false;
      confirmDone = ok => { confirmDone = null; $('confirmDlg').hidden = true; $('modalBack').hidden = true; res(ok && naming ? box.value.trim() : ok); };
      if (naming) { box.focus(); box.select(); } else $('btnConfirmNo').focus();
    });
  }
  function openHelp() {
    if (confirmDone) return;
    $('confirmDlg').hidden = true; $('helpDlg').hidden = false; $('modalBack').hidden = false;
    $('btnGotIt').focus();
  }
  function closeHelp() { $('helpDlg').hidden = true; $('modalBack').hidden = true; }
  const modalOpen = () => !$('modalBack').hidden || B.theme.isOpen() || B.journal.isOpen() || B.mon.isOpen() || B.media.isOpen();

  function log(text) {
    S.log.push({ t: Date.now(), text });
    if (S.log.length > 120) S.log.splice(0, S.log.length - 120);
    save(); renderLog();
  }
  const hhmm = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function renderLog() {
    const el = $('log');
    el.innerHTML = S.log.slice(-60).map(l => '<div><time>' + hhmm(l.t) + '</time>' + U.esc(l.text) + '</div>').join('') || '<div>The activity log is empty.</div>';
    el.scrollTop = el.scrollHeight;
  }
  function canEdit() {
    if (S.ended) { toast('The session has ended. Start a new session in the Session tab to edit the table.', true); return false; }
    return true;
  }

  /* ---------- Images ---------- */
  function loadImage(src, timeout) {
    return new Promise((res, rej) => {
      let done = false, timer = 0;
      const finish = (ok, v) => { if (done) return; done = true; clearTimeout(timer); ok ? res(v) : rej(v); };
      const attempt = cors => {
        const img = new Image();
        if (cors) img.crossOrigin = 'anonymous';
        img.onload = () => (img.naturalWidth > 0 || /^data:image\/svg/i.test(src)) ? finish(true, img) : finish(false, new Error('empty image'));
        img.onerror = () => cors ? attempt(false) : finish(false, new Error('image failed to load'));
        img.src = src;
      };
      if (timeout) timer = setTimeout(() => finish(false, new Error('image timed out')), timeout);
      attempt(/^(https?:)?\/\//i.test(src));
    });
  }
  const imgCache = new Map();
  function getImg(stored) {
    const src = B.portraitSrc(stored);
    if (!src) return null;
    let e = imgCache.get(src);
    if (!e) {
      e = { img: null };
      imgCache.set(src, e);
      loadImage(src).then(i => { e.img = i; requestRender(); }, () => { /* the token falls back to its initial */ });
    }
    return e.img;
  }
  function refreshBg() {
    bgImg = null;
    const m = S.map;
    if (m.id !== 'custom') bgImg = B.maps.canvas(m.id);
    else if (m.src) {
      const src = m.src;
      loadImage(src).then(i => { if (S && S.map.src === src) { bgImg = i; requestRender(); } },
        () => { if (S && S.map.src === src) toast('The map image could not be loaded. The plain grid is shown.', true); });
    }
    requestRender();
  }

  /* ---------- View ---------- */
  const fitPad = () => (Math.min(cw, ch) < 520 ? 20 : 56); // wide screens leave room for the coordinate labels
  function fitZ() { const p = fitPad(); return Math.max(4, Math.min((cw - p) / S.cols, (ch - p) / S.rows)); }
  function zLimits() { const f = fitZ(); return [Math.max(3, f * 0.5), Math.max(160, f * 2)]; }
  function clampView() {
    const m = 60;
    view.x = U.clamp(view.x, m - S.cols * view.z, cw - m);
    view.y = U.clamp(view.y, m - S.rows * view.z, ch - m);
  }
  function fit() {
    view.z = fitZ();
    const off = fitPad() > 20 ? 6 : 0;
    view.x = (cw - S.cols * view.z) / 2 + off; view.y = (ch - S.rows * view.z) / 2 + off;
    autoFit = true; requestRender();
  }
  function zoomAt(sx, sy, factor) {
    const lim = zLimits(), nz = U.clamp(view.z * factor, lim[0], lim[1]);
    const wx = (sx - view.x) / view.z, wy = (sy - view.y) / view.z;
    view.z = nz; view.x = sx - wx * nz; view.y = sy - wy * nz;
    autoFit = false; clampView(); requestRender();
  }
  function zoomToSelected() {
    const t = tok(ui.sel);
    if (!t) { toast('Select a token first.', true); return; }
    const lim = zLimits();
    view.z = U.clamp(Math.min(cw, ch) / (Math.max(t.w, t.h) + 6), lim[0], lim[1]);
    view.x = cw / 2 - (t.x + t.w / 2) * view.z; view.y = ch / 2 - (t.y + t.h / 2) * view.z;
    autoFit = false; clampView(); requestRender();
  }
  function resize() {
    if (!active) return;
    const r = wrap.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const ow = cw, oh = ch;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    cw = r.width; ch = r.height;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    if (autoFit) fit();
    else { view.x += (cw - ow) / 2; view.y += (ch - oh) / 2; clampView(); }
    requestRender();
  }

  /* ---------- Caches derived from the table ---------- */
  let orderVer = -1, order = [];
  function drawOrder() {
    if (orderVer !== ver) { order = S.tokens.slice().sort((a, b) => b.w * b.h - a.w * a.h); orderVer = ver; }
    return order;
  }
  let labVer = -1, labPos = new Map();
  /* A label sits under its token, or above it when the row underneath holds a token or another label. */
  function labelPlacement() {
    if (labVer === ver) return labPos;
    labVer = ver; labPos = new Map();
    const C = S.cols, R = S.rows, occ = new Uint8Array(C * R), lab = new Uint8Array(C * R);
    for (const t of S.tokens) for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) occ[y * C + x] = 1;
    const free = (t, row) => {
      if (row < 0 || row >= R) return false;
      for (let x = t.x; x < t.x + t.w; x++) if (occ[row * C + x] || lab[row * C + x]) return false;
      return true;
    };
    for (const t of drawOrder()) {
      let row = t.y + t.h, above = false;
      if (!free(t, row) && free(t, t.y - 1)) { above = true; row = t.y - 1; }
      if (row >= 0 && row < R) for (let x = t.x; x < t.x + t.w; x++) lab[row * C + x] = 1;
      labPos.set(t.id, above);
    }
    return labPos;
  }

  /* ---------- Fog of war ---------- */
  /* ---------- Map building: ground tiles and objects ---------- */
  const hasDesign = s => s.props.length > 0 || Object.keys(s.tiles).length > 0;
  const prop = id => (id && S ? S.props.find(p => p.id === id) : null) || null;
  const asset = k => (typeof k === 'string' && k.indexOf('a:') === 0 && S ? S.assets.find(a => a.id === k.slice(2)) : null) || null;
  const propName = p => { const a = asset(p.k), o = K.obj(p.k); return a ? a.name : o ? o.name : 'Object'; };
  const bmpCache = new Map(); // tile or object key -> picture, null while it loads
  let tileLayer = null, tileDirty = true, undo = [], redo = [], palReady = false;

  function bitmap(k) {
    if (bmpCache.has(k)) return bmpCache.get(k);
    const a = asset(k), o = a ? null : K.obj(k), src = a ? a.src : o ? K.objSrc(k) : '';
    if (!src) return null;
    bmpCache.set(k, null);
    loadImage(src).then(img => {
      let out = img;
      if (o) { // draw the SVG once, so later frames copy pixels
        const sc = Math.min(160, 640 / Math.max(o.w, o.h)), cv = document.createElement('canvas');
        cv.width = Math.round(o.w * sc); cv.height = Math.round(o.h * sc);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        out = cv;
      }
      bmpCache.set(k, out); tileDirty = true; requestRender();
    }, () => { /* the object stays undrawn */ });
    return null;
  }
  function buildTileLayer() {
    tileDirty = false;
    const keys = Object.keys(S.tiles);
    if (!keys.length) { tileLayer = null; return; }
    const px = S.cols * S.rows > 2500 ? 32 : K.TPX, w = S.cols * px, h = S.rows * px, T = K.TPX;
    if (!tileLayer) tileLayer = document.createElement('canvas');
    if (tileLayer.width !== w || tileLayer.height !== h) { tileLayer.width = w; tileLayer.height = h; }
    const c = tileLayer.getContext('2d');
    c.clearRect(0, 0, w, h);
    for (const key of keys) {
      const i = key.indexOf(','), x = +key.slice(0, i), y = +key.slice(i + 1), k = S.tiles[key];
      if (K.isTile(k)) c.drawImage(K.tileCanvas(k), (x % K.P) * T, (y % K.P) * T, T, T, x * px, y * px, px, px);
      else { const b = bitmap(k); if (b) c.drawImage(b, x * px, y * px, px, px); }
    }
  }
  function drawTiles(c, z) {
    if (tileDirty) buildTileLayer();
    if (!tileLayer) return;
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(tileLayer, 0, 0, S.cols * z, S.rows * z);
  }
  function drawProps(c, z, screen) {
    for (const p of S.props) {
      const b = bitmap(p.k);
      if (!b) continue;
      if (screen) {
        const rad = Math.hypot(p.w, p.h) / 2;
        if ((p.x + rad) * z < -view.x || (p.y + rad) * z < -view.y || (p.x - rad) * z > cw - view.x || (p.y - rad) * z > ch - view.y) continue;
      }
      c.save(); c.translate(p.x * z, p.y * z);
      if (p.r) c.rotate(p.r * Math.PI / 180);
      if (p.fx) c.scale(-1, 1);
      try { c.drawImage(b, -p.w * z / 2, -p.h * z / 2, p.w * z, p.h * z); } catch (e) { /* broken image */ }
      c.restore();
    }
  }
  /* An object's own frame: origin at its centre, turned with it. */
  function toLocal(p, w) {
    const a = -p.r * Math.PI / 180, dx = w.x - p.x, dy = w.y - p.y, cs = Math.cos(a), sn = Math.sin(a);
    return { x: dx * cs - dy * sn, y: dx * sn + dy * cs };
  }
  function toWorld(p, lx, ly) {
    const a = p.r * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    return { x: p.x + lx * cs - ly * sn, y: p.y + lx * sn + ly * cs };
  }
  function hitProp(w) {
    const m = 7 / view.z;
    for (let i = S.props.length - 1; i >= 0; i--) {
      const p = S.props[i], l = toLocal(p, w);
      if (Math.abs(l.x) <= Math.max(p.w / 2, m) && Math.abs(l.y) <= Math.max(p.h / 2, m)) return p;
    }
    return null;
  }
  function hitPropHandle(w, touch) {
    const p = ui.psels.length === 1 ? prop(ui.psel) : null;
    if (!p) return null;
    const l = toLocal(p, w), r = Math.max(0.12, (touch ? 18 : 10) / view.z);
    return Math.abs(l.x - p.w / 2) <= r && Math.abs(l.y - p.h / 2) <= r ? p : null;
  }
  /* With snapping on, the object's edges land on half cells. A diagonal object snaps by its centre. */
  function snapCentre(p) {
    if (ui.build.snap) {
      const diag = p.r % 90 !== 0, side = p.r % 180 === 90;
      const ew = diag ? 0 : side ? p.h : p.w, eh = diag ? 0 : side ? p.w : p.h;
      p.x = Math.round((p.x - ew / 2) * 2) / 2 + ew / 2; p.y = Math.round((p.y - eh / 2) * 2) / 2 + eh / 2;
    }
    p.x = U.clamp(p.x, 0, S.cols); p.y = U.clamp(p.y, 0, S.rows);
  }

  const designSnap = () => JSON.stringify({ tiles: S.tiles, props: S.props, tokens: S.tokens, walls: S.walls, initCurrent: S.initCurrent });
  function pushUndo() { undo.push(designSnap()); if (undo.length > 60) undo.shift(); redo = []; }
  function designChanged() { tileDirty = true; changed(); renderBuildState(); }
  function stepHistory(from, to) {
    if (!from.length || !canEdit()) return;
    cancelGesture();
    to.push(designSnap());
    const o = JSON.parse(from.pop());
    S.tiles = o.tiles; S.props = o.props; S.tokens = o.tokens; S.walls = o.walls; S.initCurrent = o.initCurrent;
    pruneSel();
    if (!tok(ui.sel)) ui.sel = null;
    ui.phover = null; ui.hover = null; ui.hoverWall = null;
    for (const id of [...rpos.keys()]) if (!tok(id)) rpos.delete(id);
    designChanged(); renderInit(); updateBanner();
    toast(to === redo ? 'Undone' : 'Redone');
  }
  function resetDesign() {
    undo = []; redo = []; tileDirty = true; tileLayer = null; ui.psel = null; ui.phover = null;
    for (const k of [...bmpCache.keys()]) if (k.indexOf('a:') === 0) bmpCache.delete(k);
    if (asset(ui.build.key) === null && ui.build.key && ui.build.key.indexOf('a:') === 0) { ui.build.tool = 'select'; ui.build.key = null; }
    palReady = false;
    if (ui.tab === 'build' || ui.mode === 'build') ensurePalettes();
  }

  function paintCells(g, w) {
    const n = ui.build.size, k = ui.build.tool === 'erase' ? null : ui.build.key;
    const cx = Math.floor(w.x), cy = Math.floor(w.y), x0 = g.lx == null ? cx : g.lx, y0 = g.ly == null ? cy : g.ly;
    const steps = Math.max(1, Math.abs(cx - x0), Math.abs(cy - y0)), off = (n - 1) >> 1;
    let dirty = false;
    for (let s = 1; s <= steps; s++) {
      const px = Math.round(x0 + (cx - x0) * s / steps) - off, py = Math.round(y0 + (cy - y0) * s / steps) - off;
      for (let yy = py; yy < py + n; yy++) for (let xx = px; xx < px + n; xx++) {
        if (xx < 0 || yy < 0 || xx >= S.cols || yy >= S.rows) continue;
        const key = xx + ',' + yy;
        if (k ? S.tiles[key] === k : !(key in S.tiles)) continue;
        if (!dirty && !g.dirty) pushUndo();
        if (k) S.tiles[key] = k; else delete S.tiles[key];
        dirty = true;
      }
    }
    g.lx = cx; g.ly = cy;
    if (dirty) { g.dirty = true; tileDirty = true; requestRender(); }
  }
  function placeObject(w) {
    const k = ui.build.key, d = asset(k) || K.obj(k);
    if (!d) return;
    if (S.props.length >= K.MAX_PROPS) { toast('The map already holds ' + K.MAX_PROPS + ' objects. Remove one to place another.', true); return; }
    pushUndo();
    const p = { id: U.uid(), k, x: w.x, y: w.y, w: d.w, h: d.h, r: 0, fx: false, b: !!BLOCKERS[k] };
    snapCentre(p); S.props.push(p); ui.psel = p.id;
    if (!ui.build.several) setTool('select');
    designChanged(); log('You placed ' + d.name + ' on the map');
  }
  const pruneSel = () => { ui.psels = ui.psels.filter(id => prop(id)); };
  /* The selected objects in drawing order, bottom first. */
  const selProps = () => S.props.filter(p => ui.psels.indexOf(p.id) >= 0);
  const turn = (r, d) => ((r + d) % 360 + 360) % 360;
  /* The average of the objects' centres. It stays put when they turn around it, so eight turns end where they began. */
  function middle(list) {
    let x = 0, y = 0;
    for (const p of list) { x += p.x; y += p.y; }
    return { x: x / list.length, y: y / list.length };
  }
  /* Acts on every selected object. Several objects turn and flip around their shared middle. */
  function propAct(act) {
    const list = selProps(), many = list.length > 1;
    if (!list.length || (act !== 'copy' && !canEdit())) return;
    if (act === 'copy' || act === 'cut') { clip = pack(list); pasteAt = null; toast(plural(list.length, 'object') + (act === 'cut' ? ' cut' : ' copied')); if (act === 'copy') return renderBuildState(); }
    if ((act === 'dup') && S.props.length + list.length > K.MAX_PROPS) { toast('The map holds up to ' + K.MAX_PROPS + ' objects.', true); return; }
    pushUndo();
    const c = middle(list);
    if (act === 'rotl' || act === 'rotr') {
      const d = act === 'rotr' ? 45 : -45, a = d * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
      for (const p of list) {
        p.r = turn(p.r, d);
        if (many) { const dx = p.x - c.x, dy = p.y - c.y; p.x = U.clamp(c.x + dx * cs - dy * sn, 0, S.cols); p.y = U.clamp(c.y + dx * sn + dy * cs, 0, S.rows); }
      }
    } else if (act === 'flip') { for (const p of list) { p.fx = !p.fx; if (many) { p.x = 2 * c.x - p.x; p.r = turn(-p.r, 0); } } }
    else if (act === 'block') { const v = !list[list.length - 1].b; for (const p of list) p.b = v; }
    else if (act === 'front' || act === 'back') { const rest = S.props.filter(x => list.indexOf(x) < 0); S.props = act === 'front' ? rest.concat(list) : list.concat(rest); }
    else if (act === 'dup') {
      const copies = list.map(p => Object.assign({}, p, { id: U.uid(), x: U.clamp(p.x + 0.5, 0, S.cols), y: U.clamp(p.y + 0.5, 0, S.rows) }));
      S.props.push(...copies); ui.psels = copies.map(p => p.id);
    } else if (act === 'del' || act === 'cut') { S.props = S.props.filter(x => list.indexOf(x) < 0); ui.psels = []; ui.phover = null; log('You removed ' + (many ? plural(list.length, 'object') : propName(list[0]))); }
    designChanged();
  }

  /* ---------- Copy, paste and saved groups of objects ---------- */
  let clip = null, pasteAt = null, pasteN = 0, lastW = null, groups = loadGroups();
  /* Objects as offsets from their shared middle, so they can be placed anywhere. */
  function pack(list) {
    const c = middle(list);
    return list.map(p => ({ k: p.k, dx: p.x - c.x, dy: p.y - c.y, w: p.w, h: p.h, r: p.r, fx: !!p.fx, b: !!p.b }));
  }
  function cleanItems(items) {
    const out = [];
    for (const i of Array.isArray(items) ? items : []) {
      if (out.length >= MAX_GROUP_ITEMS) break;
      if (!i || typeof i !== 'object' || typeof i.k !== 'string' || !(K.obj(i.k) || /^a:[\w-]{1,40}$/.test(i.k))) continue;
      const dx = U.num(i.dx, NaN), dy = U.num(i.dy, NaN);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
      out.push({ k: i.k, dx: U.clamp(dx, -80, 80), dy: U.clamp(dy, -80, 80), w: U.clamp(U.num(i.w, 1), K.MIN_SIZE, K.MAX_SIZE), h: U.clamp(U.num(i.h, 1), K.MIN_SIZE, K.MAX_SIZE),
        r: turn(Math.round(U.num(i.r, 0)), 0), fx: !!i.fx, b: !!i.b });
    }
    return out;
  }
  function loadGroups() { try { return cleanGroups(JSON.parse(store.get(GROUP_KEY))); } catch (e) { return []; } }
  /* On a server the group list carries a revision. null means the list never loaded, and then nothing is written over it. */
  let groupRev = null, groupChain = Promise.resolve();
  async function fetchGroups() {
    try { const r = await B.net.api('groups'); groups = cleanGroups(r.groups); groupRev = r.rev; }
    catch (e) { groups = []; groupRev = null; }
    palReady = false; if (active) ensurePalettes();
  }
  function cleanGroups(a) {
    try {
      return (Array.isArray(a) ? a : []).slice(0, MAX_GROUPS).map(g => ({
        id: typeof g.id === 'string' && /^[\w-]{1,40}$/.test(g.id) ? g.id : U.uid(), name: String(g.name || 'Group').slice(0, 40), items: cleanItems(g.items),
        thumb: typeof g.thumb === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(g.thumb) && g.thumb.length < 80000 ? g.thumb : ''
      })).filter(g => g.items.length);
    } catch (e) { return []; }
  }
  function storeGroups() {
    if (B.net.on) {
      if (groupRev === null) { toast('The saved groups did not load from the server. Reload the page before changing them.', true); return false; }
      /* Saves go one after another, each from the revision the last one left. */
      groupChain = groupChain.then(async () => {
        try { groupRev = (await B.net.api('groups', { method: 'PUT', body: { base: groupRev, groups } })).rev; }
        catch (e) {
          if (e.code !== 'conflict') return toast('The server did not save the groups.', true);
          await fetchGroups(); toast('The saved groups changed on another device. The list here now matches the server, so make the change again.', true);
        }
      });
      return true;
    }
    try { store.set(GROUP_KEY, JSON.stringify(groups)); return true; }
    catch (e) { toast('This device is out of storage, so the group was not saved.', true); return false; }
  }
  function groupThumb(items) {
    try {
      const rad = i => Math.hypot(i.w, i.h) / 2, ext = Math.max(0.5, ...items.map(i => Math.max(Math.abs(i.dx), Math.abs(i.dy)) + rad(i))), px = 96, z = px / (ext * 2);
      const cv = document.createElement('canvas'); cv.width = cv.height = px;
      const c = cv.getContext('2d');
      for (const i of items) {
        const bm = bitmap(i.k);
        if (!bm) continue;
        c.save(); c.translate(px / 2 + i.dx * z, px / 2 + i.dy * z); c.rotate(i.r * Math.PI / 180); if (i.fx) c.scale(-1, 1);
        c.drawImage(bm, -i.w * z / 2, -i.h * z / 2, i.w * z, i.h * z); c.restore();
      }
      return cv.toDataURL('image/png');
    } catch (e) { return ''; }
  }
  /* Places packed objects around a point on the map and selects them. */
  function stamp(items, w, what) {
    if (!canEdit()) return false;
    const usable = items.filter(i => K.obj(i.k) || asset(i.k)), skipped = items.length - usable.length;
    if (!usable.length) { toast('Those objects use imported images that this table does not hold.', true); return false; }
    if (S.props.length + usable.length > K.MAX_PROPS) { toast('The map holds up to ' + K.MAX_PROPS + ' objects. Remove some to place these.', true); return false; }
    pushUndo();
    const first = Object.assign({ x: w.x + usable[0].dx, y: w.y + usable[0].dy }, usable[0]);
    snapCentre(first);
    const ox = first.x - usable[0].dx, oy = first.y - usable[0].dy;
    const made = usable.map(i => ({ id: U.uid(), k: i.k, x: U.clamp(ox + i.dx, 0, S.cols), y: U.clamp(oy + i.dy, 0, S.rows), w: i.w, h: i.h, r: i.r, fx: i.fx, b: i.b }));
    S.props.push(...made); ui.psels = made.map(p => p.id);
    designChanged(); log('You placed ' + what);
    if (skipped) toast(plural(skipped, 'object') + ' left out. Their imported images are not in this table.', true);
    return true;
  }
  function paste() {
    if (!clip || !clip.length) return toast('Copy an object first.', true);
    const inside = lastW && lastW.x >= 0 && lastW.y >= 0 && lastW.x <= S.cols && lastW.y <= S.rows;
    const at = inside ? { x: lastW.x, y: lastW.y } : { x: U.clamp((cw / 2 - view.x) / view.z, 0, S.cols), y: U.clamp((ch / 2 - view.y) / view.z, 0, S.rows) };
    if (pasteAt && Math.abs(pasteAt.x - at.x) < 1e-6 && Math.abs(pasteAt.y - at.y) < 1e-6) pasteN++; else { pasteAt = at; pasteN = 0; }
    if (ui.mode !== 'build') setMode('build');
    setTool('select');
    stamp(clip, { x: at.x + pasteN * 0.5, y: at.y + pasteN * 0.5 }, plural(clip.length, 'pasted object'));
  }
  async function saveGroup() {
    const list = selProps();
    if (!list.length) return toast('Select the objects to save first.', true);
    if (groups.length >= MAX_GROUPS) return toast(HERE + ' holds up to ' + MAX_GROUPS + ' saved groups. Remove one first.', true);
    if (list.length > MAX_GROUP_ITEMS) return toast('A group holds up to ' + MAX_GROUP_ITEMS + ' objects.', true);
    const items = pack(list);
    const name = await ask('Save ' + plural(list.length, 'object') + ' as a group. The group is kept ' + WHERE + ' for every table.', 'Save group', propName(list[0]) + (list.length > 1 ? ' set' : ''));
    if (name === false) return;
    const g = { id: U.uid(), name: (name || 'Group').slice(0, 40), items, thumb: groupThumb(items) };
    groups.push(g);
    if (!storeGroups()) { groups = groups.filter(x => x !== g); return; }
    palReady = false; ensurePalettes(); toast('Group saved. Pick it under Saved groups to place it.');
    if (items.some(i => i.k.indexOf('a:') === 0)) toast('Imported images in the group appear only in tables that hold those images.', true);
  }
  async function removeGroup(id) {
    const g = groups.find(x => x.id === id);
    if (!g || !(await ask('Remove the saved group "' + g.name + '" from ' + (B.net.on ? 'the server' : 'this device') + '? Objects already placed stay.', 'Remove group'))) return;
    const before = groups;
    groups = groups.filter(x => x !== g);
    if (!storeGroups()) { groups = before; return; }
    if (ui.build.tool === 'group' && ui.build.key === id) { ui.build.tool = 'select'; ui.build.key = null; }
    palReady = false; ensurePalettes();
  }
  /* Finishes a paint, object-move or object-resize gesture. Returns false for any other gesture. */
  function endDesign(g, cancelled) {
    if (g.type === 'paint') {
      if (g.dirty) { changed(); renderBuildState(); log(ui.build.tool === 'erase' ? 'You erased ground tiles' : 'You painted ground tiles'); }
      return true;
    }
    if (g.type === 'pbox') {
      if (!cancelled) {
        const x0 = Math.min(g.x1, g.x2), x1 = Math.max(g.x1, g.x2), y0 = Math.min(g.y1, g.y2), y1 = Math.max(g.y1, g.y2);
        const hit = S.props.filter(p => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1).map(p => p.id);
        ui.psels = g.add ? ui.psels.filter(id => hit.indexOf(id) < 0).concat(hit) : hit;
        renderBuildState();
      }
      return true;
    }
    if (g.type !== 'pdrag' && g.type !== 'presize') return false;
    if (g.done) {
      if (cancelled) {
        if (g.type === 'pdrag') { for (const id of Object.keys(g.os)) { const q = prop(id); if (q) Object.assign(q, g.os[id]); } }
        else { const q = prop(g.prop); if (q) Object.assign(q, g.o); }
        undo.pop();
      } else changed();
      renderBuildState();
    }
    return true;
  }
  async function importAssets(files, kind) {
    if (!canEdit()) return;
    let added = 0, bad = 0, full = false;
    for (const f of [...files]) {
      if (!S) return;
      if (S.assets.length >= K.MAX_ASSETS) { full = true; break; }
      if (!/^image\//.test(f.type)) { bad++; continue; }
      const url = URL.createObjectURL(f);
      try {
        const img = await loadImage(url), iw = img.naturalWidth || 256, ih = img.naturalHeight || 256, cv = document.createElement('canvas');
        let w = 1, h = 1;
        if (kind === 'tile') {
          const sq = Math.min(iw, ih);
          cv.width = cv.height = 128;
          cv.getContext('2d').drawImage(img, (iw - sq) / 2, (ih - sq) / 2, sq, sq, 0, 0, 128, 128);
        } else {
          const k = Math.min(1, 320 / Math.max(iw, ih));
          cv.width = Math.max(1, Math.round(iw * k)); cv.height = Math.max(1, Math.round(ih * k));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          if (iw >= ih) h = Math.max(K.MIN_SIZE, ih / iw); else w = Math.max(K.MIN_SIZE, iw / ih);
        }
        const src = cv.toDataURL('image/webp', 0.88);
        if (!S) return;
        S.assets.push({ id: U.uid(), kind, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Imported', src, w, h });
        added++;
      } catch (e) { bad++; }
      URL.revokeObjectURL(url);
    }
    const what = kind === 'tile' ? 'tile' : 'object';
    if (added) { changed(); palReady = false; ensurePalettes(); toast(added + ' ' + what + (added === 1 ? '' : 's') + ' imported. Pick ' + (added === 1 ? 'it' : 'one') + ' from the palette.'); log('You imported ' + added + ' ' + what + ' image' + (added === 1 ? '' : 's')); }
    if (bad) toast(bad + ' file' + (bad === 1 ? ' was' : 's were') + ' not a readable image. Use PNG, JPEG or WebP pictures.', true);
    if (full) toast('A table holds up to ' + K.MAX_ASSETS + ' imported images. Remove one to import another.', true);
  }
  async function removeAsset(id) {
    const a = S.assets.find(x => x.id === id), k = 'a:' + id;
    if (!a || !canEdit()) return;
    const uses = S.props.filter(p => p.k === k).length + Object.keys(S.tiles).filter(c => S.tiles[c] === k).length;
    if (uses && !(await ask('"' + a.name + '" is used ' + uses + ' time' + (uses === 1 ? '' : 's') + ' on this map. Removing it also removes those.', 'Remove it'))) return;
    if (!S) return;
    S.props = S.props.filter(p => p.k !== k);
    for (const c of Object.keys(S.tiles)) if (S.tiles[c] === k) delete S.tiles[c];
    S.assets = S.assets.filter(x => x !== a);
    undo = []; redo = []; bmpCache.delete(k);
    pruneSel();
    if (ui.build.key === k) { ui.build.tool = 'select'; ui.build.key = null; }
    palReady = false; ensurePalettes(); designChanged();
  }

  function ensurePalettes() {
    if (!palReady && S) {
      palReady = true;
      const item = (cls, tool, k, name, src, rm, group) => '<button class="pal-item ' + cls + '" data-tool="' + tool + '" data-key="' + U.esc(k) + '" title="' + U.esc(name) + '">' + (src ? '<img alt="" src="' + U.esc(src) + '">' : '<i class="noimg"></i>') + '<span>' + U.esc(name) + '</span>' +
        (rm ? '<b class="rm" data-rm' + (group ? 'g' : '') + '="' + U.esc(rm) + '" title="' + (group ? 'Remove this saved group' : 'Remove this image from the table') + '">✕</b>' : '') + '</button>';
      $('tilePalette').innerHTML = K.tiles.map(t => item('tile', 'tile', t.key, t.name, K.tileThumb(t.key))).join('') +
        S.assets.filter(a => a.kind === 'tile').map(a => item('tile', 'tile', 'a:' + a.id, a.name, a.src, a.id)).join('');
      const own = S.assets.filter(a => a.kind === 'object');
      $('objPalette').innerHTML = (groups.length ? '<div class="lib-title">Saved groups</div><div class="pal">' + groups.map(g => item('obj', 'group', g.id, g.name, g.thumb, g.id, true)).join('') + '</div>' : '') + K.groups.map(g => '<div class="lib-title">' + U.esc(g.title) + '</div><div class="pal">' + g.items.map(o => item('obj', 'object', o.key, o.name, K.objSrc(o.key))).join('') + '</div>').join('') +
        (own.length ? '<div class="lib-title">Imported</div><div class="pal">' + own.map(a => item('obj', 'object', 'a:' + a.id, a.name, a.src, a.id)).join('') + '</div>' : '');
    }
    renderBuildState();
  }
  function buildHint() {
    const b = ui.build, d = b.tool === 'object' ? asset(b.key) || K.obj(b.key) : b.tool === 'tile' ? asset(b.key) || K.tiles.find(t => t.key === b.key) : null;
    if (b.tool === 'tile') return 'Drag across the map to paint ' + (d ? d.name : 'the tile') + '. Right-drag or use two fingers to pan.';
    if (b.tool === 'erase') return 'Drag across the map to erase painted tiles. Right-drag or use two fingers to pan.';
    if (b.tool === 'object') return 'Click the map to place ' + (d ? d.name : 'the object') + '.';
    if (b.tool === 'group') { const g = groups.find(x => x.id === b.key); return 'Click the map to place the group ' + (g ? g.name : '') + '.'; }
    return 'Click an object to select it. Shift+click adds more, Shift+drag draws a selection box. Drag to move, R rotates, Delete removes.';
  }
  function renderBuildState() {
    if (!S) return;
    const b = ui.build, n = ui.psels.length, p = prop(ui.psel);
    $('btnToolSelect').classList.toggle('on', b.tool === 'select');
    $('btnToolErase').classList.toggle('on', b.tool === 'erase');
    $('btnUndo').disabled = $('btnUndoTop').disabled = !undo.length; $('btnRedo').disabled = $('btnRedoTop').disabled = !redo.length;
    $('optBlock').checked = !!(p && p.b); $('optBlock').disabled = !p;
    $('buildNow').textContent = ui.mode === 'build' ? buildHint() : 'Pick a tile or an object to start building.';
    $('btnPaste').disabled = !clip; $('btnSaveGroup').disabled = !p;
    if (n > 1) $('propName').textContent = n + ' objects selected. They move, turn, flip and copy together.';
    else $('propName').textContent = p ? propName(p) + (p.b ? ' (blocks sight), ' : ', ') + (Math.round(p.w * 100) / 100) + ' × ' + (Math.round(p.h * 100) / 100) + ' cells, turned ' + p.r + '°' : 'No object selected. Use Select, then click an object on the map.';
    for (const btn of $('propActions').children) btn.disabled = !p;
    document.querySelectorAll('.pal-item').forEach(el => el.classList.toggle('on', ui.mode === 'build' && el.dataset.tool === b.tool && el.dataset.key === b.key));
    if (ui.mode === 'build') $('modeHint').textContent = buildHint();
  }
  function setTool(tool, key) {
    ui.build.tool = tool; ui.build.key = key || null;
    if (tool !== 'select') ui.psel = null;
    ui.phover = null;
    renderBuildState(); requestRender();
  }
  function pickTool(tool, key) {
    if (!canEdit()) return;
    cancelGesture();
    setTool(tool, key);
    if (ui.mode !== 'build') setMode('build');
    setCursor(tool === 'select' ? 'default' : 'crosshair');
    if (phone.matches) openSide(false);
  }
  function selectProp(id) { if (ui.psels.length !== (id ? 1 : 0) || ui.psel !== id) { ui.psel = id; renderBuildState(); requestRender(); } }

  const fogActive = () => S.fog && ui.pv;
  let fogKey = '', fogVis = null, fogMask = null;
  const FOG_PX = 8, FOG_MARGIN = 2;

  function computeVisible(viewers) {
    const C = S.cols, R = S.rows, vis = new Uint8Array(C * R), occ = new Int32Array(C * R).fill(-1);
    S.tokens.forEach((t, i) => { for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) occ[y * C + x] = i; });
    const walls = S.walls.filter(w => !(w.door && w.open));
    for (const p of S.props) { // an object that blocks sight acts as its two diagonals, so its own cells stay visible from the near side
      if (!p.b) continue;
      const a = toWorld(p, -p.w / 2, -p.h / 2), b = toWorld(p, p.w / 2, p.h / 2), c = toWorld(p, p.w / 2, -p.h / 2), d = toWorld(p, -p.w / 2, p.h / 2);
      walls.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }, { x1: c.x, y1: c.y, x2: d.x, y2: d.y });
    }
    const n = walls.length;
    const blocked = (ax, ay, bx, by, self, target) => {
      const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minY = Math.min(ay, by), maxY = Math.max(ay, by);
      const rx = bx - ax, ry = by - ay;
      for (let i = 0; i < n; i++) {
        const w = walls[i];
        if ((w.x1 < minX && w.x2 < minX) || (w.x1 > maxX && w.x2 > maxX) || (w.y1 < minY && w.y2 < minY) || (w.y1 > maxY && w.y2 > maxY)) continue;
        const sx = w.x2 - w.x1, sy = w.y2 - w.y1, d = rx * sy - ry * sx;
        if (Math.abs(d) < 1e-9) continue;
        const s = ((w.x1 - ax) * sy - (w.y1 - ay) * sx) / d, u = ((w.x1 - ax) * ry - (w.y1 - ay) * rx) / d;
        if (s > 1e-6 && s < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) return true;
      }
      const len = Math.hypot(rx, ry), steps = Math.ceil(len * 4), targetTok = occ[target];
      for (let i = 1; i < steps; i++) {
        const ci = Math.floor(ay + ry * i / steps) * C + Math.floor(ax + rx * i / steps);
        if (ci === target) break;
        const o = occ[ci];
        if (o >= 0 && o !== self && o !== targetTok) return true;
      }
      return false;
    };
    for (const t of viewers) {
      const self = S.tokens.indexOf(t), cx = t.x + t.w / 2, cy = t.y + t.h / 2, rad = t.vision + Math.max(t.w, t.h) / 2;
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) vis[y * C + x] = 1;
      const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(R - 1, Math.ceil(cy + rad));
      const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(C - 1, Math.ceil(cx + rad));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const idx = y * C + x;
        if (vis[idx]) continue;
        const px = x + 0.5, py = y + 0.5;
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) > rad * rad) continue;
        if (!blocked(cx, cy, px, py, self, idx)) vis[idx] = 1;
      }
    }
    return vis;
  }
  function buildMask(vis) {
    const C = S.cols, R = S.rows, P = FOG_PX, M = FOG_MARGIN;
    const m = document.createElement('canvas');
    m.width = (C + 2 * M) * P; m.height = (R + 2 * M) * P;
    const c = m.getContext('2d');
    c.fillStyle = 'rgba(5,3,10,0.95)'; c.fillRect(0, 0, m.width, m.height);
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) if (vis[y * C + x]) c.clearRect((x + M) * P, (y + M) * P, P, P);
    if (!('filter' in c)) return m;
    const b = document.createElement('canvas');
    b.width = m.width; b.height = m.height;
    const bc = b.getContext('2d');
    bc.filter = 'blur(3px)'; bc.drawImage(m, 0, 0);
    return b;
  }
  function visible() {
    const sel = tok(ui.sel), key = ver + '|' + (sel ? sel.id : '');
    if (key !== fogKey) { fogKey = key; fogVis = computeVisible(sel ? [sel] : S.tokens); fogMask = buildMask(fogVis); }
    return fogVis;
  }
  function tokVisible(t, vis) {
    for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) if (vis[y * S.cols + x]) return true;
    return false;
  }

  /* ---------- Drawing ---------- */
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  let grainCv = null;
  function grain() {
    if (grainCv) return grainCv;
    grainCv = document.createElement('canvas'); grainCv.width = grainCv.height = 128;
    const x = grainCv.getContext('2d'), im = x.createImageData(128, 128);
    for (let i = 0; i < 128 * 128; i++) {
      const v = Math.random() < 0.5 ? 60 : 255;
      im.data[i * 4] = v; im.data[i * 4 + 1] = v * 0.9; im.data[i * 4 + 2] = v * 0.7; im.data[i * 4 + 3] = Math.random() * 26;
    }
    x.putImageData(im, 0, 0);
    return grainCv;
  }
  function drawBackground(c, z) {
    const W = S.cols * z, H = S.rows * z;
    if (bgImg) {
      const iw = bgImg.naturalWidth || bgImg.width, ih = bgImg.naturalHeight || bgImg.height, a = W / H;
      let sw = iw, sh = ih;
      if (iw / ih > a) sw = ih * a; else sh = iw / a;
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(bgImg, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H);
    } else {
      c.fillStyle = B.maps.parchment; c.fillRect(0, 0, W, H);
      c.fillStyle = c.createPattern(grain(), 'repeat'); c.fillRect(0, 0, W, H);
      const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(90,60,20,0)'); g.addColorStop(1, 'rgba(90,60,20,.22)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }
  }
  function drawGrid(c, z) {
    const C = S.cols, R = S.rows, W = C * z, H = R * z, onImg = !!bgImg;
    const lines = major => {
      c.beginPath();
      for (let x = 1; x < C; x++) if ((x % 5 === 0) === major) { c.moveTo(x * z, 0); c.lineTo(x * z, H); }
      for (let y = 1; y < R; y++) if ((y % 5 === 0) === major) { c.moveTo(0, y * z); c.lineTo(W, y * z); }
      c.stroke();
    };
    if (z >= 7) { c.lineWidth = 1; c.strokeStyle = onImg ? 'rgba(0,0,0,.26)' : 'rgba(84,58,28,.32)'; lines(false); }
    c.lineWidth = z >= 20 ? 1.8 : 1.2; c.strokeStyle = onImg ? 'rgba(0,0,0,.55)' : 'rgba(84,58,28,.75)'; lines(true);
    c.lineWidth = 2; c.strokeStyle = onImg ? 'rgba(0,0,0,.8)' : 'rgba(64,42,18,.9)'; c.strokeRect(0, 0, W, H);
  }
  function colName(i) {
    let s = ''; i++;
    while (i > 0) { i--; s = String.fromCharCode(65 + i % 26) + s; i = Math.floor(i / 26); }
    return s;
  }
  function drawCoords(c, z) {
    const fs = U.clamp(z * 0.3, 10, 14);
    c.font = '600 ' + fs + 'px system-ui, sans-serif'; c.fillStyle = 'rgba(226,194,87,.85)';
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    for (let x = 0; x < S.cols; x++) c.fillText(colName(x), (x + 0.5) * z, -7);
    c.textAlign = 'right'; c.textBaseline = 'middle';
    for (let y = 0; y < S.rows; y++) c.fillText(String(y + 1), -8, (y + 0.5) * z);
  }
  function drawWalls(c, z) {
    if (!S.walls.length) return;
    const lw = Math.max(2.5, z * 0.14);
    const path = (dx, dy, pick) => { c.beginPath(); for (const w of S.walls) if (pick(w)) { c.moveTo(w.x1 * z + dx, w.y1 * z + dy); c.lineTo(w.x2 * z + dx, w.y2 * z + dy); } c.stroke(); };
    const solid = w => !w.door, shut = w => w.door && !w.open, open = w => w.door && w.open;
    c.lineCap = 'round'; c.lineWidth = lw;
    c.strokeStyle = 'rgba(0,0,0,.42)'; path(lw * 0.3, lw * 0.45, w => !open(w));
    c.strokeStyle = '#3b2413'; path(0, 0, solid);
    if (S.walls.some(w => w.door)) {
      c.strokeStyle = '#1b1305'; c.lineWidth = lw * 1.5; path(0, 0, shut);
      c.strokeStyle = '#e2b13c'; c.lineWidth = lw * 0.8; path(0, 0, shut);
      c.setLineDash([lw * 1.1, lw * 1.9]); c.strokeStyle = 'rgba(226,177,60,.85)'; path(0, 0, open); c.setLineDash([]);
      c.fillStyle = '#e2b13c'; c.strokeStyle = '#1b1305'; c.lineWidth = 1;
      for (const w of S.walls) if (w.door) for (const q of [[w.x1, w.y1], [w.x2, w.y2]]) { c.beginPath(); c.arc(q[0] * z, q[1] * z, lw * 0.75, 0, Math.PI * 2); c.fill(); c.stroke(); }
    }
    c.lineCap = 'butt';
  }
  function drawToken(c, z, t, px, py, alpha) {
    const w = t.w * z, h = t.h * z, p = Math.max(1, z * 0.06), r = Math.min(w, h) * 0.18;
    const x = px + p, y = py + p, iw = w - 2 * p, ih = h - 2 * p;
    c.globalAlpha = alpha;
    c.fillStyle = 'rgba(0,0,0,.38)'; rr(c, x + z * 0.03, y + z * 0.08, iw, ih, r); c.fill();
    c.fillStyle = '#1a1326'; rr(c, x, y, iw, ih, r); c.fill();
    c.fillStyle = U.rgba(t.color, 0.3); c.fill();
    const img = getImg(t.img);
    if (img) {
      const sw = img.naturalWidth || 128, sh = img.naturalHeight || 128, a = iw / ih;
      let cwid = sw, chei = sh;
      if (sw / sh > a) cwid = sh * a; else chei = sw / a;
      c.save(); rr(c, x, y, iw, ih, r); c.clip();
      try { c.drawImage(img, (sw - cwid) / 2, (sh - chei) / 2, cwid, chei, x, y, iw, ih); } catch (e) { /* broken image: keep the tint */ }
      c.restore();
    } else {
      const cr = Math.min(iw, ih) * 0.36;
      c.fillStyle = t.color; c.beginPath(); c.arc(x + iw / 2, y + ih / 2, cr, 0, Math.PI * 2); c.fill();
      if (z >= 9) {
        c.fillStyle = '#fff'; c.font = '700 ' + cr * 1.15 + 'px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText((t.name.trim()[0] || '?').toUpperCase(), x + iw / 2, y + ih / 2 + cr * 0.06);
      }
    }
    c.strokeStyle = t.color; c.lineWidth = Math.max(1.5, z * 0.07); rr(c, x, y, iw, ih, r); c.stroke();
    c.globalAlpha = 1;
  }
  function drawLabel(c, z, t, px, py, above) {
    if (z < 12) return;
    const fs = U.clamp(z * 0.28, 8, 13);
    c.font = '600 ' + fs + 'px system-ui, sans-serif';
    const name = t.name.length > 14 ? t.name.slice(0, 13) + '…' : t.name, hp = t.hp > 0 ? ' ♥' + t.hp : '';
    const nw = c.measureText(name).width, hw = hp ? c.measureText(hp).width : 0;
    const w = nw + hw + fs, h = fs + 5, cx = px + t.w * z / 2, y = above ? py - h - 1 : py + t.h * z + 1;
    c.fillStyle = 'rgba(12,8,18,.88)'; rr(c, cx - w / 2, y, w, h, h / 2); c.fill();
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillStyle = '#f1eaf8'; c.fillText(name, cx - w / 2 + fs / 2, y + h / 2 + 0.5);
    if (hp) { c.fillStyle = '#ff9d8c'; c.fillText(hp, cx - w / 2 + fs / 2 + nw, y + h / 2 + 0.5); }
  }

  /* Draws the board in pixels at z per cell. screen adds DM overlays and, in Player View, fog. */
  function drawScene(c, z, screen, ts) {
    drawBackground(c, z);
    drawTiles(c, z);
    drawProps(c, z, screen);
    drawGrid(c, z);
    if (screen && z >= 20) drawCoords(c, z);
    drawWalls(c, z);
    const vis = screen && fogActive() ? visible() : null;
    if (vis) {
      c.save(); c.beginPath(); c.rect(0, 0, S.cols * z, S.rows * z); c.clip();
      c.imageSmoothingEnabled = true;
      c.drawImage(fogMask, -FOG_MARGIN * z, -FOG_MARGIN * z, (S.cols + 2 * FOG_MARGIN) * z, (S.rows + 2 * FOG_MARGIN) * z);
      c.restore();
    }
    const g = screen ? gesture : null, dragId = g && g.type === 'drag' && g.moved ? g.tok : null;
    const lab = labelPlacement(), list = drawOrder();
    const vx0 = screen ? -view.x / z - 1 : -Infinity, vy0 = screen ? -view.y / z - 1 : -Infinity;
    const vx1 = screen ? (cw - view.x) / z + 1 : Infinity, vy1 = screen ? (ch - view.y) / z + 1 : Infinity;
    const shown = [];
    for (const t of list) {
      if (t.id === dragId || (vis && !tokVisible(t, vis))) continue;
      const p = screen ? (rpos.get(t.id) || t) : t;
      if (p.x > vx1 || p.y > vy1 || p.x + t.w < vx0 || p.y + t.h < vy0) continue;
      shown.push(t, p);
      drawToken(c, z, t, p.x * z, p.y * z, 1);
    }
    for (let i = 0; i < shown.length; i += 2) drawLabel(c, z, shown[i], shown[i + 1].x * z, shown[i + 1].y * z, lab.get(shown[i].id));
    if (!screen) return;

    const cur = tok(S.initCurrent);
    if (cur && cur.id !== dragId && !(vis && !tokVisible(cur, vis))) {
      const p = rpos.get(cur.id) || cur, k = (Math.sin(ts / 280) + 1) / 2, o = 2 + 3 * k;
      c.strokeStyle = 'rgba(240,217,138,' + (0.45 + 0.55 * k) + ')'; c.lineWidth = 2 + 2 * k;
      rr(c, p.x * z - o, p.y * z - o, cur.w * z + 2 * o, cur.h * z + 2 * o, z * 0.2 + o); c.stroke();
      const fs = U.clamp(z * 0.42, 11, 24), my = p.y * z - (lab.get(cur.id) ? fs + 12 : 5) - 3 * k;
      c.font = fs + 'px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.lineWidth = 3; c.strokeStyle = 'rgba(12,8,18,.9)'; c.strokeText('▼', (p.x + cur.w / 2) * z, my);
      c.fillStyle = '#f0d98a'; c.fillText('▼', (p.x + cur.w / 2) * z, my);
    }
    const sel = tok(ui.sel);
    if (sel && sel.id !== dragId && !(vis && !tokVisible(sel, vis))) {
      const p = rpos.get(sel.id) || sel, x = p.x * z - 3, y = p.y * z - 3, w = sel.w * z + 6, h = sel.h * z + 6, b = Math.min(12, z * 0.3);
      c.strokeStyle = '#f0d98a'; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.strokeRect(x, y, w, h); c.setLineDash([]);
      c.lineWidth = 3; c.beginPath();
      c.moveTo(x, y + b); c.lineTo(x, y); c.lineTo(x + b, y);
      c.moveTo(x + w - b, y); c.lineTo(x + w, y); c.lineTo(x + w, y + b);
      c.moveTo(x + w, y + h - b); c.lineTo(x + w, y + h); c.lineTo(x + w - b, y + h);
      c.moveTo(x + b, y + h); c.lineTo(x, y + h); c.lineTo(x, y + h - b);
      c.stroke();
    }
    if (ui.mode === 'move' && !S.ended) {
      const hov = tok(ui.hover);
      for (const t of hov && hov !== sel ? [sel, hov] : [sel]) {
        if (!t || t.id === dragId || (vis && !tokVisible(t, vis))) continue;
        const p = rpos.get(t.id) || t, hs = Math.max(7, Math.min(12, z * 0.2));
        c.fillStyle = '#f0d98a'; c.strokeStyle = '#1b1305'; c.lineWidth = 1.5;
        rr(c, (p.x + t.w) * z - hs, (p.y + t.h) * z - hs, hs, hs, 2); c.fill(); c.stroke();
      }
    }
    if (ui.mode === 'build') {
      const sel = selProps(), ph = prop(ui.phover), one = sel.length === 1;
      for (const q of ph && sel.indexOf(ph) < 0 ? [ph].concat(sel) : sel) {
        const ps = sel.indexOf(q) >= 0 ? q : null;
        c.save(); c.translate(q.x * z, q.y * z); c.rotate(q.r * Math.PI / 180);
        c.strokeStyle = q === ps ? '#f0d98a' : 'rgba(240,217,138,.55)'; c.lineWidth = 1.5;
        if (q === ps) c.setLineDash([6, 4]);
        c.strokeRect(-q.w * z / 2 - 2, -q.h * z / 2 - 2, q.w * z + 4, q.h * z + 4); c.setLineDash([]);
        if (q === ps && one && !S.ended) {
          const hs = Math.max(8, Math.min(12, z * 0.2));
          c.fillStyle = '#f0d98a'; c.strokeStyle = '#1b1305';
          rr(c, q.w * z / 2 - hs / 2, q.h * z / 2 - hs / 2, hs, hs, 2); c.fill(); c.stroke();
        }
        c.restore();
      }
    }
    if (g && g.type === 'pbox') {
      c.fillStyle = 'rgba(240,217,138,.12)'; c.strokeStyle = '#f0d98a'; c.lineWidth = 1.5; c.setLineDash([5, 4]);
      c.fillRect(g.x1 * z, g.y1 * z, (g.x2 - g.x1) * z, (g.y2 - g.y1) * z); c.strokeRect(g.x1 * z, g.y1 * z, (g.x2 - g.x1) * z, (g.y2 - g.y1) * z); c.setLineDash([]);
    }
    drawMeasure(c, z);
    if (ui.mode === 'erase' && ui.hoverWall) {
      const w = S.walls.find(w => w.id === ui.hoverWall);
      if (w) {
        c.lineCap = 'round'; c.strokeStyle = 'rgba(255,90,70,.9)'; c.lineWidth = Math.max(4, z * 0.2);
        c.beginPath(); c.moveTo(w.x1 * z, w.y1 * z); c.lineTo(w.x2 * z, w.y2 * z); c.stroke(); c.lineCap = 'butt';
      }
    }
    if (g && g.type === 'wall') {
      c.strokeStyle = g.door ? '#e2b13c' : '#f0d98a'; c.lineWidth = Math.max(2.5, z * 0.1); c.setLineDash([8, 6]); c.lineCap = 'round';
      c.beginPath(); c.moveTo(g.x1 * z, g.y1 * z); c.lineTo(g.x2 * z, g.y2 * z); c.stroke(); c.setLineDash([]); c.lineCap = 'butt';
      c.fillStyle = '#f0d98a';
      for (const q of [[g.x1, g.y1], [g.x2, g.y2]]) { c.beginPath(); c.arc(q[0] * z, q[1] * z, Math.max(3, z * 0.09), 0, Math.PI * 2); c.fill(); }
    }
    if (dragId) {
      const t = tok(dragId);
      if (t) {
        const tx = U.clamp(Math.round(g.fx), 0, S.cols - t.w), ty = U.clamp(Math.round(g.fy), 0, S.rows - t.h);
        c.fillStyle = U.rgba(t.color, 0.3); c.fillRect(tx * z, ty * z, t.w * z, t.h * z);
        c.strokeStyle = U.rgba(t.color, 0.95); c.lineWidth = 2; c.setLineDash([5, 4]); c.strokeRect(tx * z + 1, ty * z + 1, t.w * z - 2, t.h * z - 2); c.setLineDash([]);
        drawToken(c, z, t, g.fx * z, g.fy * z, 0.82);
      }
    }
  }

  let raf = 0;
  function requestRender() { if (!raf && active) raf = requestAnimationFrame(frame); }
  function frame(ts) {
    raf = 0;
    if (!active || !S) return;
    let anim = false;
    for (const t of S.tokens) {
      const r = rpos.get(t.id);
      if (!r) { rpos.set(t.id, { x: t.x, y: t.y }); continue; }
      const dx = t.x - r.x, dy = t.y - r.y;
      if (dx || dy) {
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) { r.x = t.x; r.y = t.y; }
        else { r.x += dx * 0.28; r.y += dy * 0.28; anim = true; }
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#08060d'; ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(dpr, 0, 0, dpr, view.x * dpr, view.y * dpr);
    drawScene(ctx, view.z, true, ts);
    if (anim || tok(S.initCurrent)) requestRender();
  }

  /* ---------- Hit testing ---------- */
  const sp = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const wp = p => ({ x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z });
  function hitToken(w) {
    const o = drawOrder(), vis = fogActive() ? visible() : null;
    for (let i = o.length - 1; i >= 0; i--) {
      const t = o[i];
      if (w.x >= t.x && w.x < t.x + t.w && w.y >= t.y && w.y < t.y + t.h && !(vis && !tokVisible(t, vis))) return t;
    }
    return null;
  }
  function hitHandle(w, touch) {
    const r = Math.max(0.22, (touch ? 18 : 11) / view.z);
    for (const t of [tok(ui.sel), touch ? null : tok(ui.hover)]) {
      if (!t) continue;
      const hx = t.x + t.w, hy = t.y + t.h;
      if (w.x >= hx - r && w.x <= hx + r * 0.3 && w.y >= hy - r && w.y <= hy + r * 0.3) return t;
    }
    return null;
  }
  function hitWall(w) {
    let best = null, bd = Math.max(0.18, 9 / view.z);
    for (const s of S.walls) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
      const k = l2 ? U.clamp(((w.x - s.x1) * dx + (w.y - s.y1) * dy) / l2, 0, 1) : 0;
      const d = Math.hypot(w.x - s.x1 - k * dx, w.y - s.y1 - k * dy);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function doorAt(w) { const d = S.walls.some(x => x.door) ? hitWall(w) : null; return d && d.door ? d : null; }
  function toggleDoor(id) {
    const d = S.walls.find(w => w.id === id);
    if (!d || !d.door || !canEdit()) return;
    d.open = !d.open; changed(); log('You ' + (d.open ? 'opened' : 'closed') + ' a door');
  }
  const corner = w => ({ x: U.clamp(Math.round(w.x), 0, S.cols), y: U.clamp(Math.round(w.y), 0, S.rows) });

  /* ---------- Pointer input ---------- */
  function setCursor(c) { if (canvas.style.cursor !== c) canvas.style.cursor = c; }
  function idleCursor(w) {
    if (ui.mode === 'walls' || ui.mode === 'measure') return setCursor('crosshair');
    if (ui.mode === 'erase') return setCursor(ui.hoverWall ? 'pointer' : 'default');
    if (ui.mode === 'build') {
      if (ui.build.tool !== 'select') return setCursor('crosshair');
      if (!S.ended && hitPropHandle(w, false)) return setCursor('nwse-resize');
      return setCursor(ui.phover ? 'grab' : 'default');
    }
    if (!S.ended && hitHandle(w, false)) return setCursor('nwse-resize');
    setCursor(ui.hover ? 'grab' : doorAt(w) ? 'pointer' : 'default');
  }
  function select(id) {
    if (ui.sel === id) return;
    ui.sel = id; updateBanner(); requestRender();
  }
  function cancelGesture() {
    if (gesture && gesture.type === 'resize') { const t = tok(gesture.tok); if (t) { t.w = gesture.w0; t.h = gesture.h0; ver++; } }
    const g = gesture;
    gesture = null;
    if (g) endDesign(g, true);
    requestRender();
  }
  const pan = (e, p) => { gesture = { type: 'pan', id: e.pointerId, lx: p.x, ly: p.y }; setCursor('grabbing'); };

  canvas.addEventListener('pointerdown', e => {
    if (!active) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    const p = sp(e);
    ptrs.set(e.pointerId, p);
    if (ptrs.size === 2) {
      cancelGesture();
      const a = [...ptrs.values()], mid = { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 }, m = wp(mid);
      gesture = { type: 'pinch', d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, z: view.z, wx: m.x, wy: m.y };
      return;
    }
    if (ptrs.size > 2) return;
    const w = wp(p), touch = e.pointerType !== 'mouse';
    if (e.button === 1 || e.button === 2 || DISPLAY) return pan(e, p);
    if (ui.mode === 'measure') {
      const o = measureStart(w);
      gesture = { type: 'measure', id: e.pointerId, sx: p.x, sy: p.y, ox: o.x, oy: o.y, moved: false };
    } else if (ui.mode === 'move') {
      const hh = hitHandle(w, touch);
      if (hh) {
        if (!canEdit()) return;
        select(hh.id);
        gesture = { type: 'resize', id: e.pointerId, tok: hh.id, w0: hh.w, h0: hh.h };
        return;
      }
      const t = hitToken(w);
      if (t) {
        select(t.id);
        gesture = { type: 'drag', id: e.pointerId, tok: t.id, ox: w.x - t.x, oy: w.y - t.y, sx: p.x, sy: p.y, moved: false, fx: t.x, fy: t.y };
        return;
      }
      select(null); pan(e, p);
      const d = doorAt(w);
      if (d) { gesture.door = d.id; gesture.sx = p.x; gesture.sy = p.y; }
    } else if (ui.mode === 'build') {
      const b = ui.build;
      if (b.tool === 'select') {
        const hh = hitPropHandle(w, touch);
        if (hh) {
          if (!canEdit()) return;
          const an = toWorld(hh, -hh.w / 2, -hh.h / 2);
          gesture = { type: 'presize', id: e.pointerId, prop: hh.id, o: { x: hh.x, y: hh.y, w: hh.w, h: hh.h }, ax: an.x, ay: an.y, done: false };
          return;
        }
        const hp = hitProp(w), more = e.shiftKey || e.ctrlKey || e.metaKey;
        if (hp && more) { // add to, or take out of, the selection
          const i = ui.psels.indexOf(hp.id);
          if (i >= 0) ui.psels.splice(i, 1); else ui.psels.push(hp.id);
          renderBuildState(); requestRender();
          return;
        }
        if (hp) {
          if (ui.psels.indexOf(hp.id) < 0) selectProp(hp.id);
          const os = {};
          for (const q of selProps()) os[q.id] = { x: q.x, y: q.y };
          gesture = { type: 'pdrag', id: e.pointerId, prop: hp.id, ox: w.x - hp.x, oy: w.y - hp.y, sx: p.x, sy: p.y, os, done: false };
          return;
        }
        if (more || b.box) { gesture = { type: 'pbox', id: e.pointerId, x1: w.x, y1: w.y, x2: w.x, y2: w.y, add: more }; return; }
        selectProp(null); return pan(e, p);
      }
      if (w.x < 0 || w.y < 0 || w.x > S.cols || w.y > S.rows || !canEdit()) return pan(e, p);
      if (b.tool === 'object') return placeObject(w);
      if (b.tool === 'group') {
        const gr = groups.find(x => x.id === b.key);
        if (gr && stamp(gr.items, w, 'the group ' + gr.name) && !b.several) setTool('select');
        return;
      }
      gesture = { type: 'paint', id: e.pointerId, lx: null, ly: null, dirty: false };
      paintCells(gesture, w);
    } else if (ui.mode === 'walls') {
      if (!canEdit()) return pan(e, p);
      const c = corner(w);
      gesture = { type: 'wall', id: e.pointerId, x1: c.x, y1: c.y, x2: c.x, y2: c.y, door: ui.wallKind === 'door' };
      requestRender();
    } else {
      const wl = hitWall(w);
      if (!wl) return pan(e, p);
      if (!canEdit()) return;
      pushUndo(); S.walls = S.walls.filter(x => x !== wl); ui.hoverWall = null;
      designChanged(); log('You erased a ' + (wl.door ? 'door' : 'wall'));
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (!active) return;
    const p = sp(e), w = wp(p);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);
    if (e.pointerType === 'mouse') lastW = w;
    const g = gesture;
    if (g && g.type === 'pinch') {
      if (ptrs.size < 2) return;
      const a = [...ptrs.values()], lim = zLimits();
      view.z = U.clamp(g.z * Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) / g.d, lim[0], lim[1]);
      view.x = (a[0].x + a[1].x) / 2 - g.wx * view.z; view.y = (a[0].y + a[1].y) / 2 - g.wy * view.z;
      autoFit = false; clampView(); requestRender();
      return;
    }
    if (!g) {
      if (e.pointerType !== 'mouse' || DISPLAY) return;
      const build = ui.mode === 'build', h = build ? null : hitToken(w), hid = h ? h.id : null;
      const hw = ui.mode === 'erase' ? hitWall(w) : null, hwid = hw ? hw.id : null;
      const hq = build && ui.build.tool === 'select' ? hitProp(w) : null, hqid = hq ? hq.id : null;
      if (hid !== ui.hover || hwid !== ui.hoverWall || hqid !== ui.phover) { ui.hover = hid; ui.hoverWall = hwid; ui.phover = hqid; requestRender(); }
      idleCursor(w);
      return;
    }
    if (g.id !== e.pointerId) return;
    if (g.type === 'pan') {
      view.x += p.x - g.lx; view.y += p.y - g.ly; g.lx = p.x; g.ly = p.y;
      autoFit = false; clampView(); requestRender();
    } else if (g.type === 'drag') {
      if (!g.moved) {
        if (Math.hypot(p.x - g.sx, p.y - g.sy) < 5) return;
        if (!canEdit()) { gesture = null; return; }
        g.moved = true; setCursor('grabbing');
      }
      const t = tok(g.tok);
      if (!t) { gesture = null; return; }
      g.fx = U.clamp(w.x - g.ox, -0.4, S.cols - t.w + 0.4); g.fy = U.clamp(w.y - g.oy, -0.4, S.rows - t.h + 0.4);
      requestRender();
    } else if (g.type === 'resize') {
      const t = tok(g.tok);
      if (!t) { gesture = null; return; }
      const nw = U.clamp(Math.round(w.x - t.x), 1, Math.min(8, S.cols - t.x)), nh = U.clamp(Math.round(w.y - t.y), 1, Math.min(8, S.rows - t.y));
      if (nw !== t.w || nh !== t.h) { t.w = nw; t.h = nh; ver++; requestRender(); }
      setCursor('nwse-resize');
    } else if (g.type === 'wall') {
      const c = corner(w);
      if (c.x !== g.x2 || c.y !== g.y2) { g.x2 = c.x; g.y2 = c.y; requestRender(); }
    } else if (g.type === 'measure') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 5) return;
      g.moved = true;
      const end = ui.shape === 'ruler' ? measureStart(w) : w;
      setMeasure({ shape: ui.shape, x1: g.ox, y1: g.oy, x2: end.x, y2: end.y });
    } else if (g.type === 'paint') {
      paintCells(g, w);
    } else if (g.type === 'pdrag') {
      const q = prop(g.prop);
      if (!q) { gesture = null; return; }
      if (!g.done) {
        if (Math.hypot(p.x - g.sx, p.y - g.sy) < 5) return;
        if (!canEdit()) { gesture = null; return; }
        pushUndo(); g.done = true; setCursor('grabbing');
      }
      q.x = w.x - g.ox; q.y = w.y - g.oy; snapCentre(q);
      const dx = q.x - g.os[q.id].x, dy = q.y - g.os[q.id].y; // the other selected objects follow the dragged one
      for (const id of Object.keys(g.os)) { const o = id === q.id ? null : prop(id); if (o) { o.x = U.clamp(g.os[id].x + dx, 0, S.cols); o.y = U.clamp(g.os[id].y + dy, 0, S.rows); } }
      requestRender();
    } else if (g.type === 'pbox') {
      g.x2 = w.x; g.y2 = w.y; requestRender();
    } else if (g.type === 'presize') {
      const q = prop(g.prop);
      if (!q) { gesture = null; return; }
      const a = -q.r * Math.PI / 180, dx = w.x - g.ax, dy = w.y - g.ay, cs = Math.cos(a), sn = Math.sin(a);
      const lx = dx * cs - dy * sn, ly = dx * sn + dy * cs, st = ui.build.snap ? 0.5 : 0.05, snap = v => Math.round(v / st) * st;
      let nw, nh;
      if (ui.build.keep && !e.shiftKey) {
        const k = Math.max(lx / g.o.w, ly / g.o.h, 0);
        if (g.o.w >= g.o.h) { nw = Math.max(st, snap(g.o.w * k)); nh = nw * g.o.h / g.o.w; }
        else { nh = Math.max(st, snap(g.o.h * k)); nw = nh * g.o.w / g.o.h; }
        const lo = Math.min(nw, nh), hi = Math.max(nw, nh);
        if (lo < K.MIN_SIZE) { nw *= K.MIN_SIZE / lo; nh *= K.MIN_SIZE / lo; }
        else if (hi > K.MAX_SIZE) { nw *= K.MAX_SIZE / hi; nh *= K.MAX_SIZE / hi; }
      } else { nw = U.clamp(snap(lx), K.MIN_SIZE, K.MAX_SIZE); nh = U.clamp(snap(ly), K.MIN_SIZE, K.MAX_SIZE); }
      if (Math.abs(nw - q.w) > 1e-6 || Math.abs(nh - q.h) > 1e-6) {
        if (!g.done) { pushUndo(); g.done = true; }
        q.w = nw; q.h = nh;
        const ra = q.r * Math.PI / 180, c2 = Math.cos(ra), s2 = Math.sin(ra);
        q.x = g.ax + nw / 2 * c2 - nh / 2 * s2; q.y = g.ay + nw / 2 * s2 + nh / 2 * c2;
        renderBuildState(); requestRender();
      }
      setCursor('nwse-resize');
    }
  });

  function pointerEnd(e) {
    if (!active) return;
    const had = ptrs.delete(e.pointerId), g = gesture;
    if (!g || !had) return;
    if (g.type === 'pinch') { if (ptrs.size < 2) gesture = null; return; }
    if (g.id !== e.pointerId) return;
    gesture = null;
    const cancelled = e.type === 'pointercancel';
    if (endDesign(g, cancelled)) { /* a build gesture, already finished */ }
    else if (g.type === 'measure') { if (!g.moved && !cancelled) setMeasure(null); }
    else if (g.type === 'pan') { const q = sp(e); if (g.door && !cancelled && Math.hypot(q.x - g.sx, q.y - g.sy) < 5) toggleDoor(g.door); }
    else if (g.type === 'drag' && !g.moved && !cancelled) {
      /* A second press on the same token within half a second opens its sheet. */
      const now = Date.now();
      if (lastTap.id === g.tok && now - lastTap.at < 500) { lastTap.id = null; B.mon.sheet(g.tok); } else { lastTap.id = g.tok; lastTap.at = now; }
    } else if (g.type === 'drag' && g.moved && !cancelled) {
      const t = tok(g.tok);
      if (t) {
        const nx = U.clamp(Math.round(g.fx), 0, S.cols - t.w), ny = U.clamp(Math.round(g.fy), 0, S.rows - t.h);
        rpos.set(t.id, { x: g.fx, y: g.fy });
        if (nx !== t.x || ny !== t.y) { pushUndo(); t.x = nx; t.y = ny; designChanged(); log('You moved ' + t.name + ' to ' + colName(nx) + (ny + 1)); }
      }
    } else if (g.type === 'resize') {
      const t = tok(g.tok);
      if (t && cancelled) { t.w = g.w0; t.h = g.h0; ver++; }
      else if (t && (t.w !== g.w0 || t.h !== g.h0)) {
        const nw = t.w, nh = t.h;
        t.w = g.w0; t.h = g.h0; pushUndo(); t.w = nw; t.h = nh; // the undo step holds the size before the drag
        designChanged(); log('You resized ' + t.name + ' to ' + t.w + ' × ' + t.h); renderInit();
      }
    } else if (g.type === 'wall' && !cancelled && (g.x1 !== g.x2 || g.y1 !== g.y2)) {
      if (S.walls.length >= MAX_WALLS) toast('The table already holds ' + MAX_WALLS + ' walls. Erase one to draw another.', true);
      else {
        pushUndo();
        S.walls.push(g.door ? { id: U.uid(), x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, door: true, open: false } : { id: U.uid(), x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 });
        designChanged(); log(g.door ? 'You drew a door' : 'You drew a wall');
      }
    }
    if (e.pointerType === 'mouse') idleCursor(wp(sp(e))); else setCursor('default');
    requestRender();
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') lastW = null;
    if (e.pointerType === 'mouse' && !gesture && (ui.hover || ui.hoverWall || ui.phover)) { ui.hover = null; ui.hoverWall = null; ui.phover = null; requestRender(); }
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('auxclick', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    if (!active) return;
    e.preventDefault();
    const p = sp(e), dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(p.x, p.y, Math.exp(-U.clamp(dy, -240, 240) * 0.0016));
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (confirmDone) return confirmDone(false);
      if (modalOpen()) return closeHelp();
      if (wrap.classList.contains('full')) return setFull(false);
      if ($('sidebar').classList.contains('open')) return openSide(false);
      if (active && ui.measure && !DISPLAY) setMeasure(null);
      return;
    }
    if (!active || modalOpen() || e.altKey) return;
    if (DISPLAY && !/^[-+=_fF]$/.test(e.key)) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) stepHistory(redo, undo); else stepHistory(undo, redo); }
      else if (k === 'y') { e.preventDefault(); stepHistory(redo, undo); }
      else if (ui.mode === 'build' && 'cxvda'.indexOf(k) >= 0 && k.length === 1) {
        e.preventDefault();
        if (k === 'v') { if (canEdit()) paste(); }
        else if (k === 'a') { setTool('select'); ui.psels = S.props.map(p => p.id); renderBuildState(); requestRender(); }
        else propAct(k === 'c' ? 'copy' : k === 'x' ? 'cut' : 'dup');
      }
      return;
    }
    if (ui.mode === 'build') {
      if ((e.key === 'Delete' || e.key === 'Backspace') && ui.psel) { e.preventDefault(); return propAct('del'); }
      if ((e.key === 'r' || e.key === 'R') && ui.psel) return propAct(e.shiftKey ? 'rotl' : 'rotr');
      if (e.key === 'Delete' || e.key === 'Backspace') return;
    }
    if (e.key === '+' || e.key === '=') zoomAt(cw / 2, ch / 2, 1.25);
    else if (e.key === '-' || e.key === '_') zoomAt(cw / 2, ch / 2, 0.8);
    else if (e.key === 'f' || e.key === 'F') fit();
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      const id = ui.hover || ui.sel;
      if (id) { e.preventDefault(); removeToken(id); }
    }
  });

  /* ---------- Tokens ---------- */
  function initOrder() {
    return S.tokens.filter(t => t.inInit).sort((a, b) => (S.initAsc ? a.init - b.init : b.init - a.init) || a.name.localeCompare(b.name));
  }
  function dropFromInit(t) {
    if (S.initCurrent === t.id) {
      const o = initOrder(), i = o.indexOf(t);
      S.initCurrent = o.length > 1 ? o[(i + 1) % o.length].id : null;
    }
    t.inInit = false;
  }
  function removeToken(id) {
    const t = tok(id);
    if (!t || !canEdit()) return;
    pushUndo();
    if (t.inInit) dropFromInit(t);
    S.tokens = S.tokens.filter(x => x !== t);
    rpos.delete(id);
    if (ui.sel === id) ui.sel = null;
    if (ui.hover === id) ui.hover = null;
    if (gesture && gesture.tok === id) gesture = null;
    designChanged(); log('You removed ' + t.name); renderInit(); updateBanner();
  }
  /* Finds free cells for new tokens, nearest the middle of the current view first. */
  function placer() {
    const C = S.cols, R = S.rows, occ = new Uint8Array(C * R);
    const mark = t => { for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) occ[y * C + x] = 1; };
    S.tokens.forEach(mark);
    const cx = U.clamp((cw / 2 - view.x) / view.z, 0, C), cy = U.clamp((ch / 2 - view.y) / view.z, 0, R);
    const cells = [];
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) cells.push([x, y, (x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy)]);
    cells.sort((a, b) => a[2] - b[2]);
    return {
      mark,
      find(w, h) {
        for (const c of cells) {
          const x = c[0] - (w >> 1), y = c[1] - (h >> 1);
          if (x < 0 || y < 0 || x + w > C || y + h > R) continue;
          let ok = true;
          for (let yy = y; ok && yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (occ[yy * C + xx]) { ok = false; break; }
          if (ok) return { x, y };
        }
        return { x: U.clamp(Math.round(cx - w / 2), 0, C - w), y: U.clamp(Math.round(cy - h / 2), 0, R - h) };
      }
    };
  }
  /* specs: token-like objects. A spec without a valid x and y lands on a free cell. */
  function addTokens(specs) {
    const pl = placer(), added = [];
    if (specs.length) pushUndo();
    for (const s of specs) {
      const t = U.token(Object.assign({}, s, { id: '' }), S.cols, S.rows);
      if (!Number.isFinite(U.num(s.x, NaN)) || !Number.isFinite(U.num(s.y, NaN))) { const p = pl.find(t.w, t.h); t.x = p.x; t.y = p.y; }
      pl.mark(t); S.tokens.push(t); added.push(t);
    }
    if (added.length) { designChanged(); renderInit(); }
    return added;
  }
  const lastTap = { id: null, at: 0 };
  /* Changes one token from its sheet, as one step for Undo. */
  function updateToken(id, patch) {
    const i = S.tokens.findIndex(t => t.id === id);
    if (i < 0) return;
    const old = S.tokens[i], next = U.token(Object.assign({}, old, patch), S.cols, S.rows);
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    pushUndo(); S.tokens[i] = next;
    designChanged(); renderInit(); updateBanner(); requestRender();
    log('You changed ' + next.name);
  }
  /* What the monster library and the token sheet may do to the open table. */
  B.table = {
    active: () => active && !!S && !DISPLAY, canEdit, toast, addTokens, update: updateToken, redisplay: () => queueDisplay(), resendReveal: () => { if (netSent) netSent.reveal = undefined; queueDisplay(); },
    token: id => { const t = tok(id); return t ? Object.assign({}, t) : null; },
    selected: () => { const t = tok(ui.sel); return t ? Object.assign({}, t) : null; },
    rules: () => S.rules,
    setRules(v) { if ((v === '5.1' || v === '5.2') && S.rules !== v) { S.rules = v; changed(); } }
  };
  function addFromLibrary(key) {
    const it = B.libItem(key);
    if (!it || !canEdit()) return;
    addTokens([{ name: it.name, color: it.color, img: 'lib:' + key, hp: it.hp, vision: it.vision, w: it.w, h: it.h }]);
    toast(it.name + ' placed on the map');
    log('You added ' + it.name + ' to the map');
  }
  function parseCustom(text) {
    text = text.trim();
    if (!text) throw new Error('Paste at least one character first.');
    let rows;
    if (text[0] === '[' || text[0] === '{') {
      let j;
      try { j = JSON.parse(text); } catch (e) { throw new Error('The structured list is not valid. Check its brackets, quotes and commas.'); }
      if (!Array.isArray(j)) j = Array.isArray(j.tokens) ? j.tokens : [j];
      rows = j.map((o, i) => {
        if (!o || typeof o !== 'object') throw new Error('Item ' + (i + 1) + ' is not a character. Each item needs at least a name.');
        const pick = (...k) => { for (const n of k) if (o[n] != null && o[n] !== '') return o[n]; };
        return { at: 'Item ' + (i + 1), name: o.name, hp: o.hp, vision: o.vision, color: pick('color', 'colour'), img: pick('portrait', 'img', 'image'),
          w: pick('w', 'width', 'size'), h: pick('h', 'height', 'size'), x: o.x, y: o.y, init: o.init };
      });
    } else {
      rows = text.split(/\r?\n/).map((line, i) => ({ line, at: 'Line ' + (i + 1) })).filter(r => r.line.trim()).map(r => {
        const f = r.line.split('|').map(s => s.trim());
        return { at: r.at, name: f[0], hp: f[1] || undefined, vision: f[2] || undefined, color: f[3] || undefined, img: f.slice(4).join('|') || undefined };
      });
    }
    if (!rows.length) throw new Error('No characters were found. Add one per line, starting with a name.');
    if (rows.length > 300) throw new Error('That is ' + rows.length + ' characters. Add up to 300 at a time.');
    return rows.map(r => {
      if (typeof r.name !== 'string' && typeof r.name !== 'number' || !String(r.name).trim()) throw new Error(r.at + ' has no name. Each character starts with a name.');
      const numField = (v, label, lo, hi) => {
        if (v === undefined || v === null) return undefined;
        const n = U.num(v, NaN);
        if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(r.at + ': ' + label + ' "' + v + '" must be a number from ' + lo + ' to ' + hi + '.');
        return n;
      };
      let color;
      if (r.color !== undefined) { color = U.colour(String(r.color)); if (!color) throw new Error(r.at + ': colour "' + r.color + '" is not known. Use a name such as red or blue, or a code such as #7a4fd0.'); }
      return {
        name: String(r.name), hp: numField(r.hp, 'HP', 0, 99999), vision: numField(r.vision, 'vision', 0, 60), color,
        img: r.img === undefined ? '' : String(r.img), w: numField(r.w, 'size', 1, 8), h: numField(r.h, 'size', 1, 8),
        x: numField(r.x, 'x', 0, 999), y: numField(r.y, 'y', 0, 999), init: numField(r.init, 'initiative', 0, 999)
      };
    });
  }
  function addCustom() {
    const box = $('customBox'), err = $('customErr');
    err.hidden = true;
    if (!canEdit()) return;
    let specs;
    try { specs = parseCustom(box.value); }
    catch (e) { err.textContent = e.message; err.hidden = false; toast(e.message, true); return; }
    const n = addTokens(specs).length, msg = n + ' token' + (n === 1 ? '' : 's');
    box.value = '';
    toast(msg + ' added to the map');
    log('You added ' + msg + ' to the map');
  }

  /* ---------- Panels ---------- */
  function renderLibrary() {
    $('library').innerHTML = B.LIB.map(sec => '<div class="lib-title">' + U.esc(sec.title) + '</div><div class="lib-grid">' + sec.items.map(it =>
      '<button class="card" data-key="' + it.key + '" style="--c:' + it.color + '" title="Add ' + U.esc(it.name) + '"><img alt="" src="' + B.portraits[it.key] + '"><b>' + U.esc(it.name) + '</b><span>' + U.esc(it.sub) + '<br>HP ' + it.hp + ', vision ' + it.vision + '</span></button>'
    ).join('') + '</div>').join('');
  }
  function renderMapPicker() {
    const el = $('mapPicker');
    if (!el.children.length) {
      el.innerHTML = B.maps.list.map(m => '<button class="map-opt" data-map="' + m.id + '"><img alt="" src="' + B.maps.thumb(m.id) + '"><span>' + U.esc(m.name) + '</span></button>').join('');
    }
    for (const b of el.children) b.classList.toggle('on', S.map.id === b.dataset.map);
  }
  function setMap(id) {
    if (!canEdit() || S.map.id === id) return;
    S.map = { id, name: B.maps.name(id), src: null };
    refreshBg(); changed(); renderMapPicker();
    log('Map changed'); toast('Map changed to ' + S.map.name);
  }
  function renderBoard() {
    if (document.activeElement !== $('boardCols')) $('boardCols').value = S.cols;
    if (document.activeElement !== $('boardRows')) $('boardRows').value = S.rows;
    $('boardNow').textContent = 'The board is ' + S.cols + ' × ' + S.rows + ' cells. Each side takes ' + B.io.MIN_SIDE + ' to ' + B.io.MAX_SIDE + ' cells.';
  }
  /* Keeps the part of a wall that lies on a cols x rows board, or returns null. */
  function clipWall(w, cols, rows) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    let t0 = 0, t1 = 1;
    for (const e of [[-dx, w.x1], [dx, cols - w.x1], [-dy, w.y1], [dy, rows - w.y1]]) {
      if (e[0] === 0) { if (e[1] < 0) return null; continue; }
      const r = e[1] / e[0];
      if (e[0] < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
    const r3 = n => Math.round(n * 1000) / 1000, o = { id: w.id, door: w.door, open: w.open, x1: r3(w.x1 + t0 * dx), y1: r3(w.y1 + t0 * dy), x2: r3(w.x1 + t1 * dx), y2: r3(w.y1 + t1 * dy) };
    if (!o.door) { delete o.door; delete o.open; }
    return Math.abs(o.x1 - o.x2) < 1e-4 && Math.abs(o.y1 - o.y2) < 1e-4 ? null : o;
  }
  async function resizeBoard() {
    if (!canEdit()) return;
    const cols = U.int($('boardCols').value, B.io.MIN_SIDE, B.io.MAX_SIDE, S.cols), rows = U.int($('boardRows').value, B.io.MIN_SIDE, B.io.MAX_SIDE, S.rows);
    $('boardCols').value = cols; $('boardRows').value = rows;
    if (cols === S.cols && rows === S.rows) return toast('The board is already ' + cols + ' × ' + rows + ' cells.', true);
    const a = $('boardAnchor').value, shift = d => a === 'end' ? 0 : a === 'start' ? d : Math.floor(d / 2), dx = shift(cols - S.cols), dy = shift(rows - S.rows);
    const tiles = {};
    for (const k of Object.keys(S.tiles)) {
      const i = k.indexOf(','), x = +k.slice(0, i) + dx, y = +k.slice(i + 1) + dy;
      if (x >= 0 && y >= 0 && x < cols && y < rows) tiles[x + ',' + y] = S.tiles[k];
    }
    const props = S.props.map(p => Object.assign({}, p, { x: p.x + dx, y: p.y + dy })).filter(p => p.x >= 0 && p.y >= 0 && p.x <= cols && p.y <= rows);
    const walls = S.walls.map(w => clipWall({ id: w.id, door: w.door, open: w.open, x1: w.x1 + dx, y1: w.y1 + dy, x2: w.x2 + dx, y2: w.y2 + dy }, cols, rows)).filter(Boolean);
    const lost = [[Object.keys(S.tiles).length - Object.keys(tiles).length, 'painted tile'], [S.props.length - props.length, 'object'], [S.walls.length - walls.length, 'wall']].filter(l => l[0] > 0).map(l => plural(l[0], l[1]));
    const squeezed = S.tokens.filter(t => t.x + dx < 0 || t.y + dy < 0 || t.x + dx + t.w > cols || t.y + dy + t.h > rows).length;
    if (lost.length || squeezed) {
      const msg = 'A ' + cols + ' × ' + rows + ' board' + (lost.length ? ' removes ' + lost.join(', ') + ' that fall outside it' : '') + (squeezed ? (lost.length ? ' and' : '') + ' moves ' + plural(squeezed, 'token') + ' back inside the edge' : '') + '.';
      if (!(await ask(msg, 'Resize board')) || !S) return;
    }
    cancelGesture();
    S.tokens = S.tokens.map(t => U.token(Object.assign({}, t, { x: t.x + dx, y: t.y + dy }), cols, rows));
    S.tiles = tiles; S.props = props; S.walls = walls; S.cols = cols; S.rows = rows;
    undo = []; redo = []; tileDirty = true; rpos.clear(); fogKey = '';
    pruneSel();
    ui.phover = null; ui.hoverWall = null;
    fit(); changed(); renderBoard(); renderBuildState(); renderInit();
    log('Board resized to ' + cols + ' × ' + rows + ' cells'); toast('Board is now ' + cols + ' × ' + rows + ' cells');
  }
  function uploadMap(file) {
    if (!file || !canEdit()) return;
    if (!/^image\//.test(file.type)) { toast('That file is not an image. Choose a PNG, JPEG or WebP picture.', true); return; }
    const url = URL.createObjectURL(file);
    loadImage(url).then(img => {
      const a = S.cols / S.rows, iw = img.naturalWidth, ih = img.naturalHeight;
      let sw = iw, sh = ih;
      if (iw / ih > a) sw = ih * a; else sh = iw / a;
      const k = Math.min(1, 2200 / Math.max(sw, sh)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
      cv.getContext('2d').drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
      S.map = { id: 'custom', name: file.name.slice(0, 60), src: cv.toDataURL('image/jpeg', 0.86) };
      refreshBg(); changed(); renderMapPicker();
      log('Map changed'); toast('Your map was applied');
    }).catch(() => toast('That image could not be read. Try a PNG or JPEG file.', true)).then(() => URL.revokeObjectURL(url));
  }

  function renderInit() {
    const o = initOrder(), cur = tok(S.initCurrent);
    $('nowText').textContent = cur ? 'Now: ' + cur.name : 'No one in the tracker';
    $('btnNext').disabled = o.length === 0;
    const rest = S.tokens.filter(t => !t.inInit).sort((a, b) => a.name.localeCompare(b.name));
    const sel = $('initSelect'), keep = sel.value;
    sel.innerHTML = rest.length ? rest.map(t => '<option value="' + t.id + '">' + U.esc(t.name) + (t.hp > 0 ? ' (HP ' + t.hp + ')' : '') + '</option>').join('') : '<option value="">No tokens to add</option>';
    if (rest.some(t => t.id === keep)) sel.value = keep;
    $('btnInitAdd').disabled = !rest.length;
    $('initAsc').checked = !!S.initAsc;
    $('initList').innerHTML = o.length ? o.map(t =>
      '<div class="init-row' + (t.id === S.initCurrent ? ' cur' : '') + '" data-id="' + t.id + '"><span class="mark">' + (t.id === S.initCurrent ? '▶' : '') + '</span>' +
      '<input type="number" min="0" max="999" inputmode="numeric" value="' + t.init + '" aria-label="Initiative roll for ' + U.esc(t.name) + '">' +
      '<span class="nm">' + U.esc(t.name) + (t.w > 1 || t.h > 1 ? '<small>' + t.w + '×' + t.h + '</small>' : '') + '</span>' +
      '<span class="hp">' + (t.hp > 0 ? '♥ ' + t.hp : '') + '</span><button class="rm" aria-label="Remove ' + U.esc(t.name) + ' from initiative">✕</button></div>'
    ).join('') : '<div class="empty">Add tokens to start tracking turns.</div>';
  }
  function initAdd() {
    const t = tok($('initSelect').value);
    if (!t || !canEdit()) return;
    t.inInit = true;
    if (!t.init) t.init = 1 + Math.floor(Math.random() * 20);
    if (!tok(S.initCurrent)) S.initCurrent = t.id;
    changed(); renderInit(); log(t.name + ' joined initiative with a roll of ' + t.init);
  }
  function initNext() {
    const o = initOrder();
    if (!o.length || !canEdit()) return;
    const i = o.findIndex(t => t.id === S.initCurrent);
    S.initCurrent = o[(i + 1) % o.length].id;
    changed(); renderInit(); log('Turn: ' + tok(S.initCurrent).name);
  }

  function renderNotes() {
    const el = $('notesList');
    el.innerHTML = S.notes.length ? S.notes.map(n => '<div class="note"><div class="meta"><b>' + U.esc(n.name) + '</b><span>' + hhmm(n.t) + '</span></div><div class="txt">' + U.esc(n.text) + '</div></div>').join('')
      : '<div class="empty">No notes yet.</div>';
    el.scrollTop = el.scrollHeight;
  }
  function renderSession() {
    $('whoName').textContent = playerName;
    if (document.activeElement !== $('nameInput')) $('nameInput').value = playerName;
    if (document.activeElement !== $('tableName')) $('tableName').value = S.name;
    $('fogToggle').checked = !!S.fog;
    $('btnEnd').hidden = S.ended; $('btnStart').hidden = !S.ended;
    const pill = $('statusPill');
    pill.textContent = S.ended ? 'Table ended' : 'Local table';
    pill.classList.toggle('ended', S.ended);
    updateBanner();
  }
  function updateBanner() {
    const b = $('banner');
    let text = '', info = true;
    if (S.ended) { text = 'Session ended. Start a new session in the Session tab to edit the table.'; info = false; }
    else if (ui.pv) {
      const sel = tok(ui.sel);
      text = !S.fog ? 'Player View. Fog of war is off, so everything is visible.' : sel ? 'Player View: what ' + sel.name + ' sees' : 'Player View: what the party sees';
    }
    b.hidden = !text; b.textContent = text; b.classList.toggle('info', info);
    $('btnPV').setAttribute('aria-pressed', String(ui.pv));
  }
  function renderAll() { renderSession(); renderMapPicker(); renderBoard(); renderInit(); renderNotes(); renderLog(); renderBuildState(); }

  function setMode(m) {
    cancelGesture();
    ui.mode = m; ui.hoverWall = null; ui.hover = null; ui.phover = null;
    if (m !== 'build') ui.psel = null;
    for (const b of $('modeSeg').children) b.classList.toggle('on', b.dataset.mode === m);
    $('modeHint').textContent = m === 'build' ? buildHint() : HINTS[m];
    setCursor(m === 'walls' || m === 'measure' || (m === 'build' && ui.build.tool !== 'select') ? 'crosshair' : 'default');
    $('measureBar').hidden = m !== 'measure'; $('wallBar').hidden = m !== 'walls';
    if (m === 'build') { ensurePalettes(); if (ui.tab !== 'build') setTab('build'); }
    else renderBuildState();
    requestRender();
  }
  function openSide(on) { $('sidebar').classList.toggle('open', on); $('sideBack').classList.toggle('open', on); }
  function setTab(name) {
    if (phone.matches && ui.tab === name && $('sidebar').classList.contains('open') && setTab.clicked) return openSide(false);
    ui.tab = name;
    document.querySelectorAll('.tabs [role="tab"]').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
    if (name === 'build') ensurePalettes();
  }
  function setFull(on) {
    wrap.classList.toggle('full', on); $('btnExitFull').hidden = !on;
    $('btnFull').setAttribute('aria-pressed', String(on));
    resize();
  }

  /* ---------- Scene files ---------- */
  function download(name, blob) {
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function ioMsg(lines, err) {
    const el = $('ioMsg');
    el.hidden = !lines.length; el.classList.toggle('err', !!err);
    el.innerHTML = lines.map(l => '<div>' + U.esc(l) + '</div>').join('');
  }
  const SEPARATE = 'The receiving app needs the map image supplied separately.';
  function exportScene() {
    const fmt = $('exportFmt').value, lines = [], json = o => new Blob([JSON.stringify(o)], { type: 'application/json' });
    if (fmt === 'native') {
      download('battle-map-forge-scene.json', json(B.io.exportNative(S)));
      lines.push('Battle-Map-Forge scene downloaded with the complete table.');
    } else if (fmt === 'uvtt') {
      const ppg = Math.max(10, Math.min(70, Math.floor(4096 / Math.max(S.cols, S.rows))));
      let b64 = '';
      try {
        const cv = document.createElement('canvas');
        cv.width = S.cols * ppg; cv.height = S.rows * ppg;
        const c = cv.getContext('2d');
        drawBackground(c, ppg); drawTiles(c, ppg); drawProps(c, ppg, false);
        b64 = cv.toDataURL('image/png').split(',')[1] || '';
      } catch (e) { b64 = ''; }
      download('battle-map-forge-scene.uvtt', json(B.io.exportUVTT(S, b64, ppg)));
      lines.push('Universal VTT scene downloaded: ' + S.cols + ' × ' + S.rows + ' cells at ' + ppg + ' pixels per cell, ' + S.walls.length + ' walls.');
      if (S.map.id === 'dungeon' && !hasDesign(S)) lines.push('The plain grid has no map image, so the scene has a blank background. ' + SEPARATE);
      else if (!b64) lines.push('The map image could not be embedded. ' + SEPARATE);
    } else {
      download('battle-map-forge-scene-foundry.json', json(B.io.exportFoundry(S)));
      lines.push('Foundry VTT scene downloaded: ' + S.cols * 100 + ' × ' + S.rows * 100 + ' pixels at 100 pixels per cell, ' + S.walls.length + ' walls, ' + S.tokens.length + ' tokens.');
      if (S.map.id === 'dungeon') lines.push('The plain grid has no map image, so the scene has a blank background. ' + SEPARATE);
      else if (!B.io.isWebAddress(S.map.src)) lines.push('Foundry references a map by its address. This map has no address, so the scene has a blank background. ' + SEPARATE);
      if (hasDesign(S)) lines.push('Painted tiles and placed objects are not part of a Foundry file. Use "Export map art (PNG)" and set that picture as the scene background in Foundry.');
    }
    ioMsg(lines); toast('Scene file downloaded'); log('Scene exported');
  }
  function exportPng() {
    const z = Math.max(8, Math.min(64, Math.floor(4096 / Math.max(S.cols, S.rows)))), cv = document.createElement('canvas');
    cv.width = S.cols * z; cv.height = S.rows * z;
    try {
      drawScene(cv.getContext('2d'), z, false, 0);
      cv.toBlob(b => {
        if (!b) return toast('The snapshot could not be created.', true);
        download('battle-map-forge-snapshot.png', b); toast('PNG snapshot downloaded'); log('PNG snapshot exported');
      }, 'image/png');
    } catch (e) {
      toast('The snapshot could not be created. An image from another website blocks picture export.', true);
    }
  }
  /* The map as a picture: background, painted tiles and objects, without grid, walls or tokens. */
  function exportArt() {
    const z = Math.max(8, Math.min(100, Math.floor(4096 / Math.max(S.cols, S.rows)))), cv = document.createElement('canvas');
    cv.width = S.cols * z; cv.height = S.rows * z;
    try {
      const c = cv.getContext('2d');
      drawBackground(c, z); drawTiles(c, z); drawProps(c, z, false);
      cv.toBlob(b => {
        if (!b) return toast('The map picture could not be created.', true);
        download('battle-map-forge-map.png', b); toast('Map art downloaded'); log('Map art exported');
        ioMsg(['Map art downloaded: ' + cv.width + ' × ' + cv.height + ' pixels at ' + z + ' pixels per cell, without grid, walls or tokens.']);
      }, 'image/png');
    } catch (e) {
      toast('The map picture could not be created. An image from another website blocks picture export.', true);
    }
  }
  /* Keeps small embedded images as they are, so a native file round-trips. Shrinks large ones to fit device storage. */
  function fitForStorage(img, src) {
    if (B.io.isDataUrl(src) && src.length <= 2500000) return src;
    try {
      const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.86);
    } catch (e) { return src; }
  }
  async function importScene(file) {
    if (!file) return;
    let res;
    try {
      if (file.size > 80 * 1024 * 1024) throw Object.assign(new Error('This file is larger than 80 MB, which is too large to read here.'), { friendly: true });
      res = B.io.parse(await file.text());
    } catch (e) {
      const msg = e && e.friendly ? e.message : 'This file could not be read as a scene.';
      ioMsg([msg, 'The current table is unchanged.'], true); toast(msg, true);
      return;
    }
    if (S.tokens.length || S.walls.length || hasDesign(S)) {
      const ok = await ask('The current table holds ' + S.tokens.length + ' token' + (S.tokens.length === 1 ? '' : 's') + ' and ' + S.walls.length + ' wall' + (S.walls.length === 1 ? '' : 's') + (hasDesign(S) ? ', plus painted tiles or placed objects' : '') + '. Importing this ' + res.label + ' scene replaces them.', 'Replace table');
      if (!ok) { ioMsg(['Import cancelled. The current table is unchanged.']); return; }
    }
    const sc = res.scene, notes = res.notes.slice();
    if (sc.map.id === 'custom') {
      try {
        const img = await loadImage(sc.map.src, 12000);
        sc.map.src = fitForStorage(img, sc.map.src);
        if (!B.io.isDataUrl(sc.map.src)) notes.push('The map image stays at its web address, so it shows only while this device is online.');
      } catch (e) {
        sc.map = { id: 'dungeon', name: 'Dungeon', src: null };
        notes.push('The map image is missing or failed to load, so the scene sits on the plain grid.');
      }
    }
    if (!S) return;
    S = Object.assign(blank(), { rules: S.rules }, sc, { log: S.log, id: S.id, name: sc.name || S.name });
    rpos.clear(); ui.sel = null; ui.hover = null; ui.hoverWall = null; gesture = null; fogKey = '';
    resetDesign();
    ver++; refreshBg(); fit(); renderAll();
    queueDisplay();
    log('Scene imported from a ' + res.label + ' file: ' + S.tokens.length + ' tokens and ' + S.walls.length + ' walls');
    saveNow();
    ioMsg(['Imported a ' + res.label + ' scene: ' + S.cols + ' × ' + S.rows + ' board, ' + S.tokens.length + ' tokens, ' + S.walls.length + ' walls.'].concat(notes));
    toast('Scene imported');
  }

  /* ---------- Lobby and table lifecycle ---------- */
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  async function refreshLobby() {
    try { tables = await B.db.list(); } catch (e) { tables = []; }
    const s = tables[0];
    $('continueRow').hidden = !s;
    if (s) $('continueInfo').textContent = 'Holds ' + plural(s.tokens || 0, 'token') + ' · ' + s.name;
    $('tableList').hidden = tables.length < 2;
    $('dashStats').textContent = tables.length ? plural(tables.length, 'saved table') + '. Last played ' + new Date(s.updated || 0).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + hhmm(s.updated || 0) + '.' : 'No saved tables yet.';
    B.journal.render();
    const thumb = t => typeof t.map === 'string' && B.maps.isBuiltIn(t.map) && t.map !== 'dungeon' ? '<img class="tthumb" alt="" src="' + B.maps.thumb(t.map) + '">' : '<span class="tthumb"></span>';
    $('tableRows').innerHTML = tables.map(t => '<div class="trow" data-id="' + U.esc(t.id) + '">' + thumb(t) + '<div class="tinfo"><b>' + U.esc(t.name || DEFAULT_NAME) + '</b><span>' +
      (t.cols || 22) + ' × ' + (t.rows || 17) + ', ' + plural(t.tokens || 0, 'token') + ', saved ' + new Date(t.updated || 0).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + hhmm(t.updated || 0) +
      '</span></div><button class="btn sm" data-open>Open</button><button class="btn danger sm" data-del>Delete</button></div>').join('');
    return s;
  }
  async function openTable(id) {
    const s = normalise(await B.db.load(id).catch(() => null));
    if (s) start(s, 'Table continued'); else refreshLobby();
  }
  async function deleteTable(id) {
    const t = tables.find(x => x.id === id);
    if (!t || !(await ask('Delete "' + t.name + '" from ' + (B.net.on ? 'the server' : 'this device') + '? This cannot be undone.', 'Delete save'))) return;
    await B.db.remove(id).catch(e => { if (e && e.code === 'conflict') toast('That table changed on another device, so it was not deleted. The list is now up to date.', true); });
    refreshLobby();
  }
  function demo() {
    const s = blank();
    s.map = { id: 'meadow', name: B.maps.name('meadow'), src: null }; s.name = 'Solo demo';
    [['fighter_m', 4, 9], ['ranger_f', 8, 4], ['cleric_m', 11, 8], ['barb_f', 15, 5], ['wizard_m', 17, 11]].forEach(d => {
      const it = B.libItem(d[0]);
      s.tokens.push(U.token({ name: it.name, color: it.color, img: 'lib:' + d[0], hp: it.hp, vision: it.vision, x: d[1], y: d[2] }, s.cols, s.rows));
    });
    return s;
  }
  function start(state, entry) {
    S = state; active = true; ver++;
    ui.sel = null; ui.hover = null; ui.hoverWall = null; ui.pv = false; gesture = null; ptrs.clear(); rpos.clear(); fogKey = '';
    $('lobby').hidden = true; $('table').hidden = false;
    ioMsg([]); $('customErr').hidden = true;
    ui.build.tool = 'select'; ui.build.key = null; resetDesign();
    setMode('move'); setTab(ui.tab); openSide(false); wrap.classList.remove('full'); $('btnExitFull').hidden = true;
    autoFit = true; resize(); refreshBg(); renderAll();
    if (entry) log(entry);
    stale = false; netSent = null;
    saveNow(); setMeasure(null); pushDisplay(true);
  }
  async function toLobby() {
    const done = saveNow();
    B.media.hide(); // a picture shown to the players ends with the table
    active = false; S = null; ui.measure = null; pushDisplay(); queueNet();
    $('table').hidden = true; $('lobby').hidden = false;
    await done; refreshLobby();
  }
  async function startFresh(make, entry) {
    await refreshLobby();
    if (tables.length >= MAX_TABLES) { await ask(HERE + ' already holds ' + MAX_TABLES + ' saved tables. Delete one from the saved list to start another.', 'OK'); return; }
    start(make(), entry);
  }
  function wipe(entry, done) {
    pushUndo(); renderBuildState();
    S.tokens = []; S.walls = []; S.initCurrent = null;
    rpos.clear(); ui.sel = null; ui.hover = null; ui.hoverWall = null; gesture = null;
    changed(); renderInit(); updateBanner(); log(entry); toast(done);
  }

  /* ---------- Wiring ---------- */
  $('btnNew').onclick = () => startFresh(blank, 'New blank table started');
  $('btnDemo').onclick = () => startFresh(demo, 'Solo demo loaded with five heroes on Meadow Clearing');
  $('btnContinue').onclick = () => { if (tables[0]) openTable(tables[0].id); };
  $('btnDeleteSave').onclick = () => { if (tables[0]) deleteTable(tables[0].id); };
  $('tableRows').onclick = e => {
    const row = e.target.closest('.trow'), b = e.target.closest('button');
    if (!row || !b) return;
    if (b.hasAttribute('data-del')) deleteTable(row.dataset.id); else openTable(row.dataset.id);
  };
  $('btnHow').onclick = openHelp; $('btnHelp').onclick = openHelp; $('btnGotIt').onclick = closeHelp;
  $('btnConfirmYes').onclick = () => confirmDone && confirmDone(true);
  $('btnConfirmNo').onclick = () => confirmDone && confirmDone(false);
  $('modalBack').addEventListener('pointerdown', e => { if (e.target === $('modalBack')) { if (confirmDone) confirmDone(false); else closeHelp(); } });

  $('modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); };
  $('btnPV').onclick = () => { ui.pv = !ui.pv; updateBanner(); requestRender(); };
  $('btnZoomSel').onclick = zoomToSelected;
  $('btnZoomIn').onclick = () => zoomAt(cw / 2, ch / 2, 1.25);
  $('btnZoomOut').onclick = () => zoomAt(cw / 2, ch / 2, 0.8);
  $('btnFit').onclick = fit;
  $('btnFull').onclick = () => setFull(!wrap.classList.contains('full'));
  $('btnDisplay').onclick = toggleDisplay;
  $('shapeSeg').onclick = e => { const b = e.target.closest('button'); if (b) setShape(b.dataset.shape); };
  $('btnMeasureClear').onclick = () => setMeasure(null);
  $('wallSeg').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    ui.wallKind = b.dataset.kind;
    for (const x of $('wallSeg').children) x.classList.toggle('on', x === b);
  };
  $('btnUndoTop').onclick = () => stepHistory(undo, redo);
  $('btnRedoTop').onclick = () => stepHistory(redo, undo);
  $('optBlock').onchange = () => propAct('block');
  setInterval(() => { if (disp && disp.closed) { disp = null; syncDisplayBtn(); } }, 1500);
  window.addEventListener('pagehide', () => {
    if (displayOpen()) try { disp.postMessage({ bmf: 'idle' }, '*'); } catch (e) { /* display gone */ }
    if (!DISPLAY && B.net.on && active) B.net.api('display', { method: 'PUT', body: { bmf: 'idle', table: S.id }, keepalive: true }).catch(() => { /* the server is gone too */ });
  });
  $('btnExitFull').onclick = () => setFull(false);

  $('btnRestart').onclick = async () => {
    if (!canEdit()) return;
    if (await ask('Restart the table? This removes all tokens and walls.', 'Restart table')) wipe('You restarted the table', 'Table restarted');
  };
  $('btnLobby').onclick = toLobby;

  document.querySelector('.tabs').onclick = e => {
    const b = e.target.closest('[role="tab"]');
    if (b) { setTab.clicked = true; setTab(b.dataset.tab); setTab.clicked = false; }
  };
  $('fab').onclick = () => openSide(!$('sidebar').classList.contains('open'));
  $('btnSideClose').onclick = () => openSide(false);
  $('sideBack').onclick = () => openSide(false);

  $('noteForm').onsubmit = e => {
    e.preventDefault();
    const inp = $('noteInput'), text = inp.value.trim();
    if (!text) return;
    S.notes.push({ id: U.uid(), name: playerName, text: text.slice(0, 400), t: Date.now() });
    if (S.notes.length > 500) S.notes.shift();
    inp.value = ''; save(); renderNotes();
  };
  $('nameInput').oninput = e => {
    playerName = e.target.value.trim().slice(0, 30) || 'Dungeon Master';
    try { store.set(NAME_KEY, playerName); } catch (err) { /* storage unavailable */ }
    $('whoName').textContent = playerName;
  };
  $('nameInput').onblur = e => { e.target.value = playerName; };
  $('tableName').oninput = e => { S.name = e.target.value.trim().slice(0, 40) || DEFAULT_NAME; save(); };
  $('tableName').onblur = e => { e.target.value = S.name; };
  $('fogToggle').onchange = e => {
    S.fog = e.target.checked; changed(); updateBanner();
    log('Fog of war turned ' + (S.fog ? 'on' : 'off'));
    toast(S.fog ? 'Fog of war is on. Press the eye button to preview Player View.' : 'Fog of war is off. Everything is visible.');
  };
  $('btnClear').onclick = async () => {
    if (!canEdit()) return;
    if (await ask('Clear the map? This removes all tokens and walls.', 'Clear map')) wipe('You cleared the map', 'Map cleared');
  };
  $('btnEnd').onclick = () => { S.ended = true; cancelGesture(); changed(); renderSession(); log('Session ended'); toast('Session ended'); };
  $('btnStart').onclick = () => { S.ended = false; changed(); renderSession(); log('New session started'); toast('New session started. Editing is open again.'); };

  $('library').onclick = e => { const b = e.target.closest('.card'); if (b) addFromLibrary(b.dataset.key); };
  $('btnCustom').onclick = addCustom;
  $('mapPicker').onclick = e => { const b = e.target.closest('.map-opt'); if (b) setMap(b.dataset.map); };
  $('btnUpload').onclick = () => { if (canEdit()) $('fileMap').click(); };
  $('fileMap').onchange = e => { uploadMap(e.target.files[0]); e.target.value = ''; };
  $('btnBoardResize').onclick = resizeBoard;
  $('btnExport').onclick = exportScene;
  $('btnPng').onclick = exportPng;
  $('btnArt').onclick = exportArt;

  $('btnToolSelect').onclick = () => pickTool('select');
  $('btnToolErase').onclick = () => pickTool('erase');
  $('btnUndo').onclick = () => stepHistory(undo, redo);
  $('btnRedo').onclick = () => stepHistory(redo, undo);
  const palClick = e => {
    const rm = e.target.closest('.rm');
    if (rm) return rm.dataset.rmg ? removeGroup(rm.dataset.rmg) : removeAsset(rm.dataset.rm);
    const b = e.target.closest('.pal-item');
    if (b) pickTool(b.dataset.tool, b.dataset.key);
  };
  $('tilePalette').onclick = palClick; $('objPalette').onclick = palClick;
  $('brushSize').onchange = e => { ui.build.size = U.int(e.target.value, 1, 5, 1); };
  $('optSeveral').onchange = e => { ui.build.several = e.target.checked; };
  $('optSnap').onchange = e => { ui.build.snap = e.target.checked; };
  $('optKeep').onchange = e => { ui.build.keep = e.target.checked; };
  $('optBox').onchange = e => { ui.build.box = e.target.checked; if (e.target.checked) pickTool('select'); };
  $('btnPaste').onclick = () => { if (canEdit()) paste(); };
  $('btnSaveGroup').onclick = saveGroup;
  $('confirmInput').onkeydown = e => { if (e.key === 'Enter' && confirmDone) { e.preventDefault(); confirmDone(true); } };
  $('propActions').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) propAct(b.dataset.act); };
  $('btnFill').onclick = async () => {
    if (!canEdit()) return;
    const k = ui.build.tool === 'tile' ? ui.build.key : null;
    if (!k) return toast('Pick a ground tile first.', true);
    if (Object.keys(S.tiles).length && !(await ask('Fill the whole board with this tile? It replaces every painted tile.', 'Fill board'))) return;
    pushUndo(); S.tiles = {};
    for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++) S.tiles[x + ',' + y] = k;
    designChanged(); log('You filled the board with a ground tile'); toast('Board filled');
  };
  $('btnClearTiles').onclick = async () => {
    if (!canEdit()) return;
    if (!Object.keys(S.tiles).length) return toast('No tiles are painted.', true);
    if (!(await ask('Remove every painted tile? Objects, tokens and walls stay.', 'Clear tiles'))) return;
    pushUndo(); S.tiles = {}; designChanged(); log('You cleared the painted tiles'); toast('Tiles cleared');
  };
  $('btnClearProps').onclick = async () => {
    if (!canEdit()) return;
    if (!S.props.length) return toast('No objects are placed.', true);
    if (!(await ask('Remove all ' + S.props.length + ' placed objects? Tiles, tokens and walls stay.', 'Remove objects'))) return;
    pushUndo(); S.props = []; ui.psel = null; ui.phover = null; designChanged(); log('You removed all objects'); toast('Objects removed');
  };
  $('btnAddTile').onclick = () => { if (canEdit()) $('fileTile').click(); };
  $('btnAddObj').onclick = () => { if (canEdit()) $('fileObj').click(); };
  $('fileTile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; importAssets(f, 'tile'); };
  $('fileObj').onchange = e => { const f = [...e.target.files]; e.target.value = ''; importAssets(f, 'object'); };
  $('btnImportScene').onclick = () => $('fileScene').click();
  $('fileScene').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importScene(f); };

  $('btnInitAdd').onclick = initAdd;
  $('btnNext').onclick = initNext;
  $('initAsc').onchange = e => { S.initAsc = e.target.checked; changed(); renderInit(); };
  $('initList').addEventListener('click', e => {
    const row = e.target.closest('.init-row');
    if (!row || e.target.tagName === 'INPUT') return;
    const t = tok(row.dataset.id);
    if (!t || !canEdit()) return;
    if (e.target.closest('.rm')) { dropFromInit(t); changed(); renderInit(); log(t.name + ' left initiative'); return; }
    if (S.initCurrent !== t.id) { S.initCurrent = t.id; changed(); renderInit(); log('Turn: ' + t.name); }
  });
  $('initList').addEventListener('change', e => {
    if (e.target.tagName !== 'INPUT') return;
    const t = tok(e.target.closest('.init-row').dataset.id);
    if (!t) return;
    if (S.ended) { canEdit(); renderInit(); return; }
    t.init = U.int(e.target.value, 0, 999, t.init);
    changed(); renderInit();
  });

  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', saveOnLeave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveOnLeave(); });

  renderLibrary();
  setTab('notes');
  /* Served from a web address, the app stores its own files so it opens offline and can be installed. A file opened from disk needs neither. */
  let installEvt = null;
  if (/^https?:$/.test(location.protocol)) {
    const link = document.createElement('link'); // a browser refuses a manifest beside a file opened from disk, so it is linked only here
    link.rel = 'manifest'; link.href = 'manifest.webmanifest'; document.head.appendChild(link);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* the app still runs without it */ });
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('btnInstall').hidden = false; });
  window.addEventListener('appinstalled', () => { installEvt = null; $('btnInstall').hidden = true; });
  $('btnInstall').onclick = () => {
    if (!installEvt) return;
    const evt = installEvt;
    installEvt = null; $('btnInstall').hidden = true;
    evt.prompt();
  };

  /* ---------- Start: straight to the start screen, or through the server's sign-in ---------- */
  const lobbyActions = document.querySelector('.lobby-actions');
  async function serverReady() {
    const info = B.net.info;
    $('loginBox').hidden = true; lobbyActions.hidden = false;
    B.theme.sync(); B.journal.sync(); B.mon.sync(); B.media.load();
    $('storeNote').textContent = 'Tables are saved on the server at ' + location.host + '. Nothing is sent anywhere else.';
    await fetchGroups();
    await migrate(); await refreshLobby();
    /* The address a television or tablet opens. A server that accepts only this computer has none to give. */
    const here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), host = here && info.addresses[0] ? info.addresses[0] + ':' + info.port : location.host;
    const none = !info.publicUrl && info.local && here; // reached on this computer's own name, and no other address is open
    $('netDisplay').hidden = false; $('netDisplayUrl').hidden = none;
    $('netDisplayUrl').value = (info.publicUrl || location.protocol + '//' + host + location.pathname) + '?display=1' + (info.displayKey ? '&k=' + info.displayKey : '');
    $('netDisplayNote').textContent = none ? (info.proxy ? 'Open this page through the proxy address to get the display address for another device.' : 'The server accepts only this computer. Start it with a password and --host 0.0.0.0 to show the map on another device.')
      : 'Open this address on the television or tablet. It shows what players may see and cannot change anything.';
    const mine = await B.dbLocal.list().catch(() => []);
    $('btnUpload').hidden = !mine.length;
    $('btnUpload').textContent = 'Copy ' + plural(mine.length, 'table') + ' from this browser to the server';
    openHelp();
  }
  async function serverStart() {
    lobbyActions.hidden = true;
    try { if (await B.net.hello()) return serverReady(); }
    catch (e) { $('storeNote').textContent = 'The server did not answer. Reload the page to try again.'; return; }
    $('loginBox').hidden = false; $('loginPass').focus();
  }
  $('loginBox').onsubmit = async e => {
    e.preventDefault();
    const err = $('loginErr');
    try { await B.net.login($('loginPass').value); $('loginPass').value = ''; err.hidden = true; serverReady(); }
    catch (x) { err.textContent = x.message; err.hidden = false; $('loginPass').select(); }
  };
  $('netDisplayUrl').onfocus = e => e.target.select();
  /* Copies the tables kept in this browser to the server. The browser's own copies stay where they are. */
  $('btnUpload').onclick = async () => {
    let done = 0, skipped = 0;
    for (const m of await B.dbLocal.list().catch(() => [])) {
      const s = normalise(await B.dbLocal.load(m.id).catch(() => null));
      if (!s) continue;
      try { await B.db.add(summary(s), s); done++; } catch (e) { skipped++; }
    }
    await refreshLobby();
    toast('Copied ' + plural(done, 'table') + (skipped ? '. Skipped ' + skipped + ' that the server already holds or refused.' : ''), !!skipped && !done);
  };

  if (DISPLAY) { document.body.classList.add('display'); startDisplay(); }
  else if (B.net.on) serverStart();
  else { migrate().then(refreshLobby); openHelp(); }

  /* Read-only hooks for checking the app from the console. */
  B.debug = { state: () => S, view: () => view, visible: () => (S ? computeVisible(tok(ui.sel) ? [tok(ui.sel)] : S.tokens) : null), importText: t => importScene(new File([t], 'scene.json')), addCustomText: t => { $('customBox').value = t; addCustom(); },
    tables: () => B.db.list(), groups: () => groups, storeGroups, clip: () => clip, measure: () => (ui.measure ? Object.assign({ info: measureInfo(ui.measure) }, ui.measure) : null), display: () => disp, ui: () => ui, history: () => [undo.length, redo.length], importAssets, native: () => B.io.exportNative(S), picture: () => displayMsg({ src: undefined, akey: null }) };
})(window.BMF);
