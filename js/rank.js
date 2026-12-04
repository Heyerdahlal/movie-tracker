// Head to head: the app shows two titles you've seen and you pick the one you
// liked more. Over time that builds a ranked list that is finer than ratings.
//
// Each pick is stored in your log (state.duels, one record per pair, see
// db.js). The ranking is worked out from all picks with an Elo score: every
// title starts from its rating (8/10 starts higher than 6/10), and each pick
// moves the two scores toward the result. Nothing else is stored, so the list
// is the same on every device.

import * as db from './db.js';
import { app, esc, plural, linkFor, poster, stars, fmtScore, toast } from './ui.js';

const START = 1500;
const opts = { kind: 'movie', focus: 'all' };
const skipped = new Set(); // pairs skipped this session

const startScore = (key, s) => { const r = db.score(s.library[key]?.rating); return START + (r ? (r - 6) * 40 : 0); };
const livePicks = () => Object.values(db.getState().duels || {}).filter((d) => d && d.w && d.a && d.b);
export const pickCount = () => livePicks().length;

let memo = null;
// key -> { elo, wins, losses, n }
export function table() {
  const s = db.getState();
  const picks = livePicks();
  const sig = `${picks.length}|${picks.reduce((m, d) => (d.updatedAt > m ? d.updatedAt : m), '')}`;
  if (memo && memo.sig === sig && memo.lib === s.library) return memo.t;
  const t = new Map();
  const get = (k) => { if (!t.has(k)) t.set(k, { elo: startScore(k, s), wins: 0, losses: 0, n: 0 }); return t.get(k); };
  const ordered = picks.sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''));
  for (const d of ordered) { const w = get(d.w), l = get(d.w === d.a ? d.b : d.a); w.wins++; l.losses++; w.n++; l.n++; }
  // A few passes with a shrinking step, so the order picks were made in matters less.
  for (const k of [24, 12, 6, 3]) {
    for (const d of ordered) {
      const w = get(d.w), l = get(d.w === d.a ? d.b : d.a);
      const exp = 1 / (1 + 10 ** ((l.elo - w.elo) / 400));
      w.elo += k * (1 - exp);
      l.elo -= k * (1 - exp);
    }
  }
  memo = { sig, lib: s.library, t };
  return t;
}

function pool() {
  const s = db.getState();
  const year = String(new Date().getFullYear());
  let keys = opts.kind === 'tv'
    ? [...db.showIds()].filter((k) => db.showProgress(k).episodesSeen > 0)
    : [...db.watchedIds()];
  keys = keys.filter((k) => s.movies[k]?.title);
  if (opts.focus === 'fav') keys = keys.filter((k) => (db.score(s.library[k]?.rating) || 0) >= 8);
  if (opts.focus === 'year') { const y = new Set(s.watches.filter((w) => (w.date || '').startsWith(year)).map((w) => w.movieId)); keys = keys.filter((k) => y.has(k)); }
  return keys;
}

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// The least-compared title, against one with a similar score it hasn't met.
export function nextPair(keys = pool()) {
  if (keys.length < 2) return null;
  const t = table();
  const done = new Set(livePicks().map((d) => db.duelId(d.a, d.b)));
  const n = (k) => t.get(k)?.n || 0;
  const elo = (k) => t.get(k)?.elo ?? startScore(k, db.getState());
  const firsts = shuffle([...keys]).sort((a, b) => n(a) - n(b)).slice(0, 25);
  for (const a of shuffle(firsts)) {
    const near = keys.filter((b) => b !== a && !done.has(db.duelId(a, b)) && !skipped.has(db.duelId(a, b)))
      .sort((x, y) => Math.abs(elo(x) - elo(a)) - Math.abs(elo(y) - elo(a))).slice(0, 10);
    if (near.length) return [a, near[Math.floor(Math.random() * near.length)]];
  }
  return null;
}

export function ranked(keys = pool(), min = 1) {
  const t = table();
  return keys.filter((k) => (t.get(k)?.n || 0) >= min).sort((a, b) => t.get(b).elo - t.get(a).elo);
}

export function homeLine() {
  const n = pickCount();
  return n ? `${plural(n, 'pick')} so far · keep going` : 'Pick the better of two films';
}

// ---- Page ----------------------------------------------------------------------

const FOCUS = { all: 'Everything', fav: 'Rated 8+', year: 'Watched this year' };
const KINDS = { movie: 'Films', tv: 'Shows' };

