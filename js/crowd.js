// You vs the crowd (#/crowd): where your ratings differ most from the
// average TMDB score. Uses the TMDB score saved with each title, so it works
// offline and needs no extra lookups.

import * as db from './db.js';
import { app, esc, poster, linkFor, plural, fmtScore } from './ui.js';

export function compare(state = db.getState()) {
  const s = { movies: {}, library: {}, ...state };
  const rows = [];
  let missing = 0;
  for (const [k, e] of Object.entries(s.library)) {
    if (!e.rating) continue;
    const m = s.movies[k];
    const crowd = Number(m?.tmdbRating) || 0;
    if (!m || crowd <= 0) { missing++; continue; }
    const mine = db.score(e.rating);
    rows.push({ key: k, m, mine, crowd: Math.round(crowd * 10) / 10, diff: Math.round((mine - crowd) * 10) / 10 });
  }
  const avg = rows.length ? rows.reduce((n, r) => n + r.diff, 0) / rows.length : 0;
  const spread = rows.length ? rows.reduce((n, r) => n + Math.abs(r.diff), 0) / rows.length : 0;
  return {
    rows, missing, avg, spread,
    higher: rows.filter((r) => r.diff >= 1).sort((a, b) => b.diff - a.diff || b.mine - a.mine),
    lower: rows.filter((r) => r.diff <= -1).sort((a, b) => a.diff - b.diff || b.crowd - a.crowd),
    agree: rows.filter((r) => Math.abs(r.diff) < 0.5).length,
  };
}

const row = (r) => `<a class="mini crowd-mini" href="${linkFor(r.key)}">${poster(r.m.posterPath, r.m.title)}
  <span class="mini-meta"><span class="cell-title">${esc(r.m.title)}</span><span>You <b>${fmtScore(r.mine)}</b> · Crowd ${r.crowd.toFixed(1)}</span><span class="${r.diff > 0 ? 'up' : 'down'}">${r.diff > 0 ? '+' : ''}${r.diff.toFixed(1)}</span></span></a>`;

export function crowdView(view) {
  const render = () => {
    const c = compare();
    if (!c.rows.length) {
      app.innerHTML = `<h1>You vs the crowd</h1><section class="empty-hero"><p>Rate a few films and shows and this shows where your taste differs from everyone else on TMDB.</p></section>`;
      return;
    }
    const tone = Math.abs(c.avg) < 0.3 ? 'about the same as' : c.avg > 0 ? `${c.avg.toFixed(1)} points kinder than` : `${Math.abs(c.avg).toFixed(1)} points tougher than`;
    app.innerHTML = `<h1>You vs the crowd</h1>
      <p class="muted small lead">Your ratings next to the average score on TMDB, over ${plural(c.rows.length, 'rated title')}.</p>
      <section class="hero-stats"><div class="tiles three">
        <div class="tile"><b>${c.avg > 0 ? '+' : ''}${c.avg.toFixed(1)}</b><span>you rate ${tone} the crowd</span></div>
        <div class="tile"><b>${c.agree}</b><span>titles where you agree (within half a point)</span></div>
        <div class="tile"><b>${c.spread.toFixed(1)}</b><span>points apart on average</span></div>
      </div></section>
      <section><div class="section-head"><h2>Your guilty pleasures</h2><span class="muted small">you liked them more</span></div>
        ${c.higher.length ? `<div class="row-scroll wrap">${c.higher.slice(0, 24).map(row).join('')}</div>` : '<p class="muted small">None by a full point or more.</p>'}</section>
      <section><div class="section-head"><h2>Everyone loves it but you</h2><span class="muted small">you liked them less</span></div>
        ${c.lower.length ? `<div class="row-scroll wrap">${c.lower.slice(0, 24).map(row).join('')}</div>` : '<p class="muted small">None by a full point or more.</p>'}</section>
      ${c.missing ? `<p class="muted small">${plural(c.missing, 'rated title')} have no TMDB score saved yet and are left out.</p>` : ''}`;
  };
  view.refresh = render;
  render();
}

export function homeLine() {
  const c = compare();
  if (!c.rows.length) return 'Your ratings vs everyone else';
  return c.higher[0] ? `Biggest guilty pleasure: ${c.higher[0].m.title}` : `${c.agree} titles you agree on`;
}
