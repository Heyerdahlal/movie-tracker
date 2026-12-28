// Catching up, people, franchises, collections and where to stream.
//
// Every list here is a grid of posters with a Seen button on each one, so
// years of history can go in one tap at a time, without searching.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as themes from './themes.js';
import * as people from './people.js';
import * as studios from './studios.js';
import { app, esc, plural, poster, toast, errorText, ensureShow, fmtDate, linkFor, keyMissingBanner } from './ui.js';

const THIS_YEAR = new Date().getFullYear();
const today = () => new Date().toISOString().slice(0, 10);
const keyOf = (it) => (it.kind === 'tv' ? db.showKey(it.id) : String(it.id));
const released = (it) => !!it.releaseDate && it.releaseDate <= today();

// ---- Seen state of one poster ---------------------------------------------------

function itemState(it) {
  const key = keyOf(it);
  if (it.kind === 'tv') {
    if (!db.getShow(key)) return { seen: false, label: 'Seen' };
    const p = db.showProgress(key);
    if (p.finished) return { seen: true, label: '✓ Seen' };
    if (p.started && db.isDropped(key)) return { seen: false, part: true, label: 'Dropped' };
    if (p.started) return { seen: false, part: true, label: `${p.done}/${p.total}` };
    return { seen: false, label: 'Seen' };
  }
  const dated = db.watchesFor(key).length;
  const seen = db.isWatched(key);
  return { seen, dated, label: seen ? (dated > 1 ? `✓ ${dated}×` : '✓ Seen') : 'Seen' };
}

export function isSeen(key) {
  if (db.isTv(key)) return db.getShow(key) ? db.showProgress(key).finished : false;
  return db.isWatched(key);
}

function cell(it, dismiss = false, ranked = false) {
  const st = itemState(it);
  const key = keyOf(it);
  return `<li class="seen-cell ${st.seen ? 'is-seen' : ''}" data-key="${esc(key)}">
    ${ranked && it.rank ? `<span class="rank-badge" aria-label="Number ${it.rank}">${it.rank}</span>` : ''}
    <a href="${linkFor(key)}" title="${esc(it.title)} ${esc(it.year)}">${poster(it.posterPath, it.title)}</a>
    ${dismiss === 'not' ? `<button type="button" class="hide-btn" data-notseen="${esc(key)}" aria-label="I haven't seen ${esc(it.title)}" title="Haven't seen it">✕</button>` : dismiss ? `<button type="button" class="hide-btn" data-hide="${esc(key)}" aria-label="Not for me: hide ${esc(it.title)} for now" title="Not now">✕</button>` : ''}
    <button type="button" class="seen-btn ${st.seen ? 'on' : ''} ${st.part ? 'part' : ''}" data-seen="${esc(key)}" aria-pressed="${st.seen}" aria-label="${esc(it.title)}: ${st.seen ? 'seen' : 'mark as seen'}">${esc(st.label)}</button>
    <span class="cell-meta small"><span class="cell-title">${esc(it.title)}</span><span class="muted">${esc(it.year || '')}${it.why ? ` · ${esc(it.why)}` : it.character ? ` · ${esc(it.character)}` : ''}${ranked && it.voteAvg ? ` · ★ ${it.voteAvg.toFixed(1)}` : ''}</span></span>
  </li>`;
}

export function seenGrid(items, { dismiss = false, ranked = false } = {}) {
  return `<ul class="grid seen-grid">${items.map((it) => cell(it, dismiss, ranked)).join('')}</ul>`;
}

// Update buttons in place so the page doesn't jump while you tap through it.
export function paintGrid(root, items) {
  const byKey = new Map(items.map((it) => [keyOf(it), it]));
  root.querySelectorAll('.seen-cell').forEach((li) => {
    const it = byKey.get(li.dataset.key);
    if (!it) return;
    const st = itemState(it);
    li.classList.toggle('is-seen', st.seen);
    const b = li.querySelector('.seen-btn');
    b.textContent = st.label;
    b.classList.toggle('on', st.seen);
    b.classList.toggle('part', !!st.part);
    b.setAttribute('aria-pressed', st.seen);
  });
}

export function progressLine(items, what = 'shown') {
  const n = items.length;
  const seen = items.filter((it) => isSeen(keyOf(it))).length;
  return `<div class="catch-progress"><div class="progress-top"><span>You've seen <b>${seen.toLocaleString()}</b> of ${n.toLocaleString()} ${esc(what)}</span><span class="muted small">${n ? Math.round((100 * seen) / n) : 0}%</span></div><span class="bar big"><i style="width:${n ? Math.round((100 * seen) / n) : 0}%"></i></span></div>`;
}

let fillTimer;
function fillSoon() {
  clearTimeout(fillTimer);
  fillTimer = setTimeout(() => import('./alerts.js').then((a) => a.fillMovies(40)), 2500);
}

// One handler for every grid on the page.
export function bindGrid(root, getItems, view) {
  const handler = async (e) => {
    if (view.dead) { root.removeEventListener('click', handler); return; }
    const b = e.target.closest('[data-seen]');
    if (!b) return;
    e.preventDefault();
    const key = b.dataset.seen;
    const it = getItems().find((x) => keyOf(x) === key);
    if (!it) return;
    if (it.kind === 'tv') {
      const p = db.getShow(key) ? db.showProgress(key) : null;
      if (p?.finished) { toast('All seen. Open the show to change episodes.'); return; }
      if (p?.started && db.isDropped(key)) { toast(`You dropped ${it.title}. Open the show to pick it back up.`); return; }
      b.disabled = true;
      b.textContent = '…';
      try {
        await ensureShow(it.id);
        const before = JSON.parse(JSON.stringify(db.getEntry(key)?.eps || {}));
        const prevWl = !!db.getEntry(key)?.watchlist;
        const added = db.markAllAired(key);
        toast(`${it.title}: ${plural(added, 'episode')} · ${plural(db.counts().episodesSeen, 'episode')} total`, () => db.restoreEps(key, before, prevWl));
      } catch { toast("Couldn't reach TMDB to save that show"); }
      b.disabled = false;
      paintGrid(root, getItems());
      return;
    }
    if (db.watchesFor(key).length) { toast(`${it.title} is in your diary`); return; }
    const was = !!db.getEntry(key)?.seen;
    const prevWl = !!db.getEntry(key)?.watchlist;
    db.saveMovieLite(it);
    db.setSeen(key, !was);
    if (!was) {
      fillSoon();
      toast(`${it.title} · ${plural(db.counts().moviesSeen, 'movie')} seen`, () => { db.setSeen(key, false); if (prevWl) db.setWatchlist(key, true); });
    }
  };
  root.addEventListener('click', handler);
}

// ---- Catch up (browse lists) ----------------------------------------------------

const LANGS = { ja: 'Japanese', ko: 'Korean', no: 'Norwegian', sv: 'Swedish', da: 'Danish', fr: 'French', es: 'Spanish', it: 'Italian', de: 'German', zh: 'Chinese', cn: 'Cantonese', hi: 'Hindi', th: 'Thai' };
const yearsList = () => Array.from({ length: THIS_YEAR - 1919 }, (_, i) => String(THIS_YEAR - i));
const decadesList = () => Array.from({ length: Math.floor(THIS_YEAR / 10) - 191 }, (_, i) => String(Math.floor(THIS_YEAR / 10) * 10 - i * 10));

