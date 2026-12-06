// Earlier versions of your log (#/history), a safety net.
//
// GitHub keeps every copy of reel-log.json that sync ever saved. This page
// lists them by day, shows what a day's copy had compared with now, and can
// make the log exactly that again (db.restoreTo), on every device. Going back
// is itself saved as a new copy, so it can be undone from the same list.

import * as db from './db.js';
import * as sync from './sync.js';
import { app, esc, plural, toast, linkFor } from './ui.js';

const dayOf = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDay = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

// What a copy of the log adds up to.
export function summary(state) {
  return db.withState(state, () => {
    const c = db.counts();
    const s = db.getState();
    const rated = Object.values(s.library).filter((e) => e.rating).length;
    return { movies: c.moviesSeen, episodes: c.episodesSeen, diary: c.diaryEntries, watchlist: c.watchlist, rated, lists: db.allLists().length };
  });
}

// Titles that are in one copy and not the other (seen, watchlist or rating).
export function differences(older, now) {
  const look = (st) => db.withState(st, () => {
    const out = new Map();
    const s = db.getState();
    for (const id of db.watchedIds()) out.set(id, 'seen');
    for (const id of db.showIds()) out.set(id, 'seen');
    for (const [id, e] of Object.entries(s.library)) if (e.watchlist && !out.has(id)) out.set(id, 'watchlist');
    return out;
  });
  const a = look(older), b = look(now);
  const back = [...a.keys()].filter((k) => !b.has(k));
  const gone = [...b.keys()].filter((k) => !a.has(k));
  const ratings = [];
  for (const [k, e] of Object.entries(older.library || {})) {
    const n = now.library?.[k];
    if (e.rating && n?.rating && e.rating !== n.rating) ratings.push({ key: k, then: db.score(e.rating), now: db.score(n.rating) });
  }
  const wa = (older.watches || []).length, wb = (now.watches || []).length;
  const ids = new Set((now.watches || []).map((w) => w.id));
  const diaryBack = (older.watches || []).filter((w) => !ids.has(w.id)).length;
  const idsOld = new Set((older.watches || []).map((w) => w.id));
  const diaryGone = (now.watches || []).filter((w) => !idsOld.has(w.id)).length;
  return { back, gone, ratings, diaryBack, diaryGone, wa, wb };
}

const titleOf = (key, ...states) => {
  for (const s of states) { const m = s?.movies?.[key]; if (m?.title) return m.title; }
  return 'Unknown title';
};

