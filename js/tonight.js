// "What should I watch tonight?" and rewatch reminders.
//
// Tonight picks one title from your watchlist, the shows you're in the middle
// of, and unseen titles that fit what you've been watching (from recs.js),
// filtered by how much time you have, your mood and the streaming services
// it's on. Rewatch reminders surface favourites (8/10 and up) you
// haven't logged a watch of in years.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as alerts from './alerts.js';
import { app, esc, plural, poster, linkFor, fmtDate, fmtRuntime, epLabel, todayStr, toast } from './ui.js';
import * as recs from './recs.js';
import * as streams from './streams.js';
import { watchlistProviders, providerLogos, regionName } from './browse.js';

// ---- Tonight -----------------------------------------------------------------

const TIMES = { any: { label: 'Any length', max: Infinity }, t90: { label: 'Under 1½ h', max: 90 }, t120: { label: 'Under 2 h', max: 120 }, t150: { label: 'Under 2½ h', max: 150 } };
const KINDS = { any: 'Anything', movie: 'A film', tv: 'An episode' };
const MOODS = {
  any: { label: 'Any mood', genres: null },
  light: { label: '😄 Light and funny', genres: ['Comedy', 'Family', 'Animation', 'Music'] },
  exciting: { label: '💥 Exciting', genres: ['Action', 'Adventure', 'Action & Adventure', 'Thriller', 'War'] },
  dark: { label: '🔪 Dark and tense', genres: ['Horror', 'Thriller', 'Crime', 'Mystery'] },
  thoughtful: { label: '🎭 Thoughtful', genres: ['Drama', 'History', 'Documentary', 'War & Politics'] },
  otherworld: { label: '🚀 Another world', genres: ['Science Fiction', 'Fantasy', 'Sci-Fi & Fantasy'] },
  romance: { label: '💕 Romantic', genres: ['Romance'] },
};

// Everything you could start tonight: your watchlist, and the next episode of shows you're watching.
export function candidates() {
  const s = db.getState();
  const out = new Map();
  for (const key of db.watchlistIds()) {
    const m = s.movies[key];
    if (!m) continue;
    if (db.isTv(key)) {
      const p = db.showProgress(key, m);
      const next = p.next || { season: m.seasons?.find((x) => x.n > 0)?.n ?? 1, episode: 1 };
      out.set(key, { key, kind: 'tv', m, minutes: db.runtimeFor(m, next.season) || m.episodeRuntime || 0, next, why: p.started ? `On your watchlist · ${epLabel(next.season, String(next.episode))} next` : 'On your watchlist' });
    } else {
      out.set(key, { key, kind: 'movie', m, minutes: m.runtime || 0, why: 'On your watchlist' });
    }
  }
  for (const key of db.showIds()) {
    if (out.has(key) || db.isDropped(key)) continue;
    const m = s.movies[key];
    const p = db.showProgress(key, m);
    if (!m || !p.started || !p.next) continue;
    out.set(key, { key, kind: 'tv', m, minutes: db.runtimeFor(m, p.next.season) || m.episodeRuntime || 0, next: p.next, why: `You're watching it · ${epLabel(p.next.season, String(p.next.episode))} next`, watching: true, last: db.lastActivity(key) });
  }
  return [...out.values()];
}

let provs = null, provsLoading = false, filled = false;

// Unseen titles that fit what you've been watching lately and stream on your
// services (on any service when you haven't said which you have). Kept until
// the app is reloaded, and worked out again on each visit.
const SUGGEST = 20;
let sugg = [], suggProvs = new Map(), suggLoading = false;
async function loadSuggestions() {
  const rows = await recs.strongest();
  const prov = new Map();
  await new Promise((done) => { watchlistProviders(rows.map((r) => recs.keyOf(r.it)), (map) => { for (const [k, v] of map) prov.set(k, v); done(); }); });
  const mine = streams.myServices().length > 0;
  const can = rows.filter((r) => { const v = prov.get(recs.keyOf(r.it)); return mine ? streams.onMine(v) : v?.stream?.length; }).slice(0, SUGGEST);
  const out = await Promise.all(can.map(async ({ it, why }) => {
    const key = recs.keyOf(it), tv = it.kind === 'tv';
    try {
      const m = tv ? await tmdb.showDetails(it.id) : await tmdb.details(it.id);
      return { key, kind: tv ? 'tv' : 'movie', m, minutes: (tv ? m.episodeRuntime : m.runtime) || 0, next: tv ? { season: 1, episode: 1 } : undefined, whyHtml: why, isNew: true };
    } catch { return null; }
  }));
  return { list: out.filter(Boolean), prov };
}
// Without any you've since seen, listed or hidden.
const suggestions = () => sugg.filter((c) => !recs.hasSeen(c.key) && !db.getEntry(c.key)?.watchlist && !db.isHidden(c.key));
const provOf = (key) => provs?.get(key) || suggProvs.get(key);
const FROM = { any: 'Everything', mine: 'My list', new: 'New for me' };