const LENSES = {
  movie: {
    known: { label: 'Most seen ever', fetch: (_, p) => tmdb.discover('movie', {}, p), what: 'the most watched films' },
    likely: { label: '✨ Probably seen', own: true, fetch: (_, p) => import('./probably.js').then((x) => x.page(p)), what: '' },
    studio: { label: 'Studios', studio: true },
    year: { label: 'By year', pick: yearsList, def: String(THIS_YEAR - 1), fetch: (v, p) => tmdb.discover('movie', { year: v }, p), what: (v) => `the biggest films of ${v}` },
    decade: { label: 'By decade', pick: decadesList, fmt: (v) => `${v}s`, def: '2000', fetch: (v, p) => tmdb.discover('movie', { from: `${v}-01-01`, to: `${Number(v) + 9}-12-31` }, p), what: (v) => `the biggest films of the ${v}s` },
    top: { label: 'Top rated', fetch: (_, p) => tmdb.topRated('movie', p), what: 'the top rated films', track: { ref: 'movies', name: 'Top 250 movies' } },
    now: { label: 'Popular now', fetch: (_, p) => tmdb.popular('movie', p), what: 'popular films' },
    genre: { label: 'By genre', pick: () => Object.keys(tmdb.MOVIE_GENRES), fmt: (v) => tmdb.MOVIE_GENRES[v], def: '878', fetch: (v, p) => tmdb.discover('movie', { genre: v }, p), what: (v) => `the biggest ${tmdb.MOVIE_GENRES[v]} films` },
    anime: { label: 'Anime films', fetch: (_, p) => tmdb.discover('movie', { genre: 16, lang: 'ja' }, p), what: 'the biggest anime films' },
    lang: { label: 'By language', pick: () => Object.keys(LANGS), fmt: (v) => LANGS[v], def: 'ko', fetch: (v, p) => tmdb.discover('movie', { lang: v }, p), what: (v) => `the biggest ${LANGS[v]} films` },
    series: { label: 'Franchises', special: true },
  },
  tv: {
    known: { label: 'Most seen ever', fetch: (_, p) => tmdb.discover('tv', {}, p), what: 'the most watched shows' },
    studio: { label: 'Studios and channels', studio: true },
    year: { label: 'By year', pick: yearsList, def: String(THIS_YEAR - 1), fetch: (v, p) => tmdb.discover('tv', { year: v }, p), what: (v) => `the biggest shows from ${v}` },
    top: { label: 'Top rated', fetch: (_, p) => tmdb.topRated('tv', p), what: 'the top rated shows', track: { ref: 'shows', name: 'Top 100 shows' } },
    now: { label: 'Popular now', fetch: (_, p) => tmdb.popular('tv', p), what: 'popular shows' },
    anime: { label: 'Anime', fetch: (_, p) => tmdb.discover('tv', { genre: 16, lang: 'ja' }, p), what: 'the biggest anime series' },
    kdrama: { label: 'K-dramas', fetch: (_, p) => tmdb.discover('tv', { genre: 18, lang: 'ko' }, p), what: 'the biggest K-dramas' },
    genre: { label: 'By genre', pick: () => Object.keys(tmdb.TV_GENRES), fmt: (v) => tmdb.TV_GENRES[v], def: '10765', fetch: (v, p) => tmdb.discover('tv', { genre: v }, p), what: (v) => `the biggest ${tmdb.TV_GENRES[v]} shows` },
    lang: { label: 'By language', pick: () => Object.keys(LANGS), fmt: (v) => LANGS[v], def: 'ja', fetch: (v, p) => tmdb.discover('tv', { lang: v }, p), what: (v) => `the biggest ${LANGS[v]} shows` },
  },
};

const FRANCHISES = ['Star Wars', 'Harry Potter', 'The Lord of the Rings', 'James Bond', 'The Avengers', 'Mission: Impossible', 'Jurassic Park', 'The Fast and the Furious', 'Toy Story', 'Alien', 'The Matrix', 'Back to the Future', 'Indiana Jones', 'Pirates of the Caribbean', 'The Dark Knight', 'John Wick', 'The Hunger Games', 'Shrek', 'The Godfather', 'Rocky', 'Terminator', 'Mad Max', 'Spider-Man', 'Despicable Me', 'Studio Ghibli', 'Detective Conan'];

