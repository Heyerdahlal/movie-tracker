import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as sync from './sync.js';
import * as stats from './stats.js';
import * as ctx from './context.js';
import * as browseUi from './browse.js';
import * as studios from './studios.js';
import * as lists from './lists.js';
import * as alerts from './alerts.js';
import * as themes from './themes.js';
import * as top100 from './top100-page.js';
import * as badges from './badges.js';
import * as badgeDetail from './badge-detail.js';
import * as people from './people.js';
import * as partner from './partner.js';
import * as couple from './couple.js';
import * as nav from './nav.js';
import * as recs from './recs.js';
import * as tonight from './tonight.js';
import * as timeStats from './time.js';
import * as exporter from './export.js';
import * as watchnote from './watchnote.js';
import * as rank from './rank.js';
import * as recap from './recap.js';
import * as order from './order.js';
import * as match from './match.js';
import * as streams from './streams.js';
import * as offline from './offline.js';
import * as favs from './favs.js';
import * as historyPage from './history.js';
import * as checker from './check.js';
import * as wrapped from './wrapped.js';
import * as ys from './year-stats.js';
import * as onThisDay from './onthisday.js';
import * as worldmap from './worldmap.js';
import * as money from './money.js';
import * as heatmap from './heatmap.js';
import * as bingo from './bingo.js';
import * as crowd from './crowd.js';
import * as epmap from './epmap.js';
import * as milestones from './milestones.js';
import * as quiz from './quiz.js';
import * as blur from './blur.js';
import * as showdown from './showdown.js';
import * as degrees from './degrees.js';
import * as personality from './personality.js';
import * as xmas from './xmas.js';
import * as fun from './fun.js';
import * as homeLayout from './homelayout.js';
import * as films from './films.js';
import { goalPanel, goalRows, bindGoals, goalYearToSet } from './goals.js';
import * as goals from './goals.js';
import { app, modal, esc, todayStr, parseDate, fmtDate, fmtMonth, fmtRuntime, plural, fmtHours, epLabel, linkFor, langTag, altTitle, poster, stars, fmtScore, bindStars, toast, keyMissingBanner, errorText, ensureSnapshot, ensureShow, trailerButton } from './ui.js';


// ---- Router ----------------------------------------------------------------

let current = null; // { name, refresh }

function route() {
  const hash = location.hash.slice(1) || '/';
  const [path, qs] = hash.split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || 'home';
  const navName = { films: 'library', watchlist: 'library', favs: 'library', list: 'library', review: 'stats', browse: 'search', movie: '', show: '', person: '', collection: '', theme: '', top100: 'library', foryou: 'home', together: 'home', join: 'settings', recs: 'home', calendar: 'home', tonight: 'home', rewatch: 'home', rank: 'home', recap: 'stats', order: 'library', badge: 'badges', history: 'settings', check: 'settings', wrapped: 'stats', map: 'stats', bingo: 'home', crowd: 'stats', eps: '', people: 'stats', quiz: 'home', blur: 'home', showdown: 'home', degrees: 'home', personality: 'stats', advent: 'home', fun: 'home', layout: 'home', goals: 'stats' }[name] ?? name;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navName));
  if (modal.open) modal.close();
  const restoreScroll = nav.beforeRoute(name);
  const views = { home, search, movie, show, diary, library, watchlist: (v, _, p) => library(v, 'watchlist', p), films: (v, _, p) => library(v, 'films', p), shows: (v, _, p) => library(v, 'shows', p), favs: (v, _, p) => library(v, 'favs', p), stats: statsView, review, settings, browse: browseUi.browse, person: browseUi.personView, collection: browseUi.collectionView, theme: themes.themeView, top100: top100.top100View, list: lists.listView, badges: badges.badgesView, badge: badgeDetail.badgeView, foryou: people.forYouView, together: partner.togetherView, join: partner.joinView, recs: recs.recsView, calendar: recs.calendarView, tonight: tonight.tonightView, rewatch: tonight.rewatchView, rank: rank.rankView, recap: recap.recapView, order: order.orderView, history: historyPage.historyView, check: checker.checkView, wrapped: wrapped.wrappedView, map: worldmap.mapView, bingo: bingo.bingoView, crowd: crowd.crowdView, eps: epmap.epMapView, people: milestones.peopleView, quiz: quiz.quizView, blur: blur.blurView, showdown: showdown.showdownView, degrees: degrees.degreesView, personality: personality.personalityView, advent: xmas.adventView, fun: fun.funView, layout: homeLayout.layoutView, goals: goals.goalsView };
  const view = views[name] || home;
  if (current) current.dead = true; // views still loading check this and stop
  current = { name, refresh: null };
  view(current, parts[1], params);
  restoreScroll();
}

db.onChange(() => current?.refresh?.());
window.addEventListener('hashchange', route);

// The rating on one of your diary entries, marked while your partner can't see it.
function watchStars(w) {
  const r = db.watchRating(w);
  if (!r) return '';
  const hidden = match.isWaiting(w) ? ` <span class="small" title="Hidden from ${esc(partner.name())} until ${esc(partner.name())} rates it too">🤫</span>` : '';
  return stars(db.score(r), { size: 'sm' }) + hidden;
}

// ---- Home ------------------------------------------------------------------

function statTiles() {
  const c = db.counts();
  return `<section class="tiles six" aria-label="Your numbers">
    <a class="tile" href="#/library/films"><b>${c.moviesSeen.toLocaleString()}</b><span>movies seen</span></a>
    <a class="tile" href="#/library/shows"><b>${c.episodesSeen.toLocaleString()}</b><span>episodes seen</span></a>
    <a class="tile" href="#/stats"><b>${c.hours.toLocaleString()}</b><span>hours watched</span></a>
    <a class="tile" href="#/stats?p=${c.year}"><b>${c.thisYear.toLocaleString()}</b><span>films in ${c.year}</span></a>
    <a class="tile" href="#/stats?p=${c.year}"><b>${c.episodesThisYear.toLocaleString()}</b><span>episodes in ${c.year}</span></a>
    <a class="tile" href="#/library/watchlist"><b>${c.watchlist.toLocaleString()}</b><span>on watchlist</span></a>
  </section>`;
}

// Shows started but not finished (and not dropped), most recently watched first.
function continueWatching() {
  return [...db.showIds()]
    .filter((key) => !db.isDropped(key))
    .map((key) => ({ key, p: db.showProgress(key), t: db.lastActivity(key) }))
    .filter((x) => x.p.started && x.p.next && x.p.show)
    .sort((a, b) => b.t.localeCompare(a.t));
}

// Log the next episode. Used on Home, in alerts, in the Library and on the show page.
// Opens a short sheet so the rating, what it was watched on and who was there are
// asked every time. Platform and company start as last time for this show, so the
// usual case is still one more tap.
function logNextEpisode(key) {
  const p = db.showProgress(key);
  if (!p.next) return;
  openQuickEpisode(key, p);
}

// After logging episodes: say so, and when that finished the show, first ask for
// a rating of the whole show while it's fresh. Not for an old date, and not while
// more episodes are on the way. was: finished before this entry was saved.
const FRESH_DAYS = 14;
function afterEpisodes(key, was, date, msg, undo) {
  const p = db.showProgress(key);
  const fresh = (Date.now() - parseDate(date)) / 864e5 <= FRESH_DAYS;
  if (was || !p.finished || p.show?.nextAir || !fresh) { toast(msg, undo); return; }
  const had = db.score(db.getEntry(key)?.rating) || null;
  let rating = had;
  modal.innerHTML = `<form method="dialog" class="log-form rate-show">
      <header><h2>Rate the whole show?</h2><p class="muted">You finished ${esc(p.show.title)}${had ? `. You gave it ${fmtScore(had)}/10 before.` : ''}</p></header>
      <div class="field"><span class="label">Rating</span><span id="logStars"></span></div>
      <footer><span class="spacer"></span><button type="button" class="btn" id="skipRate">Not now</button><button type="submit" class="btn primary" id="saveRate">Save</button></footer>
    </form>`;
  const paint = () => {
    const el = modal.querySelector('#logStars');
    el.innerHTML = stars(rating, { interactive: true, size: 'lg' });
    bindStars(el, () => rating, (r) => { rating = r; paint(); });
    modal.querySelector('#saveRate').disabled = !rating;
  };
  paint();
  const skip = () => { modal.close(); toast(msg, undo); };
  modal.querySelector('#skipRate').onclick = skip;
  modal.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!rating) return;
    const before = db.captureEntry(key);
    modal.close();
    db.setRating(key, db.toStored(rating));
    toast(`${p.show.title} rated ${fmtScore(rating)}/10`, () => db.restoreEntry(key, before));
  });
  modal.showModal();
}

// The details of the last dated entry for this show, to start the quick sheet from.
function lastEpisodeContext(key) {
  const last = db.watchesFor(key).find((w) => w.where || w.service || w.with?.length);
  return last ? { where: last.where || '', service: last.service || '', with: last.with || [] } : null;
}

function openQuickEpisode(key, p) {
  const m = p.show;
  const { season, episode } = p.next;
  const label = epLabel(season, String(episode));
  const prev = lastEpisodeContext(key);
  let rating = null;
  modal.innerHTML = `
    <form method="dialog" class="log-form quick-ep">
      <header><h2>Watched ${esc(label)}</h2><p class="muted">${esc(m.title)}<span id="qeName"></span></p></header>
      <div class="field"><span class="label">Rating</span><span id="logStars"></span><button type="button" class="link" id="clearRating">Clear</button></div>
      ${prev ? '<p class="muted small">Where and with whom are filled in as last time. Change them if tonight was different.</p>' : ''}
      ${ctx.feelingField()}
      ${ctx.fields(prev, key)}
      <details class="qe-more"><summary class="muted small">Not just now, or add a note</summary>
        <div class="when-row"><label>Date watched <input type="date" name="date" max="${todayStr()}" value="${todayStr()}"></label>${ctx.timeField()}</div>
        <label>Note <textarea name="note" rows="2" placeholder="Optional"></textarea></label>
      </details>
      <footer>
        <button type="button" class="btn" id="cancel">Cancel</button>
        <span class="spacer"></span>
        <button type="submit" class="btn primary" id="qeSave">Log ${esc(label)}</button>
      </footer>
    </form>`;
  const form = modal.querySelector('form');
  const paintStars = () => {
    const el = modal.querySelector('#logStars');
    el.innerHTML = stars(rating, { interactive: true, size: 'lg' });
    bindStars(el, () => rating, (r) => { rating = r; paintStars(); });
  };
  paintStars();
  ctx.bind(form);
  modal.querySelector('#clearRating').onclick = () => { rating = null; paintStars(); };
  modal.querySelector('#cancel').onclick = () => modal.close();
  // Episode name, if TMDB has it (cached after the first look).
  tmdb.season(key, season).then((sd) => {
    const name = sd?.episodes?.find((x) => x.n === episode)?.name;
    const el = modal.querySelector('#qeName');
    if (name && el && modal.open) el.textContent = ` · ${name}`;
  }).catch(() => {});
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const date = form.elements.date.value || todayStr();
    const w = db.addEpisodeWatch({ showId: key, season, episodes: [episode], date, rating: db.toStored(rating), note: form.elements.note.value, ...ctx.read(form) });
    modal.close();
    const c = db.counts();
    const after = db.showProgress(key);
    afterEpisodes(key, p.finished, date, `${m.title} ${label} logged${rating ? ` · ${fmtScore(rating)}/10` : ''} · ${after.finished ? 'show finished! ' : ''}${plural(c.episodesSeen, 'episode')}`, () => db.deleteWatch(w.id));
  });
  modal.showModal();
  modal.querySelector('#qeSave').focus();
}

function continueCard({ key, p }) {
  const m = p.show;
  return `<div class="mini cw">
    <a href="${linkFor(key)}">${poster(m.posterPath, m.title)}</a>
    <span class="mini-meta"><span class="cw-next">${epLabel(p.next.season, String(p.next.episode))} next</span>
      <span class="bar" aria-label="${p.done} of ${p.total} episodes"><i style="width:${p.total ? Math.round((100 * p.done) / p.total) : 0}%"></i></span>
      <span class="muted">${p.done}/${p.total}</span></span>
    <button type="button" class="chip plus" data-next="${key}" aria-label="Log ${esc(m.title)} ${epLabel(p.next.season, String(p.next.episode))}">✓ Watched</button>
  </div>`;
}

function alertCard(a) {
  const m = a.show;
  const what = a.newSeason ? `Season ${a.next.season} is out` : `${plural(a.count, 'new episode')}`;
  return `<li class="alert-card">
    <a href="${linkFor(a.key)}" class="alert-main">${poster(m.posterPath, m.title, 'w92', 'poster thumb')}
      <span><b>${esc(m.title)}</b><span class="alert-what">${what}</span><span class="muted small">${a.newSeason && a.count > db.airedCount(m, a.next.season) ? `${plural(a.count, 'episode')} to catch up · ` : a.newSeason ? `${plural(a.count, 'episode')} · ` : ''}latest ${fmtDate(a.aired)}</span></span></a>
    <span class="alert-actions">
      <button type="button" class="chip plus" data-next="${a.key}" aria-label="Log ${esc(m.title)} ${epLabel(a.next.season, String(a.next.episode))}">+ ${epLabel(a.next.season, String(a.next.episode))}</button>
      <button type="button" class="link small" data-dismiss="${a.key}" aria-label="Hide this alert">Not now</button>
    </span>
  </li>`;
}

