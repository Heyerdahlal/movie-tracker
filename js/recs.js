// Recommended for you, and the upcoming releases calendar.
//
// Recommendations weigh your whole log (ratings, and above all what you've
// watched lately), ask TMDB what people who watched your strongest titles also
// loved, and check each suggestion against your taste. Anything you have seen,
// started or put on your watchlist is left out. Details further down.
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

// How the picks are made:
//
// 1. Every title in your log gets a weight: how much you liked it (your rating
//    compared with how you usually rate, so a 7 counts for something if 7 is
//    your normal) times how recently you watched it. Only real watch dates
//    count as recent: "seen sometime" entries and old favourites still count,
//    just for less, so what you've been watching lately leads.
//    Unrated titles you watched still count a little. Titles you rated low
//    count against what they lead to.
// 2. The strongest titles (and the ones you disliked most) ask TMDB what
//    people who watched them also loved.
// 3. Every suggestion is then checked against your taste across the whole log
//    (genres and languages, weighted the same way): a title that only matches
//    a couple of old films, or a genre you don't watch any more, sinks.
// 4. Long series (Barbie, Pokémon films, ...) show only their best entry at a
//    time, unless you've already watched some of that series.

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

const SEEDS = 60;      // titles that ask TMDB, the strongest first
const AGAINST = 12;    // disliked titles whose suggestions count against

export const MODES = {
  lately: { label: 'Lately', note: 'what you have been watching and rating lately leads', base: 0.25, boost: 3, halfLife: 180 },
  all: { label: 'All time', note: 'your whole log counts the same, old favourites included', base: 1, boost: 0.6, halfLife: 365 },
};

// TV genres come in pairs ("Sci-Fi & Fantasy"); split them so films and shows match.
const GENRE_ALIAS = { 'Sci-Fi & Fantasy': ['Science Fiction', 'Fantasy'], 'Action & Adventure': ['Action', 'Adventure'], 'War & Politics': ['War'], Kids: ['Family'], Soap: ['Drama'], 'TV Movie': [] };
export const normGenres = (list) => [...new Set((list || []).flatMap((g) => GENRE_ALIAS[g] || [g]))];

const DAY = 864e5;
const daysSince = (date, now) => Math.max(0, (now - new Date(`${date}T12:00:00`).getTime()) / DAY);

// Your log as weighted titles. Exported for the tests.
export function weighted(mode = 'lately', now = Date.now()) {
  const M = MODES[mode] || MODES.lately;
  const s = db.getState();
  const last = new Map();
  for (const w of s.watches) if (w.date && w.date > (last.get(w.movieId) || '')) last.set(w.movieId, w.date);
  const keys = new Set([...db.watchedIds(), ...db.showIds()]);
  for (const [k, e] of Object.entries(s.library)) if (isTvKey(k) && e.dropped) keys.add(k);
  const scores = [...keys].map((k) => db.score(s.library[k]?.rating)).filter(Boolean).sort((a, b) => a - b);
  const usual = scores.length >= 5 ? scores[Math.floor(scores.length / 2)] : 7;
  const out = [];
  for (const key of keys) {
    const m = s.movies[key];
    if (!m) continue;
    const e = s.library[key] || {};
    const score = db.score(e.rating);
    const date = last.get(key) || null;
    let like;
    if (score) like = Math.max(-1, Math.min(1.7, (score - (usual - 1.5)) / 3));
    else if (e.dropped) like = -0.3;
    else like = date ? 0.35 : 0.15;
    const recent = date ? Math.pow(0.5, daysSince(date, now) / M.halfLife) : 0;
    const weight = like * (M.base + M.boost * recent);
    out.push({ key, title: m.title, score, date, like, recent, weight, genres: normGenres(m.genres), lang: m.originalLanguage || '' });
  }
  return { list: out.sort((a, b) => b.weight - a.weight), usual };
}

const isTvKey = (k) => String(k).startsWith('tv:');

