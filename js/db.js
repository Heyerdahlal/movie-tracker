// Storage for everything Aleksander logs.
//
// The whole library lives in one JSON document in IndexedDB on this device.
// It is small (thousands of entries is still well under a few MB), easy to
// back up as a single file, and easy to import into another device.
//
// Data model (schema version 1):
//
//   movies:   { [tmdbId]: MovieSnapshot }   details copied from TMDB the first
//             time a movie is touched, so stats work offline and later
//             (runtime, genres, directors, cast, year, country, language).
//   library:  { [tmdbId]: { seen, rating, watchlist, watchlistAddedAt,
//               seenMarkedAt, updatedAt } }
//             seen = "I've seen this at some point" with no date.
//             rating = your current rating, stored on the original five-star scale
//             in quarter steps (0.25 to 5, or null). The app shows it out of 10
//             (score = rating x 2), so old data and old devices never need converting.
//             ratedAt = when it last changed, so it merges on its own.
//   watches:  [ { id, movieId, date, rating, note, createdAt, source } ]
//             Dated viewings. These are the diary. A movie can have many
//             (rewatches). source is "app" now, "letterboxd"/"imdb" for
//             later imports. For a film, rating is what you gave it that time;
//             screens show the film's current rating instead (see watchRating).
//
// A movie counts as watched if library.seen is true OR it has any watch.
// Only watches (dated) appear in the diary and in time-based stats.
//
// TV shows live in the same three collections under keys "tv:<tmdbId>", so
// older copies of the app keep (and sync) show data untouched:
//
//   movies["tv:1396"]   ShowSnapshot, kind "tv", with a seasons list
//                       ({ n, name, episodes, airDate, runtime }) and the last
//                       aired episode, so progress works offline.
//   library["tv:1396"]  { kind: "tv", rating, watchlist, eps, ... }
//                       eps = episodes seen with no date ("seen sometime"),
//                       per season, as compact ranges: { "1": { r: "1-24", at } }.
//                       Each season merges on its own between devices.
//   watches[]           a dated TV entry has kind "tv", season, and eps
//                       ("5" or "1-8" for a binge), so one diary line can hold
//                       a whole evening of episodes.
//
// An episode counts as seen if it is in eps OR in any dated TV entry.
//
// Added later (all optional, so older logs keep working):
//
//   watches[].where    "cinema" | "home" | "friends" | "travel" | "other"
//   watches[].service  what it was watched on, e.g. "Netflix" or "Blu-ray"
//   watches[].with     names of the people it was watched with
//   library[key].dropped   when you stopped watching a show (ISO time) or
//                      null. A dropped show leaves Continue watching, alerts
//                      and Coming up; its episodes still count everywhere.
//                      droppedAt is when that last changed, so it merges on
//                      its own (ticking an episode on the phone doesn't undo
//                      dropping it on the computer).
//   library[key].alertOff  "S4E2": the latest aired episode when a new
//                      episode alert was dismissed, so it stays hidden until
//                      something newer airs.
//   lists:       { [listId]: { id, name, createdAt, updatedAt, deletedAt,
//                  items: { [key]: { on, at } } } }   tags and custom lists.
//                Each item merges on its own, so adding a title to a list on
//                two devices keeps both.
//   goals:       { [year]: { titles, films, episodes, hours, updatedAt } }
//                titles = films and seasons finished. Episodes and hours are
//                no longer offered but kept if saved earlier. shows = show
//                keys to finish that year (optional).
//   collections: { [id]: { id, type, ref, role, name, addedAt, updatedAt,
//                  removed } }  franchises, people and top lists being tracked.
//   movies[id].partial  a quick copy saved from a browse list; the full
//                details are filled in shortly after.
//   couple:      shared viewing extras, kept in each person's own log (see
//                js/couple.js): { recs, answers, goals, services, swipes,
//                blind, streams }, each an object of { [id]: { ..., updatedAt } }
//                merged per id.
//   library[key].wlNote      a short note on a watchlist title ("Kim says
//                            it's great"), and wlPriority true for a must-see.
//   library[key].fav       when you marked the title a favourite (ISO time),
//                            absent when it isn't one. Films and shows alike.
//   duels:       { ["<key>|<key>"]: { a, b, w, updatedAt } } head to head
//                picks (js/rank.js): which of two titles you liked more. One
//                record per pair, so picking again replaces the old answer.
//   hidden:      { [key]: { until, updatedAt } } suggestions you pressed ✕ on.
//                They stay out of Recommended and Picked for you until "until"
//                (half a year), then may come back. Never a permanent ban.
//   prices:      { [service]: { monthly, updatedAt } } what a streaming service
//                costs a month, in kroner, for the money stats.
//   watches[].time   "21:40", local time, when you finished watching. Empty when
//                not known.
//   watches[].felt   how it went, any of context.js FEELINGS: ["laughed"].
//   watches[].price  what a cinema ticket (or rental) cost, in kroner.

const DB_NAME = 'movie-tracker';
const STORE = 'kv';
const KEY = 'state';
export const SCHEMA_VERSION = 1;

function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, movies: {}, library: {}, watches: [], deletedWatches: {}, lists: {}, goals: {}, collections: {}, couple: {}, duels: {}, hidden: {}, prices: {} };
}

let state = emptyState();
const listeners = new Set();

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export async function load() {
  try {
    const saved = await idb('readonly', (s) => s.get(KEY));
    if (saved) state = migrate(saved);
  } catch (e) {
    console.error('Could not load library', e);
  }
  // Ask the browser not to evict our data under storage pressure.
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
  return state;
}