function home(view) {
  const render = () => {
    const s = db.getState();
    const recent = [...s.watches].sort(db.byDateDesc).slice(0, 8);
    const wl = watchnote.sortedWatchlist().slice(0, 12);
    const fresh = alerts.alerts();
    const freshKeys = new Set(fresh.map((a) => a.key));
    const cw = continueWatching().filter((x) => !freshKeys.has(x.key));
    const soon = alerts.upcoming(10);
    const year = String(new Date().getFullYear());
    const empty = db.watchedIds().size === 0 && wl.length === 0 && db.showIds().size === 0;
    const parts = {
      alerts: () => `${fresh.length ? `<section class="alerts">
        <div class="section-head"><h2>New for you <span class="count">${fresh.length}</span></h2></div>
        <ul class="alert-list">${fresh.map(alertCard).join('')}</ul>
      </section>` : ''}`,
      nextup: () => `${cw.length ? `<section class="next-up">
        <div class="section-head"><h2>Next up <span class="count">${cw.length}</span></h2><a href="#/library/shows">Shows</a></div>
        <p class="muted small">Tap Watched to log the next episode.</p>
        <div class="row-scroll">${cw.map(continueCard).join('')}</div>
      </section>` : ''}`,
      season: () => xmas.homeCard() + wrapped.homeCard(),
      onthisday: () => onThisDay.homeSection(),
      together: () => couple.homeSection() + match.homeSection(),
      streams: () => streams.homeSection(),
      recap: () => recap.homeCard(),
      numbers: () => statTiles(),
      goal: () => goalPanel(year, { compact: true }),
      watch: () => `<nav class="quick" aria-label="What to watch">
        <a href="#/tonight" ${tonight.rewatchOn() ? '' : 'class="wide"'}><b>Tonight</b><span>One pick for your time and mood</span></a>
        <a href="#/recs"><b>Recommended</b><span>Based on your top ratings</span></a>
        <a href="#/calendar"><b>Coming soon</b><span>New films from people you follow</span></a>
        ${tonight.rewatchOn() ? `<a href="#/rewatch"><b>Rewatch</b><span>Favourites you haven't seen in years</span></a>` : ''}
      </nav>`,
      fun: () => `<nav class="quick" aria-label="Fun"><a href="#/fun" class="wide"><b>Fun &amp; games</b><span>${esc(fun.homeLine())}</span></a></nav>`,
      more: () => `<nav class="quick" aria-label="More ways to log">
        <a href="#/browse"><b>Catch up</b><span>Tap through the biggest films and shows</span></a>
        <a href="#/browse?l=studio"><b>Studios</b><span>Everything from Disney, Pixar, Ghibli…</span></a>
        <a href="#/library/collections"><b>Collections</b><span>Franchises, themes, top lists</span></a>
        ${partner.homeLink()}
        <a href="#/badges"><b>Badges</b><span>${badges.summaryLine()}</span></a>
        <a href="#/library/lists"><b>Lists</b><span>${db.allLists().length ? plural(db.allLists().length, 'list') : 'Favourites and more'}</span></a>
        ${(() => { const gy = goalYearToSet(); return db.getGoal(gy) ? '' : `<button type="button" data-goal="${gy}"><b>Set a ${gy} goal</b><span>${gy === year ? 'Like 100 titles finished this year' : 'Get next year ready now'}</span></button>`; })()}
      </nav>`,
      picks: () => `${people.homeSection(people.homePicks(() => { if (!view.dead) render(); }))}`,
      recent: () => `${recent.length ? `<section>
        <div class="section-head"><h2>Recently watched</h2><a href="#/diary">Diary</a></div>
        <div class="row-scroll">${recent.map((w) => {
          const m = s.movies[w.movieId] || { title: 'Unknown' };
          const tv = db.isTv(w.movieId);
          return `<a class="mini" href="${linkFor(w.movieId)}">${poster(m.posterPath, m.title)}
            <span class="mini-meta">${tv ? `<span>${epLabel(w.season, w.eps)}</span>` : watchStars(w) || '<span class="muted">No rating</span>'}<span class="muted">${fmtDate(w.date)}</span></span></a>`;
        }).join('')}</div>
      </section>` : ''}`,
      coming: () => `${soon.length ? `<section>
        <div class="section-head"><h2>Coming up</h2></div>
        <div class="row-scroll">${soon.map((x) => `<a class="mini" href="${linkFor(x.key)}">${poster(x.show.posterPath, x.show.title)}<span class="mini-meta"><span class="cw-next">${x.premiere ? `Season ${x.season}` : epLabel(x.season, String(x.episode))}</span><span class="muted">${fmtDate(x.date)}</span></span></a>`).join('')}</div>
      </section>` : ''}`,
      rewatch: () => tonight.homeRewatch(),
      watchlist: () => `${wl.length ? `<section>
        <div class="section-head"><h2>On your watchlist</h2><a href="#/watchlist">Watchlist</a></div>
        <div class="row-scroll">${wl.map((id) => {
          const m = s.movies[id] || { title: 'Unknown' };
          return `<a class="mini" href="${linkFor(id)}">${poster(m.posterPath, m.title)}${watchnote.isMustSee(id) ? '<span class="mini-meta"><span class="tag must">★ Must see</span></span>' : ''}</a>`;
        }).join('')}</div>
      </section>` : ''}`,
    };
    app.innerHTML = `
      ${sync.isOn() ? '' : `<div class="banner">Your log is only saved on this device right now. <a href="#/settings">Turn on sync</a> so it's safe and follows you to any phone or computer.${empty ? '' : ' Got an invite code? Paste it in Settings.'}</div>`}
      ${!sync.isOn() && empty ? `<section class="panel">${partner.joinForm()}</section>` : ''}
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <form class="searchbar" id="homeSearch" role="search">
        <input type="search" name="q" placeholder="Search films and shows" aria-label="Search films and shows" autocomplete="off">
      </form>
      ${empty ? `<section class="empty-hero">
        <h2>Start your log</h2>
        <p>The fastest start: open <a href="#/browse">Catch up</a> and tap <b>Seen</b> on poster after poster. Or search for anything you've seen. No dates needed.</p>
        <p>Just watched something? Open it and tap <b>Log a watch</b> (or <b>Watched</b> for the next episode of a show) to put it in your diary.</p>
      </section>` : ''}
      ${homeLayout.arrange(parts)}
      <p class="center"><a class="btn small" href="#/layout">Choose what Home shows</a></p>`;
    app.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => logNextEpisode(b.dataset.next)));
    app.querySelectorAll('[data-dismiss]').forEach((b) => (b.onclick = () => {
      const a = fresh.find((x) => x.key === b.dataset.dismiss);
      if (!a) return;
      const prev = db.getEntry(a.key)?.alertOff;
      alerts.dismiss(a);
      toast(`Hidden until more of ${a.show.title} airs`, () => db.dismissAlert(a.key, prev || ''));
    }));
    bindGoals(app);
    streams.bindHome(app);
    recap.bindHome(app);
    partner.bindJoinForm(app, () => route());
    app.querySelector('#homeSearch').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = new FormData(e.target).get('q').trim();
      if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
    });
  };
  people.bindHide(app, view);
  view.refresh = render;
  render();
}

// ---- Search ----------------------------------------------------------------

const KINDS = { all: 'All', movie: 'Films', tv: 'Shows' };
const SEARCH_KINDS = { ...KINDS, person: 'People' };

// Typing "disney" or "ghibli" in search offers the whole studio, one tap away.
function studioMatches(q, kind) {
  if (kind === 'person') return '';
  const hits = studios.matchStudios(q);
  if (!hits.length) return '';
  const tab = (s) => (s.kind === 'tv' || (kind === 'tv' && s.kind === 'both') ? 'tv' : 'movie');
  return `<div class="studio-links">${hits.filter((s) => kind === 'all' || s.kind === 'both' || s.kind === kind).map((s) => `<a class="review-link studio-link" href="#/browse?${new URLSearchParams({ k: tab(s), l: 'studio', v: s.id })}"><span aria-hidden="true">${s.emoji}</span> Everything from ${esc(s.name)}<span class="muted small">Tap Seen on all you've watched →</span></a>`).join('')}</div>`;
}

function search(view, _, params) {
  let q = params.get('q') || '';
  let kind = params.get('kind') || 'all';
  let results = [];
  let local = false; // TMDB couldn't be reached: showing titles from your log
  let seq = 0;
  app.innerHTML = `
    <form class="searchbar" id="searchForm" role="search">
      <input type="search" name="q" placeholder="Search films and shows" aria-label="Search films and shows" autocomplete="off" value="${esc(q)}">
    </form>
    <div class="filter-row" role="group" aria-label="Show">${Object.entries(SEARCH_KINDS).map(([k, v]) => `<button type="button" class="chip ${k === kind ? 'sel' : ''}" data-kind="${k}" aria-pressed="${k === kind}">${v}</button>`).join('')}</div>
    <div id="results"></div>`;
  const input = app.querySelector('input');
  const box = app.querySelector('#results');
  if (!q) input.focus();
  const setUrl = () => history.replaceState(null, '', `#/search?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind !== 'all' ? { kind } : {}) })}`);

  const showChip = (r) => {
    const key = db.showKey(r.id);
    const p = db.getShow(key) ? db.showProgress(key) : null;
    if (p?.finished) return `<button type="button" class="chip on" data-act="seen" data-kind="tv" data-id="${r.id}" aria-pressed="true">✓ Seen</button>`;
    if (p?.started && db.isDropped(key)) return `<a class="chip" href="#/show/${r.id}">Dropped ${p.done}/${p.total}</a>`;
    if (p?.started) return `<a class="chip on" href="#/show/${r.id}">▶ ${p.done}/${p.total}</a>`;
    return `<button type="button" class="chip" data-act="seen" data-kind="tv" data-id="${r.id}" aria-pressed="false">Seen all</button>`;
  };

  const renderResults = () => {
    if (!q) { box.innerHTML = tmdb.hasKey() ? `<p class="muted center">Type a title or a name. Original and alternative titles work too, like 葬送のフリーレン or Sousou no Frieren.</p>
      <a class="review-link" href="#/browse">⚡ Catch up fast: browse the biggest films and shows by year, decade, genre, studio or franchise and tap Seen on each one</a>` : keyMissingBanner(); return; }
    const shown = results.filter((r) => kind === 'all' || r.kind === kind);
    const studioLinks = studioMatches(q, kind);
    if (!shown.length) { box.innerHTML = `${studioLinks}<p class="muted center">No ${kind === 'tv' ? 'shows' : kind === 'movie' ? 'movies' : 'movies or shows'} found for “${esc(q)}”.</p>`; return; }
    box.innerHTML = `${studioLinks}${local ? `<div class="banner">Can't reach TMDB${navigator.onLine ? '' : " (you're offline)"}, so these are titles already in your log. You can still log them.</div>` : ''}<ul class="results">${shown.map((m) => {
      if (m.kind === 'person') return `<li class="result"><a class="result-main" href="#/person/${m.id}">
          ${m.profilePath ? `<img class="poster thumb" src="${tmdb.img(m.profilePath, 'w154')}" alt="" loading="lazy">` : poster(null, m.title, 'w154', 'poster thumb')}
          <span class="result-text"><b>${esc(m.title)}</b> <span class="tag">${esc(m.department || 'Person')}</span>
          <span class="overview">${esc(m.knownFor.join(', '))}</span></span></a></li>`;
      const tv = m.kind === 'tv';
      const key = tv ? db.showKey(m.id) : String(m.id);
      const watched = !tv && db.isWatched(m.id);
      const onWl = db.getEntry(key)?.watchlist;
      return `<li class="result">
        <a class="result-main" href="${tv ? `#/show/${m.id}` : `#/movie/${m.id}`}">
          ${poster(m.posterPath, m.title, 'w154', 'poster thumb')}
          <span class="result-text"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year)}</span> ${tv ? '<span class="tag tv">TV</span>' : ''} ${langTag(m.originalLanguage)}
          ${altTitle(m)}
          <span class="overview">${esc(m.overview)}</span></span>
        </a>
        <span class="result-actions">
          ${tv ? showChip(m) : `<button type="button" class="chip ${watched ? 'on' : ''}" data-act="seen" data-kind="movie" data-id="${m.id}" aria-pressed="${watched}">${watched ? '✓ Seen' : 'Seen'}</button>`}
          <button type="button" class="chip ${onWl ? 'on' : ''}" data-act="wl" data-kind="${m.kind}" data-id="${m.id}" aria-pressed="${!!onWl}">${onWl ? '✓ Watchlist' : '+ Watchlist'}</button>
        </span>
      </li>`;
    }).join('')}</ul>`;
  };

  const run = async () => {
    const mine = ++seq;
    if (!q) { results = []; renderResults(); return; }
    box.innerHTML = '<p class="muted center">Searching…</p>';
    try {
      const r = kind === 'tv' ? { results: await tmdb.searchShows(q) } : kind === 'person' ? { results: await tmdb.searchPeople(q) } : await tmdb.searchAll(q);
      if (mine !== seq) return;
      results = r.results;
      local = false;
      renderResults();
    } catch (e) {
      if (mine !== seq) return;
      const found = e.message === 'NO_KEY' || e.message === 'BAD_KEY' ? [] : offline.localSearch(q, kind);
      if (found.length) { results = found; local = true; renderResults(); } else box.innerHTML = errorText(e);
    }
  };

  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { q = input.value.trim(); setUrl(); run(); }, 300);
  });
  app.querySelector('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); input.blur(); q = input.value.trim(); run(); });
  app.querySelectorAll('[data-kind]').forEach((b) => (b.onclick = () => {
    const was = kind;
    kind = b.dataset.kind;
    app.querySelectorAll('.filter-row .chip').forEach((c) => { c.classList.toggle('sel', c.dataset.kind === kind); c.setAttribute('aria-pressed', c.dataset.kind === kind); });
    setUrl();
    // "Shows" asks TMDB for TV only, so long anime lists aren't crowded out by movies.
    if (kind === 'tv' || was === 'tv' || kind === 'person' || was === 'person') run(); else renderResults();
  }));

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const tv = b.dataset.kind === 'tv';
    const m = results.find((r) => String(r.id) === id && r.kind === b.dataset.kind);
    b.disabled = true;
    try {
      if (tv) {
        await ensureShow(id);
        const key = db.showKey(id);
        if (b.dataset.act === 'seen') {
          if (db.showProgress(key).finished) { location.hash = `#/show/${id}`; return; }
          const before = { ...(db.getEntry(key)?.eps || {}) };
          const prevWl = !!db.getEntry(key)?.watchlist;
          const added = db.markAllAired(key);
          toast(`${m.title}: ${plural(added, 'episode')} counted · ${plural(db.counts().episodesSeen, 'episode')} total`, () => db.restoreEps(key, before, prevWl));
        } else {
          const on = !db.getEntry(key)?.watchlist;
          const before = db.captureEntry(key);
          db.setWatchlist(key, on);
          toast(on ? `Added ${m.title} to your watchlist` : `${m.title} taken off your watchlist`, () => db.restoreEntry(key, before));
        }
      } else {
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
          const before = db.captureEntry(id);
          db.setWatchlist(id, on);
          toast(on ? `Added ${m.title} to your watchlist` : `${m.title} taken off your watchlist`, () => db.restoreEntry(id, before));
        }
      }
    } catch (err) {
      toast(`Couldn't reach TMDB to save that ${tv ? 'show' : 'movie'}`);
    }
    b.disabled = false;
  });

  view.refresh = () => { if (results.length) renderResults(); };
  run();
}

