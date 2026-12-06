// Money stats: what watching costs.
//
// Two sources, both optional:
//   - a price on a diary entry (watches[].price, in kroner), offered when you
//     log a cinema trip, a rental or a digital purchase;
//   - what each of your streaming services costs a month (prices in the log,
//     set in Settings next to "Your streaming services").
// From those: what you spent in a year, the average ticket, and what each
// service cost you per hour you actually watched on it this year.

import * as db from './db.js';
import { myServices, sameService } from './streams.js';
import { esc, plural, fmtHours } from './ui.js';

const kr = (n) => `${Math.round(n).toLocaleString()} kr`;

function minutesOf(w, s) {
  const snap = s.movies[w.movieId];
  if (db.isTv(w.movieId)) return db.rangeSize(w.eps) * db.runtimeFor(snap, w.season);
  return db.filmMinutes(snap);
}

// period: 'all' or a year like '2026'. today is for "months so far".
export function compute(period = 'all', today = new Date()) {
  const s = db.getState();
  const all = period === 'all';
  const inPeriod = (w) => all || (w.date || '').startsWith(period);
  const paid = s.watches.filter((w) => inPeriod(w) && w.price > 0);
  const cinema = paid.filter((w) => w.where === 'cinema');
  const other = paid.filter((w) => w.where !== 'cinema');
  const sum = (arr) => arr.reduce((n, w) => n + w.price, 0);

  // Subscriptions: only for the current year, counting the months so far,
  // since nothing says which services you had in earlier years.
  const thisYear = String(today.getFullYear());
  const months = period === thisYear ? today.getMonth() + 1 : 0;
  const prices = db.getPrices();
  const services = [];
  if (months) {
    for (const [name, monthly] of Object.entries(prices)) {
      let minutes = 0, entries = 0;
      for (const w of s.watches) if (inPeriod(w) && w.service && sameService(w.service, name)) { minutes += minutesOf(w, s); entries++; }
      const cost = monthly * months;
      services.push({ name, monthly, cost, minutes, entries, perHour: minutes >= 30 ? cost / (minutes / 60) : null });
    }
    services.sort((a, b) => (a.perHour ?? Infinity) - (b.perHour ?? Infinity));
  }
  const subs = services.reduce((n, x) => n + x.cost, 0);
  return {
    period, months,
    cinema: { count: cinema.length, total: sum(cinema), avg: cinema.length ? sum(cinema) / cinema.length : 0, top: [...cinema].sort((a, b) => b.price - a.price)[0] || null },
    other: { count: other.length, total: sum(other) },
    services, subs,
    total: sum(paid) + subs,
  };
}

export function statsPanel(period, today = new Date()) {
  const m = compute(period, today);
  const s = db.getState();
  const title = (w) => s.movies[w.movieId]?.title || 'Unknown';
  const thisYear = String(today.getFullYear());
  const hasPrices = Object.keys(db.getPrices()).length > 0;
  if (!m.total && !m.cinema.count) {
    return `<section class="panel money"><h2>Money</h2><p class="muted small">Note what a cinema ticket or a rental cost when you log it, and add what your streaming services cost a month in <a href="#/settings">Settings</a>. What you spend, your average ticket and what each service costs per hour you watch show up here.</p></section>`;
  }
  return `<section class="panel money"><h2>Money ${m.period === 'all' ? '' : `<span class="count">${esc(m.period)}${m.months && m.months < 12 ? ' so far' : ''}</span>`}</h2>
    <div class="tiles three">
      <div class="tile"><b>${kr(m.total)}</b><span>spent${m.subs ? ', tickets and services' : ''}</span></div>
      <div class="tile"><b>${m.cinema.count ? kr(m.cinema.avg) : '–'}</b><span>average cinema ticket${m.cinema.count ? `, ${plural(m.cinema.count, 'trip')}` : ''}</span></div>
      <div class="tile"><b>${m.other.count ? kr(m.other.total) : '–'}</b><span>on rentals and purchases${m.other.count ? `, ${m.other.count}` : ''}</span></div>
    </div>
    ${m.cinema.top ? `<p class="small">Priciest ticket: <b>${esc(title(m.cinema.top))}</b>, ${kr(m.cinema.top.price)}.</p>` : ''}
    ${m.services.length ? `<h3>Streaming, cost per hour watched</h3>
      <ul class="money-list small">${m.services.map((x) => `<li><b>${esc(x.name)}</b> <span>${x.perHour != null ? `${kr(x.perHour)} an hour` : 'barely used'}</span> <span class="muted">${kr(x.cost)} for ${plural(m.months, 'month')} · ${x.minutes ? `${fmtHours(x.minutes)}${x.minutes >= 60 ? ' h' : ''} watched` : 'nothing logged on it'}</span></li>`).join('')}</ul>
      <p class="muted small">Counts diary entries where "Watched on" is the service, so the more you fill that in, the truer this gets.</p>` : m.period === thisYear && !hasPrices ? '<p class="muted small">Add what your streaming services cost in <a href="#/settings">Settings</a> to see what each costs per hour you watch.</p>' : ''}
  </section>`;
}

export function settingsPanel() {
  const mine = myServices();
  const prices = db.getPrices();
  if (!mine.length) return '';
  return `<section class="panel" id="pricePanel">
    <h2>What your services cost</h2>
    <p class="small">Per month, in kroner. Used for the money stats: what each service costs per hour you actually watch on it. Leave empty for ones you don't pay for.</p>
    <div class="price-grid">${mine.map((n) => `<label><span>${esc(n)}</span><input type="number" inputmode="numeric" min="0" step="1" data-price="${esc(n)}" value="${prices[n] || ''}" placeholder="kr / month"></label>`).join('')}</div>
  </section>`;
}

export function bindSettings(root) {
  root.querySelectorAll('[data-price]').forEach((i) => (i.onchange = () => db.setPrice(i.dataset.price, i.value)));
}