function migrate(s) {
  const base = emptyState();
  return { ...base, ...s, schemaVersion: SCHEMA_VERSION };
}

let saveTimer = null;
function save(fromSync = false) {
  listeners.forEach((fn) => fn(state, fromSync));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    idb('readwrite', (s) => s.put(state, KEY)).catch((e) => console.error('Save failed', e));
  }, 50);
}

export function flush() {
  clearTimeout(saveTimer);
  return idb('readwrite', (s) => s.put(state, KEY));
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getState() { return state; }

// Run read-only helpers (counts, showProgress, watchedIds...) against someone
// else's log, such as a partner's. Synchronous, so nothing else sees the swap.
// fn must only read: anything that saves would write their log into yours.
export function withState(other, fn) {
  const prev = state;
  state = migrate(other || {});
  try { return fn(); } finally { state = prev; }
}

// Extra things this device keeps next to the log, like a cached copy of a
// partner's log. Never synced.
export const stash = (key, value) => idb('readwrite', (s) => s.put(value, key)).catch(() => {});
export const unstash = (key) => idb('readonly', (s) => s.get(key)).catch(() => null);

function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

// A film's length for hours and stats. When TMDB has no runtime for a film
// you have seen, a typical feature length is used rather than 0, so hours
// aren't undercounted. (A film not out yet simply has none.)
export const TYPICAL_FILM = 105;
export function filmMinutes(m) {
  if (!m || m.id == null) return 0;
  if (m.runtime) return m.runtime;
  if (m.partial) return 0;
  const today = new Date().toISOString().slice(0, 10);
  return m.releaseDate && m.releaseDate > today ? 0 : TYPICAL_FILM;
}

// The one country a title is from, for the world map and country stats.
// Films: TMDB's country of origin (not every co-producing country, which made
// Avatar count for Australia and South Korea). Shows: their origin country.
// Older saved films without it fall back to their production countries until
// their details are refreshed.
export function countriesOf(m) {
  if (!m) return [];
  if (m.kind === 'tv') return (m.countries || []).slice(0, 1);
  if (Array.isArray(m.origin)) return m.origin.length ? m.origin.slice(0, 1) : (m.countries || []).slice(0, 1);
  return m.countries || [];
}

export const isTv = (key) => String(key).startsWith('tv:');
export const showKey = (id) => (isTv(id) ? String(id) : `tv:${id}`);
export const tmdbIdOf = (key) => String(key).replace(/^tv:/, '');

function entry(movieId) {
  const id = String(movieId);
  if (!state.library[id]) {
    state.library[id] = { seen: false, rating: null, watchlist: false, watchlistAddedAt: null, seenMarkedAt: null, updatedAt: null };
  }
  if (isTv(id) && !state.library[id].eps) { state.library[id].kind = 'tv'; state.library[id].eps = {}; }
  return state.library[id];
}

// ---- Episode ranges ---------------------------------------------------------
// "1-12,14,20-24" <-> [1..12, 14, 20..24]. Keeps a 1,000 episode anime tiny.

export function parseRanges(str) {
  const out = new Set();
  for (const part of String(str || '').split(',')) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b) && i - a < 100000; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

export function toRanges(nums) {
  const list = [...new Set(nums)].filter((n) => Number.isInteger(n) && n >= 0).sort((x, y) => x - y);
  const parts = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    parts.push(j > i ? `${list[i]}-${list[j]}` : `${list[i]}`);
    i = j;
  }
  return parts.join(',');
}

export const rangeSize = (str) => parseRanges(str).length;

function touch(e) { e.updatedAt = new Date().toISOString(); }

// ---- Movies -------------------------------------------------------------

export function saveMovie(snapshot) {
  if (!snapshot || !snapshot.id) return;
  // Keep the stored copy small: the full text is fetched fresh when online.
  const { overview, tagline, trailer, ...slim } = snapshot;
  slim.cast = (snapshot.cast || []).slice(0, 8).map(({ id, name, character }) => ({ id, name, character }));
  state.movies[String(snapshot.id)] = slim;
  save();
}

// A quick copy from a browse list, so tapping Seen on poster after poster is
// instant. The full details (runtime, directors, cast) are fetched right after.
export function saveMovieLite(r) {
  const id = String(r.id);
  if (state.movies[id]) return;
  state.movies[id] = { id: r.id, title: r.title, originalTitle: r.originalTitle, year: r.year, releaseDate: r.releaseDate || null, genres: r.genres || [], originalLanguage: r.originalLanguage, posterPath: r.posterPath, runtime: 0, directors: [], cast: [], partial: true };
  save();
}

export function getMovie(id) { return state.movies[String(id)] || null; }
export function getEntry(id) { return state.library[String(id)] || null; }

// ---- Seen sometime (undated) ---------------------------------------------

export function setSeen(movieId, seen) {
  const e = entry(movieId);
  e.seen = !!seen;
  e.seenMarkedAt = seen ? (e.seenMarkedAt || new Date().toISOString()) : null;
  if (seen) e.watchlist = false;
  touch(e);
  save();
}

// Ratings are shown out of 10 (0.5 to 10) but stored as half that, so ratings
// logged on the old five-star scale read correctly with no conversion step.
export const score = (stored) => (stored ? Math.round(stored * 4) / 2 : null);
export const toStored = (s) => (s ? s / 2 : null);

