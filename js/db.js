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
//             rating = your current rating for the movie (0.5 to 5, or null).
//   watches:  [ { id, movieId, date, rating, note, createdAt, source } ]
//             Dated viewings. These are the diary. A movie can have many
//             (rewatches). source is "app" now, "letterboxd"/"imdb" for
//             later imports.
//
// A movie counts as watched if library.seen is true OR it has any watch.
// Only watches (dated) appear in the diary and in time-based stats.

const DB_NAME = 'movie-tracker';
const STORE = 'kv';
const KEY = 'state';
export const SCHEMA_VERSION = 1;

function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, movies: {}, library: {}, watches: [], deletedWatches: {} };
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

function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

function entry(movieId) {
  const id = String(movieId);
  if (!state.library[id]) {
    state.library[id] = { seen: false, rating: null, watchlist: false, watchlistAddedAt: null, seenMarkedAt: null, updatedAt: null };
  }
  return state.library[id];
}

function touch(e) { e.updatedAt = new Date().toISOString(); }

// ---- Movies -------------------------------------------------------------

export function saveMovie(snapshot) {
  if (!snapshot || !snapshot.id) return;
  // Keep the stored copy small: the full text is fetched fresh when online.
  const { overview, tagline, ...slim } = snapshot;
  slim.cast = (snapshot.cast || []).slice(0, 8).map(({ id, name, character }) => ({ id, name, character }));
  state.movies[String(snapshot.id)] = slim;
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

export function setRating(movieId, rating) {
  const e = entry(movieId);
  e.rating = rating || null;
  touch(e);
  save();
}

// ---- Watchlist -----------------------------------------------------------

export function setWatchlist(movieId, on) {
  const e = entry(movieId);
  e.watchlist = !!on;
  e.watchlistAddedAt = on ? new Date().toISOString() : null;
  touch(e);
  save();
}

// ---- Dated watches (diary) ------------------------------------------------

export function addWatch({ movieId, date, rating = null, note = '' }) {
  const w = { id: uid(), movieId: String(movieId), date, rating: rating || null, note: note.trim(), createdAt: new Date().toISOString(), source: 'app' };
  w.updatedAt = w.createdAt;
  state.watches.push(w);
  const e = entry(movieId);
  e.watchlist = false;
  if (w.rating) e.rating = w.rating;
  touch(e);
  save();
  return w;
}

export function updateWatch(id, patch) {
  const w = state.watches.find((x) => x.id === id);
  if (!w) return;
  Object.assign(w, patch, { note: (patch.note ?? w.note).trim(), updatedAt: new Date().toISOString() });
  if (patch.rating) { const e = entry(w.movieId); e.rating = patch.rating; touch(e); }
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

export function watchedIds() {
  const ids = new Set(state.watches.map((w) => w.movieId));
  for (const [id, e] of Object.entries(state.library)) if (e.seen) ids.add(id);
  return ids;
}

export function watchlistIds() {
  return Object.entries(state.library)
    .filter(([, e]) => e.watchlist)
    .sort((a, b) => (b[1].watchlistAddedAt || '').localeCompare(a[1].watchlistAddedAt || ''))
    .map(([id]) => id);
}

export function counts(today = new Date()) {
  const year = String(today.getFullYear());
  const watched = watchedIds();
  let minutes = 0;
  const countedOnce = new Set();
  for (const w of state.watches) { minutes += state.movies[w.movieId]?.runtime || 0; countedOnce.add(w.movieId); }
  for (const id of watched) if (!countedOnce.has(id)) minutes += state.movies[id]?.runtime || 0;
  const rated = Object.values(state.library).filter((e) => e.rating);
  return {
    moviesSeen: watched.size,
    diaryEntries: state.watches.length,
    thisYear: state.watches.filter((w) => (w.date || '').startsWith(year)).length,
    hours: Math.round(minutes / 60),
    watchlist: watchlistIds().length,
    rated: rated.length,
    year,
  };
}

// ---- Merging (sync between devices) ---------------------------------------
//
// Two copies of the log are combined so nothing is lost:
//   watches  - union by id; the copy edited last wins; a delete wins if it
//              happened after the last edit.
//   library  - per movie, the copy changed last wins.
//   movies   - union; the fresher snapshot wins.

const stamp = (w) => w.updatedAt || w.createdAt || '';
const later = (a, b) => ((a || '') >= (b || '') ? a : b);

export function merge(a, b) {
  const out = emptyState();
  for (const id of new Set([...Object.keys(a.movies || {}), ...Object.keys(b.movies || {})])) {
    const x = a.movies?.[id], y = b.movies?.[id];
    out.movies[id] = !y ? x : !x ? y : (x.fetchedAt || '') >= (y.fetchedAt || '') ? x : y;
  }
  for (const id of new Set([...Object.keys(a.library || {}), ...Object.keys(b.library || {})])) {
    const x = a.library?.[id], y = b.library?.[id];
    out.library[id] = !y ? x : !x ? y : (x.updatedAt || '') >= (y.updatedAt || '') ? x : y;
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

export function exportJson() {
  return JSON.stringify({ app: 'movie-tracker', exportedAt: new Date().toISOString(), ...state }, null, 2);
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
