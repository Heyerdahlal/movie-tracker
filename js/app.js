import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as sync from './sync.js';

const app = document.getElementById('app');
const modal = document.getElementById('modal');
const toastEl = document.getElementById('toast');

// ---- Helpers --------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
const fmtDate = (s) => parseDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtMonth = (s) => parseDate(s + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const fmtRuntime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function poster(path, title, size = 'w185', cls = 'poster') {
  const src = tmdb.img(path, size);
  return src
    ? `<img class="${cls}" src="${src}" alt="${esc(title)} poster" loading="lazy">`
    : `<div class="${cls} poster-blank" aria-label="${esc(title)}"><span>${esc(title)}</span></div>`;
}

function stars(value, { interactive = false, size = '' } = {}) {
  let out = `<span class="stars ${size} ${interactive ? 'interactive' : ''}" ${interactive ? 'role="group" aria-label="Rating"' : `aria-label="${value ? value + ' out of 5' : 'Not rated'}"`}>`;
  for (let i = 1; i <= 5; i++) {
    const cls = value >= i ? 'full' : value >= i - 0.5 ? 'half' : '';
    out += interactive
      ? `<button type="button" class="star ${cls}" data-star="${i}" aria-label="${i} star${i > 1 ? 's' : ''}"></button>`
      : `<span class="star ${cls}"></span>`;
  }
  return out + '</span>';
}

// Tap a star for whole stars, tap the same star again for a half, a third time to clear.
function nextRating(current, i) {
  if (current === i) return i - 0.5;
  if (current === i - 0.5) return null;
  return i;
}

function bindStars(root, get, set) {
  root.querySelectorAll('.stars.interactive').forEach((group) => {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('[data-star]');
      if (!b) return;
      set(nextRating(get(), Number(b.dataset.star)));
    });
  });
}

let toastTimer;
function toast(msg, undo) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  toastEl.classList.add('show');
  if (undo) toastEl.querySelector('button').onclick = () => { undo(); toastEl.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), undo ? 5000 : 2500);
}

function keyMissingBanner() {
  return `<div class="banner">To search movies, add your free TMDB key in <a href="#/settings">Settings</a>. It takes about two minutes.</div>`;
}

function errorText(e) {
  if (e.message === 'NO_KEY') return keyMissingBanner();
  if (e.message === 'BAD_KEY') return `<div class="banner">TMDB didn't accept your key. Check it in <a href="#/settings">Settings</a>.</div>`;
  return `<div class="banner">Couldn't reach TMDB. Are you offline? Your own log still works.</div>`;
}

// Make sure we have a stored snapshot of a movie before logging it,
// so the library works offline and has data for stats later.
async function ensureSnapshot(id) {
  if (db.getMovie(id)) return db.getMovie(id);
  const snap = await tmdb.details(id);
  db.saveMovie(snap);
  return snap;
}

// ---- Router ----------------------------------------------------------------

let current = null; // { name, refresh }

function route() {
  const hash = location.hash.slice(1) || '/';
  const [path, qs] = hash.split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (name === 'movie' ? '' : name)));
  if (modal.open) modal.close();
  window.scrollTo(0, 0);
  const views = { home, search, movie, diary, watchlist, films, settings };
  const view = views[name] || home;
  current = { name, refresh: null };
  view(current, parts[1], params);
}

db.onChange(() => current?.refresh?.());
window.addEventListener('hashchange', route);

// ---- Home ------------------------------------------------------------------

function statTiles() {
  const c = db.counts();
  return `<section class="tiles" aria-label="Your numbers">
    <a class="tile" href="#/films"><b>${c.moviesSeen.toLocaleString()}</b><span>movies seen</span></a>
    <a class="tile" href="#/diary"><b>${c.thisYear.toLocaleString()}</b><span>watched in ${c.year}</span></a>
    <div class="tile"><b>${c.hours.toLocaleString()}</b><span>hours of film</span></div>
    <a class="tile" href="#/watchlist"><b>${c.watchlist.toLocaleString()}</b><span>on watchlist</span></a>
  </section>`;
}

