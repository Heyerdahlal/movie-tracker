// Fun & games (#/fun): every game and extra in one place, so Home stays short.
// Grouped into games to play, looks at your own numbers, and things to explore.

import * as db from './db.js';
import * as partner from './partner.js';
import * as rank from './rank.js';
import * as recap from './recap.js';
import * as order from './order.js';
import * as worldmap from './worldmap.js';
import * as bingo from './bingo.js';
import * as crowd from './crowd.js';
import * as milestones from './milestones.js';
import * as blur from './blur.js';
import * as showdown from './showdown.js';
import * as personality from './personality.js';
import * as wrapped from './wrapped.js';
import * as xmas from './xmas.js';
import { app, esc } from './ui.js';

// [{ title, items: [{ href, name, line }] }]
export function groups(today = new Date()) {
  const year = String(today.getFullYear());
  const duo = partner.isOn();
  const wy = wrapped.wrappedYear(today);
  return [
    { title: 'Play', items: [
      { href: '#/quiz', name: 'Guess the film', line: 'A quiz from your own logs' },
      { href: '#/blur', name: 'Blurry poster', line: blur.homeLine() },
      { href: '#/bingo', name: 'Movie bingo', line: bingo.homeLine() },
      { href: '#/rank', name: 'Head to head', line: rank.homeLine() },
      { href: '#/degrees', name: 'Six degrees', line: "Link two actors through films you've seen" },
      duo && { href: '#/showdown', name: 'Monthly showdown', line: showdown.homeLine() },
    ] },
    { title: 'Your numbers', items: [
      { href: '#/recap', name: 'Monthly recap', line: recap.homeLine() },
      wy && { href: `#/wrapped/${wy}`, name: `${wy} Wrapped`, line: 'Tap through your year' },
      { href: '#/map', name: 'World map', line: `${worldmap.byCountry(db.getState(), year).size} countries this year` },
      { href: '#/personality', name: 'Watcher personality', line: personality.homeLine() },
      { href: '#/crowd', name: 'You vs the crowd', line: crowd.homeLine() },
      { href: '#/people', name: 'Most watched people', line: milestones.homeLine() },
    ] },
    { title: 'Explore', items: [
      { href: '#/order', name: 'Watch order', line: order.homeLine() },
      { href: '#/advent', name: 'Christmas calendar', line: xmas.openUpTo(today) ? 'A festive film behind every door' : 'Opens 1 December' },
    ] },
  ].map((g) => ({ ...g, items: g.items.filter(Boolean) }));
}

// The one line on Home's "Fun & games" button: something waiting, if anything is.
export function homeLine(today = new Date()) {
  const b = blur.homeLine();
  if (/Your turn/.test(b)) return b;
  if (xmas.openUpTo(today)) return 'Christmas calendar, games and your numbers';
  return 'Quiz, blurry poster, bingo, world map and more';
}

const quick = (items, label) => `<nav class="quick" aria-label="${esc(label)}">${items.map((x) => `<a href="${x.href}"><b>${esc(x.name)}</b><span>${esc(x.line)}</span></a>`).join('')}</nav>`;

export function funView(view) {
  const render = () => {
    app.innerHTML = `<h1>Fun &amp; games</h1>
      <p class="muted small lead">Games, numbers and extras made from your log${partner.isOn() ? ` and ${esc(partner.name())}'s` : ''}.</p>
      ${groups().map((g) => `<section><h2>${esc(g.title)}</h2>${quick(g.items, g.title)}</section>`).join('')}`;
  };
  view.refresh = render;
  view.partner = true;
  render();
}
