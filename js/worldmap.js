// World map (#/map): colours in every country the films and shows you watch
// come from (TMDB production countries for films, origin country for shows).
// One map for this year (titles with a diary entry this year) and one for
// all time (everything you've seen, dated or not). Tap a country for its titles.

import * as db from './db.js';
import { VIEW, SPHERE, SHAPES, DOTS } from './world-shapes.js';
import { app, esc, plural, poster, linkFor } from './ui.js';
import { regionName } from './browse.js';

const ALL_COUNTRIES = 195; // UN members and observers, for "x of 195"

// { code -> [key, ...] } for a log. year: '2026' or 'all'. kind: 'both' | 'movie' | 'tv'.
export function byCountry(state, year = 'all', kind = 'both') {
  const s = { movies: {}, library: {}, watches: [], ...state };
  const keys = new Set();
  if (year === 'all') {
    for (const w of s.watches) keys.add(w.movieId);
    for (const [k, e] of Object.entries(s.library)) if (e.seen || Object.values(e.eps || {}).some((v) => v.r)) keys.add(k);
  } else {
    for (const w of s.watches) if ((w.date || '').startsWith(year)) keys.add(w.movieId);
  }
  const out = new Map();
  for (const k of keys) {
    const tv = db.isTv(k);
    if ((kind === 'movie' && tv) || (kind === 'tv' && !tv)) continue;
    for (const c of new Set(s.movies[k]?.countries || [])) {
      if (!out.has(c)) out.set(c, []);
      out.get(c).push(k);
    }
  }
  return out;
}

const shade = (n) => (n >= 100 ? 5 : n >= 20 ? 4 : n >= 5 ? 3 : n >= 2 ? 2 : n >= 1 ? 1 : 0);

export function mapSvg(counts, { selected = '', small = false } = {}) {
  const fill = (c) => `lvl${shade(counts.get(c)?.length || 0)}`;
  const label = (c) => `${regionName(c)}${counts.get(c) ? `: ${plural(counts.get(c).length, 'title')}` : ''}`;
  return `<svg class="world ${small ? 'small' : ''}" viewBox="${VIEW}" role="img" aria-label="World map of where your films and shows come from">
    <path class="sphere" d="${SPHERE}"/>
    ${Object.entries(SHAPES).map(([c, d]) => `<path class="land ${fill(c)} ${c === selected ? 'sel' : ''}" d="${d}" data-c="${c}"><title>${esc(label(c))}</title></path>`).join('')}
    ${Object.entries(DOTS).map(([c, [x, y]]) => `<circle class="land dot ${fill(c)} ${c === selected ? 'sel' : ''}" cx="${x}" cy="${y}" r="${counts.get(c) ? 4 : 2.2}" data-c="${c}"><title>${esc(label(c))}</title></circle>`).join('')}
  </svg>`;
}

