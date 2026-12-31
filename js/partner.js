// Shared viewing: see one other person's log next to yours.
//
// Each of you keeps your own log in your own private repository and syncs it
// as usual. On top of that, each side has a read-only code for the other's
// log (the partner link in sync.js), so you can see what they have seen, their
// watchlist and their diary, and they can see yours. Nobody can change the
// other's log: the reading code has "Contents: Read-only".
//
// Setting it up (done once, by the person who already has Reel Log):
//   1. a second private repository for the new person's log,
//   2. a code that can read and write only that repository (theirs to keep),
//   3. a read-only code for both repositories (shared by the two of you).
// The app checks all three, saves the TMDB key and the partner link into the
// new repository, and turns it into an invite code. The new person opens the
// invite link (or pastes the code) and their log starts syncing, with no
// GitHub account of their own.

import * as db from './db.js';
import * as sync from './sync.js';
import * as tmdb from './tmdb.js';
import * as couple from './couple.js';
import * as match from './match.js';
import { app, esc, fmtDate, plural, epLabel, linkFor, poster, stars, toast } from './ui.js';

const LOG_FILE = 'reel-log.json';
const SETTINGS_FILE = 'settings.json';
const CACHE = 'partner-log';
const INVITE_PREFIX = 'RL1.';

let data = null;      // their log
let fetchedAt = '';   // when it was last read from GitHub
let problem = '';     // why the last read failed, if it did
let loading = null;
let cachedFor = '';   // repo the cached copy belongs to
let theirSettings = null; // their settings.json, for the name they know you by
const listeners = new Set();

export const get = () => sync.getPartner();
export const isOn = () => !!get();
export const name = () => get()?.name || 'Partner';
// Their log without the ratings they are keeping secret from you for now. The
// rest of the app must read it from here, never from data.
let seen = null;
export function log() {
  if (!data) return data;
  if (seen?.data !== data || seen.v !== version) seen = { data, v: version, out: match.masked(data) };
  return seen.out;
}
export const lastRead = () => fetchedAt;
export const error = () => problem;
// The name the other person uses for you (what they tick under "With" when you
// watch together): from the link on their side, else the name you gave yourself.
export function selfName() {
  const n = theirSettings?.partner?.name;
  if (n) return n;
  try { return localStorage.getItem('myName') || ''; } catch { return ''; }
}
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const tell = () => listeners.forEach((fn) => fn());

// ---- Reading their log -------------------------------------------------------

export async function refresh() {
  const p = get();
  if (!p) return;
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await sync.readFile(p.repo, LOG_FILE, p.token);
      if (res.status === 404) {
        // No log yet (they haven't opened the app), or the code can't see it.
        const info = await sync.repoInfo(p.repo, p.token);
        if (!info) throw new Error(`The reading code can't see ${p.repo}. It may have been deleted or expired.`);
        data = { library: {}, watches: [], movies: {} };
      } else if (res.status === 401) {
        throw new Error('GitHub no longer accepts the reading code. It may have been deleted or expired.');
      } else if (!res.text) {
        throw new Error(`GitHub answered with an error (${res.status}).`);
      } else {
        const parsed = JSON.parse(res.text);
        if (!db.isValid(parsed)) throw new Error(`${name()}'s log is not in the expected format.`);
        // Title details live in their own file since the log was split in two.
        if (parsed.titlesFile) {
          try {
            const t = await sync.readFile(p.repo, sync.TITLES_FILE, p.token);
            if (t.text) parsed.movies = { ...(JSON.parse(t.text).movies || {}), ...Object.fromEntries(Object.entries(parsed.movies || {})) };
          } catch { /* posters are a nice-to-have */ }
        }
        data = parsed;
      }
      try {
        const st = await sync.readFile(p.repo, SETTINGS_FILE, p.token);
        if (st.text) { const j = JSON.parse(st.text); theirSettings = { partner: j?.partner?.name ? { name: j.partner.name } : null }; }
      } catch { /* the name is a nice-to-have */ }
      fetchedAt = new Date().toISOString();
      problem = '';
      cachedFor = p.repo;
      db.stash(CACHE, { repo: p.repo, at: fetchedAt, data, settings: theirSettings });
    } catch (e) {
      problem = e.message === 'No connection' || e.code === 'offline' ? 'Offline' : e.message;
    } finally {
      loading = null;
      tell();
    }
  })();
  return loading;
}

