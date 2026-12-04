// Time stats: how much of your life is in the log, your pace, and how long
// your watchlist and unfinished shows would take.

import * as db from './db.js';
import { esc, plural, linkFor, fmtRuntime, fmtHours, todayStr } from './ui.js';

const DAY = 1440;
const LOTR = 686; // The Lord of the Rings extended trilogy, in minutes
const WORK_WEEK = 37.5 * 60;

const h = (min) => Math.round(min / 60).toLocaleString();
export function daysText(min) {
  const d = Math.floor(min / DAY);
  const hrs = Math.round((min % DAY) / 60);
  return [d ? plural(d, 'day') : '', hrs ? plural(hrs, 'hour') : ''].filter(Boolean).join(', ') || 'Under an hour';
}

// Minutes of dated watching between two dates (inclusive), films and episodes.
export function datedMinutes(from, to) {
  const s = db.getState();
  let min = 0;
  for (const w of s.watches) {
    if (!w.date || w.date < from || w.date > to) continue;
    const m = s.movies[w.movieId];
    min += db.isTv(w.movieId) ? db.rangeSize(w.eps) * db.runtimeFor(m, w.season) : (m?.runtime || 0);
  }
  return min;
}

// What's left: films and shows on the watchlist, and shows you're partway through.
export function leftToWatch() {
  const s = db.getState();
  let wlMin = 0, wlMovies = 0, wlShows = 0, unknown = 0, wlEps = 0;
  for (const key of db.watchlistIds()) {
    const m = s.movies[key];
    if (db.isTv(key)) {
      if (!m) { unknown++; continue; }
      const p = db.showProgress(key, m);
      const left = Math.max(0, (p.total || m.numberOfEpisodes || 0) - p.done);
      wlShows++; wlEps += left;
      wlMin += left * (m.episodeRuntime || 0);
    } else if (m?.runtime) { wlMovies++; wlMin += m.runtime; } else unknown++;
  }
  let cwMin = 0, cwEps = 0, cwShows = 0;
  for (const key of db.showIds()) {
    const e = db.getEntry(key);
    if (e?.watchlist || db.isDropped(key)) continue;
    const m = s.movies[key];
    const p = db.showProgress(key, m);
    if (!m || !p.started || p.finished) continue;
    const left = Math.max(0, p.total - p.done);
    if (!left) continue;
    cwShows++; cwEps += left;
    cwMin += left * (m.episodeRuntime || 0);
  }
  return { wlMin, wlMovies, wlShows, wlEps, unknown, cwMin, cwEps, cwShows };
}

function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return todayStr(d); }

// Weeks from now at a daily pace, in words.
function paceText(min, perDay) {
  if (!min) return '';
  if (!perDay) return 'Log a few dated watches to see how long that takes at your pace.';
  const days = min / perDay;
  const words = days < 14 ? plural(Math.max(1, Math.round(days)), 'day') : days < 120 ? plural(Math.round(days / 7), 'week') : days < 730 ? plural(Math.round(days / 30.4), 'month') : `${(days / 365).toFixed(1)} years`;
  return `At your pace lately (${h(perDay * 7)} h a week), that's about <b>${words}</b>.`;
}

// totalMin: all-time minutes from the stats page, so the numbers agree.
export function timePanel(totalMin) {
  const s = db.getState();
  const today = todayStr();
  const year = today.slice(0, 4);
  const yearMin = datedMinutes(`${year}-01-01`, today);
  const dayOfYear = Math.max(1, Math.round((new Date() - new Date(Number(year), 0, 1)) / 864e5) + 1);
  const daysInYear = (Number(year) % 4 === 0 && Number(year) % 100 !== 0) || Number(year) % 400 === 0 ? 366 : 365;
  const projected = (yearMin / dayOfYear) * daysInYear;
  const last30 = datedMinutes(daysAgo(29), today);
  const last90 = datedMinutes(daysAgo(89), today);
  const perDay = last90 / 90;

  const films = [...db.watchedIds()].map((id) => s.movies[id]).filter((m) => m?.runtime);
  const avgFilm = films.length ? Math.round(films.reduce((n, m) => n + m.runtime, 0) / films.length) : 0;
  const byLen = films.slice().sort((a, b) => b.runtime - a.runtime);
  const longest = byLen.slice(0, 1)[0], shortest = byLen.slice(-1)[0];

  const left = leftToWatch();
  const leftAll = left.wlMin + left.cwMin;

  const fact = (big, label) => `<div class="tile"><b>${big}</b><span>${label}</span></div>`;
  return `<section class="panel time-panel"><h2>Time</h2>
    <p class="time-big"><b>${esc(daysText(totalMin))}</b><span class="muted small">of nonstop watching, all time</span></p>
    <div class="tiles three">
      ${fact(Math.floor(totalMin / WORK_WEEK).toLocaleString(), 'work weeks of 37.5 h')}
      ${fact(Math.floor(totalMin / LOTR).toLocaleString(), 'runs of the extended Lord of the Rings')}
      ${fact((totalMin / 60 / 24 / 365 * 100).toFixed(1).replace(/\.0$/, '') + '%', 'of a whole year')}
    </div>
    <h3>Your pace</h3>
    <div class="tiles three">
      ${fact(h(yearMin), `hours in ${year} so far`)}
      ${fact(fmtHours((yearMin / dayOfYear) * 7), 'hours a week this year')}
      ${fact(h(projected), `hours by New Year at this rate`)}
    </div>
    <p class="small muted">${h(last30)} h in the last 30 days · ${h(last90)} h in the last 90. Counts dated diary entries.</p>
    ${films.length ? `<h3>Films</h3>
    <p class="small">Your films average <b>${fmtRuntime(avgFilm)}</b>.${longest && shortest && longest !== shortest ? ` Longest: <a href="${linkFor(longest.id)}">${esc(longest.title)}</a> (${fmtRuntime(longest.runtime)}). Shortest: <a href="${linkFor(shortest.id)}">${esc(shortest.title)}</a> (${fmtRuntime(shortest.runtime)}).` : ''}</p>` : ''}
    <h3>Still to watch</h3>
    ${leftAll ? `<ul class="time-left small">
      ${left.wlMin ? `<li><b>${h(left.wlMin)} h</b> on your watchlist <span class="muted">· ${[left.wlMovies ? plural(left.wlMovies, 'film') : '', left.wlShows ? `${plural(left.wlShows, 'show')} (${plural(left.wlEps, 'episode')})` : ''].filter(Boolean).join(', ')}</span></li>` : ''}
      ${left.cwMin ? `<li><b>${h(left.cwMin)} h</b> left in shows you're watching <span class="muted">· ${plural(left.cwEps, 'episode')} across ${plural(left.cwShows, 'show')}</span></li>` : ''}
      <li><b>${esc(daysText(leftAll))}</b> nonstop for all of it</li>
    </ul>
    <p class="small">${paceText(leftAll, perDay)}${left.unknown ? ` <span class="muted">${plural(left.unknown, 'title')} without a known length aren't counted.</span>` : ''}</p>` : '<p class="muted small">Nothing left: your watchlist is empty and no shows are half-watched. 🎉</p>'}
  </section>`;
}

// One line for the watchlist tab.
export function watchlistLine() {
  const l = leftToWatch();
  if (!l.wlMin) return '';
  return `<p class="muted small">About <b>${h(l.wlMin)} hours</b> to finish your watchlist (${esc(daysText(l.wlMin))} nonstop). <a href="#/stats">Time stats</a></p>`;
}
