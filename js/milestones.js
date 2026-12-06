// Actor and director milestones: a little celebration when you reach 10, 25,
// 50... titles with the same person, and a leaderboard of the people you've
// watched most (#/people). Counted the same way as Picked for you: directors
// of films, and the main cast of films and shows you've seen.

import * as db from './db.js';
import { favourites } from './people.js';
import { app, esc, plural, toast } from './ui.js';

export const STEPS = [10, 25, 50, 75, 100, 150, 200, 300];
const KEY = 'peopleSteps';

export const stepOf = (n) => [...STEPS].reverse().find((s) => n >= s) || 0;
export const nextStep = (n) => STEPS.find((s) => s > n) || null;

function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
function store(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} }

// Which people just passed a step since this device last looked.
export function newlyReached(list, before) {
  return list.filter((p) => stepOf(p.count) > (before[`${p.role}:${p.id}`] || 0));
}

let timer;
function check() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const list = favourites({ min: STEPS[0] });
    const now = Object.fromEntries(list.map((p) => [`${p.role}:${p.id}`, stepOf(p.count)]));
    const before = load();
    store({ ...(before || {}), ...now });
    if (!before) return; // first run on this device: no fanfare for old history
    const up = newlyReached(list, before).sort((a, b) => b.count - a.count);
    if (!up.length) return;
    const p = up[0];
    toast(`${p.role === 'directing' ? '🎬' : '🎭'} ${stepOf(p.count)} titles ${p.role === 'directing' ? 'directed by' : 'with'} ${p.name}!${up.length > 1 ? ` And ${up.length - 1} more milestone${up.length > 2 ? 's' : ''}.` : ''}`);
  }, 2600); // after any badge toast
}
export function start() { db.onChange(check); check(); }

function rows(list) {
  return `<ol class="people-board">${list.map((p) => {
    const nx = nextStep(p.count), prev = stepOf(p.count);
    const pct = nx ? Math.round(((p.count - prev) / (nx - prev)) * 100) : 100;
    return `<li><a href="#/person/${p.id}?r=${p.role}">${esc(p.name)}</a> <b>${p.count}</b>
      <span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
      <span class="muted small">${nx ? `${nx - p.count} to ${nx}` : 'top milestone'}</span></li>`;
  }).join('')}</ol>`;
}

export function peopleView(view, _, params) {
  let role = params?.get('r') === 'directing' ? 'directing' : 'acting';
  const render = () => {
    const list = favourites({ min: 2, role }).slice(0, 50);
    const reached = favourites({ min: STEPS[0] }).length;
    app.innerHTML = `<h1>Your most watched people</h1>
      <div class="filter-row" role="group">${[['acting', 'Actors'], ['directing', 'Directors']].map(([k, l]) => `<button type="button" class="chip ${k === role ? 'sel' : ''}" data-r="${k}">${l}</button>`).join('')}</div>
      <p class="muted small lead">Films and shows you've seen with each person in the main cast${role === 'directing' ? ', or directed by them' : ''}. Milestones at ${STEPS.slice(0, 5).join(', ')} and up. ${plural(reached, 'person', 'people')} past 10 so far.</p>
      ${list.length ? rows(list) : '<section class="empty-hero"><p>Once you have seen two titles with the same person, they show up here.</p></section>'}`;
    app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { role = b.dataset.r; history.replaceState(null, '', `#/people?r=${role}`); render(); }));
  };
  view.refresh = render;
  render();
}

export function homeLine() {
  const top = favourites({ min: 1, role: 'acting' })[0];
  return top ? `${top.name} leads with ${top.count}` : 'The actors you watch most';
}
