// People you keep watching, and their films you haven't seen yet.
//
// Worked out from the log: the directors and top-billed actors of everything
// you've seen. Their filmographies come from TMDB when needed and are kept in
// memory for the session.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import { app, esc, plural, poster, linkFor, errorText, keyMissingBanner, toast } from './ui.js';
import { seenGrid, bindGrid, paintGrid, isSeen, personList, major, setCollCache } from './browse.js';

const keyOf = (it) => (it.kind === 'tv' ? db.showKey(it.id) : String(it.id));
const BILLED = 6; // only the main cast counts, not cameos

// [{ id, name, role: 'acting' | 'directing', count, profilePath? }], most watched first.
export function favourites({ min = 3, role = null } = {}) {
  const s = db.getState();
  const map = new Map();
  const add = (p, r) => {
    if (p?.id == null) return;
    const k = `${r}:${p.id}`;
    const cur = map.get(k) || { id: p.id, name: p.name, role: r, count: 0 };
    cur.count++;
    map.set(k, cur);
  };
  for (const id of db.watchedIds()) {
    const m = s.movies[id];
    if (!m) continue;
    for (const d of m.directors || []) add(d, 'directing');
    for (const a of (m.cast || []).slice(0, BILLED)) add(a, 'acting');
  }
  for (const key of db.showIds()) {
    const m = s.movies[key];
    if (!m || !db.showProgress(key).started) continue;
    for (const a of (m.cast || []).slice(0, BILLED)) add(a, 'acting');
  }
  return [...map.values()].filter((p) => p.count >= min && (!role || p.role === role)).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// The same people, ordered by what the log says about you now rather than by
// a bare count: titles with a date from the last year weigh more (most of all
// the last three months), and so do titles you rated above your own average.
// Undated "seen" titles count once. Adds score, lately (titles in the last
// year), avg (your average, when 3+ are rated) and keys (the titles).
export function ranked({ min = 3, role = null, today = new Date() } = {}) {
  const s = db.getState();
  const list = favourites({ min, role });
  const last = new Map();
  for (const w of s.watches) if ((w.date || '') > (last.get(w.movieId) || '')) last.set(w.movieId, w.date);
  const rated = Object.values(s.library).map((e) => e.rating).filter(Boolean).map(db.score);
  const usual = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 0;
  const by = new Map(list.map((p) => [`${p.role}:${p.id}`, Object.assign(p, { score: 0, lately: 0, avg: null, keys: [], sum: 0, n: 0 })]));
  for (const key of new Set([...db.watchedIds(), ...db.showIds()])) {
    const m = s.movies[key];
    if (!m) continue;
    const days = last.has(key) ? (today - new Date(`${last.get(key)}T12:00`)) / 864e5 : Infinity;
    const r = db.score(s.library[key]?.rating);
    const w = Math.max(0.2, 1 + (days <= 90 ? 2 : days <= 365 ? 1 : 0) + (r ? Math.max(-0.8, Math.min(1, (r - usual) / 2)) : 0));
    const ids = new Set([...(db.isTv(key) ? [] : (m.directors || []).map((d) => `directing:${d.id}`)), ...(m.cast || []).slice(0, BILLED).map((a) => `acting:${a.id}`)]);
    for (const id of ids) {
      const p = by.get(id);
      if (!p) continue;
      p.score += w; p.keys.push(key);
      if (days <= 365) p.lately++;
      if (r) { p.sum += r; p.n++; }
    }
  }
  for (const p of list) if (p.n >= 3) p.avg = p.sum / p.n;
  return list.sort((a, b) => b.score - a.score || b.count - a.count || a.name.localeCompare(b.name));
}

// "Who's next?" at the bottom of a person page: people from your log with plenty
// of well-known titles still unticked. Someone who shares titles with this
// person comes a little earlier.
const LOOK_UP = 12, SHOW_NEXT = 4, MIN_LEFT = 5;
export async function whosNext(person, role) {
  if (!tmdb.hasKey()) return '';
  const s = db.getState();
  const all = ranked({ min: 2, role });
  const here = new Set([...person.movieCast, ...person.movieCrew, ...person.tvCast].map(keyOf));
  const list = all.filter((p) => String(p.id) !== String(person.id)).map((p) => ({ ...p, both: p.keys.filter((k) => here.has(k)) }))
    .map((p) => ({ ...p, score: p.score * (p.both.length ? 1.3 : 1) })).sort((a, b) => b.score - a.score).slice(0, LOOK_UP);
  const begun = (k) => (db.isTv(k) ? !!db.getShow(k) && db.showProgress(k).started : isSeen(k));
  const out = [];
  await Promise.all(Array.from({ length: 4 }, async (_, i) => {
    for (let j = i; j < list.length; j += 4) {
      const p = list[j];
      try {
        const d = await tmdb.person(p.id);
        const keys = ['movie', 'tv'].flatMap((k) => major(personList(d, role, k).all)).map(keyOf);
        const left = keys.filter((k) => !begun(k)).length;
        if (left >= MIN_LEFT) out.push({ ...p, photo: d.profilePath, left, total: keys.length, rank: p.score * (left / keys.length) });
      } catch { /* leave this one out */ }
    }
  }));
  const picks = out.sort((a, b) => b.rank - a.rank).slice(0, SHOW_NEXT);
  if (!picks.length) return '';
  const why = (p) => (p.lately >= 2 ? `${p.lately} titles watched in the last year` : p.avg >= 8 ? `you rate their titles ${p.avg.toFixed(1)} on average` : p.both.length ? `also in ${s.movies[p.both[0]]?.title || 'one of these'}` : `${plural(p.count, 'title')} in your log`);
  return `<section><h2>Who's next?</h2><p class="muted small">From what you watch, with plenty left to tick.</p>
    <ul class="next-people">${picks.map((p) => `<li><a href="#/person/${p.id}?r=${role}">${p.photo ? `<img src="${tmdb.img(p.photo, 'w185')}" alt="" loading="lazy">` : '<span class="no-photo"></span>'}<span><b>${esc(p.name)}</b><span class="muted small">Seen ${p.total - p.left} of ${p.total} · ${esc(why(p))}</span></span></a></li>`).join('')}</ul></section>`;
}

const recCache = new Map(); // `${role}:${id}` -> { person, unseen, total }

// Well-known films with this person that you haven't seen, most popular first.
export async function picksFor(f) {
  const k = `${f.role}:${f.id}`;
  if (recCache.has(k)) return recCache.get(k);
  const p = await tmdb.person(f.id);
  const all = major(personList(p, f.role, 'movie').all);
  setCollCache(`person:${f.id}:${f.role}`, { keys: all.map(keyOf), posterPath: p.profilePath, name: p.name });
  const out = { person: p, all, unseen: all.filter((x) => !isSeen(keyOf(x)) && x.votes >= 50).sort((a, b) => b.votes - a.votes) };
  recCache.set(k, out);
  return out;
}

// For Home: the first few people with something left to see. Calls back when loaded.
let homeRows = null, homeFor = '', homeLoading = false;
export function homePicks(onReady, n = 2) {
  const favs = ranked().slice(0, 6);
  const sig = favs.map((f) => `${f.role}:${f.id}`).join(',');
  if (homeRows && homeFor === sig) return homeRows.map((r) => ({ ...r, f: favs.find((f) => f.role === r.f.role && f.id === r.f.id) || r.f, unseen: r.unseen.filter((x) => !isSeen(keyOf(x)) && !db.isHidden(keyOf(x))) })).filter((r) => r.unseen.length);
  if (!homeLoading && favs.length && tmdb.hasKey()) {
    homeLoading = true;
    (async () => {
      const rows = [];
      for (const f of favs) {
        try { const r = await picksFor(f); if (r.unseen.length) rows.push({ f, unseen: r.unseen }); } catch { break; }
        if (rows.length >= n) break;
      }
      homeRows = rows; homeFor = sig; homeLoading = false;
      onReady();
    })();
  }
  return homeRows;
}

// ✕ on a suggestion: hide it for half a year, so the next one moves up.
export function bindHide(root, view, after) {
  const handler = (e) => {
    if (view.dead) { root.removeEventListener('click', handler); return; }
    const b = e.target.closest('[data-hide]');
    if (!b) return;
    e.preventDefault();
    const key = b.dataset.hide;
    const title = db.getMovie(key)?.title || b.closest('li, .mini-wrap')?.querySelector('.cell-title')?.textContent || 'That one';
    db.hideSuggestion(key, true);
    toast(`${title} hidden for now`, () => { db.hideSuggestion(key, false); if (!view.dead) after?.(); });
    after?.();
  };
  root.addEventListener('click', handler);
}

const roleWord = (f) => (f.role === 'directing' ? 'directed by' : 'with');

export function homeSection(rows) {
  if (!rows?.length) return '';
  return `<section class="picks">
    <div class="section-head"><h2>Picked for you</h2><a href="#/foryou">More</a></div>
    ${rows.map(({ f, unseen }) => `<p class="small pick-why">Because you've seen ${plural(f.count, 'film')} ${roleWord(f)} <a href="#/person/${f.id}?r=${f.role}&k=movie">${esc(f.name)}</a></p>
      <div class="row-scroll">${unseen.slice(0, 10).map((x) => `<span class="mini-wrap"><a class="mini" href="${linkFor(keyOf(x))}">${poster(x.posterPath, x.title)}<span class="mini-meta"><span class="cell-title">${esc(x.title)}</span><span class="muted">${esc(x.year)}</span></span></a><button type="button" class="hide-btn" data-hide="${esc(keyOf(x))}" aria-label="Not for me: hide ${esc(x.title)} for now" title="Not now">✕</button></span>`).join('')}</div>`).join('')}
  </section>`;
}

// ---- Picked for you page -----------------------------------------------------------

export function forYouView(view) {
  const favs = ranked().slice(0, 12);
  const loaded = new Map(); // k -> { unseen } or { error }
  let items = [];
  const render = () => {
    items = [];
    const blocks = favs.map((f) => {
      const k = `${f.role}:${f.id}`;
      const r = loaded.get(k);
      const head = `<div class="section-head"><h2><a href="#/person/${f.id}?r=${f.role}&k=movie">${esc(f.name)}</a></h2><span class="muted small">${plural(f.count, 'film')} seen · ${f.role === 'directing' ? 'director' : 'actor'}</span></div>`;
      if (!r) return `<section>${head}<p class="muted small">Loading…</p></section>`;
      if (r.error) return `<section>${head}${errorText(r.error)}</section>`;
      const left = r.unseen.filter((x) => !isSeen(keyOf(x)) && !db.isHidden(keyOf(x)));
      items.push(...left.slice(0, 12));
      return `<section>${head}${left.length ? seenGrid(left.slice(0, 12), { dismiss: true }) : '<p class="muted small">You have seen all their well-known films. 🎉</p>'}
        <p class="small"><a href="#/person/${f.id}?r=${f.role}&k=movie">Full filmography and progress →</a></p></section>`;
    });
    app.innerHTML = `<h1>Picked for you</h1>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <p class="muted small lead">Well-known films from the actors and directors you watch most. Tap <b>Seen</b> if you've already watched one.</p>
      ${favs.length ? blocks.join('') : '<section class="empty-hero"><p>Once you have seen three or more films with the same actor or director, picks show up here.</p></section>'}`;
  };
  bindGrid(app, () => items, view);
  bindHide(app, view, () => render());
  view.refresh = () => { if (app.querySelector('.seen-grid')) paintGrid(app, items); };
  render();
  if (!tmdb.hasKey()) return;
  (async () => {
    for (const f of favs) {
      try { loaded.set(`${f.role}:${f.id}`, await picksFor(f)); } catch (e) { loaded.set(`${f.role}:${f.id}`, { error: e }); }
      if (view.dead) return;
      render();
    }
  })();
}