// The rating to show on a diary entry. A film has one rating, the latest one,
// wherever you gave it, so every screen shows the same. A TV entry keeps its own,
// since that is for those episodes and not the whole show.
// s: whose log the entry is from (yours unless you say otherwise).
export function watchRating(w, s = state) {
  if (isTv(w.movieId)) return w.rating || null;
  const e = s?.library?.[w.movieId];
  if (e?.rating) return e.rating;
  return e?.ratedAt ? null : w.rating || null; // ratedAt with no rating = you cleared it
}

function rate(e, rating) {
  e.rating = rating || null;
  e.ratedAt = new Date().toISOString();
}

export function setRating(movieId, rating) {
  const e = entry(movieId);
  rate(e, rating);
  touch(e);
  save();
}

// ---- Watchlist -----------------------------------------------------------

export function setWatchlist(movieId, on) {
  const e = entry(movieId);
  e.watchlist = !!on;
  e.watchlistAddedAt = on ? new Date().toISOString() : null;
  if (!on) delete e.wlPriority;
  touch(e);
  save();
}

// A must-see flag and a short note ("Kim recommended it") on a watchlist title.
export function setWatchlistInfo(key, { note, priority } = {}) {
  const e = entry(key);
  if (note !== undefined) { const n = String(note || '').trim().slice(0, 200); if (n) e.wlNote = n; else delete e.wlNote; }
  if (priority !== undefined) { if (priority) e.wlPriority = true; else delete e.wlPriority; }
  touch(e);
  save();
}

// ---- Favourites ------------------------------------------------------------
// Titles you mark yourself with ♥. Stored as the time you marked it, so the
// newest favourites come first. Rides on the library entry, so it syncs and
// merges like a rating does.

export const isFavourite = (key) => !!state.library[String(key)]?.fav;

export function setFavourite(key, on) {
  const e = entry(key);
  if (on) e.fav = e.fav || new Date().toISOString();
  else delete e.fav;
  touch(e);
  save();
}

export function favouriteIds() {
  return Object.entries(state.library)
    .filter(([, e]) => e.fav)
    .sort((a, b) => String(b[1].fav).localeCompare(String(a[1].fav)))
    .map(([id]) => id);
}

// ---- Undo ------------------------------------------------------------------
// A copy of a title's seen / rating / watchlist fields, put back by Undo.
// Episodes are left alone (restoreEps handles those with fresh stamps).
const UNDO_FIELDS = ['seen', 'rating', 'watchlist', 'watchlistAddedAt', 'seenMarkedAt', 'wlNote', 'wlPriority', 'fav'];
export function captureEntry(key) {
  const e = state.library[String(key)];
  const out = {};
  for (const f of UNDO_FIELDS) out[f] = e ? e[f] ?? null : null;
  return out;
}
export function restoreEntry(key, copy) {
  const e = entry(key);
  if ((e.rating || null) !== (copy.rating || null)) e.ratedAt = new Date().toISOString();
  for (const f of UNDO_FIELDS) { if (copy[f] === null || copy[f] === undefined) { if (f === 'wlNote' || f === 'wlPriority' || f === 'fav') delete e[f]; else e[f] = f === 'seen' || f === 'watchlist' ? false : null; } else e[f] = copy[f]; }
  touch(e);
  save();
}

// ---- Dated watches (diary) ------------------------------------------------

// Where, how and with whom. Empty values are left out to keep the log small.
function context({ where, service, with: people, price, time, felt } = {}) {
  const out = {};
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) out.time = time;
  if (felt?.length) out.felt = [...new Set(felt)];
  if (where) out.where = where;
  const kr = Math.round(Number(String(price ?? '').replace(',', '.')) || 0);
  if (kr > 0 && kr < 100000) out.price = kr;
  if (service && String(service).trim()) out.service = String(service).trim();
  const names = cleanNames(people);
  if (names.length) out.with = names;
  return out;
}

export function cleanNames(list) {
  const seen = new Set();
  const out = [];
  for (const n of list || []) {
    const name = String(n).trim().replace(/\s+/g, ' ');
    if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); out.push(name); }
  }
  return out;
}

export function addWatch({ movieId, date, rating = null, note = '', ...ctx }) {
  const w = { id: uid(), movieId: String(movieId), date, rating: rating || null, note: note.trim(), createdAt: new Date().toISOString(), source: 'app', ...context(ctx) };
  w.updatedAt = w.createdAt;
  state.watches.push(w);
  const e = entry(movieId);
  e.watchlist = false;
  if (w.rating) rate(e, w.rating);
  touch(e);
  save();
  return w;
}

// A dated TV entry: one or more episodes of one season, watched on a day.
export function addEpisodeWatch({ showId, season, episodes, date, rating = null, note = '', ...ctx }) {
  const key = showKey(showId);
  const now = new Date().toISOString();
  const w = { id: uid(), movieId: key, kind: 'tv', season: Number(season), eps: toRanges(episodes), date, rating: rating || null, note: (note || '').trim(), createdAt: now, updatedAt: now, source: 'app', ...context(ctx) };
  state.watches.push(w);
  const e = entry(key);
  e.watchlist = false;
  touch(e);
  save();
  return w;
}

export function updateWatch(id, patch) {
  const w = state.watches.find((x) => x.id === id);
  if (!w) return;
  const { where, service, with: people, price, time, felt, ...rest } = patch;
  Object.assign(w, rest, { note: (patch.note ?? w.note ?? '').trim(), updatedAt: new Date().toISOString() });
  const extras = { where, service, with: people, price, time, felt };
  if (Object.keys(extras).some((k) => k in patch)) {
    const keep = {};
    for (const k of Object.keys(extras)) { keep[k] = k in patch ? extras[k] : w[k]; delete w[k]; }
    Object.assign(w, context(keep));
  }
  // Editing the rating on a film's diary entry (clearing it too) changes the film's.
  if ('rating' in patch && !isTv(w.movieId)) {
    const e = entry(w.movieId);
    if ((e.rating || null) !== (patch.rating || null)) { rate(e, patch.rating); touch(e); }
  }
  save();
}