export function browse(view, _, params) {
  let kind = params?.get('k') === 'tv' ? 'tv' : 'movie';
  let lensKey = LENSES[kind][params?.get('l')] ? params.get('l') : 'known';
  let value = params?.get('v') || '';
  let sortKey = studios.SORTS[params?.get('s')] ? params.get('s') : 'votes';
  let customName = params?.get('n') || '';
  let filters = null; // TMDB filters for the chosen studio, looked up once
  let hideSeen = (() => { try { return localStorage.getItem('hideSeen') === '1'; } catch { return false; } })();
  let items = [], page = 0, totalPages = 1, loading = false, seq = 0;

  const lens = () => LENSES[kind][lensKey];
  const val = () => (lens().pick ? (lens().pick().includes(value) ? value : lens().def) : '');
  // The chosen studio, or null while picking one.
  const studio = () => {
    if (!lens().studio || !value) return null;
    if (/^c\d+$/.test(value)) return studios.customStudio(value.slice(1), customName);
    const s = studios.getStudio(value);
    return s && studios.studiosFor(kind).includes(s) ? s : null;
  };
  const setUrl = () => {
    const st = studio();
    const extra = lens().pick ? { v: val() } : st ? { v: st.id, ...(sortKey !== 'votes' ? { s: sortKey } : {}), ...(st.companyId ? { n: st.name } : {}) } : {};
    history.replaceState(null, '', `#/browse?${new URLSearchParams({ k: kind, l: lensKey, ...extra })}`);
  };
  const pickStudio = (id, name = '') => { value = id; customName = name; sortKey = 'votes'; setUrl(); start(); window.scrollTo(0, 0); };
  const fetchPage = async (p) => {
    const L = lens();
    if (!L.studio) return L.fetch(val(), p);
    const st = studio();
    const fkey = `${kind}:${st.id}`;
    if (filters?.key !== fkey) filters = { key: fkey, f: await (st.companyId ? studios.customFilters(st, kind) : studios.filtersFor(st, kind)) };
    return tmdb.discover(kind, { ...filters.f, sort: studios.SORTS[sortKey].sort }, p);
  };

  const shell = () => {
    const L = lens();
    const st = studio();
    const what = st ? `${st.name} ${kind === 'tv' ? 'shows' : 'films'}` : typeof L.what === 'function' ? L.what(val()) : L.what;
    app.innerHTML = `<h1>Catch up</h1>
      <p class="muted small lead">Tap <b>Seen</b> on everything you've watched. No dates needed, it all counts toward your totals.</p>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <div class="tabs" role="tablist">
        <a role="tab" href="#/browse?k=movie" class="${kind === 'movie' ? 'sel' : ''}" aria-selected="${kind === 'movie'}">Films</a>
        <a role="tab" href="#/browse?k=tv" class="${kind === 'tv' ? 'sel' : ''}" aria-selected="${kind === 'tv'}">Shows</a>
      </div>
      <div class="filter-row lens-row" role="group" aria-label="List">${Object.entries(LENSES[kind]).map(([k, v]) => `<button type="button" class="chip ${k === lensKey ? 'sel' : ''}" data-lens="${k}" aria-pressed="${k === lensKey}">${esc(v.label)}</button>`).join('')}</div>
      ${L.special ? '<div id="franchises"></div>' : L.studio && !st ? '<div id="studios"></div>' : `
      ${st ? studioHead(st, kind) : ''}
      <div class="toolbar">
        ${st ? `<label class="small">Order <select id="sort">${Object.entries(studios.SORTS).map(([k, v]) => `<option value="${k}" ${k === sortKey ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>` : L.pick ? `<label class="small">${esc(L.label.replace('By ', ''))} <select id="pick">${L.pick().map((x) => `<option value="${esc(x)}" ${x === val() ? 'selected' : ''}>${esc(L.fmt ? L.fmt(x) : x)}</option>`).join('')}</select></label>` : '<span></span>'}
        ${L.own ? `<p class="small">Films you may have forgotten to log, worked out from what you've ticked so far. Press ✕ if you haven't seen one and it won't come back here.</p>` : ''}<label class="check small" ${L.own ? 'hidden' : ''}><input type="checkbox" id="hideSeen" ${hideSeen ? 'checked' : ''}> Hide what I've seen</label>
      </div>
      ${L.track ? `<div id="trackBox"></div>` : ''}
      <div id="prog"></div>
      <div id="grid"></div>
      <div id="more" class="center"></div>
      ${st ? `<p class="muted small">Everything TMDB credits to ${esc(st.name)}${kind === 'movie' ? `, leaving out shorts and films fewer than ${studios.MIN_VOTES.movie} people have rated` : `, leaving out shows fewer than ${studios.MIN_VOTES.tv} people have rated`}. The list updates itself as new ${kind === 'tv' ? 'shows' : 'films'} come out.</p>` : ''}`}`;
    app.querySelectorAll('[data-lens]').forEach((b) => (b.onclick = () => { lensKey = b.dataset.lens; value = ''; setUrl(); start(); }));
    if (L.special) { franchises(app.querySelector('#franchises'), view); return; }
    if (L.studio && !st) { studioChooser(app.querySelector('#studios'), kind, view, pickStudio); return; }
    if (st) {
      app.querySelector('#changeStudio').onclick = () => { value = ''; setUrl(); start(); };
      app.querySelector('#sort').onchange = (e) => { sortKey = e.target.value; setUrl(); start(); };
    }
    const pick = app.querySelector('#pick');
    if (pick) pick.onchange = () => { value = pick.value; setUrl(); start(); };
    app.querySelector('#hideSeen').onchange = (e) => { hideSeen = e.target.checked; try { localStorage.setItem('hideSeen', hideSeen ? '1' : '0'); } catch {} paint(); maybeMore(); };
    paintTrack();
    app.querySelector('#prog').dataset.what = what;
    io.observe(app.querySelector('#more'));
  };

  const paintTrack = () => {
    const box = app.querySelector('#trackBox');
    const t = lens().track;
    if (!box || !t) return;
    const id = db.collectionId('top', t.ref);
    box.innerHTML = db.isTracked(id)
      ? `<p class="small"><a href="#/library/collections">✓ Tracking ${esc(t.name)} in Collections</a></p>`
      : `<p class="small"><button type="button" class="btn" id="trackTop">Track ${esc(t.name)} in Collections</button></p>`;
    const b = box.querySelector('#trackTop');
    if (b) b.onclick = () => { db.track({ type: 'top', ref: t.ref, name: t.name }); toast(`Tracking ${t.name}`); paintTrack(); };
  };

  const shown = () => (hideSeen && !lens().own ? items.filter((it) => !isSeen(keyOf(it))) : items);

  const paint = () => {
    const grid = app.querySelector('#grid');
    if (!grid) return;
    const list = shown();
    grid.innerHTML = list.length ? seenGrid(list, { dismiss: lens().own ? 'not' : false }) : lens().own ? '<p class="muted center">Nothing to suggest right now. Tick a few more films you have seen, and come back.</p>' : items.length ? '<p class="muted center">You have seen everything loaded so far. Nice!</p>' : '';
    paintProgress();
    paintMore();
  };

  const paintProgress = () => {
    const prog = app.querySelector('#prog');
    if (prog && items.length && !lens().own) prog.innerHTML = progressLine(items, prog.dataset.what || 'shown');
  };

  const paintMore = () => {
    const more = app.querySelector('#more');
    if (!more) return;
    more.innerHTML = loading ? `<p class="muted">${lens().own ? 'Working it out from your log…' : 'Loading…'}</p>` : page < totalPages ? '<button type="button" class="btn" id="moreBtn">Load more</button>' : items.length ? '<p class="muted small">That is the whole list.</p>' : '';
    const b = more.querySelector('#moreBtn');
    if (b) b.onclick = load;
  };

  const load = async () => {
    if (loading || page >= totalPages) return;
    const mine = seq;
    loading = true; paintMore();
    try {
      const r = await fetchPage(page + 1);
      if (mine !== seq || view.dead) return;
      page = r.page; totalPages = r.totalPages;
      const have = new Set(items.map(keyOf));
      items.push(...r.results.filter((x) => !have.has(keyOf(x)) && (x.kind === 'tv' || released(x) || !x.releaseDate)));
      loading = false;
      paint();
      maybeMore();
    } catch (e) {
      loading = false;
      if (mine !== seq || view.dead) return;
      const grid = app.querySelector('#grid');
      if (grid && !items.length) grid.innerHTML = errorText(e);
      paintMore();
    }
  };

  // With "hide seen" on, keep loading until there is something to tap.
  // A studio list loads in full (up to 500 titles), so "seen X of Y" is the real count.
  const maybeMore = () => {
    if (studio() && page < totalPages && page < 25) load();
    else if (hideSeen && shown().length < 12 && page < totalPages && page < 15) load();
  };

  const start = () => {
    seq++;
    items = []; page = 0; totalPages = 1; loading = false;
    shell();
    if (!lens().special && (!lens().studio || studio()) && tmdb.hasKey()) load();
  };

  // Load the next page when the bottom comes into view.
  const io = new IntersectionObserver((entries) => {
    if (view.dead) { io.disconnect(); return; }
    if (entries.some((x) => x.isIntersecting) && items.length) load();
  }, { rootMargin: '400px' });

  bindGrid(app, () => items, view);
  const notSeen = async (e) => {
    if (view.dead) { app.removeEventListener('click', notSeen); return; }
    const key = e.target.closest('[data-notseen]')?.dataset.notseen;
    const i = items.findIndex((x) => keyOf(x) === key);
    if (!key || i < 0) return;
    const it = items[i], mine = seq;
    const { setNotSeen } = await import('./probably.js');
    items.splice(i, 1);
    setNotSeen(key, true);
    paint();
    toast(`${it.title}: not seen`, () => { setNotSeen(key, false); if (mine === seq && !view.dead) { items.splice(i, 0, it); paint(); } });
  };
  app.addEventListener('click', notSeen);
  view.refresh = () => {
    const grid = app.querySelector('#grid');
    if (!grid) return;
    if (hideSeen) { paintProgress(); paintGrid(app, items); return; } // keep tapped ones in place until the next load
    paintGrid(app, items);
    paintProgress();
  };
  start();
}

// ---- Studios and channels ----------------------------------------------------------

function studioHead(st, kind) {
  return `<div class="studio-head"><span class="theme-emoji" aria-hidden="true">${st.emoji}</span>
    <div class="studio-name"><h2>${esc(st.name)}</h2>${st.blurb ? `<p class="muted small">${esc(st.blurb)}</p>` : ''}</div>
    <button type="button" class="btn" id="changeStudio">Change</button></div>`;
}

function studioChooser(box, kind, view, pick) {
  const list = studios.studiosFor(kind);
  const groups = [...new Set(list.map((s) => s.group))];
  box.innerHTML = `
    <form class="searchbar" id="studioSearch" role="search"><input type="search" name="q" placeholder="Find any studio, like Ghibli, A24 or Aardman" aria-label="Find a studio" autocomplete="off"></form>
    <div id="studioResults"></div>
    ${groups.map((g) => `<section><h2>${esc(g)}</h2><div class="filter-row wrap">${list.filter((s) => s.group === g).map((s) => `<button type="button" class="chip studio-chip" data-studio="${esc(s.id)}"><span aria-hidden="true">${s.emoji}</span> ${esc(s.name)}</button>`).join('')}</div></section>`).join('')}
    <p class="muted small">Pick one to see everything it made, straight from TMDB, and tap <b>Seen</b> on all you've watched.</p>`;
  box.querySelectorAll('[data-studio]').forEach((b) => (b.onclick = () => pick(b.dataset.studio)));
  const out = box.querySelector('#studioResults');
  const find = async (q) => {
    // Our own list first: "disney" should open Disney, not 40 look-alikes.
    const ours = studios.matchStudios(q).filter((s) => list.includes(s));
    out.innerHTML = '<p class="muted">Searching…</p>';
    try {
      const r = await tmdb.searchCompanies(q);
      if (view.dead) return;
      const rows = [
        ...ours.map((s) => `<li><button type="button" class="studio-row" data-studio="${esc(s.id)}"><span class="studio-logo" aria-hidden="true">${s.emoji}</span><b>${esc(s.name)}</b></button></li>`),
        ...r.slice(0, 15).map((c) => `<li><button type="button" class="studio-row" data-co="${c.id}" data-name="${esc(c.name)}">${c.logo ? `<img class="studio-logo" src="${tmdb.img(c.logo, 'w92')}" alt="" loading="lazy">` : '<span class="studio-logo" aria-hidden="true">🏢</span>'}<b>${esc(c.name)}</b>${c.country ? `<span class="muted small">${esc(c.country)}</span>` : ''}</button></li>`),
      ];
      out.innerHTML = rows.length ? `<ul class="studio-results">${rows.join('')}</ul>` : `<p class="muted">No studio found for “${esc(q)}”.</p>`;
      out.querySelectorAll('[data-studio]').forEach((b) => (b.onclick = () => pick(b.dataset.studio)));
      out.querySelectorAll('[data-co]').forEach((b) => (b.onclick = () => pick(`c${b.dataset.co}`, b.dataset.name)));
    } catch (e) { out.innerHTML = errorText(e); }
  };
  box.querySelector('#studioSearch').addEventListener('submit', (e) => { e.preventDefault(); const q = new FormData(e.target).get('q').trim(); if (q) find(q); });
}

// ---- Franchises ---------------------------------------------------------------

function myFranchises() {
  const s = db.getState();
  const map = new Map();
  for (const id of db.watchedIds()) {
    const c = s.movies[id]?.collection;
    if (!c) continue;
    const cur = map.get(c.id) || { id: c.id, name: c.name, seen: 0 };
    cur.seen++;
    map.set(c.id, cur);
  }
  return [...map.values()].sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name));
}

