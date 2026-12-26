/* Battle-Map-Forge: saved tables. With no server they stay on this device, in IndexedDB or localStorage.
   Served by the Battle-Map-Forge server, they are kept there, so every device that opens the server sees the same list. */
(function (B) {
  'use strict';
  const DB = 'bmf', META = 'meta', DATA = 'data', LS_INDEX = 'bmf.index', LS_TABLE = 'bmf.t.';
  let opening = null;

  /* Resolves to the database, or to null when this browser refuses IndexedDB. */
  function open() {
    if (opening) return opening;
    opening = new Promise(res => {
      let rq, done = false;
      const finish = v => { if (!done) { done = true; res(v); } };
      try { rq = window.indexedDB.open(DB, 1); } catch (e) { return finish(null); }
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(DATA)) d.createObjectStore(DATA);
      };
      rq.onsuccess = () => finish(rq.result);
      rq.onerror = () => finish(null);
      rq.onblocked = () => finish(null);
      setTimeout(() => finish(null), 4000);
    });
    return opening;
  }
  /* Runs fn inside one transaction. Resolves with fn's request result once the transaction commits. */
  function run(d, mode, fn) {
    return new Promise((res, rej) => {
      const t = d.transaction([META, DATA], mode), rq = fn(t);
      t.oncomplete = () => res(rq ? rq.result : undefined);
      t.onerror = t.onabort = () => rej(t.error || new Error('storage failed'));
    });
  }

  const ls = {
    index() { try { const a = JSON.parse(localStorage.getItem(LS_INDEX)); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
    setIndex(a) { localStorage.setItem(LS_INDEX, JSON.stringify(a)); }
  };

  const local = {
    /* Summaries of every saved table, newest first. */
    async list() {
      const d = await open();
      const a = d ? await run(d, 'readonly', t => t.objectStore(META).getAll()) : ls.index();
      return (a || []).filter(m => m && typeof m.id === 'string').sort((x, y) => (y.updated || 0) - (x.updated || 0));
    },
    async load(id) {
      const d = await open();
      if (d) return (await run(d, 'readonly', t => t.objectStore(DATA).get(id))) || null;
      try { return JSON.parse(localStorage.getItem(LS_TABLE + id)); } catch (e) { return null; }
    },
    async save(meta, data) {
      const d = await open();
      if (d) return run(d, 'readwrite', t => { t.objectStore(DATA).put(data, meta.id); t.objectStore(META).put(meta); });
      localStorage.setItem(LS_TABLE + meta.id, JSON.stringify(data));
      ls.setIndex(ls.index().filter(m => m.id !== meta.id).concat(meta));
    },
    async remove(id) {
      const d = await open();
      if (d) return run(d, 'readwrite', t => { t.objectStore(DATA).delete(id); t.objectStore(META).delete(id); });
      try { localStorage.removeItem(LS_TABLE + id); ls.setIndex(ls.index().filter(m => m.id !== id)); } catch (e) { /* storage unavailable */ }
    }
  };

  /* ---------- The server, when one serves this page ---------- */
  const TOKEN_KEY = 'bmf.token';
  const net = B.net = {
    /* The server adds this tag to the page it serves. A page from disk or a plain web host has none and makes no request. */
    on: !!document.querySelector('meta[name="bmf-server"]'),
    info: null,
    token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    /* One request to the server's own address. Rejects with an error whose code says why: 'auth', 'conflict', 'offline' or the status. */
    async api(path, opt) {
      opt = opt || {};
      const headers = {}, t = net.token();
      if (t) headers.authorization = 'Bearer ' + t;
      if (opt.body !== undefined) headers['content-type'] = 'application/json';
      let res;
      try { res = await fetch('api/' + path, { method: opt.method || 'GET', headers, body: opt.body === undefined ? undefined : JSON.stringify(opt.body), keepalive: !!opt.keepalive, cache: 'no-store' }); }
      catch (e) { throw Object.assign(new Error('The server did not answer.'), { code: 'offline' }); }
      const body = await res.json().catch(() => null);
      if (res.ok) return body;
      throw Object.assign(new Error((body && body.error) || 'The server refused the request.'), { code: res.status === 401 ? 'auth' : res.status === 409 ? 'conflict' : res.status });
    },
    /* Reads what the server allows this device. Resolves to false when a password is still needed. */
    async hello() { net.info = await net.api('info'); return net.info.authed; },
    async login(password) {
      const r = await net.api('login', { method: 'POST', body: { password } });
      try { localStorage.setItem(TOKEN_KEY, r.token); } catch (e) { /* the sign-in lasts until this page closes */ }
      return net.hello();
    }
  };
  /* The revision of each table as this device last read or wrote it. The server refuses a save made from an older one. */
  const revs = new Map();
  const remote = {
    async list() {
      const a = await net.api('tables');
      a.forEach(m => revs.set(m.id, m.rev)); // the list is read only while no table is open, so it is the freshest word on every table
      return a.filter(m => m && typeof m.id === 'string').sort((x, y) => (y.updated || 0) - (x.updated || 0));
    },
    async load(id) {
      const t = await net.api('tables/' + encodeURIComponent(id)).catch(e => { if (e.code === 404) return null; throw e; });
      if (!t) return null;
      revs.set(id, t.meta.rev);
      return t.data;
    },
    async save(meta, data, force) {
      const r = await net.api('tables/' + encodeURIComponent(meta.id), { method: 'PUT', body: { meta, data, base: revs.get(meta.id), force: !!force } });
      revs.set(meta.id, r.rev);
    },
    /* Stores a table only when the server holds none under its id. */
    async add(meta, data) {
      const r = await net.api('tables/' + encodeURIComponent(meta.id), { method: 'PUT', body: { meta, data, create: true } });
      revs.set(meta.id, r.rev);
    },
    async remove(id) {
      if (!revs.has(id)) return; // never stored, so there is nothing to delete
      await net.api('tables/' + encodeURIComponent(id) + '?base=' + revs.get(id), { method: 'DELETE' });
      revs.delete(id);
    },
    rev: id => revs.get(id),
    setRev(id, rev) { if (Number.isInteger(rev)) revs.set(id, rev); else revs.delete(id); }
  };
  /* One named document kept on this device apart from the tables, such as the user's own stat blocks. */
  const DOC = '~doc.', LS_DOC = 'bmf.doc.';
  local.getDoc = async function (name) {
    const d = await open();
    if (d) return (await run(d, 'readonly', t => t.objectStore(DATA).get(DOC + name))) || null;
    try { return JSON.parse(localStorage.getItem(LS_DOC + name)); } catch (e) { return null; }
  };
  local.putDoc = async function (name, value) {
    const d = await open();
    if (d) return run(d, 'readwrite', t => { t.objectStore(DATA).put(value, DOC + name); });
    localStorage.setItem(LS_DOC + name, JSON.stringify(value));
  };
  /* Reads a document, passes it through fn and stores the result, all inside one transaction. Resolves to what was stored. */
  local.mergeDoc = async function (name, fn) {
    const d = await open();
    let out;
    if (d) { await run(d, 'readwrite', t => { const s = t.objectStore(DATA), g = s.get(DOC + name); g.onsuccess = () => { out = fn(g.result || null); s.put(out, DOC + name); }; }); return out; }
    let old = null;
    try { old = JSON.parse(localStorage.getItem(LS_DOC + name)); } catch (e) { /* nothing stored */ }
    out = fn(old);
    localStorage.setItem(LS_DOC + name, JSON.stringify(out));
    return out;
  };
  local.add = local.save; local.rev = () => undefined; local.setRev = () => {};

  B.dbLocal = local;
  B.db = net.on ? remote : local;
})(window.BMF);
