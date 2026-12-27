// Download a copy of your log: the full backup file (which Restore can read)
// and two spreadsheets, one row per title and one row per diary entry.
// None of them contain your TMDB key or sync codes: those are kept in this
// device's settings, never in the log, and db.exportJson scrubs anything that
// looks like one anyway.

import * as db from './db.js';
import * as ctx from './context.js';
import { todayStr } from './ui.js';

const cell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n'); // BOM so Excel reads æøå and Asian titles

export function titlesCsv() {
  const s = db.getState();
  const keys = new Set([...db.watchedIds(), ...db.showIds(), ...db.watchlistIds()]);
  for (const [k, e] of Object.entries(s.library)) if (e.rating) keys.add(k);
  const rows = [['Type', 'Title', 'Original title', 'Year', 'Status', 'Your rating (out of 10)', 'Times in diary', 'First diary date', 'Last diary date', 'Seen without a date', 'Episodes seen', 'Runtime (min)', 'Genres', 'Directors', 'Language', 'On watchlist', 'Favourite', 'TMDB id', 'IMDb id']];
  for (const key of keys) {
    const m = s.movies[key] || {};
    const e = s.library[key] || {};
    const tv = db.isTv(key);
    const ws = db.watchesFor(key);
    const dates = ws.map((w) => w.date).filter(Boolean).sort();
    let status = '', eps = '';
    if (tv) {
      const p = db.showProgress(key, m);
      eps = p.episodesSeen;
      status = p.finished ? 'Finished' : p.started ? (db.isDropped(key) ? 'Dropped' : 'Watching') : e.watchlist ? 'Watchlist' : '';
    } else status = db.isWatched(key) ? 'Seen' : e.watchlist ? 'Watchlist' : '';
    rows.push([tv ? 'Show' : 'Movie', m.title || '', m.originalTitle && m.originalTitle !== m.title ? m.originalTitle : '', m.year || '', status, db.score(e.rating) ?? '', ws.length || '', dates[0] || '', dates[dates.length - 1] || '', !tv && e.seen ? 'Yes' : '', eps, tv ? (m.episodeRuntime || '') : (m.runtime || ''), (m.genres || []).join('; '), (m.directors || m.creators || []).map((d) => d.name).join('; '), m.originalLanguage || '', e.watchlist ? 'Yes' : '', e.fav ? 'Yes' : '', db.tmdbIdOf(key), m.imdbId || '']);
  }
  rows.splice(1, rows.length - 1, ...rows.slice(1).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])));
  return csv(rows);
}

export function diaryCsv() {
  const s = db.getState();
  const rows = [['Date', 'Type', 'Title', 'Year', 'Season', 'Episodes', 'Rating (out of 10)', 'Where, on what, with whom', 'Note']];
  for (const w of [...s.watches].sort(db.byDateDesc)) {
    const m = s.movies[w.movieId] || {};
    const tv = db.isTv(w.movieId);
    rows.push([w.date || '', tv ? 'Show' : 'Movie', m.title || '', m.year || '', tv ? w.season : '', tv ? w.eps : '', db.score(db.watchRating(w)) ?? '', ctx.summary(w) || '', w.note || '']);
  }
  return csv(rows);
}

export function download(text, name, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const downloadBackup = () => download(db.exportJson(), `reel-log-backup-${todayStr()}.json`, 'application/json');
export const downloadTitles = () => download(titlesCsv(), `reel-log-titles-${todayStr()}.csv`, 'text/csv');
export const downloadDiary = () => download(diaryCsv(), `reel-log-diary-${todayStr()}.csv`, 'text/csv');
