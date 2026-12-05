// Offline support: the app itself is cached so it opens without a connection.
// Your log lives in IndexedDB and never goes through here.
// TMDB answers (title pages, seasons, search) are kept too, so anything you
// have opened before still shows when there is no signal.
const VERSION = 'reel-log-v18';
const SHELL = ['./', 'index.html', 'styles.css', 'js/app.js', 'js/db.js', 'js/tmdb.js', 'js/sync.js', 'js/stats.js', 'js/ui.js', 'js/context.js', 'js/browse.js', 'js/lists.js', 'js/alerts.js', 'js/themes.js', 'js/badges.js', 'js/badge-detail.js', 'js/people.js', 'js/must-watch.js', 'js/studios.js', 'js/partner.js', 'js/couple.js', 'js/nav.js', 'js/recs.js', 'js/tonight.js', 'js/time.js', 'js/export.js', 'js/watchnote.js', 'js/rank.js', 'js/recap.js', 'js/order.js', 'js/match.js', 'js/streams.js', 'js/offline.js', 'js/favs.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const IMAGES = 'reel-log-images';
const API = 'reel-log-tmdb';
const API_MAX = 1500;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== IMAGES && k !== API).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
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
  // TMDB answers: always ask TMDB first; use the last copy only when offline.
  if (url.hostname === 'api.themoviedb.org') {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(API).then(async (c) => {
          await c.put(e.request, copy);
          if (Math.random() < 0.05) { const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - API_MAX))) c.delete(k); }
        });
      }
      return res;
    }).catch(() => caches.open(API).then((c) => c.match(e.request)).then((r) => r || Response.error())));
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
