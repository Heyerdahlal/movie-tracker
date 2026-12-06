// Movie bingo (#/bingo): a card of watching challenges for a month (4 x 4) or
// a year (5 x 5, free middle square). Squares tick themselves from the diary:
// log a cinema trip and "A cinema trip" is done. You and your partner get the
// same card (it is picked from the month or year), so you can race.
// Nothing is stored: the card and the ticks are worked out from the logs.

import * as db from './db.js';
import * as partner from './partner.js';
import { app, esc, linkFor } from './ui.js';

const ASIA = new Set(['JP', 'KR', 'CN', 'HK', 'TW', 'IN', 'TH', 'ID', 'PH', 'VN', 'MY', 'SG']);
const NORDIC = new Set(['NO', 'SE', 'DK', 'FI', 'IS']);
const film = (e) => !db.isTv(e.w.movieId);
const year = (e) => Number(e.m?.year) || 0;
const genre = (g) => (e) => (e.m?.genres || []).includes(g);
const filmGenre = (g) => (e) => film(e) && genre(g)(e);

// Each square: id, text, and either test (one diary entry is enough) or all
// (looks at every entry in the period). {buddy} is replaced by the partner's name.
export const SQUARES = [
  { id: 'cinema', text: 'A cinema trip', test: (e) => e.w.where === 'cinema' },
  { id: 'together', text: 'Watch something with {buddy}', test: (e, c) => !!c.buddy && (e.w.with || []).some((n) => n.toLowerCase() === c.buddy.toLowerCase()) },
  { id: 'friends', text: "At a friend's place", test: (e) => e.w.where === 'friends' },
  { id: 'classic', text: 'A film from before 1970', test: (e) => film(e) && year(e) && year(e) < 1970 },
  { id: '80s', text: 'A film from the 80s', test: (e) => film(e) && year(e) >= 1980 && year(e) < 1990 },
  { id: '90s', text: 'A film from the 90s', test: (e) => film(e) && year(e) >= 1990 && year(e) < 2000 },
  { id: 'new', text: 'A film from this year', test: (e, c) => film(e) && String(year(e)) === c.year },
  { id: 'kdrama', text: 'A K-drama episode', test: (e) => !film(e) && e.m?.originalLanguage === 'ko' },
  { id: 'anime', text: 'Some anime', test: (e) => e.m?.originalLanguage === 'ja' && genre('Animation')(e) },
  { id: 'nonen', text: 'A film not in English', test: (e) => film(e) && e.m?.originalLanguage && e.m.originalLanguage !== 'en' },
  { id: 'asia', text: 'A film from Asia', test: (e) => film(e) && (e.m?.countries || []).some((x) => ASIA.has(x)) },
  { id: 'nordic', text: 'Something Nordic', test: (e) => (e.m?.countries || []).some((x) => NORDIC.has(x)) },
  { id: 'horror', text: 'A horror film', test: filmGenre('Horror') },
  { id: 'comedy', text: 'A comedy', test: filmGenre('Comedy') },
  { id: 'doc', text: 'A documentary', test: genre('Documentary') },
  { id: 'scifi', text: 'A sci-fi film', test: filmGenre('Science Fiction') },
  { id: 'animated', text: 'An animated film', test: filmGenre('Animation') },
  { id: 'romance', text: 'A romance', test: genre('Romance') },
  { id: 'thriller', text: 'A thriller', test: filmGenre('Thriller') },
  { id: 'crime', text: 'A crime story', test: genre('Crime') },
  { id: 'fantasy', text: 'A fantasy film', test: filmGenre('Fantasy') },
  { id: 'long', text: 'A film over 2½ hours', test: (e) => film(e) && (e.m?.runtime || 0) >= 150 },
  { id: 'short', text: 'A film under 90 minutes', test: (e) => film(e) && e.m?.runtime > 0 && e.m.runtime < 90 },
  { id: 'franchise', text: 'A film in a franchise', test: (e) => film(e) && !!e.m?.collection },
  { id: 'rewatch', text: 'A rewatch', test: (e) => e.rewatch },
  { id: 'ten', text: 'Rate something 10/10', test: (e) => e.w.rating === 5 },
  { id: 'low', text: 'Rate something 4/10 or lower', test: (e) => e.w.rating && e.w.rating <= 2 },
  { id: 'pilot', text: 'Start a new show', test: (e) => !film(e) && Number(e.w.season) === 1 && db.parseRanges(e.w.eps).includes(1) },
  { id: 'binge', text: '5 episodes in one day', all: (es) => { const n = new Map(); for (const e of es) if (!film(e)) n.set(e.w.date, (n.get(e.w.date) || 0) + db.rangeSize(e.w.eps)); return es.find((e) => !film(e) && n.get(e.w.date) >= 5) || null; } },
  { id: 'double', text: 'Two films in one day', all: (es) => { const n = new Map(); for (const e of es) if (film(e)) n.set(e.w.date, (n.get(e.w.date) || 0) + 1); return es.find((e) => film(e) && n.get(e.w.date) >= 2) || null; } },
  { id: 'weekend', text: 'Films on Saturday and Sunday of one weekend', all: (es) => {
    const days = new Set(es.filter(film).map((e) => e.w.date));
    for (const d of days) { const t = new Date(`${d}T12:00`); if (t.getDay() !== 6) continue; t.setDate(t.getDate() + 1); const sun = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; if (days.has(sun)) return es.find((e) => e.w.date === d && film(e)); }
    return null;
  } },
];