function franchises(box, view) {
  const mine = myFranchises();
  box.innerHTML = `
    <form class="searchbar" id="collSearch" role="search"><input type="search" name="q" placeholder="Find a franchise or series, like Alien or Ghibli" aria-label="Find a franchise" autocomplete="off"></form>
    <div id="collResults"></div>
    ${mine.length ? `<section><h2>Yours so far</h2><ul class="coll-list">${mine.map((c) => `<li><a href="#/collection/${c.id}"><b>${esc(c.name)}</b><span class="muted small">${plural(c.seen, 'film')} seen${collTotal(`franchise:${c.id}`) ? ` of ${collTotal(`franchise:${c.id}`)}` : ''}</span></a></li>`).join('')}</ul></section>` : ''}
    <section><h2>Popular series</h2><div class="filter-row">${FRANCHISES.map((n) => `<button type="button" class="chip" data-fr="${esc(n)}">${esc(n)}</button>`).join('')}</div></section>`;
  const out = box.querySelector('#collResults');
  const find = async (q, open = false) => {
    out.innerHTML = '<p class="muted">Searching…</p>';
    try {
      const r = await tmdb.searchCollections(q);
      if (view.dead) return;
      if (open && r[0]) { location.hash = `#/collection/${r[0].id}`; return; }
      out.innerHTML = r.length ? `<ul class="results">${r.slice(0, 12).map((c) => `<li class="result"><a class="result-main" href="#/collection/${c.id}">${poster(c.posterPath, c.name, 'w154', 'poster thumb')}<span class="result-text"><b>${esc(c.name)}</b></span></a></li>`).join('')}</ul>` : `<p class="muted">No franchise found for “${esc(q)}”.</p>`;
    } catch (e) { out.innerHTML = errorText(e); }
  };
  box.querySelector('#collSearch').addEventListener('submit', (e) => { e.preventDefault(); const q = new FormData(e.target).get('q').trim(); if (q) find(q); });
  box.querySelectorAll('[data-fr]').forEach((b) => (b.onclick = () => find(b.dataset.fr, true)));
}

// ---- Cached member lists for collections (on this device only) -----------------

const CACHE_DAYS = 7;
export function collCache(id) {
  try {
    const v = JSON.parse(localStorage.getItem(`coll:${id}`) || 'null');
    return v;
  } catch { return null; }
}
export function setCollCache(id, v) { try { localStorage.setItem(`coll:${id}`, JSON.stringify({ ...v, at: Date.now() })); } catch {} }
const collTotal = (id) => collCache(id)?.keys?.length || 0;

const SELF = /\b(self|himself|herself|themselves|narrator \(voice\)|host)\b/i;
const HOSTING = /\b(host|co-host|presenter|narrator)\b/i;
// Recordings of a show rather than films about the person: "Live at Wembley",
// "The Monster Ball Tour", "MTV Unplugged", "Backyard Sessions".
const CONCERT = /\b(live|concerts?|tour|unplugged|sessions?|storytellers|tiny desk|festival|coachella|glastonbury|rock in rio|lollapalooza|austin city limits|residency|las vegas|madison square|wembley|arena|stadium|bowl|amphitheat(?:re|er))\b/i;
const EVENT = /\b(awards?|oscars|grammys?|emmys?|golden globes|tribute|telethon|special|roast|in memoriam|ceremony|gala|kennedy center|super bowl|halftime|pageant)\b/i;
const NAME_SKIP = new Set(['the', 'and', 'jr', 'sr', 'von', 'van', 'der', 'de', 'la', 'le', 'del', 'da', 'di', 'mc']);
// Name parts worth looking for in a title: "Lady Gaga" -> lady, gaga.
const nameParts = (name) => String(name || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !NAME_SKIP.has(w));
const inTitle = (title, name) => {
  const words = new Set(String(title || '').toLowerCase().split(/[^\p{L}\p{N}]+/u));
  return nameParts(name).some((w) => words.has(w));
};