export function tonightView(view) {
  let kind = 'any', time = 'any', mood = 'any', svc = '', from = 'any';
  let pick = null;
  const shown = new Set();

  const fits = (c) => (kind === 'any' || c.kind === kind)
    && (from === 'any' || (from === 'new') === !!c.isNew)
    && (time === 'any' || (c.minutes && c.minutes <= TIMES[time].max))
    && (!MOODS[mood].genres || (c.m.genres || []).some((g) => MOODS[mood].genres.includes(g)))
    && (!svc || provOf(c.key)?.stream?.some((p) => p.name === svc));

  const choose = (list) => {
    if (!list.length) return null;
    let pool = list.filter((c) => !shown.has(c.key));
    if (!pool.length) { shown.clear(); pool = list; }
    // Shows you're in the middle of get a small nudge, so they don't sit unfinished,
    // and so do the new titles that fit you best.
    const best = new Set(sugg.slice(0, 6).map((c) => c.key));
    const weighted = pool.flatMap((c) => (c.watching ? [c, c] : best.has(c.key) ? [c, c, c] : [c]));
    const c = weighted[Math.floor(Math.random() * weighted.length)];
    shown.add(c.key);
    return c.key;
  };

  const lengthText = (c) => (c.kind === 'tv'
    ? `${c.minutes ? `${c.minutes} min episodes` : 'Episodes'}${time !== 'any' && c.minutes ? ` · time for ${plural(Math.floor(TIMES[time].max / c.minutes), 'episode')}` : ''}`
    : c.minutes ? fmtRuntime(c.minutes) : 'Length not known yet');

  const render = () => {
    const own = candidates(), fresh = suggestions();
    const all = [...own, ...fresh];
    if (!own.length || !fresh.length) from = 'any';
    const list = all.filter(fits);
    if (!pick || !list.some((c) => c.key === pick)) pick = choose(list);
    const c = list.find((x) => x.key === pick);
    const unknown = time !== 'any' ? all.filter((x) => !x.minutes && (kind === 'any' || x.kind === kind)).length : 0;
    const svcCount = new Map();
    for (const x of all) for (const p of provOf(x.key)?.stream || []) svcCount.set(p.name, (svcCount.get(p.name) || 0) + 1);
    const chips = (name, opts, cur) => `<div class="filter-row wrap" role="group" aria-label="${name}">${Object.entries(opts).map(([k, v]) => `<button type="button" class="chip ${k === String(cur) ? 'sel' : ''}" data-${name}="${k}">${esc(typeof v === 'string' ? v : v.label)}</button>`).join('')}</div>`;
    app.innerHTML = `<h1>What should I watch tonight?</h1>
      <p class="muted small lead">One pick from your watchlist, the shows you're watching, and new titles that fit what you've been watching lately${streams.myServices().length ? ' and are on your streaming services' : ''}.</p>
      ${!all.length && suggLoading ? '<p class="muted center" role="status">Finding something that fits what you watch…</p>' : !all.length ? `<section class="empty-hero"><p>Nothing to pick from yet. Log and rate a few things you like, or add some with <b>+ Watchlist</b>, and come back.${streams.myServices().length ? '' : ' Telling the app which streaming services you have, in <a href="#/settings">Settings</a>, helps too.'}</p></section>` : `
      ${c ? `<section class="tonight-pick panel">
        <a href="${linkFor(c.key)}">${poster(c.m.posterPath, c.m.title, 'w342', 'poster big')}</a>
        <div class="tonight-text">
          <span class="muted small">Tonight's pick${list.length > 1 ? ` · 1 of ${list.length} that fit` : ''}</span>
          <h2><a href="${linkFor(c.key)}">${esc(c.m.title)}</a> <span class="year">${esc(c.m.year || '')}</span></h2>
          <p class="small">${esc(lengthText(c))}${(c.m.genres || []).length ? ` · ${esc(c.m.genres.slice(0, 3).join(', '))}` : ''}</p>
          <p class="small muted">${c.whyHtml ? `New for you. ${c.whyHtml}` : esc(c.why)}</p>
          ${providerLogos(provOf(c.key), 4)}
          <div class="row">
            <a class="btn primary" href="${linkFor(c.key)}">Open</a>
            ${list.length > 1 ? '<button type="button" class="btn" id="another">Pick another</button>' : ''}
          </div>
        </div>
      </section>` : `<section class="empty-hero"><p>Nothing fits all of that. Try a different time or mood.</p></section>`}
      <div class="tonight-filters">
        ${own.length && fresh.length ? `<h2 class="small muted">Pick from</h2>${chips('from', FROM, from)}` : ''}${suggLoading && all.length && !fresh.length ? '<p class="muted small" role="status">Finding new titles that fit too…</p>' : ''}
        <h2 class="small muted">What</h2>${chips('kind', KINDS, kind)}
        <h2 class="small muted">Time</h2>${chips('time', TIMES, time)}
        <h2 class="small muted">Mood</h2>${chips('mood', MOODS, mood)}
        ${svcCount.size ? `<h2 class="small muted">Streaming in ${esc(regionName(tmdb.getRegion()))}</h2><div class="filter-row wrap" role="group" aria-label="Streaming on">
          <button type="button" class="chip ${!svc ? 'sel' : ''}" data-svc="">Any</button>
          ${[...svcCount].sort((a, b) => b[1] - a[1]).map(([n]) => `<button type="button" class="chip ${svc === n ? 'sel' : ''}" data-svc="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : tmdb.hasKey() && provsLoading ? '<p class="muted small">Checking where these stream…</p>' : ''}
      </div>
      ${unknown ? `<p class="muted small">${plural(unknown, 'title')} left out because the length isn't known yet.</p>` : ''}
      ${list.length > 1 ? `<section><h2>Everything that fits <span class="count">${list.length}</span></h2>
        <div class="row-scroll wrap">${list.map((x) => `<a class="mini ${x.key === pick ? 'is-pick' : ''}" href="${linkFor(x.key)}">${poster(x.m.posterPath, x.m.title)}<span class="mini-meta"><span class="cell-title">${esc(x.m.title)}</span><span class="muted">${x.minutes ? (x.kind === 'tv' ? `${x.minutes}m ep` : fmtRuntime(x.minutes)) : '–'}</span></span></a>`).join('')}</div></section>` : ''}`}`;
    const on = (attr, set) => app.querySelectorAll(`[data-${attr}]`).forEach((b) => (b.onclick = () => { set(b.dataset[attr]); pick = null; shown.clear(); render(); }));
    on('from', (v) => (from = v));
    on('kind', (v) => (kind = v));
    on('time', (v) => (time = v));
    on('mood', (v) => (mood = v));
    on('svc', (v) => (svc = v));
    const another = app.querySelector('#another');
    if (another) another.onclick = () => { pick = choose(list.filter((x) => x.key !== pick)); render(); };
  };
  view.refresh = render;
  if (tmdb.hasKey() && !suggLoading) {
    suggLoading = true;
    loadSuggestions().then((r) => { sugg = r.list; suggProvs = r.prov; }).catch(() => {}).finally(() => { suggLoading = false; if (!view.dead) render(); });
  }
  render();

  // Where things stream, and lengths for titles saved quickly from a browse list.
  const keys = candidates().map((c) => c.key);
  if (tmdb.hasKey() && keys.length && !provsLoading && (!provs || keys.some((k) => !provs.has(k)))) {
    provsLoading = true;
    watchlistProviders(keys, (map) => { provs = map; provsLoading = false; if (!view.dead) render(); });
  }
  if (tmdb.hasKey() && !filled && candidates().some((c) => c.kind === 'movie' && !c.minutes)) {
    filled = true;
    alerts.fillMovies(60).then(() => { if (!view.dead) render(); });
  }
}

// ---- Rewatch reminders -------------------------------------------------------------

const LOVED = 4; // stored on the five-point scale: 4 = 8/10
const AGES = { 2: '2+ years', 3: '3+ years', 5: '5+ years', 10: '10+ years' };

const yearsAgo = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return todayStr(d); };

