// Stat breakdowns, computed from the log on demand (nothing extra is stored).
//
// period = 'all' or a year like '2026'.
//   'all'  counts everything, including movies and episodes marked seen with
//          no date (each counted once).
//   year   counts only dated diary entries from that year, since undated
//          ones have no year to belong to.

import * as db from './db.js';

const LANG = (() => { try { return new Intl.DisplayNames(undefined, { type: 'language' }); } catch { return null; } })();
export const languageName = (code) => { if (!code) return 'Unknown'; try { return LANG?.of(code) || code; } catch { return code; } };

export function years() {
  const ys = new Set(db.getState().watches.map((w) => (w.date || '').slice(0, 4)).filter(Boolean));
  return [...ys].sort().reverse();
}

function bump(map, key, patch) {
  if (key == null || key === '') return;
  const cur = map.get(key) || { key, titles: 0, minutes: 0, plays: 0, ratings: [], items: [] };
  cur.titles += patch.titles || 0;
  cur.minutes += patch.minutes || 0;
  cur.plays += patch.plays || 0;
  if (patch.rating) cur.ratings.push(patch.rating);
  if (patch.item && cur.items.length < 40 && !cur.items.includes(patch.item)) cur.items.push(patch.item);
  if (patch.label) cur.label = patch.label;
  map.set(key, cur);
}

function top(map, n = 10, by = 'titles') {
  return [...map.values()]
    .map((x) => ({ ...x, avg: x.ratings.length ? x.ratings.reduce((a, b) => a + b, 0) / x.ratings.length : null }))
    .sort((a, b) => b[by] - a[by] || b.minutes - a.minutes || String(a.label || a.key).localeCompare(String(b.label || b.key)))
    .slice(0, n);
}

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, k) => { const [y, m, d] = s.split('-').map(Number); return dayStr(new Date(y, m - 1, d + k)); };

export function streaks(dates, today) {
  const days = [...new Set(dates)].sort();
  let best = { length: 0, start: null, end: null };
  let runStart = null, prev = null, len = 0;
  for (const d of days) {
    if (prev && addDays(prev, 1) === d) len++;
    else { len = 1; runStart = d; }
    if (len > best.length) best = { length: len, start: runStart, end: d };
    prev = d;
  }
  // Current: a run that ends today or yesterday.
  let current = 0;
  const set = new Set(days);
  let d = set.has(today) ? today : set.has(addDays(today, -1)) ? addDays(today, -1) : null;
  while (d && set.has(d)) { current++; d = addDays(d, -1); }
  return { best, current, activeDays: days.length };
}

const MILESTONES = [1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 50000];
export function milestone(n) {
  const next = MILESTONES.find((m) => m > n) || Math.ceil((n + 1) / 10000) * 10000;
  const prev = [...MILESTONES].reverse().find((m) => m <= n) || 0;
  return { next, prev, toGo: next - n, pct: next === prev ? 1 : (n - prev) / (next - prev) };
}