// A small seeded shuffle, so a period always gets the same card everywhere.
function seeded(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

export function card(period) {
  const size = period.length === 4 ? 5 : 4;
  const rnd = seeded(`bingo:${period}`);
  const pool = [...SQUARES];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const picks = pool.slice(0, size * size - (size === 5 ? 1 : 0));
  if (size === 5) picks.splice(12, 0, { id: 'free', text: 'Free square', free: true });
  return { size, squares: picks };
}

// Ticks for one log: { squareId: entry that ticked it }. Run with db.withState for a partner.
export function ticks(period, c = {}, state = db.getState()) {
  const s = { movies: {}, library: {}, watches: [], ...state };
  const sorted = [...s.watches].sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const seenBefore = new Set(Object.entries(s.library).filter(([, e]) => e.seen).map(([k]) => k));
  const es = [];
  for (const w of sorted) {
    const rewatch = !db.isTv(w.movieId) && seenBefore.has(w.movieId);
    if (!db.isTv(w.movieId)) seenBefore.add(w.movieId);
    if ((w.date || '').startsWith(period)) es.push({ w, m: s.movies[w.movieId], rewatch });
  }
  const ctx = { year: period.slice(0, 4), ...c };
  const out = {};
  for (const sq of card(period).squares) {
    if (sq.free) { out.free = { free: true }; continue; }
    const hit = sq.all ? sq.all(es, ctx) : es.find((e) => sq.test(e, ctx));
    if (hit) out[sq.id] = hit;
  }
  return out;
}

export function lines(period, got) {
  const { size, squares } = card(period);
  const on = (r, c) => !!got[squares[r * size + c].id];
  let n = 0;
  for (let r = 0; r < size; r++) if ([...Array(size).keys()].every((c) => on(r, c))) n++;
  for (let c = 0; c < size; c++) if ([...Array(size).keys()].every((r) => on(r, c))) n++;
  if ([...Array(size).keys()].every((i) => on(i, i))) n++;
  if ([...Array(size).keys()].every((i) => on(i, size - 1 - i))) n++;
  return n;
}

const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const periodName = (p) => (p.length === 4 ? p : new Date(Number(p.slice(0, 4)), Number(p.slice(5)) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));

function both(period) {
  const mine = ticks(period, { buddy: partner.isOn() ? partner.name() : '' });
  const theirs = partner.isOn() && partner.log() ? db.withState(partner.log(), () => ticks(period, { buddy: partner.selfName() }, partner.log())) : null;
  return { mine, theirs };
}

export function homeLine() {
  const p = ym(new Date());
  const { mine, theirs } = both(p);
  const total = card(p).squares.length;
  return `${Object.keys(mine).length} of ${total}${theirs ? ` · ${partner.name()} ${Object.keys(theirs).length}` : ''} this month`;
}

export function bingoView(view, _, params) {
  const now = new Date();
  const choices = [ym(now), ym(new Date(now.getFullYear(), now.getMonth() - 1, 1)), String(now.getFullYear())];
  let period = choices.includes(params?.get('p')) || /^\d{4}(-\d{2})?$/.test(params?.get('p') || '') ? params.get('p') : choices[0];
  let open = '';
  const render = () => {
    const { size, squares } = card(period);
    const { mine, theirs } = both(period);
    const s = db.getState();
    const pn = partner.isOn() ? partner.name() : '';
    const myLines = lines(period, mine), theirLines = theirs ? lines(period, theirs) : 0;
    const title = (hit, st) => (hit?.w ? (st?.movies?.[hit.w.movieId]?.title || 'Unknown') : '');
    const sq = squares.find((x) => x.id === open);
    app.innerHTML = `<h1>Movie bingo</h1>
      <div class="filter-row" role="group" aria-label="Card">${choices.map((p, i) => `<button type="button" class="chip ${p === period ? 'sel' : ''}" data-p="${p}">${['This month', 'Last month', 'This year'][i]}</button>`).join('')}</div>
      <p class="muted small lead">${esc(periodName(period))}. Squares tick themselves from your diary. Get a full row, column or diagonal for a bingo.${pn ? ` ${esc(pn)} has the same card.` : ''}</p>
      <div class="bingo-score">
        <span><b>${Object.keys(mine).length}</b> of ${squares.length} · ${myLines ? `<b class="bingo-word">${myLines > 1 ? `${myLines} × ` : ''}BINGO!</b>` : 'no bingo yet'}</span>
        ${theirs ? `<span class="muted">${esc(pn)}: <b>${Object.keys(theirs).length}</b>${theirLines ? ` · ${theirLines > 1 ? `${theirLines} × ` : ''}bingo` : ''}</span>` : ''}
      </div>
      <div class="bingo bingo-${size}">${squares.map((x) => {
        const me = !!mine[x.id], her = !!theirs?.[x.id];
        const text = x.text.replace('{buddy}', pn || 'someone');
        return `<button type="button" class="bsq ${me ? 'on' : ''} ${x.free ? 'free' : ''} ${open === x.id ? 'open' : ''}" data-sq="${x.id}" aria-pressed="${me}"><span>${esc(text)}</span>${me && !x.free ? '<i class="bmark">✓</i>' : ''}${her && !x.free ? `<i class="bher" title="${esc(pn)} has it">${esc(pn.slice(0, 1))}</i>` : ''}</button>`;
      }).join('')}</div>
      ${sq && !sq.free ? `<p class="small bingo-detail"><b>${esc(sq.text.replace('{buddy}', pn || 'someone'))}</b>: ${mine[sq.id] ? `you, with <a href="${linkFor(mine[sq.id].w.movieId)}">${esc(title(mine[sq.id], s))}</a> on ${esc(mine[sq.id].w.date)}` : 'not yet for you'}${theirs ? ` · ${esc(pn)}: ${theirs[sq.id] ? `${esc(title(theirs[sq.id], partner.log()))}` : 'not yet'}` : ''}</p>` : '<p class="small muted">Tap a square to see what ticked it.</p>'}`;
    app.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { period = b.dataset.p; open = ''; history.replaceState(null, '', `#/bingo?p=${period}`); render(); }));
    app.querySelectorAll('[data-sq]').forEach((b) => (b.onclick = () => { open = open === b.dataset.sq ? '' : b.dataset.sq; render(); }));
  };
  view.refresh = render;
  view.partner = true;
  render();
}

