// Monthly showdown (#/showdown): you against your partner, month by month.
// Three rounds a month: hours watched, titles watched (films and shows), and
// episodes. Whoever wins more rounds takes the month's trophy (a tie on rounds
// goes to more hours). Finished months go on the trophy shelf, by year.
//
// Worked out from both diaries, so nothing new is saved.

import * as db from './db.js';
import * as partner from './partner.js';
import { app, esc, fmtMonth, plural } from './ui.js';

const MAX_MONTHS = 36;
const monthOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };

// Who won: 'me', 'them' or 'tie', plus which rounds each took.
export function judge(me, them) {
  const rounds = ['minutes', 'titles', 'episodes'].map((k) => (me[k] > them[k] ? 'me' : me[k] < them[k] ? 'them' : 'tie'));
  const a = rounds.filter((x) => x === 'me').length, b = rounds.filter((x) => x === 'them').length;
  let winner = a > b ? 'me' : b > a ? 'them' : me.minutes > them.minutes ? 'me' : me.minutes < them.minutes ? 'them' : 'tie';
  if (!me.minutes && !them.minutes && !me.episodes && !them.episodes) winner = 'none';
  return { winner, rounds };
}

const firstMonth = (s) => (s?.watches || []).reduce((min, w) => (w.date && (!min || w.date < min) ? w.date : min), '').slice(0, 7);

let memo = null;
let version = 0;
db.onChange(() => { version++; });

// Each month's numbers for one log, in one pass over the diary (fast even
// with decades of entries). Same counting as Stats: dated entries only.
export function byMonth(state) {
  const out = new Map();
  for (const w of state?.watches || []) {
    if (!w.date) continue;
    const k = w.date.slice(0, 7);
    const cur = out.get(k) || { minutes: 0, keys: new Set(), episodes: 0 };
    const snap = state.movies?.[w.movieId];
    if (db.isTv(w.movieId)) {
      const n = db.rangeSize(w.eps);
      cur.episodes += n;
      cur.minutes += n * db.runtimeFor(snap, w.season);
    } else cur.minutes += db.filmMinutes(snap);
    cur.keys.add(w.movieId);
    out.set(k, cur);
  }
  const done = new Map();
  for (const [k, v] of out) done.set(k, { minutes: Math.round(v.minutes), titles: v.keys.size, episodes: v.episodes });
  return done;
}
const ZERO = { minutes: 0, titles: 0, episodes: 0 };

// All months from the first diary entry either of you has, newest first.
export function months(today = new Date()) {
  const theirs = partner.log();
  if (!partner.isOn() || !theirs) return [];
  if (memo && memo.v === version && memo.theirs === theirs && memo.day === today.toDateString()) return memo.out;
  const now = monthOf(today);
  const mine = byMonth(db.getState()), them = db.withState(theirs, () => byMonth(db.getState()));
  const starts = [firstMonth(db.getState()), firstMonth(theirs)].filter(Boolean).sort();
  const out = [];
  if (starts.length) {
    for (let m = now; out.length < MAX_MONTHS && m >= starts[0]; m = prevMonth(m)) {
      const a = mine.get(m) || ZERO, b = them.get(m) || ZERO;
      out.push({ month: m, me: a, them: b, current: m === now, ...judge(a, b) });
    }
  }
  memo = { v: version, theirs, day: today.toDateString(), out };
  return out;
}

