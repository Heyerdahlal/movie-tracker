// Yearly goals: the small panel on Home and Stats, the edit form, and the
// goals page (#/goals/2027) with tracking for each goal.
//
// Goals are about finishing things:
//   titles  films and seasons finished that year (same count as the Full
//           Calendar badge, see stats.finishedByYear)
//   films   films watched that year, each counted once
//   shows   particular shows to finish that year (every aired episode seen)
// Episodes and hours goals are no longer offered, but one saved earlier still
// shows until it is emptied.

import * as db from './db.js';
import * as stats from './stats.js';
import { app, modal, esc, toast, plural, fmtDate, linkFor, poster, todayStr } from './ui.js';

const DAY = 864e5;
const LABEL = { titles: 'Titles finished', films: 'Films', episodes: 'Episodes', hours: 'Hours' };
const num = (n) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n).toLocaleString());
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'short' }));

// ---- The small panel -----------------------------------------------------------

export function goalRows(g, { compact = false } = {}) {
  return g.rows.map((x) => {
    const pace = !x.show && g.frac > 0 && g.frac < 1 && !x.reached ? (x.ahead > 0 ? `${x.ahead.toLocaleString()} ahead of pace` : x.ahead < 0 ? `${(-x.ahead).toLocaleString()} behind pace` : 'right on pace') : '';
    const what = x.show ? `episodes of <b>${esc(x.title)}</b>` : x.what;
    return `<div class="goal">
      <div class="progress-top"><span><b>${x.done.toLocaleString()}</b> of ${x.target.toLocaleString()} ${what}${x.reached ? ' 🎉' : ''}</span><span class="muted small">${Math.round(x.pct * 100)}%</span></div>
      <span class="bar big goal-bar"><i style="width:${Math.round(x.pct * 100)}%"></i>${!x.show && g.frac > 0 && g.frac < 1 ? `<b class="pace" style="left:${Math.round(g.frac * 100)}%" title="Where you'd be on an even pace"></b>` : ''}</span>
      ${compact ? '' : `<p class="muted small">${[pace, x.perWeek && !x.reached ? `${num(x.perWeek)} a week to make it` : ''].filter(Boolean).join(' · ')}</p>`}
    </div>`;
  }).join('');
}

// From 1 December, next year's goals can be set ahead of time. They sit in
// the same per-year store, so on 1 January they simply become this year's.
export function nextGoalYear(today = new Date()) {
  return today.getMonth() === 11 ? String(today.getFullYear() + 1) : null;
}

export function goalYearToSet() {
  return nextGoalYear() || String(new Date().getFullYear());
}

function goalSummary(g) {
  return [g.titles ? `${plural(g.titles, 'title')} finished` : '', g.films ? plural(g.films, 'film') : '', g.episodes ? plural(g.episodes, 'episode') : '', g.hours ? plural(g.hours, 'hour') : '', g.shows?.length ? plural(g.shows.length, 'show') + ' to finish' : ''].filter(Boolean).join(' · ');
}

// The "next year" part of the goals panel, shown in December under this year's goals.
function nextGoalPart(year) {
  const ny = nextGoalYear();
  if (!ny || String(Number(year) + 1) !== ny) return '';
  const g = db.getGoal(ny);
  return g
    ? `<div class="goal-next"><div class="section-head"><h3>${ny} goals</h3><a class="link" href="#/goals/${ny}">Open</a></div><p class="small"><b>${goalSummary(g)}</b></p><p class="muted small">Ready to go. Counting starts on 1 January.</p></div>`
    : `<div class="goal-next"><h3>${ny} goals</h3><p class="muted small">Get next year ready now. Counting starts on 1 January.</p><button type="button" class="btn small" data-goal="${ny}">Set your ${ny} goals</button></div>`;
}

