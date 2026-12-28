// The Films and Shows tabs in the Library: search, filters and sorting for a
// long log. tv says which of the two.
// "Not rated" is one of the rating filters, on purpose nothing more: a film
// seen years ago often can't be rated fairly, so the app never counts them up
// or asks for them. Picking it adds a Rate button under each poster.

import * as db from './db.js';
import * as match from './match.js';
import { modal, esc, stars, bindStars, fmtScore, toast } from './ui.js';

export const SORTS = { recent: 'Recently added', title: 'Title', rating: 'Your rating', year: 'Release year' };
const RATINGS = { '': 'Any rating', 9: '9 to 10', 7: '7 to 8.5', 5: '5 to 6.5', 1: 'Under 5', none: 'Not rated' };

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const decadeOf = (m) => (/^\d{4}/.test(m?.year || '') ? `${String(m.year).slice(0, 3)}0` : '');

function inBand(score, band) {
  if (!score) return false;
  if (band === '9') return score >= 9;
  if (band === '7') return score >= 7 && score < 9;
  if (band === '5') return score >= 5 && score < 7;
  return score < 5;
}

// f: { q, genre, decade, rating, sort }, all optional.
export const readFilters = (p) => ({ q: p?.get('q') || '', genre: p?.get('g') || '', decade: p?.get('d') || '', rating: RATINGS[p?.get('r')] ? p.get('r') : '', sort: SORTS[p?.get('sort')] ? p.get('sort') : 'recent' });
export const isFiltered = (f) => !!(f.q.trim() || f.genre || f.decade || f.rating);
export function hashFor(f, tv = false) {
  const p = new URLSearchParams();
  for (const [k, v] of [['q', f.q.trim()], ['g', f.genre], ['d', f.decade], ['r', f.rating], ['sort', f.sort === 'recent' ? '' : f.sort]]) if (v) p.set(k, v);
  return `#/library/${tv ? 'shows' : 'films'}${[...p].length ? `?${p}` : ''}`;
}

// The titles in the log, films or shows.
const mine = (tv) => (tv ? db.showIds() : db.watchedIds());

// Those that pass the filters, in order.
export function pick(f, tv = false) {
  const s = db.getState();
  // Latest logged time per film, and films with a secret rating waiting for the
  // partner (those are rated). Worked out once: a long diary made this slow.
  const lastAt = new Map(), secret = new Set();
  for (const w of s.watches) {
    if ((w.createdAt || '') > (lastAt.get(w.movieId) || '')) lastAt.set(w.movieId, w.createdAt);
    if (f.rating === 'none' && match.waitingRating(w)) secret.add(w.movieId);
  }
  const want = fold(f.q);
  const ids = [...mine(tv)].filter((id) => {
    const m = s.movies[id] || {};
    if (want && !fold(m.title).includes(want) && !fold(m.originalTitle).includes(want)) return false;
    if (f.genre && !(m.genres || []).includes(f.genre)) return false;
    if (f.decade && decadeOf(m) !== f.decade) return false;
    const r = s.library[id]?.rating;
    if (f.rating === 'none') return !r && !secret.has(id);
    return !f.rating || inBand(db.score(r), f.rating);
  });
  const title = (id) => (s.movies[id]?.title || '').toLowerCase();
  const last = tv ? db.lastActivity : (id) => { const a = lastAt.get(id) || '', b = s.library[id]?.seenMarkedAt || ''; return a > b ? a : b; };
  const cmp = {
    recent: (a, b) => last(b).localeCompare(last(a)),
    title: (a, b) => title(a).localeCompare(title(b)),
    rating: (a, b) => (s.library[b]?.rating || 0) - (s.library[a]?.rating || 0) || title(a).localeCompare(title(b)),
    year: (a, b) => (s.movies[b]?.year || '').localeCompare(s.movies[a]?.year || ''),
  }[f.sort];
  return ids.sort(cmp);
}

const options = (list, sel) => list.map(([v, name]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(name)}</option>`).join('');

export function controls(f, tv = false) {
  const s = db.getState();
  const genres = new Set(), decades = new Set();
  for (const id of mine(tv)) {
    const m = s.movies[id];
    for (const g of m?.genres || []) genres.add(g);
    if (decadeOf(m)) decades.add(decadeOf(m));
  }
  // Keep a chosen value in the list even if its last film is gone.
  if (f.genre) genres.add(f.genre);
  if (f.decade) decades.add(f.decade);
  return `<div class="film-filters">
      <input type="search" id="libQ" placeholder="Find a ${tv ? 'show' : 'film'} in your log" aria-label="Find a ${tv ? 'show' : 'film'} in your log" autocomplete="off" value="${esc(f.q)}">
      <select data-ff="genre" aria-label="Genre">${options([['', 'Any genre'], ...[...genres].sort().map((g) => [g, g])], f.genre)}</select>
      <select data-ff="decade" aria-label="Decade">${options([['', 'Any decade'], ...[...decades].sort().reverse().map((d) => [d, `${d}s`])], f.decade)}</select>
      <select data-ff="rating" aria-label="Rating">${options(['', '9', '7', '5', '1', 'none'].map((k) => [k, RATINGS[k]]), f.rating)}</select>
      <select data-ff="sort" id="sort" aria-label="Sort">${options(Object.entries(SORTS).map(([k, v]) => [k, tv && k === 'recent' ? 'Recently watched' : v]), f.sort)}</select>
    </div>`;
}

// Rate a film without leaving the list.
export function openRate(id) {
  const m = db.getMovie(id) || { title: 'Unknown', year: '' };
  let rating = null;
  modal.innerHTML = `<form method="dialog" class="log-form">
      <header><h2>${esc(m.title)}</h2><p class="muted">${esc(m.year)}</p></header>
      <div class="field"><span class="label">Rating</span><span id="logStars"></span></div>
      <footer><span class="spacer"></span><button type="button" class="btn" id="cancel">Cancel</button><button type="submit" class="btn primary" id="rateSave">Save</button></footer>
    </form>`;
  const paint = () => {
    const el = modal.querySelector('#logStars');
    el.innerHTML = stars(rating, { interactive: true, size: 'lg' });
    bindStars(el, () => rating, (r) => { rating = r; paint(); });
    modal.querySelector('#rateSave').disabled = !rating;
  };
  paint();
  modal.querySelector('#cancel').onclick = () => modal.close();
  modal.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!rating) return;
    const before = db.captureEntry(id);
    modal.close();
    db.setRating(id, db.toStored(rating));
    toast(`${m.title} rated ${fmtScore(rating)}/10`, () => db.restoreEntry(id, before));
  });
  modal.showModal();
}
