// Recommended for you, and the upcoming releases calendar.
//
// Recommendations start from what you rated highest (8/10 and up), ask TMDB
// what people who loved those also loved, and rank a title higher the more of
// your favourites point to it and the higher you rated them. Anything you have
// seen, started or put on your watchlist is left out.
//
// The calendar lists films on the way from the directors and actors you watch
// most, the next films in franchises you've seen, and new seasons of your
// shows (the same dates as the season alerts, in one place).

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as people from './people.js';
import * as alerts from './alerts.js';
import { app, esc, plural, poster, linkFor, fmtDate, todayStr, toast, errorText, keyMissingBanner, ensureShow } from './ui.js';
import { bindGrid, paintGrid } from './browse.js';

export const keyOf = (it) => (it.kind === 'tv' ? db.showKey(it.id) : String(it.id));

// Seen a movie, or started a show.
export function hasSeen(key) {
  if (db.isTv(key)) return db.showIds().has(key) || !!db.getEntry(key)?.dropped;
  return db.isWatched(key);
}

// ---- Shared poster grid with a reason line and a watchlist button ---------------

function cell(it, why, dismiss) {
  const key = keyOf(it);
  const seen = hasSeen(key);
  const wl = !!db.getEntry(key)?.watchlist;
  return `<li class="seen-cell pick-cell ${seen ? 'is-seen' : ''}" data-key="${esc(key)}">
    <a href="${linkFor(key)}" title="${esc(it.title)} ${esc(it.year)}">${poster(it.posterPath, it.title)}</a>
    ${dismiss ? `<button type="button" class="hide-btn" data-hide="${esc(key)}" aria-label="Not for me: show another instead of ${esc(it.title)}" title="Not now, show me another">✕</button>` : ''}
    ${it.releaseDate && it.releaseDate > todayStr() || it.season ? '' : `<button type="button" class="seen-btn ${seen ? 'on' : ''}" data-seen="${esc(key)}" aria-pressed="${seen}" aria-label="${esc(it.title)}: ${seen ? 'seen' : 'mark as seen'}">${seen ? '✓ Seen' : 'Seen'}</button>`}
    <span class="cell-meta small"><span class="cell-title">${esc(it.title)}</span><span class="muted">${esc(it.year || '')}${it.kind === 'tv' ? ' · Show' : ''}</span>${why ? `<span class="why">${why}</span>` : ''}</span>
    <button type="button" class="chip wl-chip ${wl ? 'on' : ''}" data-wl="${esc(key)}" aria-pressed="${wl}">${wl ? '✓ Watchlist' : '+ Watchlist'}</button>
  </li>`;
}

export function pickGrid(rows, { dismiss = false } = {}) {
  return `<ul class="grid seen-grid pick-grid">${rows.map((r) => cell(r.it, r.why, dismiss)).join('')}</ul>`;
}

// Tapping Seen uses the same handler as Catch up; this adds the watchlist chip.
export function bindPickGrid(root, getItems, view) {
  bindGrid(root, getItems, view);
  const handler = async (e) => {
    if (view.dead) { root.removeEventListener('click', handler); return; }
    const b = e.target.closest('[data-wl]');
    if (!b) return;
    e.preventDefault();
    const it = getItems().find((x) => keyOf(x) === b.dataset.wl);
    if (!it) return;
    const key = keyOf(it);
    const on = !db.getEntry(key)?.watchlist;
    b.disabled = true;
    try {
      if (it.kind === 'tv') await ensureShow(it.id); else db.saveMovieLite(it);
      db.setWatchlist(key, on);
      toast(on ? `${it.title} is on your watchlist · ${plural(db.counts().watchlist, 'title')}` : `${it.title} taken off your watchlist`, () => db.setWatchlist(key, !on));
    } catch { toast("Couldn't reach TMDB to save that"); }
    b.disabled = false;
    paintPicks(root, getItems());
  };
  root.addEventListener('click', handler);
}

export function paintPicks(root, items) {
  paintGrid(root, items);
  root.querySelectorAll('[data-wl]').forEach((b) => {
    const on = !!db.getEntry(b.dataset.wl)?.watchlist;
    b.classList.toggle('on', on);
    b.textContent = on ? '✓ Watchlist' : '+ Watchlist';
    b.setAttribute('aria-pressed', on);
  });
  root.querySelectorAll('.pick-cell').forEach((li) => li.classList.toggle('is-seen', hasSeen(li.dataset.key)));
}

// ---- Recommendations --------------------------------------------------------------

const SEEDS = 30;