export function goalPanel(year, { compact = false } = {}) {
  const g = stats.goalProgress(year);
  const next = nextGoalPart(year);
  if (!g) {
    if (compact) return next && db.getGoal(nextGoalYear()) ? `<section class="panel goals">${next}</section>` : '';
    return `<section class="panel goals"><h2>${year} goals</h2><p class="muted small">Set a target for ${year}, like 100 titles finished, and watch the bar fill up as you log.</p><button type="button" class="btn" data-goal="${year}">Set a ${year} goal</button>${next}</section>`;
  }
  return `<section class="panel goals"><div class="section-head"><h2><a href="#/goals/${year}">${year} goals</a></h2><button type="button" class="link" data-goal="${year}">Edit</button></div>
    <a class="goal-link" href="#/goals/${year}" aria-label="Open your ${year} goals">${goalRows(g, { compact })}</a>
    <p class="small"><a href="#/goals/${year}">See tracking and stats →</a></p>
    ${compact ? '' : '<p class="muted small">Counts diary entries dated this year. A film counts once, a season once every episode is seen. The marker shows where an even pace would put you today.</p>'}${next}</section>`;
}

export function bindGoals(root) {
  root.querySelectorAll('[data-goal]').forEach((b) => (b.onclick = () => openGoal(b.dataset.goal)));
}

// ---- Edit form -----------------------------------------------------------------