// A documentary or concert film that is about this person, where they appear
// as themselves: "Gaga: Five Foot Two", "Miley Cyrus: Something Beautiful".
// Their name is in the title, or (for films) they are billed first. Hosting,
// award shows, tributes and one-off TV events stay out, and so do films where
// they are one talking head among many.
export function aboutThem(c, name, kind = 'movie') {
  const ch = c.character || '';
  const self = SELF.test(ch) || (!ch && (c.genreIds.includes(99) || c.genreIds.includes(10402)));
  if (!self || HOSTING.test(ch)) return false;
  if (!c.genreIds.includes(99) && !c.genreIds.includes(10402)) return false;
  if (EVENT.test(c.title || '') || CONCERT.test(c.title || '')) return false;
  const named = inTitle(c.title, name);
  if (kind === 'tv') return named;
  return named || (c.order === 0 && !c.genreIds.includes(10770));
}

export function personList(p, role, kind) {
  const t = today();
  const crew = kind === 'movie' ? p.movieCrew : p.tvCrew;
  const cast = kind === 'movie' ? p.movieCast : p.tvCast;
  const SKIP_TV = [10767, 10763, 10764]; // talk, news, reality
  let arr = role === 'directing'
    ? crew.filter((c) => c.job === 'Director' || (kind === 'tv' && c.job === 'Creator'))
    : role === 'writing' ? crew.filter((c) => c.department === 'Writing')
    : cast.filter((c) => !(kind === 'tv' && c.genreIds.some((g) => SKIP_TV.includes(g)))).flatMap((c) => (aboutThem(c, p.name, kind) ? [{ ...c, about: true }] : !SELF.test(c.character || '') && !c.genreIds.includes(99) ? [c] : []));
  const seen = new Map();
  for (const c of arr) {
    const have = seen.get(c.id);
    if (!have) seen.set(c.id, { ...c });
    else if (c.job && !have.job.includes(c.job)) have.job = `${have.job}, ${c.job}`; // keep every job, e.g. "Writer, Novel"
  }
  arr = [...seen.values()];
  const out = arr.filter((c) => c.releaseDate && c.releaseDate <= t).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  const upcoming = arr.filter((c) => !c.releaseDate || c.releaseDate > t).sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'));
  return { all: out, upcoming };
}

// Titles most people would count, and could actually find to watch: enough
// votes on TMDB, or ones you've seen. "Show all" on a person page lists the rest.
// A documentary about the person always shows, even a new one with few votes.
export const major = (list) => list.filter((c) => c.votes >= 50 || c.about || isSeen(keyOf(c)));

async function membersOf(c, { force = false } = {}) {
  const cached = collCache(c.id);
  if (cached && !force && Date.now() - cached.at < CACHE_DAYS * 864e5) return cached;
  let keys = [], posterPath = null, name = c.name;
  if (c.type === 'franchise') {
    const r = await tmdb.collection(c.ref);
    keys = r.parts.filter(released).map(keyOf);
    posterPath = r.posterPath; name = r.name;
  } else if (c.type === 'person') {
    const p = await tmdb.person(c.ref);
    keys = major(personList(p, c.role, 'movie').all).map(keyOf);
    posterPath = p.profilePath; name = p.name;
  } else if (c.type === 'theme') {
    const t = themes.getTheme(c.ref);
    if (t) ({ keys, posterPath, name } = await themes.themeMembers(t));
  } else if (c.type === 'top') {
    const list = c.ref === 'shows' ? await tmdb.topList('tv', 100) : await tmdb.topList('movie', 250);
    keys = list.map(keyOf);
  }
  const v = { keys, posterPath, name };
  setCollCache(c.id, v);
  return { ...v, at: Date.now() };
}

// ---- Collection (franchise) page -------------------------------------------------