// TMDB's "people who loved this also loved" leans old when your favourites
// include classics, so older films count for less unless you ask for them.
// Nothing is left out: a much-loved classic still makes the list.
export function eraWeight(year) {
  const y = Number(year) || 0;
  if (!y || y >= 2000) return 1;
  if (y >= 1990) return 0.8;
  if (y >= 1980) return 0.6;
  return 0.4;
}

export const ERAS = {
  any: { label: 'Any era', test: () => true, weight: true },
  new: { label: '2010 and newer', test: (it) => Number(it.year) >= 2010 },
  mid: { label: '1990 to 2009', test: (it) => Number(it.year) >= 1990 && Number(it.year) < 2010 },
  old: { label: 'Before 1990', test: (it) => Number(it.year) > 0 && Number(it.year) < 1990 },
};

// Your favourites: rated 8/10 or more, best and most recent first.
export function seeds() {
  const s = db.getState();
  const last = new Map();
  for (const w of s.watches) if ((w.date || '') > (last.get(w.movieId) || '')) last.set(w.movieId, w.date);
  let min = 4; // stored on the five-point scale: 4 = 8/10
  const pick = () => Object.entries(s.library)
    .filter(([k, e]) => e.rating >= min && s.movies[k] && hasSeen(k))
    .map(([k, e]) => ({ key: k, title: s.movies[k].title, score: db.score(e.rating), at: last.get(k) || e.updatedAt || '' }))
    .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at));
  let out = pick();
  if (out.length < 5) { min = 3.5; out = pick(); }
  // Keep room for shows (anime, K-dramas) so films don't crowd them out.
  const shows = out.filter((x) => db.isTv(x.key)).slice(0, 10);
  const films = out.filter((x) => !db.isTv(x.key)).slice(0, SEEDS - shows.length);
  return [...films, ...shows].sort((a, b) => b.score - a.score || b.at.localeCompare(a.at));
}

let recMemo = null; // { sig, loaded: Map(seedKey -> items) }

// keep: titles on screen right now. One you've just marked Seen stays put (so a
// mistap is easy to undo); one you put on your watchlist goes straight away.
function rank(seedList, loaded, era = 'any', keep = new Set()) {
  const byKey = new Map();
  for (const sd of seedList) {
    const list = loaded.get(sd.key);
    if (!list?.length) continue;
    const w = Math.max(1, sd.score - 6);
    list.forEach((it, i) => {
      const key = keyOf(it);
      const cur = byKey.get(key) || { it, points: 0, from: [] };
      cur.points += w * (1 - i / 30);
      cur.from.push(sd);
      byKey.set(key, cur);
    });
  }
  return [...byKey.entries()]
    .filter(([key, r]) => (keep.has(key) || !hasSeen(key)) && !db.getEntry(key)?.watchlist && !db.isHidden(key) && r.it.votes >= 20 && ERAS[era].test(r.it))
    .map(([, r]) => ({ ...r, points: r.points * (1 + Math.min(r.it.voteAvg || 0, 9) / 20) * (ERAS[era].weight ? eraWeight(r.it.year) : 1) }))
    .sort((a, b) => b.points - a.points);
}

const FILTERS = {
  all: { label: 'All', test: () => true },
  movie: { label: 'Films', test: (it) => it.kind === 'movie' },
  tv: { label: 'Shows', test: (it) => it.kind === 'tv' },
  anime: { label: 'Anime', test: (it) => it.originalLanguage === 'ja' && it.genres.includes('Animation') },
  ko: { label: 'Korean', test: (it) => it.originalLanguage === 'ko' },
  other: { label: 'Not in English', test: (it) => it.originalLanguage && it.originalLanguage !== 'en' },
};

const whyLine = (from) => {
  const names = from.slice().sort((a, b) => b.score - a.score).slice(0, 2).map((s) => esc(s.title));
  const more = from.length > 2 ? ` +${from.length - 2}` : '';
  return `Because you loved ${names.join(' and ')}${more}`;
};

// How many suggestions one batch shows. "Show me others" moves on to the next batch.
const BATCH = 60;