// ---- Movie -----------------------------------------------------------------

const personA = (d) => (d.id ? `<a class="person-link" href="#/person/${d.id}">${esc(d.name)}</a>` : esc(d.name));

function castList(cast) {
  if (!cast?.length) return '';
  return `<section><h2>Cast</h2><ul class="cast">${cast.slice(0, 10).map((c) => `<li>${c.id ? `<a class="person-link" href="#/person/${c.id}"><b>${esc(c.name)}</b></a>` : `<b>${esc(c.name)}</b>`}<span class="muted">${esc(c.character)}</span></li>`).join('')}</ul></section>`;
}

function movie(view, id) {
  view.partnerKey = String(id);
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
            ${altTitle(m)}
            ${m.directors?.length ? `<p class="by">Directed by ${m.directors.map(personA).join(', ')}</p>` : ''}
            <p class="facts">${[fmtRuntime(m.runtime), ...(m.genres || [])].filter(Boolean).map(esc).join(' · ')}</p>
            ${trailerButton(m)}
          </div>
        </div>
        <section class="panel" id="status"></section>
        ${partner.titlePanel(String(id))}
        <section class="panel" id="history"></section>
        ${m.collection ? `<a class="coll-link" href="#/collection/${m.collection.id}" id="collLink">Part of <b>${esc(m.collection.name)}</b> <span class="muted"></span> →</a>` : ''}
        <section class="panel" id="providers" hidden></section>
        ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}
        ${m.overview ? `<p class="overview-full">${esc(m.overview)}</p>` : ''}
        ${castList(m.cast)}
        <p class="muted small">Movie data from TMDB.${m.imdbId ? ` <a href="https://www.imdb.com/title/${esc(m.imdbId)}/" target="_blank" rel="noopener">IMDb</a>` : ''}</p>
      </article>`;
    renderStatus();
    browseUi.providersPanel(app.querySelector('#providers'), String(id));
    paintCollLink();
  };

  const paintCollLink = () => {
    const a = app.querySelector('#collLink .muted');
    if (!a || !m.collection) return;
    const s = db.getState();
    const seen = [...db.watchedIds()].filter((k) => s.movies[k]?.collection?.id === m.collection.id).length;
    if (seen) a.textContent = `· you've seen ${seen}`;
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
        ${stars(db.score(e.rating), { interactive: true, size: 'lg' })}
        <span class="rating-num">${e.rating ? `${fmtScore(db.score(e.rating))}<small>/10</small>` : ''}</span>
      </div>
      <div class="actions">
        <button type="button" class="btn primary" id="logBtn">${ws.length || e.seen ? 'Log a rewatch' : 'Log a watch'}</button>
        <button type="button" class="btn ${watched ? 'on' : ''}" id="seenBtn" aria-pressed="${watched}">${watched ? (ws.length ? `✓ Watched ${ws.length}×` : '✓ Seen') : 'Seen it'}</button>
        <button type="button" class="btn ${e.watchlist ? 'on' : ''}" id="wlBtn" aria-pressed="${!!e.watchlist}">${e.watchlist ? '✓ Watchlist' : '+ Watchlist'}</button>
        ${favs.button(String(id))}
      </div>
      ${match.titleSecret(String(id))}
      ${watchnote.panel(String(id))}
      ${lists.listChips(String(id))}
      ${order.titleLine(String(id))}
      <p class="muted small">${ws.length ? 'Dated watches go in your diary.' : e.seen ? "Counted as seen, no date. Log a watch to add it to your diary." : '“Seen it” counts the movie without a date. “Log a watch” adds a dated entry to your diary.'}</p>`;
    const keep = () => { if (m && m.fetchedAt) db.saveMovie(m); }; // store details with the library entry
    lists.bindListChips(box, String(id), keep);
    watchnote.bind(box, String(id), keep);
    favs.bind(box, String(id), keep);
    bindStars(box, () => db.score(db.getEntry(id)?.rating), (r) => {
      keep();
      const before = db.captureEntry(id);
      const undo = () => db.restoreEntry(id, before);
      if (!db.isWatched(id) && r) { db.setSeen(id, true); db.setRating(id, db.toStored(r)); toast(`Rated ${fmtScore(r)}/10 and counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`, undo); return; }
      db.setRating(id, db.toStored(r));
      toast(r ? `Rated ${fmtScore(r)}/10` : 'Rating cleared', undo);
    });
    box.querySelector('#logBtn').onclick = () => openLog(m);
    box.querySelector('#seenBtn').onclick = () => {
      if (ws.length) { toast('This one is in your diary. Remove its diary entries to unmark it.'); return; }
      const prevWl = !!e.watchlist;
      keep();
      const before = db.captureEntry(id);
      db.setSeen(id, !e.seen);
      toast(e.seen ? `No longer counted as seen · ${plural(db.counts().moviesSeen, 'movie')}` : `Counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`, () => db.restoreEntry(id, before));
    };
    box.querySelector('#wlBtn').onclick = () => {
      keep();
      const before = db.captureEntry(id);
      db.setWatchlist(id, !e.watchlist);
      toast(e.watchlist ? `Taken off your watchlist · ${plural(db.counts().watchlist, 'title')} left` : watched ? 'Added to watchlist for a rewatch' : `On your watchlist · ${plural(db.counts().watchlist, 'title')}`, () => db.restoreEntry(id, before));
    };

    const hist = app.querySelector('#history');
    hist.hidden = !ws.length;
    hist.innerHTML = ws.length ? `<h2>Your diary</h2><ul class="watch-list">${ws.map((w, i) => `
      <li><button type="button" class="watch-row" data-watch="${w.id}">
        <span class="date">${fmtDate(w.date)}</span>
        ${watchStars(w)}
        ${i < ws.length - 1 || e.seen ? '<span class="tag">Rewatch</span>' : ''}
        ${ctx.summary(w) ? `<span class="ctx-line">${esc(ctx.summary(w))}</span>` : ''}
        ${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}
      </button></li>`).join('')}</ul>` : '';
    hist.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => openLog(m, db.getState().watches.find((w) => w.id === b.dataset.watch))));
  };

  view.refresh = () => { renderStatus(); paintCollLink(); };
  shell();
  // Always fetch fresh details; fall back to the stored copy when offline.
  tmdb.details(id).then((snap) => {
    if (current !== view) return;
    m = snap;
    // Refresh the stored copy now and then, not on every visit (each save syncs).
    const stored = db.getMovie(id);
    if (db.getEntry(id) && (!stored || stored.partial || stored.collection === undefined || stored.kw === undefined || Date.now() - Date.parse(stored.fetchedAt || 0) > 30 * 864e5)) db.saveMovie(snap);
    shell();
  }).catch((e) => {
    if (current !== view) return;
    if (!m) app.innerHTML = errorText(e);
  });
}

// Undo an edit to a diary entry: put every field back as it was.
function undoEdit(old) {
  const patch = { date: old.date, rating: old.rating || null, note: old.note || '', where: old.where || '', service: old.service || '', with: old.with || [], price: old.price || '', time: old.time || '', felt: old.felt || [] };
  if (old.kind === 'tv') Object.assign(patch, { season: old.season, eps: old.eps });
  db.updateWatch(old.id, patch);
}

// Log a new watch, or edit an existing one.
// from: your partner's entry for the same evening, to start from (see couple.js).
function openLog(m, existing = null, from = null) {
  const id = String(m.id);
  const priorWatched = db.isWatched(id) && !existing;
  let rating = db.score(existing ? db.watchRating(existing) : db.getEntry(id)?.rating); // out of 10 while editing
  modal.innerHTML = `
    <form method="dialog" class="log-form">
      <header><h2>${from ? esc(from.title) : existing ? 'Edit diary entry' : priorWatched ? 'Log a rewatch' : 'Log a watch'}</h2>
        <p class="muted">${esc(m.title)} ${esc(m.year)}</p>${from ? `<p class="small">${esc(from.text)}</p>` : ''}</header>
      <div class="when-row"><label>Date watched <input type="date" name="date" required max="${todayStr()}" value="${existing ? existing.date : from?.date || todayStr()}"></label>${ctx.timeField(existing || from, !existing)}</div>
      <div class="field"><span class="label">Rating</span><span id="logStars"></span><button type="button" class="link" id="clearRating">Clear</button></div>
      ${ctx.feelingField(existing)}
      ${ctx.fields(existing || from, id)}
      ${existing ? '' : match.secretHint()}
      <label>Note <textarea name="note" rows="3" placeholder="What you thought (optional)">${esc(existing?.note || '')}</textarea></label>
      ${!existing && !from && !db.isWatched(id) ? `<p class="muted small">Don't remember when you saw it? <button type="button" class="link" id="justSeen">Mark as seen without a date</button></p>` : ''}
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
  ctx.bind(form);
  modal.querySelector('#clearRating').onclick = () => { rating = null; paintStars(); };
  modal.querySelector('#cancel').onclick = () => modal.close();
  const justSeen = modal.querySelector('#justSeen');
  if (justSeen) justSeen.onclick = () => {
    const before = db.captureEntry(id);
    db.setSeen(id, true);
    if (rating) db.setRating(id, db.toStored(rating));
    modal.close();
    toast(`Counted as seen · ${plural(db.counts().moviesSeen, 'movie')}`, () => db.restoreEntry(id, before));
  };
  match.bindSecretHint(form);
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
      const before = db.captureEntry(id);
      const old = { ...existing }; // saving changes the entry itself
      db.updateWatch(existing.id, { date, rating: db.toStored(rating), note: fd.get('note'), ...ctx.read(form) });
      toast('Diary entry updated', () => { undoEdit(old); db.restoreEntry(id, before); });
    } else {
      if (m.fetchedAt) db.saveMovie(m);
      else if (from) db.saveMovieLite(m);
      const before = db.captureEntry(id);
      const extra = ctx.read(form);
      // Watched with your partner: they can't see the rating until they rate too.
      const secret = rating && match.secretFor(extra.with, id);
      const w = db.addWatch({ movieId: id, date, rating: db.toStored(rating), note: fd.get('note'), ...extra });
      if (secret) match.setSecret(id, date, db.toStored(rating));
      const unanswer = from?.saved(w);
      const c = db.counts();
      const undo = () => { unanswer?.(); db.deleteWatch(w.id); db.restoreEntry(id, before); if (secret) match.clearSecret(id, date); };
      toast(`${priorWatched ? `Rewatch logged · ${plural(c.thisYear, 'film')} in ${c.year}` : `Logged · ${plural(c.moviesSeen, 'movie')} seen`}${secret ? ` · rating hidden from ${partner.name()}` : ''}${navigator.onLine ? '' : ' · saved offline'}`, undo);
    }
    modal.close();
  });
  modal.showModal();
}

// ---- Show --------------------------------------------------------------------

const tapModeKey = 'tapMode';
const getTapMode = () => { try { return localStorage.getItem(tapModeKey) || 'one'; } catch { return 'one'; } };
const setTapMode = (v) => { try { localStorage.setItem(tapModeKey, v); } catch {} };

