// Christmas calendar (#/advent): 24 doors, one for each day from 1 to 24
// December. A door opens on its day (or any day after) and shows a festive film
// you haven't seen, and with shared viewing, one neither of you has seen. The
// pick is saved in your log (couple.advent["YEAR-DAY"]), so it is the same on
// every device. Each year the order is shuffled again.
//
// The app also gets a festive look through December (snow and a touch of red),
// which can be turned off on the calendar page.

import * as db from './db.js';
import * as partner from './partner.js';
import * as tmdb from './tmdb.js';
import { findTitle } from './themes.js';
import { app, esc, poster, linkFor, toast } from './ui.js';

// Hand-picked festive films, "Title|Year" as on TMDB. The app check looks these up.
export const FESTIVE = [
  'Home Alone|1990', 'Home Alone 2: Lost in New York|1992', 'Elf|2003', 'Love Actually|2003', 'Die Hard|1988',
  'The Holiday|2006', "It's a Wonderful Life|1946", 'Miracle on 34th Street|1947', "National Lampoon's Christmas Vacation|1989",
  'The Polar Express|2004', 'The Nightmare Before Christmas|1993', 'Klaus|2019', 'Arthur Christmas|2011',
  'The Muppet Christmas Carol|1992', 'Gremlins|1984', 'Scrooged|1988', 'How the Grinch Stole Christmas|2000',
  'The Grinch|2018', 'A Christmas Story|1983', 'Jingle All the Way|1996', 'The Santa Clause|1994',
  'Edward Scissorhands|1990', 'Last Christmas|2019', 'Krampus|2015', 'Bad Santa|2003', 'The Family Stone|2005',
  'Carol|2015', 'The Christmas Chronicles|2018', 'Violent Night|2022', 'The Holdovers|2023', 'Spirited|2022',
  'Four Christmases|2008', 'Office Christmas Party|2016', 'Happiest Season|2020', 'The Night Before|2015',
  'While You Were Sleeping|1995', 'Trading Places|1983', 'Kiss Kiss Bang Bang|2005', 'Fanny and Alexander|1982',
  'Joyeux Noel|2005', 'Tokyo Godfathers|2003', 'Rare Exports: A Christmas Tale|2010', 'The Man Who Invented Christmas|2017',
  'A Christmas Carol|2009', 'Single All the Way|2021', 'Red One|2024', 'Anna and the Apocalypse|2017',
  'Fred Claus|2007', 'White Christmas|1954', 'The Shop Around the Corner|1940', 'Holiday Inn|1942',
  'Journey to the Christmas Star|2012', 'Three Wishes for Cinderella|1973', 'Love Hard|2021', 'Noelle|2019',
  'Christmas with the Kranks|2004', 'The Bishop\'s Wife|1947', 'Little Women|2019', 'Get Santa|2014', 'Black Christmas|1974',
].map((l) => { const [title, y] = l.split('|'); return { title, year: Number(y) }; });

const DOORS = 24;
const OFF = 'festiveOff';