export function compute(period = 'all', today = new Date()) {
  const s = db.getState();
  const all = period === 'all';
  const inPeriod = (w) => all || (w.date || '').startsWith(period);
  const todayS = dayStr(today);

  // Per title totals in the period.
  const titles = new Map(); // key -> { key, kind, snap, minutes, plays, rating, dates: [] }
  const t = (key) => {
    if (!titles.has(key)) titles.set(key, { key, kind: db.isTv(key) ? 'tv' : 'movie', snap: s.movies[key] || { title: 'Unknown' }, minutes: 0, plays: 0, rating: db.score(s.library[key]?.rating), dates: [], eps: 0 });
    return titles.get(key);
  };

  const events = []; // dated: { date, key, kind, minutes, plays }
  const datedEps = new Map(); // `${key}|${season}` -> Set, all time, to avoid double counting undated
  const viewsBefore = new Map(); // for rewatch detection of movies

  const sorted = [...s.watches].sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  let newMovies = 0, rewatches = 0;
  for (const w of sorted) {
    const tv = db.isTv(w.movieId);
    const snap = s.movies[w.movieId];
    let minutes, plays;
    if (tv) {
      const eps = db.parseRanges(w.eps);
      const k = `${w.movieId}|${w.season}`;
      if (!datedEps.has(k)) datedEps.set(k, new Set());
      eps.forEach((x) => datedEps.get(k).add(x));
      plays = eps.length;
      minutes = plays * db.runtimeFor(snap, w.season);
    } else {
      plays = 1;
      minutes = db.filmMinutes(snap);
      const before = (viewsBefore.get(w.movieId) || 0) + (s.library[w.movieId]?.seen ? 1 : 0);
      if (inPeriod(w)) { if (before > 0) rewatches++; else newMovies++; }
      viewsBefore.set(w.movieId, (viewsBefore.get(w.movieId) || 0) + 1);
    }
    if (!inPeriod(w)) continue;
    const x = t(w.movieId);
    x.minutes += minutes; x.plays += plays; x.dates.push(w.date);
    if (tv) x.eps += plays;
    events.push({ date: w.date, key: w.movieId, kind: tv ? 'tv' : 'movie', minutes, plays, rating: db.score(w.rating), w });
  }

  // Undated "seen sometime" only counts toward all-time totals.
  let undatedMovies = 0, undatedEpisodes = 0;
  if (all) {
    for (const [key, e] of Object.entries(s.library)) {
      if (db.isTv(key)) {
        const snap = s.movies[key];
        for (const [n, v] of Object.entries(e.eps || {})) {
          const dated = datedEps.get(`${key}|${n}`);
          const only = db.parseRanges(v.r).filter((x) => !dated?.has(x)).length;
          if (!only) continue;
          const x = t(key);
          x.minutes += only * db.runtimeFor(snap, Number(n)); x.plays += only; x.eps += only;
          undatedEpisodes += only;
        }
      } else if (e.seen) {
        const x = t(key);
        newMovies++; // the undated view counts as the first one
        x.minutes += db.filmMinutes(s.movies[key]); x.plays += 1;
        undatedMovies++;
      }
    }
  }

  const list = [...titles.values()];
  const movies = list.filter((x) => x.kind === 'movie');
  const shows = list.filter((x) => x.kind === 'tv');
  const sum = (arr, f) => arr.reduce((n, x) => n + f(x), 0);
  const movieMinutes = sum(movies, (x) => x.minutes);
  const tvMinutes = sum(shows, (x) => x.minutes);

  // Over time.
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ key: i, movie: 0, tv: 0, movieCount: 0, episodes: 0 }));
  const byYear = new Map();
  const byWeekday = Array.from({ length: 7 }, (_, i) => ({ key: i, entries: 0, minutes: 0 }));
  const byDay = new Map();
  for (const ev of events) {
    const [y, m, d] = ev.date.split('-').map(Number);
    const slot = byMonth[m - 1];
    if (ev.kind === 'tv') { slot.tv += ev.minutes; slot.episodes += ev.plays; } else { slot.movie += ev.minutes; slot.movieCount++; }
    const yr = byYear.get(y) || { key: y, movie: 0, tv: 0, movieCount: 0, episodes: 0 };
    if (ev.kind === 'tv') { yr.tv += ev.minutes; yr.episodes += ev.plays; } else { yr.movie += ev.minutes; yr.movieCount++; }
    byYear.set(y, yr);
    const wd = byWeekday[new Date(y, m - 1, d).getDay()];
    wd.entries++; wd.minutes += ev.minutes;
    const day = byDay.get(ev.date) || { date: ev.date, minutes: 0, movies: 0, episodes: 0 };
    day.minutes += ev.minutes;
    if (ev.kind === 'tv') day.episodes += ev.plays; else day.movies++;
    byDay.set(ev.date, day);
  }
  // Where, on what, and with whom (only diary entries that have the detail).
  const places = new Map(), services = new Map(), people = new Map();
  let withDetail = 0, cinemaVisits = 0, social = 0;
  const ctxBump = (map, k, ev) => {
    const cur = map.get(k) || { key: k, label: k, entries: 0, minutes: 0, titles: 0, keys: new Set() };
    cur.entries++; cur.minutes += ev.minutes;
    if (!cur.keys.has(ev.key)) { cur.keys.add(ev.key); cur.titles++; }
    map.set(k, cur);
  };
  for (const ev of events) {
    const w = ev.w;
    if (!w.where && !w.service && !w.with?.length) continue;
    withDetail++;
    if (w.where) ctxBump(places, w.where, ev);
    if (w.where === 'cinema') cinemaVisits++;
    if (w.service) ctxBump(services, w.service, ev);
    if (w.with?.length) social++;
    for (const n of w.with || []) ctxBump(people, n, ev);
  }
  const ctxTop = (map, n = 10) => [...map.values()].map(({ keys, ...x }) => x).sort((a, b) => b.entries - a.entries || b.minutes - a.minutes).slice(0, n);

  const busiestDay = [...byDay.values()].sort((a, b) => b.minutes - a.minutes || b.movies + b.episodes - a.movies - a.episodes)[0] || null;
  const busiestMonth = all ? null : [...byMonth].sort((a, b) => b.movie + b.tv - a.movie - a.tv)[0];

  // Breakdowns, counting each title once.
  const genres = new Map(), decades = new Map(), languages = new Map(), directors = new Map(), actors = new Map(), countries = new Map();
  for (const x of list) {
    const m = x.snap;
    const base = { titles: 1, minutes: x.minutes, plays: x.plays, rating: x.rating, item: x.key };
    for (const g of m.genres || []) bump(genres, g, base);
    const yr = Number(m.year);
    if (yr) bump(decades, Math.floor(yr / 10) * 10, { ...base, label: `${Math.floor(yr / 10) * 10}s` });
    if (m.originalLanguage) bump(languages, m.originalLanguage, { ...base, label: languageName(m.originalLanguage) });
    for (const c of db.countriesOf(m)) bump(countries, c, base);
    if (x.kind === 'movie') for (const d of m.directors || []) bump(directors, d.id ?? d.name, { ...base, label: d.name });
    for (const a of (m.cast || []).slice(0, 8)) bump(actors, a.id ?? a.name, { ...base, label: a.name });
  }

  // Ratings, out of 10 in half steps (0.5 to 10).
  const ratingBuckets = Array.from({ length: 20 }, (_, i) => ({ key: (i + 1) / 2, count: 0, items: [] }));
  const rated = list.filter((x) => x.rating);
  for (const x of rated) { const b = ratingBuckets[Math.round(x.rating * 2) - 1]; if (b) { b.count++; b.items.push(x.key); } }
  const avgRating = rated.length ? sum(rated, (x) => x.rating) / rated.length : null;

  const mostRewatched = movies
    .map((x) => ({ ...x, views: x.plays }))
    .filter((x) => x.views > 1)
    .sort((a, b) => b.views - a.views || (b.rating || 0) - (a.rating || 0))
    .slice(0, 10);
  const mostEpisodes = [...shows].sort((a, b) => b.eps - a.eps || b.minutes - a.minutes).slice(0, 10);
  const topRated = rated.filter((x) => x.rating >= 8).sort((a, b) => b.rating - a.rating || b.plays - a.plays).slice(0, 12);

  const st = streaks(events.map((e) => e.date), todayS);
  const datedSorted = [...events].sort((a, b) => a.date.localeCompare(b.date) || (a.w.createdAt || '').localeCompare(b.w.createdAt || ''));

  return {
    period,
    all,
    totals: {
      minutes: movieMinutes + tvMinutes,
      movieMinutes,
      tvMinutes,
      movies: movies.length,
      movieViews: sum(movies, (x) => x.plays),
      newMovies,
      rewatches,
      shows: shows.length,
      episodes: sum(shows, (x) => x.eps),
      entries: events.length,
      undatedMovies,
      undatedEpisodes,
      rated: rated.length,
      avgRating,
      activeDays: st.activeDays,
      showsFinished: all ? shows.filter((x) => db.showProgress(x.key).finished).length : null,
    },
    byMonth,
    byYear: [...byYear.values()].sort((a, b) => a.key - b.key),
    byWeekday,
    busiestDay,
    busiestMonth,
    context: { withDetail, cinemaVisits, social, places: ctxTop(places), services: ctxTop(services), people: ctxTop(people, 12) },
    streak: st,
    genres: top(genres, 12),
    decades: [...decades.values()].sort((a, b) => a.key - b.key),
    languages: top(languages, 10),
    countries: top(countries, 10),
    directors: top(directors, 10),
    actors: top(actors, 10),
    ratingBuckets,
    mostRewatched,
    mostEpisodes,
    topRated,
    // Every title with its totals, for pages that weigh titles themselves.
    titles: list,
    first: datedSorted[0] || null,
    last: datedSorted[datedSorted.length - 1] || null,
  };
}