let lastTry = 0;
export async function start() {
  const cached = await db.unstash(CACHE);
  if (cached && cached.repo === get()?.repo) { data = cached.data; fetchedAt = cached.at; cachedFor = cached.repo; theirSettings = cached.settings || null; tell(); }
  const maybe = () => {
    if (!isOn() || document.visibilityState !== 'visible' || Date.now() - lastTry < 120000) return;
    lastTry = Date.now();
    refresh();
  };
  document.addEventListener('visibilitychange', maybe);
  window.addEventListener('online', () => { lastTry = 0; maybe(); });
  maybe();
  // The link changed (here or on another of your devices): start over.
  sync.onPartner((p) => {
    if (p && p.repo === cachedFor) { refresh(); return; }
    data = null; fetchedAt = ''; problem = ''; cachedFor = ''; theirSettings = null;
    if (p) refresh(); else { db.stash(CACHE, null); tell(); }
  });
}

// ---- Comparing ---------------------------------------------------------------

// What a log adds up to, using the same helpers as your own numbers.
function summarize(state) {
  return db.withState(state, () => {
    const counts = db.counts();
    const seen = new Set(db.watchedIds());
    const shows = new Map();
    for (const key of db.showIds()) {
      const p = db.showProgress(key);
      if (p.episodesSeen) { seen.add(key); shows.set(key, p); }
    }
    const watchlist = db.watchlistIds();
    const s = db.getState();
    const rating = (k) => s.library[k]?.rating || null;
    const favs = db.favouriteIds();
    return { counts, seen, shows, watchlist, wlSet: new Set(watchlist), favs, favSet: new Set(favs), rating, state: s };
  });
}

let memo = null;
export function both() {
  const mine = db.getState();
  if (memo && memo.mine === mine && memo.theirs === data && memo.v === version) return memo.out;
  const me = summarize(mine);
  const them = summarize(log());
  const together = mine.watches.filter((w) => (w.with || []).some((n) => sameName(n, name()))).length;
  memo = { mine, theirs: data, v: version, out: { me, them, together } };
  return memo.out;
}
let version = 0;
db.onChange(() => { version++; });
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export const snap = (key) => log()?.movies?.[key] || db.getState().movies[key] || null;

// "Seen · 8/10 · 2 viewings" for one title, for the movie and show pages.
export function titlePanel(key) {
  if (!isOn()) return '';
  key = String(key);
  if (!log()) return `<section class="panel partner-line" id="partnerLine"><span class="who">${esc(name())}</span> <span class="muted small">${problem ? esc(problem) : 'Loading…'}</span></section>`;
  const { them } = both();
  const e = log().library?.[key] || {};
  const parts = [];
  if (db.isTv(key)) {
    const p = them.shows.get(key);
    if (p) parts.push(p.finished ? 'Finished' : p.lastSeen ? `Up to ${epLabel(p.lastSeen.season, String(p.lastSeen.episode))}` : 'Started', plural(p.episodesSeen, 'episode'));
  } else if (them.seen.has(key)) {
    const n = log().watches.filter((w) => w.movieId === key).length + (e.seen ? 1 : 0);
    parts.push(n > 1 ? `Seen ${n}×` : 'Seen');
  }
  if (e.rating) parts.push(stars(db.score(e.rating), { size: 'sm' }));
  if (e.fav) parts.push('<span class="tag fav">♥ Favourite</span>');
  if (e.watchlist) parts.push('<span class="tag wl">On watchlist</span>');
  const last = log().watches.filter((w) => w.movieId === key).sort(db.byDateDesc)[0];
  if (last) parts.push(`<span class="muted">last ${fmtDate(last.date)}</span>`);
  return `<section class="panel partner-line" id="partnerLine"><a class="who" href="#/together">${esc(name())}</a> ${parts.length ? parts.join(' <span class="dot">·</span> ') : `<span class="muted">hasn't seen this</span>`}${couple.titleExtra(key)}</section>`;
}

// One line for the Home quick links.
export function homeLink() {
  if (!isOn()) return '';
  let line = 'See what they have seen';
  if (log()) {
    const { me, them } = both();
    const shared = me.watchlist.filter((k) => them.wlSet.has(k)).length;
    const inbox = couple.inboxCount();
    line = inbox ? `${plural(inbox, 'new thing', 'new things')} from ${esc(name())}` : shared ? `${plural(shared, 'title')} on both watchlists · pick one` : `${plural(them.counts.moviesSeen, 'movie')} seen`;
  }
  return `<a href="#/together"><b>You &amp; ${esc(name())}</b><span>${line}</span></a>`;
}

// ---- Together page ------------------------------------------------------------

