// Service worker: makes the game installable (add to home screen). It never caches the game itself,
// so every launch runs the latest version; only an offline notice is kept for when there's no network.
const CACHE = 'offline-v1', OFFLINE = '/static/offline.html', ICON = '/static/icons/icon-192.png';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, ICON]))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// "Your turn" from the server: show it, one at a time per room (a newer one replaces the old)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Pocket Swing Golf', {
    body: d.body || '', tag: d.tag || 'turn', renotify: true, icon: ICON, badge: ICON,
    vibrate: [120, 60, 120], data: { url: d.url || '/play' },
  }));
});
// Tapping it brings the controller back (or opens it)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/play', self.location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((w) => new URL(w.url).pathname === '/play');
    if (c) return c.focus();
    return self.clients.openWindow(url.href);
  }));
});
self.addEventListener('fetch', (e) => {
  const fallback = e.request.mode === 'navigate' ? OFFLINE : new URL(e.request.url).pathname === ICON ? ICON : null;
  if (!fallback) return;                              // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => caches.match(fallback)));
});
