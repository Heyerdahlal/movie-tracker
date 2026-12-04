// Working without signal. Your log is always saved on the device first
// (IndexedDB) and synced when there is a connection, so logging works on a
// plane or in a cinema. This adds the parts you notice:
//   - a quiet bar while offline, saying changes will sync later,
//   - another sync attempt every 30 seconds while the app is open and a
//     connection might be back (phones don't always say when it returns),
//   - search that falls back to titles already in your log (and your
//     partner's) when TMDB can't be reached.
// The service worker (sw.js) keeps a copy of TMDB answers you've already
// seen, so pages you've opened before still load offline.

import * as db from './db.js';
import * as sync from './sync.js';
import * as partner from './partner.js';

let bar = null;

function paint() {
  if (!bar) return;
  const off = !navigator.onLine;
  bar.hidden = !off;
  document.body.classList.toggle('is-offline', off);
}

export function start() {
  bar = document.createElement('div');
  bar.id = 'offlineBar';
  bar.className = 'offline-bar';
  bar.setAttribute('role', 'status');
  bar.textContent = "You're offline. Keep logging: everything is saved on this device and syncs when you're back online.";
  document.querySelector('.topbar')?.after(bar);
  paint();
  window.addEventListener('online', () => { paint(); sync.syncNow(); });
  window.addEventListener('offline', paint);
  setInterval(() => {
    paint();
    if (!sync.isOn() || document.visibilityState !== 'visible' || !navigator.onLine) return;
    const st = sync.getStatus().state;
    if (st === 'offline' || st === 'error') sync.syncNow();
  }, 30000);
}

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Titles you (or your partner) have logged, matched on title or original title.
export function localSearch(q, kind = 'all') {
  const want = fold(q);
  if (!want) return [];
  const seen = new Set();
  const out = [];
  const add = (key, m) => {
    if (!m || seen.has(key)) return;
    const tv = db.isTv(key);
    if ((kind === 'movie' && tv) || (kind === 'tv' && !tv) || kind === 'person') return;
    const t = fold(m.title), o = fold(m.originalTitle);
    if (!t.includes(want) && !o.includes(want)) return;
    seen.add(key);
    out.push({ kind: tv ? 'tv' : 'movie', id: Number(db.tmdbIdOf(key)), title: m.title, originalTitle: m.originalTitle, year: m.year || '', posterPath: m.posterPath, originalLanguage: m.originalLanguage, overview: '', starts: t.startsWith(want) || o.startsWith(want) });
  };
  for (const [key, m] of Object.entries(db.getState().movies)) add(key, m);
  for (const [key, m] of Object.entries(partner.log()?.movies || {})) add(key, m);
  return out.sort((a, b) => (b.starts - a.starts) || String(a.title).localeCompare(String(b.title))).slice(0, 40);
}