function show(view, id, params) {
  const key = db.showKey(id);
  view.partnerKey = key;
  let m = db.getShow(key);
  let seasonN = params?.has('s') ? Number(params.get('s')) : null;
  const seasonData = {}; // n -> details from TMDB (episode names, air dates)
  let tapMode = getTapMode();

  const pickSeason = () => {
    if (seasonN != null && m?.seasons?.some((x) => x.n === seasonN)) return seasonN;
    const p = db.showProgress(key, m);
    return p.next?.season ?? (m?.seasons?.find((x) => x.n > 0)?.n ?? m?.seasons?.[0]?.n ?? 1);
  };

  const shell = () => {
    if (!m) { app.innerHTML = '<p class="muted center">Loading…</p>'; return; }
    const backdrop = tmdb.img(m.backdropPath, 'w1280');
    const years = m.year ? `${m.year}${m.endYear && m.endYear !== m.year ? `–${m.endYear}` : m.endYear ? '' : '–'}` : '';
    app.innerHTML = `
      <article class="movie show">
        <div class="hero" ${backdrop ? `style="--backdrop:url('${backdrop}')"` : ''}>
          ${poster(m.posterPath, m.title, 'w342', 'poster big')}
          <div class="hero-text">
            <h1>${esc(m.title)} <span class="year">${esc(years)}</span></h1>
            ${altTitle(m)}
            ${m.creators?.length ? `<p class="by">Created by ${m.creators.map(personA).join(', ')}</p>` : ''}
            <p class="facts">${[plural(m.numberOfSeasons || (m.seasons || []).filter((x) => x.n > 0).length, 'season'), m.numberOfEpisodes ? plural(m.numberOfEpisodes, 'episode') : '', m.episodeRuntime ? `~${m.episodeRuntime}m` : '', ...(m.genres || [])].filter(Boolean).map(esc).join(' · ')}</p>
            <p class="facts">${[...(m.networks || []), m.status && m.status !== 'Returning Series' ? m.status : m.nextAir?.date ? `Next episode ${fmtDate(m.nextAir.date)}` : ''].filter(Boolean).map(esc).join(' · ')} ${langTag(m.originalLanguage)}</p>
            ${trailerButton(m)}
            <a class="chip ep-map-link" href="#/eps/${esc(String(m.id))}">▦ Episode ratings</a>
          </div>
        </div>
        <div id="alertBox"></div>
        <section class="panel" id="status"></section>
        ${partner.titlePanel(key)}
        <section class="panel" id="seasons"></section>
        <section class="panel" id="history"></section>
        <section class="panel" id="providers" hidden></section>
        ${m.overview ? `<p class="overview-full">${esc(m.overview)}</p>` : ''}
        ${castList(m.cast)}
        <p class="muted small">Show data from TMDB.${m.imdbId ? ` <a href="https://www.imdb.com/title/${esc(m.imdbId)}/" target="_blank" rel="noopener">IMDb</a>` : ''}</p>
      </article>`;
    renderAll();
  };

  const keep = () => { if (m && m.fetchedAt && !db.getShow(key)) db.saveShow(m); };

  const renderStatus = () => {
    const box = app.querySelector('#status');
    if (!box) return;
    const e = db.getEntry(key) || {};
    const p = db.showProgress(key, m);
    const nextName = p.next && seasonData[p.next.season]?.episodes.find((x) => x.n === p.next.episode)?.name;
    const pct = p.total ? Math.round((100 * p.done) / p.total) : 0;
    const dropped = p.started && !p.finished && e.dropped;
    box.innerHTML = `
      <div class="rating-row">
        <span class="label">${p.started ? 'Your rating' : 'Rate it'}</span>
        ${stars(db.score(e.rating), { interactive: true, size: 'lg' })}
        <span class="rating-num">${e.rating ? `${fmtScore(db.score(e.rating))}<small>/10</small>` : ''}</span>
      </div>
      <div class="progress">
        <div class="progress-top"><b>${p.started ? `${p.done.toLocaleString()} of ${plural(p.total, 'episode')}` : 'Not started'}</b><span class="muted">${p.started ? `${pct}%` : p.total ? plural(p.total, 'episode') + ' aired' : ''}</span></div>
        <span class="bar big"><i style="width:${pct}%"></i></span>
        ${dropped ? `<p class="dropped-note"><b>Dropped</b> ${fmtDate(todayStr(new Date(e.dropped)))}. Out of Continue watching and alerts. Your ${plural(p.episodesSeen, 'episode')} still count.</p>` : `<p class="muted small">${p.finished ? (m.nextAir ? `All caught up. Next episode ${m.nextAir.date ? fmtDate(m.nextAir.date) : 'announced'}.` : 'All caught up.') : p.next ? `Up next: ${epLabel(p.next.season, String(p.next.episode))}${nextName ? ` · ${esc(nextName)}` : ''}` : ''}</p>`}
      </div>
      <div class="actions">
        ${dropped ? '<button type="button" class="btn primary" id="dropBtn">Pick it back up</button>' : ''}
        ${p.next && !dropped ? `<button type="button" class="btn primary" id="nextBtn">Watched ${epLabel(p.next.season, String(p.next.episode))}</button>` : ''}
        <button type="button" class="btn ${p.next ? '' : 'primary'}" id="logEpsBtn">Log episodes…</button>
        <button type="button" class="btn ${p.finished ? 'on' : ''}" id="allBtn" aria-pressed="${p.finished}">${p.finished ? '✓ Seen it all' : 'Seen it all'}</button>
        <button type="button" class="btn ${e.watchlist ? 'on' : ''}" id="wlBtn" aria-pressed="${!!e.watchlist}">${e.watchlist ? '✓ Watchlist' : '+ Watchlist'}</button>
        ${favs.button(key)}
        ${p.started && !p.finished && !dropped ? '<button type="button" class="btn" id="dropBtn">Stop watching</button>' : ''}
      </div>
      ${watchnote.panel(key)}
      ${lists.listChips(key)}
      <p class="muted small">${p.next && !dropped ? `“Watched” puts the next episode in your diary, with a quick rating and where and with whom. ` : ''}“Seen it all” counts every aired episode without a date.${p.started && !p.finished && !dropped ? ' “Stop watching” drops the show: it leaves Continue watching and alerts, and your episodes still count.' : ''}</p>`;
    lists.bindListChips(box, key, keep);
    watchnote.bind(box, key, keep);
    favs.bind(box, key, keep);
    bindStars(box, () => db.score(db.getEntry(key)?.rating), (r) => {
      keep();
      const before = db.captureEntry(key);
      db.setRating(key, db.toStored(r));
      toast(r ? `Rated ${fmtScore(r)}/10` : 'Rating cleared', () => db.restoreEntry(key, before));
    });
    const ab = app.querySelector('#alertBox');
    const al = alerts.alerts().find((x) => x.key === key);
    if (ab) ab.innerHTML = al ? `<div class="banner new-banner">✨ ${al.newSeason ? `Season ${al.next.season} is out` : plural(al.count, 'new episode')} since you last watched.</div>` : '';
    const nb = box.querySelector('#nextBtn');
    if (nb) nb.onclick = () => { keep(); logNextEpisode(key); };
    box.querySelector('#logEpsBtn').onclick = () => { keep(); openEpisodeLog(m, { season: pickSeason(), seasonData }); };
    box.querySelector('#allBtn').onclick = () => {
      keep();
      const before = JSON.parse(JSON.stringify(db.getEntry(key)?.eps || {}));
      const prevWl = !!e.watchlist;
      if (p.finished) {
        if (!confirm(`Unmark the episodes of ${m.title} you counted without a date? Dated diary entries stay.`)) return;
        db.restoreEps(key, {});
        toast('Undated episodes cleared', () => db.restoreEps(key, before, prevWl));
        return;
      }
      const prevDropped = !!e.dropped;
      const added = db.markAllAired(key);
      toast(`${plural(added, 'episode')} counted · ${plural(db.counts().episodesSeen, 'episode')} total`, () => { db.restoreEps(key, before, prevWl); if (prevDropped) db.setDropped(key, true); });
    };
    const db2 = box.querySelector('#dropBtn');
    if (db2) db2.onclick = () => {
      keep();
      const prevWl = !!e.watchlist;
      if (dropped) {
        db.setDropped(key, false);
        toast(`${m.title} is back in Continue watching`, () => db.setDropped(key, true));
      } else {
        db.setDropped(key, true);
        toast(`Dropped ${m.title} · your ${plural(p.episodesSeen, 'episode')} still count`, () => { db.setDropped(key, false); if (prevWl) db.setWatchlist(key, true); });
      }
    };
    box.querySelector('#wlBtn').onclick = () => {
      keep();
      const before = db.captureEntry(key);
      db.setWatchlist(key, !e.watchlist);
      toast(e.watchlist ? `Taken off your watchlist · ${plural(db.counts().watchlist, 'title')} left` : `On your watchlist · ${plural(db.counts().watchlist, 'title')}`, () => db.restoreEntry(key, before));
    };
  };

  const renderSeasons = () => {
    const box = app.querySelector('#seasons');
    if (!box) return;
    const seasons = [...(m.seasons || [])].filter((x) => x.episodes > 0 || x.n > 0).sort((a, b) => (a.n === 0) - (b.n === 0) || a.n - b.n);
    if (!seasons.length) { box.hidden = true; return; }
    const n = pickSeason();
    const seen = db.seenEpisodes(key);
    const undated = db.undatedEps(key);
    const dated = new Map();
    for (const w of db.watchesFor(key)) if (Number(w.season) === n) for (const x of db.parseRanges(w.eps)) if (!dated.has(x)) dated.set(x, w);
    const sd = seasonData[n];
    const meta = seasons.find((x) => x.n === n);
    const today = todayStr();
    const aired = db.airedCount(m, n);
    const eps = sd ? sd.episodes : Array.from({ length: meta?.episodes || 0 }, (_, i) => ({ n: i + 1, name: '', airDate: null }));
    const isAired = (ep) => (sd ? !ep.airDate || ep.airDate <= today : ep.n <= aired);
    const set = seen.get(n) || new Set();
    const airedEps = eps.filter(isAired);
    const seenHere = airedEps.filter((ep) => set.has(ep.n)).length;
    const grid = eps.length > 30;
    box.innerHTML = `
      <div class="season-tabs" role="tablist">${seasons.map((x) => {
        const a = db.airedCount(m, x.n);
        const have = [...(seen.get(x.n) || [])].filter((k) => k <= (a || x.episodes)).length;
        const done = a > 0 && have >= a;
        return `<button type="button" role="tab" class="chip ${x.n === n ? 'sel' : ''} ${done ? 'on' : ''}" data-season="${x.n}" aria-selected="${x.n === n}">${x.n === 0 ? 'Specials' : `S${x.n}`}${done ? ' ✓' : have ? ` ${have}/${a}` : ''}</button>`;
      }).join('')}</div>
      <div class="season-head">
        <div><h2>${esc(meta?.name || `Season ${n}`)}</h2><p class="muted small">${[meta?.airDate?.slice(0, 4), `${seenHere} of ${plural(airedEps.length, 'episode')} seen`, db.runtimeFor(m, n) ? `~${db.runtimeFor(m, n)}m each` : ''].filter(Boolean).join(' · ')}</p></div>
        <div class="row">
          <button type="button" class="chip ${seenHere && seenHere >= airedEps.length ? 'on' : ''}" id="seasonAll">${seenHere && seenHere >= airedEps.length ? '✓ Season seen' : 'Mark season seen'}</button>
        </div>
      </div>
      <div class="tap-mode small" role="group" aria-label="Tapping an episode">
        <span class="muted">Tap marks</span>
        <button type="button" class="chip ${tapMode === 'one' ? 'sel' : ''}" data-mode="one">that episode</button>
        <button type="button" class="chip ${tapMode === 'upto' ? 'sel' : ''}" data-mode="upto">everything up to it</button>
      </div>
      <ol class="episodes ${grid ? 'grid-eps' : ''}">${eps.map((ep) => {
        const has = set.has(ep.n);
        const w = dated.get(ep.n);
        const ok = isAired(ep);
        const label = `Episode ${ep.n}${ep.name ? `: ${ep.name}` : ''}${has ? ', seen' : ''}${w ? ` on ${fmtDate(w.date)}` : ''}${ok ? '' : ', not aired yet'}`;
        return `<li><button type="button" class="ep ${has ? 'seen' : ''} ${w ? 'dated' : ''}" data-ep="${ep.n}" ${ok ? '' : 'disabled'} aria-pressed="${has}" title="${esc(label)}" aria-label="${esc(label)}">
          <span class="ep-n">${ep.n}</span>${grid ? '' : `<span class="ep-name">${esc(ep.name || `Episode ${ep.n}`)}</span><span class="ep-date muted small">${w ? fmtDate(w.date) : ep.airDate && !ok ? `Airs ${fmtDate(ep.airDate)}` : ''}</span><span class="ep-check" aria-hidden="true">${has ? '✓' : ''}</span>`}
        </button></li>`;
      }).join('')}</ol>
      ${!sd ? '<p class="muted small" id="epLoading">Loading episode names…</p>' : ''}`;
    box.querySelectorAll('[data-season]').forEach((b) => (b.onclick = () => {
      seasonN = Number(b.dataset.season);
      history.replaceState(null, '', `#/show/${db.tmdbIdOf(key)}?s=${seasonN}`);
      renderSeasons();
      loadSeason(seasonN);
    }));
    box.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { tapMode = b.dataset.mode; setTapMode(tapMode); renderSeasons(); }));
    box.querySelector('#seasonAll').onclick = () => {
      keep();
      const before = JSON.parse(JSON.stringify(db.getEntry(key)?.eps || {}));
      if (seenHere && seenHere >= airedEps.length) {
        const own = undated[n] || [];
        if (!own.length) { toast('These episodes are in your diary. Edit them there to change them.'); return; }
        db.setEpisodesSeen(key, n, own, false);
        toast(`Season unmarked${dated.size ? ' (diary entries kept)' : ''}`, () => db.restoreEps(key, before));
        return;
      }
      db.setEpisodesSeen(key, n, airedEps.map((x) => x.n), true);
      toast(`${meta?.name || `Season ${n}`} counted · ${plural(db.counts().episodesSeen, 'episode')}`, () => db.restoreEps(key, before));
    };
    box.querySelector('.episodes').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ep]');
      if (!b || b.disabled) return;
      keep();
      const k = Number(b.dataset.ep);
      const before = JSON.parse(JSON.stringify(db.getEntry(key)?.eps || {}));
      if (tapMode === 'upto') {
        const upTo = airedEps.filter((x) => x.n <= k).map((x) => x.n);
        const after = (undated[n] || []).filter((x) => x > k);
        if (set.has(k) && after.length) db.setEpisodesSeen(key, n, after, false);
        db.setEpisodesSeen(key, n, upTo, true);
        toast(`Seen up to ${epLabel(n, String(k))} · ${plural(db.counts().episodesSeen, 'episode')}`, () => db.restoreEps(key, before));
        return;
      }
      if (set.has(k)) {
        if (!(undated[n] || []).includes(k)) { const w = dated.get(k); toast(`That one is in your diary${w ? ` on ${fmtDate(w.date)}` : ''}. Edit it below.`); return; }
        db.setEpisodesSeen(key, n, [k], false);
      } else {
        db.setEpisodesSeen(key, n, [k], true);
      }
    });
  };

  const renderHistory = () => {
    const hist = app.querySelector('#history');
    if (!hist) return;
    const ws = db.watchesFor(key);
    hist.hidden = !ws.length;
    hist.innerHTML = ws.length ? `<h2>Your diary <span class="count">${plural(ws.reduce((t, w) => t + db.rangeSize(w.eps), 0), 'episode')}</span></h2><ul class="watch-list">${ws.slice(0, 50).map((w) => `
      <li><button type="button" class="watch-row" data-watch="${w.id}">
        <span class="date">${fmtDate(w.date)}</span>
        <span>${epLabel(w.season, w.eps)}</span>
        ${w.rating ? stars(db.score(w.rating), { size: 'sm' }) : ''}
        ${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}
      </button></li>`).join('')}</ul>${ws.length > 50 ? `<p class="muted small">Showing the latest 50. The rest are in your <a href="#/diary">diary</a>.</p>` : ''}` : '';
    hist.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => openEpisodeLog(m, { seasonData, existing: db.getState().watches.find((w) => w.id === b.dataset.watch) })));
  };

  const renderAll = () => { renderStatus(); renderSeasons(); renderHistory(); browseUi.providersPanel(app.querySelector('#providers'), key); };

  const loadSeason = (n) => {
    if (seasonData[n]) return;
    tmdb.season(key, n).then((sd) => {
      seasonData[n] = sd;
      if (sd.runtime) db.noteSeasonRuntime(key, n, sd.runtime);
      if (current === view) { renderSeasons(); renderStatus(); }
    }).catch(() => { const l = app.querySelector('#epLoading'); if (l) l.textContent = "Couldn't load episode names. You can still tick episodes by number."; });
  };

  view.refresh = () => { if (m) { m = db.getShow(key) || m; renderAll(); } };
  shell();
  if (m) loadSeason(pickSeason());
  tmdb.showDetails(key).then((snap) => {
    if (current !== view) return;
    m = snap;
    const stored = db.getShow(key);
    // Refresh the stored copy weekly for shows still airing, monthly otherwise.
    const age = Date.now() - Date.parse(stored?.fetchedAt || 0);
    if (db.getEntry(key) && (!stored || age > (snap.nextAir || snap.status === 'Returning Series' ? 7 : 30) * 864e5 || stored.lastAired?.episode !== snap.lastAired?.episode || stored.lastAired?.season !== snap.lastAired?.season)) db.saveShow(snap);
    shell();
    loadSeason(pickSeason());
  }).catch((e) => {
    if (current !== view) return;
    if (!m) app.innerHTML = errorText(e);
  });
}