export function recsView(view, _, params) {
  let filter = FILTERS[params?.get('f')] ? params.get('f') : 'all';
  let era = ERAS[params?.get('e')] ? params.get('e') : 'any';
  const url = () => { const q = new URLSearchParams(); if (filter !== 'all') q.set('f', filter); if (era !== 'any') q.set('e', era); return `#/recs${q.toString() ? `?${q}` : ''}`; };
  const seedList = seeds();
  const sig = seedList.map((s) => s.key).join(',');
  // passed: suggestions from earlier batches, skipped until you've been through them all.
  // Kept until the app is reloaded, so going into a title and back keeps your batch.
  if (!recMemo || recMemo.sig !== sig) recMemo = { sig, loaded: new Map(), failed: null, passed: new Set() };
  const { loaded, passed } = recMemo;
  let items = [];
  let pool = [];

  const render = () => {
    const ranked = rank(seedList, loaded, era, new Set(items.map(keyOf)));
    const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, ranked.filter((r) => f.test(r.it)).length]));
    pool = ranked.filter((r) => FILTERS[filter].test(r.it));
    const fresh = pool.filter((r) => !passed.has(keyOf(r.it)));
    const shown = fresh.slice(0, BATCH);
    const after = fresh.length - shown.length;
    const batchNo = Math.floor((pool.length - fresh.length) / BATCH) + 1;
    items = shown.map((r) => r.it);
    const pending = seedList.length - loaded.size;
    app.innerHTML = `<h1>Recommended for you</h1>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <p class="muted small lead">Picked from what people who loved your favourites also loved. ${seedList.length ? `Based on your ${plural(seedList.length, 'top-rated title')}.` : ''} Anything you've seen or put on your watchlist is left out, and adding one to your watchlist takes it off this list.</p>
      ${!seedList.length ? `<section class="empty-hero"><p>Rate a few films or shows 8/10 or higher and recommendations show up here.</p></section>` : `
      <div class="filter-row wrap" role="group" aria-label="Show">
        ${Object.entries(FILTERS).map(([k, f]) => `<button type="button" class="chip ${k === filter ? 'sel' : ''}" data-f="${k}" ${counts[k] || k === filter ? '' : 'disabled'}>${f.label}${loaded.size ? ` ${counts[k]}` : ''}</button>`).join('')}
      </div>
      <div class="filter-row wrap" role="group" aria-label="Era">
        ${Object.entries(ERAS).map(([k, e]) => `<button type="button" class="chip ${k === era ? 'sel' : ''}" data-e="${k}">${e.label}</button>`).join('')}
      </div>
      ${pending > 0 && !recMemo.failed ? `<p class="muted small">Looking at your favourites… ${loaded.size} of ${seedList.length}</p>` : ''}
      ${recMemo.failed ? errorText(recMemo.failed) : ''}
      ${shown.length ? `<div class="recs-batch"><p class="muted small">${pool.length > BATCH ? `Batch ${batchNo} · ` : ''}${plural(shown.length, 'suggestion')}${after ? `, ${after} more after these` : ''}. Not feeling one? Press ✕ and another takes its place. It stays away for half a year.</p>${refreshBtn()}</div>
      ${pickGrid(shown.map((r) => ({ it: r.it, why: whyLine(r.from) })), { dismiss: true })}
      <p class="recs-more">${refreshBtn()}</p>` : loaded.size && !pending ? '<section class="empty-hero"><p>Nothing new here. Try another filter, or rate more favourites.</p></section>' : ''}
      ${seedList.length ? `<details class="small seeds"><summary>Your favourites these come from</summary><p>${seedList.map((s) => `<a href="${linkFor(s.key)}">${esc(s.title)}</a> ${s.score}`).join(' · ')}</p></details>` : ''}`}`;
    app.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => {
      items.forEach((it) => passed.add(keyOf(it)));
      const restart = !pool.some((r) => !passed.has(keyOf(r.it)));
      if (restart) pool.forEach((r) => passed.delete(keyOf(r.it)));
      items = [];
      render();
      window.scrollTo(0, 0);
      if (restart) toast("That's every suggestion. Back to the top picks.");
    }));
    app.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
      filter = b.dataset.f;
      items = [];
      history.replaceState(null, '', url());
      render();
    }));
    app.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => {
      era = b.dataset.e;
      items = [];
      history.replaceState(null, '', url());
      render();
    }));
    app.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = (e) => {
      e.preventDefault();
      const key = b.dataset.hide;
      const it = items.find((x) => keyOf(x) === key);
      db.hideSuggestion(key, true);
      toast(`${it?.title || 'That one'} hidden for now`, () => { db.hideSuggestion(key, false); if (!view.dead) render(); });
      render();
    }));
  };
  // A new batch: what's on screen now is set aside and the next ones come up.
  // Once you've been through them all it starts again from the top picks.
  const refreshBtn = () => {
    if (pool.length <= items.length) return '';
    const onScreen = new Set(items.map(keyOf));
    const others = pool.some((r) => !passed.has(keyOf(r.it)) && !onScreen.has(keyOf(r.it)));
    return `<button type="button" class="chip refresh-chip" data-more>↻ ${others ? 'Show me others' : 'Start over'}</button>`;
  };

  bindPickGrid(app, () => items, view);
  // Any change (watchlist, Seen, sync) redraws, so a title you put on your
  // watchlist leaves the list at once and the next one takes its place.
  view.refresh = render;
  render();
  if (!tmdb.hasKey()) return;
  (async () => {
    const todo = seedList.filter((s) => !loaded.has(s.key));
    let i = 0, last = Date.now();
    const worker = async () => {
      while (i < todo.length && !view.dead) {
        const sd = todo[i++];
        try { loaded.set(sd.key, await tmdb.recommendations(sd.key)); }
        catch (e) { loaded.set(sd.key, []); if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') { recMemo.failed = e; return; } }
        if (Date.now() - last > 400) { last = Date.now(); if (!view.dead) render(); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!view.dead) render();
  })();
}

// ---- Upcoming releases ---------------------------------------------------------------

const CAL_KEY = 'calendar';
const CAL_PEOPLE = 30;
const CAL_FRANCHISES = 40;
const TOP_BILLED = 4; // an actor's film counts if they're among the first five names

// Franchises you've seen at least one film of, most-seen first, plus ones you track.
function franchises() {
  const s = db.getState();
  const count = new Map();
  for (const id of db.watchedIds()) {
    const c = s.movies[id]?.collection;
    if (c?.id) count.set(String(c.id), { id: c.id, name: c.name, n: (count.get(String(c.id))?.n || 0) + 1 });
  }
  for (const t of db.trackedCollections()) if (t.type === 'franchise' && !count.has(String(t.ref))) count.set(String(t.ref), { id: t.ref, name: t.name, n: 99 });
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, CAL_FRANCHISES);
}

function calSources() {
  return { people: people.favourites({ min: 3 }).slice(0, CAL_PEOPLE), franchises: franchises() };
}

function loadCal() { try { return JSON.parse(localStorage.getItem(CAL_KEY) || 'null'); } catch { return null; } }

let calRunning = null;

// Asks TMDB about every source. Kept for a day on this device.
async function buildCalendar(onProgress) {
  const src = calSources();
  const today = todayStr();
  const found = new Map(); // key -> { it, why: [] }
  const add = (it, why) => {
    if (!it.releaseDate || it.releaseDate <= today) {
      // No date yet: only keep titles TMDB says are being made, not old gaps in the data.
      if (it.releaseDate || it.votes > 0) return;
    }
    const key = keyOf(it);
    const cur = found.get(key) || { it, why: [] };
    if (!cur.why.includes(why)) cur.why.push(why);
    found.set(key, cur);
  };
  const total = src.people.length + src.franchises.length;
  let done = 0;
  const jobs = [
    ...src.people.map((f) => async () => {
      const p = await tmdb.person(f.id);
      if (f.role === 'directing') p.movieCrew.filter((c) => c.job === 'Director').forEach((c) => add(c, `Directed by ${p.name}`));
      else p.movieCast.filter((c) => c.order == null || c.order <= TOP_BILLED).forEach((c) => add(c, `With ${p.name}`));
    }),
    ...src.franchises.map((fr) => async () => {
      const c = await tmdb.collection(fr.id);
      c.parts.forEach((x) => add(x, `Next in ${c.name}`));
    }),
  ];
  let i = 0, fatal = null;
  const worker = async () => {
    while (i < jobs.length && !fatal) {
      const job = jobs[i++];
      try { await job(); } catch (e) { if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') fatal = e; }
      done++;
      onProgress?.(done, total);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (fatal) throw fatal;
  const items = [...found.values()].map(({ it, why }) => ({ it: { kind: it.kind, id: it.id, title: it.title, originalTitle: it.originalTitle, year: it.year, releaseDate: it.releaseDate, posterPath: it.posterPath, originalLanguage: it.originalLanguage, genres: it.genres, votes: it.votes, popularity: it.popularity }, why }));
  const out = { at: Date.now(), day: today, sig: JSON.stringify(src.people.map((p) => p.id).concat(src.franchises.map((f) => f.id))), items };
  try { localStorage.setItem(CAL_KEY, JSON.stringify(out)); } catch {}
  return out;
}

export function calendar({ force = false, onProgress } = {}) {
  const hit = loadCal();
  if (!force && hit && hit.day === todayStr() && hit.sig === JSON.stringify(Object.values(calSources()).flat().map((x) => x.id))) return Promise.resolve(hit);
  if (!calRunning) calRunning = buildCalendar(onProgress).finally(() => { calRunning = null; });
  return calRunning;
}

const CAL_FILTERS = { all: 'Everything', movie: 'Films', tv: 'New seasons', wl: 'On my watchlist' };
const monthName = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

export function calendarView(view, _, params) {
  let filter = CAL_FILTERS[params?.get('f')] ? params.get('f') : 'all';
  let data = loadCal();
  let progress = null, failed = null;
  let items = [];

  const seasonRows = () => alerts.upcoming(200).map((x) => ({
    it: { kind: 'tv', id: Number(db.tmdbIdOf(x.key)), title: x.show.title, year: x.show.year, posterPath: x.show.posterPath, releaseDate: x.date, genres: x.show.genres || [], season: true },
    why: [x.premiere ? `Season ${x.season} starts` : `Season ${x.season}, episode ${x.episode}`],
  }));

  const render = () => {
    const today = todayStr();
    const films = (data?.items || []).filter((r) => (!r.it.releaseDate || r.it.releaseDate > today) && !hasSeen(keyOf(r.it)));
    const all = [...films, ...seasonRows()];
    const test = { all: () => true, movie: (r) => !r.it.season, tv: (r) => r.it.season, wl: (r) => !!db.getEntry(keyOf(r.it))?.watchlist }[filter];
    const rows = all.filter(test);
    const dated = rows.filter((r) => r.it.releaseDate).sort((a, b) => a.it.releaseDate.localeCompare(b.it.releaseDate) || (b.it.popularity || 0) - (a.it.popularity || 0));
    const tba = rows.filter((r) => !r.it.releaseDate).sort((a, b) => (b.it.popularity || 0) - (a.it.popularity || 0)).slice(0, 24);
    const months = new Map();
    for (const r of dated) {
      const ym = r.it.releaseDate.slice(0, 7);
      if (!months.has(ym)) months.set(ym, []);
      months.get(ym).push(r);
    }
    items = rows.map((r) => r.it);
    const counts = { all: all.length, movie: films.length, tv: all.length - films.length, wl: all.filter((r) => db.getEntry(keyOf(r.it))?.watchlist).length };
    const why = (r) => `${r.it.releaseDate ? `<b>${fmtDate(r.it.releaseDate)}</b> · ` : ''}${esc(r.why[0])}${r.why.length > 1 ? ` +${r.why.length - 1}` : ''}`;
    app.innerHTML = `<h1>Coming soon</h1>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <p class="muted small lead">New films from the directors and actors you watch most, the next films in franchises you've seen, and new seasons of your shows. Dates are the first release anywhere.</p>
      <div class="filter-row wrap" role="group" aria-label="Show">
        ${Object.entries(CAL_FILTERS).map(([k, label]) => `<button type="button" class="chip ${k === filter ? 'sel' : ''}" data-f="${k}">${label} ${counts[k]}</button>`).join('')}
      </div>
      ${progress ? `<p class="muted small">Checking your directors, actors and franchises… ${progress[0]} of ${progress[1]}</p>` : ''}
      ${failed ? errorText(failed) : ''}
      ${[...months].map(([ym, list]) => `<section class="cal-month"><h2>${esc(monthName(ym))} <span class="count">${list.length}</span></h2>${pickGrid(list.map((r) => ({ it: r.it, why: why(r) })))}</section>`).join('')}
      ${tba.length ? `<section class="cal-month"><h2>Date not set yet <span class="count">${tba.length}</span></h2>${pickGrid(tba.map((r) => ({ it: r.it, why: why(r) })))}</section>` : ''}
      ${!rows.length && !progress ? `<section class="empty-hero"><p>${filter === 'wl' ? 'Nothing on your watchlist is coming out yet. Tap + Watchlist on anything here to keep track of it.' : 'Nothing found yet. Once you have seen three films with the same director or actor, or a film in a franchise, their new releases show up here.'}</p></section>` : ''}
      ${data ? `<p class="muted small">Checked ${new Date(data.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. <button type="button" class="link small" id="calRefresh">Check again</button></p>` : ''}`;
    app.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
      filter = b.dataset.f;
      history.replaceState(null, '', filter === 'all' ? '#/calendar' : `#/calendar?f=${filter}`);
      render();
    }));
    const again = app.querySelector('#calRefresh');
    if (again) again.onclick = () => load(true);
  };

  const load = (force = false) => {
    if (!tmdb.hasKey()) return;
    failed = null;
    calendar({ force, onProgress: (d, t) => { progress = [d, t]; if (!view.dead && (d % 5 === 0 || d === t)) render(); } })
      .then((d) => { data = d; })
      .catch((e) => { failed = e; })
      .finally(() => { progress = null; if (!view.dead) render(); });
  };

  bindPickGrid(app, () => items, view);
  view.refresh = () => { if (app.querySelector('.pick-grid')) paintPicks(app, items); else render(); };
  render();
  load();
}