// { due: [...], undated: [...] } — favourites not logged in `years` years, and favourites never logged with a date.
export function rewatches(years = 3) {
  const s = db.getState();
  const today = todayStr();
  const cutoff = yearsAgo(years);
  const last = new Map();
  for (const w of s.watches) if ((w.date || '') > (last.get(w.movieId) || '')) last.set(w.movieId, w.date);
  const due = [], undated = [];
  for (const [key, e] of Object.entries(s.library)) {
    if (!(e.rating >= LOVED) || e.watchlist || (e.rewatchOff && e.rewatchOff > today)) continue;
    const m = s.movies[key];
    if (!m) continue;
    const tv = db.isTv(key);
    if (tv ? !db.showProgress(key, m).finished : !db.isWatched(key)) continue;
    const item = { key, m, score: db.score(e.rating), last: last.get(key) || '' };
    if (item.last) { if (item.last <= cutoff) due.push(item); }
    else if (!tv) undated.push(item);
  }
  due.sort((a, b) => b.score - a.score || a.last.localeCompare(b.last));
  undated.sort((a, b) => b.score - a.score || (a.m.title || '').localeCompare(b.m.title || ''));
  return { due, undated };
}

const ago = (date) => {
  const y = Math.floor((Date.now() - new Date(date).getTime()) / (365.25 * 864e5));
  return y >= 1 ? `${plural(y, 'year')} ago` : 'this year';
};