// What your whole log says you like, weighted the same way: genre and language
// scores from 0 (not your thing) to 1 (your main thing right now).
export function tasteOf(list) {
  const g = new Map(), l = new Map();
  let total = 0;
  for (const t of list) {
    total += Math.abs(t.weight);
    const share = t.genres.length ? t.weight / Math.sqrt(t.genres.length) : 0;
    for (const x of t.genres) g.set(x, (g.get(x) || 0) + share);
    if (t.lang) l.set(t.lang, (l.get(t.lang) || 0) + t.weight);
  }
  const norm = (map) => { const top = Math.max(0, ...map.values()); return new Map([...map].map(([k, v]) => [k, top > 0 ? Math.max(0, v) / top : 0])); };
  return { genres: norm(g), langs: norm(l), total };
}

// How well a suggestion fits your taste: about 0.35 (nothing in common) to 1.5.
export function fitOf(it, taste) {
  const gs = normGenres(it.genres);
  const gFit = gs.length ? gs.reduce((a, x) => a + (taste.genres.get(x) || 0), 0) / gs.length : 0.4;
  const best = gs.length ? Math.max(...gs.map((x) => taste.genres.get(x) || 0)) : 0.4;
  const lFit = taste.langs.get(it.originalLanguage) ?? 0;
  return (0.35 + 0.8 * (0.6 * gFit + 0.4 * best)) * (0.85 + 0.3 * lFit);
}

export function seeds(mode = 'lately') {
  const { list } = weighted(mode);
  const pos = list.filter((t) => t.weight > 0);
  // Keep room for shows (anime, K-dramas) so films don't crowd them out, and the other way round.
  const shows = pos.filter((x) => isTvKey(x.key)).slice(0, 20);
  const films = pos.filter((x) => !isTvKey(x.key)).slice(0, SEEDS - Math.min(shows.length, 20));
  const top = [...films, ...shows].sort((a, b) => b.weight - a.weight).slice(0, SEEDS);
  const against = list.filter((t) => t.weight < -0.2).sort((a, b) => a.weight - b.weight).slice(0, AGAINST);
  return { top, against, taste: tasteOf(list), all: list };
}

// Long series: three or more suggestions in the same language whose titles
// start with the same name ("Barbie in...", "Barbie and..."). Common words
// don't count.
const STOP = new Set(['the', 'a', 'an', 'el', 'la', 'le', 'les', 'der', 'die', 'das', 'love', 'life', 'last', 'little', 'night', 'dark', 'black', 'white', 'good', 'great', 'first', 'house', 'girl', 'girls', 'boy', 'boys', 'man', 'men', 'woman', 'women', 'world', 'time', 'days', 'death', 'dead', 'blood', 'city', 'king', 'lady', 'lord', 'mister', 'miss', 'my', 'our', 'your', 'one', 'two', 'three', 'this', 'that', 'what', 'when', 'where', 'how', 'all', 'american', 'big', 'young', 'old', 'new', 'red', 'blue', 'green', 'golden', 'silent', 'secret', 'lost', 'wild', 'hot', 'cold', 'true', 'real', 'happy', 'perfect', 'beautiful', 'sweet', 'summer', 'winter', 'spring', 'christmas', 'home', 'school', 'war', 'star', 'super']);
export function seriesOf(title) {
  const words = String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) || [];
  const w = words.find((x) => !['the', 'a', 'an'].includes(x));
  return w && w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w) ? w : null;
}

let recMemo = null; // { sig, loaded: Map(seedKey -> items) }

