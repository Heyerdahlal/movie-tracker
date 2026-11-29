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
  return { schemaVersion: SCHEMA_VERSION, movies: {}, library: {}, watches: [] };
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
function save() {
  listeners.forEach((fn) => fn(state));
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
  state.movies[String(snapshot.id)] = snapshot;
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
  Object.assign(w, patch, { note: (patch.note ?? w.note).trim() });
  if (patch.rating) { const e = entry(w.movieId); e.rating = patch.rating; touch(e); }
  save();
}

export function deleteWatch(id) {
  state.watches = state.watches.filter((x) => x.id !== id);
  save();
}

export function restoreWatch(w) {
  if (!state.watches.some((x) => x.id === w.id)) state.watches.push(w);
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

// ---- Backup -------------------------------------------------------------

export function exportJson() {
  return JSON.stringify({ app: 'movie-tracker', exportedAt: new Date().toISOString(), ...state }, null, 2);
}

export function importJson(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || !data.library || !Array.isArray(data.watches)) {
    throw new Error("That file doesn't look like a Movie tracker backup.");
  }
  const { app, exportedAt, ...rest } = data;
  state = migrate(rest);
  save();
  return state;
}
