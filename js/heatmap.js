// Year heatmap: every day of a year as a small square, coloured by how much
// you watched (dated diary entries). Shown on Stats; tap a day to see what it was.

import * as db from './db.js';
import { esc, plural, fmtHours, fmtDate, linkFor, epLabel } from './ui.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function minutesOf(w, s) {
  if (db.isTv(w.movieId)) return db.rangeSize(w.eps) * db.runtimeFor(s.movies[w.movieId], w.season);
  return db.filmMinutes(s.movies[w.movieId]);
}

// { 'YYYY-MM-DD': { minutes, entries: [w] } } for one year.
export function days(year, state = db.getState()) {
  const out = {};
  for (const w of state.watches || []) {
    if (!(w.date || '').startsWith(String(year))) continue;
    const d = out[w.date] || (out[w.date] = { minutes: 0, entries: [] });
    d.minutes += minutesOf(w, state);
    d.entries.push(w);
  }
  return out;
}

export const level = (min) => (min <= 0 ? 0 : min < 60 ? 1 : min < 150 ? 2 : min < 300 ? 3 : 4);

export function panel(year, { selected = '' } = {}) {
  const y = Number(year);
  const data = days(y);
  const today = ymd(new Date());
  // Weeks start on Monday, as in Norway.
  const first = new Date(y, 0, 1);
  const start = new Date(first); start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const cols = [];
  const monthAt = [];
  for (let d = new Date(start), col = 0; d.getFullYear() <= y; col++) {
    const week = [];
    for (let r = 0; r < 7; r++, d.setDate(d.getDate() + 1)) {
      const key = ymd(d);
      if (d.getFullYear() !== y) { week.push('<i class="hm-out"></i>'); continue; }
      if (d.getDate() === 1) monthAt.push([col, d.getMonth()]);
      const x = data[key];
      const lvl = level(x?.minutes || 0);
      const label = `${fmtDate(key)}: ${x ? `${fmtHours(x.minutes)}${x.minutes >= 60 ? ' h' : ''}, ${plural(x.entries.length, 'entry', 'entries')}` : 'nothing'}`;
      week.push(`<i class="hm-${lvl} ${key === selected ? 'sel' : ''} ${key > today ? 'hm-future' : ''}" data-day="${key}" title="${esc(label)}"></i>`);
    }
    cols.push(`<span class="hm-col">${week.join('')}</span>`);
    if (d.getFullYear() > y) break;
  }
  const active = Object.keys(data).length;
  const pick = selected && data[selected];
  const s = db.getState();
  return `<section class="panel heatmap" id="heatmap">
    <div class="section-head"><h2>Your ${y} day by day</h2><span class="muted small">${plural(active, 'day')} with a watch</span></div>
    <div class="hm-scroll"><div class="hm-months">${monthAt.map(([c, m]) => `<span style="grid-column:${c + 1}">${MONTHS[m]}</span>`).join('')}</div>
      <div class="hm-grid">${cols.join('')}</div></div>
    <p class="hm-legend small muted">Less <i class="hm-0"></i><i class="hm-1"></i><i class="hm-2"></i><i class="hm-3"></i><i class="hm-4"></i> More · tap a day</p>
    ${selected ? `<div class="hm-day small"><b>${esc(fmtDate(selected))}</b>: ${pick ? pick.entries.map((w) => `<a href="${linkFor(w.movieId)}">${esc(s.movies[w.movieId]?.title || 'Unknown')}</a>${w.kind === 'tv' ? ` ${esc(epLabel(w.season, w.eps))}` : ''}`).join(' · ') : 'nothing logged'}</div>` : ''}
  </section>`;
}

// Taps on days redraw just the panel. Bound once; works for whichever year is showing.
let shownYear = null;
export function bind(root, year) {
  shownYear = year;
  if (root.__heatmap) return;
  root.__heatmap = true;
  let sel = '';
  root.addEventListener('click', (e) => {
    const d = e.target.closest('#heatmap [data-day]');
    if (!d) return;
    sel = sel === d.dataset.day ? '' : d.dataset.day;
    const scroll = root.querySelector('.hm-scroll')?.scrollLeft || 0;
    root.querySelector('#heatmap').outerHTML = panel(shownYear, { selected: sel });
    const sc = root.querySelector('.hm-scroll'); if (sc) sc.scrollLeft = scroll;
  });
}
