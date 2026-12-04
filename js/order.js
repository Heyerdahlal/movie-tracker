// Franchise watch order: for big series, the order to watch them in (story
// order or release order) and how far you've come.
//
// The story orders are hand-picked below as "Title|Year" lines and matched on
// TMDB once (remembered on this device, like the must-watch lists). Release
// order is the same films sorted by release date. Films only.
// Every other franchise uses its TMDB collection page, which shows the films
// in release order with the next one to watch.

import * as db from './db.js';
import { findTitle } from './themes.js';
import { seenGrid, bindGrid, isSeen, progressLine } from './browse.js';
import { app, esc, plural, linkFor, poster, toast, fmtDate } from './ui.js';

export const ORDERS = [
  { id: 'mcu', name: 'Marvel Cinematic Universe', note: 'Story order follows the official Disney+ timeline. Films only, through 2025.', story: [
    'Captain America: The First Avenger|2011', 'Captain Marvel|2019', 'Iron Man|2008', 'Iron Man 2|2010', 'The Incredible Hulk|2008', 'Thor|2011', 'The Avengers|2012',
    'Thor: The Dark World|2013', 'Iron Man 3|2013', 'Captain America: The Winter Soldier|2014', 'Guardians of the Galaxy|2014', 'Guardians of the Galaxy Vol. 2|2017',
    'Avengers: Age of Ultron|2015', 'Ant-Man|2015', 'Captain America: Civil War|2016', 'Black Widow|2021', 'Black Panther|2018', 'Spider-Man: Homecoming|2017',
    'Doctor Strange|2016', 'Thor: Ragnarok|2017', 'Ant-Man and the Wasp|2018', 'Avengers: Infinity War|2018', 'Avengers: Endgame|2019',
    'Shang-Chi and the Legend of the Ten Rings|2021', 'Eternals|2021', 'Spider-Man: Far From Home|2019', 'Spider-Man: No Way Home|2021',
    'Doctor Strange in the Multiverse of Madness|2022', 'Thor: Love and Thunder|2022', 'Black Panther: Wakanda Forever|2022', 'Ant-Man and the Wasp: Quantumania|2023',
    'Guardians of the Galaxy Vol. 3|2023', 'The Marvels|2023', 'Deadpool & Wolverine|2024', 'Captain America: Brave New World|2025', 'Thunderbolts*|2025',
    'The Fantastic Four: First Steps|2025'] },
  { id: 'starwars', name: 'Star Wars', note: 'The Skywalker saga plus the two standalone films.', story: [
    'Star Wars: Episode I - The Phantom Menace|1999', 'Star Wars: Episode II - Attack of the Clones|2002', 'Star Wars: Episode III - Revenge of the Sith|2005',
    'Solo: A Star Wars Story|2018', 'Rogue One: A Star Wars Story|2016', 'Star Wars|1977', 'The Empire Strikes Back|1980', 'Return of the Jedi|1983',
    'Star Wars: The Force Awakens|2015', 'Star Wars: The Last Jedi|2017', 'Star Wars: The Rise of Skywalker|2019'] },
  { id: 'wizarding', name: 'Wizarding World', note: 'Fantastic Beasts is set decades before Harry Potter.', story: [
    'Fantastic Beasts and Where to Find Them|2016', 'Fantastic Beasts: The Crimes of Grindelwald|2018', 'Fantastic Beasts: The Secrets of Dumbledore|2022',
    "Harry Potter and the Philosopher's Stone|2001", 'Harry Potter and the Chamber of Secrets|2002', 'Harry Potter and the Prisoner of Azkaban|2004',
    'Harry Potter and the Goblet of Fire|2005', 'Harry Potter and the Order of the Phoenix|2007', 'Harry Potter and the Half-Blood Prince|2009',
    'Harry Potter and the Deathly Hallows: Part 1|2010', 'Harry Potter and the Deathly Hallows: Part 2|2011'] },
  { id: 'middleearth', name: 'Middle-earth', note: 'The Hobbit films come before The Lord of the Rings in the story.', story: [
    'The Lord of the Rings: The War of the Rohirrim|2024', 'The Hobbit: An Unexpected Journey|2012', 'The Hobbit: The Desolation of Smaug|2013',
    'The Hobbit: The Battle of the Five Armies|2014', 'The Lord of the Rings: The Fellowship of the Ring|2001', 'The Lord of the Rings: The Two Towers|2002',
    'The Lord of the Rings: The Return of the King|2003'] },
  { id: 'xmen', name: 'X-Men', note: 'One popular story order. The timeline is famously tangled.', story: [
    'X-Men: First Class|2011', 'X-Men: Days of Future Past|2014', 'X-Men: Apocalypse|2016', 'Dark Phoenix|2019', 'X-Men Origins: Wolverine|2009', 'X-Men|2000',
    'X2|2003', 'X-Men: The Last Stand|2006', 'The Wolverine|2013', 'Deadpool|2016', 'Deadpool 2|2018', 'Logan|2017'] },
  { id: 'fast', name: 'Fast & Furious', note: 'Tokyo Drift takes place between 6 and Furious 7.', story: [
    'The Fast and the Furious|2001', '2 Fast 2 Furious|2003', 'Fast & Furious|2009', 'Fast Five|2011', 'Fast & Furious 6|2013',
    'The Fast and the Furious: Tokyo Drift|2006', 'Furious 7|2015', 'The Fate of the Furious|2017', 'Fast & Furious Presents: Hobbs & Shaw|2019', 'F9|2021', 'Fast X|2023'] },
  { id: 'alien', name: 'Alien', note: 'The prequels first; Romulus sits between Alien and Aliens.', story: [
    'Prometheus|2012', 'Alien: Covenant|2017', 'Alien|1979', 'Alien: Romulus|2024', 'Aliens|1986', 'Alien³|1992', 'Alien Resurrection|1997'] },
  { id: 'monsterverse', name: 'MonsterVerse', note: 'Godzilla and King Kong. Skull Island is set in 1973.', story: [
    'Kong: Skull Island|2017', 'Godzilla|2014', 'Godzilla: King of the Monsters|2019', 'Godzilla vs. Kong|2021', 'Godzilla x Kong: The New Empire|2024'] },
  { id: 'conjuring', name: 'The Conjuring Universe', note: 'From the 1950s nun to the Warrens’ last case.', story: [
    'The Nun|2018', 'Annabelle: Creation|2017', 'The Nun II|2023', 'Annabelle|2014', 'The Conjuring|2013', 'Annabelle Comes Home|2019',
    'The Conjuring 2|2016', 'The Curse of La Llorona|2019', 'The Conjuring: The Devil Made Me Do It|2021', 'The Conjuring: Last Rites|2025'] },
];

