// Offline support: the app itself is cached so it opens without a connection.
// Your log lives in IndexedDB and never goes through here.
const VERSION = 'reel-log-v15';
const SHELL = ['./', 'index.html', 'styles.css', 'js/app.js', 'js/db.js', 'js/tmdb.js', 'js/sync.js', 'js/stats.js', 'js/ui.js', 'js/context.js', 'js/browse.js', 'js/lists.js', 'js/alerts.js', 'js/themes.js', 'js/badges.js', 'js/people.js', 'js/must-watch.js', 'js/studios.js', 'js/partner.js', 'js/couple.js', 'js/nav.js', 'js/recs.js', 'js/tonight.js', 'js/time.js', 'js/export.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const IMAGES = 'reel-log-images';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== IMAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Posters: cache once, reuse forever (they never change).
  if (url.hostname === 'image.tmdb.org') {
    e.respondWith(caches.open(IMAGES).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  // App files: network first so updates arrive, cache when offline.
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
  }
});
