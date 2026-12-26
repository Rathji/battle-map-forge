/* Battle-Map-Forge appearance: theme colours, heading lettering, the campaign title and the banner image.
   The choice is kept in this browser, and on the server when one serves the page. */
(function () {
  'use strict';
  const B = window.BMF = window.BMF || {};
  const $ = id => document.getElementById(id);
  const KEY = 'bmf.prefs', APP = 'Battle-Map-Forge';
  const HEX = /^#[0-9a-f]{6}$/i, IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  const MAX_BANNER = 1400000; // characters of the stored image, about 1 MB

  const FONTS = {
    serif: '"Cinzel", "Trajan Pro", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    book: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
    sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, "Courier New", Consolas, monospace'
  };
  const PRESETS = [
    { id: 'arcane', name: 'Arcane', accent: '#d4af37', bg: '#0d0a14', panel: '#171022', text: '#ebe4f4', font: 'serif' },
    { id: 'ember', name: 'Ember', accent: '#e2703a', bg: '#120908', panel: '#1f1110', text: '#f4e6df', font: 'serif' },
    { id: 'forest', name: 'Forest', accent: '#9bc53d', bg: '#08100b', panel: '#111c14', text: '#e4f0e2', font: 'book' },
    { id: 'frost', name: 'Frost', accent: '#6fc3df', bg: '#070d14', panel: '#0f1a26', text: '#e2edf6', font: 'sans' },
    { id: 'crypt', name: 'Crypt', accent: '#d14b4b', bg: '#0c0708', panel: '#190e10', text: '#f2e3e3', font: 'serif' },
    { id: 'stone', name: 'Stone', accent: '#c9a66b', bg: '#0e0e0f', panel: '#1a1a1c', text: '#e8e6e1', font: 'sans' },
    { id: 'parchment', name: 'Parchment', accent: '#8a5a16', bg: '#e9dfc7', panel: '#f4ecd8', text: '#2c2416', font: 'book' },
    { id: 'slate', name: 'Slate', accent: '#2f6f9f', bg: '#dfe4ea', panel: '#f3f5f8', text: '#1c2530', font: 'sans' }
  ];
  const BASE = PRESETS[0];

  /* Anything read from storage or the server passes through here, so a bad value can never reach the page's styles. */
  function clean(p) {
    p = p && typeof p === 'object' ? p : {};
    const col = (v, d) => HEX.test(v) ? v.toLowerCase() : d;
    return {
      preset: PRESETS.some(x => x.id === p.preset) ? p.preset : (p.preset === 'custom' ? 'custom' : BASE.id),
      accent: col(p.accent, BASE.accent), bg: col(p.bg, BASE.bg), panel: col(p.panel, BASE.panel), text: col(p.text, BASE.text),
      font: FONTS[p.font] ? p.font : BASE.font,
      title: typeof p.title === 'string' ? p.title.trim().slice(0, 40) : '',
      banner: typeof p.banner === 'string' && p.banner.length <= MAX_BANNER && IMG.test(p.banner) ? p.banner : ''
    };
  }
  const readLocal = () => { try { return clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { return clean(null); } };
  let P = readLocal(), rev, timer = 0, synced = false;

  /* Dark text on a light accent, light text on a dark one. */
  function onAccent(hex) {
    const n = parseInt(hex.slice(1), 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.55 ? '#1b1305' : '#ffffff';
  }
  function apply() {
    const s = document.documentElement.style;
    s.setProperty('--bg', P.bg); s.setProperty('--panel', P.panel); s.setProperty('--text', P.text); s.setProperty('--gold', P.accent);
    s.setProperty('--on-acc', onAccent(P.accent)); s.setProperty('--display', FONTS[P.font]);
    const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = P.bg;
    const img = P.banner ? 'url("' + P.banner + '")' : '';
    const hero = $('hero'), bar = document.querySelector('.topbar');
    if (hero) { hero.style.backgroundImage = img; hero.classList.toggle('has-img', !!img); }
    if (bar) bar.style.backgroundImage = img ? 'linear-gradient(color-mix(in srgb, var(--panel) 78%, transparent), color-mix(in srgb, var(--panel) 78%, transparent)), ' + img : '';
    if ($('lobbyTitle')) $('lobbyTitle').textContent = P.title || APP;
    if ($('lobbyTag')) $('lobbyTag').textContent = P.title ? APP + '. A battle map for one dungeon master.' : 'A battle map for one dungeon master. Works offline.';
    if ($('brand')) $('brand').textContent = P.title || APP;
  }

  function note(text, bad) { const n = $('thNote'); if (!n) return; n.textContent = text; n.classList.toggle('err', !!bad); }
  const NOTE = 'The start screen and the bar above the map show the banner and the title.';

  /* The server's copy wins when this device starts. A change made here is sent a moment after the last edit. */
  async function push() {
    if (!B.net || !B.net.on || !synced) return;
    try { rev = (await B.net.api('settings', { method: 'PUT', body: { base: rev, settings: P } })).rev; }
    catch (e) {
      if (e.code !== 'conflict') return note('The server did not store the appearance: ' + e.message, true);
      /* Another device changed it meanwhile. The newest edit is kept, since nothing is lost but a colour choice. */
      try { rev = (await B.net.api('settings')).rev; rev = (await B.net.api('settings', { method: 'PUT', body: { base: rev, settings: P } })).rev; }
      catch (e2) { note('The server did not store the appearance: ' + e2.message, true); }
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(P)); }
    catch (e) { note('This browser has no room left for the banner image. Remove it or pick a smaller one.', true); }
    clearTimeout(timer); timer = setTimeout(push, 500);
  }
  async function sync() {
    if (!B.net || !B.net.on) return;
    try {
      const r = await B.net.api('settings');
      rev = r.rev; synced = true;
      if (r.settings) { P = clean(r.settings); try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* the server still holds it */ } apply(); fill(); }
      else if (JSON.stringify(P) !== JSON.stringify(clean(null))) push(); // a look chosen before the server existed moves to it
    } catch (e) { /* the look kept in this browser stays in use */ }
  }

  /* ---------- The dialog ---------- */
  function fill() {
    if (!$('themeGrid')) return;
    $('thAccent').value = P.accent; $('thBg').value = P.bg; $('thPanel').value = P.panel; $('thText').value = P.text;
    $('thFont').value = P.font; $('thTitle').value = P.title;
    $('thPrev').style.backgroundImage = P.banner ? 'url("' + P.banner + '")' : ''; $('thPrev').textContent = P.banner ? '' : 'No banner image';
    $('thDrop').hidden = !P.banner;
    for (const b of $('themeGrid').children) { const on = b.dataset.id === P.preset; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  }
  function change(patch) { P = clean(Object.assign({}, P, patch)); apply(); fill(); save(); }
  function open() { note(NOTE); fill(); $('themeBack').hidden = false; $('thDone').focus(); }
  function close() { $('themeBack').hidden = true; }

  /* Scales a picked image down to banner size. A phone photo is several megabytes, and the banner needs a fraction of that. */
  function readBanner(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const k = Math.min(1, 1600 / img.naturalWidth), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        let q = 0.86, out = cv.toDataURL('image/jpeg', q);
        while (out.length > MAX_BANNER && q > 0.4) { q -= 0.12; out = cv.toDataURL('image/jpeg', q); }
        out.length > MAX_BANNER ? rej(new Error('That image is too large, even scaled down.')) : res(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not an image this browser can read.')); };
      img.src = url;
    });
  }

  function wire() {
    const grid = $('themeGrid'); if (!grid) return;
    for (const t of PRESETS) {
      const b = document.createElement('button'), sw = document.createElement('i');
      b.type = 'button'; b.className = 'theme-opt'; b.dataset.id = t.id;
      for (const c of [t.bg, t.panel, t.accent, t.text]) { const s = document.createElement('b'); s.style.background = c; sw.appendChild(s); }
      b.appendChild(sw); b.appendChild(document.createTextNode(t.name));
      b.onclick = () => change({ preset: t.id, accent: t.accent, bg: t.bg, panel: t.panel, text: t.text, font: t.font });
      grid.appendChild(b);
    }
    const colour = (id, key) => { $(id).oninput = e => change({ preset: 'custom', [key]: e.target.value }); };
    colour('thAccent', 'accent'); colour('thBg', 'bg'); colour('thPanel', 'panel'); colour('thText', 'text');
    $('thFont').onchange = e => change({ font: e.target.value });
    $('thTitle').oninput = e => { P = clean(Object.assign({}, P, { title: e.target.value })); apply(); save(); };
    $('thPick').onclick = () => $('thFile').click();
    $('thFile').onchange = async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try { change({ banner: await readBanner(f) }); note(NOTE); } catch (err) { note(err.message, true); }
    };
    $('thDrop').onclick = () => change({ banner: '' });
    $('thReset').onclick = () => { P = clean(null); apply(); fill(); save(); note(NOTE); };
    $('thDone').onclick = close;
    $('themeBack').addEventListener('pointerdown', e => { if (e.target === $('themeBack')) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('themeBack').hidden) { e.stopPropagation(); close(); } }, true);
    for (const id of ['btnTheme', 'btnTheme2']) if ($(id)) $(id).onclick = open;
  }

  B.theme = { apply, sync, open, close, presets: PRESETS, get: () => Object.assign({}, P), set: change, isOpen: () => !!$('themeBack') && !$('themeBack').hidden };
  apply(); wire();
})();