export function shelf(list) {
  const years = new Map();
  for (const m of list) {
    if (m.current || m.winner === 'none') continue;
    const y = m.month.slice(0, 4);
    const cur = years.get(y) || { year: y, me: 0, them: 0, ties: 0 };
    if (m.winner === 'me') cur.me++; else if (m.winner === 'them') cur.them++; else cur.ties++;
    years.set(y, cur);
  }
  return [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
}

export function homeLine() {
  const now = months()[0];
  if (!now || !now.current) return 'You against your partner, month by month';
  const them = partner.name();
  if (now.winner === 'none') return 'A new month: nobody has watched anything yet';
  if (now.winner === 'tie') return "It's level this month";
  return now.winner === 'me' ? `You lead ${them} this month` : `${them} leads you this month`;
}

const hours = (min) => `${(min / 60).toFixed(min >= 600 ? 0 : 1)} h`;

export function showdownView(view) {
  const render = () => {
    if (!partner.isOn()) {
      app.innerHTML = `<h1>Monthly showdown</h1><section class="empty-hero"><p>The showdown needs shared viewing. Set it up in <a href="#/settings">Settings → Shared viewing</a>.</p></section>`;
      return;
    }
    if (!partner.log()) {
      app.innerHTML = `<h1>Monthly showdown</h1><p class="muted">Reading ${esc(partner.name())}'s log…</p>`;
      return;
    }
    const them = esc(partner.name());
    const list = months();
    const now = list[0];
    const shelves = shelf(list);
    const total = shelves.reduce((t, y) => ({ me: t.me + y.me, them: t.them + y.them }), { me: 0, them: 0 });
    const row = (label, k, fmt, i, m) => `<tr><th scope="row">${label}</th><td class="${m.rounds[i] === 'me' ? 'win' : ''}">${fmt(m.me[k])}</td><td class="${m.rounds[i] === 'them' ? 'win' : ''}">${fmt(m.them[k])}</td></tr>`;
    const table = (m) => `<table class="compare showdown-table"><thead><tr><th></th><th>You</th><th>${them}</th></tr></thead><tbody>
      ${row('Hours', 'minutes', hours, 0, m)}${row('Titles', 'titles', String, 1, m)}${row('Episodes', 'episodes', String, 2, m)}</tbody></table>`;
    const verdict = (m) => (m.winner === 'none' ? 'Nothing watched yet' : m.winner === 'tie' ? 'A draw' : m.winner === 'me' ? (m.current ? 'You are in the lead' : 'You won 🏆') : m.current ? `${them} is in the lead` : `${them} won 🏆`);
    const past = list.filter((m) => !m.current && m.winner !== 'none');
    app.innerHTML = `<h1>Monthly showdown</h1>
      <p class="muted small lead">Three rounds a month: hours, titles and episodes from your diaries. Win more rounds to take the month's trophy.</p>
      ${now?.current ? `<section class="panel"><h2>${esc(fmtMonth(now.month))}</h2><p class="showdown-verdict">${verdict(now)}</p>${table(now)}
        <p class="muted small">Only dated diary entries count. The trophy is handed out when the month ends.</p></section>` : ''}
      <section class="panel"><h2>Trophy shelf</h2>
        ${shelves.length ? `<p>All time: you <b>${total.me}</b>, ${them} <b>${total.them}</b></p>
          ${shelves.map((y) => `<div class="shelf"><h3>${esc(y.year)}</h3>
            <div class="shelf-row"><span class="shelf-who">You</span>${y.me ? `<span class="trophies" aria-label="${plural(y.me, 'trophy', 'trophies')}">${'🏆'.repeat(y.me)}</span>` : '<span class="muted small">none yet</span>'}</div>
            <div class="shelf-row"><span class="shelf-who">${them}</span>${y.them ? `<span class="trophies" aria-label="${plural(y.them, 'trophy', 'trophies')}">${'🏆'.repeat(y.them)}</span>` : '<span class="muted small">none yet</span>'}</div>
            ${y.ties ? `<p class="muted small">${plural(y.ties, 'draw')}</p>` : ''}</div>`).join('')}`
        : '<p class="muted">The first trophy goes out when this month ends.</p>'}
      </section>
      ${past.length ? `<section class="panel"><h2>Past months</h2>${past.slice(0, 12).map((m) => `<details class="showdown-month"><summary><b>${esc(fmtMonth(m.month))}</b> <span class="muted">${verdict(m)}</span></summary>${table(m)}</details>`).join('')}</section>` : ''}`;
  };
  view.refresh = render;
  view.partner = true; // redraw when the partner's log arrives
  render();
}