export function deleteWatch(id) {
  state.watches = state.watches.filter((x) => x.id !== id);
  state.deletedWatches[id] = new Date().toISOString(); // remembered so other devices delete it too
  save();
}

export function restoreWatch(w) {
  delete state.deletedWatches[w.id];
  if (!state.watches.some((x) => x.id === w.id)) state.watches.push({ ...w, updatedAt: new Date().toISOString() });
  save();
}

export function watchesFor(movieId) {
  return state.watches.filter((w) => w.movieId === String(movieId)).sort(byDateDesc);
}

export function byDateDesc(a, b) {
  return (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
}

// ---- Derived ------------------------------------------------------------

export function isWatched(movieId) {
  const id = String(movieId);
  return !!(state.library[id]?.seen) || state.watches.some((w) => w.movieId === id);
}

// Movies only. Shows have their own helpers below.
export function watchedIds() {
  const ids = new Set(state.watches.filter((w) => !isTv(w.movieId)).map((w) => w.movieId));
  for (const [id, e] of Object.entries(state.library)) if (e.seen && !isTv(id)) ids.add(id);
  return ids;
}

export function watchlistIds() {
  return Object.entries(state.library)
    .filter(([, e]) => e.watchlist)
    .sort((a, b) => (b[1].watchlistAddedAt || '').localeCompare(a[1].watchlistAddedAt || ''))
    .map(([id]) => id);
}

// ---- Shows ----------------------------------------------------------------

export function getShow(id) { return state.movies[showKey(id)] || null; }

export function saveShow(snapshot) {
  if (!snapshot || !snapshot.id) return;
  const { overview, tagline, trailer, ...slim } = snapshot;
  slim.cast = (snapshot.cast || []).slice(0, 8).map(({ id, name, character }) => ({ id, name, character }));
  const key = showKey(snapshot.id);
  // Keep season runtimes learned from season pages if the new copy lacks them.
  const old = state.movies[key];
  if (old?.seasons) for (const s of slim.seasons || []) {
    const o = old.seasons.find((x) => x.n === s.n);
    if (o?.runtime && !s.runtime) s.runtime = o.runtime;
  }
  state.movies[key] = slim;
  save();
}

// Remember a season's real episode length once it has been looked up.
export function noteSeasonRuntime(id, n, runtime) {
  const show = getShow(id);
  const s = show?.seasons?.find((x) => x.n === Number(n));
  if (!s || !runtime || s.runtime === runtime || !state.library[showKey(id)]) return;
  s.runtime = runtime;
  save();
}

// Episodes of a season that have aired, as far as the stored copy knows.
export function airedCount(show, n) {
  const s = show?.seasons?.find((x) => x.n === Number(n));
  if (!s) return 0;
  const last = show.lastAired;
  if (!last || n === 0) return s.episodes || 0;
  if (n < last.season) return s.episodes || 0;
  if (n === last.season) return Math.min(last.episode, s.episodes || last.episode);
  return 0;
}

export function runtimeFor(show, n) {
  const s = show?.seasons?.find((x) => x.n === Number(n));
  return s?.runtime || show?.episodeRuntime || 0;
}

// season number -> Set of episode numbers seen (undated and dated together)
export function seenEpisodes(id) {
  const key = showKey(id);
  const map = new Map();
  const add = (n, nums) => { if (!map.has(n)) map.set(n, new Set()); nums.forEach((x) => map.get(n).add(x)); };
  for (const [n, v] of Object.entries(state.library[key]?.eps || {})) add(Number(n), parseRanges(v.r));
  for (const w of state.watches) if (w.movieId === key && w.kind === 'tv') add(Number(w.season), parseRanges(w.eps));
  return map;
}

export function undatedEps(id) {
  const out = {};
  for (const [n, v] of Object.entries(state.library[showKey(id)]?.eps || {})) out[n] = parseRanges(v.r);
  return out;
}

// Mark (or unmark) episodes as seen with no date.
// Unmarking also needs the dated entries gone, so that is reported back.
export function setEpisodesSeen(id, season, nums, on) {
  const key = showKey(id);
  const e = entry(key);
  const n = String(season);
  const have = new Set(parseRanges(e.eps[n]?.r));
  nums.forEach((x) => (on ? have.add(x) : have.delete(x)));
  e.eps[n] = { r: toRanges([...have]), at: new Date().toISOString() };
  if (on) e.watchlist = false;
  touch(e);
  save();
}

// Put back an exact earlier eps map (used by Undo).
export function restoreEps(id, epsCopy, watchlist) {
  const e = entry(showKey(id));
  const now = new Date().toISOString();
  const seasons = new Set([...Object.keys(e.eps), ...Object.keys(epsCopy || {})]);
  for (const n of seasons) e.eps[n] = { r: epsCopy?.[n]?.r || '', at: now };
  if (watchlist !== undefined) e.watchlist = watchlist;
  touch(e);
  save();
}

export function markAllAired(id) {
  const key = showKey(id);
  const show = getShow(key);
  if (!show) return 0;
  const e = entry(key);
  const now = new Date().toISOString();
  let added = 0;
  const seen = seenEpisodes(key);
  for (const s of show.seasons || []) {
    if (s.n === 0) continue;
    const count = airedCount(show, s.n);
    if (!count) continue;
    const have = new Set(parseRanges(e.eps[String(s.n)]?.r));
    for (let i = 1; i <= count; i++) { if (!seen.get(s.n)?.has(i)) added++; have.add(i); }
    e.eps[String(s.n)] = { r: toRanges([...have]), at: now };
  }
  e.watchlist = false;
  if (e.dropped) { e.dropped = null; e.droppedAt = now; }
  touch(e);
  save();
  return added;
}

export function showProgress(id, show = null) {
  const key = showKey(id);
  show = show || getShow(key);
  const seen = seenEpisodes(key);
  let total = 0, done = 0, next = null, lastSeen = null;
  const seasons = (show?.seasons || []).filter((s) => s.n > 0).sort((a, b) => a.n - b.n);
  for (const s of seasons) {
    const aired = airedCount(show, s.n);
    total += aired;
    const set = seen.get(s.n) || new Set();
    for (let i = 1; i <= aired; i++) if (set.has(i)) { done++; lastSeen = { season: s.n, episode: i }; }
  }
  // Next = the first aired, unseen episode after the furthest one seen; else the first gap.
  const findFrom = (fromSeason, fromEp) => {
    for (const s of seasons) {
      if (s.n < fromSeason) continue;
      const aired = airedCount(show, s.n);
      const set = seen.get(s.n) || new Set();
      for (let i = s.n === fromSeason ? fromEp : 1; i <= aired; i++) if (!set.has(i)) return { season: s.n, episode: i };
    }
    return null;
  };
  next = lastSeen ? findFrom(lastSeen.season, lastSeen.episode + 1) : null;
  if (!next && done < total) next = findFrom(0, 1);
  let all = 0;
  for (const set of seen.values()) all += set.size;
  return { total, done, episodesSeen: all, next, lastSeen, started: all > 0, finished: total > 0 && done >= total, show };
}

export function showIds() {
  const ids = new Set();
  for (const [id, e] of Object.entries(state.library)) if (isTv(id) && Object.values(e.eps || {}).some((v) => v.r)) ids.add(id);
  for (const w of state.watches) if (w.kind === 'tv' || isTv(w.movieId)) ids.add(w.movieId);
  return ids;
}

// When this show was last touched (for "Continue watching" order).
export function lastActivity(key) {
  let t = '';
  for (const v of Object.values(state.library[key]?.eps || {})) if (v.r && v.at > t) t = v.at;
  for (const w of state.watches) if (w.movieId === key) { const d = w.date + 'T23:59'; if (d > t) t = d; }
  return t;
}

// Minutes of TV: each dated episode counts every time; undated ones once.
export function tvMinutes() {
  let minutes = 0;
  const datedSeen = new Map();
  for (const w of state.watches) {
    if (!isTv(w.movieId)) continue;
    const show = state.movies[w.movieId];
    const eps = parseRanges(w.eps);
    minutes += eps.length * runtimeFor(show, w.season);
    const k = `${w.movieId}|${w.season}`;
    if (!datedSeen.has(k)) datedSeen.set(k, new Set());
    eps.forEach((x) => datedSeen.get(k).add(x));
  }
  for (const [key, e] of Object.entries(state.library)) {
    if (!isTv(key)) continue;
    const show = state.movies[key];
    for (const [n, v] of Object.entries(e.eps || {})) {
      const dated = datedSeen.get(`${key}|${n}`);
      const only = parseRanges(v.r).filter((x) => !dated?.has(x)).length;
      minutes += only * runtimeFor(show, Number(n));
    }
  }
  return minutes;
}

export function counts(today = new Date()) {
  const year = String(today.getFullYear());
  const watched = watchedIds();
  let minutes = 0;
  const movieWatches = state.watches.filter((w) => !isTv(w.movieId));
  const tvWatches = state.watches.filter((w) => isTv(w.movieId));
  for (const w of movieWatches) minutes += filmMinutes(state.movies[w.movieId]);
  // "Seen it" is a viewing of its own (a dated watch after it shows as a rewatch).
  for (const id of watched) if (state.library[id]?.seen) minutes += filmMinutes(state.movies[id]);
  const movieMinutes = minutes;
  const tvMin = tvMinutes();
  const rated = Object.entries(state.library).filter(([, e]) => e.rating);
  let episodesSeen = 0, showsStarted = 0, showsFinished = 0, showsDropped = 0;
  for (const key of showIds()) {
    const p = showProgress(key);
    episodesSeen += p.episodesSeen;
    if (p.started) showsStarted++;
    if (p.finished) showsFinished++;
    else if (p.started && isDropped(key)) showsDropped++;
  }
  return {
    moviesSeen: watched.size,
    favourites: Object.values(state.library).filter((e) => e.fav).length,
    diaryEntries: state.watches.length,
    thisYear: movieWatches.filter((w) => (w.date || '').startsWith(year)).length,
    episodesThisYear: tvWatches.filter((w) => (w.date || '').startsWith(year)).reduce((n, w) => n + rangeSize(w.eps), 0),
    episodesSeen,
    showsStarted,
    showsFinished,
    showsDropped,
    hours: Math.round((movieMinutes + tvMin) / 60),
    movieHours: Math.round(movieMinutes / 60),
    tvHours: Math.round(tvMin / 60),
    watchlist: watchlistIds().length,
    rated: rated.length,
    year,
  };
}


// ---- Dropped shows ----------------------------------------------------------

export const isDropped = (key) => !!state.library[String(key)]?.dropped;

// Stop watching a show (or pick it back up). Seen episodes stay as they are.
export function setDropped(key, on) {
  const e = entry(showKey(key));
  const now = new Date().toISOString();
  e.dropped = on ? now : null;
  e.droppedAt = now;
  if (on) e.watchlist = false;
  touch(e);
  save();
}

// ---- Alerts ---------------------------------------------------------------

export function dismissAlert(key, marker) {
  const e = entry(key);
  e.alertOff = marker;
  touch(e);
  save();
}

// Rewatch reminders: hide a favourite until a date ("Not now").
export function snoozeRewatch(key, until) {
  const e = entry(key);
  e.rewatchOff = until || null;
  touch(e);
  save();
}

// ---- Lists and tags -------------------------------------------------------

const liveLists = () => Object.values(state.lists || {}).filter((l) => !l.deletedAt);

export function allLists() {
  return liveLists().sort((a, b) => a.name.localeCompare(b.name));
}

export function getList(id) { const l = state.lists?.[id]; return l && !l.deletedAt ? l : null; }

export function createList(name) {
  name = String(name || '').trim();
  if (!name) return null;
  const have = liveLists().find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (have) return have;
  const now = new Date().toISOString();
  const l = { id: uid(), name, createdAt: now, updatedAt: now, deletedAt: null, items: {} };
  state.lists[l.id] = l;
  save();
  return l;
}

export function renameList(id, name) {
  const l = getList(id);
  name = String(name || '').trim();
  if (!l || !name) return;
  l.name = name;
  l.updatedAt = new Date().toISOString();
  save();
}

export function deleteList(id) {
  const l = state.lists?.[id];
  if (!l) return;
  l.deletedAt = l.updatedAt = new Date().toISOString();
  save();
}

export function restoreList(id) {
  const l = state.lists?.[id];
  if (!l) return;
  l.deletedAt = null;
  l.updatedAt = new Date().toISOString();
  save();
}

export function setInList(id, key, on) {
  const l = getList(id);
  if (!l) return;
  l.items[String(key)] = { on: !!on, at: new Date().toISOString() };
  save();
}

export function listKeys(id) {
  const l = getList(id);
  if (!l) return [];
  return Object.entries(l.items).filter(([, v]) => v.on).sort((a, b) => (b[1].at || '').localeCompare(a[1].at || '')).map(([k]) => k);
}

export function listsFor(key) {
  key = String(key);
  return allLists().filter((l) => l.items[key]?.on);
}

// ---- Goals ----------------------------------------------------------------

export function getGoal(year) {
  const g = state.goals?.[String(year)];
  return g && (g.titles || g.films || g.episodes || g.hours || g.shows?.length) ? g : null;
}

// Fields left out keep what was saved before (so editing the numbers keeps the
// shows to finish, and the other way round).
export function setGoal(year, patch) {
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  const old = state.goals[String(year)] || {};
  const v = (k) => n(k in patch ? patch[k] : old[k]);
  const shows = [...new Set(('shows' in patch ? patch.shows : old.shows) || [])].map(String);
  state.goals[String(year)] = { titles: v('titles'), films: v('films'), episodes: v('episodes'), hours: v('hours'), ...(shows.length ? { shows } : {}), updatedAt: new Date().toISOString() };
  save();
}

// ---- Shared viewing extras ----------------------------------------------------
// part is "recs", "answers", "goals" or "services"; each item merges on its own.

export function getCouple(part) { return state.couple?.[part] || {}; }
// Many items of one part in one go (one save, one sync).
export function setCoupleMany(part, items) {
  if (!Object.keys(items).length) return;
  if (!state.couple) state.couple = {};
  if (!state.couple[part]) state.couple[part] = {};
  const now = new Date().toISOString();
  for (const [id, value] of Object.entries(items)) state.couple[part][id] = { ...value, updatedAt: now };
  save();
}
export function setCouple(part, id, value) {
  if (!state.couple) state.couple = {};
  if (!state.couple[part]) state.couple[part] = {};
  state.couple[part][id] = { ...value, updatedAt: new Date().toISOString() };
  save();
}

// ---- Head to head ---------------------------------------------------------------

export const duelId = (a, b) => [String(a), String(b)].sort().join('|');
export function setDuel(a, b, winner) {
  if (!state.duels) state.duels = {};
  const id = duelId(a, b);
  const prev = state.duels[id] || null;
  state.duels[id] = { a: String(a), b: String(b), w: String(winner), updatedAt: new Date().toISOString() };
  save();
  return prev;
}
export function clearDuel(a, b, prev = null) {
  const id = duelId(a, b);
  // A cleared pick stays as a record without a winner, so other devices drop it too.
  state.duels[id] = prev ? { ...prev, updatedAt: new Date().toISOString() } : { a: String(a), b: String(b), w: '', updatedAt: new Date().toISOString() };
  save();
}

// ---- Tracked collections ----------------------------------------------------
// type: "franchise" (TMDB collection), "person" (role "directing" or
// "acting"), or "top" (ref "movies" or "shows").

export const collectionId = (type, ref, role = '') => `${type}:${ref}${role ? ':' + role : ''}`;

export function trackedCollections() {
  return Object.values(state.collections || {}).filter((c) => !c.removed).sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
}

export function isTracked(id) { return !!(state.collections?.[id] && !state.collections[id].removed); }

export function track({ type, ref, role = '', name }) {
  const id = collectionId(type, ref, role);
  const now = new Date().toISOString();
  const old = state.collections[id];
  state.collections[id] = { id, type, ref: String(ref), role, name, addedAt: old && !old.removed ? old.addedAt : now, updatedAt: now, removed: false };
  save();
  return id;
}

export function untrack(id) {
  const c = state.collections?.[id];
  if (!c) return;
  c.removed = true;
  c.updatedAt = new Date().toISOString();
  save();
}

// ---- Merging (sync between devices) ---------------------------------------
//
// Two copies of the log are combined so nothing is lost:
//   watches  - union by id; the copy edited last wins; a delete wins if it
//              happened after the last edit.
//   library  - per movie, the copy changed last wins.
//   movies   - union; the fresher snapshot wins.
//   lists    - per list the copy changed last wins for name and delete;
//              titles in a list merge one by one.
//   goals, collections - per year / per id, the copy changed last wins.

// ---- Hidden suggestions and prices ------------------------------------------

const HIDE_DAYS = 182;
export function hideSuggestion(key, on = true) {
  if (!state.hidden) state.hidden = {};
  const now = new Date();
  state.hidden[String(key)] = { until: on ? new Date(now.getTime() + HIDE_DAYS * 864e5).toISOString().slice(0, 10) : '', updatedAt: now.toISOString() };
  save();
}
export function isHidden(key, today = new Date().toISOString().slice(0, 10)) {
  const h = state.hidden?.[String(key)];
  return !!(h && h.until && h.until > today);
}

export function getPrices() {
  return Object.fromEntries(Object.entries(state.prices || {}).filter(([, v]) => v && v.monthly > 0).map(([k, v]) => [k, v.monthly]));
}
export function setPrice(service, monthly) {
  if (!state.prices) state.prices = {};
  const n = Math.max(0, Math.round(Number(monthly) || 0));
  state.prices[service] = { monthly: n, updatedAt: new Date().toISOString() };
  save();
}

// ---- Going back to an earlier version ----------------------------------------
// Make the log exactly what it was in an older copy, and make that stick on
// every device: everything in the old copy is stamped as changed now, so it
// wins every merge, and anything added since is removed in a way that merges
// too (a delete marker for diary entries, a cleared entry for titles).
// Title details (posters, runtimes) are kept, since they are only a cache.
export function restoreTo(old) {
  old = migrate(old || {});
  const now = new Date().toISOString();
  const cur = state;
  const next = { ...cur, ...emptyState(), movies: { ...old.movies, ...cur.movies } };
  next.deletedWatches = { ...(cur.deletedWatches || {}) };

  for (const k of new Set([...Object.keys(cur.library || {}), ...Object.keys(old.library || {})])) {
    const o = old.library?.[k], c = cur.library?.[k];
    const seasons = new Set([...Object.keys(o?.eps || {}), ...Object.keys(c?.eps || {})]);
    const eps = {};
    for (const n of seasons) eps[n] = { r: o?.eps?.[n]?.r || '', at: now };
    const e = o ? { ...o } : { seen: false, rating: null, watchlist: false, watchlistAddedAt: null, seenMarkedAt: null };
    if (isTv(k) || o?.eps || c?.eps) { e.kind = 'tv'; e.eps = eps; e.dropped = o?.dropped || null; e.droppedAt = now; }
    if ((o?.rating || null) !== (c?.rating || null)) e.ratedAt = now;
    else if (c?.ratedAt) e.ratedAt = c.ratedAt;
    e.updatedAt = now;
    next.library[k] = e;
  }

  const oldIds = new Set((old.watches || []).map((w) => w.id));
  for (const w of cur.watches || []) if (!oldIds.has(w.id)) next.deletedWatches[w.id] = now;
  next.watches = (old.watches || []).map((w) => ({ ...w, updatedAt: now }));
  for (const id of oldIds) delete next.deletedWatches[id];

  for (const id of new Set([...Object.keys(cur.lists || {}), ...Object.keys(old.lists || {})])) {
    const o = old.lists?.[id], c = cur.lists?.[id];
    if (!o) { next.lists[id] = { ...c, deletedAt: now, updatedAt: now }; continue; }
    const items = {};
    for (const k of new Set([...Object.keys(o.items || {}), ...Object.keys(c?.items || {})])) items[k] = { on: !!o.items?.[k]?.on, at: now };
    next.lists[id] = { ...o, items, updatedAt: now };
  }

  const restamp = (part, gone) => {
    const out = {};
    for (const id of new Set([...Object.keys(cur[part] || {}), ...Object.keys(old[part] || {})])) {
      const o = old[part]?.[id], c = cur[part]?.[id];
      if (o) out[id] = { ...o, updatedAt: now };
      else if (gone) out[id] = { ...gone(c), updatedAt: now };
      else out[id] = c;
    }
    return out;
  };
  next.goals = restamp('goals', () => ({ titles: 0, films: 0, episodes: 0, hours: 0 }));
  next.collections = restamp('collections', (c) => ({ ...c, removed: true }));
  next.duels = restamp('duels');
  next.hidden = restamp('hidden');
  next.prices = restamp('prices');
  for (const part of new Set([...Object.keys(cur.couple || {}), ...Object.keys(old.couple || {})])) {
    const c = cur.couple?.[part] || {}, o = old.couple?.[part] || {};
    next.couple[part] = { ...c, ...Object.fromEntries(Object.entries(o).map(([id, v]) => [id, { ...v, updatedAt: now }])) };
  }
  state = next;
  save();
  return state;
}

const stamp = (w) => w.updatedAt || w.createdAt || '';
const later = (a, b) => ((a || '') >= (b || '') ? a : b);

// A show's seen episodes merge season by season, so marking season 1 on the
// phone and season 2 on the laptop keeps both.
function mergeEntry(x, y) {
  if (!y) return x;
  if (!x) return y;
  let win = (x.updatedAt || '') >= (y.updatedAt || '') ? x : y;
  // The latest rating wins, even if the other device changed something else later.
  const rated = (x.ratedAt || '') === (y.ratedAt || '') ? win : (x.ratedAt || '') > (y.ratedAt || '') ? x : y;
  if (rated !== win) win = { ...win, rating: rated.rating, ratedAt: rated.ratedAt };
  if (!x.eps && !y.eps) return win;
  const eps = {};
  for (const n of new Set([...Object.keys(x.eps || {}), ...Object.keys(y.eps || {})])) {
    const p = x.eps?.[n], q = y.eps?.[n];
    eps[n] = !q ? p : !p ? q : (p.at || '') >= (q.at || '') ? p : q;
  }
  const out = { ...win, kind: 'tv', eps };
  const d = (x.droppedAt || '') >= (y.droppedAt || '') ? x : y;
  if (d.droppedAt) { out.dropped = d.dropped || null; out.droppedAt = d.droppedAt; }
  return out;
}

function newestById(x = {}, y = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(x || {}), ...Object.keys(y || {})])) {
    const p = x?.[id], q = y?.[id];
    out[id] = !q ? p : !p ? q : (p.updatedAt || '') >= (q.updatedAt || '') ? p : q;
  }
  return out;
}