const TABS = { overview: 'Overview', pick: 'Movie night', swipe: 'Swipe', taste: 'Taste match', stats: 'Together', recs: 'Recommend', favs: '♥ Favourites', watchlist: 'Watchlist', seen: 'Seen', diary: 'Diary' };

function grid(keys, meta = () => '') {
  return `<ul class="grid">${keys.map((k) => {
    const m = snap(k) || { title: 'Unknown' };
    return `<li><a href="${linkFor(k)}" title="${esc(m.title)} ${esc(m.year || '')}">${poster(m.posterPath, m.title)}<span class="grid-meta small">${meta(k)}</span></a></li>`;
  }).join('')}</ul>`;
}

function row(keys) {
  return `<div class="row-scroll">${keys.map((k) => { const m = snap(k) || { title: 'Unknown' }; return `<a class="mini" href="${linkFor(k)}">${poster(m.posterPath, m.title)}</a>`; }).join('')}</div>`;
}

function diaryRows(watches, limit = 0) {
  const rating = (w) => db.watchRating(w, log());
  const list = [...watches].sort(db.byDateDesc).slice(0, limit || undefined);
  return `<ul class="watch-list">${list.map((w) => {
    const m = snap(w.movieId) || { title: 'Unknown' };
    const tv = db.isTv(w.movieId);
    return `<li><a class="watch-row" href="${linkFor(w.movieId)}">
      <span class="date">${fmtDate(w.date)}</span>
      <span class="t">${esc(m.title)}${tv ? ` <span class="muted">${epLabel(w.season, w.eps)}</span>` : ''}</span>
      ${rating(w) ? stars(db.score(rating(w)), { size: 'sm' }) : ''}
    </a></li>`;
  }).join('')}</ul>`;
}

const scoreOf = (r) => (r ? db.score(r) : null);
const bothScores = (me, them) => (k) => {
  const a = scoreOf(me.rating(k)), b = scoreOf(them.rating(k));
  return [b ? `<span class="who-score">${esc(initial(name()))} ${stars(b, { size: 'sm' })}</span>` : '', a ? `<span class="who-score">You ${stars(a, { size: 'sm' })}</span>` : ''].join(' ');
};
const initial = (n) => (n || '?').trim().split(/\s+/)[0];