// Titles finished, by calendar year: each film with a dated watch that year
// (once per year, however often it was seen), plus each season finished that
// year. A season counts in the year of the latest diary date among its
// episodes, once every episode of a fully aired season is seen. The "Full
// Calendar" badge and the "titles finished" goal both count from this, so the
// two numbers always agree.
// Returns Map year -> [{ key, date, season? }].
export function finishedByYear() {
  const s = db.getState();
  const out = new Map();
  const add = (y, item) => { if (!out.has(y)) out.set(y, []); out.get(y).push(item); };
  const filmYears = new Map(); // "id@year" -> latest date that year
  for (const w of s.watches) {
    if (!w.date || db.isTv(w.movieId)) continue;
    const k = `${w.movieId}@${w.date.slice(0, 4)}`;
    if (w.date > (filmYears.get(k) || '')) filmYears.set(k, w.date);
  }
  for (const [k, d] of filmYears) add(k.slice(-4), { key: k.slice(0, -5), date: d });
  const lastDate = new Map(); // "show|season" -> latest dated watch
  for (const w of s.watches) {
    if (!w.date || w.kind !== 'tv') continue;
    const k = `${w.movieId}|${Number(w.season)}`;
    if (w.date > (lastDate.get(k) || '')) lastDate.set(k, w.date);
  }
  for (const key of db.showIds()) {
    const m = s.movies[key];
    if (!m) continue;
    const seen = db.seenEpisodes(key);
    for (const sn of m.seasons || []) {
      const n = sn.n, eps = sn.episodes || 0, d = lastDate.get(`${key}|${n}`);
      if (!n || !eps || !d || db.airedCount(m, n) < eps) continue;
      const set = seen.get(n) || new Set();
      let all = true;
      for (let i = 1; i <= eps && all; i++) all = set.has(i);
      if (all) add(d.slice(0, 4), { key, season: n, date: d });
    }
  }
  return out;
}