// Log episodes with a date (diary) or without one (seen sometime), or edit a dated entry.
function openEpisodeLog(m, { season = null, seasonData = {}, existing = null, from: partnerEntry = null } = {}) {
  const start = existing || partnerEntry; // what the form starts from, if anything
  const key = db.showKey(m.id);
  const seasons = [...(m.seasons || [])].filter((x) => x.episodes > 0).sort((a, b) => (a.n === 0) - (b.n === 0) || a.n - b.n);
  const p = db.showProgress(key, m);
  let n = start ? Number(start.season) : season ?? p.next?.season ?? seasons[0]?.n ?? 1;
  const nextIn = (sn) => {
    const set = db.seenEpisodes(key).get(sn) || new Set();
    const a = db.airedCount(m, sn) || seasons.find((x) => x.n === sn)?.episodes || 1;
    for (let i = 1; i <= a; i++) if (!set.has(i)) return i;
    return 1;
  };
  const exEps = start ? db.parseRanges(start.eps) : null;
  const contiguous = exEps && exEps.length && exEps[exEps.length - 1] - exEps[0] + 1 === exEps.length;
  let from = start ? exEps[0] : nextIn(n);
  let to = start ? exEps[exEps.length - 1] : from;
  let rating = existing ? db.score(existing.rating) : null; // out of 10 while editing
  const maxFor = (sn) => seasons.find((x) => x.n === sn)?.episodes || 9999;
  modal.innerHTML = `
    <form method="dialog" class="log-form">
      <header><h2>${partnerEntry ? esc(partnerEntry.title) : existing ? 'Edit diary entry' : 'Log episodes'}</h2><p class="muted">${esc(m.title)}</p>${partnerEntry ? `<p class="small">${esc(partnerEntry.text)}</p>` : ''}</header>
      <div class="ep-pick">
        <label>Season <select name="season">${seasons.map((x) => `<option value="${x.n}" ${x.n === n ? 'selected' : ''}>${x.n === 0 ? 'Specials' : `Season ${x.n}`}</option>`).join('')}</select></label>
        <label>From episode <input type="number" name="from" min="1" max="${maxFor(n)}" value="${from}" inputmode="numeric" required></label>
        <label>To episode <input type="number" name="to" min="1" max="${maxFor(n)}" value="${to}" inputmode="numeric" required></label>
      </div>
      <div class="ep-quick" role="group" aria-label="Quick pick"></div>
      ${start && !contiguous ? `<p class="muted small">This entry holds ${esc(epLabel(start.season, start.eps))} (${esc(start.eps)}). Saving keeps that list unless you change the numbers.</p>` : ''}
      <p class="muted small" id="epSummary"></p>
      ${start ? '' : `<div class="field"><label class="check"><input type="checkbox" name="undated"> I don't remember when (count without a date)</label></div>`}
      <div class="when-row" id="dateLabel"><label>Date watched <input type="date" name="date" max="${todayStr()}" value="${start?.date || todayStr()}"></label>${ctx.timeField(start, !existing)}</div>
      <div class="field" id="rateField"><span class="label">Rating</span><span id="logStars"></span><button type="button" class="link" id="clearRating">Clear</button></div>
      <div id="ctxBox">${ctx.feelingField(existing)}${ctx.fields(start, key)}</div>
      <label id="noteLabel">Note <textarea name="note" rows="2" placeholder="Optional">${esc(existing?.note || '')}</textarea></label>
      <footer>
        ${existing ? '<button type="button" class="btn danger" id="del">Delete</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" id="cancel">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </footer>
    </form>`;
  const form = modal.querySelector('form');
  const fromIn = form.elements.from, toIn = form.elements.to;
  const summary = modal.querySelector('#epSummary');
  // Whole season and rest of season, up to the last aired episode.
  const quick = modal.querySelector('.ep-quick');
  const lastIn = (sn) => db.airedCount(m, sn) || seasons.find((x) => x.n === sn)?.episodes || 0;
  const paintQuick = () => {
    const last = lastIn(n), nx = nextIn(n), a = Number(fromIn.value), b = Number(toIn.value);
    const picks = [[1, last, `Whole season (${last})`], ...(!start && nx > 1 && nx < last ? [[nx, last, `Rest: ${nx} to ${last}`]] : [])];
    quick.innerHTML = last > 1 ? picks.map(([x, y, name]) => `<button type="button" class="chip ${a === x && b === y ? 'sel' : ''}" data-from="${x}" data-to="${y}">${name}</button>`).join('') : '';
  };
  quick.onclick = (e) => {
    const b = e.target.closest('[data-from]');
    if (b) { fromIn.value = b.dataset.from; toIn.value = b.dataset.to; paintSummary(); }
  };
  const paintSummary = () => {
    paintQuick();
    const a = Number(fromIn.value), b = Number(toIn.value);
    if (!a || !b) { summary.textContent = ''; return; }
    const count = Math.abs(b - a) + 1;
    const names = seasonData[n]?.episodes;
    const nameA = names?.find((x) => x.n === Math.min(a, b))?.name;
    summary.textContent = `${plural(count, 'episode')}${count > 1 ? `, about ${fmtRuntime(count * db.runtimeFor(m, n)) || '?'}` : nameA ? ` · ${nameA}` : ''}`;
  };
  paintSummary();
  fromIn.oninput = () => { if (Number(toIn.value) < Number(fromIn.value)) toIn.value = fromIn.value; paintSummary(); };
  toIn.oninput = paintSummary;
  form.elements.season.onchange = () => {
    n = Number(form.elements.season.value);
    fromIn.max = toIn.max = maxFor(n);
    fromIn.value = toIn.value = nextIn(n);
    paintSummary();
  };
  const undatedBox = form.elements.undated;
  if (undatedBox) undatedBox.onchange = () => {
    const off = undatedBox.checked;
    for (const id of ['#dateLabel', '#rateField', '#noteLabel', '#ctxBox']) modal.querySelector(id).hidden = off;
  };
  const paintStars = () => {
    const el = modal.querySelector('#logStars');
    el.innerHTML = stars(rating, { interactive: true, size: 'lg' });
    bindStars(el, () => rating, (r) => { rating = r; paintStars(); });
  };
  paintStars();
  ctx.bind(form);
  modal.querySelector('#clearRating').onclick = () => { rating = null; paintStars(); };
  modal.querySelector('#cancel').onclick = () => modal.close();
  const del = modal.querySelector('#del');
  if (del) del.onclick = () => {
    const copy = { ...existing };
    db.deleteWatch(existing.id);
    modal.close();
    toast('Diary entry deleted', () => db.restoreWatch(copy));
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const a = Math.min(Number(fromIn.value), Number(toIn.value));
    const b = Math.max(Number(fromIn.value), Number(toIn.value));
    if (!a || !b) return;
    let nums = Array.from({ length: b - a + 1 }, (_, i) => a + i);
    if (start && !contiguous && a === exEps[0] && b === exEps[exEps.length - 1] && n === Number(start.season)) nums = exEps;
    if (!db.getShow(key) && (m.fetchedAt || partnerEntry)) db.saveShow(m);
    let after = null;
    if (undatedBox?.checked) {
      const before = JSON.parse(JSON.stringify(db.getEntry(key)?.eps || {}));
      db.setEpisodesSeen(key, n, nums, true);
      toast(`${plural(nums.length, 'episode')} counted · ${plural(db.counts().episodesSeen, 'episode')} total`, () => db.restoreEps(key, before));
    } else {
      const date = form.elements.date.value;
      if (!date) return;
      if (existing) {
        const old = { ...existing }; // saving changes the entry itself
        db.updateWatch(existing.id, { date, rating: db.toStored(rating), note: form.elements.note.value, season: n, eps: db.toRanges(nums), ...ctx.read(form) });
        toast('Diary entry updated', () => undoEdit(old));
      } else {
        const was = db.showProgress(key).finished;
        const w = db.addEpisodeWatch({ showId: key, season: n, episodes: nums, date, rating: db.toStored(rating), note: form.elements.note.value, ...ctx.read(form) });
        const unanswer = partnerEntry?.saved(w);
        after = () => afterEpisodes(key, was, date, `${epLabel(n, w.eps)} logged · ${plural(db.counts().episodesSeen, 'episode')} seen`, () => { unanswer?.(); db.deleteWatch(w.id); });
      }
    }
    modal.close();
    after?.();
  });
  modal.showModal();
}

// ---- Diary -----------------------------------------------------------------

function diary(view, _, params) {
  let shown = PAGE;
  let diaryKind = params?.get('kind') || 'all';
  const render = () => {
    const s = db.getState();
    const ws = [...s.watches].sort(db.byDateDesc).filter((w) => diaryKind === 'all' || (diaryKind === 'tv') === db.isTv(w.movieId));
    if (!ws.length && diaryKind !== 'all' && s.watches.length) { diaryKind = 'all'; return render(); }
    if (!ws.length) {
      app.innerHTML = `<h1>Diary</h1><section class="empty-hero"><p>Your diary holds every dated watch. Open a film and tap <b>Log a watch</b>, or open a show and tap <b>Watched</b> for the next episode.</p><p class="muted">Movies you marked as seen without a date count in your totals but stay out of the diary.</p></section>`;
      return;
    }
    // Which watches are rewatches: anything after the first dated watch, or any watch of a movie also marked seen.
    const seenBefore = new Set();
    const rewatch = new Set();
    for (const w of [...ws].reverse()) {
      if (db.isTv(w.movieId)) continue;
      if (seenBefore.has(w.movieId) || s.library[w.movieId]?.seen) rewatch.add(w.id);
      seenBefore.add(w.movieId);
    }
    const monthCount = (list) => {
      const films = list.filter((w) => !db.isTv(w.movieId)).length;
      const eps = list.filter((w) => db.isTv(w.movieId)).reduce((n, w) => n + db.rangeSize(w.eps), 0);
      return [films ? plural(films, 'film') : '', eps ? plural(eps, 'episode') : ''].filter(Boolean).join(' · ');
    };
    const groups = new Map();
    let count = 0;
    for (const w of ws) {
      // Whole months, until a page's worth of entries.
      if (count >= shown && !groups.has(w.date.slice(0, 7))) break;
      count++;
      const k = w.date.slice(0, 7);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(w);
    }
    app.innerHTML = `<h1>Diary <span class="count">${plural(ws.length, 'entry', 'entries')}</span></h1>
      <div class="filter-row" role="group" aria-label="Show">${Object.entries(KINDS).map(([k, v]) => `<button type="button" class="chip ${k === diaryKind ? 'sel' : ''}" data-dk="${k}" aria-pressed="${k === diaryKind}">${v}</button>`).join('')}</div>
      ${[...groups].map(([month, list]) => `
        <section class="month"><h2>${fmtMonth(month)} <span class="count">${monthCount(list)}</span></h2>
        <ul class="diary">${list.map((w) => {
          const m = s.movies[w.movieId] || { title: 'Unknown', id: w.movieId };
          const tv = db.isTv(w.movieId);
          return `<li><button type="button" class="diary-row" data-watch="${w.id}">
            <span class="day">${parseDate(w.date).getDate()}</span>
            ${poster(m.posterPath, m.title, 'w92', 'poster tiny')}
            <span class="diary-text"><b>${esc(m.title)}</b> <span class="muted">${tv ? esc(epLabel(w.season, w.eps)) : esc(m.year)}</span>
              <span class="diary-meta">${tv ? '<span class="tag tv">TV</span>' : ''}${watchStars(w)}${rewatch.has(w.id) ? '<span class="tag">Rewatch</span>' : ''}</span>
              ${ctx.summary(w) ? `<span class="ctx-line">${esc(ctx.summary(w))}</span>` : ''}
              ${w.note ? `<span class="note">${esc(w.note)}</span>` : ''}
            </span>
          </button></li>`;
        }).join('')}</ul></section>`).join('')}
      ${moreButton(ws.length - count, 'older entries')}`;
    bindMore(() => { shown += PAGE; render(); });
    app.querySelectorAll('[data-dk]').forEach((b) => (b.onclick = () => { diaryKind = b.dataset.dk; history.replaceState(null, '', diaryKind === 'all' ? '#/diary' : `#/diary?kind=${diaryKind}`); render(); }));
    app.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => {
      const w = db.getState().watches.find((x) => x.id === b.dataset.watch);
      if (db.isTv(w.movieId)) {
        const m = db.getShow(w.movieId) || { id: db.tmdbIdOf(w.movieId), title: 'Unknown', seasons: [] };
        openEpisodeLog(m, { existing: w });
        modal.querySelector('header').insertAdjacentHTML('beforeend', `<a class="link" href="${linkFor(w.movieId)}">Open show page</a>`);
        return;
      }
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

// ---- Library (films, shows, watchlist) ---------------------------------------

// Long lists show a page at a time, so a big log still opens quickly.
const PAGE = 300;
const moreButton = (left, what = 'more') => (left > 0 ? `<p class="center"><button type="button" class="btn" data-more>Show ${Math.min(left, PAGE).toLocaleString()} ${what}</button> <span class="muted small">${left.toLocaleString()} left</span></p>` : '');
function bindMore(fn) {
  const b = app.querySelector('[data-more]');
  if (b) b.onclick = () => { const y = scrollY; fn(); scrollTo(0, y); };
}

function posterGrid(ids, { showRating = false, progress = false, providers = null, notes = false, rate = false } = {}) {
  const s = db.getState();
  return `<ul class="grid">${ids.map((id) => {
    const m = s.movies[id] || { title: 'Unknown' };
    const e = s.library[id] || {};
    const tv = db.isTv(id);
    const p = tv && progress ? db.showProgress(id) : null;
    return `<li><a href="${linkFor(id)}" title="${esc(m.title)} ${esc(m.year)}">${poster(m.posterPath, m.title)}${favs.mark(id)}
      ${p ? `<span class="bar" aria-label="${p.done} of ${p.total} episodes"><i style="width:${p.total ? Math.round((100 * p.done) / p.total) : 0}%"></i></span><span class="grid-meta small muted">${p.finished ? '✓ ' : ''}${p.done}/${p.total}${e.rating ? ' · ' + stars(db.score(e.rating), { size: 'sm' }) : ''}</span>` : ''}
      ${!p && showRating ? `<span class="grid-meta">${e.rating ? stars(db.score(e.rating), { size: 'sm' }) : ''}</span>` : ''}
      ${!p && tv && !showRating ? '<span class="grid-meta"><span class="tag tv">TV</span></span>' : ''}
      ${providers ? browseUi.providerLogos(providers.get(id)) : ''}
      ${notes && (e.wlPriority || e.wlNote) ? `<span class="grid-note small">${e.wlPriority ? '<span class="tag must">★ Must see</span>' : ''}${e.wlNote ? `<span class="muted">${esc(e.wlNote)}</span>` : ''}</span>` : ''}</a>${rate ? `<button type="button" class="chip rate-chip" data-rate="${esc(id)}" aria-label="Rate ${esc(m.title)}">Rate</button>` : ''}</li>`;
  }).join('')}</ul>`;
}

const TABS = { films: 'Films', shows: 'Shows', favs: '♥ Favourites', watchlist: 'Watchlist', lists: 'Lists', collections: 'Collections' };

function library(view, tab, params) {
  let shown = PAGE;
  tab = TABS[tab] ? tab : 'films';
  const ff = films.readFilters(params);
  let provs = null, provsLoading = false, svc = '';
  let favKind = params?.get('kind') || '', favSort = params?.get('sort') || 'added';
  // Only the list is redrawn while typing, so the search box keeps its place.
  const showSections = () => {
    const s = db.getState();
    const all = [...db.showIds()].map((key) => ({ key, p: db.showProgress(key), t: db.lastActivity(key) }));
    const isDrop = (x) => x.p.started && !x.p.finished && db.isDropped(x.key);
    const watching = all.filter((x) => x.p.started && !x.p.finished && !isDrop(x)).sort((a, b) => b.t.localeCompare(a.t));
    const done = all.filter((x) => x.p.finished).sort((a, b) => b.t.localeCompare(a.t));
    const dropped = all.filter(isDrop).sort((a, b) => (s.library[b.key].dropped || '').localeCompare(s.library[a.key].dropped || ''));
    return `${watching.length ? `<section><h2>Watching <span class="count">${watching.length}</span></h2>
        <div class="row-scroll wrap">${watching.filter((x) => x.p.next).map(continueCard).join('')}</div></section>` : ''}
      ${done.length ? `<section><h2>Finished <span class="count">${done.length}</span></h2>${posterGrid(done.map((x) => x.key), { progress: true })}</section>` : ''}
      ${dropped.length ? `<section><h2>Dropped <span class="count">${dropped.length}</span></h2><p class="muted small">Shows you stopped watching. Their episodes still count. Open one to pick it back up.</p>${posterGrid(dropped.map((x) => x.key), { progress: true })}</section>` : ''}
      ${!all.length ? '<section class="empty-hero"><p>Shows you start or finish land here. Search for one, then tap <b>Seen it all</b>, tick episodes, or tap <b>Watched</b> as you go.</p></section>' : ''}`;
  };
  const isShows = tab === 'shows';
  const filmList = () => {
    // Shows keep their Watching, Finished and Dropped sections until you filter or sort.
    if (isShows && !films.isFiltered(ff) && ff.sort === 'recent') return showSections();
    const ids = films.pick(ff, isShows);
    const unrated = ff.rating === 'none';
    if (!ids.length) return `<p class="muted center">No ${isShows ? 'shows' : 'films'} match.</p>`;
    return `${films.isFiltered(ff) && !unrated ? `<p class="muted small" role="status">${plural(ids.length, isShows ? 'show' : 'film')}</p>` : ''}${posterGrid(ids.slice(0, shown), { showRating: !unrated, rate: unrated, progress: isShows })}${unrated && ids.length > shown ? '<p class="center"><button type="button" class="btn" data-more>Show more</button></p>' : moreButton(ids.length - shown)}`;
  };
  const paintFilms = () => {
    history.replaceState(null, '', films.hashFor(ff, isShows));
    app.querySelector('#filmList').innerHTML = filmList();
    bindFilmList();
  };
  const bindFilmList = () => {
    bindMore(() => { shown += PAGE; paintFilms(); });
    app.querySelectorAll('[data-rate]').forEach((b) => (b.onclick = () => films.openRate(b.dataset.rate)));
    app.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => logNextEpisode(b.dataset.next)));
  };
  const render = () => {
    let extra = null;
    const s = db.getState();
    const c = db.counts();
    const tabs = `<div class="tabs" role="tablist">${Object.entries(TABS).map(([k, v]) => {
      const n = k === 'films' ? c.moviesSeen : k === 'shows' ? c.showsStarted : k === 'watchlist' ? c.watchlist : k === 'favs' ? c.favourites : k === 'lists' ? db.allLists().length : browseUi.collectionCount();
      return `<a role="tab" href="#/library/${k}" class="${k === tab ? 'sel' : ''}" aria-selected="${k === tab}">${v}${n ? ` <span class="count">${n.toLocaleString()}</span>` : ''}</a>`;
    }).join('')}</div>`;
    const title = (id) => (s.movies[id]?.title || '').toLowerCase();
    let body = '';
    if (tab === 'films') {
      const movieDiary = s.watches.filter((w) => !db.isTv(w.movieId)).length;
      body = !c.moviesSeen ? '<section class="empty-hero"><p>Every movie you’ve seen lands here, dated or not. Search for one and tap <b>Seen</b>.</p></section>'
        : `<p class="muted small">${plural(movieDiary, 'diary entry', 'diary entries')} · ${plural(Object.entries(s.library).filter(([k, e]) => e.rating && !db.isTv(k)).length, 'rated', 'rated')}</p>
          ${films.controls(ff)}<div id="filmList">${filmList()}</div>`;
    } else if (tab === 'shows') {
      body = `<p class="muted small">${plural(c.episodesSeen, 'episode')} · ${plural(c.tvHours, 'hour')} of TV · ${plural(c.showsFinished, 'show')} finished${c.showsDropped ? ` · ${c.showsDropped} dropped` : ''}</p>
        ${db.showIds().size ? films.controls(ff, true) : ''}<div id="filmList">${filmList()}</div>`;
    } else if (tab === 'favs') {
      const r = favs.libraryBody({ kind: favKind, sort: favSort });
      body = r.html;
    } else if (tab === 'lists') {
      extra = lists.listsBody();
      body = extra.html;
    } else if (tab === 'collections') {
      extra = browseUi.collectionsBody(view);
      body = extra.html;
    } else {
      let ids = watchnote.sortedWatchlist();
      const svcCount = new Map();
      for (const id of ids) for (const p of provs?.get(id)?.stream || []) svcCount.set(p.name, (svcCount.get(p.name) || 0) + 1);
      const must = ids.filter(watchnote.isMustSee);
      const mine = streams.myServices().length && provs ? ids.filter((id) => streams.onMine(provs.get(id))) : [];
      if (svc === '*must' && !must.length) svc = '';
      if (svc === '*mine' && !mine.length) svc = '';
      if (svc && svc[0] !== '*' && !svcCount.has(svc)) svc = '';
      const shownIds = svc === '*must' ? must : svc === '*mine' ? mine : svc ? ids.filter((id) => provs?.get(id)?.stream?.some((p) => p.name === svc)) : ids;
      body = ids.length ? `${svcCount.size || must.length ? `<div class="filter-row" role="group" aria-label="Show">
          <button type="button" class="chip ${!svc ? 'sel' : ''}" data-svc="" aria-pressed="${!svc}">All ${ids.length}</button>
          ${must.length ? `<button type="button" class="chip must ${svc === '*must' ? 'sel' : ''}" data-svc="*must" aria-pressed="${svc === '*must'}">★ Must see ${must.length}</button>` : ''}
          ${mine.length ? `<button type="button" class="chip ${svc === '*mine' ? 'sel' : ''}" data-svc="*mine" aria-pressed="${svc === '*mine'}">On my services ${mine.length}</button>` : ''}
          ${[...svcCount].sort((a, b) => b[1] - a[1]).map(([n, k]) => `<button type="button" class="chip ${svc === n ? 'sel' : ''}" data-svc="${esc(n)}" aria-pressed="${svc === n}">${esc(n)} ${k}</button>`).join('')}
        </div>` : ''}${tmdb.hasKey() && !provs ? '<p class="muted small">Checking where these stream…</p>' : ''}
        ${streams.myServices().length ? '' : `<p class="muted small">Tell the app which streaming services you have in <a href="#/settings">Settings</a> to get an alert when something here arrives on one of them.</p>`}
        ${timeStats.watchlistLine()}
        ${posterGrid(shownIds, { providers: provs, notes: true })}
        ${provs ? `<p class="muted small">Streaming in ${esc(browseUi.regionName(tmdb.getRegion()))}, from JustWatch.</p>` : ''}` : '<section class="empty-hero"><p>Nothing here. Empty watchlist, goal reached! Tap <b>+ Watchlist</b> on anything you want to see.</p></section>';
      if (ids.length && !provs && !provsLoading && tmdb.hasKey()) {
        provsLoading = true;
        browseUi.watchlistProviders(ids, (map) => { provs = map; provsLoading = false; if (!view.dead) render(); });
      }
    }
    // A sync can redraw the page while you type: put the cursor back.
    const typing = document.activeElement?.id === 'libQ' ? document.activeElement.selectionStart : null;
    app.innerHTML = `<h1>Library</h1>${tabs}${body}`;
    const box = app.querySelector('#libQ');
    if (box) {
      if (typing != null) { box.focus(); box.setSelectionRange(typing, typing); }
      box.oninput = () => { ff.q = box.value; shown = PAGE; paintFilms(); };
      app.querySelectorAll('[data-ff]').forEach((el) => (el.onchange = () => { ff[el.dataset.ff] = el.value; shown = PAGE; paintFilms(); }));
      bindFilmList();
    }
    extra?.bind?.(app, render);
    app.querySelectorAll('[data-fav-kind]').forEach((b) => (b.onclick = () => { favKind = b.dataset.favKind; render(); }));
    const favSel = app.querySelector('#favSort');
    if (favSel) favSel.onchange = (e) => { favSort = e.target.value; render(); };
    app.querySelectorAll('[data-svc]').forEach((b) => (b.onclick = () => { svc = b.dataset.svc; render(); }));
    app.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => logNextEpisode(b.dataset.next)));
  };
  view.refresh = render;
  render();
}