export function merge(a, b) {
  // Fields this version doesn't know about are carried along, not dropped.
  const out = { ...b, ...a, ...emptyState() };
  for (const id of new Set([...Object.keys(a.movies || {}), ...Object.keys(b.movies || {})])) {
    const x = a.movies?.[id], y = b.movies?.[id];
    out.movies[id] = !y ? x : !x ? y : (x.fetchedAt || '') >= (y.fetchedAt || '') ? x : y;
  }
  for (const id of new Set([...Object.keys(a.library || {}), ...Object.keys(b.library || {})])) {
    out.library[id] = mergeEntry(a.library?.[id], b.library?.[id]);
  }
  for (const src of [a.deletedWatches || {}, b.deletedWatches || {}]) {
    for (const [id, t] of Object.entries(src)) out.deletedWatches[id] = later(out.deletedWatches[id], t);
  }
  const byId = new Map();
  for (const w of [...(a.watches || []), ...(b.watches || [])]) {
    const have = byId.get(w.id);
    if (!have || stamp(w) > stamp(have)) byId.set(w.id, w);
  }
  out.watches = [...byId.values()].filter((w) => !(out.deletedWatches[w.id] > stamp(w)));
  out.goals = newestById(a.goals, b.goals);
  out.collections = newestById(a.collections, b.collections);
  out.duels = newestById(a.duels, b.duels);
  out.hidden = newestById(a.hidden, b.hidden);
  out.prices = newestById(a.prices, b.prices);
  for (const part of new Set([...Object.keys(a.couple || {}), ...Object.keys(b.couple || {})])) {
    out.couple[part] = newestById(a.couple?.[part], b.couple?.[part]);
  }
  for (const id of new Set([...Object.keys(a.lists || {}), ...Object.keys(b.lists || {})])) {
    const x = a.lists?.[id], y = b.lists?.[id];
    if (!x || !y) { out.lists[id] = x || y; continue; }
    const win = (x.updatedAt || '') >= (y.updatedAt || '') ? x : y;
    const items = {};
    for (const k of new Set([...Object.keys(x.items || {}), ...Object.keys(y.items || {})])) {
      const p = x.items?.[k], q = y.items?.[k];
      items[k] = !q ? p : !p ? q : (p.at || '') >= (q.at || '') ? p : q;
    }
    out.lists[id] = { ...win, items };
  }
  return out;
}