export function togetherView(view, tab, params) {
  tab = TABS[tab] ? tab : 'overview';
  let filter = params?.get('f') || '';
  const render = () => {
    if (view.dead) return;
    const who = esc(name());
    if (!isOn()) {
      app.innerHTML = `<h1>Shared viewing</h1><section class="empty-hero"><p>Share your log with one other person and see theirs: what you have both seen, each other's watchlist and diary. Set it up in <a href="#/settings">Settings → Shared viewing</a>.</p></section>`;
      return;
    }
    const tabs = `<div class="tabs" role="tablist">${Object.entries(TABS).map(([k, v]) => `<a role="tab" href="#/together/${k}" class="${k === tab ? 'sel' : ''}" aria-selected="${k === tab}">${v}</a>`).join('')}</div>`;
    const status = problem ? `<div class="banner">Couldn't update ${who}'s log: ${esc(problem)}${data ? ' Showing the last copy.' : ''}</div>` : '';
    if (!log()) {
      app.innerHTML = `<h1>You &amp; ${who}</h1>${status}<p class="muted center">${problem ? '' : 'Loading…'}</p>`;
      return;
    }
    const { me, them } = both();
    let body = '';
    let extra = null;
    if (tab === 'overview') {
      const shared = me.watchlist.filter((k) => them.wlSet.has(k));
      const bothFav = them.favs.filter((k) => me.favSet.has(k));
      const seenBoth = [...them.seen].filter((k) => me.seen.has(k));
      const rated = seenBoth.filter((k) => me.rating(k) && them.rating(k));
      const gap = rated.length ? rated.reduce((n, k) => n + Math.abs(db.score(me.rating(k)) - db.score(them.rating(k))), 0) / rated.length : 0;
      const close = rated.filter((k) => Math.abs(db.score(me.rating(k)) - db.score(them.rating(k))) <= 1).length;
      const c1 = me.counts, c2 = them.counts;
      const line = (label, a, b) => `<tr><th scope="row">${label}</th><td class="${a > b ? 'lead' : ''}">${a.toLocaleString()}</td><td class="${b > a ? 'lead' : ''}">${b.toLocaleString()}</td></tr>`;
      body = `
        <table class="versus"><thead><tr><th></th><th>You</th><th>${who}</th></tr></thead><tbody>
          ${line('Movies seen', c1.moviesSeen, c2.moviesSeen)}
          ${line('Episodes seen', c1.episodesSeen, c2.episodesSeen)}
          ${line('Hours watched', c1.hours, c2.hours)}
          ${line(`Films in ${c1.year}`, c1.thisYear, c2.thisYear)}
          ${line('Shows finished', c1.showsFinished, c2.showsFinished)}
          ${line('On watchlist', c1.watchlist, c2.watchlist)}
        </tbody></table>
        <section class="tiles" aria-label="Together">
          <a class="tile" href="#/together/seen?f=both"><b>${seenBoth.length.toLocaleString()}</b><span>seen by both</span></a>
          <a class="tile" href="#/together/watchlist?f=both"><b>${shared.length.toLocaleString()}</b><span>on both watchlists</span></a>
          <a class="tile" href="#/together/stats"><b>${couple.togetherCount().toLocaleString()}</b><span>watched together</span></a>
          <a class="tile" href="#/together/taste"><b>${rated.length ? couple.matchPct() + '%' : '–'}</b><span>${rated.length ? `taste match · ${close}/${rated.length} within 1 point` : 'taste match (rate a few)'}</span></a>
        </section>
        ${couple.overviewExtra()}
        ${shared.length ? `<section><div class="section-head"><h2>You both want to watch</h2><a href="#/together/watchlist?f=both">All</a></div>${row(shared.slice(0, 20))}</section>` : ''}
        ${them.favs.length ? `<section><div class="section-head"><h2>${bothFav.length ? 'You both love' : `${who}'s favourites`}</h2><a href="#/together/favs${bothFav.length ? '?f=both' : ''}">All</a></div>${row((bothFav.length ? bothFav : them.favs).slice(0, 20))}</section>` : ''}
        ${them.watchlist.length ? `<section><div class="section-head"><h2>${who}'s watchlist</h2><a href="#/together/watchlist">All ${them.watchlist.length}</a></div>${row(them.watchlist.slice(0, 20))}</section>` : ''}
        ${log().watches.length ? `<section><div class="section-head"><h2>${who}'s latest</h2><a href="#/together/diary">Diary</a></div>${diaryRows(log().watches, 6)}</section>` : ''}
        ${!them.seen.size && !them.watchlist.length ? `<section class="empty-hero"><p>${who}'s log is empty so far. It shows up here as soon as they start logging.</p></section>` : ''}`;
    } else if (tab === 'watchlist') {
      const all = them.watchlist;
      const chips = { '': `All ${all.length}`, both: 'On yours too', new: "You haven't seen" };
      const keys = filter === 'both' ? all.filter((k) => me.wlSet.has(k)) : filter === 'new' ? all.filter((k) => !me.seen.has(k)) : all;
      body = `<div class="filter-row">${Object.entries(chips).map(([k, v]) => `<a class="chip ${filter === k ? 'sel' : ''}" href="#/together/watchlist${k ? '?f=' + k : ''}">${v}</a>`).join('')}</div>
        ${keys.length ? grid(keys, (k) => (me.seen.has(k) ? '<span class="tag">You’ve seen it</span>' : me.wlSet.has(k) ? '<span class="tag wl">On yours</span>' : '')) : `<section class="empty-hero"><p>Nothing here.</p></section>`}`;
    } else if (tab === 'favs') {
      const sets = { them: them.favs, both: them.favs.filter((k) => me.favSet.has(k)), new: them.favs.filter((k) => !me.seen.has(k)), me: me.favs };
      const labels = { them: `${who}'s favourites`, both: 'You both love', new: "You haven't seen", me: 'Yours' };
      if (!sets[filter]) filter = 'them';
      const keys = sets[filter];
      body = `<div class="filter-row">${Object.entries(labels).map(([k, v]) => `<a class="chip ${filter === k ? 'sel' : ''}" href="#/together/favs?f=${k}">${v} ${sets[k].length.toLocaleString()}</a>`).join('')}</div>
        ${filter === 'new' && keys.length ? `<p class="muted small">${who} loves these and you haven't seen them yet. Good picks for a movie night.</p>` : ''}
        ${keys.length ? grid(keys, bothScores(me, them)) : `<section class="empty-hero"><p>${filter === 'me' ? 'Tap <b>♡ Favourite</b> on a film or show you have seen to add it here.' : filter === 'them' ? `${who} hasn't marked any favourites yet. They tap <b>♡ Favourite</b> on a title page in their own app.` : 'Nothing here.'}</p></section>`}`;
    } else if (tab === 'seen') {
      const theirs = [...them.seen], mine = [...me.seen];
      const sets = { them: theirs, both: theirs.filter((k) => me.seen.has(k)), only: theirs.filter((k) => !me.seen.has(k)), me: mine.filter((k) => !them.seen.has(k)) };
      const labels = { them: `All ${who} has seen`, both: 'Both', only: `Only ${who}`, me: 'Only you' };
      if (!sets[filter]) filter = 'them';
      const keys = sets[filter].sort((a, b) => (them.rating(b) || me.rating(b) || 0) - (them.rating(a) || me.rating(a) || 0) || String(snap(a)?.title || '').localeCompare(String(snap(b)?.title || '')));
      body = `<div class="filter-row">${Object.entries(labels).map(([k, v]) => `<a class="chip ${filter === k ? 'sel' : ''}" href="#/together/seen?f=${k}">${v} ${sets[k].length.toLocaleString()}</a>`).join('')}</div>
        ${filter === 'only' || filter === 'them' ? `<p class="muted small">${filter === 'only' ? `What ${who} has seen and you haven't. Good picks to ask about.` : ''}</p>` : ''}
        ${keys.length ? grid(keys, bothScores(me, them)) : `<section class="empty-hero"><p>Nothing here.</p></section>`}`;
    } else if (couple.TAB_VIEWS[tab] || match.TAB_VIEWS[tab]) {
      extra = (couple.TAB_VIEWS[tab] || match.TAB_VIEWS[tab])(view, params, render);
      body = tab === 'stats' ? match.secretSection() + extra.html : extra.html;
    } else {
      body = log().watches.length ? diaryRows(log().watches, 300) : `<section class="empty-hero"><p>${who} hasn't logged a dated watch yet.</p></section>`;
    }
    const when = fetchedAt ? new Date(fetchedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    app.innerHTML = `<h1>You &amp; ${who}</h1>${status}${tabs}${body}
      <p class="muted small center">${when ? `${who}'s log as of ${esc(when)}. ` : ''}<button type="button" class="link small" id="pRefresh">Refresh</button></p>`;
    app.querySelector('#pRefresh').onclick = () => { lastTry = Date.now(); refresh(); };
    extra?.bind?.(app);
  };
  view.refresh = render;
  view.partner = true;
  render();
  if (!fetchedAt || Date.now() - Date.parse(fetchedAt) > 60000) { lastTry = Date.now(); refresh(); }
}

// ---- Invite codes -------------------------------------------------------------

const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function encodeInvite(inv) { return INVITE_PREFIX + b64url(JSON.stringify(inv)); }
export function decodeInvite(code) {
  code = String(code || '').trim();
  const at = code.indexOf(INVITE_PREFIX);
  if (at < 0) return null;
  try {
    const inv = JSON.parse(unb64url(code.slice(at + INVITE_PREFIX.length).split(/[^A-Za-z0-9_-]/)[0]));
    return inv && inv.t && inv.r ? inv : null;
  } catch { return null; }
}
export const inviteLink = (code) => `${location.origin}${location.pathname}#/join/${code}`;

export const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 30);
export const repoFor = (personName) => `movie-tracker-data-${slug(personName) || 'partner'}`;

// Check the two codes, prepare the new repository and make the invite.
// Throws an Error with a message for the person on any problem.
export async function createInvite({ theirName, myName, writeCode, readCode }) {
  theirName = (theirName || '').trim();
  myName = (myName || '').trim();
  writeCode = (writeCode || '').trim();
  readCode = (readCode || '').trim();
  if (!theirName || !myName) throw new Error('Fill in both names first.');
  if (!writeCode || !readCode) throw new Error('Paste both codes first.');
  if (writeCode === readCode) throw new Error('The two codes are the same. They need to be two different codes.');
  const myRepo = sync.repoName();
  if (!myRepo) throw new Error('Turn on sync for your own log first.');

  const me = await sync.whoAmI(writeCode);
  if (!me) throw new Error(`GitHub didn't accept the code for ${theirName}. Copy it again, all of it.`);
  const repo = `${me.login}/${repoFor(theirName)}`;
  const info = await sync.repoInfo(repo, writeCode);
  if (!info) throw new Error(`The code for ${theirName} can't see ${repo}. Check the repository exists with exactly that name, and that the code was given access to it.`);
  if (info.private === false) throw new Error(`${repo} is public. Make it private first.`);
  if (await sync.repoInfo(myRepo, writeCode)) throw new Error(`The code for ${theirName} can also reach your own log (${myRepo}). Delete it and create it again with only ${repo} selected.`);

  if (!(await sync.whoAmI(readCode))) throw new Error("GitHub didn't accept the reading code. Copy it again, all of it.");
  if (!(await sync.repoInfo(myRepo, readCode))) throw new Error(`The reading code can't see your log (${myRepo}). Edit it on GitHub and select both repositories.`);
  if (!(await sync.repoInfo(repo, readCode))) throw new Error(`The reading code can't see ${repo}. Edit it on GitHub and select both repositories.`);
  // The reading code must not be able to change anything. Try, and undo if it could.
  const probe = await sync.writeFile(myRepo, '.reel-log-check', readCode, 'check', 'Check the reading code is read-only');
  if (probe.ok) {
    try { const sha = (await probe.json()).content.sha; await sync.deleteFile(myRepo, '.reel-log-check', readCode, sha, 'Remove check file'); } catch {}
    throw new Error('The reading code can change your log. Edit it on GitHub and set Contents to Read-only, then try again.');
  }

  // Their settings: your TMDB key, and the link back to your log.
  const now = new Date().toISOString();
  const existing = await sync.readFile(repo, SETTINGS_FILE, writeCode);
  let settings = {};
  try { settings = existing.text ? JSON.parse(existing.text) || {} : {}; } catch {}
  Object.assign(settings, { app: 'reel-log', partner: { name: myName, repo: myRepo, token: readCode }, partnerAt: now });
  if (tmdb.hasKey() && !settings.tmdbKey) Object.assign(settings, { tmdbKey: tmdb.getKey(), tmdbKeyAt: now });
  const put = await sync.writeFile(repo, SETTINGS_FILE, writeCode, JSON.stringify(settings, null, 2), 'Set up shared viewing', existing.sha);
  if (!put.ok) throw new Error(`The code for ${theirName} can see ${repo} but can't write to it. Edit it on GitHub and set Contents to Read and write.`);

  sync.setPartner({ name: theirName, repo, token: readCode });
  try { localStorage.setItem('myName', myName); } catch {}
  return encodeInvite({ v: 1, t: writeCode, r: repo, from: myName, to: theirName });
}

// Start syncing your own log from an invite. Your settings (TMDB key, the
// link to the other log) come down with the first sync.
export async function join(code) {
  const inv = decodeInvite(code);
  if (!inv) throw new Error("That doesn't look like a Reel Log invite code. Copy it again, all of it.");
  if (sync.isOn()) {
    if (sync.repoName() === inv.r) return inv;
    throw new Error(`This device already syncs a log (${sync.repoName()}). Turn sync off in Settings first if you want to switch.`);
  }
  await sync.connect(inv.t, inv.r);
  refresh();
  return inv;
}

// ---- Settings panels -------------------------------------------------------------

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function joinForm() {
  let pending = '';
  try { pending = localStorage.getItem('pendingInvite') || ''; } catch {}
  return `<form id="joinForm" class="join">
      <label for="joinCode"><b>Got an invite?</b> Paste the invite code (or the whole link) here.</label>
      <div class="row"><input id="joinCode" name="code" placeholder="RL1.…" value="${esc(pending)}" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn primary" type="submit">Join</button></div>
      <p class="small muted" id="joinLine"></p>
    </form>`;
}

export function bindJoinForm(root, done) {
  const form = root.querySelector('#joinForm');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const line = form.querySelector('#joinLine');
    const btn = form.querySelector('button');
    btn.disabled = true;
    line.textContent = 'Setting up your log…';
    try {
      const inv = await join(new FormData(form).get('code'));
      try { localStorage.removeItem('pendingInvite'); } catch {}
      toast(`Welcome! Your log is synced${inv.from ? ` and connected with ${inv.from}` : ''}.`);
      done?.(inv);
    } catch (err) {
      line.textContent = err.code === 'offline' ? "Couldn't reach GitHub. Check your connection and try again." : err.message;
      btn.disabled = false;
    }
  });
}

