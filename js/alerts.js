// New season and new episode alerts, for every show you have logged or
// marked as seen, whether or not it is on your watchlist, except ones you've
// dropped.
//
// Once a day (per device) the app quietly asks TMDB for the latest about each
// of your shows. A show gets flagged when episodes have aired since you last
// logged anything for it, beyond the furthest episode you've seen. Dismissing
// hides it until something newer airs.
//
// The same background pass also fills in full details for movies that were
// saved quickly from a browse list.

import * as db from './db.js';
import * as tmdb from './tmdb.js';

const CHECK_KEY = 'showChecks';
const DAY = 864e5;

const ls = {
  get() { try { return JSON.parse(localStorage.getItem(CHECK_KEY) || '{}'); } catch { return {}; } },
  set(v) { try { localStorage.setItem(CHECK_KEY, JSON.stringify(v)); } catch {} },
};

const marker = (show) => (show?.lastAired ? `S${show.lastAired.season}E${show.lastAired.episode}` : '');

// When you last logged or ticked anything for this show (the moment you did it,
// not the date you said you watched it).
function lastLogged(key) {
  let t = '';
  for (const v of Object.values(db.getEntry(key)?.eps || {})) if (v.r && (v.at || '') > t) t = v.at;
  for (const w of db.getState().watches) if (w.movieId === key) {
    const c = w.createdAt || '';
    const d = (w.date || '') + 'T23:59';
    const m = c > d ? c : d;
    if (m > t) t = m;
  }
  return t;
}

const after = (a, b) => a.season > b.season || (a.season === b.season && a.episode > b.episode);

// One alert per show with something new. Newest airing first.
// Shows you've dropped stay quiet.
export function alerts() {
  const out = [];
  for (const key of db.showIds()) {
    if (db.isDropped(key)) continue;
    const p = db.showProgress(key);
    const show = p.show;
    if (!show?.lastAired?.date || !p.started || !p.next || !p.lastSeen) continue;
    if (!after(p.next, p.lastSeen)) continue; // a gap earlier on, not something new
    if (show.lastAired.date <= lastLogged(key).slice(0, 10)) continue; // aired before you last logged
    if (db.getEntry(key)?.alertOff === marker(show)) continue;
    let count = 0;
    for (const s of show.seasons || []) {
      if (s.n <= 0) continue;
      const aired = db.airedCount(show, s.n);
      if (s.n > p.lastSeen.season) count += aired;
      else if (s.n === p.lastSeen.season) count += Math.max(0, aired - p.lastSeen.episode);
    }
    if (!count) continue;
    const newSeason = p.next.season > p.lastSeen.season;
    out.push({ key, show, next: p.next, count, newSeason, aired: show.lastAired.date, marker: marker(show) });
  }
  return out.sort((a, b) => b.aired.localeCompare(a.aired));
}

export function dismiss(a) { db.dismissAlert(a.key, a.marker); }

// Shows of yours with an episode or season on the way.
export function upcoming(limit = 12) {
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  for (const key of db.showIds()) {
    if (db.isDropped(key)) continue;
    const show = db.getShow(key);
    if (show?.nextAir?.date && show.nextAir.date >= today) out.push({ key, show, ...show.nextAir, premiere: show.nextAir.episode === 1 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit);
}

// How often to ask: shows still running daily, finished ones every two weeks
// (an ended show can still come back).
function due(show, last) {
  if (!last) return true;
  const age = Date.now() - last;
  const running = show?.nextAir || ['Returning Series', 'In Production', 'Planned', 'Pilot'].includes(show?.status);
  return age > (running ? 0.8 * DAY : 14 * DAY);
}

function changed(a, b) {
  if (!a) return true;
  const sig = (x) => JSON.stringify([x.status, x.lastAired, x.nextAir, (x.seasons || []).map((s) => [s.n, s.episodes, s.airDate])]);
  return sig(a) !== sig(b);
}

let running = false;
const listeners = new Set();
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export async function refresh({ force = false } = {}) {
  if (running || !tmdb.hasKey() || !navigator.onLine) return;
  running = true;
  try {
    const checks = ls.get();
    const keys = [...db.showIds()].filter((k) => force || due(db.getShow(k), checks[k]));
    let i = 0;
    const worker = async () => {
      while (i < keys.length) {
        const key = keys[i++];
        try {
          const snap = await tmdb.showDetails(key);
          const old = db.getShow(key);
          // Only save when something changed, so a daily check doesn't touch your synced log.
          if (changed(old, snap) || old.votes === undefined) db.saveShow(snap);
          checks[key] = Date.now();
          ls.set(checks);
        } catch (e) {
          if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') { i = keys.length; }
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    await fillMovies();
  } finally {
    running = false;
    badge();
    listeners.forEach((fn) => fn());
  }
}

// Movies saved quickly from a browse list, and older copies made before
// franchises and badge keywords were recorded, get their full details. A few dozen per run.
export async function fillMovies(limit = 60) {
  const s = db.getState();
  const want = Object.keys(s.library).filter((id) => !db.isTv(id) && (!s.movies[id] || s.movies[id].partial || s.movies[id].collection === undefined || s.movies[id].kw === undefined || s.movies[id].origin === undefined));
  // Then crew and vote counts, for titles saved before those were kept.
  want.push(...Object.keys(s.library).filter((id) => !db.isTv(id) && s.movies[id]?.votes === undefined && !want.includes(id)));
  for (const id of want.slice(0, limit)) {
    try { db.saveMovie(await tmdb.details(id)); } catch (e) { if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') break; }
  }
}

// A count on the installed app icon, where the phone supports it.
export function badge() {
  const n = alerts().length;
  const dot = document.querySelector('[data-nav=home]');
  if (dot) dot.dataset.badge = n ? String(n) : '';
  try { if (navigator.setAppBadge) n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch {}
}