export function mapView(view, _, params) {
  const thisYear = String(new Date().getFullYear());
  let year = params?.get('y') === 'all' ? 'all' : /^\d{4}$/.test(params?.get('y') || '') ? params.get('y') : thisYear;
  let kind = ['movie', 'tv'].includes(params?.get('k')) ? params.get('k') : 'both';
  let sel = params?.get('c') || '';
  const url = () => { const q = new URLSearchParams(); if (year !== thisYear) q.set('y', year); if (kind !== 'both') q.set('k', kind); if (sel) q.set('c', sel); return `#/map${q.toString() ? `?${q}` : ''}`; };

  const render = () => {
    const s = db.getState();
    const counts = byCountry(s, year, kind);
    const ranked = [...counts.entries()].sort((a, b) => b[1].length - a[1].length || regionName(a[0]).localeCompare(regionName(b[0])));
    const years = [...new Set(s.watches.map((w) => (w.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
    const allCount = byCountry(s, 'all', kind).size;
    const titles = sel ? (counts.get(sel) || []) : [];
    app.innerHTML = `<h1>World map</h1>
      <div class="filter-row wrap" role="group" aria-label="When">
        ${[...new Set([thisYear, ...years.slice(0, 6)])].map((y) => `<button type="button" class="chip ${year === y ? 'sel' : ''}" data-y="${y}">${y === thisYear ? 'This year' : y}</button>`).join('')}
        <button type="button" class="chip ${year === 'all' ? 'sel' : ''}" data-y="all">All time</button>
      </div>
      <div class="filter-row" role="group" aria-label="What">
        ${[['both', 'Films and shows'], ['movie', 'Films'], ['tv', 'Shows']].map(([k, l]) => `<button type="button" class="chip ${kind === k ? 'sel' : ''}" data-k="${k}">${l}</button>`).join('')}
      </div>
      <section class="panel map-panel">
        <p class="map-count"><b>${counts.size}</b> ${counts.size === 1 ? 'country' : 'countries'} ${year === 'all' ? 'all time' : year === thisYear ? 'so far this year' : `in ${year}`} <span class="muted small">of ${ALL_COUNTRIES}${year !== 'all' ? ` · ${allCount} all time` : ''}</span></p>
        ${mapSvg(counts, { selected: sel })}
        <p class="map-legend small"><span><i class="lvl1"></i>1</span><span><i class="lvl2"></i>2–4</span><span><i class="lvl3"></i>5–19</span><span><i class="lvl4"></i>20–99</span><span><i class="lvl5"></i>100+</span></p>
        <p class="muted small">${year === 'all' ? 'Everything you have seen, with or without a date.' : 'Titles with a diary entry that year.'} A film made by several countries colours in each of them. Tap a country to see its titles.</p>
      </section>
      ${sel ? `<section class="panel"><div class="section-head"><h2>${esc(regionName(sel))}</h2><span class="muted small">${plural(titles.length, 'title')}</span></div>
        ${titles.length ? `<div class="row-scroll wrap">${titles.slice(0, 60).map((k) => `<a class="mini" href="${linkFor(k)}">${poster(s.movies[k]?.posterPath, s.movies[k]?.title || '')}<span class="mini-meta"><span class="cell-title">${esc(s.movies[k]?.title || '')}</span><span class="muted">${esc(s.movies[k]?.year || '')}</span></span></a>`).join('')}</div>` : '<p class="muted small">Nothing from here yet.</p>'}</section>` : ''}
      ${ranked.length ? `<section class="panel"><h2>Countries</h2><ol class="country-list small">${ranked.map(([c, ks]) => `<li><button type="button" class="link" data-c="${c}">${esc(regionName(c))}</button> <span class="muted">${ks.length}</span></li>`).join('')}</ol></section>` : `<section class="empty-hero"><p>${year === 'all' ? 'Mark a few titles as seen and the map starts filling in.' : 'Log a watch with a date and its country lights up here.'}</p></section>`}`;
    app.querySelectorAll('[data-y]').forEach((b) => (b.onclick = () => { year = b.dataset.y; history.replaceState(null, '', url()); render(); }));
    app.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { kind = b.dataset.k; history.replaceState(null, '', url()); render(); }));
    app.querySelectorAll('[data-c]').forEach((el) => el.addEventListener('click', () => {
      sel = sel === el.dataset.c ? '' : el.dataset.c;
      history.replaceState(null, '', url());
      render();
      if (sel) app.querySelector('.map-panel + .panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
  };
  view.refresh = render;
  render();
}

// Small map for the Stats page, linking to the full one.
export function statsPanel(period) {
  const year = period === 'all' ? 'all' : period;
  const counts = byCountry(db.getState(), year);
  return `<section class="panel map-mini"><div class="section-head"><h2>World map</h2><a href="#/map${year === String(new Date().getFullYear()) ? '' : `?y=${year}`}">Open</a></div>
    <a href="#/map${year === String(new Date().getFullYear()) ? '' : `?y=${year}`}" aria-label="Open the world map">${mapSvg(counts, { small: true })}</a>
    <p class="small"><b>${counts.size}</b> ${counts.size === 1 ? 'country' : 'countries'}${year === 'all' ? ' all time' : ` in ${year}`}</p></section>`;
}