const PAT = 'https://github.com/settings/personal-access-tokens/new';

export function settingsPanel() {
  const p = get();
  if (p) {
    const when = fetchedAt ? new Date(fetchedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    return `<section class="panel" id="sharePanel">
      <h2>Shared viewing <span class="pill ${problem ? 'error' : 'ok'}">${problem ? 'Problem' : 'On'}</span></h2>
      <p class="small">You can see <b>${esc(p.name)}</b>'s log on <a href="#/together">You &amp; ${esc(p.name)}</a> and on every movie and show page, and they can see yours. Neither of you can change the other's log.</p>
      <p class="small muted">${problem ? esc(problem) : when ? `Last read ${esc(when)}.` : ''}</p>
      <div class="row"><a class="btn" href="#/together">Open</a><button class="btn danger" id="shareOff" type="button">Stop showing ${esc(p.name)}'s log</button></div>
      <p class="small muted">Stopping only hides it on your devices. To take back access completely, delete the codes at <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">github.com/settings/personal-access-tokens</a>.</p>
    </section>`;
  }
  if (!sync.isOn()) return '';
  const myRepo = sync.repoName();
  const myRepoName = myRepo.split('/')[1] || 'movie-tracker-data';
  let myName = '';
  try { myName = localStorage.getItem('myName') || ''; } catch {}
  return `<section class="panel" id="sharePanel">
    <h2>Shared viewing <span class="pill off">Off</span></h2>
    <p class="small">Give one other person their own Reel Log, connected to yours. Each of you logs your own watches, and each can see the other's seen list, watchlist, ratings and diary. Neither can change the other's log, and they don't need a GitHub account. Takes about five minutes, on a computer is easiest.</p>
    <form id="inviteForm" class="steps-form">
      <ol class="steps small">
        <li><b>Names.</b>
          <div class="row"><input name="theirName" placeholder="Their name" autocomplete="off" aria-label="Their name"><input name="myName" placeholder="Your name" value="${esc(myName)}" autocomplete="off" aria-label="Your name"></div></li>
        <li><b>Create their storage.</b> Open <a data-l="repo" href="#" target="_blank" rel="noopener">github.com/new</a>, name it <code data-t="repo"></code>, choose <b>Private</b>, and press <b>Create repository</b>.</li>
        <li><b>Create their sync code.</b> Open <a data-l="write" href="#" target="_blank" rel="noopener">${PAT.replace('https://', '')}</a>. Name it <code data-t="writeName"></code>. Set Expiration to <b>No expiration</b>. Under Repository access choose <b>Only select repositories</b> and pick <b>only</b> <code data-t="repo"></code>. Under Permissions, add <b>Contents</b> and set it to <b>Read and write</b>. Press <b>Generate token</b>, copy the code and paste it here:
          <input type="password" name="writeCode" placeholder="Their sync code (github_pat_…)" autocomplete="off" aria-label="Their sync code"></li>
        <li><b>Create the shared reading code.</b> Open the same page again: <a data-l="read" href="#" target="_blank" rel="noopener">${PAT.replace('https://', '')}</a>. Name it <code>Reel Log shared reading</code>. Expiration <b>No expiration</b>. Choose <b>Only select repositories</b> and pick <b>both</b> <code>${esc(myRepoName)}</code> and <code data-t="repo"></code>. Add <b>Contents</b> and leave it on <b>Read-only</b>. Generate, copy and paste it here:
          <input type="password" name="readCode" placeholder="Shared reading code (github_pat_…)" autocomplete="off" aria-label="Shared reading code"></li>
        <li><b>Make the invite.</b> The app checks everything, including that nobody can change your log with these codes.
          <div class="row"><button class="btn primary" type="submit">Create invite</button></div></li>
      </ol>
      <p class="small muted" id="inviteLine"></p>
    </form>
    <div id="inviteOut" hidden></div>
  </section>`;
}

export function bindSettingsPanel(root, rerender) {
  const off = root.querySelector('#shareOff');
  if (off) off.onclick = () => {
    if (!confirm(`Stop showing ${name()}'s log on your devices?`)) return;
    sync.setPartner(null);
    rerender();
  };
  const form = root.querySelector('#inviteForm');
  if (!form) return;
  const fill = () => {
    const n = form.theirName.value.trim();
    const repo = repoFor(n);
    form.querySelectorAll('[data-t="repo"]').forEach((c) => (c.textContent = repo));
    form.querySelectorAll('[data-t="writeName"]').forEach((c) => (c.textContent = `Reel Log for ${n || '…'}`));
    form.querySelector('[data-l="repo"]').href = `https://github.com/new?name=${encodeURIComponent(repo)}&visibility=private`;
    form.querySelector('[data-l="write"]').href = `${PAT}?name=${encodeURIComponent(`Reel Log for ${n || 'partner'}`)}&contents=write&expires_in=none`;
    form.querySelector('[data-l="read"]').href = `${PAT}?name=${encodeURIComponent('Reel Log shared reading')}&contents=read&expires_in=none`;
  };
  form.theirName.addEventListener('input', fill);
  fill();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const line = form.querySelector('#inviteLine');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    line.textContent = 'Checking with GitHub…';
    try {
      const f = new FormData(form);
      const theirName = f.get('theirName').trim();
      const code = await createInvite({ theirName, myName: f.get('myName'), writeCode: f.get('writeCode'), readCode: f.get('readCode') });
      showInvite(root, code, theirName);
      form.hidden = true;
    } catch (err) {
      line.textContent = err.code === 'offline' ? "Couldn't reach GitHub. Check your connection and try again." : err.message;
      btn.disabled = false;
    }
  });
}

