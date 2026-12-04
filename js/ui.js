// Shared bits of the interface: formatting, posters, stars, toasts.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as stats from './stats.js';

export const app = document.getElementById('app');
export const modal = document.getElementById('modal');
export const toastEl = document.getElementById('toast');


export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export const fmtDate = (s) => parseDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtMonth = (s) => parseDate(s + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
export const fmtRuntime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const fmtHours = (min) => { const h = min / 60; return h >= 10 ? Math.round(h).toLocaleString() : h >= 1 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(min) + 'm'; };
export const epLabel = (season, eps) => {
  const list = db.parseRanges(eps);
  const one = list.length === 1;
  const span = one ? `E${list[0]}` : db.toRanges(list).includes(',') ? `${list.length} episodes` : `E${list[0]}–${list[list.length - 1]}`;
  return season === 0 ? `Special ${span.replace('E', '')}` : `S${season} ${span}`;
};
export const linkFor = (key) => (db.isTv(key) ? `#/show/${db.tmdbIdOf(key)}` : `#/movie/${key}`);
export const langTag = (code) => (code && code !== 'en' ? `<span class="tag">${esc(stats.languageName(code))}</span>` : '');
export const altTitle = (m) => (m.originalTitle && m.originalTitle !== m.title ? `<span class="alt-title">${esc(m.originalTitle)}</span>` : '');

export function poster(path, title, size = 'w185', cls = 'poster') {
  const src = tmdb.img(path, size);
  return src
    ? `<img class="${cls}" src="${src}" alt="${esc(title)} poster" loading="lazy">`
    : `<div class="${cls} poster-blank" aria-label="${esc(title)}"><span>${esc(title)}</span></div>`;
}

// Ratings are shown out of 10 with half steps (0.5 to 10). They are stored on
// the old five-star scale (see db.score), so pass db.score(rating) in here.
export const fmtScore = (v) => (v == null ? '' : Number.isInteger(v) ? String(v) : v.toFixed(1));

export function stars(value, { interactive = false, size = '' } = {}) {
  // Small read-only ratings (diary rows, poster grids) are a compact "★ 7.5".
  if (!interactive && size === 'sm') {
    return value ? `<span class="score sm" aria-label="${fmtScore(value)} out of 10"><i aria-hidden="true">★</i>${fmtScore(value)}</span>` : '';
  }
  let out = `<span class="stars ten ${size} ${interactive ? 'interactive' : ''}" ${interactive ? 'role="group" aria-label="Rating out of 10"' : `aria-label="${value ? fmtScore(value) + ' out of 10' : 'Not rated'}"`}>`;
  for (let i = 1; i <= 10; i++) {
    const cls = value >= i ? 'full' : value >= i - 0.5 ? 'half' : '';
    out += interactive
      ? `<button type="button" class="star ${cls}" data-star="${i}" aria-label="${i} out of 10"></button>`
      : `<span class="star ${cls}"></span>`;
  }
  return out + '</span>';
}

// Tap a star for a whole number, tap the same star again for the half below it, a third time to clear.
export function nextRating(current, i) {
  if (current === i) return i - 0.5;
  if (current === i - 0.5) return null;
  return i;
}

export function bindStars(root, get, set) {
  root.querySelectorAll('.stars.interactive').forEach((group) => {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('[data-star]');
      if (!b) return;
      set(nextRating(get(), Number(b.dataset.star)));
    });
  });
}

let toastTimer;
export function toast(msg, undo) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  toastEl.classList.add('show');
  if (undo) toastEl.querySelector('button').onclick = () => { undo(); toastEl.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), undo ? 5000 : 2500);
}

export function keyMissingBanner() {
  return `<div class="banner">To search movies, add your free TMDB key in <a href="#/settings">Settings</a>. It takes about two minutes.</div>`;
}

export function errorText(e) {
  if (e.message === 'NO_KEY') return keyMissingBanner();
  if (e.message === 'BAD_KEY') return `<div class="banner">TMDB didn't accept your key. Check it in <a href="#/settings">Settings</a>.</div>`;
  if (/^Couldn't find/.test(e.message)) return `<div class="banner">${esc(e.message)}. It may have a different name there.</div>`;
  return `<div class="banner">Couldn't reach TMDB. Are you offline? Your own log still works.</div>`;
}

// Make sure we have a stored snapshot of a movie before logging it,
// so the library works offline and has data for stats later.
export async function ensureSnapshot(id) {
  if (db.getMovie(id) && !db.getMovie(id).partial) return db.getMovie(id);
  const snap = await tmdb.details(id);
  db.saveMovie(snap);
  return snap;
}

// Make sure we have a stored copy of a show before logging it.
export async function ensureShow(id) {
  const key = db.showKey(id);
  if (db.getShow(key)) return db.getShow(key);
  const snap = await tmdb.showDetails(id);
  db.saveShow(snap);
  return snap;
}


// ---- Trailers ---------------------------------------------------------------------
// Played from YouTube's privacy-enhanced player in the app's own dialog.

export function trailerButton(m) {
  return m?.trailer?.key ? `<button type="button" class="btn trailer-btn" data-trailer="${esc(m.trailer.key)}" data-trailer-title="${esc(m.title)}"><span aria-hidden="true">▶</span> Trailer</button>` : '';
}

export function playTrailer(key, title = '') {
  if (!navigator.onLine) { toast('Trailers need a connection'); return; }
  modal.innerHTML = `<div class="trailer-box">
    <header class="row"><h2>${esc(title)}</h2><span class="spacer"></span><button type="button" class="btn" id="trailerClose">Close</button></header>
    <div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0&playsinline=1" title="${esc(title)} trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
    <p class="muted small">Trailer from YouTube.</p>
  </div>`;
  modal.classList.add('wide');
  modal.querySelector('#trailerClose').onclick = () => modal.close();
  modal.addEventListener('close', () => { modal.classList.remove('wide'); if (modal.querySelector('.trailer-box')) modal.innerHTML = ''; }, { once: true });
  modal.showModal();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-trailer]');
  if (b) { e.preventDefault(); playTrailer(b.dataset.trailer, b.dataset.trailerTitle); }
});