// keep: titles on screen right now. One you've just marked Seen stays put (so a
// mistap is easy to undo); one you put on your watchlist goes straight away.
function rank(sd, loaded, era = 'any', keep = new Set()) {
  const byKey = new Map();
  const add = (seed, sign) => {
    const list = loaded.get(seed.key);
    if (!list?.length) return;
    const w = Math.abs(seed.weight);
    list.forEach((it, i) => {
      const key = keyOf(it);
      const cur = byKey.get(key) || { it, points: 0, against: 0, from: [] };
      const p = w * (1 - i / 30);
      if (sign > 0) { cur.points += p; cur.from.push({ ...seed, p }); } else cur.against += p;
      byKey.set(key, cur);
    });
  };
  sd.top.forEach((s) => add(s, 1));
  sd.against.forEach((s) => add(s, -1));
  const s = db.getState();
  // Series you've already started are fine to show in full.
  const yours = new Set();
  for (const t of sd.all) { const k = seriesOf(t.title); if (k) yours.add(`${k}|${t.lang}`); }
  const groupOf = (it) => { const k = seriesOf(it.title); return k ? `${k}|${it.originalLanguage || ''}` : null; };
  const rows = [...byKey.entries()]
    .filter(([key, r]) => r.points > 0 && (keep.has(key) || !hasSeen(key)) && !s.library[key]?.watchlist && !db.isHidden(key) && r.it.votes >= 20 && ERAS[era].test(r.it))
    .map(([, r]) => {
      // Several of your titles agreeing counts for more than one strong one.
      const agree = 1 + 0.15 * Math.min(r.from.length - 1, 6);
      const fit = fitOf(r.it, sd.taste);
      const quality = 1 + Math.min(r.it.voteAvg || 0, 9) / 20;
      const points = Math.max(0, r.points - 0.7 * r.against) * agree * fit * quality * (ERAS[era].weight ? eraWeight(r.it.year) : 1);
      return { ...r, fit, points };
    })
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points);
  // One entry per long series at a time; the rest wait at the back.
  const groups = new Map();
  for (const r of rows) { const k = groupOf(r.it); if (k) groups.set(k, (groups.get(k) || 0) + 1); }
  const seenGroup = new Set();
  const front = [], back = [];
  for (const r of rows) {
    const k = groupOf(r.it);
    if (k && groups.get(k) >= 3 && !yours.has(k)) {
      if (seenGroup.has(k)) { back.push(r); continue; }
      seenGroup.add(k);
      r.series = groups.get(k);
    }
    front.push(r);
  }
  return [...front, ...back];
}