// Progress toward a year's goals: dated diary entries only, since things marked
// seen with no date weren't necessarily watched that year.
// The goals are about finishing things: titles finished (films and seasons
// together) and films. Episodes and hours goals are no longer offered, but one
// saved earlier still shows until it is cleared.
export function goalProgress(year, today = new Date()) {
  const goal = db.getGoal(year);
  if (!goal) return null;
  const y = Number(year);
  const done = finishedByYear().get(String(year)) || [];
  const films = done.filter((x) => !x.season).length;
  const needsTotals = goal.episodes || goal.hours;
  const r = needsTotals ? compute(String(year), today) : null;
  const start = new Date(y, 0, 1), end = new Date(y + 1, 0, 1);
  const frac = today < start ? 0 : today >= end ? 1 : (today - start) / (end - start);
  const weeksLeft = Math.max(0, (end - today) / (7 * 864e5));
  const row = (target, n, what, id) => {
    if (!target) return null;
    const expected = target * frac;
    return { id, what, target, done: n, pct: Math.min(1, n / target), expected, ahead: Math.round(n - expected), perWeek: weeksLeft > 0.5 ? Math.max(0, (target - n) / weeksLeft) : null, reached: n >= target };
  };
  // A show to finish: every aired episode seen, counted all time (a show
  // started before the year still counts what was already seen).
  const showRow = (key) => {
    const p = db.showProgress(key);
    const total = Math.max(1, p.total);
    return { id: 'show', show: key, title: p.show?.title || 'Unknown show', what: `episodes of ${p.show?.title || 'a show'}`, target: p.total, done: p.done, pct: Math.min(1, p.done / total), reached: p.finished, perWeek: !p.finished && weeksLeft > 0.5 ? (p.total - p.done) / weeksLeft : null };
  };
  return {
    year: String(year),
    frac,
    rows: [
      row(goal.titles, done.length, 'titles finished', 'titles'),
      row(goal.films, films, 'films', 'films'),
      row(goal.episodes, r?.totals.episodes, 'episodes', 'episodes'),
      row(goal.hours, r ? Math.floor(r.totals.minutes / 60) : 0, 'hours', 'hours'),
      ...(goal.shows || []).map(showRow),
    ].filter(Boolean),
    // What was finished that year, for the goals page.
    items: done,
  };
}