function home(view) {
  const render = () => {
    const s = db.getState();
    const recent = [...s.watches].sort(db.byDateDesc).slice(0, 8);
    const wl = db.watchlistIds().slice(0, 12);
    const empty = db.watchedIds().size === 0 && wl.length === 0;
    app.innerHTML = `
      ${sync.isOn() ? '' : `<div class="banner">Your log is only saved on this device right now. <a href="#/settings">Turn on sync</a> so it's safe and follows you to any phone or computer.</div>`}
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <form class="searchbar" id="homeSearch" role="search">
        <input type="search" name="q" placeholder="Search for a movie" aria-label="Search for a movie" autocomplete="off">
      </form>
      ${statTiles()}
      ${empty ? `<section class="empty-hero">
        <h2>Start your log</h2>
        <p>Search for movies you've already seen and tap <b>Seen</b> to count them. No date needed.</p>
        <p>Just watched something? Open it and tap <b>Log a watch</b> to put it in your diary.</p>
      </section>` : ''}
      ${recent.length ? `<section>
        <div class="section-head"><h2>Recently watched</h2><a href="#/diary">Diary</a></div>
        <div class="row-scroll">${recent.map((w) => {
          const m = s.movies[w.movieId] || { title: 'Unknown' };
          return `<a class="mini" href="#/movie/${w.movieId}">${poster(m.posterPath, m.title)}
            <span class="mini-meta">${w.rating ? stars(w.rating, { size: 'sm' }) : '<span class="muted">No rating</span>'}<span class="muted">${fmtDate(w.date)}</span></span></a>`;
        }).join('')}</div>
      </section>` : ''}
      ${wl.length ? `<section>
        <div class="section-head"><h2>Up next</h2><a href="#/watchlist">Watchlist</a></div>
        <div class="row-scroll">${wl.map((id) => {
          const m = s.movies[id] || { title: 'Unknown' };
          return `<a class="mini" href="#/movie/${id}">${poster(m.posterPath, m.title)}</a>`;
        }).join('')}</div>
      </section>` : ''}`;
    app.querySelector('#homeSearch').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = new FormData(e.target).get('q').trim();
      if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
    });
  };
  view.refresh = render;
  render();
}

// ---- Search ----------------------------------------------------------------

function search(view, _, params) {
  let q = params.get('q') || '';
  let results = [];
  let seq = 0;
  app.innerHTML = `
    <form class="searchbar" id="searchForm" role="search">
      <input type="search" name="q" placeholder="Search for a movie" aria-label="Search for a movie" autocomplete="off" value="${esc(q)}">
    </form>
    <div id="results"></div>`;
  const input = app.querySelector('input');
  const box = app.querySelector('#results');
  if (!q) input.focus();

  const renderResults = () => {
    if (!q) { box.innerHTML = tmdb.hasKey() ? '<p class="muted center">Type a title to search.</p>' : keyMissingBanner(); return; }
    if (!results.length) { box.innerHTML = `<p class="muted center">No movies found for “${esc(q)}”.</p>`; return; }
    box.innerHTML = `<ul class="results">${results.map((m) => {
      const watched = db.isWatched(m.id);
      const onWl = db.getEntry(m.id)?.watchlist;
      return `<li class="result">
        <a class="result-main" href="#/movie/${m.id}">
          ${poster(m.posterPath, m.title, 'w154', 'poster thumb')}
          <span class="result-text"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year)}</span>
          <span class="overview">${esc(m.overview)}</span></span>
        </a>
        <span class="result-actions">
          <button type="button" class="chip ${watched ? 'on' : ''}" data-act="seen" data-id="${m.id}" aria-pressed="${watched}">${watched ? '✓ Seen' : 'Seen'}</button>
          <button type="button" class="chip ${onWl ? 'on' : ''}" data-act="wl" data-id="${m.id}" aria-pressed="${!!onWl}">${onWl ? '✓ Watchlist' : '+ Watchlist'}</button>
        </span>
      </li>`;
    }).join('')}</ul>`;
  };

  const run = async () => {
    const mine = ++seq;
    if (!q) { results = []; renderResults(); return; }
    box.innerHTML = '<p class="muted center">Searching…</p>';
    try {
      const r = await tmdb.search(q);
      if (mine !== seq) return;
      results = r.results;
      renderResults();
    } catch (e) {
      if (mine === seq) box.innerHTML = errorText(e);
    }
  };

  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      q = input.value.trim();
      history.replaceState(null, '', q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
      run();
    }, 300);
  });
  app.querySelector('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); input.blur(); q = input.value.trim(); run(); });

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const m = results.find((r) => String(r.id) === id);
    b.disabled = true;
    try {
      await ensureSnapshot(id);
      if (b.dataset.act === 'seen') {
        if (db.watchesFor(id).length) { toast(`${m.title} is already in your diary`); }
        else {
          const was = !!db.getEntry(id)?.seen;
          const prevWl = !!db.getEntry(id)?.watchlist;
          db.setSeen(id, !was);
          if (!was) toast(`${m.title} counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`, () => { db.setSeen(id, false); if (prevWl) db.setWatchlist(id, true); });
        }
      } else {
        const on = !db.getEntry(id)?.watchlist;
        db.setWatchlist(id, on);
        if (on) toast(`Added ${m.title} to your watchlist`);
      }
    } catch (err) {
      toast("Couldn't reach TMDB to save that movie");
    }
    b.disabled = false;
  });

  view.refresh = () => { if (results.length) renderResults(); };
  run();
}

// ---- Movie -----------------------------------------------------------------

function movie(view, id) {
  let m = db.getMovie(id);
  const shell = () => {
    if (!m) { app.innerHTML = '<p class="muted center">Loading…</p>'; return; }
    const backdrop = tmdb.img(m.backdropPath, 'w1280');
    app.innerHTML = `
      <article class="movie">
        <div class="hero" ${backdrop ? `style="--backdrop:url('${backdrop}')"` : ''}>
          ${poster(m.posterPath, m.title, 'w342', 'poster big')}
          <div class="hero-text">
            <h1>${esc(m.title)} <span class="year">${esc(m.year)}</span></h1>
            ${m.directors?.length ? `<p class="by">Directed by ${m.directors.map((d) => esc(d.name)).join(', ')}</p>` : ''}
            <p class="facts">${[fmtRuntime(m.runtime), ...(m.genres || [])].filter(Boolean).map(esc).join(' · ')}</p>
          </div>
        </div>
        <section class="panel" id="status"></section>
        <section class="panel" id="history"></section>
        ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}
        ${m.overview ? `<p class="overview-full">${esc(m.overview)}</p>` : ''}
        ${m.cast?.length ? `<section><h2>Cast</h2><ul class="cast">${m.cast.slice(0, 10).map((c) => `<li><b>${esc(c.name)}</b><span class="muted">${esc(c.character)}</span></li>`).join('')}</ul></section>` : ''}
        <p class="muted small">Movie data from TMDB.${m.imdbId ? ` <a href="https://www.imdb.com/title/${esc(m.imdbId)}/" target="_blank" rel="noopener">IMDb</a>` : ''}</p>
      </article>`;
    renderStatus();
  };

  const renderStatus = () => {
    const box = app.querySelector('#status');
    if (!box) return;
    const e = db.getEntry(id) || {};
    const ws = db.watchesFor(id);
    const watched = db.isWatched(id);
    box.innerHTML = `
      <div class="rating-row">
        <span class="label">${watched ? 'Your rating' : 'Rate it'}</span>
        ${stars(e.rating, { interactive: true, size: 'lg' })}
        <span class="rating-num">${e.rating ? e.rating.toFixed(1) : ''}</span>
      </div>
      <div class="actions">
        <button type="button" class="btn primary" id="logBtn">${ws.length || e.seen ? 'Log a rewatch' : 'Log a watch'}</button>
        <button type="button" class="btn ${watched ? 'on' : ''}" id="seenBtn" aria-pressed="${watched}">${watched ? (ws.length ? `✓ Watched ${ws.length}×` : '✓ Seen') : 'Seen it'}</button>
        <button type="button" class="btn ${e.watchlist ? 'on' : ''}" id="wlBtn" aria-pressed="${!!e.watchlist}">${e.watchlist ? '✓ Watchlist' : '+ Watchlist'}</button>
      </div>
      <p class="muted small">${ws.length ? 'Dated watches go in your diary.' : e.seen ? "Counted as seen, no date. Log a watch to add it to your diary." : '“Seen it” counts the movie without a date. “Log a watch” adds a dated entry to your diary.'}</p>`;
    const keep = () => { if (m && m.fetchedAt) db.saveMovie(m); }; // store details with the library entry
    bindStars(box, () => db.getEntry(id)?.rating ?? null, (r) => {
      keep();
      if (!db.isWatched(id) && r) { db.setSeen(id, true); toast(`Rated and counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`); }
      db.setRating(id, r);
    });
    box.querySelector('#logBtn').onclick = () => openLog(m);
    box.querySelector('#seenBtn').onclick = () => {
      if (ws.length) { toast('This one is in your diary. Remove its diary entries to unmark it.'); return; }
      const prevWl = !!e.watchlist;
      keep();
      db.setSeen(id, !e.seen);
      if (!e.seen) toast(`Counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`, () => { db.setSeen(id, false); if (prevWl) db.setWatchlist(id, true); });
    };
    box.querySelector('#wlBtn').onclick = () => {
      if (!e.watchlist && watched) toast('Added to watchlist for a rewatch');
      keep();
      db.setWatchlist(id, !e.watchlist);
    };

    const hist = app.querySelector('#history');
    hist.hidden = !ws.length;
    hist.innerHTML = ws.length ? `<h2>Your diary</h2><ul class="watch-list">${ws.map((w, i) => `
      <li><button type="button" class="watch-row" data-watch="${w.id}">
        <span class="date">${fmtDate(w.date)}</span>
        ${w.rating ? stars(w.rating, { size: 'sm' }) : ''}
        ${i < ws.length - 1 || e.seen ? '<span class="tag">Rewatch</span>' : ''}
        ${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}
      </button></li>`).join('')}</ul>` : '';
    hist.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => openLog(m, db.getState().watches.find((w) => w.id === b.dataset.watch))));
  };

  view.refresh = renderStatus;
  shell();
  // Always fetch fresh details; fall back to the stored copy when offline.
  tmdb.details(id).then((snap) => {
    if (current !== view) return;
    m = snap;
    // Refresh the stored copy now and then, not on every visit (each save syncs).
    const stored = db.getMovie(id);
    if (db.getEntry(id) && (!stored || Date.now() - Date.parse(stored.fetchedAt || 0) > 30 * 864e5)) db.saveMovie(snap);
    shell();
  }).catch((e) => {
    if (current !== view) return;
    if (!m) app.innerHTML = errorText(e);
  });
}

// Log a new watch, or edit an existing one.
function openLog(m, existing = null) {
  const id = String(m.id);
  const priorWatched = db.isWatched(id) && !existing;
  let rating = existing ? existing.rating : (db.getEntry(id)?.rating ?? null);
  modal.innerHTML = `
    <form method="dialog" class="log-form">
      <header><h2>${existing ? 'Edit diary entry' : priorWatched ? 'Log a rewatch' : 'Log a watch'}</h2>
        <p class="muted">${esc(m.title)} ${esc(m.year)}</p></header>
      <label>Date watched <input type="date" name="date" required max="${todayStr()}" value="${existing ? existing.date : todayStr()}"></label>
      <div class="field"><span class="label">Rating</span><span id="logStars"></span><button type="button" class="link" id="clearRating">Clear</button></div>
      <label>Note <textarea name="note" rows="3" placeholder="Where, with who, what you thought (optional)">${esc(existing?.note || '')}</textarea></label>
      ${!existing && !db.isWatched(id) ? `<p class="muted small">Don't remember when you saw it? <button type="button" class="link" id="justSeen">Mark as seen without a date</button></p>` : ''}
      <footer>
        ${existing ? '<button type="button" class="btn danger" id="del">Delete</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" value="cancel" id="cancel">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </footer>
    </form>`;
  const form = modal.querySelector('form');
  const paintStars = () => {
    const s = modal.querySelector('#logStars');
    s.innerHTML = stars(rating, { interactive: true, size: 'lg' });
    bindStars(s, () => rating, (r) => { rating = r; paintStars(); });
  };
  paintStars();
  modal.querySelector('#clearRating').onclick = () => { rating = null; paintStars(); };
  modal.querySelector('#cancel').onclick = () => modal.close();
  const justSeen = modal.querySelector('#justSeen');
  if (justSeen) justSeen.onclick = () => {
    db.setSeen(id, true);
    if (rating) db.setRating(id, rating);
    modal.close();
    toast(`Counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`);
  };
  const del = modal.querySelector('#del');
  if (del) del.onclick = () => {
    const copy = { ...existing };
    db.deleteWatch(existing.id);
    modal.close();
    toast('Diary entry deleted', () => db.restoreWatch(copy));
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const date = fd.get('date');
    if (!date) return;
    if (existing) {
      db.updateWatch(existing.id, { date, rating, note: fd.get('note') });
      toast('Diary entry updated');
    } else {
      db.saveMovie(m);
      db.addWatch({ movieId: id, date, rating, note: fd.get('note') });
      const c = db.counts();
      toast(priorWatched ? `Rewatch logged · ${plural(c.thisYear, 'film')} in ${c.year}` : `Logged · ${plural(c.moviesSeen, 'movie')} seen`);
    }
    modal.close();
  });
  modal.showModal();
}

// ---- Diary -----------------------------------------------------------------

function diary(view) {
  const render = () => {
    const s = db.getState();
    const ws = [...s.watches].sort(db.byDateDesc);
    if (!ws.length) {
      app.innerHTML = `<h1>Diary</h1><section class="empty-hero"><p>Your diary holds every dated watch. Open a movie and tap <b>Log a watch</b> to add one.</p><p class="muted">Movies you marked as seen without a date count in your totals but stay out of the diary.</p></section>`;
      return;
    }
    // Which watches are rewatches: anything after the first dated watch, or any watch of a movie also marked seen.
    const seenBefore = new Set();
    const rewatch = new Set();
    for (const w of [...ws].reverse()) {
      if (seenBefore.has(w.movieId) || s.library[w.movieId]?.seen) rewatch.add(w.id);
      seenBefore.add(w.movieId);
    }
    const groups = new Map();
    for (const w of ws) {
      const k = w.date.slice(0, 7);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(w);
    }
    app.innerHTML = `<h1>Diary <span class="count">${plural(ws.length, 'entry', 'entries')}</span></h1>
      ${[...groups].map(([month, list]) => `
        <section class="month"><h2>${fmtMonth(month)} <span class="count">${plural(list.length, 'film')}</span></h2>
        <ul class="diary">${list.map((w) => {
          const m = s.movies[w.movieId] || { title: 'Unknown', id: w.movieId };
          return `<li><button type="button" class="diary-row" data-watch="${w.id}">
            <span class="day">${parseDate(w.date).getDate()}</span>
            ${poster(m.posterPath, m.title, 'w92', 'poster tiny')}
            <span class="diary-text"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year)}</span>
              <span class="diary-meta">${w.rating ? stars(w.rating, { size: 'sm' }) : ''}${rewatch.has(w.id) ? '<span class="tag">Rewatch</span>' : ''}</span>
              ${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}
            </span>
          </button></li>`;
        }).join('')}</ul></section>`).join('')}`;
    app.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => {
      const w = db.getState().watches.find((x) => x.id === b.dataset.watch);
      const m = db.getMovie(w.movieId) || { id: w.movieId, title: 'Unknown', year: '' };
      openDiaryEntry(w, m);
    }));
  };
  view.refresh = render;
  render();
}

function openDiaryEntry(w, m) {
  openLog(m, w);
  const header = modal.querySelector('header');
  header.insertAdjacentHTML('beforeend', `<a class="link" href="#/movie/${m.id}">Open movie page</a>`);
}

// ---- Watchlist -------------------------------------------------------------

function posterGrid(ids, { showRating = false } = {}) {
  const s = db.getState();
  return `<ul class="grid">${ids.map((id) => {
    const m = s.movies[id] || { title: 'Unknown' };
    const e = s.library[id] || {};
    return `<li><a href="#/movie/${id}" title="${esc(m.title)} ${esc(m.year)}">${poster(m.posterPath, m.title)}
      ${showRating ? `<span class="grid-meta">${e.rating ? stars(e.rating, { size: 'sm' }) : ''}</span>` : ''}</a></li>`;
  }).join('')}</ul>`;
}

function watchlist(view) {
  const render = () => {
    const ids = db.watchlistIds();
    app.innerHTML = `<h1>Watchlist <span class="count">${plural(ids.length, 'film')}</span></h1>
      ${ids.length ? posterGrid(ids) : '<section class="empty-hero"><p>Nothing here yet. Tap <b>+ Watchlist</b> on any movie you want to see.</p></section>'}`;
  };
  view.refresh = render;
  render();
}

// ---- Films (everything seen) ------------------------------------------------

const SORTS = {
  recent: 'Recently added',
  title: 'Title',
  rating: 'Your rating',
  year: 'Release year',
};

function films(view, _, params) {
  let sort = params.get('sort') || 'recent';
  const render = () => {
    const s = db.getState();
    const ids = [...db.watchedIds()];
    const last = (id) => {
      const ws = s.watches.filter((w) => w.movieId === id);
      const dates = ws.map((w) => w.createdAt).concat(s.library[id]?.seenMarkedAt || []);
      return dates.sort().pop() || '';
    };
    const title = (id) => (s.movies[id]?.title || '').toLowerCase();
    const cmp = {
      recent: (a, b) => last(b).localeCompare(last(a)),
      title: (a, b) => title(a).localeCompare(title(b)),
      rating: (a, b) => (s.library[b]?.rating || 0) - (s.library[a]?.rating || 0) || title(a).localeCompare(title(b)),
      year: (a, b) => (s.movies[b]?.year || '').localeCompare(s.movies[a]?.year || ''),
    }[sort];
    ids.sort(cmp);
    const c = db.counts();
    app.innerHTML = `<h1>Films <span class="count">${plural(ids.length, 'movie')} seen</span></h1>
      <div class="toolbar">
        <span class="muted small">${plural(c.diaryEntries, 'diary entry', 'diary entries')} · ${plural(c.rated, 'rated', 'rated')}</span>
        <label class="small">Sort <select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      ${ids.length ? posterGrid(ids, { showRating: true }) : '<section class="empty-hero"><p>Every movie you’ve seen lands here, dated or not. Search for one and tap <b>Seen</b>.</p></section>'}`;
    app.querySelector('#sort').onchange = (e) => { sort = e.target.value; history.replaceState(null, '', `#/films?sort=${sort}`); render(); };
  };
  view.refresh = render;
  render();
}