function seeded(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

// The year's order of the list: the same on every device.
export function order(year) {
  const rnd = seeded(`advent:${year}`);
  const x = [...FESTIVE];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

// Which doors can be opened today: 0 outside December, else up to 24.
export function openUpTo(today = new Date()) {
  return today.getMonth() === 11 ? Math.min(DOORS, today.getDate()) : 0;
}

export const isFestive = (today = new Date()) => today.getMonth() === 11;
export const lookOn = () => { try { return localStorage.getItem(OFF) !== '1'; } catch { return true; } };
export function applyLook(today = new Date()) {
  document.body.classList.toggle('festive', isFestive(today) && lookOn());
}

const picks = () => db.getCouple('advent');
const seenIn = (state, key) => !!state && ((state.watches || []).some((w) => w.movieId === key) || !!state.library?.[key]?.seen);

// Pick the film behind a door: the next title in this year's order that hasn't
// been seen (by either of you) or used behind another door.
export async function pickFor(year, day, { theirs = null } = {}) {
  const used = new Set(Object.entries(picks()).filter(([id]) => id.startsWith(`${year}-`)).map(([, v]) => v.key));
  const state = db.getState();
  let fallback = null;
  for (const t of order(year)) {
    const it = await findTitle(t.title, t.year);
    if (!it) continue;
    const key = String(it.id);
    if (used.has(key) || seenIn(state, key)) continue;
    const pick = { key, title: it.title, year: it.year || t.year, posterPath: it.posterPath || '' };
    if (theirs && seenIn(theirs, key)) { fallback ||= pick; continue; }
    return pick;
  }
  return fallback;
}

export function homeCard(today = new Date()) {
  const n = openUpTo(today);
  if (!n) return '';
  const year = today.getFullYear();
  const opened = Object.keys(picks()).filter((id) => id.startsWith(`${year}-`)).length;
  const waiting = n - opened;
  return `<a class="panel xmas-card" href="#/advent"><span class="xmas-icon" aria-hidden="true">🎄</span><span><b>Christmas calendar</b><br>
    <span class="small muted">${waiting > 0 ? `Door ${n} is ready${waiting > 1 ? `, and ${waiting - 1} more waiting` : ''}` : `All ${n} doors open. Next one tomorrow!`}</span></span></a>`;
}

export function adventView(view, _, params, today = new Date()) {
  const year = today.getFullYear();
  let busy = 0;

  const render = () => {
    const n = openUpTo(today);
    const mine = picks();
    const theirs = partner.isOn() ? partner.log() : null;
    const door = (d) => {
      const p = mine[`${year}-${d}`];
      if (p) {
        const seen = seenIn(db.getState(), p.key);
        return `<a class="door open${seen ? ' seen' : ''}" href="${linkFor(p.key)}"><span class="door-n">${d}</span>${poster(p.posterPath, p.title, 'w185')}<span class="door-t">${esc(p.title)}</span>${seen ? '<span class="door-tick" aria-label="Seen">✓</span>' : ''}</a>`;
      }
      if (d <= n) return `<button type="button" class="door ready" data-d="${d}" ${busy ? 'disabled' : ''}><span class="door-n">${d}</span><span class="door-hint">${busy === d ? 'Opening…' : 'Open'}</span></button>`;
      return `<div class="door shut" aria-label="Opens ${d} December"><span class="door-n">${d}</span></div>`;
    };
    const opened = Object.entries(mine).filter(([id]) => id.startsWith(`${year}-`));
    const watched = opened.filter(([, p]) => seenIn(db.getState(), p.key)).length;
    app.innerHTML = `<h1>Christmas calendar</h1>
      ${n ? `<p class="muted small lead">A door a day until Christmas Eve, each with a festive film ${theirs ? `neither you nor ${esc(partner.name())} has` : "you haven't"} seen. Missed a day? Earlier doors stay open.</p>`
        : `<p class="muted small lead">The calendar opens on 1 December. Come back then for a festive film behind each of the 24 doors.</p>`}
      ${!tmdb.hasKey() && n ? '<p class="muted small">The doors need the movie database, so add your TMDB key in Settings first.</p>' : ''}
      ${opened.length ? `<p class="small">${opened.length} of ${DOORS} doors opened · ${watched} watched</p>` : ''}
      <div class="advent">${Array.from({ length: DOORS }, (_, i) => door(i + 1)).join('')}</div>
      <section class="panel"><h2>Festive look</h2>
        <p class="muted small">Through December the app gets a little snow and some Christmas colour.</p>
        <label class="check"><input type="checkbox" id="festive" ${lookOn() ? 'checked' : ''}> Show the festive look in December</label></section>`;
    app.querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      const d = Number(b.dataset.d);
      busy = d; render();
      try {
        const p = await pickFor(year, d, { theirs });
        if (view.dead) return;
        if (p) db.setCouple('advent', `${year}-${d}`, p);
        else toast("Couldn't find a festive film you haven't seen. You've seen them all!");
      } catch (e) {
        toast("Couldn't open the door. Check your internet and try again.");
      }
      busy = 0;
      if (!view.dead) render();
    }));
    const f = app.querySelector('#festive');
    if (f) f.onchange = () => { try { localStorage.setItem(OFF, f.checked ? '0' : '1'); } catch {} applyLook(); };
  };
  view.refresh = () => { if (!busy) render(); };
  render();
}

applyLook();
document.addEventListener('visibilitychange', () => { if (!document.hidden) applyLook(); });