const getOrder = (id) => ORDERS.find((o) => o.id === id) || null;
const keyOf = (it) => String(it.id);
const today = () => new Date().toISOString().slice(0, 10);

// Matched titles, in story order, kept on this device.
const CACHE = (id) => `order:${id}`;
export function cached(id) { try { return JSON.parse(localStorage.getItem(CACHE(id)) || 'null'); } catch { return null; } }

const loading = new Map();
export function resolve(o) {
  const have = cached(o.id);
  if (have && have.n === o.story.length) return Promise.resolve(have.items);
  if (loading.has(o.id)) return loading.get(o.id);
  const p = (async () => {
    const items = [];
    for (let i = 0; i < o.story.length; i += 4) {
      const part = await Promise.all(o.story.slice(i, i + 4).map((line) => { const [t, y] = line.split('|'); return findTitle(t, Number(y)).catch(() => null); }));
      items.push(...part);
    }
    const found = items.filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);
    if (found.length >= o.story.length * 0.8) try { localStorage.setItem(CACHE(o.id), JSON.stringify({ n: o.story.length, items: found })); } catch {}
    return found;
  })().finally(() => loading.delete(o.id));
  loading.set(o.id, p);
  return p;
}

const inRelease = (items) => [...items].sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'));
const seenCount = (items) => items.filter((it) => isSeen(keyOf(it))).length;

// "#12 in the MCU story order" on a film's page, once that order is loaded.
export function titleLine(key) {
  for (const o of ORDERS) {
    const items = cached(o.id)?.items;
    const i = items ? items.findIndex((x) => keyOf(x) === String(key)) : -1;
    if (i >= 0) return `<p class="small order-line"><a href="#/order/${o.id}">#${i + 1} in the ${esc(o.name)} story order · you've seen ${seenCount(items)} of ${items.length} →</a></p>`;
  }
  return '';
}

export function homeLine() {
  const started = ORDERS.map((o) => cached(o.id)?.items).filter((items) => items && seenCount(items) > 0 && seenCount(items) < items.length).length;
  return started ? `${plural(started, 'series', 'series')} in progress` : 'MCU, Star Wars and more, in order';
}

// Franchises (TMDB collections) you've seen at least one film of.
function myFranchises() {
  const s = db.getState();
  const by = new Map();
  for (const k of db.watchedIds()) {
    const c = s.movies[k]?.collection;
    if (!c) continue;
    if (!by.has(c.id)) by.set(c.id, { id: c.id, name: c.name, seen: 0, poster: null });
    const x = by.get(c.id);
    x.seen++;
    x.poster = x.poster || s.movies[k].posterPath;
  }
  return [...by.values()].sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name));
}