// ---- Stats -------------------------------------------------------------------

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'short' }));
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));
const hoursText = (min) => `${fmtHours(min)}${min >= 60 ? ' h' : ''}`;

// Stacked columns: movies and shows. One shared y-scale, legend above.
function columnChart(rows, { label, tip, caption }) {
  const max = Math.max(1, ...rows.map((r) => r.movie + r.tv));
  const nice = niceMax(max / 60) * 60;
  return `<figure class="chart">
    <div class="legend"><span><i class="sw movie"></i>Films</span><span><i class="sw tv"></i>Shows</span><span class="muted">${caption}</span></div>
    <div class="cols" style="--n:${rows.length}">
      <div class="y-axis" aria-hidden="true"><span>${fmtHours(nice)}h</span><span>${fmtHours(nice / 2)}h</span><span>0</span></div>
      ${rows.map((r) => {
        const total = r.movie + r.tv;
        return `<div class="col" tabindex="0" data-tip="${esc(tip(r))}" aria-label="${esc(tip(r))}">
          <div class="stack" style="height:${(100 * total) / nice}%">
            ${r.tv ? `<i class="seg tv" style="flex:${r.tv}"></i>` : ''}${r.movie ? `<i class="seg movie" style="flex:${r.movie}"></i>` : ''}
          </div>
          <span class="x">${esc(label(r))}</span>
        </div>`;
      }).join('')}
    </div>
    <details class="table-view"><summary>Show as a table</summary><table><thead><tr><th></th><th>Films</th><th>Episodes</th><th>Hours</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><th>${esc(label(r))}</th><td>${r.movieCount}</td><td>${r.episodes}</td><td>${fmtHours(r.movie + r.tv)}</td></tr>`).join('')}
    </tbody></table></details>
  </figure>`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

// Simple single-series columns (weekdays, rating spread).
function miniColumns(rows, { label, value, tip }) {
  const max = Math.max(1, ...rows.map(value));
  return `<div class="cols mini-cols" style="--n:${rows.length}">${rows.map((r) => `<div class="col" tabindex="0" data-tip="${esc(tip(r))}" aria-label="${esc(tip(r))}">
      <div class="stack" style="height:${(100 * value(r)) / max}%">${value(r) ? '<i class="seg one" style="flex:1"></i>' : ''}</div>
      <span class="x">${esc(label(r))}</span></div>`).join('')}</div>`;
}

// Ranked horizontal bars with direct labels.
function rankBars(rows, { label, value, detail, link } = {}) {
  if (!rows.length) return '<p class="muted small">Nothing yet.</p>';
  const max = Math.max(1, ...rows.map(value));
  return `<ol class="rank">${rows.map((r) => `<li tabindex="0" data-tip="${esc(detail(r))}">
      <span class="rank-label">${link ? `<a href="${link(r)}">${esc(label(r))}</a>` : esc(label(r))}</span>
      <span class="rank-bar"><i style="width:${Math.max(2, (100 * value(r)) / max)}%"></i></span>
      <span class="rank-val">${value(r).toLocaleString()}</span>
    </li>`).join('')}</ol>`;
}

const titleDetail = (r) => `${plural(r.titles, 'title')} · ${hoursText(r.minutes)}${r.avg ? ` · avg ${r.avg.toFixed(1)}/10` : ''}`;

// One breakdown panel, by number of titles or by average rating.
function breakdown(deep, best, heading, group, count = 10, { label = (x) => x.label, link = null } = {}) {
  const g = deep.group(group);
  const rows = (best ? g.best : g.most).slice(0, count);
  return `<section class="panel"><h2>${heading}</h2>${best && !rows.length ? '<p class="muted small">Not enough ratings yet.</p>' : rankBars(rows, { label, link, value: best ? (x) => Math.round(x.avg * 10) / 10 : (x) => x.titles, detail: titleDetail })}</section>`;
}

// Hours for each week of a year, from 1 January.
function weeksPanel(deep) {
  const on = deep.weeks.filter((w) => w.minutes);
  if (on.length < 2) return '';
  const first = (w) => new Date(Number(deep.year), 0, 1 + (w.n - 1) * 7).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `<section class="panel weeks"><h2>Week by week</h2>${miniColumns(deep.weeks, { label: (x) => (x.n % 13 === 1 ? first(x) : ''), value: (x) => x.minutes, tip: (x) => `Week from ${first(x)}: ${hoursText(x.minutes)}` })}</section>`;
}

function posterRow(list, meta) {
  const s = db.getState();
  return `<div class="row-scroll">${list.map((x) => {
    const m = s.movies[x.key] || { title: 'Unknown' };
    return `<a class="mini" href="${linkFor(x.key)}">${poster(m.posterPath, m.title)}<span class="mini-meta">${meta(x)}</span></a>`;
  }).join('')}</div>`;
}

function milestoneRow(n, what) {
  const ms = stats.milestone(n);
  return `<div class="milestone">
    <div class="progress-top"><span><b>${n.toLocaleString()}</b> ${what}</span><span class="muted small">${ms.toGo.toLocaleString()} to ${ms.next.toLocaleString()}</span></div>
    <span class="bar"><i style="width:${Math.round(ms.pct * 100)}%"></i></span>
  </div>`;
}

function bindTips(root) {
  let tipEl = document.getElementById('tip');
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'tip'; tipEl.setAttribute('role', 'tooltip'); document.body.appendChild(tipEl); }
  const show = (el) => {
    tipEl.textContent = el.dataset.tip;
    tipEl.classList.add('show');
    const r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth;
    tipEl.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
    tipEl.style.top = `${Math.max(8, r.top - tipEl.offsetHeight - 8)}px`;
  };
  const hide = () => tipEl.classList.remove('show');
  root.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointerenter', () => show(el));
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', () => show(el));
    el.addEventListener('blur', hide);
  });
  window.addEventListener('scroll', hide, { passive: true, once: true });
}

function periodChips(period, base = '#/stats') {
  const ys = stats.years();
  const thisYear = String(new Date().getFullYear());
  if (!ys.includes(thisYear)) ys.unshift(thisYear);
  return `<div class="filter-row" role="group" aria-label="Period">
    <a class="chip ${period === 'all' ? 'sel' : ''}" href="${base}">All time</a>
    ${ys.map((y) => `<a class="chip ${period === y ? 'sel' : ''}" href="${base}?p=${y}">${y}</a>`).join('')}
  </div>`;
}

function statsView(view, _, params) {
  const period = params?.get('p') || 'all';
  let crewOpen = false;
  const without = ys.missing(period).length;
  const lookup = without ? `${plural(without, 'title')} still need${without === 1 ? 's' : ''} crew and studio details. The app fills them in little by little on its own.` : '';
  let best = false; // breakdowns by highest rating instead of most watched
  const render = () => {
    const deep = ys.compute(period);
    const r = deep.r;
    const t = r.totals;
    const c = db.counts();
    const empty = !t.movies && !t.shows;
    const split = t.minutes ? Math.round((100 * t.movieMinutes) / t.minutes) : 0;
    const timeRows = r.all ? r.byYear : r.byMonth;
    app.innerHTML = `<h1>Stats</h1>
      ${periodChips(period)}
      ${!r.all ? `<a class="review-link" href="#/review/${period}">✨ Your ${period} in review</a>` : `<a class="review-link" href="#/badges">🏅 Badges · ${badges.summaryLine()}</a>`}
      <a class="review-link" href="#/recap">🗓 Monthly recap · ${esc(recap.homeLine())}</a>
      ${!r.all && wrapped.isOpen(period) ? `<a class="review-link" href="#/wrapped/${period}">🎁 ${period} Wrapped: your year as a story</a>` : ''}
      ${empty ? `<section class="empty-hero"><p>${r.all ? 'Log a movie or an episode and your numbers start here.' : `Nothing logged with a date in ${period} yet.`}</p></section>` : `
      <section class="hero-stats">
        <div class="big-num"><b>${fmtHours(t.minutes)}</b><span>hours watched${r.all ? '' : ` in ${period}`}</span></div>
        <div class="tiles">
          <div class="tile"><b>${t.movies.toLocaleString()}</b><span>movies${t.movieViews > t.movies ? ` · ${t.movieViews} views` : ''}</span></div>
          <div class="tile"><b>${t.episodes.toLocaleString()}</b><span>episodes</span></div>
          <div class="tile"><b>${t.shows.toLocaleString()}</b><span>shows${t.showsFinished != null ? ` · ${t.showsFinished} finished` : ''}</span></div>
          <div class="tile"><b>${t.activeDays.toLocaleString()}</b><span>days with a watch</span></div>
          <div class="tile"><b>${t.rewatches.toLocaleString()}</b><span>rewatches</span></div>
          <div class="tile"><b>${t.avgRating ? t.avgRating.toFixed(1) : '–'}</b><span>average rating, out of 10</span></div>
        </div>
        <div class="split" aria-label="Films ${split}%, shows ${100 - split}% of time">
          <div class="split-bar">${t.movieMinutes ? `<i class="seg movie" style="flex:${t.movieMinutes}"></i>` : ''}${t.tvMinutes ? `<i class="seg tv" style="flex:${t.tvMinutes}"></i>` : ''}</div>
          <div class="split-labels"><span><i class="sw movie"></i>Films ${hoursText(t.movieMinutes)} · ${split}%</span><span><i class="sw tv"></i>Shows ${hoursText(t.tvMinutes)} · ${100 - split}%</span></div>
        </div>
      </section>

      ${heatmap.panel(r.all ? String(new Date().getFullYear()) : period)}

      ${r.all ? timeStats.timePanel(t.minutes) : ''}

      ${r.all ? `<section class="panel"><h2>Next milestones</h2>
        ${milestoneRow(c.moviesSeen, 'movies')}
        ${milestoneRow(c.episodesSeen, 'episodes')}
        ${milestoneRow(c.hours, 'hours')}
        ${milestoneRow(c.diaryEntries, 'diary entries')}
      </section>` : ''}

      <section class="panel"><h2>${r.all ? 'Hours per year' : `Hours per month in ${period}`}</h2>
        ${timeRows.length ? columnChart(timeRows, { label: (x) => (r.all ? String(x.key) : MONTHS[x.key]), caption: 'dated watches', tip: (x) => `${r.all ? x.key : MONTHS[x.key]}: ${hoursText(x.movie + x.tv)} · ${plural(x.movieCount, 'movie')} · ${plural(x.episodes, 'episode')}` }) : '<p class="muted small">Log watches with a date to see them over time.</p>'}
        ${r.busiestMonth && r.busiestMonth.movie + r.busiestMonth.tv ? `<p class="small">Biggest month: <b>${MONTHS[r.busiestMonth.key]}</b> with ${hoursText(r.busiestMonth.movie + r.busiestMonth.tv)}.</p>` : ''}
      </section>

      <section class="panel"><h2>Streaks</h2>
        <div class="tiles three">
          <div class="tile"><b>${r.streak.best.length}</b><span>longest streak, days${r.streak.best.start && r.streak.best.length > 1 ? `<br>${fmtDate(r.streak.best.start)} – ${fmtDate(r.streak.best.end)}` : ''}</span></div>
          <div class="tile"><b>${r.streak.current}</b><span>current streak, days</span></div>
          <div class="tile"><b>${r.busiestDay ? hoursText(r.busiestDay.minutes) : '–'}</b><span>biggest day${r.busiestDay ? `<br>${fmtDate(r.busiestDay.date)} · ${[r.busiestDay.movies ? plural(r.busiestDay.movies, 'movie') : '', r.busiestDay.episodes ? plural(r.busiestDay.episodes, 'episode') : ''].filter(Boolean).join(', ')}` : ''}</span></div>
        </div>
        <h3>By day of the week</h3>
        ${miniColumns([1, 2, 3, 4, 5, 6, 0].map((i) => r.byWeekday[i]), { label: (x) => WEEKDAYS[x.key], value: (x) => x.minutes, tip: (x) => `${WEEKDAYS[x.key]}: ${plural(x.entries, 'entry', 'entries')}, ${hoursText(x.minutes)}` })}
      </section>

      ${goalPanel(r.all ? String(new Date().getFullYear()) : period)}

      ${r.all ? favs.statsPanel() : ''}

      ${contextPanel(r)}

      <div class="two-col">
        ${worldmap.statsPanel(period)}
        ${money.statsPanel(period)}
      </div>

      ${period !== 'all' ? weeksPanel(deep) : ''}

      <div class="section-head breakdown-head"><h2>Breakdowns</h2><span class="filter-row" role="group" aria-label="Sort breakdowns by"><button type="button" class="chip ${best ? '' : 'sel'}" data-best="0">Most watched</button><button type="button" class="chip ${best ? 'sel' : ''}" data-best="1">Highest rated</button></span></div>
      ${best ? '<p class="muted small">Your average rating, for names with at least three rated titles.</p>' : ''}
      <div class="two-col">
        ${breakdown(deep, best, 'Genres', 'genres', 12)}
        ${breakdown(deep, best, 'Languages', 'languages')}
        ${breakdown(deep, best, 'Countries', 'countries', 10, { label: (x) => browseUi.regionName(x.key) })}
        ${best ? breakdown(deep, best, 'Decades', 'decades') : `<section class="panel"><h2>Decades</h2>${rankBars(r.decades, { label: (x) => x.label, value: (x) => x.titles, detail: titleDetail })}</section>`}
        <section class="panel"><h2>Ratings <span class="count">${t.rated ? `${plural(t.rated, 'rated', 'rated')} · avg ${t.avgRating.toFixed(1)}/10` : ''}</span></h2>
          ${t.rated ? miniColumns(r.ratingBuckets, { label: (x) => (x.key % 1 ? '' : String(x.key)), value: (x) => x.count, tip: (x) => `${fmtScore(x.key)}/10: ${plural(x.count, 'title')}` }) + '<p class="muted small center">0.5 to 10</p>' : '<p class="muted small">Rate a few titles to see your spread.</p>'}</section>
        ${breakdown(deep, best, 'Directors', 'directors', 10, { link: personLink })}
        ${breakdown(deep, best, 'Actors', 'actors', 10, { link: personLink })}
        ${breakdown(deep, best, 'Studios', 'studios')}
      </div>
      <details class="panel crew-more" ${crewOpen ? 'open' : ''}><summary><b>More crew</b> <span class="muted small">writers, camera, music and editing</span></summary>
        <div class="two-col flat">
          ${[['Writers', 'writers'], ['Camera', 'camera'], ['Music', 'music'], ['Editing', 'editing']].map(([h, g]) => breakdown(deep, best, h, g, 8, { link: personLink })).join('')}
        </div>
        ${lookup ? `<p class="muted small">${lookup}</p>` : ''}
      </details>

      ${deep.extremes.length >= 3 ? `<section><h2>Highs and lows</h2>${posterRow(deep.extremes, (x) => `<b>${esc(x.label)}</b><span class="muted">${esc(x.detail)}</span>`)}</section>` : ''}
      ${period !== 'all' && deep.milestones.length > 1 ? `<section><h2>Milestones</h2>${posterRow(deep.milestones, (x) => `<b>${x.n === 1 ? 'First finished' : `Number ${x.n}`}</b><span class="muted">${fmtDate(x.date)}</span>`)}</section>` : ''}
      ${r.mostEpisodes.length ? `<section><h2>Most episodes</h2>${posterRow(r.mostEpisodes, (x) => `<span>${plural(x.eps, 'episode')}</span><span class="muted">${hoursText(x.minutes)}</span>`)}</section>` : ''}
      ${r.mostRewatched.length ? `<section><h2>Most rewatched</h2>${posterRow(r.mostRewatched, (x) => `<span>${x.views}× watched</span>${x.rating ? stars(x.rating, { size: 'sm' }) : ''}`)}</section>` : ''}
      ${r.topRated.length ? `<section><h2>Highest rated</h2>${posterRow(r.topRated, (x) => stars(x.rating, { size: 'sm' }))}</section>` : ''}
      ${r.all && (t.undatedMovies || t.undatedEpisodes) ? `<p class="muted small">All time includes ${[t.undatedMovies ? plural(t.undatedMovies, 'movie') : '', t.undatedEpisodes ? plural(t.undatedEpisodes, 'episode') : ''].filter(Boolean).join(' and ')} marked seen without a date. Year views only count dated diary entries.</p>` : ''}
      ${!r.all ? '<p class="muted small">Year views count dated diary entries. Things marked seen without a date only count in All time.</p>' : ''}
      `}`;
    bindTips(app);
    bindGoals(app);
    app.querySelectorAll('[data-best]').forEach((b) => (b.onclick = () => { best = b.dataset.best === '1'; render(); }));
    const more = app.querySelector('.crew-more');
    if (more) more.ontoggle = () => { crewOpen = more.open; };
    heatmap.bind(app, r.all ? String(new Date().getFullYear()) : period);
  };
  view.refresh = render;
  render();
}

const personLink = (x) => (typeof x.key === 'number' || /^\d+$/.test(String(x.key)) ? `#/person/${x.key}` : null);

