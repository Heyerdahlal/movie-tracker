// Favourites: films and shows you mark yourself with ♥ on their page.
// Stored on the title's library entry (library[key].fav, see db.js), so they
// sync between devices and show up for the other person in shared viewing.

import * as db from './db.js';
import * as stats from './stats.js';
import { esc, plural, poster, stars, linkFor, toast } from './ui.js';

// Only something you have seen (or started) can be a favourite.
const canMark = (key) => db.isFavourite(key) || (db.isTv(key) ? db.showProgress(key).started : db.isWatched(key));

// The ♥ button for the action row on a title page.
export function button(key) {
  if (!canMark(key)) return '';
  const on = db.isFavourite(key);
  return `<button type="button" class="btn fav-btn ${on ? 'on' : ''}" data-fav aria-pressed="${on}" title="${on ? 'Remove from favourites' : 'Mark as a favourite'}">${on ? '♥ Favourite' : '♡ Favourite'}</button>`;
}

export function bind(root, key, beforeSave = () => {}) {
  const b = root.querySelector('[data-fav]');
  if (!b) return;
  b.onclick = () => {
    beforeSave();
    const before = db.captureEntry(key);
    const was = db.isFavourite(key);
    db.setFavourite(key, !was);
    const n = db.counts().favourites;
    toast(was ? `Taken out of your favourites · ${plural(n, 'favourite')}` : `♥ Added to your favourites · ${plural(n, 'favourite')}`, () => db.restoreEntry(key, before));
  };
}

// A small heart on a poster in a grid.
export const mark = (key) => (db.isFavourite(key) ? '<span class="fav-mark" aria-label="Favourite">♥</span>' : '');

// Numbers about a set of favourite keys in the current log.
function summary(keys) {
  const s = db.getState();
  const films = keys.filter((k) => !db.isTv(k));
  const shows = keys.filter((k) => db.isTv(k));
  const scores = keys.map((k) => s.library[k]?.rating).filter(Boolean).map(db.score);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const count = (pick) => {
    const m = new Map();
    for (const k of keys) for (const v of pick(s.movies[k] || {})) if (v) m.set(v, (m.get(v) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const genres = count((m) => m.genres || []);
  const decades = count((m) => (m.year ? [m.year.slice(0, 3) + '0s'] : []));
  const langs = count((m) => [m.originalLanguage]);
  return { films, shows, avg, rated: scores.length, genres, decades, langs };
}

const SORTS = { added: 'Newest favourite', rating: 'Your rating', title: 'Title', year: 'Release year' };
const KINDS = { '': 'All', films: 'Films', shows: 'Shows' };

// The Favourites tab in the Library.
export function libraryBody({ kind = '', sort = 'added' } = {}) {
  const s = db.getState();
  const all = db.favouriteIds();
  if (!all.length) return { html: `<section class="empty-hero"><p>Your favourites live here. Open any film or show you have seen and tap <b>♡ Favourite</b>.</p></section>` };
  const x = summary(all);
  if (!KINDS[kind]) kind = '';
  if (!SORTS[sort]) sort = 'added';
  let keys = kind === 'films' ? x.films : kind === 'shows' ? x.shows : all;
  const title = (k) => String(s.movies[k]?.title || '').toLowerCase();
  const cmp = {
    added: () => 0,
    rating: (a, b) => (s.library[b]?.rating || 0) - (s.library[a]?.rating || 0) || title(a).localeCompare(title(b)),
    title: (a, b) => title(a).localeCompare(title(b)),
    year: (a, b) => String(s.movies[b]?.year || '').localeCompare(String(s.movies[a]?.year || '')),
  }[sort];
  keys = [...keys].sort(cmp);
  const counts = { '': all.length, films: x.films.length, shows: x.shows.length };
  const html = `<p class="muted small">${plural(all.length, 'favourite')} · ${plural(x.films.length, 'film')} · ${plural(x.shows.length, 'show')}${x.rated ? ` · average rating ${x.avg.toFixed(1)}/10` : ''}${x.genres[0]?.[1] > 1 ? ` · mostly ${esc(x.genres[0][0])}` : ''}</p>
    <div class="toolbar">
      <div class="filter-row" role="group" aria-label="Show">${Object.entries(KINDS).filter(([k]) => !k || counts[k]).map(([k, v]) => `<button type="button" class="chip ${kind === k ? 'sel' : ''}" data-fav-kind="${k}" aria-pressed="${kind === k}">${v} ${counts[k]}</button>`).join('')}</div>
      <label class="small">Sort <select id="favSort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </div>
    <ul class="grid">${keys.map((k) => {
      const m = s.movies[k] || { title: 'Unknown' };
      const r = s.library[k]?.rating;
      return `<li><a href="${linkFor(k)}" title="${esc(m.title)} ${esc(m.year || '')}">${poster(m.posterPath, m.title)}<span class="grid-meta">${r ? stars(db.score(r), { size: 'sm' }) : ''}${db.isTv(k) ? ' <span class="tag tv">TV</span>' : ''}</span></a></li>`;
    }).join('')}</ul>`;
  return { html, kind, sort };
}

// A panel for the Stats page.
export function statsPanel() {
  const keys = db.favouriteIds();
  if (!keys.length) return `<section class="panel"><h2>Favourites</h2><p class="muted small">Tap <b>♡ Favourite</b> on any film or show you have seen. Your favourites get their own tab in the Library and their own numbers here.</p></section>`;
  const x = summary(keys);
  const top = (list, label) => (list[0]?.[1] > 1 ? `<div class="tile"><b>${esc(label(list[0][0]))}</b><span>top ${list === x.genres ? 'genre' : list === x.decades ? 'decade' : 'language'} · ${list[0][1]} of ${keys.length}</span></div>` : '');
  return `<section class="panel"><div class="section-head"><h2>Favourites</h2><a href="#/library/favs">All ${keys.length}</a></div>
    <div class="tiles">
      <div class="tile"><b>${keys.length.toLocaleString()}</b><span>${plural(x.films.length, 'film')} · ${plural(x.shows.length, 'show')}</span></div>
      <div class="tile"><b>${x.rated ? x.avg.toFixed(1) : '–'}</b><span>average rating of favourites</span></div>
      ${top(x.genres, (g) => g)}
      ${top(x.decades, (d) => d)}
      ${x.langs.length > 1 ? top(x.langs, stats.languageName) : ''}
    </div>
  </section>`;
}
