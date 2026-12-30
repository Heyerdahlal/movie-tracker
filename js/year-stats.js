// The deeper breakdowns behind Wrapped and the Stats page: highest rated
// genres, people and countries, crew and studios, highs and lows, milestones,
// weeks, the hours of the day you watch, and reactions.
// Like stats.js, everything is worked out from the log when asked for.

import * as db from './db.js';
import * as stats from './stats.js';
import * as tmdb from './tmdb.js';
import { FEELINGS } from './context.js';
import { profile } from './personality.js';

const MIN_RATED = 3; // a "highest rated" list needs this many ratings behind each name

// Every way of grouping titles: [key, label] pairs for one title.
const people = (list) => (list || []).map((p) => [p.id ?? p.name, p.name]);
export const GROUPS = {
  genres: (m) => (m.genres || []).map((g) => [g, g]),
  languages: (m) => (m.originalLanguage ? [[m.originalLanguage, stats.languageName(m.originalLanguage)]] : []),
  countries: (m) => db.countriesOf(m).map((c) => [c, c]),
  decades: (m) => { const d = Math.floor(Number(m.year) / 10) * 10; return d ? [[d, `${d}s`]] : []; },
  actors: (m) => people((m.cast || []).slice(0, 8)),
  directors: (m, tv) => (tv ? [] : people(m.directors)),
  writers: (m, tv) => (tv ? [] : people(m.writers)),
  camera: (m) => people(m.crew?.camera),
  music: (m) => people(m.crew?.music),
  editing: (m) => people(m.crew?.editing),
  studios: (m) => (m.companies || []).map((c) => [c, c]),
};

// Ranked both ways. most: by number of titles. best: by average rating, for
// names with enough ratings. A title counts once however often it was seen.
export function rank(titles, group, { min = MIN_RATED } = {}) {
  const map = new Map();
  for (const x of titles) {
    const seen = new Set();
    for (const [key, label] of GROUPS[group](x.snap || {}, x.kind === 'tv')) {
      if (seen.has(key)) continue;
      seen.add(key);
      const cur = map.get(key) || { key, label, titles: 0, minutes: 0, ratings: [], items: [] };
      cur.titles++; cur.minutes += x.minutes; cur.items.push(x.key);
      if (x.rating) cur.ratings.push(x.rating);
      map.set(key, cur);
    }
  }
  const all = [...map.values()].map((x) => ({ ...x, avg: x.ratings.length ? x.ratings.reduce((a, b) => a + b, 0) / x.ratings.length : null }));
  const byName = (a, b) => String(a.label).localeCompare(String(b.label));
  return {
    most: [...all].sort((a, b) => b.titles - a.titles || b.minutes - a.minutes || byName(a, b)),
    best: all.filter((x) => x.ratings.length >= min).sort((a, b) => b.avg - a.avg || b.ratings.length - a.ratings.length || byName(a, b)),
  };
}

const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const dayOfYear = (s) => { const d = day(s); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5); };
export const daysIn = (y) => dayOfYear(`${y}-12-31`) + 1;

const minutesOf = (w, m) => (db.isTv(w.movieId) ? db.rangeSize(w.eps) * db.runtimeFor(m, w.season) : db.filmMinutes(m));

// Highs and lows among the films. Each one appears once at most.
function extremes(films) {
  const out = [], used = new Set();
  const pick = (id, label, list, by, detail) => {
    const x = [...list].filter((f) => !used.has(f.key)).sort(by)[0];
    if (!x) return;
    used.add(x.key);
    out.push({ id, label, key: x.key, detail: detail(x) });
  };
  const len = (x) => x.snap.runtime || 0;
  const date = (x) => x.snap.releaseDate || (x.snap.year ? `${x.snap.year}-07-01` : '');
  const timed = films.filter((x) => len(x) > 0), dated = films.filter((x) => date(x)), voted = films.filter((x) => x.snap.votes > 0);
  const crowd = films.filter((x) => x.rating && x.snap.tmdbRating > 0).map((x) => ({ ...x, diff: x.rating - x.snap.tmdbRating }));
  const hm = (x) => `${Math.floor(len(x) / 60)}h ${len(x) % 60}m`;
  const year = (x) => String(x.snap.year || date(x).slice(0, 4));
  const votes = (x) => `${x.snap.votes.toLocaleString()} ratings on TMDB`;
  const both = (x) => `You ${x.rating.toFixed(1)}, others ${x.snap.tmdbRating.toFixed(1)}`;
  if (timed.length > 1) { pick('longest', 'Longest', timed, (a, b) => len(b) - len(a), hm); pick('shortest', 'Shortest', timed, (a, b) => len(a) - len(b), hm); }
  if (dated.length > 1) pick('oldest', 'Oldest', dated, (a, b) => date(a).localeCompare(date(b)), year);
  if (voted.length > 1) { pick('popular', 'Best known', voted, (a, b) => b.snap.votes - a.snap.votes, votes); pick('obscure', 'Most obscure', voted, (a, b) => a.snap.votes - b.snap.votes, votes); }
  pick('kinder', 'You liked it more', crowd.filter((x) => x.diff >= 1), (a, b) => b.diff - a.diff, both);
  pick('tougher', 'You liked it less', crowd.filter((x) => x.diff <= -1), (a, b) => a.diff - b.diff, both);
  return out;
}