function contextPanel(r) {
  const c = r.context;
  if (!c.withDetail) return `<section class="panel"><h2>Where and with whom</h2><p class="muted small">When you log a watch, add where you saw it, what on and who with. Cinema trips, favourite services and your most frequent movie buddies show up here.</p></section>`;
  const detail = (x) => `${plural(x.entries, 'time')} · ${plural(x.titles, 'title')} · ${hoursText(x.minutes)}`;
  return `<section class="panel"><h2>Where and with whom <span class="count">${plural(c.withDetail, 'entry', 'entries')} with details</span></h2>
    <div class="tiles three">
      <div class="tile"><b>${c.cinemaVisits.toLocaleString()}</b><span>trips to the cinema</span></div>
      <div class="tile"><b>${c.social.toLocaleString()}</b><span>watched with others</span></div>
      <div class="tile"><b>${c.people.length.toLocaleString()}</b><span>${c.people.length === 1 ? 'person' : 'people'} watched with</span></div>
    </div>
    <div class="two-col flat">
      <div><h3>Where</h3>${rankBars(c.places, { label: (x) => `${ctx.PLACE_ICON[x.key] || ''} ${ctx.PLACES[x.key] || x.key}`, value: (x) => x.entries, detail })}</div>
      <div><h3>Watched on</h3>${rankBars(c.services, { label: (x) => x.label, value: (x) => x.entries, detail })}</div>
    </div>
    ${c.people.length ? `<h3>Watched with</h3>${rankBars(c.people, { label: (x) => x.label, value: (x) => x.titles, detail })}` : ''}
  </section>`;
}