// Order-independent text form, used to tell whether two copies are identical.
export function fingerprint(s) {
  const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
  const base = { ...emptyState(), ...s };
  return JSON.stringify(sortKeys({ ...base, watches: [...base.watches].sort((x, y) => x.id.localeCompare(y.id)) }));
}

export function isValid(data) {
  return !!data && typeof data === 'object' && typeof data.library === 'object' && Array.isArray(data.watches);
}

// Fold a copy from the cloud into this device. Returns true if this device changed.
export function applyRemote(remote) {
  const before = fingerprint(state);
  const merged = merge(state, remote);
  if (fingerprint(merged) === before) return false;
  state = merged;
  save(true);
  return true;
}

export function serialize() { return JSON.stringify({ app: 'movie-tracker', savedAt: new Date().toISOString(), ...state }); }

// ---- Backup -------------------------------------------------------------

// Keys and codes live in this device's settings, never in the log. In case a
// future version ever puts one there, a download leaves anything like that out.
const SECRET_KEY = /token|secret|password|api.?key|tmdb.?key|sync.?code|read.?code|write.?code/i;
const SECRET_VALUE = /^(github_pat_|ghp_|gho_|ghs_|eyJ)/;
function scrub(v) {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k, x]) => !SECRET_KEY.test(k) && !(typeof x === 'string' && SECRET_VALUE.test(x))).map(([k, x]) => [k, scrub(x)]));
  return v;
}

export function exportJson() {
  return JSON.stringify(scrub({ app: 'movie-tracker', exportedAt: new Date().toISOString(), ...state }), null, 2);
}

export function importJson(text) {
  const data = JSON.parse(text);
  if (!isValid(data)) {
    throw new Error("That file doesn't look like a Movie tracker backup.");
  }
  const { app, exportedAt, ...rest } = data;
  // Adds to what is already here rather than replacing it.
  state = merge(state, migrate(rest));
  save();
  return state;
}