function rewatchCard(x) {
  return `<li class="rw-card" data-key="${esc(x.key)}">
    <a href="${linkFor(x.key)}">${poster(x.m.posterPath, x.m.title, 'w185', 'poster thumb')}</a>
    <span class="rw-text"><a href="${linkFor(x.key)}"><b>${esc(x.m.title)}</b></a> <span class="muted small">${esc(x.m.year || '')}</span>
      <span class="small">You gave it <b>${x.score}</b>/10</span>
      <span class="muted small">${x.last ? `Last watched ${fmtDate(x.last)} · ${ago(x.last)}` : 'Seen, no date logged'}</span>
      <span class="rw-actions"><button type="button" class="chip" data-rwl="${esc(x.key)}">+ Watchlist</button><button type="button" class="link small" data-snooze="${esc(x.key)}">Not now</button></span>
    </span>
  </li>`;
}

function bindRewatch(root) {
  root.querySelectorAll('[data-rwl]').forEach((b) => (b.onclick = () => {
    const key = b.dataset.rwl;
    db.setWatchlist(key, true);
    toast(`${db.getState().movies[key]?.title || 'It'} is on your watchlist for a rewatch`, () => db.setWatchlist(key, false));
  }));
  root.querySelectorAll('[data-snooze]').forEach((b) => (b.onclick = () => {
    const key = b.dataset.snooze;
    const prev = db.getEntry(key)?.rewatchOff || null;
    const d = new Date(); d.setFullYear(d.getFullYear() + 1);
    db.snoozeRewatch(key, todayStr(d));
    toast('Hidden for a year', () => db.snoozeRewatch(key, prev));
  }));
}

export function rewatchView(view, _, params) {
  let years = AGES[params?.get('y')] ? Number(params.get('y')) : 3;
  let more = false;
  const render = () => {
    const { due, undated } = rewatches(years);
    app.innerHTML = `<h1>Time for a rewatch?</h1>
      <p class="muted small lead">Favourites you rated 8/10 or higher. Tap <b>+ Watchlist</b> to plan a rewatch, or <b>Not now</b> to hide one for a year.</p>
      <div class="filter-row wrap" role="group" aria-label="Last watched">${Object.entries(AGES).map(([k, v]) => `<button type="button" class="chip ${Number(k) === years ? 'sel' : ''}" data-y="${k}">${v}</button>`).join('')}</div>
      <section><h2>Not watched in ${AGES[years].replace('+', ' or more')} <span class="count">${due.length}</span></h2>
        ${due.length ? `<ul class="rw-list">${due.map(rewatchCard).join('')}</ul>` : '<p class="muted small">None yet. Favourites you log with a date show up here once enough time has passed.</p>'}</section>
      ${undated.length ? `<section><h2>Loved, but no date logged <span class="count">${undated.length}</span></h2>
        <p class="muted small">You marked these as seen without a date, so it may have been a long time.</p>
        <ul class="rw-list">${(more ? undated : undated.slice(0, 30)).map(rewatchCard).join('')}</ul>
        ${!more && undated.length > 30 ? `<button type="button" class="btn" id="rwMore">Show all ${undated.length}</button>` : ''}</section>` : ''}`;
    app.querySelectorAll('[data-y]').forEach((b) => (b.onclick = () => { years = Number(b.dataset.y); history.replaceState(null, '', `#/rewatch?y=${years}`); render(); }));
    const m = app.querySelector('#rwMore');
    if (m) m.onclick = () => { more = true; render(); };
    bindRewatch(app);
  };
  view.refresh = render;
  render();
}

// Home: a short row when something is due.
// The switch under "Choose what Home shows". Kept in the log, so it follows you
// to every device; your partner has their own.
export const rewatchOn = () => db.getCouple('home').prefs?.rewatch !== false;
export const setRewatch = (on) => db.setCouple('home', 'prefs', { rewatch: on });

export function homeRewatch() {
  if (!rewatchOn()) return '';
  const { due, undated } = rewatches(3);
  const list = [...due, ...undated.filter((x) => x.score >= 9.5)].slice(0, 10);
  if (!list.length) return '';
  return `<section>
    <div class="section-head"><h2>Time for a rewatch?</h2><a href="#/rewatch">All</a></div>
    <div class="row-scroll">${list.map((x) => `<a class="mini" href="${linkFor(x.key)}">${poster(x.m.posterPath, x.m.title)}<span class="mini-meta"><span>${x.score}/10</span><span class="muted">${x.last ? `Last ${x.last.slice(0, 4)}` : 'No date logged'}</span></span></a>`).join('')}</div>
  </section>`;
}
