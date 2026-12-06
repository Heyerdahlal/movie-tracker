// On this day: what you (and your partner) watched on today's date in earlier
// years. A row on Home that only appears when there is something to show, and
// gets better the longer the diary runs.

import * as db from './db.js';
import * as partner from './partner.js';
import { esc, poster, linkFor, epLabel, todayStr, plural } from './ui.js';

// Entries from a log on this month and day in earlier years, newest year first.
export function entries(state, today = todayStr()) {
  const md = today.slice(5);
  const year = Number(today.slice(0, 4));
  const s = { movies: {}, watches: [], ...state };
  return (s.watches || [])
    .filter((w) => w.date && w.date.slice(5) === md && Number(w.date.slice(0, 4)) < year)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((w) => ({ w, m: s.movies[w.movieId] || { title: 'Unknown' }, ago: year - Number(w.date.slice(0, 4)) }));
}

const agoText = (n) => (n === 1 ? '1 year ago' : `${n} years ago`);

function card(x, who = '') {
  const tv = db.isTv(x.w.movieId);
  return `<a class="mini" href="${linkFor(x.w.movieId)}">${poster(x.m.posterPath, x.m.title)}
    <span class="mini-meta"><span class="cell-title">${esc(x.m.title)}</span><span class="otd-ago">${agoText(x.ago)}${who ? ` · ${esc(who)}` : ''}</span>${tv ? `<span class="muted">${epLabel(x.w.season, x.w.eps)}</span>` : ''}</span></a>`;
}

export function homeSection(today = todayStr()) {
  const mine = entries(db.getState(), today);
  const theirs = partner.isOn?.() && partner.log() ? entries(partner.log(), today) : [];
  if (!mine.length && !theirs.length) return '';
  const name = partner.name?.() || 'Partner';
  const all = [...mine.map((x) => ({ ...x, who: '' })), ...theirs.map((x) => ({ ...x, who: name }))].sort((a, b) => a.ago - b.ago).slice(0, 12);
  return `<section class="on-this-day">
    <div class="section-head"><h2>On this day</h2><span class="muted small">${plural(all.length, 'watch', 'watches')} on ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' })} in earlier years</span></div>
    <div class="row-scroll">${all.map((x) => card(x, x.who)).join('')}</div>
  </section>`;
}
