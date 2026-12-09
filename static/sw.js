// Service worker: makes the game installable (add to home screen). It never caches the game itself,
// so every launch runs the latest version; only an offline notice is kept for when there's no network.
const CACHE = 'offline-v1', OFFLINE = '/static/offline.html', ICON = '/static/icons/icon-192.png';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, ICON]))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const fallback = e.request.mode === 'navigate' ? OFFLINE : new URL(e.request.url).pathname === ICON ? ICON : null;
  if (!fallback) return;                              // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => caches.match(fallback)));
});
