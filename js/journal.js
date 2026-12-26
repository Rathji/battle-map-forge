/* Battle-Map-Forge session notes: a dated journal for the whole campaign, apart from any one table.
   Kept in this browser, and on the server when one serves the page. */
(function () {
  'use strict';
  const B = window.BMF = window.BMF || {};
  const $ = id => document.getElementById(id);
  /* A device adds notes up to MAX_LIVE. The stored list may hold MAX, which leaves room for removal markers and for two devices' notes merged. */
  const KEY = 'bmf.journal', MAX = 600, MAX_LIVE = 300, MAX_TEXT = 16000;
  const ID = /^[A-Za-z0-9_-]{1,40}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;

  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* Anything read from storage or the server passes through here. A removed note stays as a marker, so the removal reaches other devices. */
  function clean(list) {
    const seen = new Set(), out = [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID.test(e.id) || seen.has(e.id)) continue;
      seen.add(e.id);
      const updated = Number.isFinite(e.updated) ? e.updated : 0;
      /* `from` is the stamp of the version an edit or a removal started from. It tells a change built on this device's text from one made without seeing it. */
      const from = Number.isFinite(e.from) ? e.from : 0;
      out.push(e.deleted === true ? { id: e.id, deleted: true, updated, from } : {
        id: e.id, updated, from, title: typeof e.title === 'string' ? e.title.slice(0, 80) : '',
        date: typeof e.date === 'string' && DATE.test(e.date) ? e.date : today(), text: typeof e.text === 'string' ? e.text.slice(0, MAX_TEXT) : ''
      });
    }
    /* Past the limit, which only a merge of two full journals can reach, the oldest removal markers go first, then the oldest notes. */
    out.sort((a, b) => (a.deleted ? 1 : 0) - (b.deleted ? 1 : 0) || b.updated - a.updated);
    return out.slice(0, MAX);
  }
  /* Two copies of the journal become one: for each note, the copy changed last is kept. */
  function merge(a, b) {
    const by = new Map();
    for (const e of clean(a).concat(clean(b))) { const o = by.get(e.id); if (!o || e.updated > o.updated) by.set(e.id, e); }
    return clean([...by.values()]);
  }
  const same = (a, b) => JSON.stringify(a.slice().sort((x, y) => x.id < y.id ? -1 : 1)) === JSON.stringify(b.slice().sort((x, y) => x.id < y.id ? -1 : 1));

  let J = (() => { try { return clean((JSON.parse(localStorage.getItem(KEY) || 'null') || {}).entries); } catch (e) { return []; } })();
  let rev, synced = false, timer = 0, sending = null, cur = null, fromList = true, armed = 0, typed = false, kept = false;
  /* A stamp later than this device's clock and later than every stamp seen, so an edit made after reading another device's copy always counts as newer, whatever that device's clock said. */
  const stamp = () => J.reduce((m, e) => Math.max(m, e.updated + 1), Date.now());
  /* Takes a merged journal. When another device or tab changed the note open here after the user typed in it, the user's version is kept as a note of its own. */
  function adopt(next) {
    const mine = cur && J.find(x => x.id === cur);
    let roomy = true;
    J = next;
    const theirs = mine && J.find(x => x.id === cur);
    if (!mine || mine.deleted || !theirs || theirs.updated === mine.updated) return;
    /* A change that started from exactly this device's latest text replaces it. Any other start means it was made without seeing that text. A larger stamp alone proves nothing. */
    const unseen = typed && theirs.from !== mine.updated && (theirs.deleted || theirs.text !== mine.text || theirs.title !== mine.title);
    if (unseen) {
      J = clean([{ id: newId(), title: (mine.title + ' (this device)').slice(0, 80), date: mine.date, text: mine.text, updated: stamp(), from: 0 }].concat(J));
      kept = true; roomy = keepLocal(); clearTimeout(timer); timer = setTimeout(push, 700); // the copy exists only here until it is stored and sent
    }
    typed = false;
    const said = 'Another device changed this note. The version typed here is kept as a separate note.' + (roomy ? '' : ' This browser has no room to store it, so keep this page open until it is saved on the server.');
    if (theirs.deleted) { showList(); if (unseen) { $('jHint').textContent = said; $('jHint').classList.add('err'); } }
    else { fill(theirs); if (unseen) status(said, true); }
  }
  const live = () => J.filter(e => !e.deleted).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updated - a.updated));
  const keepLocal = () => { try { localStorage.setItem(KEY, JSON.stringify({ entries: J })); return true; } catch (e) { return false; } };
  const status = (text, bad) => { const n = $('jSaved'); if (n) { n.textContent = text; n.classList.toggle('err', !!bad); } };

  /* Sends the journal. A save refused as out of date reads the server's copy, merges, and sends again. */
  function push() {
    if (!B.net || !B.net.on) return Promise.resolve();
    if (sending) return sending.then(push);
    sending = (async () => {
      for (let tries = 0; tries < 3; tries++) {
        try {
          if (!synced) { const r = await B.net.api('journal'); rev = r.rev; adopt(merge(J, r.journal && r.journal.entries)); synced = true; keepLocal(); renderLists(); }
          const sent = JSON.stringify(J);
          rev = (await B.net.api('journal', { method: 'PUT', body: { base: rev, journal: { entries: J } } })).rev;
          if (sent === JSON.stringify(J)) return kept ? undefined : status('Saved on the server.');
        } catch (e) {
          if (e.code !== 'conflict') return kept = false, status('Not saved on the server yet: ' + e.message + (keepLocal() ? ' The notes stay in this browser.' : ' This browser has no room for them either, so keep this page open.'), true);
          synced = false;
        }
      }
      kept = false; status('Not saved on the server yet: other devices keep changing the notes. The next edit tries again.', true);
    })().finally(() => { sending = null; });
    return sending;
  }
  function save() {
    const stored = keepLocal();
    const on = B.net && B.net.on;
    if (!stored) status('This browser has no room left for the notes.' + (on ? '' : ' Shorten a note or delete an old one.'), true);
    else if (!on) status('Saved in this browser.');
    clearTimeout(timer); timer = setTimeout(push, 700);
    renderLists();
  }
  async function sync() {
    if (!B.net || !B.net.on) return;
    try {
      const r = await B.net.api('journal'), theirs = clean(r.journal && r.journal.entries);
      rev = r.rev; synced = true;
      adopt(merge(J, theirs)); keepLocal(); renderLists();
      if (!same(J, theirs)) push(); // notes written while the server was out of reach
    } catch (e) { /* the notes kept in this browser stay in use */ }
  }

  /* ---------- Lists: one on the dashboard, one in the dialog ---------- */
  const nice = d => { const p = d.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
  function listInto(box, limit) {
    if (!box) return;
    box.textContent = '';
    const all = live(), shown = limit ? all.slice(0, limit) : all;
    if (!all.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No session notes yet.'; box.appendChild(e); return; }
    for (const n of shown) {
      const b = document.createElement('button'), h = document.createElement('b'), d = document.createElement('span'), s = document.createElement('small');
      b.type = 'button'; b.className = 'jrow'; b.dataset.id = n.id;
      h.textContent = n.title || 'Untitled note'; d.textContent = nice(n.date); s.textContent = n.text.replace(/\s+/g, ' ').trim().slice(0, 110) || 'Empty';
      b.appendChild(h); b.appendChild(d); b.appendChild(s);
      b.onclick = () => edit(n.id, box.id === 'jList');
      box.appendChild(b);
    }
    if (limit && all.length > limit) { const m = document.createElement('button'); m.type = 'button'; m.className = 'btn sm ghost'; m.textContent = 'All ' + all.length + ' notes'; m.onclick = () => open(); box.appendChild(m); }
  }
  function renderLists() {
    listInto($('dashNotes'), 6); listInto($('jList'), 0);
    const n = live().length, c = $('dashNoteCount'); if (c) c.textContent = n ? String(n) : '';
  }

  /* ---------- The dialog ---------- */
  const HINT = 'One note per session, or as many as the campaign needs. They belong to the campaign, apart from any one table.';
  const isOpen = () => !!$('journalBack') && !$('journalBack').hidden;
  function showList() { cur = null; $('jHint').textContent = HINT; $('jHint').classList.remove('err'); $('jEdit').hidden = true; $('jListView').hidden = false; $('journalTitle').textContent = 'Session notes'; renderLists(); }
  function fill(e) { $('jTitle').value = e.title; $('jDate').value = e.date; $('jText').value = e.text; count(); }
  function count() { $('jCount').textContent = $('jText').value.length + ' of ' + MAX_TEXT + ' characters'; }
  function disarm() { armed = 0; $('jDelete').textContent = 'Delete note'; }
  function open() { $('journalBack').hidden = false; showList(); $('jNew').focus(); }
  function edit(id, viaList) {
    const e = J.find(x => x.id === id && !x.deleted); if (!e) return;
    cur = id; fromList = viaList !== false; typed = false; kept = false; disarm();
    $('journalBack').hidden = false; $('jListView').hidden = true; $('jEdit').hidden = false; $('journalTitle').textContent = 'Session note';
    $('jBack').hidden = false;
    fill(e); status(B.net && B.net.on ? '' : 'Saved in this browser.');
    $('jText').focus();
  }
  function close() { $('journalBack').hidden = true; cur = null; renderLists(); }
  function add() {
    if (live().length >= MAX_LIVE) { open(); $('jHint').textContent = 'The journal holds ' + MAX_LIVE + ' notes, which is its limit. Delete one to add another.'; $('jHint').classList.add('err'); return null; }
    const e = { id: newId(), title: 'Session ' + (live().length + 1), date: today(), text: '', updated: stamp(), from: 0 };
    J = clean([e].concat(J)); save(); edit(e.id, !$('jListView').hidden && isOpen());
    $('jTitle').focus(); $('jTitle').select();
    return e.id;
  }
  function change() {
    const e = J.find(x => x.id === cur); if (!e || e.deleted) return;
    e.title = $('jTitle').value.slice(0, 80); e.text = $('jText').value.slice(0, MAX_TEXT);
    if (!typed) e.from = e.updated; // this run of typing started from the version shown
    e.updated = stamp(); typed = true; kept = false;
    if (DATE.test($('jDate').value)) e.date = $('jDate').value;
    count(); save();
  }
  function remove() {
    if (!armed) { armed = 1; $('jDelete').textContent = 'Press again to delete'; setTimeout(disarm, 3500); return; }
    const i = J.findIndex(x => x.id === cur); if (i < 0) return;
    J[i] = { id: cur, deleted: true, updated: stamp(), from: J[i].updated }; disarm(); save();
    fromList ? showList() : close();
  }

  function wire() {
    if (!$('journalBack')) return;
    $('jNew').onclick = add; $('jClose').onclick = close; $('jDone').onclick = close; $('jBack').onclick = showList; $('jDelete').onclick = remove;
    for (const id of ['jTitle', 'jDate', 'jText']) $(id).oninput = change;
    $('jText').maxLength = MAX_TEXT;
    $('journalBack').addEventListener('pointerdown', e => { if (e.target === $('journalBack')) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
    if ($('btnNoteNew')) $('btnNoteNew').onclick = add;
    if ($('btnJournal')) $('btnJournal').onclick = open;
    /* Another tab of this browser changed the notes. */
    window.addEventListener('storage', e => { if (e.key !== KEY || !e.newValue) return; try { adopt(merge(J, JSON.parse(e.newValue).entries)); renderLists(); } catch (err) { /* not a journal */ } });
  }

  B.journal = { sync, open, close, add, isOpen, entries: () => live().map(e => Object.assign({}, e)), all: () => J.map(e => Object.assign({}, e)), render: renderLists, merge, clean, stamp };
  wire(); renderLists();
})();
