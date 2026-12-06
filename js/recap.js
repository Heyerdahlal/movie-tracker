// Monthly recap: a small year in review for one month (#/recap/2026-11).
// Built from the same numbers as Stats (stats.compute works for a month too),
// so nothing extra is stored. Home shows a card for last month during the
// first ten days of a new month, until you open or hide it.

import * as db from './db.js';
import * as stats from './stats.js';
import { app, esc, plural, fmtDate, fmtHours, linkFor, poster, stars, fmtScore } from './ui.js';

const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthName = (p) => { const [y, m] = p.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
const shortMonth = (p) => { const [y, m] = p.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long' }); };
const shift = (p, n) => { const [y, m] = p.split('-').map(Number); return ym(new Date(y, m - 1 + n, 1)); };
const hoursText = (min) => `${fmtHours(min)}${min >= 60 ? ' h' : ''}`;

export function lastMonth(today = new Date()) { return ym(new Date(today.getFullYear(), today.getMonth() - 1, 1)); }
const hasEntries = (p) => db.getState().watches.some((w) => (w.date || '').startsWith(p));

const HIDE_KEY = 'recapHidden';
const hidden = () => { try { return localStorage.getItem(HIDE_KEY) || ''; } catch { return ''; } };
const hide = (p) => { try { localStorage.setItem(HIDE_KEY, p); } catch {} };

export function homeLine() {
  const today = new Date();
  const p = today.getDate() <= 10 ? lastMonth(today) : ym(today);
  return hasEntries(p) ? `${shortMonth(p)}${p === ym(today) ? ' so far' : ''}` : 'A small review of each month';
}

export function homeCard() {
  const today = new Date();
  if (today.getDate() > 10) return '';
  const p = lastMonth(today);
  if (hidden() === p || !hasEntries(p)) return '';
  const r = stats.compute(p);
  const t = r.totals;
  return `<section class="panel recap-card" id="recapCard">
    <div class="section-head"><h2>Your ${esc(shortMonth(p))} recap is ready</h2><button type="button" class="link small" id="recapHide">Hide</button></div>
    <p>${hoursText(t.minutes)} watched · ${plural(t.movies, 'film')} · ${plural(t.episodes, 'episode')}</p>
    <a class="btn primary" href="#/recap/${p}" id="recapOpen">See your ${esc(shortMonth(p))}</a>
  </section>`;
}

export function bindHome(root) {
  const p = lastMonth();
  const h = root.querySelector('#recapHide');
  if (h) h.onclick = () => { hide(p); root.querySelector('#recapCard')?.remove(); };
  const o = root.querySelector('#recapOpen');
  if (o) o.addEventListener('click', () => hide(p));
}

function delta(now, before, unit = '') {
  if (before == null) return '';
  const d = now - before;
  if (!d) return '<span class="delta same">same as the month before</span>';
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d)).toLocaleString()}${unit} vs the month before</span>`;
}

export function recapView(view, period) {
  const today = new Date();
  period = /^\d{4}-\d{2}$/.test(period || '') ? period : today.getDate() <= 10 ? lastMonth(today) : ym(today);
  const render = () => {
    const r = stats.compute(period);
    const prev = stats.compute(shift(period, -1)).totals;
    const t = r.totals;
    const s = db.getState();
    const name = (key) => s.movies[key]?.title || 'Unknown';
    const isNow = period === ym(today);
    const next = shift(period, 1);
    const navRow = `<div class="row recap-nav"><a class="btn" href="#/recap/${shift(period, -1)}">← ${esc(shortMonth(shift(period, -1)))}</a><span class="spacer"></span>${next <= ym(today) ? `<a class="btn" href="#/recap/${next}">${esc(shortMonth(next))} →</a>` : ''}</div>`;
    if (!t.entries) {
      app.innerHTML = `<h1>${esc(monthName(period))} recap</h1>${navRow}<section class="empty-hero"><p>Nothing logged with a date in ${esc(monthName(period))}${isNow ? ' yet' : ''}.</p></section>`;
      return;
    }
    const card = (big, small, extra = '') => `<section class="rv-card"><b>${big}</b><span>${small}</span>${extra}</section>`;
    const g = r.genres[0], l = r.languages.find((x) => x.key !== 'en');
    const binge = r.mostEpisodes[0];
    const films = [...new Map(s.watches.filter((w) => (w.date || '').startsWith(period) && !db.isTv(w.movieId)).sort(db.byDateDesc).map((w) => [w.movieId, w])).values()];
    const firstTimes = r.totals.newMovies;
    app.innerHTML = `<div class="review recap">
      <header class="rv-head"><p class="muted">Reel Log · monthly recap</p><h1>${esc(monthName(period))}${isNow ? ' so far' : ''}</h1></header>
      ${navRow}
      ${card(hoursText(t.minutes), `watched across ${plural(t.activeDays, 'day')}`, delta(t.minutes / 60, prev.entries ? prev.minutes / 60 : null, ' h'))}
      <div class="rv-grid">
        ${card(t.movies.toLocaleString(), firstTimes ? `films · ${firstTimes} new to you` : 'films', delta(t.movies, prev.entries ? prev.movies : null))}
        ${t.episodes || prev.episodes ? card(t.episodes.toLocaleString(), `episodes of ${plural(t.shows, 'show')}`, delta(t.episodes, prev.entries ? prev.episodes : null)) : ''}
      </div>
      ${films.length ? `<section class="rv-card wide"><span>Every film this month</span><div class="row-scroll">${films.map((w) => { const m = s.movies[w.movieId] || { title: 'Unknown' }; const sc = db.score(w.rating || s.library[w.movieId]?.rating); return `<a class="mini" href="${linkFor(w.movieId)}">${poster(m.posterPath, m.title)}<span class="mini-meta">${sc ? stars(sc, { size: 'sm' }) : ''}<span class="muted">${fmtDate(w.date)}</span></span></a>`; }).join('')}</div></section>` : ''}
      ${r.topRated[0] ? card(esc(name(r.topRated[0].key)), `was the best thing you watched, ${fmtScore(r.topRated[0].rating)}/10`) : ''}
      ${binge ? card(esc(name(binge.key)), `was your big show: ${plural(binge.eps, 'episode')}, ${hoursText(binge.minutes)}`) : ''}
      <div class="rv-grid">
        ${g ? card(esc(g.key), `top genre, ${plural(g.titles, 'title')}`) : ''}
        ${l ? card(esc(l.label), `${plural(l.titles, 'title')} in ${esc(l.label)}`) : r.busiestDay ? card(fmtDate(r.busiestDay.date), `your biggest day, ${hoursText(r.busiestDay.minutes)}`) : ''}
      </div>
      <div class="rv-grid">
        ${card(String(r.streak.best.length), `day streak${r.streak.best.length > 1 ? `, ${fmtDate(r.streak.best.start)} – ${fmtDate(r.streak.best.end)}` : ''}`)}
        ${t.avgRating ? card(`${t.avgRating.toFixed(1)}/10`, `average rating, ${plural(t.rated, 'title')}`) : r.context.cinemaVisits ? card(String(r.context.cinemaVisits), 'trips to the cinema') : card(String(t.entries), 'diary entries')}
      </div>
      ${r.context.people[0] ? card(esc(r.context.people[0].label), `watched with you most: ${plural(r.context.people[0].titles, 'title')}`) : ''}
      ${t.rewatches ? card(String(t.rewatches), `${t.rewatches === 1 ? 'rewatch' : 'rewatches'}`) : ''}
      <p class="center"><a class="btn" href="#/stats?p=${period.slice(0, 4)}">All of ${period.slice(0, 4)}</a> <a class="btn" href="#/review/${period.slice(0, 4)}">${period.slice(0, 4)} in review</a></p>
    </div>`;
  };
  view.refresh = render;
  render();
}