function showInvite(root, code, theirName) {
  const out = root.querySelector('#inviteOut');
  const link = inviteLink(code);
  const who = esc(theirName);
  out.hidden = false;
  out.innerHTML = `<p class="small"><b>✓ All set.</b> Send ${who} this link, for example in a chat. It works once per phone or computer; keep it private, because it opens ${who}'s log.</p>
    <div class="row"><input readonly value="${esc(link)}" aria-label="Invite link" id="inviteLink"><button class="btn primary" type="button" id="copyInvite">Copy link</button></div>
    <p class="small"><b>On an iPhone</b>, ${who} opens the link in Safari, taps the Share button and <b>Add to Home Screen</b>, then opens Reel Log from the Home Screen and pastes the code it shows. <b>On Android</b>, opening the link and tapping Join is enough.</p>
    <p class="small muted">You can find ${who} under <a href="#/together">You &amp; ${who}</a> once they start logging. This invite is not shown again; to make a new one, stop shared viewing and run these steps with new codes.</p>`;
  out.querySelector('#copyInvite').onclick = () => copy(link, 'Invite link copied');
}

export async function copy(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { toast('Select the text and copy it'); }
}

// ---- The page an invite link opens ---------------------------------------------

export function joinView(view, code) {
  const inv = decodeInvite(code);
  if (inv && sync.isOn() && sync.repoName() === inv.r) { history.replaceState(null, '', '#/'); location.hash = '#/'; return; }
  const iosBrowser = isIos() && !isInstalled();
  const from = esc(inv?.from || 'Someone');
  const to = inv?.to ? `, ${esc(inv.to)}` : '';
  if (!inv) {
    app.innerHTML = `<h1>Invite</h1><div class="banner">This invite link is incomplete. Ask for it again, or paste the code in <a href="#/settings">Settings</a>.</div>`;
    return;
  }
  app.innerHTML = `<section class="join-hero">
      <img src="icons/icon.svg" alt="" width="72" height="72">
      <h1>Hi${to}!</h1>
      <p>${from} invited you to <b>Reel Log</b>: your own movie and TV log, connected to theirs. You'll see each other's seen lists, watchlists and diaries, and each of you only edits your own.</p>
    </section>
    ${iosBrowser ? `<section class="panel">
      <h2>Put it on your Home Screen first</h2>
      <ol class="steps">
        <li>Tap <b>Copy code</b> below.</li>
        <li>Tap the <b>Share</b> button <span aria-hidden="true" class="share-ico">⬆︎</span> at the bottom of Safari, then <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Open <b>Reel Log</b> from your Home Screen, tap the box under <b>Got an invite?</b>, tap <b>Paste</b>, then <b>Join</b>.</li>
      </ol>
      <div class="row"><input readonly value="${esc(code)}" aria-label="Invite code" id="inviteCode"><button class="btn primary" type="button" id="copyCode">Copy code</button></div>
      <p class="small muted">The Home Screen app keeps its own storage, separate from Safari, which is why the code goes in there. Your log is saved online either way.</p>
      <p class="small"><button type="button" class="link" id="joinHere">Or just use it here in Safari</button></p>
    </section>` : `<section class="panel">
      <p>Tap Join and your log starts. It is saved online, so it survives switching phones.</p>
      <div class="row"><button class="btn primary" type="button" id="joinHere">Join</button></div>
      <p class="small muted">On Android, add it to your home screen from the browser menu (⋮ → Add to Home screen / Install app) after joining.</p>
    </section>`}
    <p class="small muted" id="joinLine"></p>`;
  const line = app.querySelector('#joinLine');
  const copyBtn = app.querySelector('#copyCode');
  if (copyBtn) copyBtn.onclick = () => copy(code, 'Code copied. Now add Reel Log to your Home Screen.');
  app.querySelector('#joinHere').onclick = async (e) => {
    e.target.disabled = true;
    line.textContent = 'Setting up your log…';
    try {
      await join(code);
      toast(`Welcome! Connected with ${inv.from || 'your partner'}.`);
      location.hash = '#/';
    } catch (err) {
      line.textContent = err.code === 'offline' ? "Couldn't reach GitHub. Check your connection and try again." : err.message;
      e.target.disabled = false;
    }
  };
  // Remember the invite so the Home Screen app can offer it if iOS shares the page's storage.
  try { localStorage.setItem('pendingInvite', code); } catch {}
}