// ---- Settings --------------------------------------------------------------

function settings(view) {
  const render = async () => {
    const c = db.counts();
    let persisted = null;
    try { persisted = await navigator.storage?.persisted?.(); } catch {}
    const st = sync.getStatus();
    const when = st.at ? new Date(st.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const syncPanel = sync.isOn() ? `
      <section class="panel">
        <h2>Sync <span class="pill ${st.state}">${{ ok: 'On', syncing: 'Syncing…', offline: 'Offline', error: 'Problem' }[st.state] || 'On'}</span></h2>
        <p class="small">Your log is saved to your private GitHub repository <b>${esc(sync.repoName())}</b> and kept the same on every device where you've pasted your sync code.</p>
        <p class="small muted" id="syncLine">${st.state === 'error' || st.state === 'offline' ? esc(st.message) : when ? `Last synced ${esc(when)}.` : ''}</p>
        <div class="row"><button class="btn" id="syncNow" type="button">Sync now</button><button class="btn danger" id="syncOff" type="button">Turn off on this device</button></div>
      </section>` : `
      <section class="panel">
        <h2>Sync <span class="pill off">Off</span></h2>
        <p class="small">Right now your log lives only in this browser. Turn on sync and it is saved to a private space in your own GitHub account, automatically, and is the same on every phone and computer you use. A new phone just needs the same code pasted in.</p>
        <ol class="steps small">
          <li><b>Create the storage.</b> Open <a href="https://github.com/new?name=movie-tracker-data&visibility=private" target="_blank" rel="noopener">github.com/new</a>, name it <code>movie-tracker-data</code>, choose <b>Private</b>, and press <b>Create repository</b>.</li>
          <li><b>Create your sync code.</b> Open <a href="https://github.com/settings/personal-access-tokens/new?name=Reel+Log&amp;contents=write&amp;expires_in=none" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a>. Name it <code>Reel Log</code>. Set Expiration to <b>No expiration</b>. Under Repository access choose <b>Only select repositories</b> and pick <code>movie-tracker-data</code>. Under Permissions, add <b>Contents</b> and set it to <b>Read and write</b>. Press <b>Generate token</b> and copy the code that starts with <code>github_pat_</code>.</li>
          <li><b>Paste it here</b> and press Turn on. Do this once on each device.</li>
        </ol>
        <form id="syncForm" class="row">
          <input type="password" name="token" placeholder="Paste your sync code (github_pat_…)" autocomplete="off" aria-label="Sync code">
          <button class="btn primary" type="submit">Turn on</button>
        </form>
        <p id="syncLine" class="small muted">The code can only reach that one repository, and it is kept only on this device.</p>
      </section>`;
    app.innerHTML = `<h1>Settings</h1>
      ${syncPanel}
      <section class="panel">
        <h2>TMDB key</h2>
        <p class="small">Movie search uses The Movie Database, which is free for personal use. Create an account at <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">themoviedb.org</a>, then copy the <b>API Read Access Token</b> (or API Key) from <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">Settings → API</a> and paste it here. It's stored only on this device.</p>
        <form id="keyForm" class="row">
          <input type="password" name="key" placeholder="Paste your TMDB token or key" value="${esc(tmdb.getKey())}" autocomplete="off" aria-label="TMDB key">
          <button class="btn primary" type="submit">Save</button>
        </form>
        <p id="keyStatus" class="small muted">${tmdb.hasKey() ? 'A key is saved.' : 'No key saved yet.'}</p>
      </section>
      <section class="panel">
        <h2>Backup file</h2>
        <p class="small">An extra copy for your own peace of mind. Download saves your whole log as one file. Restore adds everything from a file back into your log.</p>
        <p class="small muted">${plural(c.moviesSeen, 'movie')} seen · ${plural(c.diaryEntries, 'diary entry', 'diary entries')} · ${plural(c.watchlist, 'film')} on watchlist</p>
        <div class="row">
          <button class="btn" id="exportBtn" type="button">Download backup</button>
          <label class="btn" for="importFile">Restore from backup</label>
          <input type="file" id="importFile" accept="application/json,.json" hidden>
        </div>
      </section>
      <p class="muted small center">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>`;
    const syncForm = app.querySelector('#syncForm');
    if (syncForm) syncForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const line = app.querySelector('#syncLine');
      const btn = syncForm.querySelector('button');
      btn.disabled = true;
      line.textContent = 'Checking with GitHub…';
      try {
        const repo = await sync.connect(new FormData(syncForm).get('token'));
        toast(`Sync is on · ${plural(db.counts().moviesSeen, 'movie')} seen`);
        render();
      } catch (err) {
        line.textContent = err.code === 'offline' ? "Couldn't reach GitHub. Check your connection and try again." : err.message;
        btn.disabled = false;
      }
    });
    const syncNowBtn = app.querySelector('#syncNow');
    if (syncNowBtn) syncNowBtn.onclick = async () => { syncNowBtn.disabled = true; await sync.syncNow(); render(); };
    const syncOff = app.querySelector('#syncOff');
    if (syncOff) syncOff.onclick = () => {
      if (!confirm('Stop syncing on this device? Your log stays here and in GitHub, but new changes on this device will not be saved to GitHub.')) return;
      sync.disconnect();
      render();
    };
    app.querySelector('#keyForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = app.querySelector('#keyStatus');
      tmdb.setKey(new FormData(e.target).get('key'));
      if (!tmdb.hasKey()) { status.textContent = 'Key removed.'; return; }
      status.textContent = 'Checking…';
      try { await tmdb.search('Alien'); status.textContent = '✓ Key works. You can search now.'; }
      catch (err) { status.textContent = err.message === 'BAD_KEY' ? 'TMDB rejected that key. Check you copied all of it.' : 'Saved, but TMDB could not be reached to check it.'; }
    });
    app.querySelector('#exportBtn').onclick = () => {
      const blob = new Blob([db.exportJson()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `reel-log-backup-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    app.querySelector('#importFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const preview = JSON.parse(text);
        const n = (preview.watches || []).length;
        if (!confirm(`Add everything from this backup to your log (${n} diary entries)? Nothing you already have is removed.`)) return;
        db.importJson(text);
        await db.flush();
        toast('Backup restored');
        render();
        return;
      } catch (err) {
        toast(err.message || 'Could not read that file');
      }
      e.target.value = '';
    };
  };
  view.refresh = null;
  render();
}

// Small cloud in the top bar that shows whether the log is safely synced.
const syncBadge = document.getElementById('syncBadge');
const SYNC_LABEL = { off: 'Sync is off', syncing: 'Syncing', ok: 'Synced', offline: 'Offline, will sync later', error: 'Sync problem' };
sync.onStatus((st) => {
  syncBadge.dataset.state = st.state;
  syncBadge.title = SYNC_LABEL[st.state];
  syncBadge.setAttribute('aria-label', SYNC_LABEL[st.state]);
});

// ---- Start -----------------------------------------------------------------

await db.load();
route();
sync.start();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
