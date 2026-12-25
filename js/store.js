/* Battle-Map-Forge: saved tables on this device. IndexedDB holds them. localStorage is the fallback. */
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

  B.db = {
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
})(window.BMF);