export function rankView(view, tab) {
  tab = tab === 'top' ? 'top' : 'pick';
  let pair = null;
  const history = [];
  let showAll = false;

  const card = (k, side) => {
    const m = db.getState().movies[k] || { title: 'Unknown' };
    const r = db.score(db.getEntry(k)?.rating);
    return `<button type="button" class="duel-card" data-win="${esc(k)}" aria-label="${esc(m.title)} was better">
      ${poster(m.posterPath, m.title, 'w342', 'poster')}
      <span class="duel-title"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year || '')}</span></span>
      <span class="small">${r ? stars(r, { size: 'sm' }) : '<span class="muted">Not rated</span>'}</span>
    </button>`;
  };

  const render = () => {
    if (view.dead) return;
    const keys = pool();
    const chip = (attr, k, v, on) => `<button type="button" class="chip ${on ? 'sel' : ''}" data-${attr}="${k}" aria-pressed="${on}">${v}</button>`;
    const filters = `<div class="filter-row" role="group" aria-label="What to rank">${Object.entries(KINDS).map(([k, v]) => chip('rkind', k, v, opts.kind === k)).join('')}<span class="sep"></span>${Object.entries(FOCUS).map(([k, v]) => chip('rfocus', k, v, opts.focus === k)).join('')}</div>`;
    const tabs = `<div class="tabs" role="tablist"><a role="tab" href="#/rank" class="${tab === 'pick' ? 'sel' : ''}" aria-selected="${tab === 'pick'}">Pick</a><a role="tab" href="#/rank/top" class="${tab === 'top' ? 'sel' : ''}" aria-selected="${tab === 'top'}">Your ranking</a></div>`;
    const list = ranked(keys);
    let body;
    if (tab === 'pick') {
      if (pair && !(keys.includes(pair[0]) && keys.includes(pair[1]))) pair = null;
      if (!pair) pair = nextPair(keys);
      body = pair ? `<p class="center duel-q">Which did you like more?</p>
        <div class="duel">${card(pair[0], 'a')}<span class="duel-vs" aria-hidden="true">vs</span>${card(pair[1], 'b')}</div>
        <div class="row center-row"><button type="button" class="btn" id="duelSkip">Can't decide, skip</button>${history.length ? '<button type="button" class="btn" id="duelUndo">Undo last pick</button>' : ''}</div>
        <p class="muted small center">${plural(pickCount(), 'pick')} in total · ${plural(list.length, 'title')} ranked here. <a href="#/rank/top">See your ranking</a></p>
        <p class="muted small center kbd-hint">On a keyboard: ← and → pick.</p>`
        : `<section class="empty-hero"><p>${keys.length < 2 ? `You need at least two ${opts.kind === 'tv' ? 'shows' : 'films'} here to compare.` : "You've compared every pair here. Try another filter."}</p></section>`;
    } else {
      const sure = ranked(keys, 3);
      const unsure = list.filter((k) => !sure.includes(k));
      const t = table();
      const rows = (arr, start = 0) => arr.map((k, i) => {
        const m = db.getState().movies[k] || { title: 'Unknown' };
        const x = t.get(k);
        const r = db.score(db.getEntry(k)?.rating);
        return `<li><a class="rank-row" href="${linkFor(k)}"><span class="rank-n">${start + i + 1}</span>${poster(m.posterPath, m.title, 'w92', 'poster thumb')}<span class="rank-t"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year || '')}</span><span class="muted small">${x.wins}–${x.losses}${r ? ` · rated ${fmtScore(r)}` : ''}</span></span></a></li>`;
      }).join('');
      const shown = showAll ? sure : sure.slice(0, 100);
      body = sure.length ? `<p class="muted small">Titles you've picked between at least three times, best first. ${unsure.length ? `${plural(unsure.length, 'more title')} need a few more picks.` : ''}</p>
        <ol class="rank-list">${rows(shown)}</ol>
        ${sure.length > shown.length ? `<p class="center"><button type="button" class="btn" id="rankAll">Show all ${sure.length}</button></p>` : ''}`
        : `<section class="empty-hero"><p>Your ranking appears after a few picks. Each title needs three. <a href="#/rank">Start picking</a></p></section>`;
    }
    app.innerHTML = `<h1>Head to head</h1>${tabs}${filters}${body}`;
    app.querySelectorAll('[data-rkind]').forEach((b) => (b.onclick = () => { opts.kind = b.dataset.rkind; pair = null; render(); }));
    app.querySelectorAll('[data-rfocus]').forEach((b) => (b.onclick = () => { opts.focus = b.dataset.rfocus; pair = null; render(); }));
    app.querySelectorAll('[data-win]').forEach((b) => (b.onclick = () => choose(b.dataset.win)));
    const skip = app.querySelector('#duelSkip');
    if (skip) skip.onclick = () => { skipped.add(db.duelId(pair[0], pair[1])); pair = null; render(); };
    const undo = app.querySelector('#duelUndo');
    if (undo) undo.onclick = undoLast;
    const all = app.querySelector('#rankAll');
    if (all) all.onclick = () => { showAll = true; render(); };
  };

  const choose = (winner) => {
    if (!pair) return;
    const [a, b] = pair;
    pair = null;
    const prev = db.setDuel(a, b, winner);
    history.push({ a, b, prev });
    const n = pickCount();
    if (n % 25 === 0) toast(`${plural(n, 'pick')}! Your ranking is getting sharper.`);
  };
  const undoLast = () => {
    const h = history.pop();
    if (!h) return;
    pair = [h.a, h.b];
    db.clearDuel(h.a, h.b, h.prev);
  };
  const keys = (e) => {
    if (view.dead) { document.removeEventListener('keydown', keys); return; }
    if (tab !== 'pick' || !pair || e.target.closest?.('input,textarea,select') || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); choose(pair[0]); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); choose(pair[1]); }
  };
  document.addEventListener('keydown', keys);
  view.refresh = render;
  render();
}
