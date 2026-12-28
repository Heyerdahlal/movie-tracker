// "Probably seen" in Catch up: well-known films you haven't ticked but, going
// by your log, may well have seen and forgotten. Made for logging history, so
// unlike the recommendations it looks at what you have seen over the years, not
// at your taste right now, and it doesn't use ratings.
//
// Candidates: the missing films of series you've started, films with the actors
// and directors who turn up most in your log, and the biggest films of the
// years, genres and languages you've logged most. Each gets points for how many
// people have seen it, and for how much of its series, people, year and genres
// you have already ticked.
//
// "Haven't seen it" is remembered for good, on all your devices. It only counts
// here: the film can still be recommended.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as people from './people.js';
import { each } from './bingo-find.js';
import { major, personList } from './browse.js';
import { todayStr } from './ui.js';

const SERIES = 40, PEOPLE = 30, MIN_FILMS = 5;
const PAGE = 40, MAX = 400;

const saidNo = (key) => !!db.getCouple('notSeen')[key]?.on;
export const setNotSeen = (key, on) => db.setCouple('notSeen', String(key), { on });

const tally = (list) => { const m = new Map(); for (const x of list) if (x) m.set(x, (m.get(x) || 0) + 1); return m; };
const top = (map, n, min = 1) => [...map].filter(([, v]) => v >= min).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

// What the seen films look like. Exported for the checks.
export function habits() {
  const s = db.getState();
  const seen = [...db.watchedIds()];
  const films = seen.map((id) => s.movies[id]).filter(Boolean);
  const series = new Map();
  for (const m of films) if (m.collection?.id) { const c = series.get(m.collection.id) || { id: m.collection.id, name: m.collection.name, n: 0 }; c.n++; series.set(c.id, c); }
  return {
    n: films.length,
    years: tally(films.map((m) => Number(m.year))), genres: tally(films.flatMap((m) => m.genres || [])), langs: tally(films.map((m) => m.originalLanguage)),
    pairs: tally(films.flatMap((m) => (Number(m.year) ? (m.genres || []).map((g) => `${Math.floor(Number(m.year) / 10) * 10}|${g}`) : []))),
    series: [...series.values()].sort((a, b) => b.n - a.n).slice(0, SERIES),
    people: ['acting', 'directing'].flatMap((role) => people.favourites({ min: 4, role })).filter((p) => p.count).sort((a, b) => b.count - a.count).slice(0, PEOPLE),
  };
}

export async function find() {
  const h = habits();
  if (h.n < MIN_FILMS) return [];
  const found = new Map(); // id -> { it, people: [{ name, share }], series }
  const put = (it) => { const cur = found.get(it.id) || { it, people: [], series: null }; found.set(it.id, cur); return cur; };
  const jobs = [];
  for (const c of h.series) jobs.push(async () => {
    const parts = (await tmdb.collection(c.id)).parts.filter((x) => x.releaseDate && x.releaseDate <= todayStr());
    const seen = parts.filter((x) => db.isWatched(x.id)).length;
    for (const it of parts) if (!db.isWatched(it.id)) put(it).series = { name: c.name.replace(/ (Collection|\(Collection\))$/i, ''), seen, share: seen / parts.length };
  });
  for (const p of h.people) jobs.push(async () => {
    const list = major(personList(await tmdb.person(p.id), p.role, 'movie').all).filter((x) => !x.about);
    const share = list.filter((x) => db.isWatched(x.id)).length / (list.length || 1);
    for (const it of list) if (!db.isWatched(it.id)) { const f = put(it); if (!f.people.some((x) => x.name === p.name)) f.people.push({ name: p.name, share }); }
  });
  const big = (q, pages = 1) => { for (let n = 1; n <= pages; n++) jobs.push(async () => { for (const it of (await tmdb.discover('movie', q, n)).results) put(it); }); };
  for (const y of top(h.years, 8)) big({ year: y }, 2);
  const genreId = Object.fromEntries(Object.entries(tmdb.MOVIE_GENRES).map(([id, name]) => [name, id]));
  for (const k of top(h.pairs, 9)) { const [d, g] = k.split('|'); if (genreId[g]) big({ genre: genreId[g], from: `${d}-01-01`, to: `${Number(d) + 9}-12-31` }); }
  for (const l of top(h.langs, 4, 5)) if (l !== 'en') big({ lang: l }, 2);

  let failed = 0, error = null;
  await each(jobs, async (job) => { try { await job(); } catch (e) { failed++; error = e; } });
  if (failed && failed === jobs.length) throw error;

  const s = db.getState();
  // How often a year comes up, smoothed over its neighbours.
  const near = (y) => (h.years.get(y - 1) || 0) / 2 + (h.years.get(y) || 0) + (h.years.get(y + 1) || 0) / 2;
  const maxYear = Math.max(1, ...[...h.years.keys()].map(near)), maxGenre = Math.max(1, ...h.genres.values());
  const out = [];
  for (const [id, f] of found) {
    const it = f.it, key = String(id);
    if (db.isWatched(key) || saidNo(key) || s.library[key]?.watchlist) continue;
    if (!it.releaseDate || it.releaseDate > todayStr() || it.votes < (f.series ? 50 : 200)) continue;
    const gs = it.genres || [];
    const genre = gs.length ? gs.reduce((a, g) => a + (h.genres.get(g) || 0), 0) / gs.length / maxGenre : 0;
    const who = [...f.people].sort((a, b) => b.share - a.share);
    const known = Math.min(1, Math.log10(it.votes) / 4.5);
    const points = (1.4 * known + 0.8 * near(Number(it.year)) / maxYear + 0.6 * genre
      + 1.2 * Math.min(1.5, who.reduce((a, p) => a + p.share, 0)) + (f.series ? 0.8 + 1.2 * f.series.share : 0))
      * (h.langs.has(it.originalLanguage) ? 1 : 0.6);
    const why = f.series ? `you've seen ${f.series.seen} in this series` : who.length ? `with ${who.slice(0, 2).map((p) => p.name).join(' and ')}` : `big in ${it.year}`;
    out.push({ ...it, why, points });
  }
  return out.sort((a, b) => b.points - a.points).slice(0, MAX);
}

// For Catch up, which loads a page at a time.
let list = [];
export async function page(n) {
  if (n === 1) list = await find();
  return { page: n, totalPages: Math.max(1, Math.ceil(list.length / PAGE)), results: list.slice((n - 1) * PAGE, n * PAGE) };
}