// The strongest suggestions for Tonight, with a reason (HTML). Fewer titles are
// asked about than on the Recommended page, so it's ready sooner.
export async function strongest(n = 60, ask = 30) {
  if (!tmdb.hasKey()) return [];
  if (!recMemo) recMemo = { loaded: new Map(), failed: null, passed: new Set() };
  const { loaded } = recMemo;
  const all = seeds('lately');
  const sd = { ...all, top: all.top.slice(0, ask) };
  const todo = [...sd.top, ...sd.against].filter((x) => !loaded.has(x.key));
  let i = 0;
  const worker = async () => { while (i < todo.length) { const x = todo[i++]; try { loaded.set(x.key, await tmdb.recommendations(x.key)); } catch { /* asked again next time */ } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return rank(sd, loaded).slice(0, n).map((r) => ({ it: r.it, why: whyLine(r.from) }));
}

const FILTERS = {
  all: { label: 'All', test: () => true },
  movie: { label: 'Films', test: (it) => it.kind === 'movie' },
  tv: { label: 'Shows', test: (it) => it.kind === 'tv' },
  anime: { label: 'Anime', test: (it) => it.originalLanguage === 'ja' && it.genres.includes('Animation') },
  ko: { label: 'Korean', test: (it) => it.originalLanguage === 'ko' },
  other: { label: 'Not in English', test: (it) => it.originalLanguage && it.originalLanguage !== 'en' },
};

const verb = (t) => (t.recent >= 0.5 ? "you've been watching" : t.score >= 9 ? 'you loved' : t.score ? 'you liked' : 'you watched');
const whyLine = (from) => {
  const top = from.slice().sort((a, b) => b.p - a.p);
  const [a, b] = top;
  const more = top.length > 2 ? ` +${top.length - 2}` : '';
  if (!b) return `Because ${verb(a)} ${esc(a.title)}`;
  return verb(a) === verb(b)
    ? `Because ${verb(a)} ${esc(a.title)} and ${esc(b.title)}${more}`
    : `Because ${verb(a)} ${esc(a.title)} and ${verb(b).replace("you've been", '').replace('you ', '').trim()} ${esc(b.title)}${more}`;
};

const ago = (t) => {
  if (!t.date) return t.score ? `${t.score}/10, no date` : 'no date';
  const d = Math.round((Date.now() - new Date(`${t.date}T12:00:00`).getTime()) / 864e5);
  const when = d < 14 ? `${plural(d, 'day')} ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : d < 730 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`;
  return `${t.score ? `${t.score}/10, ` : ''}watched ${when}`;
};

function basisHtml(sd, mode) {
  const genres = [...sd.taste.genres].filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<details class="small seeds"><summary>What these are based on</summary>
    <p>Your whole log counts: ${plural(sd.all.length, 'title')}, ${MODES[mode].note}.</p>
    ${genres.length ? `<p><b>Your taste ${mode === 'lately' ? 'right now' : 'overall'}:</b> ${genres.map(([g, v]) => `${esc(g)} ${Math.round(v * 100)}`).join(' · ')}</p>` : ''}
    <p><b>Leading the picks:</b> ${sd.top.slice(0, 20).map((t) => `<a href="${linkFor(t.key)}">${esc(t.title)}</a> <span class="muted">(${ago(t)})</span>`).join(' · ')}${sd.top.length > 20 ? ` and ${sd.top.length - 20} more` : ''}</p>
    ${sd.against.length ? `<p><b>Counting against:</b> ${sd.against.map((t) => `<a href="${linkFor(t.key)}">${esc(t.title)}</a> <span class="muted">(${t.score ? `${t.score}/10` : 'dropped'})</span>`).join(' · ')}</p>` : ''}
  </details>`;
}

// How many suggestions one batch shows. "Show me others" moves on to the next batch.
const BATCH = 60;

export function recsView(view, _, params) {
  let filter = FILTERS[params?.get('f')] ? params.get('f') : 'all';
  let era = ERAS[params?.get('e')] ? params.get('e') : 'any';
  let mode = MODES[params?.get('m')] ? params.get('m') : 'lately';
  const url = () => { const q = new URLSearchParams(); if (filter !== 'all') q.set('f', filter); if (era !== 'any') q.set('e', era); if (mode !== 'lately') q.set('m', mode); return `#/recs${q.toString() ? `?${q}` : ''}`; };
  // loaded: TMDB's answers per title (also kept a week on the device).
  // passed: suggestions from earlier batches, skipped until you've been through them all.
  // Kept until the app is reloaded, so going into a title and back keeps your batch.
  if (!recMemo) recMemo = { loaded: new Map(), failed: null, passed: new Set() };
  const { loaded, passed } = recMemo;
  let sd = seeds(mode);
  const asking = () => [...sd.top, ...sd.against];
  let items = [];
  let pool = [];

  const render = () => {
    const ranked = rank(sd, loaded, era, new Set(items.map(keyOf)));
    const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, ranked.filter((r) => f.test(r.it)).length]));
    pool = ranked.filter((r) => FILTERS[filter].test(r.it));
    const fresh = pool.filter((r) => !passed.has(keyOf(r.it)));
    const shown = fresh.slice(0, BATCH);
    const after = fresh.length - shown.length;
    const batchNo = Math.floor((pool.length - fresh.length) / BATCH) + 1;
    items = shown.map((r) => r.it);
    const all = asking();
    const done = all.filter((s) => loaded.has(s.key)).length;
    const pending = all.length - done;
    app.innerHTML = `<h1>Recommended for you</h1>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <p class="muted small lead">Based on your whole log: what you rate highly, and most of all what you've been watching lately. Anything you've seen or put on your watchlist is left out, and adding one to your watchlist takes it off this list.</p>
      ${!sd.top.length ? `<section class="empty-hero"><p>Log and rate a few films or shows and recommendations show up here.</p></section>` : `
      <div class="filter-row wrap" role="group" aria-label="Based on">
        ${Object.entries(MODES).map(([k, m]) => `<button type="button" class="chip ${k === mode ? 'sel' : ''}" data-m="${k}" title="${esc(m.note)}">${m.label}</button>`).join('')}
      </div>
      <div class="filter-row wrap" role="group" aria-label="Show">
        ${Object.entries(FILTERS).map(([k, f]) => `<button type="button" class="chip ${k === filter ? 'sel' : ''}" data-f="${k}" ${counts[k] || k === filter ? '' : 'disabled'}>${f.label}${done ? ` ${counts[k]}` : ''}</button>`).join('')}
      </div>
      <div class="filter-row wrap" role="group" aria-label="Era">
        ${Object.entries(ERAS).map(([k, e]) => `<button type="button" class="chip ${k === era ? 'sel' : ''}" data-e="${k}">${e.label}</button>`).join('')}
      </div>
      ${pending > 0 && !recMemo.failed ? `<p class="muted small">Looking through your log… ${done} of ${all.length}</p>` : ''}
      ${recMemo.failed ? errorText(recMemo.failed) : ''}
      ${shown.length ? `<div class="recs-batch"><p class="muted small">${pool.length > BATCH ? `Batch ${batchNo} · ` : ''}${plural(shown.length, 'suggestion')}${after ? `, ${after} more after these` : ''}. Not feeling one? Press ✕ and another takes its place. It stays away for half a year.</p>${refreshBtn()}</div>
      ${pickGrid(shown.map((r) => ({ it: r.it, why: `${whyLine(r.from)}${r.series ? ` · one of ${r.series} in a series, the rest come later` : ''}` })), { dismiss: true })}
      <p class="recs-more">${refreshBtn()}</p>` : done && !pending ? '<section class="empty-hero"><p>Nothing new here. Try another filter, or rate more favourites.</p></section>' : ''}
      ${basisHtml(sd, mode)}`}`;
    app.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => {
      items.forEach((it) => passed.add(keyOf(it)));
      const restart = !pool.some((r) => !passed.has(keyOf(r.it)));
      if (restart) pool.forEach((r) => passed.delete(keyOf(r.it)));
      items = [];
      render();
      window.scrollTo(0, 0);
      if (restart) toast("That's every suggestion. Back to the top picks.");
    }));
    app.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => {
      if (mode === b.dataset.m) return;
      mode = b.dataset.m;
      sd = seeds(mode);
      items = [];
      passed.clear();
      history.replaceState(null, '', url());
      render();
      load();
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

  // Asks TMDB about each title not asked yet, three at a time.
  let running = false;
  const load = async () => {
    if (!tmdb.hasKey() || running) return;
    running = true;
    const todo = asking().filter((s) => !loaded.has(s.key));
    let i = 0, last = Date.now();
    const worker = async () => {
      while (i < todo.length && !view.dead) {
        const one = todo[i++];
        try { loaded.set(one.key, await tmdb.recommendations(one.key)); }
        catch (e) { loaded.set(one.key, []); if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') { recMemo.failed = e; return; } }
        if (Date.now() - last > 400) { last = Date.now(); if (!view.dead) render(); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    running = false;
    if (!view.dead) { render(); if (asking().some((s) => !loaded.has(s.key)) && !recMemo.failed) load(); }
  };

  bindPickGrid(app, () => items, view);
  // Any change (watchlist, Seen, sync) redraws, so a title you put on your
  // watchlist leaves the list at once and the next one takes its place.
  view.refresh = render;
  render();
  load();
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