// Titles finished in order, and the round numbers along the way.
const STEPS = [1, 10, 25, 50, 100, 150, 200, 250, 300, 365, 400, 500, 600, 700, 800, 900, 1000];
function milestones(finished) {
  const list = [...finished].sort((a, b) => a.date.localeCompare(b.date));
  return STEPS.filter((n) => n <= list.length).map((n) => ({ n, ...list[n - 1] }));
}

// When in the day you watch. Each entry with a time is spread back from when
// it finished, over its length, so a film ending 23:30 fills 21:30 to 23:30.
// Half a day at most: a season logged in one go says nothing beyond that.
function clock(events) {
  const hours = Array(24).fill(0);
  let entries = 0, late = 0;
  for (const { w, minutes } of events) {
    if (!w.time) continue;
    entries++;
    const [h, m] = w.time.split(':').map(Number);
    if (h < 5) late++;
    let at = h * 60 + m, left = Math.min(minutes, 720);
    while (left > 0) {
      const inHour = at % 60 || 60, step = Math.min(left, inHour);
      hours[(Math.floor((at - 1) / 60) + 24) % 24] += step;
      left -= step; at = (at - step + 1440) % 1440 || 1440;
    }
  }
  const peak = hours.indexOf(Math.max(...hours));
  // A second favourite time, at least five hours from the first and nearly half as big.
  const apart = (a, b) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));
  const second = hours.map((v, i) => [v, i]).filter(([v, i]) => apart(i, peak) >= 5 && v >= hours[peak] * 0.45 && v >= hours[(i + 1) % 24] && v >= hours[(i + 23) % 24]).sort((a, b) => b[0] - a[0])[0];
  return { hours, entries, late, peak, second: second ? second[1] : null };
}

// Everything for one year (or month).
export function compute(period, today = new Date()) {
  const s = db.getState();
  const r = stats.compute(period, today);
  const year = String(period).slice(0, 4);
  const titles = r.titles;
  const films = titles.filter((x) => x.kind === 'movie');
  const events = s.watches.filter((w) => period === 'all' || (w.date || '').startsWith(period)).map((w) => ({ w, minutes: minutesOf(w, s.movies[w.movieId]) }));

  const days = Array(period === 'all' ? 366 : daysIn(year)).fill(0);
  if (period !== 'all') for (const { w, minutes } of events) days[dayOfYear(w.date)] += minutes;
  // Weeks of seven days from 1 January; the last one holds the leftover days.
  const weeks = Array.from({ length: 52 }, (_, i) => ({ n: i + 1, minutes: 0 }));
  days.forEach((min, i) => { weeks[Math.min(51, Math.floor(i / 7))].minutes += min; });

  const finishedAll = stats.finishedByYear();
  const finished = period === 'all' ? [...finishedAll.values()].flat() : (finishedAll.get(year) || []).filter((x) => x.date.startsWith(period));

  const felt = new Map();
  for (const { w } of events) for (const f of w.felt || []) if (FEELINGS[f]) {
    const cur = felt.get(f) || { key: f, icon: FEELINGS[f][0], label: FEELINGS[f][1], count: 0, items: [] };
    cur.count++; if (!cur.items.includes(w.movieId)) cur.items.push(w.movieId);
    felt.set(f, cur);
  }

  const compared = titles.filter((x) => x.rating && x.snap.tmdbRating > 0);
  const p = profile(r);
  return {
    r, year, events, days, weeks, finished,
    group: (name, opts) => rank(titles, name, opts),
    extremes: extremes(films),
    milestones: milestones(finished),
    clock: clock(events),
    felt: [...felt.values()].sort((a, b) => b.count - a.count),
    newReleases: titles.filter((x) => String(x.snap.year) === year).length,
    themes: p.kinds.filter((x) => /^[a-z]/.test(x.key)).slice(0, 6).map((x) => ({ label: x.label, pct: Math.round(x.share * 100) })).filter((x) => x.pct > 0),
    crowd: compared.length ? { n: compared.length, diff: compared.reduce((n, x) => n + x.rating - x.snap.tmdbRating, 0) / compared.length } : null,
  };
}

// Titles saved before crew, studios and vote counts were kept get them filled
// in from TMDB. Your own log only, five at a time.
export function missing(period) {
  const s = db.getState();
  const keys = new Set(s.watches.filter((w) => period === 'all' || (w.date || '').startsWith(period)).map((w) => w.movieId));
  return [...keys].filter((k) => s.movies[k] && (s.movies[k].votes === undefined || (!db.isTv(k) && s.movies[k].crew === undefined)));
}
let running = null;
export function fill(period, onProgress) {
  if (running) return running;
  const todo = missing(period);
  if (!todo.length || !tmdb.hasKey() || !navigator.onLine) return Promise.resolve(0);
  let i = 0, done = 0;
  const worker = async () => {
    while (i < todo.length) {
      const k = todo[i++];
      try { db.isTv(k) ? db.saveShow(await tmdb.showDetails(k)) : db.saveMovie(await tmdb.details(k)); }
      catch (e) { if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') i = todo.length; }
      onProgress?.(++done, todo.length);
    }
  };
  running = Promise.all([worker(), worker(), worker(), worker(), worker()]).then(() => done).finally(() => { running = null; });
  return running;
}
