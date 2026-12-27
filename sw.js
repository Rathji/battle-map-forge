/* Battle-Map-Forge: keeps the app's own files on this device so it opens without a connection. */
const CACHE = 'bmf-v5';
const FILES = ['./', 'index.html', 'css/style.css', 'js/data.js', 'js/maps.js', 'js/kit.js', 'js/io.js', 'js/store.js', 'js/theme.js', 'js/journal.js', 'js/monsters.js', 'js/srd51.js', 'js/srd52.js', 'js/media.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.indexOf('bmf-') === 0 && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Answers from the stored copy at once, then refreshes that copy from the app's own address when online. */
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.href.indexOf(self.registration.scope) !== 0) return;
  if (url.href.indexOf(self.registration.scope + 'api/') === 0 || url.href.indexOf(self.registration.scope + 'media/') === 0) return; // saved tables, the display feed and library files always come from the server
  const key = url.origin + url.pathname; // the player display adds ?display=1 to the same page
  e.respondWith(caches.open(CACHE).then(async cache => {
    const stored = await cache.match(key);
    const fresh = fetch(e.request).then(res => { if (res && res.ok) cache.put(key, res.clone()); return res; });
    if (stored) { fresh.catch(() => { /* offline: the stored copy is already on its way */ }); return stored; }
    return fresh;
  }));
});
