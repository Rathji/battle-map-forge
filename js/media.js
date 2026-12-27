/* Battle-Map-Forge media: party photos and video, and scene and boss pictures the dungeon master shows to the players.
   With a server the files are kept there. With none, pictures are kept in this browser and video is not offered. */
(function () {
  'use strict';
  const B = window.BMF = window.BMF || {};
  const U = B.util;
  const $ = id => document.getElementById(id);
  const ALBUMS = { party: 'Party', scene: 'Scenes', boss: 'Bosses' };
  const IMAGE = /^image\/(png|jpeg|webp|gif)$/, VIDEO = /^video\/(mp4|webm)$/, ID = /^[A-Za-z0-9_-]{1,40}$/, KEY = /^[\w-]{1,64}$/;
  const DATA_IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  const LOCAL_MAX = 40, LOCAL_SIDE = 1920, THUMB_SIDE = 320, MAX_THUMB = 100000, MAX_LOCAL_SRC = 3000000;
  const online = () => !!(B.net && B.net.on);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const size = n => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const dataImg = (v, max) => (typeof v === 'string' && v.length <= max && DATA_IMG.test(v) ? v : '');

  /* Anything read from storage or the server passes through here. */
  function clean(list, local) {
    const seen = new Set(), out = [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID.test(e.id) || seen.has(e.id)) continue;
      const type = typeof e.type === 'string' ? e.type : '';
      if (!IMAGE.test(type) && !(VIDEO.test(type) && !local)) continue;
      const o = {
        id: e.id, type, name: (typeof e.name === 'string' ? e.name : '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled',
        album: Object.prototype.hasOwnProperty.call(ALBUMS, e.album) ? e.album : 'party', caption: typeof e.caption === 'string' ? e.caption.slice(0, 200) : '',
        size: U.int(e.size, 0, 1e12, 0), added: Number.isFinite(e.added) ? e.added : 0, thumb: dataImg(e.thumb, MAX_THUMB)
      };
      if (local) { o.src = dataImg(e.src, MAX_LOCAL_SRC); if (!o.src) continue; }
      seen.add(e.id); out.push(o);
    }
    return out.sort((a, b) => b.added - a.added);
  }

  let items = [], usage = null, view = 'list', album = 'all', cur = null, shown = null, busy = false, armed = 0, metaTimer = 0, pending = null, loading = null;
  const note = (text, bad) => { const n = $('mdNote'); if (n) { n.textContent = text; n.classList.toggle('err', !!bad); } };
  const isVideo = it => VIDEO.test(it.type);
  const key = () => { const k = B.net && B.net.info && B.net.info.displayKey; return k && KEY.test(k) ? k : ''; };
  const srcOf = it => (online() ? 'media/' + it.id + (key() ? '?k=' + key() : '') : it.src);
  const table = () => (B.table && B.table.active() ? B.table : null);

  function load() {
    if (loading) return loading;
    loading = (async () => {
      try {
        if (online()) {
          if (!B.net.info || !B.net.info.authed) return;
          const r = await B.net.api('media');
          items = clean(r.items, false);
          usage = { used: U.int(r.used, 0, 1e15, 0), fileMax: U.int(r.fileMax, 0, 1e15, 0), totalMax: U.int(r.totalMax, 0, 1e15, 0), chunk: U.int(r.chunk, 65536, 64 * 1048576, 4 * 1048576) };
        } else { const d = await B.dbLocal.getDoc('media'); items = clean(d && d.items, true); usage = null; }
      } catch (e) { note(online() ? 'The media list did not load: ' + e.message : 'This browser refused to read the stored pictures.', true); }
      if (shown && !items.some(x => x.id === shown.id)) hide();
      render();
    })().finally(() => { loading = null; });
    return loading;
  }
  const keepLocal = () => B.dbLocal.putDoc('media', { items }).then(() => true, () => false);

  /* ---------- Pictures and video frames ---------- */
  function draw(source, w, h, side) {
    const f = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * f)); c.height = Math.max(1, Math.round(h * f));
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    return c;
  }
  function encode(c, max) {
    for (const [type, q] of [['image/webp', 0.86], ['image/jpeg', 0.86], ['image/jpeg', 0.7], ['image/jpeg', 0.5]]) { const out = c.toDataURL(type, q); if (dataImg(out, max)) return out; }
    return '';
  }
  function scaled(file, side, max) {
    return new Promise(res => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { let out = ''; try { if (img.naturalWidth) out = encode(draw(img, img.naturalWidth, img.naturalHeight, side), max); } catch (e) { /* an unreadable picture gets no copy */ } URL.revokeObjectURL(url); res(out); };
      img.onerror = () => { URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }
  /* A frame from one second into a video, for its tile in the library. A browser that cannot play the file gives none. */
  function frame(file) {
    return new Promise(res => {
      const url = URL.createObjectURL(file), v = document.createElement('video');
      let done = false;
      const finish = out => { if (done) return; done = true; clearTimeout(timer); v.removeAttribute('src'); try { v.load(); } catch (e) { /* already gone */ } URL.revokeObjectURL(url); res(out); };
      const timer = setTimeout(() => finish(''), 8000);
      v.muted = true; v.preload = 'auto'; v.playsInline = true;
      v.onloadeddata = () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 2); } catch (e) { finish(''); } };
      v.onseeked = () => { try { finish(v.videoWidth ? encode(draw(v, v.videoWidth, v.videoHeight, THUMB_SIDE), MAX_THUMB) : ''); } catch (e) { finish(''); } };
      v.onerror = () => finish('');
      v.src = url;
    });
  }

  /* ---------- Adding files ---------- */
  const auth = () => { const t = B.net.token(); return t ? { authorization: 'Bearer ' + t } : {}; };
  async function sendFile(file, meta, progress) {
    const made = await B.net.api('media', { method: 'POST', body: meta });
    const step = usage ? usage.chunk : 4 * 1048576;
    let at = 0, tries = 0;
    try {
      while (at < file.size) {
        let res, body = null;
        try {
          res = await fetch('api/media/' + made.id + '/data?offset=' + at, { method: 'PUT', headers: Object.assign({ 'content-type': 'application/octet-stream' }, auth()), body: file.slice(at, at + step), cache: 'no-store' });
          body = await res.json().catch(() => null);
        } catch (e) { res = null; }
        if (res && res.ok && body && Number.isFinite(body.have)) { at = body.have; tries = 0; progress(at / file.size); if (body.done) return; continue; }
        /* The server says how much it holds, so a piece that arrived twice or not at all is sent from the right place. */
        if (res && res.status === 409 && body && Number.isFinite(body.have) && tries < 4) { at = body.have; tries++; continue; }
        if (!res && tries < 4) { tries++; await new Promise(r => setTimeout(r, 800 * tries)); continue; }
        throw new Error((body && body.error) || (res ? 'The server refused the file.' : 'The server did not answer.'));
      }
      if (file.size === 0) throw new Error('The file is empty.');
    } catch (e) {
      await B.net.api('media/' + made.id, { method: 'DELETE' }).catch(() => { /* the server drops unfinished uploads itself */ });
      throw e;
    }
  }
  async function add(files, toAlbum) {
    if (busy || !files.length) return;
    busy = true;
    let added = 0;
    const problems = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i], label = files.length > 1 ? f.name + ' (' + (i + 1) + ' of ' + files.length + ')' : f.name;
      const base = { name: f.name.replace(/\.[A-Za-z0-9]{1,5}$/, ''), album: toAlbum, caption: '' };
      try {
        if (online()) {
          if (!IMAGE.test(f.type) && !VIDEO.test(f.type)) throw new Error('is not a PNG, JPEG, WebP or GIF picture, or an MP4 or WebM video');
          if (usage && f.size > usage.fileMax) throw new Error('is ' + size(f.size) + '. The server takes files up to ' + size(usage.fileMax));
          if (usage && usage.used + f.size > usage.totalMax) throw new Error('does not fit. The library holds ' + size(usage.used) + ' of ' + size(usage.totalMax));
          note('Preparing ' + label);
          const thumb = VIDEO.test(f.type) ? await frame(f) : await scaled(f, THUMB_SIDE, MAX_THUMB);
          await sendFile(f, Object.assign(base, { type: f.type, size: f.size, thumb }), p => note('Sending ' + label + ': ' + Math.round(p * 100) + '%'));
          if (usage) usage.used += f.size;
        } else {
          if (VIDEO.test(f.type)) throw new Error('is a video. Video needs the Battle-Map-Forge server');
          if (!/^image\//.test(f.type)) throw new Error('is not a picture');
          if (items.length >= LOCAL_MAX) throw new Error('does not fit. This browser keeps ' + LOCAL_MAX + ' pictures. The server keeps more');
          note('Preparing ' + label);
          const src = await scaled(f, LOCAL_SIDE, MAX_LOCAL_SRC), thumb = src && await scaled(f, THUMB_SIDE, MAX_THUMB);
          if (!src) throw new Error('could not be read as a picture');
          const before = items;
          items = clean([Object.assign(base, { id: newId(), type: 'image/' + (/^data:image\/(\w+)/.exec(src) || [])[1], size: Math.round(src.length * 0.75), added: Date.now(), thumb, src })].concat(items), true);
          if (!(await keepLocal())) { items = before; throw new Error('does not fit. This browser has no room left'); }
        }
        added++;
      } catch (e) { problems.push(f.name + ' ' + e.message.replace(/\.$/, '') + '.'); }
    }
    busy = false;
    if (online()) await load(); else render();
    note((added ? added + (added === 1 ? ' file added. ' : ' files added. ') : '') + problems.join(' '), problems.length > 0);
  }

  /* ---------- What the players see ---------- */
  function chip() {
    const c = $('revealChip');
    if (!c) return;
    c.hidden = !shown;
    if (shown) $('revealChipText').textContent = 'Players see: ' + shown.name;
  }
  function show(it) {
    const t = table();
    if (!t) return;
    shown = { id: it.id, name: it.name, caption: it.caption, kind: isVideo(it) ? 'video' : 'image' };
    chip(); t.redisplay(); renderItem();
    t.toast('Players now see ' + it.name + '.');
  }
  function hide() {
    if (!shown) return;
    shown = null; chip();
    if (B.table) B.table.redisplay();
    renderItem();
  }
  /* The part of the display message that carries the picture. A picture kept in this browser travels whole. One on the server travels as its id. */
  function reveal() {
    if (!shown || !table()) return null;
    const it = items.find(x => x.id === shown.id);
    if (!it) return null;
    const r = { id: it.id, kind: shown.kind, caption: shown.caption };
    if (online()) { if (key()) r.k = key(); } else r.src = it.src;
    return r;
  }
  /* The server names the picture it holds after each display message. A different answer means another device deleted the one on show. */
  /* The library is read again, which hides a deleted picture here. When the file is still there, the picture is sent once more, so the server and this screen agree. That resend runs at most once in five seconds, so two devices on one table cannot keep each other busy. */
  let confirmed = 0;
  function confirm(id) {
    if (!shown || shown.id === id || loading) return;
    load().then(() => { if (shown && B.table && Date.now() - confirmed >= 5000) { confirmed = Date.now(); B.table.resendReveal(); } });
  }
  const revealKey = () => { const r = reveal(); return r ? r.id + '|' + r.caption : ''; };
  /* On the player display: fades the picture in over the map, or out. Only a picture inside the message, or a file of this server by its id, is ever loaded. */
  function present(r) {
    const box = $('reveal'), img = $('revealImg'), vid = $('revealVid'), cap = $('revealCap');
    if (!box) return;
    let src = '';
    if (r && typeof r === 'object' && typeof r.id === 'string' && ID.test(r.id)) {
      if (typeof r.src === 'string') src = dataImg(r.src, MAX_LOCAL_SRC);
      else if (online()) { const k = typeof r.k === 'string' && KEY.test(r.k) ? r.k : (/[?&]k=([\w-]{1,64})/.exec(location.search) || [])[1]; src = 'media/' + r.id + (k ? '?k=' + k : ''); }
    }
    if (!src) {
      box.classList.remove('on');
      setTimeout(() => { if (!box.classList.contains('on')) { box.hidden = true; vid.pause(); vid.removeAttribute('src'); img.removeAttribute('src'); } }, 700);
      return;
    }
    const video = r.kind === 'video' && typeof r.src !== 'string';
    img.hidden = video; vid.hidden = !video;
    if (video) { img.removeAttribute('src'); if (vid.getAttribute('src') !== src) { vid.src = src; } vid.muted = true; vid.loop = true; vid.play().catch(() => { /* the browser wants a press first; the first frame still shows */ }); }
    else { vid.pause(); vid.removeAttribute('src'); if (img.getAttribute('src') !== src) img.src = src; }
    cap.textContent = typeof r.caption === 'string' ? r.caption.slice(0, 200) : '';
    cap.hidden = !cap.textContent;
    box.hidden = false;
    requestAnimationFrame(() => box.classList.add('on'));
  }

  /* ---------- The library dialog ---------- */
  const isOpen = () => !!$('mediaBack') && !$('mediaBack').hidden;
  function tile(it, onPick) {
    const b = document.createElement('button'), n = document.createElement('span');
    b.type = 'button'; b.className = 'mtile'; b.dataset.id = it.id; b.title = it.name;
    if (it.thumb) { const i = document.createElement('img'); i.alt = ''; i.src = it.thumb; b.appendChild(i); } else { const p = document.createElement('i'); p.textContent = isVideo(it) ? 'Video' : 'Picture'; b.appendChild(p); }
    if (isVideo(it)) { const v = document.createElement('em'); v.textContent = 'Video'; b.appendChild(v); }
    if (shown && shown.id === it.id) b.classList.add('live');
    n.textContent = it.name; b.appendChild(n);
    b.onclick = () => onPick(it);
    return b;
  }
  function render() {
    const dash = $('dashAlbum');
    if (dash) {
      dash.textContent = '';
      const party = items.filter(x => x.album === 'party').slice(0, 6);
      for (const it of party) dash.appendChild(tile(it, x => { open(); openItem(x.id); }));
      if (!party.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No party photos yet.'; dash.appendChild(e); }
    }
    if (!isOpen()) return;
    if (view === 'item') return renderItem();
    const box = $('mdGrid'), list = items.filter(x => album === 'all' || x.album === album);
    box.textContent = '';
    for (const it of list) box.appendChild(tile(it, x => openItem(x.id)));
    if (!list.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = items.length ? 'Nothing in this album yet.' : 'No pictures yet. Add party photos, scene art or a boss portrait.'; box.appendChild(e); }
    for (const b of document.querySelectorAll('#mdAlbums button')) b.setAttribute('aria-pressed', String(b.dataset.album === album));
    $('mdUsage').textContent = online()
      ? (usage ? items.length + (items.length === 1 ? ' file, ' : ' files, ') + size(usage.used) + ' of ' + size(usage.totalMax) + ' used. One file may be up to ' + size(usage.fileMax) + '.' : '')
      : items.length + ' of ' + LOCAL_MAX + ' pictures kept in this browser. Video and larger libraries need the Battle-Map-Forge server.';
    $('mdFile').accept = online() ? 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm' : 'image/*';
  }
  function showView(v) { view = v; $('mdV_list').hidden = v !== 'list'; $('mdV_item').hidden = v !== 'item'; armed = 0; }
  function renderItem() {
    if (!isOpen() || view !== 'item') return;
    const it = items.find(x => x.id === cur);
    if (!it) return showList();
    const live = !!shown && shown.id === it.id, t = table();
    $('mdShow').hidden = live || !t; $('mdHide').hidden = !live;
    $('mdNoTable').hidden = !!t;
    $('mdShow').textContent = 'Show to players';
  }
  function openItem(id) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    flush();
    cur = id; showView('item');
    const img = $('mdImg'), vid = $('mdVid'), video = isVideo(it);
    img.hidden = video; vid.hidden = !video;
    if (video) { img.removeAttribute('src'); vid.src = srcOf(it); } else { vid.pause(); vid.removeAttribute('src'); img.src = srcOf(it); }
    $('mdName').value = it.name; $('mdCaption').value = it.caption; $('mdAlbum').value = it.album;
    $('mdInfo').textContent = (video ? 'Video' : 'Picture') + ', ' + size(it.size) + (it.added ? ', added ' + new Date(it.added).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');
    $('mdDelete').textContent = 'Delete';
    note('');
    renderItem();
  }
  function showList() { flush(); const v = $('mdVid'); if (v) { v.pause(); v.removeAttribute('src'); } cur = null; showView('list'); render(); }
  /* Name, caption and album save a moment after the last keystroke. */
  function metaChanged() {
    const it = items.find(x => x.id === cur);
    if (!it) return;
    it.name = $('mdName').value.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'; it.caption = $('mdCaption').value.slice(0, 200); it.album = Object.prototype.hasOwnProperty.call(ALBUMS, $('mdAlbum').value) ? $('mdAlbum').value : it.album;
    if (shown && shown.id === it.id && (shown.caption !== it.caption || shown.name !== it.name)) { shown.caption = it.caption; shown.name = it.name; chip(); if (B.table) B.table.redisplay(); }
    pending = { id: it.id, body: { name: it.name, caption: it.caption, album: it.album } };
    clearTimeout(metaTimer);
    metaTimer = setTimeout(flush, 500);
  }
  /* Sends the waiting change now. Opening another file, going back or closing calls it, so one file's change never cancels another's. */
  async function flush() {
    clearTimeout(metaTimer);
    const p = pending; pending = null;
    if (!p) return;
    try { if (online()) await B.net.api('media/' + p.id, { method: 'PUT', body: p.body }); else if (!(await keepLocal())) throw new Error('This browser has no room left.'); note(online() ? 'Saved on the server.' : 'Saved in this browser.'); }
    catch (e) { note('Not saved: ' + e.message, true); }
  }
  async function remove() {
    const it = items.find(x => x.id === cur);
    if (!it) return;
    if (Date.now() - armed > 4000) { armed = Date.now(); $('mdDelete').textContent = 'Press again to delete'; return; }
    if (pending && pending.id === it.id) { clearTimeout(metaTimer); pending = null; } else flush();
    try {
      if (online()) await B.net.api('media/' + it.id, { method: 'DELETE' });
      items = items.filter(x => x.id !== it.id);
      if (!online()) await keepLocal();
    } catch (e) { return note('Not deleted: ' + e.message, true); }
    if (shown && shown.id === it.id) hide();
    showList();
    if (online()) load();
    note(it.name + ' deleted.');
  }
  function open(opt) {
    if (!$('mediaBack')) return;
    $('mediaBack').hidden = false;
    if (opt && opt.album && (opt.album === 'all' || ALBUMS[opt.album])) album = opt.album;
    note('');
    showList();
    load();
  }
  function close() { flush(); const v = $('mdVid'); if (v) { v.pause(); v.removeAttribute('src'); } if ($('mediaBack')) $('mediaBack').hidden = true; cur = null; }

  function init() {
    if (!$('mediaBack')) return;
    const on = (id, fn, ev) => { const n = $(id); if (n) n.addEventListener(ev || 'click', fn); };
    on('btnMedia', () => open()); on('btnMedia2', () => open()); on('btnAlbum', () => open({ album: 'party' }));
    on('mdClose', close); on('mdBack', showList); on('mdDelete', remove);
    on('mdAdd', () => { if (busy) return; const f = $('mdFile'); f.value = ''; f.click(); });
    on('mdFile', e => add([...(e.target.files || [])], album === 'all' ? 'party' : album), 'change');
    on('mdShow', () => { const it = items.find(x => x.id === cur); if (it) show(it); });
    on('mdHide', hide); on('revealChipHide', hide);
    for (const id of ['mdName', 'mdCaption']) on(id, metaChanged, 'input');
    on('mdAlbum', metaChanged, 'change');
    $('mdAlbums').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { album = b.dataset.album; render(); } });
    $('mediaBack').addEventListener('pointerdown', e => { if (e.target === $('mediaBack')) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
    if (!online()) load();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && shown && online()) load(); }); // another device may have deleted the picture on show
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  B.media = { open, close, isOpen, load, add, show: id => { const it = items.find(x => x.id === id); if (it) show(it); }, hide, reveal, revealKey, confirm, present, clean, items: () => items, shown: () => shown, usage: () => usage, ALBUMS };
})();