export function historyView(view, _, params) {
  if (!sync.isOn()) {
    app.innerHTML = `<h1>Earlier versions</h1><section class="empty-hero"><p>Earlier versions are kept once sync is on. Turn it on in <a href="#/settings">Settings</a>.</p></section>`;
    return;
  }
  let list = [];      // [{ sha, at }]
  let page = 0;
  let more = true;
  let loading = false;
  let problem = '';
  let open = params?.get('v') || '';  // sha being looked at
  const copies = new Map(); // sha -> state | { error }

  const days = () => {
    const out = new Map();
    for (const v of list) { const d = dayOf(v.at); if (!out.has(d)) out.set(d, []); out.get(d).push(v); }
    return [...out.entries()];
  };

  const detail = (v) => {
    const copy = copies.get(v.sha);
    if (!copy) return '<p class="muted small">Opening this copy…</p>';
    if (copy.error) return `<p class="small">${esc(copy.error)}</p>`;
    const now = db.getState();
    const a = summary(copy), b = summary(now);
    const d = differences(copy, now);
    const row = (label, x, y) => `<tr><th scope="row">${label}</th><td>${x.toLocaleString()}</td><td>${y.toLocaleString()}</td></tr>`;
    const names = (keys, n = 12) => keys.slice(0, n).map((k) => `<a href="${linkFor(k)}">${esc(titleOf(k, copy, now))}</a>`).join(', ') + (keys.length > n ? ` and ${keys.length - n} more` : '');
    const same = !d.back.length && !d.gone.length && !d.ratings.length && !d.diaryBack && !d.diaryGone;
    return `<table class="compare small"><thead><tr><th></th><th>Then</th><th>Now</th></tr></thead><tbody>
        ${row('Movies seen', a.movies, b.movies)}${row('Episodes seen', a.episodes, b.episodes)}${row('Diary entries', a.diary, b.diary)}${row('Rated', a.rated, b.rated)}${row('On watchlist', a.watchlist, b.watchlist)}
      </tbody></table>
      ${same ? '<p class="small">This copy has the same titles, ratings and diary as your log now.</p>' : `
      ${d.back.length ? `<p class="small"><b>Would come back (${d.back.length}):</b> ${names(d.back)}</p>` : ''}
      ${d.gone.length ? `<p class="small"><b>Would be removed (${d.gone.length}):</b> ${names(d.gone)}</p>` : ''}
      ${d.diaryBack ? `<p class="small"><b>${plural(d.diaryBack, 'diary entry', 'diary entries')}</b> would come back.</p>` : ''}
      ${d.diaryGone ? `<p class="small"><b>${plural(d.diaryGone, 'diary entry', 'diary entries')}</b> added since would be removed.</p>` : ''}
      ${d.ratings.length ? `<p class="small"><b>Ratings that differ (${d.ratings.length}):</b> ${d.ratings.slice(0, 8).map((r) => `${esc(titleOf(r.key, copy, now))} ${r.then} then, ${r.now} now`).join(' · ')}</p>` : ''}`}
      <div class="row"><button class="btn primary" type="button" data-restore="${esc(v.sha)}" ${same ? 'disabled' : ''}>Go back to this version</button></div>`;
  };

  const render = () => {
    const groups = days();
    app.innerHTML = `<h1>Earlier versions</h1>
      <p class="muted small lead">Every time your log syncs, GitHub keeps a copy. If something went missing or got changed by mistake, open a day to see what its copy had, and go back to it if you want. Going back is saved as a new copy too, so you can undo it from this list.</p>
      ${problem ? `<div class="banner">${esc(problem)}</div>` : ''}
      ${!groups.length && !loading && !problem ? '<section class="empty-hero"><p>No saved copies yet.</p></section>' : ''}
      <ul class="history-list">
        ${groups.map(([day, vs]) => `<li class="panel">
          <div class="section-head"><h2 class="small-h">${esc(fmtDay(day))}</h2><span class="muted small">${plural(vs.length, 'save')}</span></div>
          <div class="row wrap">${vs.slice(0, 6).map((v, i) => `<button type="button" class="chip ${open === v.sha ? 'sel' : ''}" data-open="${esc(v.sha)}">${i === 0 ? (day === dayOf(new Date().toISOString()) ? 'Latest, ' : 'End of day, ') : ''}${esc(fmtTime(v.at))}</button>`).join('')}${vs.length > 6 ? `<span class="muted small">+${vs.length - 6} earlier that day</span>` : ''}</div>
          ${vs.some((v) => v.sha === open) ? `<div class="history-detail">${detail(vs.find((v) => v.sha === open))}</div>` : ''}
        </li>`).join('')}
      </ul>
      ${loading ? '<p class="muted small">Asking GitHub for saved copies…</p>' : more && list.length ? '<div class="row center"><button class="btn" type="button" id="older">Show older days</button></div>' : ''}`;
    app.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => {
      open = open === b.dataset.open ? '' : b.dataset.open;
      history.replaceState(null, '', open ? `#/history?v=${open}` : '#/history');
      render();
      if (open && !copies.has(open)) fetchCopy(open);
    }));
    const older = app.querySelector('#older');
    if (older) older.onclick = loadMore;
    app.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = () => restore(b.dataset.restore)));
  };

  const fetchCopy = async (s) => {
    try { const c = await sync.readVersion(s); c.movies = { ...db.getState().movies, ...(c.movies || {}) }; copies.set(s, c); }
    catch (e) { copies.set(s, { error: e.code === 'offline' ? "Couldn't reach GitHub. Check your connection." : e.message }); }
    if (!view.dead) render();
  };

  const restore = async (s) => {
    const copy = copies.get(s);
    if (!copy || copy.error) return;
    const v = list.find((x) => x.sha === s);
    if (!confirm(`Make your log what it was on ${fmtDay(dayOf(v.at))} at ${fmtTime(v.at)}? Anything added since then is removed, on all your devices.`)) return;
    const before = JSON.parse(JSON.stringify(db.getState()));
    db.restoreTo(copy);
    await db.flush();
    sync.syncNow();
    toast(`Back to ${fmtDay(dayOf(v.at))} · ${plural(db.counts().moviesSeen, 'movie')} seen`, () => { db.restoreTo(before); sync.syncNow(); });
    list = []; page = 0; more = true; open = '';
    history.replaceState(null, '', '#/history');
    setTimeout(() => { if (!view.dead) loadMore(); }, 4000);
    render();
  };

  async function loadMore() {
    if (loading || !more) return;
    loading = true; render();
    try {
      const next = await sync.versions(++page);
      list.push(...next);
      if (next.length < 100) more = false;
      problem = '';
    } catch (e) {
      problem = e.code === 'offline' ? "Couldn't reach GitHub. Check your connection and try again." : e.message;
      page--;
    }
    loading = false;
    if (!view.dead) { render(); if (open && !copies.has(open)) fetchCopy(open); }
  }

  view.refresh = null;
  render();
  loadMore();
}