// ---- Year in review ----------------------------------------------------------

function review(view, year, params) {
  year = year || params?.get('p');
  year = /^\d{4}$/.test(year || '') ? year : String(new Date().getFullYear());
  const render = () => {
    const r = stats.compute(year);
    const t = r.totals;
    const s = db.getState();
    const name = (key) => s.movies[key]?.title || 'Unknown';
    if (!t.entries) {
      app.innerHTML = `<h1>${year} in review</h1><section class="empty-hero"><p>Nothing logged with a date in ${year} yet. Every watch you log with a date shows up here.</p><p><a href="#/stats">Back to stats</a></p></section>`;
      return;
    }
    const g = r.genres[0], l = r.languages.find((x) => x.key !== 'en') || r.languages[0];
    const bm = r.busiestMonth;
    const binge = r.mostEpisodes[0];
    const card = (big, small, extra = '') => `<section class="rv-card"><b>${big}</b><span>${small}</span>${extra}</section>`;
    app.innerHTML = `<div class="review">
      <header class="rv-head"><p class="muted">Reel Log</p><h1>Your ${year} in review</h1></header>
      ${card(fmtHours(t.minutes), `hours of movies and TV across ${plural(t.activeDays, 'day')}`)}
      <div class="rv-grid">
        ${card(t.movies.toLocaleString(), t.newMovies ? `films · ${t.newMovies} new to you` : 'films')}
        ${card(t.episodes.toLocaleString(), `episodes of ${plural(t.shows, 'show')}`)}
      </div>
      ${bm && bm.movie + bm.tv ? card(MONTHS[bm.key], `was your biggest month: ${hoursText(bm.movie + bm.tv)}`) : ''}
      ${g ? card(esc(g.key), `was your top genre, ${plural(g.titles, 'title')}`) : ''}
      ${l && l.key !== 'en' ? card(esc(l.label), `${plural(l.titles, 'title')} in ${esc(l.label)}`) : ''}
      ${binge ? card(esc(name(binge.key)), `was your big binge: ${plural(binge.eps, 'episode')}, ${hoursText(binge.minutes)}`, posterRow([binge], () => '')) : ''}
      <div class="rv-grid">
        ${card(String(r.streak.best.length), `day streak${r.streak.best.length > 1 ? `, ${fmtDate(r.streak.best.start)} – ${fmtDate(r.streak.best.end)}` : ''}`)}
        ${r.busiestDay ? card(hoursText(r.busiestDay.minutes), `on ${fmtDate(r.busiestDay.date)}, your biggest day`) : ''}
      </div>
      ${r.context.cinemaVisits ? card(String(r.context.cinemaVisits), `${r.context.cinemaVisits === 1 ? 'trip' : 'trips'} to the cinema`) : ''}
      ${r.context.people[0] ? card(esc(r.context.people[0].label), `was your movie buddy most often: ${plural(r.context.people[0].titles, 'title')} together`) : ''}
      ${r.context.services[0] ? card(esc(r.context.services[0].label), `was where you watched the most, ${plural(r.context.services[0].entries, 'time')}`) : ''}
      ${(() => { const g = stats.goalProgress(year); return g ? `<section class="rv-card wide"><span>Your ${year} goals</span>${goalRows(g, { compact: true })}</section>` : ''; })()}
      ${t.rewatches ? card(String(t.rewatches), `${t.rewatches === 1 ? 'rewatch' : 'rewatches'}. Old favourites still hit.`) : ''}
      ${t.avgRating ? card(`${t.avgRating.toFixed(1)}/10`, `average rating over ${plural(t.rated, 'title')}`) : ''}
      ${r.topRated.length ? `<section class="rv-card wide"><span>Your highest rated</span>${posterRow(r.topRated, (x) => stars(x.rating, { size: 'sm' }))}</section>` : ''}
      ${r.directors[0] && r.directors[0].titles > 1 ? card(esc(r.directors[0].label), `was your most watched director, ${plural(r.directors[0].titles, 'film')}`) : ''}
      ${r.actors[0] && r.actors[0].titles > 1 ? card(esc(r.actors[0].label), `showed up in ${plural(r.actors[0].titles, 'title')} you watched`) : ''}
      <div class="rv-grid">
        ${r.first ? card(esc(name(r.first.key)), `opened your year on ${fmtDate(r.first.date)}`) : ''}
        ${r.last ? card(esc(name(r.last.key)), `is the latest, on ${fmtDate(r.last.date)}`) : ''}
      </div>
      <p class="center">${wrapped.isOpen(year) ? `<a class="btn primary" href="#/wrapped/${year}">🎁 Play your ${year} Wrapped</a> ` : ''}<a class="btn" href="#/stats?p=${year}">See every ${year} stat</a></p>
    </div>`;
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
        <div class="row"><button class="btn" id="syncNow" type="button">Sync now</button><a class="btn" href="#/history">Earlier versions</a><button class="btn danger" id="syncOff" type="button">Turn off on this device</button></div>
        <p class="small muted">Something missing or changed by mistake? <a href="#/history">Earlier versions</a> lets you see your log as it was on any day and go back to it.</p>
      </section>` : `
      <section class="panel">
        <h2>Sync <span class="pill off">Off</span></h2>
        ${partner.joinForm()}
        <h3 class="small">Or set up your own storage</h3>
        <p class="small">Right now your log lives only in this browser. Turn on sync and it is saved to a private space in your own GitHub account, automatically, and is the same on every phone and computer you use. A new phone just needs the same code pasted in.</p>
        <ol class="steps small">
          <li><b>Create the storage.</b> Open <a href="https://github.com/new?name=movie-tracker-data&visibility=private" target="_blank" rel="noopener">github.com/new</a>, name it <code>movie-tracker-data</code>, choose <b>Private</b>, and press <b>Create repository</b>.</li>
          <li><b>Create your sync code.</b> Open <a href="https://github.com/settings/personal-access-tokens/new?name=Reel+Log&amp;contents=write&amp;expires_in=none" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a>. Name it <code>Reel Log</code>. Set Expiration to <b>No expiration</b>. Under Repository access choose <b>Only select repositories</b> and pick <code>movie-tracker-data</code>. Under Permissions, add <b>Contents</b> and set it to <b>Read and write</b>. Press <b>Generate token</b> and copy the code that starts with <code>github_pat_</code>.</li>
          <li><b>Paste it here</b> and press Turn on. Do this once on each device. Your TMDB key comes along automatically.</li>
        </ol>
        <form id="syncForm" class="row">
          <input type="password" name="token" placeholder="Paste your sync code (github_pat_…)" autocomplete="off" aria-label="Sync code">
          <button class="btn primary" type="submit">Turn on</button>
        </form>
        <p id="syncLine" class="small muted">The code can only reach that one repository, and it is kept only on this device.</p>
      </section>`;
    app.innerHTML = `<h1>Settings</h1>
      ${syncPanel}
      ${partner.settingsPanel()}
      <section class="panel">
        <h2>TMDB key</h2>
        <p class="small">Movie and show search uses The Movie Database, which is free for personal use. Create an account at <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">themoviedb.org</a>, then copy the <b>API Read Access Token</b> (or API Key) from <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">Settings → API</a> and paste it here. ${sync.isOn() ? 'Sync is on, so it is also saved in your private storage repository and your other devices get it automatically.' : "It's stored only on this device until you turn on sync. Then it is saved with your log, and other devices get it automatically."}</p>
        <form id="keyForm" class="row">
          <input type="password" name="key" placeholder="Paste your TMDB token or key" value="${esc(tmdb.getKey())}" autocomplete="off" aria-label="TMDB key">
          <button class="btn primary" type="submit">Save</button>
        </form>
        <p id="keyStatus" class="small muted">${tmdb.hasKey() ? 'A key is saved.' : 'No key saved yet.'}</p>
      </section>
      <section class="panel">
        <h2>Streaming country</h2>
        <p class="small">“Where to watch” shows the services in this country.</p>
        <select id="region" aria-label="Streaming country">${['NO', 'SE', 'DK', 'FI', 'GB', 'US', 'DE', 'NL', 'FR', 'ES', 'JP', 'KR'].map((r) => `<option value="${r}" ${tmdb.getRegion() === r ? 'selected' : ''}>${esc(browseUi.regionName(r))}</option>`).join('')}</select>
      </section>
      ${streams.settingsPanel()}
      ${money.settingsPanel()}
      <section class="panel">
        <h2>Check the app</h2>
        <p class="small">Looks for anything in your log that would make stats count wrong, and checks that every hand-picked list finds the right films on TMDB.</p>
        <a class="btn" href="#/check">Run the check</a>
      </section>
      <section class="panel">
        <h2>Download a copy</h2>
        <p class="small">An extra copy for your own peace of mind. <b>Backup file</b> saves your whole log as one file that Restore can read back. The two spreadsheets open in Excel, Numbers or Google Sheets: one row per film or show, and one row per diary entry. None of them include your TMDB key or sync codes.</p>
        <p class="small muted">${plural(c.moviesSeen, 'movie')} seen · ${plural(c.episodesSeen, 'episode')} seen · ${plural(c.diaryEntries, 'diary entry', 'diary entries')} · ${plural(c.watchlist, 'title')} on watchlist</p>
        <div class="row">
          <button class="btn" id="exportBtn" type="button">Backup file</button>
          <button class="btn" id="csvTitles" type="button">Spreadsheet of titles</button>
          <button class="btn" id="csvDiary" type="button">Spreadsheet of diary</button>
          <label class="btn" for="importFile">Restore from backup</label>
          <input type="file" id="importFile" accept="application/json,.json" hidden>
        </div>
      </section>
      <p class="muted small center">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>`;
    partner.bindJoinForm(app, () => render());
    partner.bindSettingsPanel(app, () => render());
    streams.bindSettings(app, () => render());
    money.bindSettings(app);
    app.querySelector('#region').onchange = (e) => { tmdb.setRegion(e.target.value); toast(`Showing streaming in ${browseUi.regionName(e.target.value)}`); };
    const syncForm = app.querySelector('#syncForm');
    if (syncForm) syncForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const line = app.querySelector('#syncLine');
      const btn = syncForm.querySelector('button');
      btn.disabled = true;
      line.textContent = 'Checking with GitHub…';
      try {
        const repo = await sync.connect(new FormData(syncForm).get('token'));
        toast(`Sync is on · ${plural(db.counts().moviesSeen, 'movie')} seen${tmdb.hasKey() ? ' · search is ready' : ''}`);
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
      sync.syncNow(); // share the new key (or its removal) with your other devices
      if (!tmdb.hasKey()) { status.textContent = 'Key removed.'; return; }
      status.textContent = 'Checking…';
      try { await tmdb.search('Alien'); status.textContent = `✓ Key works. You can search now.${sync.isOn() ? ' Your other devices will get it through sync.' : ''}`; alerts.refresh(); }
      catch (err) { status.textContent = err.message === 'BAD_KEY' ? 'TMDB rejected that key. Check you copied all of it.' : 'Saved, but TMDB could not be reached to check it.'; }
    });
    app.querySelector('#exportBtn').onclick = exporter.downloadBackup;
    app.querySelector('#csvTitles').onclick = exporter.downloadTitles;
    app.querySelector('#csvDiary').onclick = exporter.downloadDiary;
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

// Your TMDB key arrived from another device: search works now, so redraw.
sync.onSettings(() => {
  if (current?.name === 'settings') return; // Settings redraws itself after turning sync on
  toast('Your TMDB key arrived through sync. Search is ready.');
  if (current?.name === 'home' || current?.name === 'search') route(); else current?.refresh?.();
  alerts.refresh();
});

// ---- Start -----------------------------------------------------------------

// The log forms, for "Log it too" on something your partner logged with you.
couple.useForms({ film: (m, from) => openLog(m, null, from), episodes: (m, from) => openEpisodeLog(m, { from }) });

await db.load();
route();
sync.start();
partner.start();

// The other person's log arrived or changed: redraw where it shows.
partner.onUpdate(() => {
  if (!current) return;
  if (current.partner || current.name === 'home') current.refresh?.();
  else if (current.partnerKey) { const el = app.querySelector('#partnerLine'); if (el) el.outerHTML = partner.titlePanel(current.partnerKey); }
  else if (current.name === 'settings' && !app.querySelector('#inviteForm')) route();
});
sync.onPartner(() => { if (current?.name === 'settings' && !app.querySelector('#inviteForm')) route(); });

// Check your shows for new seasons and episodes now and then, and when the app comes back into view.
alerts.onUpdate(() => { if (current?.name === 'home' || current?.name === 'library' || current?.name === 'show') current?.refresh?.(); });
setTimeout(() => alerts.refresh(), 1500);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') alerts.refresh(); });
db.onChange(() => alerts.badge());
alerts.badge();
badges.start();
milestones.start();
// Collections finished without being tracked are found in the background.
browseUi.onCollectionsFound((found) => {
  if (found.length) toast(found.length === 1 ? `🏁 Collection complete: ${found[0].name}` : `🏁 ${found.length} collections complete, see Library → Collections`);
  if (['library', 'badges', 'badge', 'together', 'home', 'theme'].includes(current?.name)) current?.refresh?.();
  if (found.length) badges.start();
});
setTimeout(() => browseUi.scanCollections(), 4000);
offline.start();
setTimeout(() => streams.check(), 4000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') streams.check(); });
streams.onUpdate(() => { if (current?.name === 'home') current.refresh?.(); });
match.start();

// Updates: the app loads its newest version whenever it starts with a
// connection. A phone often keeps the app open in the background for days,
// though, so it also checks when it comes back into view, and says so when a
// new version has arrived: one tap reloads into it.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    setInterval(() => reg.update().catch(() => {}), 6 * 3600e3);
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateReady(); });
}

function showUpdateReady() {
  if (document.getElementById('updateBar')) return;
  const bar = document.createElement('div');
  bar.id = 'updateBar';
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>✨ A new version of Reel Log is ready.</span><button type="button" class="btn primary">Update now</button>';
  bar.querySelector('button').onclick = async () => { await db.flush().catch(() => {}); location.reload(); };
  document.body.appendChild(bar);
}