export function collectionView(view, id) {
  const cid = db.collectionId('franchise', id);
  let data = null;
  const render = () => {
    if (!data) { app.innerHTML = '<p class="muted center">Loading…</p>'; return; }
    const parts = data.parts.filter((x) => released(x));
    const later = data.parts.filter((x) => !released(x));
    const backdrop = tmdb.img(data.backdropPath, 'w1280');
    app.innerHTML = `<article class="movie">
      <div class="hero" ${backdrop ? `style="--backdrop:url('${backdrop}')"` : ''}>
        ${poster(data.posterPath, data.name, 'w342', 'poster big')}
        <div class="hero-text"><h1>${esc(data.name)}</h1><p class="facts">${plural(parts.length, 'film')}${later.length ? ` · ${later.length} coming` : ''}</p></div>
      </div>
      <section class="panel">${progressLine(parts, 'films')}
        ${(() => { const i = parts.findIndex((x) => !isSeen(keyOf(x))); return i >= 0 && parts.some((x) => isSeen(keyOf(x))) ? `<p class="small">Next in release order: <b>#${i + 1} <a href="#/movie/${parts[i].id}">${esc(parts[i].title)}</a></b> <span class="muted">${esc(parts[i].year || '')}</span></p>` : ''; })()}
        <div class="row"><button type="button" class="btn ${db.isTracked(cid) ? 'on' : ''}" id="trackBtn">${db.isTracked(cid) ? '✓ In your collections' : 'Track in Collections'}</button></div></section>
      <div class="numbered">${seenGrid(parts)}</div>
      ${later.length ? `<section><h2>Coming</h2><ul class="grid">${later.map((x) => `<li><a href="#/movie/${x.id}">${poster(x.posterPath, x.title)}<span class="cell-meta small"><span class="cell-title">${esc(x.title)}</span><span class="muted">${x.releaseDate ? fmtDate(x.releaseDate) : 'No date yet'}</span></span></a></li>`).join('')}</ul></section>` : ''}
      ${data.overview ? `<p class="overview-full">${esc(data.overview)}</p>` : ''}
    </article>`;
    app.querySelector('#trackBtn').onclick = () => {
      if (db.isTracked(cid)) db.untrack(cid); else { db.track({ type: 'franchise', ref: id, name: data.name }); toast(`Tracking ${data.name}`); }
    };
    setCollCache(cid, { keys: parts.map(keyOf), posterPath: data.posterPath, name: data.name });
  };
  bindGrid(app, () => data?.parts || [], view);
  view.refresh = render;
  render();
  tmdb.collection(id).then((d) => { if (view.dead) return; data = d; render(); }).catch((e) => { if (!view.dead) app.innerHTML = errorText(e); });
}

// ---- Person page ----------------------------------------------------------------

export function personView(view, id, params) {
  let p = null;
  let role = params?.get('r') || '';
  let kind = params?.get('k') === 'tv' ? 'tv' : 'movie';
  let everything = params?.get('all') === '1';
  let items = [], next = null; // next: the "Who's next?" people once found
  const pref = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  let hide = pref('personHide') === '1', order = pref('personOrder') === 'known' ? 'known' : 'new';
  const roleNames = { directing: 'Directing', acting: 'Acting', writing: 'Writing' };
  const setUrl = () => history.replaceState(null, '', `#/person/${id}?${new URLSearchParams({ r: role, k: kind, ...(everything ? { all: '1' } : {}) })}`);

  const render = () => {
    if (!p) { app.innerHTML = '<p class="muted center">Loading…</p>'; return; }
    const counts = {};
    for (const r of Object.keys(roleNames)) counts[r] = personList(p, r, 'movie').all.length + personList(p, r, 'tv').all.length;
    if (!role || !counts[role]) role = p.department === 'Directing' && counts.directing ? 'directing' : p.department === 'Writing' && counts.writing ? 'writing' : counts.acting ? 'acting' : counts.directing ? 'directing' : 'writing';
    const lists = { movie: personList(p, role, 'movie'), tv: personList(p, role, 'tv') };
    if (!lists[kind].all.length && lists[kind === 'movie' ? 'tv' : 'movie'].all.length) kind = kind === 'movie' ? 'tv' : 'movie';
    const full = lists[kind].all;
    items = everything ? full : major(full);
    if (order === 'known') items = [...items].sort((a, b) => b.votes - a.votes);
    const hidden = full.length - items.length;
    // Films ticked now stay in place until the page is drawn again.
    const shown = hide ? items.filter((it) => !isSeen(keyOf(it))) : items;
    const cid = db.collectionId('person', id, role);
    const life = [p.birthday ? `Born ${fmtDate(p.birthday)}` : '', p.deathday ? `died ${fmtDate(p.deathday)}` : '', p.placeOfBirth].filter(Boolean).join(' · ');
    app.innerHTML = `<article class="person">
      <div class="person-head">
        ${p.profilePath ? `<img class="profile" src="${tmdb.img(p.profilePath, 'w185')}" alt="">` : '<div class="profile poster-blank"></div>'}
        <div><h1>${esc(p.name)}</h1><p class="muted small">${esc(p.department)}${life ? ` · ${esc(life)}` : ''}</p></div>
      </div>
      ${Object.values(counts).filter(Boolean).length > 1 ? `<div class="tabs" role="tablist">${Object.entries(roleNames).filter(([r]) => counts[r]).map(([r, label]) => `<a role="tab" href="#/person/${id}?r=${r}&k=${kind}" class="${r === role ? 'sel' : ''}" aria-selected="${r === role}">${label} <span class="count">${counts[r]}</span></a>`).join('')}</div>` : ''}
      <div class="filter-row">${['movie', 'tv'].filter((k) => lists[k].all.length).map((k) => `<a class="chip ${k === kind ? 'sel' : ''}" href="#/person/${id}?r=${role}&k=${k}">${k === 'movie' ? 'Films' : 'Shows'} ${lists[k].all.length}</a>`).join('')}</div>
      <section class="panel">${progressLine(items, kind === 'movie' ? 'films' : 'shows')}
        <div class="row">
          ${kind === 'movie' ? `<button type="button" class="btn ${db.isTracked(cid) ? 'on' : ''}" id="trackBtn">${db.isTracked(cid) ? '✓ In your collections' : 'Track in Collections'}</button>` : ''}
          ${hidden > 0 || everything ? `<button type="button" class="btn" id="allBtn">${everything ? 'Only the well-known ones' : `Show all ${full.length} (incl. ${hidden} minor)`}</button>` : ''}
        </div></section>
      ${items.length ? `<div class="toolbar"><label class="check small"><input type="checkbox" id="pHide" ${hide ? 'checked' : ''}> Hide what I've seen</label>
        <label class="small">Order <select id="pOrder"><option value="new" ${order === 'new' ? 'selected' : ''}>Newest first</option><option value="known" ${order === 'known' ? 'selected' : ''}>Best known first</option></select></label></div>` : ''}
      ${shown.length ? seenGrid(shown) : `<p class="muted">${items.length ? `You've seen everything here. 🎉` : 'Nothing here.'}</p>`}
      <div id="whosNext">${next?.role === role ? next.html : ''}</div>
      ${lists[kind].upcoming.length ? `<section><h2>Coming up</h2><ul class="grid">${lists[kind].upcoming.slice(0, 12).map((x) => `<li><a href="${linkFor(keyOf(x))}">${poster(x.posterPath, x.title)}<span class="cell-meta small"><span class="cell-title">${esc(x.title)}</span><span class="muted">${x.releaseDate ? fmtDate(x.releaseDate) : 'No date yet'}</span></span></a></li>`).join('')}</ul></section>` : ''}
      ${p.biography ? `<details class="bio"><summary>Biography</summary><p class="overview-full">${esc(p.biography)}</p></details>` : ''}
      <p class="muted small">Documentaries and concert films about ${esc(p.name)} are included. Talk shows, award shows and other appearances as themselves are left out.</p>
    </article>`;
    const tb = app.querySelector('#trackBtn');
    if (tb) tb.onclick = () => {
      if (db.isTracked(cid)) db.untrack(cid);
      else { db.track({ type: 'person', ref: id, role, name: `${p.name} (${roleNames[role].toLowerCase()})` }); toast(`Tracking ${p.name}`); }
    };
    const ab = app.querySelector('#allBtn');
    if (ab) ab.onclick = () => { everything = !everything; setUrl(); render(); };
    const ph = app.querySelector('#pHide'), po = app.querySelector('#pOrder');
    if (ph) ph.onchange = () => { hide = ph.checked; setPref('personHide', hide ? '1' : ''); render(); };
    if (po) po.onchange = () => { order = po.value; setPref('personOrder', order); render(); };
    if (next?.role !== role && role !== 'writing') {
      const mine = next = { role, html: '' };
      import('./people.js').then((x) => x.whosNext(p, mine.role)).then((html) => {
        mine.html = html;
        const el = app.querySelector('#whosNext');
        if (!view.dead && next === mine && el) el.innerHTML = html;
      }).catch(() => {});
    }
    if (kind === 'movie') setCollCache(cid, { keys: major(full).map(keyOf), posterPath: p.profilePath, name: p.name });
  };
  bindGrid(app, () => items, view);
  view.refresh = () => { if (!p) return; paintGrid(app, items); const prog = app.querySelector('.catch-progress'); if (prog) prog.outerHTML = progressLine(items, kind === 'movie' ? 'films' : 'shows'); };
  render();
  tmdb.person(id).then((d) => { if (view.dead) return; p = d; render(); }).catch((e) => { if (!view.dead) app.innerHTML = errorText(e); });
}

// ---- Collections tab (Library) -------------------------------------------------

function progressOf(keys) {
  let seen = 0;
  for (const k of keys) if (isSeen(k)) seen++;
  return { seen, total: keys.length };
}

export const collHref = (c) => (c.type === 'theme' ? `#/theme/${c.ref}` : c.type === 'franchise' ? `#/collection/${c.ref}` : c.type === 'person' ? `#/person/${c.ref}?r=${c.role}&k=movie` : c.ref === 'shows' ? '#/browse?k=tv&l=top' : '#/browse?k=movie&l=top');

const tried = new Set(); // asked TMDB this session already
const topCount = () => themes.THEMES.length - themes.SUGGESTED.length;

let collTab = 'active'; // In progress or Completed, for this visit
let themeGroup = themes.GROUPS[0];

// Tracked themes that were retired (like the old all-in-one cult list) are hidden.
export const liveTracked = () => db.trackedCollections().filter((c) => c.type !== 'theme' || themes.getTheme(c.ref));

// ---- Completing collections without tracking them ---------------------------------
// A collection counts as completed as soon as every title in it is seen, whether
// or not it is tracked. Tracking only puts one in "In progress" to follow along.
// Candidates: everything tracked, every themed collection, franchises with 2+
// films seen, and directors and actors with 3+ titles seen. Small franchises
// (one film out so far) and people with under 3 well-known films don't count.

const MIN_KEYS = { franchise: 2, person: 3 };
const AUTO_DAYS = 30; // how long an untracked member list stays fresh

function candidates() {
  const out = new Map();
  for (const c of liveTracked()) out.set(c.id, { ...c, tracked: true });
  const add = (c) => { if (!out.has(c.id)) out.set(c.id, { ...c, tracked: false }); };
  for (const t of themes.THEMES) add({ id: db.collectionId('theme', t.id), type: 'theme', ref: t.id, name: t.name });
  for (const f of myFranchises()) if (f.seen >= 2) add({ id: db.collectionId('franchise', f.id), type: 'franchise', ref: String(f.id), name: f.name });
  for (const f of people.favourites({ min: 3 })) add({ id: db.collectionId('person', f.id, f.role), type: 'person', ref: String(f.id), role: f.role, name: `${f.name} (${f.role === 'directing' ? 'director' : 'actor'})` });
  return [...out.values()];
}

const isComplete = (c, x = collCache(c.id)) => !!(x && x.keys?.length >= (MIN_KEYS[c.type] || 1) && progressOf(x.keys).seen >= x.keys.length);

export function completedCollections() {
  return candidates().filter((c) => isComplete(c));
}

// Tracked collections plus finished ones, for the Collections tab count.
export const collectionCount = () => new Set([...liveTracked().map((c) => c.id), ...completedCollections().map((c) => c.id)]).size;

// Count member lists in the background, a little at a time, so collections
// finished before this existed (or never tracked) are found. Listeners get the
// newly completed ones at the end, or [] for a progress refresh.
let scanning = false;
const scanListeners = new Set();
export const onCollectionsFound = (fn) => scanListeners.add(fn);
const tell = (list) => scanListeners.forEach((fn) => fn(list));
const isTopList = (c) => (c.type === 'theme' && themes.getTheme(c.ref)?.top ? 1 : 0);
export async function scanCollections() {
  if (scanning || !tmdb.hasKey()) return;
  const stale = (c) => { const x = collCache(c.id); return !x || Date.now() - x.at > (c.tracked ? CACHE_DAYS : AUTO_DAYS) * 864e5; };
  // Tracked ones first, then franchises and people (one lookup each), then themes.
  const order = { franchise: 1, person: 2, theme: 3, top: 4 };
  const todo = candidates().filter((c) => stale(c) && !tried.has(c.id) && (c.tracked || c.type !== 'top'))
    .sort((a, b) => (b.tracked - a.tracked) || (order[a.type] - order[b.type]) || (isTopList(a) - isTopList(b)));
  if (!todo.length) return;
  scanning = true;
  const before = new Set(completedCollections().map((c) => c.id));
  const found = [];
  let fails = 0, n = 0;
  try {
    for (const c of todo) {
      tried.add(c.id);
      try { await membersOf(c); fails = 0; } catch { if (!navigator.onLine || ++fails >= 5) break; continue; }
      if (!before.has(c.id) && isComplete(c)) found.push(c);
      if (++n % 15 === 0) tell([]);
      await new Promise((r) => setTimeout(r, 100));
    }
  } finally { scanning = false; }
  tell(found);
}

export function collectionsBody(view) {
  const tracked = liveTracked();
  const prOf = (c) => { const cache = collCache(c.id); return cache ? progressOf(cache.keys) : null; };
  const done = completedCollections();
  const doneIds = new Set(done.map((c) => c.id));
  const isDone = (c) => doneIds.has(c.id) || isComplete(c);
  const active = tracked.filter((c) => !isDone(c))
    .sort((a, b) => { const p = prOf(a), q = prOf(b); return (q && q.total ? q.seen / q.total : -1) - (p && p.total ? p.seen / p.total : -1); });
  if (!done.length) collTab = 'active';
  const shown = collTab === 'done' ? done : active;
  const mine = myFranchises().filter((f) => !db.isTracked(db.collectionId('franchise', f.id)) && !doneIds.has(db.collectionId('franchise', f.id)));
  const favs = people.favourites({ min: 2 }).filter((f) => !db.isTracked(db.collectionId('person', f.id, f.role)) && (f.role === 'directing' || f.count >= 3));
  const favDirectors = favs.filter((f) => f.role === 'directing').slice(0, 8);
  const favActors = favs.filter((f) => f.role === 'acting').slice(0, 10);
  const personRow = (f) => {
    const cache = collCache(`person:${f.id}:${f.role}`);
    const pr = cache?.keys?.length ? progressOf(cache.keys) : null;
    const pct = pr ? Math.round((100 * pr.seen) / pr.total) : 0;
    return `<li><a href="#/person/${f.id}?r=${f.role}&k=movie"><span class="coll-text"><b>${esc(f.name)}</b>${pr ? `<span class="bar"><i style="width:${pct}%"></i></span><span class="muted small">${pr.seen} of ${pr.total} well-known films seen · ${pr.total - pr.seen} to go</span>` : `<span class="muted small">${plural(f.count, 'title')} seen</span>`}</span></a></li>`;
  };
  const row = (c) => {
    const cache = collCache(c.id);
    const pr = cache ? progressOf(cache.keys) : null;
    const pct = pr && pr.total ? Math.round((100 * pr.seen) / pr.total) : 0;
    const t = c.type === 'theme' ? themes.getTheme(c.ref) : null;
    const complete = pr && pr.total && pr.seen >= pr.total;
    return `<li class="coll ${complete ? 'complete' : ''}"><a href="${collHref(c)}">
      ${t ? `<span class="coll-img poster-blank theme-emoji">${t.emoji}</span>` : cache?.posterPath ? `<img class="coll-img" src="${tmdb.img(cache.posterPath, 'w154')}" alt="" loading="lazy">` : `<span class="coll-img poster-blank">${c.type === 'top' ? '★' : ''}</span>`}
      <span class="coll-text"><b>${esc(t ? t.name : c.name)}</b>
        ${pr ? `<span class="bar"><i style="width:${pct}%"></i></span><span class="muted small">${pr.seen.toLocaleString()} of ${pr.total.toLocaleString()} seen · ${complete ? 'Complete 🎉' : `${pct}% · ${(pr.total - pr.seen).toLocaleString()} to go`}</span>` : '<span class="muted small">Counting…</span>'}
      </span></a>
      ${c.tracked === false ? '' : `<button type="button" class="link small" data-untrack="${esc(c.id)}" aria-label="Stop tracking ${esc(c.name)}">Remove</button>`}</li>`;
  };
  const groupThemes = themes.SUGGESTED.filter((t) => t.group === themeGroup);
  const html = `
    <p class="muted small">Franchises, directors, themes and top lists you're working through. Finish any collection, tracked or not, and it lands in <b>Completed</b> by itself. Track one to follow your progress under In progress.</p>
    ${tracked.length || done.length ? `<div class="filter-row" role="group" aria-label="Show">
        <button type="button" class="chip ${collTab === 'active' ? 'sel' : ''}" data-colltab="active" aria-pressed="${collTab === 'active'}">In progress ${active.length}</button>
        <button type="button" class="chip ${collTab === 'done' ? 'sel' : ''}" data-colltab="done" aria-pressed="${collTab === 'done'}" ${done.length ? '' : 'disabled'}>🏁 Completed ${done.length}</button>
      </div>
      ${shown.length ? `<ul class="coll-list tracked">${shown.map(row).join('')}</ul>` : (collTab === 'done' ? '' : tracked.length ? '<p class="muted">Everything you track is complete. Pick a new one below!</p>' : '<p class="muted">Nothing tracked right now. Track a collection below to follow your progress here.</p>')}`
    : '<section class="empty-hero"><p>Nothing tracked yet. Pick a themed collection below, or track a franchise, a director, or the Top 250 to see your progress through it here.</p></section>'}
    <div class="row add-colls">
      ${!db.isTracked('top:movies') ? '<button type="button" class="btn" data-track-top="movies">+ Top 250 movies</button>' : ''}
      ${!db.isTracked('top:shows') ? '<button type="button" class="btn" data-track-top="shows">+ Top 100 shows</button>' : ''}
      <a class="btn" href="#/browse?l=series">+ Find a franchise</a>
    </div>
    <a class="top100-link" href="#/top100"><span class="theme-emoji" aria-hidden="true">🏆</span><span><b>Top 100 lists</b><span class="muted small">${topCount()} best-rated lists by genre, country, decade and year</span></span><span aria-hidden="true">›</span></a>
    <section class="suggest"><h2>Suggested collections <span class="count">${themes.SUGGESTED.length}</span></h2>
      <div class="filter-row" role="group" aria-label="Theme group">${themes.GROUPS.map((g) => `<button type="button" class="chip ${g === themeGroup ? 'sel' : ''}" data-tgroup="${esc(g)}" aria-pressed="${g === themeGroup}">${esc(g)}</button>`).join('')}</div>
      <div class="theme-grid">${groupThemes.map((t) => themes.themeCard(t, prOf({ id: db.collectionId('theme', t.id) }))).join('')}</div>
    </section>
    ${mine.length ? `<section><h2>Franchises you've started</h2><ul class="coll-list">${mine.map((f) => `<li><a href="#/collection/${f.id}"><b>${esc(f.name)}</b><span class="muted small">${plural(f.seen, 'film')} seen${collTotal(`franchise:${f.id}`) ? ` of ${collTotal(`franchise:${f.id}`)}` : ''}</span></a></li>`).join('')}</ul></section>` : ''}
    ${favDirectors.length || favActors.length ? `<p class="small"><a href="#/foryou">✨ Picked for you: unseen films with these people →</a></p>` : ''}
    ${favDirectors.length ? `<section><h2>Directors you keep coming back to</h2><ul class="coll-list">${favDirectors.map(personRow).join('')}</ul></section>` : ''}
    ${favActors.length ? `<section><h2>Actors you keep coming back to</h2><ul class="coll-list">${favActors.map(personRow).join('')}</ul></section>` : ''}`;

  const bind = (root, rerender) => {
    root.querySelectorAll('[data-colltab]').forEach((b) => (b.onclick = () => { collTab = b.dataset.colltab; rerender(); }));
    root.querySelectorAll('[data-tgroup]').forEach((b) => (b.onclick = () => { themeGroup = b.dataset.tgroup; rerender(); }));
    root.querySelectorAll('[data-untrack]').forEach((b) => (b.onclick = () => {
      const c = db.getState().collections[b.dataset.untrack];
      db.untrack(b.dataset.untrack);
      toast(`Stopped tracking ${c?.name || 'that'}`, () => db.track(c));
    }));
    root.querySelectorAll('[data-track-top]').forEach((b) => (b.onclick = () => {
      const ref = b.dataset.trackTop;
      db.track({ type: 'top', ref, name: ref === 'shows' ? 'Top 100 shows' : 'Top 250 movies' });
    }));
    // Count the filmographies of the people above, a few per visit.
    const needPeople = [...favDirectors, ...favActors].filter((f) => !tried.has(`p:${f.role}:${f.id}`) && !collTotal(`person:${f.id}:${f.role}`)).slice(0, 6);
    needPeople.forEach((f) => tried.add(`p:${f.role}:${f.id}`));
    if (needPeople.length && tmdb.hasKey()) {
      (async () => {
        for (const f of needPeople) { try { await people.picksFor(f); } catch { break; } if (view.dead) return; }
        if (!view.dead) rerender();
      })();
    }
    scanCollections();
    // Fill in member lists that aren't known on this device yet.
    const missing = tracked.filter((c) => { const x = collCache(c.id); return !tried.has(c.id) && (!x || Date.now() - x.at > CACHE_DAYS * 864e5); });
    missing.forEach((c) => tried.add(c.id));
    if (missing.length && tmdb.hasKey()) {
      (async () => {
        for (const c of missing) { try { await membersOf(c); } catch { break; } if (view.dead) return; }
        if (!view.dead) rerender();
      })();
    }
  };
  return { html, bind };
}

// ---- Where to stream ---------------------------------------------------------------

const logo = (p, size = 'w45') => (p.logo ? `<img class="prov-logo" src="${tmdb.img(p.logo, size)}" alt="${esc(p.name)}" title="${esc(p.name)}" loading="lazy">` : `<span class="prov-name">${esc(p.name)}</span>`);

const REGION_NAMES = (() => { try { return new Intl.DisplayNames(undefined, { type: 'region' }); } catch { return null; } })();
export const regionName = (r) => { try { return REGION_NAMES?.of(r) || r; } catch { return r; } };

export function providersPanel(el, key) {
  if (!el || !tmdb.hasKey()) { if (el) el.hidden = true; return; }
  const paint = (v) => {
    const none = !v.stream.length && !v.rent.length && !v.buy.length;
    el.innerHTML = `<h2>Where to watch <span class="count">${esc(regionName(tmdb.getRegion()))}</span></h2>
      ${none ? `<p class="muted small">Not on any streaming service in ${esc(regionName(tmdb.getRegion()))} right now.</p>` : ''}
      ${v.stream.length ? `<div class="prov-row"><span class="label">Stream</span><span class="provs">${v.stream.map((p) => `<span class="prov">${logo(p)}<span>${esc(p.name)}</span></span>`).join('')}</span></div>` : ''}
      ${v.rent.length ? `<div class="prov-row"><span class="label">Rent</span><span class="provs">${v.rent.slice(0, 6).map((p) => logo(p)).join('')}</span></div>` : ''}
      ${v.buy.length ? `<div class="prov-row"><span class="label">Buy</span><span class="provs">${v.buy.slice(0, 6).map((p) => logo(p)).join('')}</span></div>` : ''}
      <p class="muted small">Streaming data from JustWatch${v.link ? ` · <a href="${esc(v.link)}" target="_blank" rel="noopener">all options</a>` : ''}</p>`;
    el.hidden = false;
  };
  const hit = tmdb.cachedProviders(key);
  if (hit) { paint(hit); return; }
  el.hidden = true;
  tmdb.providers(key).then(paint).catch(() => { el.hidden = true; });
}

// Watchlist: which services have what, so you can pick tonight's watch.
export async function watchlistProviders(ids, onDone) {
  const out = new Map();
  let i = 0;
  const worker = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try { out.set(id, await tmdb.providers(id)); } catch { /* offline or no key */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  onDone(out);
}

export function providerLogos(v, max = 3) {
  if (!v?.stream?.length) return '';
  return `<span class="prov-mini">${v.stream.slice(0, max).map((p) => logo(p)).join('')}${v.stream.length > max ? `<span class="muted small">+${v.stream.length - max}</span>` : ''}</span>`;
}