export function orderView(view, id, params) {
  const o = id ? getOrder(id) : null;
  if (o) return seriesView(view, o, params);
  const render = () => {
    if (view.dead) return;
    const mine = myFranchises();
    app.innerHTML = `<h1>Watch order</h1>
      <p class="muted small">The order to watch the big series in, and how far you've come. Tap one for the full list.</p>
      <ul class="order-list">${ORDERS.map((x) => {
        const items = cached(x.id)?.items;
        const n = items ? seenCount(items) : 0;
        const next = items ? items.find((it) => !isSeen(keyOf(it)) && it.releaseDate && it.releaseDate <= today()) : null;
        const pct = items?.length ? Math.round((100 * n) / items.length) : 0;
        return `<li><a class="order-card" href="#/order/${x.id}">
          ${items?.[0] ? poster((next || items[0]).posterPath, x.name, 'w92', 'poster thumb') : '<div class="poster thumb poster-blank"></div>'}
          <span class="order-text"><b>${esc(x.name)}</b>
            <span class="muted small">${items ? (n >= items.length ? `All ${items.length} seen ✓` : `${n} of ${items.length} seen${next ? ` · next: ${esc(next.title)}` : ''}`) : 'Loading…'}</span>
            <span class="bar"><i style="width:${pct}%"></i></span></span></a></li>`;
      }).join('')}</ul>
      ${mine.length ? `<section><h2>Your other franchises</h2><p class="muted small">Every series you've seen a film from, in release order on its page.</p>
        <ul class="order-list">${mine.filter((f) => !ORDERS.some((x) => x.name === f.name)).slice(0, 60).map((f) => `<li><a class="order-card" href="#/collection/${f.id}">${poster(f.poster, f.name, 'w92', 'poster thumb')}<span class="order-text"><b>${esc(f.name)}</b><span class="muted small">${plural(f.seen, 'film')} seen</span></span></a></li>`).join('')}</ul></section>` : ''}`;
  };
  view.refresh = render;
  render();
  // Match the lists on TMDB (once per device), one at a time.
  (async () => { for (const x of ORDERS) { if (view.dead) return; if (!cached(x.id)) { try { await resolve(x); } catch { return; } render(); } } })();
}

function seriesView(view, o, params) {
  let mode = params?.get('o') === 'release' ? 'release' : 'story';
  let items = cached(o.id)?.items || null;
  const listNow = () => (mode === 'release' ? inRelease(items || []) : items || []).filter((it) => it.releaseDate && it.releaseDate <= today());
  const render = () => {
    if (view.dead) return;
    if (!items) { app.innerHTML = `<h1>${esc(o.name)}</h1><p class="muted center">Finding the films…</p>`; return; }
    const list = listNow();
    const nextI = list.findIndex((it) => !isSeen(keyOf(it)));
    const next = nextI >= 0 ? list[nextI] : null;
    const onWl = next && db.getEntry(keyOf(next))?.watchlist;
    app.innerHTML = `<h1>${esc(o.name)}</h1>
      <p class="muted small">${esc(o.note)}</p>
      <div class="filter-row" role="group" aria-label="Order"><button type="button" class="chip ${mode === 'story' ? 'sel' : ''}" data-mode="story" aria-pressed="${mode === 'story'}">Story order</button><button type="button" class="chip ${mode === 'release' ? 'sel' : ''}" data-mode="release" aria-pressed="${mode === 'release'}">Release order</button></div>
      <section class="panel">${progressLine(list, 'films')}
        ${next ? `<div class="next-in-order"><a href="${linkFor(keyOf(next))}">${poster(next.posterPath, next.title, 'w92', 'poster thumb')}</a>
          <span><span class="muted small">Next up, #${nextI + 1}</span><b><a href="${linkFor(keyOf(next))}">${esc(next.title)}</a></b> <span class="muted">${esc(next.year || '')}</span>
          <span class="row"><button type="button" class="btn small ${onWl ? 'on' : ''}" id="nextWl">${onWl ? '✓ On watchlist' : '+ Watchlist'}</button></span></span></div>` : '<p class="small"><b>All caught up.</b> You have seen every film in this order. 🎉</p>'}
      </section>
      <div class="numbered">${seenGrid(list)}</div>
      <p class="muted small">Tap <b>Seen</b> on each one you've watched. Upcoming films are left out until they're released.</p>`;
    app.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { mode = b.dataset.mode; history.replaceState(null, '', `#/order/${o.id}${mode === 'release' ? '?o=release' : ''}`); render(); }));
    const wl = app.querySelector('#nextWl');
    if (wl) wl.onclick = async () => {
      const k = keyOf(next);
      if (!db.getMovie(k)) db.saveMovieLite(next);
      const on = !db.getEntry(k)?.watchlist;
      const before = db.captureEntry(k);
      db.setWatchlist(k, on);
      toast(on ? `${next.title} is on your watchlist` : `${next.title} taken off your watchlist`, () => db.restoreEntry(k, before));
    };
  };
  bindGrid(app, () => listNow(), view);
  view.refresh = render;
  render();
  if (!items || cached(o.id)?.n !== o.story.length) resolve(o).then((x) => { items = x; render(); }).catch(() => { if (!view.dead && !items) app.innerHTML = `<h1>${esc(o.name)}</h1><div class="banner">Couldn't reach TMDB to find these films. Try again with a connection.</div>`; });
}
