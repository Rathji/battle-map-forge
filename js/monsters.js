/* Battle-Map-Forge monsters: the built-in SRD monster lists, the user's own stat blocks and pictures, and the token sheet.
   The user's own entries stay in this browser, and on the server when one serves the page. They never join the app's files. */
(function () {
  'use strict';
  const B = window.BMF = window.BMF || {};
  const U = B.util;
  const $ = id => document.getElementById(id);
  /* A device adds entries up to MAX_LIVE. The stored list may hold MAX, which leaves room for removal markers and for two devices' additions merged. */
  const MAX = 4000, MAX_LIVE = 2000, MAX_TEXT = 20000, MAX_IMG = 400000, PREF = 'bmf.rules';
  const ID = /^[A-Za-z0-9_-]{1,60}$/, IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, CR = /^[0-9/.]{0,6}$/;
  const RULES = { '5.1': { file: 'js/srd51.js', label: '2014 rules (SRD 5.1)' }, '5.2': { file: 'js/srd52.js', label: '2024 rules (SRD 5.2)' } };
  const CELLS = { Tiny: 1, Small: 1, Medium: 1, Large: 2, Huge: 3, Gargantuan: 4 };
  const MONSTER_COLOUR = '#b5483a';
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  /* A name as an id: its plain letters for reading, and a digest of the whole name so two names never share one. */
  const slug = s => { const n = String(s).toLowerCase().replace(/\s+/g, ' ').trim(); let h = 2166136261; for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n.charCodeAt(i), 16777619); return (n.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x') + '-' + (h >>> 0).toString(36); };
  const validImg = v => typeof v === 'string' && v.length <= MAX_IMG && IMG.test(v);

  /* ---------- The user's own entries: stat blocks and pictures ---------- */
  /* Anything read from storage, the server or an import passes through here. A removed entry stays as a marker, so the removal reaches other devices. */
  function clean(list) {
    const seen = new Set(), out = [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID.test(e.id) || seen.has(e.id)) continue;
      const updated = Number.isFinite(e.updated) ? e.updated : 0;
      const n = (typeof e.n === 'string' ? e.n : '').replace(/\s+/g, ' ').trim().slice(0, 60);
      let o;
      if (e.deleted === true) o = { id: e.id, deleted: true, updated };
      else if (e.kind === 'art') { if (!validImg(e.img) || !n) continue; o = { id: e.id, kind: 'art', updated, n, img: e.img }; }
      else o = {
        id: e.id, kind: 'block', updated, n: n || 'Creature', ac: U.int(e.ac, 0, 99, 0), hp: U.int(e.hp, 0, 99999, 0),
        cr: typeof e.cr === 'string' && CR.test(e.cr) ? e.cr : '', size: U.int(e.size, 1, 8, 1), text: typeof e.text === 'string' ? e.text.slice(0, MAX_TEXT) : ''
      };
      seen.add(e.id); out.push(o);
    }
    out.sort((a, b) => (a.deleted ? 1 : 0) - (b.deleted ? 1 : 0) || b.updated - a.updated);
    return out.slice(0, MAX);
  }
  /* Two copies become one: for each entry, the copy changed last is kept. */
  function merge(a, b) {
    const by = new Map();
    for (const e of clean(a).concat(clean(b))) { const o = by.get(e.id); if (!o || e.updated > o.updated) by.set(e.id, e); }
    return clean([...by.values()]);
  }
  const canon = a => JSON.stringify(a.slice().sort((x, y) => (x.id < y.id ? -1 : 1)));
  const same = (a, b) => canon(a) === canon(b);

  let E = [], rev, synced = false, timer = 0, sending = null;
  const stamp = () => E.reduce((m, e) => Math.max(m, e.updated + 1), Date.now());
  const blocks = () => E.filter(e => e.kind === 'block').sort((a, b) => a.n.localeCompare(b.n));
  const artFor = name => { const e = E.find(x => x.kind === 'art' && x.id === 'art-' + slug(name)); return e ? e.img : ''; };
  const note = (text, bad) => { const n = $('monNote'); if (n) { n.textContent = text; n.classList.toggle('err', !!bad); } };

  /* The entries kept in this browser load once. Changes made before that finishes are merged with what was stored. */
  const ready = (async () => {
    try { const d = await B.dbLocal.getDoc('monsters'); E = merge(E, d && d.entries); } catch (e) { /* nothing stored, or storage is unavailable */ }
  })();
  /* Another tab may have stored entries since this one read them. The stored copy is read, merged and replaced inside one transaction, so two tabs saving together both keep their entries. */
  const keepLocal = () => ready.then(async () => {
    const mine = E, stored = await B.dbLocal.mergeDoc('monsters', d => ({ entries: merge(mine, d && d.entries) }));
    const merged = merge(E, stored && stored.entries); // E may have changed while the store was busy
    if (!same(merged, E)) { E = merged; renderList(); }
  }).then(() => true, () => false);

  function push() {
    if (!B.net || !B.net.on) return Promise.resolve();
    if (sending) return sending.then(push);
    sending = (async () => {
      for (let tries = 0; tries < 3; tries++) {
        try {
          if (!synced) { const r = await B.net.api('monsters'); rev = r.rev; E = merge(E, r.monsters && r.monsters.entries); synced = true; keepLocal(); renderList(); }
          const sent = canon(E);
          rev = (await B.net.api('monsters', { method: 'PUT', body: { base: rev, monsters: { entries: E } } })).rev;
          if (sent === canon(E)) return note('Saved on the server.');
        } catch (e) {
          if (e.code !== 'conflict') return note('Not saved on the server yet: ' + e.message + ' The entries stay in this browser.', true);
          synced = false;
        }
      }
      note('Not saved on the server yet: other devices keep changing the library. The next change tries again.', true);
    })().finally(() => { sending = null; });
    return sending;
  }
  async function save() {
    const on = B.net && B.net.on;
    clearTimeout(timer); timer = setTimeout(push, 500);
    renderList();
    const stored = await keepLocal();
    if (!stored) note('This browser has no room left for the library.' + (on ? '' : ' Remove a picture or a stat block.'), true);
    else if (!on) note('Saved in this browser.');
  }
  async function sync() {
    await ready;
    if (!B.net || !B.net.on) return;
    try {
      const r = await B.net.api('monsters'), theirs = clean(r.monsters && r.monsters.entries);
      rev = r.rev; synced = true;
      E = merge(E, theirs); keepLocal(); renderList();
      if (!same(E, theirs)) push(); // entries made while the server was out of reach
    } catch (e) { /* the entries kept in this browser stay in use */ }
  }
  /* Adds or replaces one entry. A full library refuses a new one, since making room would drop another without a trace. */
  function put(entry) {
    if (!E.some(x => x.id === entry.id && !x.deleted) && E.filter(x => !x.deleted).length >= MAX_LIVE) { note('The library holds ' + MAX_LIVE + ' entries, which is its limit. Delete one first.', true); return false; }
    E = clean([Object.assign({}, entry, { updated: stamp() })].concat(E.filter(x => x.id !== entry.id)));
    save();
    return true;
  }
  function drop(id) { if (E.some(x => x.id === id)) { E = clean([{ id, deleted: true, updated: stamp() }].concat(E.filter(x => x.id !== id))); return save(); } }

  /* ---------- The built-in lists ---------- */
  const loads = {};
  function loadSrd(ver) {
    if (B.srd && B.srd[ver]) return Promise.resolve(B.srd[ver]);
    if (!RULES[ver]) return Promise.reject(new Error('unknown rules'));
    if (!loads[ver]) loads[ver] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = RULES[ver].file;
      s.onload = () => (B.srd && B.srd[ver] ? res(B.srd[ver]) : rej(new Error('empty list')));
      s.onerror = () => { delete loads[ver]; s.remove(); rej(new Error('The built-in monsters did not load.')); };
      document.head.appendChild(s);
    });
    return loads[ver];
  }

  /* A built-in stat block as text, in the same light markup the user's own stat blocks use. */
  const sgn = n => (n >= 0 ? '+' : '−') + Math.abs(n);
  function srdText(b) {
    const L = [], abil = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
    const line = (k, v) => { if (v) L.push('**' + k + '** ' + v); };
    L.push('*' + b.size + ' ' + b.type + ', ' + b.align + '*', '');
    line('Armor Class', b.ac + (b.acNote ? ' (' + b.acNote + ')' : ''));
    if (b.init) line('Initiative', b.init);
    line('Hit Points', b.hp + (b.hd ? ' (' + b.hd + ')' : ''));
    line('Speed', b.speed);
    L.push('', '| ' + abil.join(' | ') + ' |', '| ' + b.abil.map(v => v + ' (' + sgn(Math.floor((v - 10) / 2)) + ')').join(' | ') + ' |', '');
    line('Saving Throws', b.saves); line('Skills', b.skills);
    line('Damage Vulnerabilities', b.vuln); line('Damage Resistances', b.res); line('Damage Immunities', b.imm); line('Condition Immunities', b.cimm);
    line('Senses', b.senses); line('Languages', b.langs);
    L.push('**Challenge** ' + b.cr + ' (' + Number(b.xp).toLocaleString('en-US') + ' XP) **Proficiency Bonus** +' + b.pb);
    const sec = (title, list, intro) => {
      if (!list || !list.length) return;
      L.push('');
      if (title) L.push('## ' + title);
      if (intro) L.push(intro, '');
      list.forEach((e, i) => { if (i) L.push(''); L.push('***' + e.n + '.*** ' + e.t); });
    };
    sec('', b.traits); sec('Actions', b.actions); sec('Bonus Actions', b.bonus); sec('Reactions', b.reactions); sec('Legendary Actions', b.legendary, b.legIntro); sec('Lair Actions', b.lair);
    return L.join('\n');
  }

  /* Light markup to HTML: headings, bold, italic, lists, rules and tables. The text is escaped first, so it can add no tags of its own. */
  function html(text) {
    const inline = s => U.esc(s).replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>').replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
    const out = [];
    let para = [], listOpen = false, table = null;
    const flush = () => {
      if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; }
      if (listOpen) { out.push('</ul>'); listOpen = false; }
      if (table) { out.push('<table>' + table.map((r, i) => '<tr>' + r.map(c => (i ? '<td>' : '<th>') + inline(c) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table>'); table = null; }
    };
    for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      const l = raw.trim();
      let m;
      if (!l) flush();
      else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { flush(); out.push('<h4>' + inline(m[2].replace(/\s*#+$/, '')) + '</h4>'); }
      else if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) { flush(); out.push('<hr>'); }
      else if (/^\|.*\|$/.test(l)) {
        if (para.length || listOpen) flush();
        const cells = l.slice(1, -1).split('|').map(c => c.trim());
        if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue; // the rule under a table's first row
        (table = table || []).push(cells);
      } else if ((m = /^[-*•]\s+(.*)$/.exec(l))) {
        if (para.length || table) flush();
        if (!listOpen) { out.push('<ul>'); listOpen = true; }
        out.push('<li>' + inline(m[1]) + '</li>');
      } else { if (listOpen || table) flush(); para.push(inline(l)); }
    }
    flush();
    return out.join('');
  }

  /* ---------- Import: the user's own stat blocks from text or JSON ---------- */
  const firstNum = (t, res) => { for (const r of res) { const m = r.exec(t); if (m) return m[1]; } return ''; };
  function fromText(text, name) {
    const t = String(text).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const sizeWord = (/\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\b/.exec(t) || [])[1];
    return {
      n: name, text: t,
      ac: firstNum(t, [/Armor Class\W{0,6}(\d{1,2})\b/i, /\bAC\b\W{0,6}(\d{1,2})\b/]),
      hp: firstNum(t, [/Hit Points\W{0,6}(\d{1,5})\b/i, /\bHP\b\W{0,6}(\d{1,5})\b/]),
      cr: firstNum(t, [/Challenge(?: Rating)?\W{0,6}(\d{1,2}(?:\/\d)?)/i, /\bCR\b\W{0,6}(\d{1,2}(?:\/\d)?)/]),
      size: CELLS[sizeWord] || 1
    };
  }
  const plainName = l => l.replace(/^[#>\s]+/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  /* Headings that belong inside a stat block. */
  const PARTS = /^(traits|actions|bonus actions|reactions|legendary actions|mythic actions|lair actions|regional effects|spellcasting|innate spellcasting|description|tactics|abilities|defen[cs]es?|offen[cs]e|statistics)$/i;
  const statLike = t => /Armor Class|\bAC\b/i.test(t) && /Hit Points|\bHP\b/i.test(t);
  /* Text becomes one stat block, or several when it holds marked stat blocks or headed sections that each read like one. */
  function parseText(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n'), MARK = /^>\s*\*\*\[Stat Block\]\*\*\s*$/i, out = [];
    if (lines.some(l => MARK.test(l))) {
      /* Quoted stat blocks, each opened by a "[Stat Block]" line. The quote marks and the inner markers are dropped. */
      for (let i = 0; i < lines.length; i++) {
        if (!MARK.test(lines[i])) continue;
        const body = [];
        for (i++; i < lines.length && !MARK.test(lines[i]) && (/^>/.test(lines[i]) || !lines[i].trim()); i++) {
          const l = lines[i].replace(/^(>\s?)+/, '');
          if (!/^\*\*\[Stat Block\]\*\*\s*$/i.test(l.trim())) body.push(l);
        }
        i--;
        const first = body.findIndex(l => l.trim());
        if (first >= 0) out.push(fromText(body.slice(first + 1).join('\n'), plainName(body[first])));
      }
      return out;
    }
    const heads = [];
    lines.forEach((l, i) => { if (/^#{1,6}\s+\S/.test(l)) heads.push(i); });
    if (heads.length > 1) {
      /* A heading starts a stat block when the lines right under it hold the numbers, or when its section does and no heading inside the section starts one.
         A heading that only names a part, such as Statistics, hands the start to the heading above it.
         A block runs to the next starting heading or to a higher heading. Text in between stays with the block above, so an import drops nothing. */
      const level = i => /^#+/.exec(lines[i])[0].length;
      const sectionEnd = k => { const x = heads.find(h => h > heads[k] && level(h) <= level(heads[k])); return x === undefined ? lines.length : x; };
      const direct = heads.map((h, k) => statLike(lines.slice(h + 1, k + 1 < heads.length ? heads[k + 1] : lines.length).join('\n')));
      const forced = heads.map(() => false), start = heads.map(() => false), part = heads.map(() => false);
      heads.forEach((h, k) => {
        if (!direct[k] || !PARTS.test(plainName(lines[h]).replace(/[:.]$/, ''))) return;
        for (let j = k - 1; j >= 0; j--) if (level(heads[j]) < level(h)) { part[k] = true; forced[j] = true; break; }
      });
      for (let k = heads.length - 1; k >= 0; k--) {
        const end = sectionEnd(k);
        start[k] = !part[k] && (forced[k] || direct[k] || (statLike(lines.slice(heads[k] + 1, end).join('\n')) && !heads.some((x, j) => j > k && x < end && start[j])));
      }
      const starts = heads.filter((h, k) => start[k]);
      for (const h of starts) {
        const stop = heads.find(x => x > h && (starts.indexOf(x) >= 0 || level(x) < level(h)));
        out.push(fromText(lines.slice(h + 1, stop === undefined ? lines.length : stop).join('\n'), plainName(lines[h])));
      }
      if (out.length) return out;
    }
    const first = lines.findIndex(l => l.trim());
    if (first < 0) return [];
    const headed = /^#{1,6}\s/.test(lines[first]) || (lines.slice(first + 1).some(l => l.trim()) && lines[first].trim().length <= 60);
    return [fromText(headed ? lines.slice(first + 1).join('\n') : lines.join('\n'), headed ? plainName(lines[first]) : 'Creature')];
  }
  /* A JSON file may hold one stat block or a list. Each needs a name. The text may be given, or is built from a built-in-style block. */
  function parseJson(v) {
    const list = Array.isArray(v) ? v : v && Array.isArray(v.entries) ? v.entries : v && Array.isArray(v.monsters) ? v.monsters : [v];
    const out = [];
    for (const o of list) {
      if (!o || typeof o !== 'object') continue;
      const n = typeof o.name === 'string' ? o.name : typeof o.n === 'string' ? o.n : '';
      if (!n.trim()) continue;
      let text = typeof o.text === 'string' ? o.text : '';
      if (!text && Array.isArray(o.abil) && o.abil.length === 6 && o.abil.every(Number.isFinite)) { try { text = srdText(Object.assign({ size: 'Medium', type: 'creature', align: 'unaligned', ac: 0, hp: 0, speed: '', cr: '0', xp: 0, pb: 2 }, o)); } catch (e) { text = ''; } }
      const guess = fromText(text, n);
      const num = (a, b) => (Number.isFinite(Number(a)) && a !== '' && a !== null && a !== undefined ? Number(a) : b);
      out.push({ n, text, ac: num(o.ac, guess.ac), hp: num(o.hp, guess.hp), cr: o.cr !== undefined && o.cr !== null ? String(o.cr) : guess.cr, size: num(o.size, CELLS[o.size] || guess.size) });
    }
    return out;
  }
  function parse(text) {
    const t = String(text || '').trim();
    if (!t) return [];
    if (t[0] === '{' || t[0] === '[') { try { return parseJson(JSON.parse(t)); } catch (e) { /* not JSON, so it is read as text */ } }
    return parseText(t);
  }
  function importBlocks(list) {
    const room = MAX_LIVE - E.filter(e => !e.deleted).length, take = list.slice(0, Math.max(0, room));
    let at = stamp();
    const added = clean(take.map(b => Object.assign({}, b, { id: newId() + (at % 1000), kind: 'block', updated: at++, cr: String(b.cr || '') })));
    const saved = added.length ? (E = clean(added.concat(E)), save()) : Promise.resolve();
    return { added: added.length, skipped: list.length - added.length, saved };
  }

  /* ---------- Pictures ---------- */
  /* A chosen picture becomes a square of at most 256 pixels, cut from its middle. */
  function square(file) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) return rej(new Error('That file is not a picture.'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const side = Math.min(img.naturalWidth, img.naturalHeight), px = Math.min(256, side);
        if (!side) return rej(new Error('That picture is empty.'));
        const c = document.createElement('canvas'); c.width = c.height = px;
        c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
        let out = '';
        for (const type of ['image/webp', 'image/png', 'image/jpeg']) { out = c.toDataURL(type, 0.86); if (validImg(out)) break; }
        validImg(out) ? res(out) : rej(new Error('That picture could not be read.'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That picture could not be read.')); };
      img.src = url;
    });
  }
  function pickPicture(then) {
    const f = $('monFile');
    f.value = '';
    f.onchange = () => { const file = f.files && f.files[0]; if (file) square(file).then(then, e => note(e.message, true)); };
    f.click();
  }

  /* ---------- Looking a stat block up by its key: "srd:5.1:Name" or "own:id" ---------- */
  const KEY = /^(srd:5\.[12]:.{1,80}|own:[A-Za-z0-9_-]{1,60})$/;
  async function resolve(key) {
    if (typeof key !== 'string' || !KEY.test(key)) return null;
    if (key.indexOf('own:') === 0) {
      const e = E.find(x => x.kind === 'block' && x.id === key.slice(4));
      return e ? { key, own: true, n: e.n, text: e.text, ac: e.ac, hp: e.hp, cr: e.cr, size: e.size, sub: 'Your own stat block', entry: e } : null;
    }
    const ver = key.slice(4, 7), name = key.slice(8);
    const b = (await loadSrd(ver)).find(x => x.n === name);
    return b ? { key, own: false, n: b.n, text: srdText(b), ac: b.ac, hp: b.hp, cr: b.cr, size: CELLS[b.size] || 1, sub: 'SRD ' + ver, block: b } : null;
  }

  /* ---------- The library dialog ---------- */
  let view = 'list', cur = null, pick = null, editing = null, armed = 0, sheet = null, listToken = 0;
  const table = () => (B.table && B.table.active() ? B.table : null);
  const rulesNow = () => { const t = table(); if (t) return t.rules(); let v = ''; try { v = localStorage.getItem(PREF); } catch (e) { /* default */ } return RULES[v] ? v : '5.2'; };
  const isOpen = () => !$('monBack').hidden;
  function show(v) {
    view = v;
    for (const k of ['list', 'block', 'edit', 'import']) $('monV_' + k).hidden = k !== v;
    $('monDlg').hidden = false; $('sheetDlg').hidden = true; $('monBack').hidden = false;
    armed = 0;
  }
  const crNum = cr => (cr === '1/8' ? 0.125 : cr === '1/4' ? 0.25 : cr === '1/2' ? 0.5 : Number(cr) || 0);
  const BANDS = { '': [0, 99], a: [0, 1], b: [2, 4], c: [5, 10], d: [11, 16], e: [17, 99] };
  async function renderList() {
    if (!$('monBack') || $('monBack').hidden || view !== 'list') return;
    const mine = ++listToken, ver = rulesNow(), src = $('monSource').value, q = $('monSearch').value.trim().toLowerCase(), band = BANDS[$('monCr').value] || BANDS[''];
    $('monRules').value = ver;
    let srd = [], failed = '';
    if (src !== 'own') { try { srd = await loadSrd(ver); } catch (e) { failed = e.message; } }
    if (mine !== listToken) return; // a newer search is already drawing
    const rows = (src === 'srd' ? [] : blocks().map(e => ({ key: 'own:' + e.id, n: e.n, cr: e.cr, sub: 'Yours' })))
      .concat(srd.map(b => ({ key: 'srd:' + ver + ':' + b.n, n: b.n, cr: b.cr, sub: b.size + ' ' + b.type })))
      .filter(r => (!q || r.n.toLowerCase().indexOf(q) >= 0 || r.sub.toLowerCase().indexOf(q) >= 0) && ($('monCr').value === '' || (r.cr !== '' && crNum(r.cr) >= band[0] && crNum(r.cr) <= band[1])))
      .sort((a, b) => a.n.localeCompare(b.n));
    const box = $('monList');
    box.textContent = '';
    for (const r of rows) {
      const b = document.createElement('button'), h = document.createElement('b'), c = document.createElement('span'), s = document.createElement('small');
      b.type = 'button'; b.className = 'jrow'; b.dataset.key = r.key;
      h.textContent = r.n; c.textContent = r.cr === '' ? '' : 'CR ' + r.cr; s.textContent = r.sub;
      b.append(h, c, s); b.onclick = () => openBlock(r.key);
      box.appendChild(b);
    }
    if (!rows.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = failed || (src === 'own' && !q ? 'No stat blocks of your own yet. Import or write one.' : 'Nothing matches.'); box.appendChild(e); }
    $('monCount').textContent = rows.length + (rows.length === 1 ? ' stat block' : ' stat blocks') + (failed && rows.length ? '. ' + failed : '');
    $('monHint').textContent = pick ? 'Pick the stat block for ' + pick.name + '.' : 'Built-in monsters come from the System Reference Document. Your own stat blocks and pictures stay private.';
  }
  async function openBlock(key) {
    let r = null;
    try { r = await resolve(key); } catch (e) { note(e.message, true); }
    if (!r) { showList(); return; }
    cur = r; show('block');
    $('monName').textContent = r.n;
    $('monSub').textContent = r.sub;
    $('monBody').innerHTML = html(r.text || 'This stat block has no text yet.');
    $('monBody').scrollTop = 0;
    const img = artFor(r.n), pic = $('monPic');
    pic.hidden = !img; if (img) pic.src = img; else pic.removeAttribute('src');
    $('monPicDrop').hidden = !img;
    $('monPicSet').textContent = img ? 'Change picture' : 'Set picture';
    $('monEdit').hidden = $('monDelete').hidden = !r.own;
    $('monCopy').hidden = r.own;
    $('monDelete').textContent = 'Delete';
    const t = table();
    $('monAddRow').hidden = !!pick || !t;
    $('monLink').hidden = !pick;
    if (pick) $('monLink').textContent = 'Use for ' + pick.name;
    $('monNoTable').hidden = !!pick || !!t;
    $('monQty').value = 1;
    note('');
  }
  function showList() { cur = null; show('list'); renderList(); }
  function addToMap() {
    const t = table();
    if (!t || !cur || !t.canEdit()) return;
    const count = U.int($('monQty').value, 1, 20, 1), img = artFor(cur.n);
    const added = t.addTokens(Array.from({ length: count }, (x, i) => ({ name: (count > 1 ? cur.n.slice(0, 56) + ' ' + (i + 1) : cur.n), hp: cur.hp, vision: 0, color: MONSTER_COLOUR, img, w: cur.size, h: cur.size, sb: cur.key })));
    t.toast(added.length === 1 ? cur.n + ' placed on the map' : added.length + ' × ' + cur.n + ' placed on the map');
    close();
  }
  function setPicture() {
    if (!cur) return;
    const name = cur.n, key = cur.key;
    pickPicture(img => { if (put({ id: 'art-' + slug(name), kind: 'art', n: name, img }) && cur && cur.key === key) openBlock(key); });
  }
  function dropPicture() { if (cur) { drop('art-' + slug(cur.n)); openBlock(cur.key); } }
  function copyToMine() {
    if (!cur) return;
    const id = newId();
    if (put({ id, kind: 'block', n: cur.n.slice(0, 53) + ' (copy)', ac: cur.ac, hp: cur.hp, cr: cur.cr, size: cur.size, text: cur.text })) openEdit('own:' + id);
  }
  function openEdit(key) {
    const e = key ? E.find(x => x.kind === 'block' && 'own:' + x.id === key) : null;
    editing = e ? e.id : null;
    show('edit');
    $('monEditTitle').textContent = e ? 'Edit stat block' : 'New stat block';
    $('meName').value = e ? e.n : ''; $('meAc').value = e ? e.ac : 10; $('meHp').value = e ? e.hp : 10; $('meCr').value = e ? e.cr : ''; $('meSize').value = String(e ? e.size : 1);
    $('meText').value = e ? e.text : '';
    $('meErr').hidden = true;
  }
  function saveEdit() {
    const n = $('meName').value.trim(), cr = $('meCr').value.trim();
    const fail = m => { $('meErr').textContent = m; $('meErr').hidden = false; };
    if (!n) return fail('Give the stat block a name.');
    if (!CR.test(cr)) return fail('Challenge is a number such as 3 or 1/2, or empty.');
    const id = editing || newId();
    if (!put({ id, kind: 'block', n, ac: $('meAc').value, hp: $('meHp').value, cr, size: $('meSize').value, text: $('meText').value })) return fail('The library is full. Delete a stat block or a picture first.');
    openBlock('own:' + id);
  }
  function removeBlock() {
    if (!cur || !cur.own) return;
    if (Date.now() - armed > 4000) { armed = Date.now(); $('monDelete').textContent = 'Press again to delete'; return; }
    drop(cur.entry.id); showList();
  }
  async function runImport() {
    const files = [...($('miFile').files || [])], texts = [];
    const pasted = $('miText').value;
    if (pasted.trim()) texts.push(pasted);
    for (const f of files) { if (f.size > 5e6) { $('miNote').textContent = f.name + ' is over 5 MB and was skipped.'; continue; } try { texts.push(await f.text()); } catch (e) { /* unreadable file */ } }
    const found = texts.flatMap(parse);
    if (!found.length) { $('miNote').textContent = 'No stat block found. Paste text with a name on its first line, or choose a text or JSON file.'; $('miNote').classList.add('err'); return; }
    const r = importBlocks(found);
    $('miNote').classList.toggle('err', !r.added);
    $('miNote').textContent = 'Imported ' + r.added + (r.added === 1 ? ' stat block.' : ' stat blocks.') + (r.skipped ? ' ' + r.skipped + ' did not fit: the library holds ' + MAX_LIVE + ' entries.' : '');
    if (r.added) { $('miText').value = ''; $('miFile').value = ''; $('monSource').value = 'own'; $('monSearch').value = ''; $('monCr').value = ''; showList(); await r.saved; if (!$('monNote').classList.contains('err')) note('Imported ' + r.added + (r.added === 1 ? ' stat block.' : ' stat blocks.') + ' ' + $('monNote').textContent); }
  }
  function open(opt) {
    pick = (opt && opt.pick) || null;
    if (!pick) sheet = null;
    note('');
    $('monSearch').value = ''; $('monCr').value = ''; // each visit starts from the whole list
    showList();
    if (!window.matchMedia('(pointer: coarse)').matches) $('monSearch').focus();
  }
  function close() {
    if (pick && sheet) { pick = null; return showSheet(); } // the library was opened from a token sheet, so closing it goes back there
    pick = null; sheet = null; cur = null;
    $('monBack').hidden = true;
  }

  /* ---------- The token sheet ---------- */
  async function showSheet() {
    const s = sheet;
    $('monDlg').hidden = true; $('sheetDlg').hidden = false; $('monBack').hidden = false;
    $('shErr').hidden = true;
    const pic = $('shPic'), src = B.portraitSrc(s.img);
    pic.hidden = !src; if (src) pic.src = src; else pic.removeAttribute('src');
    $('shPicNone').hidden = !!src; $('shPicDrop').hidden = !s.img;
    let r = null;
    if (s.sb) { try { r = await resolve(s.sb); } catch (e) { /* shown as missing below */ } }
    if (sheet !== s) return;
    $('shBlockName').textContent = s.sb ? (r ? r.n + ' (' + r.sub + ')' : 'The linked stat block is not in this library.') : 'No stat block linked.';
    $('shUnlink').hidden = !s.sb;
    $('shLink').textContent = s.sb ? 'Change' : 'Link a stat block';
    $('shBody').hidden = !r;
    $('shBody').innerHTML = r ? html(r.text) : '';
  }
  function openSheet(id) {
    const t = table(), tk = t && t.token(id);
    if (!tk) return;
    sheet = { id: tk.id, img: tk.img, sb: tk.sb || '' };
    $('shName').value = tk.name; $('shHp').value = tk.hp; $('shVision').value = tk.vision; $('shColour').value = /^#[0-9a-f]{6}$/i.test(tk.color) ? tk.color : MONSTER_COLOUR; $('shSize').value = String(Math.max(tk.w, tk.h));
    sheet.size0 = $('shSize').value;
    showSheet();
  }
  function saveSheet() {
    const t = table();
    if (!t || !sheet) return close();
    const name = $('shName').value.trim();
    if (!name) { $('shErr').textContent = 'Give the token a name.'; $('shErr').hidden = false; return; }
    /* An emptied number box means 0. Left to the token's own default, an emptied vision would give a monster sight. */
    const patch = { name, hp: $('shHp').value || 0, vision: $('shVision').value || 0, color: $('shColour').value, img: sheet.img, sb: sheet.sb };
    if ($('shSize').value !== sheet.size0) patch.w = patch.h = U.int($('shSize').value, 1, 8, 1); // an untouched size keeps a token that is wider than tall
    if (t.canEdit()) t.update(sheet.id, patch);
    sheet = null; pick = null; $('monBack').hidden = true;
  }
  function linkPicked() {
    if (!pick || !sheet || !cur) return;
    sheet.sb = cur.key;
    if (!sheet.img) sheet.img = artFor(cur.n);
    if (!U.int($('shHp').value, 0, 99999, 0)) $('shHp').value = cur.hp;
    pick = null; showSheet();
  }

  function init() {
    if (!$('monBack')) return;
    const on = (id, fn, ev) => { const n = $(id); if (n) n.addEventListener(ev || 'click', fn); };
    on('btnMonsters', () => open()); on('btnMonsters2', () => open());
    on('btnSheet', () => { const t = table(), s = t && t.selected(); if (s) openSheet(s.id); else if (t) t.toast('Select a token first.', true); });
    on('monClose', close); on('monBackBtn', showList); on('monAdd', addToMap); on('monLink', linkPicked);
    on('monPicSet', setPicture); on('monPicDrop', dropPicture); on('monCopy', copyToMine); on('monEdit', () => cur && openEdit(cur.key)); on('monDelete', removeBlock);
    on('monNew', () => openEdit(null)); on('monImport', () => { show('import'); $('miNote').textContent = ''; $('miNote').classList.remove('err'); });
    on('meSave', saveEdit); on('meCancel', () => (editing ? openBlock('own:' + editing) : showList()));
    on('miRun', runImport); on('miCancel', showList);
    on('monSearch', renderList, 'input'); on('monSource', renderList, 'change'); on('monCr', renderList, 'change');
    on('monRules', e => {
      const v = RULES[e.target.value] ? e.target.value : '5.2', t = table();
      try { localStorage.setItem(PREF, v); } catch (x) { /* the choice lasts until the page closes */ }
      if (t) t.setRules(v);
      renderList();
    }, 'change');
    on('shDone', saveSheet); on('shCancel', () => { sheet = null; pick = null; $('monBack').hidden = true; });
    on('shPicSet', () => pickPicture(img => { if (sheet) { sheet.img = img; showSheet(); } }));
    on('shPicDrop', () => { if (sheet) { sheet.img = ''; showSheet(); } });
    on('shLink', () => { if (sheet) open({ pick: { name: $('shName').value.trim() || 'this token' } }); });
    on('shUnlink', () => { if (sheet) { sheet.sb = ''; showSheet(); } });
    $('monBack').addEventListener('pointerdown', e => { if (e.target === $('monBack')) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  B.mon = { open, close, isOpen, sync, sheet: openSheet, parse, html, clean, merge, resolve, srdText, loadSrd, entries: () => E.filter(e => !e.deleted), all: () => E, ready, RULES };
})();
