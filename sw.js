// Offline support: the app itself is cached so it opens without a connection.
// Your log lives in IndexedDB and never goes through here.
// TMDB answers (title pages, seasons, search) are kept too, so anything you
// have opened before still shows when there is no signal.
const VERSION = 'reel-log-v48';
const SHELL = ['./', 'index.html', 'styles.css', 'js/app.js', 'js/db.js', 'js/tmdb.js', 'js/sync.js', 'js/stats.js', 'js/ui.js', 'js/context.js', 'js/browse.js', 'js/lists.js', 'js/alerts.js', 'js/themes.js', 'js/badges.js', 'js/badge-detail.js', 'js/people.js', 'js/must-watch.js', 'js/studios.js', 'js/partner.js', 'js/couple.js', 'js/nav.js', 'js/recs.js', 'js/tonight.js', 'js/time.js', 'js/export.js', 'js/watchnote.js', 'js/rank.js', 'js/recap.js', 'js/order.js', 'js/match.js', 'js/streams.js', 'js/offline.js', 'js/favs.js', 'js/history.js', 'js/check.js', 'js/wrapped.js', 'js/wrapped-draw.js', 'js/year-stats.js', 'fonts/anton-latin-400-normal.woff2', 'fonts/archivo-latin-400-normal.woff2', 'fonts/archivo-latin-700-normal.woff2', 'js/onthisday.js', 'js/worldmap.js', 'js/world-shapes.js', 'js/money.js', 'js/heatmap.js', 'js/bingo.js', 'js/bingo-year.js', 'js/bingo-find.js', 'js/bingo-month.js', 'js/crowd.js', 'js/epmap.js', 'js/milestones.js', 'js/quiz.js', 'js/blur.js', 'js/showdown.js', 'js/degrees.js', 'js/personality.js', 'js/xmas.js', 'js/fun.js', 'js/homelayout.js', 'js/goals.js', 'js/films.js', 'js/probably.js', 'js/top100.js', 'js/top100-page.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const IMAGES = 'reel-log-images';
const API = 'reel-log-tmdb';
const API_MAX = 1500;
// Posters are small (about 15 KB), but a long log has thousands. Keep the most
// recently saved ones, so the app never quietly fills up the phone (about 40 MB at most).
const IMAGES_MAX = 2500;

// Oldest first: a cache lists what it holds in the order it was saved.
async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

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
      if (res.ok || res.type === 'opaque') {
        c.put(e.request, res.clone());
        if (Math.random() < 0.03) trim(c, IMAGES_MAX);
      }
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
          if (Math.random() < 0.05) trim(c, API_MAX);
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