export function openGoal(year) {
  const g = db.getGoal(year) || {};
  const last = db.getGoal(Number(year) - 1);
  modal.innerHTML = `<form method="dialog" class="log-form">
    <header><h2>${esc(year)} goals</h2><p class="muted">Fill in any you like. Leave the rest empty.</p></header>
    <div class="ep-pick goal-pick">
      <label>Titles finished <input type="number" name="titles" min="0" inputmode="numeric" value="${g.titles || ''}" placeholder="${last?.titles || 365}"></label>
      <label>Films <input type="number" name="films" min="0" inputmode="numeric" value="${g.films || ''}" placeholder="${last?.films || 100}"></label>
      ${g.episodes ? `<label>Episodes <input type="number" name="episodes" min="0" inputmode="numeric" value="${g.episodes}"></label>` : ''}
      ${g.hours ? `<label>Hours <input type="number" name="hours" min="0" inputmode="numeric" value="${g.hours}"></label>` : ''}
    </div>
    <p class="muted small">Titles finished counts films and seasons together. A film counts once a year, even if you watch it twice. A season counts when you've seen every episode, in the year of its last episode. Only diary entries dated ${esc(year)} count.</p>
    ${g.episodes || g.hours ? '<p class="muted small">Episodes and hours goals are no longer offered. Empty the box to remove yours.</p>' : ''}
    <p class="muted small">Want to finish a particular show? Add it on the goals page.</p>
    <footer><span class="spacer"></span><button type="button" class="btn" id="cancel">Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
  const form = modal.querySelector('form');
  modal.querySelector('#cancel').onclick = () => modal.close();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    db.setGoal(year, { titles: fd.get('titles'), films: fd.get('films'), episodes: fd.get('episodes'), hours: fd.get('hours') });
    modal.close();
    toast(db.getGoal(year) ? `${year} goal saved. Go get it!` : 'Goal cleared');
  });
  modal.showModal();
}

// Pick a show to finish: shows you've started or have on your watchlist.
function pickShow(year, done) {
  const g = db.getGoal(year) || {};
  const chosen = new Set(g.shows || []);
  const keys = new Set([...db.showIds(), ...db.watchlistIds().filter((k) => db.isTv(k))]);
  const list = [...keys]
    .filter((k) => !chosen.has(k) && db.getShow(k))
    .map((k) => ({ key: k, m: db.getShow(k), p: db.showProgress(k) }))
    .filter((x) => !x.p.finished)
    .sort((a, b) => (b.p.done - a.p.done) || a.m.title.localeCompare(b.m.title));
  modal.innerHTML = `<form method="dialog" class="log-form">
    <header><h2>Add a show to finish in ${esc(year)}</h2><p class="muted">Shows you've started or have on your watchlist.</p></header>
    ${list.length > 8 ? '<input type="search" id="gsFilter" placeholder="Filter by title" autocomplete="off">' : ''}
    <ul class="goal-show-pick">${list.map((x) => `<li data-t="${esc(x.m.title.toLowerCase())}"><button type="button" data-add="${x.key}">${poster(x.m.posterPath, x.m.title, 'w92', 'poster thumb')}<span><b>${esc(x.m.title)}</b><span class="muted small">${x.p.done ? `${x.p.done.toLocaleString()} of ${x.p.total.toLocaleString()} episodes seen` : x.p.total ? `${plural(x.p.total, 'episode')}` : 'Not started'}</span></span></button></li>`).join('')}</ul>
    ${list.length ? '' : '<p class="muted">No unfinished shows yet. Add a show to your watchlist or log an episode, then come back.</p>'}
    <footer><span class="spacer"></span><button type="button" class="btn" id="cancel">Cancel</button></footer>
  </form>`;
  modal.querySelector('#cancel').onclick = () => modal.close();
  modal.querySelector('#gsFilter')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    modal.querySelectorAll('.goal-show-pick li').forEach((li) => (li.hidden = !!q && !li.dataset.t.includes(q)));
  });
  modal.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
    db.setGoal(year, { shows: [...(g.shows || []), b.dataset.add] });
    modal.close();
    toast(`${db.getShow(b.dataset.add)?.title || 'Show'} added to your ${year} goals`);
    done?.();
  }));
  modal.showModal();
}

// ---- Goals page ----------------------------------------------------------------

function yearClock(year, today) {
  const y = Number(year);
  const start = new Date(y, 0, 1), end = new Date(y + 1, 0, 1);
  const total = Math.round((end - start) / DAY);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const gone = t < start ? 0 : t >= end ? total : Math.round((t - start) / DAY) + 1; // today counts as a day gone
  return { start, end, total, gone, left: total - gone, state: gone === 0 ? 'future' : gone >= total ? 'past' : 'now' };
}

const dateOf = (start, dayIndex) => todayStr(new Date(start.getFullYear(), 0, Math.max(1, Math.ceil(dayIndex))));

// Tracking figures for a count goal (titles, films, or an older episodes/hours goal).
function countCard(x, year, items, clock, today) {
  const { target, done } = x;
  const pct = Math.round(x.pct * 100);
  const left = Math.max(0, target - done);
  const expected = Math.round((target * clock.gone) / clock.total);
  const rate = clock.gone ? done / clock.gone : 0; // per day so far
  const projected = Math.round(rate * clock.total);
  const facts = [];
  const fact = (big, small) => facts.push(`<span class="tile"><b>${big}</b><span>${small}</span></span>`);
  let reachedOn = null;
  if (items && done >= target) reachedOn = [...items].sort((a, b) => a.date.localeCompare(b.date))[target - 1]?.date || null;

  if (clock.state === 'future') {
    fact(num(target / clock.total), 'a day to make it');
    fact(num((target / clock.total) * 7), 'a week to make it');
    fact(num(target / 12), 'a month to make it');
  } else {
    if (x.reached) fact(reachedOn ? fmtDate(reachedOn) : '🎉', 'goal reached');
    else if (clock.state === 'now') {
      fact(left.toLocaleString(), 'to go');
      const perDay = left / clock.left;
      fact(perDay >= 1 ? `${num(perDay)} a day` : `${num(perDay * 7)} a week`, 'needed from now on');
    } else fact(`${pct}%`, 'of the goal');
    if (clock.state === 'now') {
      fact(expected.toLocaleString(), 'where an even pace puts you today');
      if (!x.reached && rate > 0) fact(projected.toLocaleString(), 'by 31 Dec at your pace');
    }
  }
  if (items && clock.state !== 'future') {
    const ym = todayStr(today).slice(0, 7);
    if (clock.state === 'now') {
      fact(items.filter((i) => i.date.startsWith(ym)).length.toLocaleString(), 'this month');
    }
    const months = Array(12).fill(0);
    for (const i of items) months[Number(i.date.slice(5, 7)) - 1]++;
    const best = Math.max(...months);
    if (best) fact(best.toLocaleString(), `best month (${MONTHS[months.indexOf(best)]})`);
  }

  let line = '';
  if (clock.state === 'now' && !x.reached) {
    const diff = done - expected;
    line = diff > 0 ? `<b class="good">${diff.toLocaleString()} ahead of pace</b>` : diff < 0 ? `<b>${(-diff).toLocaleString()} behind pace</b>` : '<b>Right on pace</b>';
    if (rate > 0) {
      const day = target / rate; // day of the year you'd reach it at this pace
      line += day <= clock.total ? ` · at this pace you reach ${target.toLocaleString()} on ${fmtDate(dateOf(clock.start, day))}` : ` · at this pace you end the year on about ${projected.toLocaleString()}`;
    }
  } else if (clock.state === 'past') line = x.reached ? `<b class="good">Done${reachedOn ? `, on ${fmtDate(reachedOn)}` : ''}!</b>` : `<b>Ended on ${done.toLocaleString()} of ${target.toLocaleString()}</b>`;
  else if (clock.state === 'future') line = 'Counting starts on 1 January.';

  return `<section class="panel goal-card" data-goal-card="${x.id}">
    <h2>${LABEL[x.id] || esc(x.what)}</h2>
    <div class="goal-big"><b>${done.toLocaleString()}</b><span>of ${target.toLocaleString()}</span><em>${pct}%</em></div>
    <span class="bar big goal-bar"><i style="width:${pct}%"></i>${clock.state === 'now' ? `<b class="pace" style="left:${Math.round((100 * clock.gone) / clock.total)}%" title="Where an even pace puts you today"></b>` : ''}</span>
    <p class="small">${line}</p>
    <div class="tiles six goal-facts">${facts.join('')}</div>
    ${items && clock.state !== 'future' ? monthChart(items, target, year, clock) : ''}
  </section>`;
}

// Finished per month, with the even-pace line (the goal divided by 12).
function monthChart(items, target, year, clock) {
  const months = Array(12).fill(0);
  for (const i of items) months[Number(i.date.slice(5, 7)) - 1]++;
  const per = target / 12;
  const top = Math.max(1, per, ...months);
  const nowMonth = clock.state === 'now' ? new Date(clock.start.getFullYear(), 0, clock.gone).getMonth() : 12;
  return `<div class="month-chart" role="img" aria-label="Finished each month">
    <span class="pace-line" style="bottom:calc(18px + ${((102 * per) / top).toFixed(1)}px)" title="Even pace: ${num(per)} a month"></span>
    ${months.map((n, i) => `<span class="mc-col${i > nowMonth ? ' later' : ''}"><i style="height:${(100 * n) / top}%"></i><b>${n || ''}</b><small>${MONTHS[i].slice(0, 3)}</small></span>`).join('')}
  </div><p class="muted small">Bars are what you finished each month. The line is an even pace of ${num(per)} a month.</p>`;
}

function showCard(x, year, clock) {
  const m = db.getShow(x.show) || { title: x.title };
  const p = db.showProgress(x.show);
  const left = Math.max(0, p.total - p.done);
  const s = db.getState();
  const yearEps = s.watches.filter((w) => w.movieId === x.show && (w.date || '').startsWith(String(year))).reduce((n, w) => n + db.rangeSize(w.eps), 0);
  const lastDate = s.watches.filter((w) => w.movieId === x.show && w.date).map((w) => w.date).sort().pop();
  const pct = p.total ? Math.round((100 * p.done) / p.total) : 0;
  let line;
  if (p.finished) line = `<b class="good">Finished${lastDate ? ` on ${fmtDate(lastDate)}` : ''} 🎉</b>`;
  else if (clock.state === 'past') line = `<b>${plural(left, 'episode')} left when the year ended</b>`;
  else {
    const days = clock.state === 'future' ? clock.total : clock.left;
    const perDay = left / days;
    line = `<b>${plural(left, 'episode')} to go</b> · ${perDay >= 1 ? `${num(perDay)} a day` : `${num(perDay * 7)} a week`} to finish by 31 Dec`;
  }
  return `<li class="goal-show">
    <a href="${linkFor(x.show)}">${poster(m.posterPath, m.title, 'w92', 'poster thumb')}</a>
    <span class="goal-show-main">
      <span class="progress-top"><a href="${linkFor(x.show)}"><b>${esc(m.title)}</b></a><span class="muted small">${pct}%</span></span>
      <span class="bar big goal-bar"><i style="width:${pct}%"></i></span>
      <span class="small">${p.done.toLocaleString()} of ${p.total.toLocaleString()} episodes · ${line}</span>
      ${clock.state !== 'future' && yearEps ? `<span class="muted small">${plural(yearEps, 'episode')} watched in ${year}</span>` : ''}
    </span>
    <button type="button" class="link small" data-unshow="${x.show}" aria-label="Remove ${esc(m.title)} from your goals">Remove</button>
  </li>`;
}

export function goalsView(view, yearArg) {
  const render = () => {
    const today = new Date();
    const thisYear = String(today.getFullYear());
    const year = /^\d{4}$/.test(yearArg || '') ? yearArg : thisYear;
    const ny = nextGoalYear(today);
    const years = new Set([thisYear, ...(ny ? [ny] : []), ...Object.keys(db.getState().goals || {}).filter((y) => db.getGoal(y))]);
    years.add(year);
    const yearNav = [...years].sort().map((y) => `<a class="chip${y === year ? ' on' : ''}" href="#/goals/${y}">${y}</a>`).join('');
    const g = stats.goalProgress(year, today);
    const clock = yearClock(year, today);
    const head = `<div class="section-head"><h1>${year} goals</h1>${g ? `<button type="button" class="btn small" data-goal="${year}">Edit</button>` : ''}</div>
      <nav class="chips row-scroll" aria-label="Year">${yearNav}</nav>`;
    if (!g) {
      app.innerHTML = `${head}<section class="empty-hero"><p>No goals for ${year} yet. Set a number of titles to finish, like 365, and follow how it's going here.</p>
        <div class="row center"><button type="button" class="btn primary" data-goal="${year}">Set your ${year} goals</button><button type="button" class="btn" id="addShow">Add a show to finish</button></div></section>`;
    } else {
      const counts = g.rows.filter((x) => !x.show);
      const shows = g.rows.filter((x) => x.show);
      const itemsFor = (id) => (id === 'titles' ? g.items : id === 'films' ? g.items.filter((i) => !i.season) : null);
      const recent = [...g.items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
      const titleOf = (k) => db.getState().movies[k]?.title || 'Unknown';
      app.innerHTML = `${head}
        <section class="tiles goal-clock">
          ${clock.state === 'future' ? `<span class="tile"><b>${Math.ceil((clock.start - today) / DAY)}</b><span>days until it starts</span></span>`
            : `<span class="tile"><b>${clock.gone}</b><span>day of ${clock.total}</span></span><span class="tile"><b>${clock.left}</b><span>days left</span></span><span class="tile"><b>${Math.round((100 * clock.gone) / clock.total)}%</b><span>of the year gone</span></span>`}
        </section>
        ${counts.map((x) => countCard(x, year, itemsFor(x.id), clock, today)).join('')}
        <section class="panel"><div class="section-head"><h2>Shows to finish</h2><button type="button" class="link" id="addShow">+ Add a show</button></div>
          ${shows.length ? `<ul class="goal-shows">${shows.map((x) => showCard(x, year, clock)).join('')}</ul>` : '<p class="muted small">Pick a show you want to finish this year, like One Piece, and see how many episodes it takes a day.</p>'}
        </section>
        ${recent.length ? `<section><h2>Latest finished</h2><ul class="watch-list">${recent.map((i) => `<li><a class="watch-row" href="${linkFor(i.key)}"><span class="date">${fmtDate(i.date)}</span><span class="t">${esc(titleOf(i.key))}${i.season ? ` <span class="muted">Season ${i.season}</span>` : ''}</span><span class="muted small">${i.season ? 'season' : 'film'}</span></a></li>`).join('')}</ul>
          <p class="muted small"><a href="#/badge/year-titles">Everything finished, year by year</a></p></section>` : ''}
        <p class="muted small center">Only diary entries with a date count. A film counts once a year, a season once every episode is seen.</p>`;
    }
    bindGoals(app);
    app.querySelectorAll('#addShow').forEach((b) => (b.onclick = () => pickShow(year)));
    app.querySelectorAll('[data-unshow]').forEach((b) => (b.onclick = () => {
      const cur = db.getGoal(year)?.shows || [];
      db.setGoal(year, { shows: cur.filter((k) => k !== b.dataset.unshow) });
      toast('Removed from your goals');
    }));
  };
  view.refresh = render;
  render();
}
