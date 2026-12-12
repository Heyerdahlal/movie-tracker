// Themed collections: hand-picked ideas like "Cult horror", "Stephen King
// adaptations" or "Best Picture winners".
//
// Each theme is a recipe, not a fixed list of ids: TMDB keywords, genres,
// languages, studios or people are looked up by name on the device, and the
// best-known matching titles make up the collection. Tracking one stores only
// { type: "theme", ref: <theme id> } in the synced log, like any collection.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as MW from './must-watch.js';
import { TOP_THEMES, topItems, about as topAbout } from './top100.js';
import { app, esc, toast, errorText } from './ui.js';
import { matchStudios } from './studios.js';
import { seenGrid, bindGrid, paintGrid, progressLine, personList, major, setCollCache, isSeen } from './browse.js';

// kind: 'movie' (default), 'tv', or 'both' (person themes only).
// n: how many titles make the collection.
// q: discover filters. kw / company / person are names, looked up on TMDB.
//    A keyword must match its name exactly, so a theme never quietly uses a
//    look-alike keyword (like "cult" for "cult film").
// titles: a hand-picked list of [title, year]; only: keep the titles it passes.
// complete: an author theme: every adaptation you could realistically find,
//   films with 100+ TMDB votes and series or mini-series based on their work,
//   leaving out fan shorts, student films and one-off episode credits.
export const THEMES = [
  // Must-watch lists and cult classics (hand-picked, see must-watch.js).
  // No film is in two of these lists.
  { id: 'greats', group: 'Must-watch lists', emoji: '🎖️', name: 'The all-time greats', blurb: 'On nearly every best-ever list', titles: MW.GREATS },
  { id: 'horror-essentials', group: 'Must-watch lists', emoji: '👻', name: 'Horror essentials', titles: MW.HORROR },
  { id: 'scifi-essentials', group: 'Must-watch lists', emoji: '🪐', name: 'Sci-fi essentials', titles: MW.SCIFI },
  { id: 'cult-horror', group: 'Cult classics', emoji: '🩸', name: 'Cult horror', blurb: 'Splatter, creatures and midnight scares', titles: MW.CULT_HORROR },
  { id: 'cult-scifi', group: 'Cult classics', emoji: '🛸', name: 'Cult sci-fi', blurb: 'Strange futures and B-movie gems', titles: MW.CULT_SCIFI },
  { id: 'cult-comedy', group: 'Cult classics', emoji: '🤪', name: 'Cult comedy', blurb: 'Endlessly quoted', titles: MW.CULT_COMEDY },
  { id: 'cult-action', group: 'Cult classics', emoji: '💥', name: 'Cult action and crime', blurb: 'Car chases, shootouts and outlaws', titles: MW.CULT_ACTION },
  { id: 'cult-fantasy', group: 'Cult classics', emoji: '🐉', name: 'Cult fantasy and adventure', blurb: 'The ones that raised a generation', titles: MW.CULT_FANTASY },
  { id: 'cult-asia', group: 'Cult classics', emoji: '🌸', name: 'Cult anime and Asian cinema', blurb: 'From Akira to Battle Royale', titles: MW.CULT_ASIA },
  { id: 'midnight', group: 'Cult classics', emoji: '🕯️', name: 'Midnight movies', blurb: "Surreal, shocking, so bad it's good", titles: MW.MIDNIGHT },

  // Page to screen
  { id: 'stephen-king', group: 'Page to screen', emoji: '🎈', name: 'Stephen King adaptations', blurb: 'Films, series and mini-series', kind: 'both', complete: true, person: { name: 'Stephen King', role: 'writing' } },
  { id: 'philip-k-dick', group: 'Page to screen', emoji: '🤖', name: 'Philip K. Dick adaptations', kind: 'both', complete: true, person: { name: 'Philip K. Dick', role: 'writing' } },
  { id: 'agatha-christie', group: 'Page to screen', emoji: '🕵️', name: 'Agatha Christie mysteries', kind: 'both', complete: true, person: { name: 'Agatha Christie', role: 'writing' } },
  { id: 'roald-dahl', group: 'Page to screen', emoji: '🍫', name: 'Roald Dahl adaptations', kind: 'both', complete: true, person: { name: 'Roald Dahl', role: 'writing' } },
  { id: 'michael-crichton', group: 'Page to screen', emoji: '🦖', name: 'Michael Crichton adaptations', kind: 'both', complete: true, person: { name: 'Michael Crichton', role: 'writing' } },
  { id: 'jane-austen', group: 'Page to screen', emoji: '💌', name: 'Jane Austen adaptations', kind: 'both', complete: true, person: { name: 'Jane Austen', role: 'writing' } },
  { id: 'comics', group: 'Page to screen', emoji: '💬', name: 'Comic book movies', q: { kw: ['based on comic'] }, n: 50 },
  { id: 'manga', group: 'Page to screen', emoji: '📚', name: 'Manga to movie', q: { kw: ['based on manga'] } },
  { id: 'video-games', group: 'Page to screen', emoji: '🎮', name: 'Video game movies', q: { kw: ['based on video game'] }, n: 25 },
  { id: 'true-story', group: 'Page to screen', emoji: '📰', name: 'Based on a true story', q: { kw: ['based on true story'] }, n: 50 },

  // Themes
  { id: 'superheroes', group: 'Themes', emoji: '🦸', name: 'Superheroes', q: { kw: ['superhero'] }, n: 60 },
  { id: 'time-travel', group: 'Themes', emoji: '⏳', name: 'Time travel', q: { kw: ['time travel'] } },
  { id: 'time-loops', group: 'Themes', emoji: '🔁', name: 'Time loops', q: { kw: ['time loop'] }, n: 20 },
  { id: 'zombies', group: 'Themes', emoji: '🧟', name: 'Zombies', q: { kw: ['zombie'] } },
  { id: 'vampires', group: 'Themes', emoji: '🧛', name: 'Vampires', q: { kw: ['vampire'] } },
  { id: 'heists', group: 'Themes', emoji: '💰', name: 'Heists', q: { kw: ['heist'] } },
  { id: 'dystopias', group: 'Themes', emoji: '🏙️', name: 'Dystopias', q: { kw: ['dystopia'] } },
  { id: 'cyberpunk', group: 'Themes', emoji: '🌆', name: 'Cyberpunk', q: { kw: ['cyberpunk'] }, n: 25 },
  { id: 'robots-ai', group: 'Themes', emoji: '🦾', name: 'Robots and AI', q: { kw: ['artificial intelligence (a.i.)', 'robot'] } },
  { id: 'space', group: 'Themes', emoji: '🚀', name: 'Lost in space', q: { kw: ['space travel', 'outer space'], genre: 878 } },
  { id: 'alien-invasion', group: 'Themes', emoji: '👽', name: 'Alien invasion', q: { kw: ['alien invasion'] } },
  { id: 'kaiju', group: 'Themes', emoji: '🦖', name: 'Kaiju and giant monsters', q: { kw: ['kaiju', 'giant monster'] } },
  { id: 'dinosaurs', group: 'Themes', emoji: '🦕', name: 'Dinosaurs', q: { kw: ['dinosaur'] }, n: 20 },
  { id: 'martial-arts', group: 'Themes', emoji: '🥋', name: 'Martial arts', q: { kw: ['martial arts'] } },
  { id: 'samurai', group: 'Themes', emoji: '⚔️', name: 'Samurai', q: { kw: ['samurai'] }, n: 25 },
  { id: 'spies', group: 'Themes', emoji: '🕶️', name: 'Spies', q: { kw: ['spy'] } },
  { id: 'serial-killers', group: 'Themes', emoji: '🔪', name: 'Serial killers', q: { kw: ['serial killer'] } },
  { id: 'slashers', group: 'Themes', emoji: '🎃', name: 'Slashers', q: { kw: ['slasher'] } },
  { id: 'found-footage', group: 'Themes', emoji: '📹', name: 'Found footage', q: { kw: ['found footage'] }, n: 25 },
  { id: 'haunted-houses', group: 'Themes', emoji: '🏚️', name: 'Haunted houses', q: { kw: ['haunted house'] } },
  { id: 'survival', group: 'Themes', emoji: '🏔️', name: 'Survival', q: { kw: ['survival'] } },
  { id: 'post-apocalypse', group: 'Themes', emoji: '☢️', name: 'After the apocalypse', q: { kw: ['post-apocalyptic future'] } },
  { id: 'twists', group: 'Themes', emoji: '🌀', name: 'Mind-benders', q: { kw: ['twist ending'] } },
  { id: 'neo-noir', group: 'Themes', emoji: '🌃', name: 'Neo-noir', q: { kw: ['neo-noir'] } },
  { id: 'road-trips', group: 'Themes', emoji: '🚗', name: 'Road trips', q: { kw: ['road trip'] } },
  { id: 'coming-of-age', group: 'Themes', emoji: '🎒', name: 'Coming of age', q: { kw: ['coming of age'] } },
  { id: 'underdogs', group: 'Themes', emoji: '🥊', name: 'Sports underdogs', q: { kw: ['underdog'], genre: 18 } },
  { id: 'christmas', group: 'Themes', emoji: '🎄', name: 'Christmas movies', q: { kw: ['christmas'] } },
  { id: 'musicals', group: 'Themes', emoji: '🎤', name: 'Musicals', q: { kw: ['musical'] } },

  // Studios and directors
  { id: 'ghibli', group: 'Studios and directors', emoji: '🌳', name: 'Studio Ghibli', q: { company: 'Studio Ghibli', minVotes: 20 }, n: 25 },
  { id: 'pixar', group: 'Studios and directors', emoji: '💡', name: 'Pixar', q: { company: 'Pixar', minVotes: 200 } },
  { id: 'a24', group: 'Studios and directors', emoji: '🔺', name: 'A24', q: { company: 'A24' }, n: 40 },
  { id: 'marvel-studios', group: 'Studios and directors', emoji: '🛡️', name: 'Marvel Studios', q: { company: 'Marvel Studios', minVotes: 300 }, n: 40 },
  { id: 'nolan', group: 'Studios and directors', emoji: '🧠', name: 'Christopher Nolan', person: { name: 'Christopher Nolan', role: 'directing' } },
  { id: 'tarantino', group: 'Studios and directors', emoji: '🩸', name: 'Quentin Tarantino', person: { name: 'Quentin Tarantino', role: 'directing' } },
  { id: 'kubrick', group: 'Studios and directors', emoji: '🎩', name: 'Stanley Kubrick', person: { name: 'Stanley Kubrick', role: 'directing' } },
  { id: 'hitchcock', group: 'Studios and directors', emoji: '🐦', name: 'Alfred Hitchcock', person: { name: 'Alfred Hitchcock', role: 'directing' } },
  { id: 'spielberg', group: 'Studios and directors', emoji: '🦈', name: 'Steven Spielberg', person: { name: 'Steven Spielberg', role: 'directing' } },
  { id: 'villeneuve', group: 'Studios and directors', emoji: '🏜️', name: 'Denis Villeneuve', person: { name: 'Denis Villeneuve', role: 'directing' } },
  { id: 'wes-anderson', group: 'Studios and directors', emoji: '🏨', name: 'Wes Anderson', person: { name: 'Wes Anderson', role: 'directing' } },
  { id: 'fincher', group: 'Studios and directors', emoji: '🧩', name: 'David Fincher', person: { name: 'David Fincher', role: 'directing' } },
  { id: 'miyazaki', group: 'Studios and directors', emoji: '✈️', name: 'Hayao Miyazaki', person: { name: 'Hayao Miyazaki', role: 'directing' } },
  { id: 'kurosawa', group: 'Studios and directors', emoji: '🏯', name: 'Akira Kurosawa', person: { name: 'Akira Kurosawa', role: 'directing' } },
  { id: 'bong', group: 'Studios and directors', emoji: '🪨', name: 'Bong Joon-ho', person: { name: 'Bong Joon-ho', role: 'directing' } },
  { id: 'park-chan-wook', group: 'Studios and directors', emoji: '🔨', name: 'Park Chan-wook', person: { name: 'Park Chan-wook', role: 'directing' } },

  // Anime and Asia
  { id: 'anime-series', group: 'Anime and Asia', emoji: '🍥', name: 'Essential anime series', kind: 'tv', q: { genre: 16, lang: 'ja', minVotes: 300 }, n: 50 },
  { id: 'anime-films', group: 'Anime and Asia', emoji: '🎏', name: 'Essential anime films', q: { genre: 16, lang: 'ja' }, n: 40 },
  { id: 'shonen', group: 'Anime and Asia', emoji: '🔥', name: 'Shōnen battles', kind: 'tv', q: { kw: ['shounen'], genre: 16, minVotes: 100 } },
  { id: 'isekai', group: 'Anime and Asia', emoji: '🌀', name: 'Isekai', kind: 'tv', q: { kw: ['isekai'], minVotes: 50 }, n: 25 },
  { id: 'mecha', group: 'Anime and Asia', emoji: '🤖', name: 'Mecha', kind: 'tv', q: { kw: ['mecha'], genre: 16, minVotes: 30 }, n: 25 },
  { id: 'makoto-shinkai', group: 'Anime and Asia', emoji: '☄️', name: 'Makoto Shinkai', person: { name: 'Makoto Shinkai', role: 'directing' } },
  { id: 'satoshi-kon', group: 'Anime and Asia', emoji: '🎭', name: 'Satoshi Kon', person: { name: 'Satoshi Kon', role: 'directing' } },
  { id: 'kdramas', group: 'Anime and Asia', emoji: '🫶', name: 'Essential K-dramas', kind: 'tv', q: { genre: 18, lang: 'ko', minVotes: 100 }, n: 50 },
  { id: 'kdrama-romcom', group: 'Anime and Asia', emoji: '💕', name: 'K-drama rom-coms', kind: 'tv', q: { genre: 35, lang: 'ko', minVotes: 50 } },
  { id: 'k-thrillers', group: 'Anime and Asia', emoji: '🩻', name: 'Korean thrillers', q: { genre: 53, lang: 'ko', minVotes: 100 } },
  { id: 'j-horror', group: 'Anime and Asia', emoji: '📼', name: 'J-horror', q: { genre: 27, lang: 'ja', minVotes: 50 }, n: 25 },
  { id: 'hk-action', group: 'Anime and Asia', emoji: '🐉', name: 'Hong Kong action', q: { genre: 28, lang: 'cn', minVotes: 50 } },
  { id: 'bollywood', group: 'Anime and Asia', emoji: '🪷', name: 'Bollywood hits', q: { lang: 'hi', minVotes: 100 } },

  // Awards and eras
  { id: 'best-picture', group: 'Awards and eras', emoji: '🏆', name: 'Best Picture winners since 1990', titles: [['Dances with Wolves', 1990], ['The Silence of the Lambs', 1991], ['Unforgiven', 1992], ["Schindler's List", 1993], ['Forrest Gump', 1994], ['Braveheart', 1995], ['The English Patient', 1996], ['Titanic', 1997], ['Shakespeare in Love', 1998], ['American Beauty', 1999], ['Gladiator', 2000], ['A Beautiful Mind', 2001], ['Chicago', 2002], ['The Lord of the Rings: The Return of the King', 2003], ['Million Dollar Baby', 2004], ['Crash', 2005], ['The Departed', 2006], ['No Country for Old Men', 2007], ['Slumdog Millionaire', 2008], ['The Hurt Locker', 2009], ["The King's Speech", 2010], ['The Artist', 2011], ['Argo', 2012], ['12 Years a Slave', 2013], ['Birdman', 2014], ['Spotlight', 2015], ['Moonlight', 2016], ['The Shape of Water', 2017], ['Green Book', 2018], ['Parasite', 2019], ['Nomadland', 2020], ['CODA', 2021], ['Everything Everywhere All at Once', 2022], ['Oppenheimer', 2023], ['Anora', 2024]] },
  // Most watched (by number of ratings). The best rated are in the Top 100 lists.
  { id: '70s', group: 'Awards and eras', emoji: '🕺', name: 'Most watched of the 70s', q: { from: '1970-01-01', to: '1979-12-31' }, n: 50 },
  { id: '80s', group: 'Awards and eras', emoji: '📼', name: 'Most watched of the 80s', q: { from: '1980-01-01', to: '1989-12-31' }, n: 50 },
  { id: '90s', group: 'Awards and eras', emoji: '💿', name: 'Most watched of the 90s', q: { from: '1990-01-01', to: '1999-12-31' }, n: 50 },
  { id: 'golden-age', group: 'Awards and eras', emoji: '🎞️', name: 'Golden age classics', q: { to: '1959-12-31', minVotes: 300 }, n: 50 },
  { id: 'norwegian', group: 'Awards and eras', emoji: '🇳🇴', name: 'Norwegian favourites', q: { lang: 'no', minVotes: 30 }, n: 40 },
  { id: 'nordic-noir', group: 'Awards and eras', emoji: '❄️', name: 'Nordic noir', q: { lang: 'no|sv|da|fi|is', genre: '80|53', minVotes: 30 } },
  // Top 100 lists (by genre, country, decade and year) live in top100.js and
  // have their own page, #/top100.
  ...TOP_THEMES,
];

// The themed collections suggested on the Collections tab (not the Top 100s).
export const SUGGESTED = THEMES.filter((t) => !t.top);
export const GROUPS = [...new Set(SUGGESTED.map((t) => t.group))];
export const getTheme = (id) => THEMES.find((t) => t.id === id) || null;
export const themeKind = (t) => t.kind || 'movie';

// ---- Building a theme's title list -----------------------------------------

const today = () => new Date().toISOString().slice(0, 10);
const keyOf = (it) => (it.kind === 'tv' ? db.showKey(it.id) : String(it.id));

// Name lookups are cached on this device, since they never change.
async function lookup(kind, name, fn) {
  const k = `tmdbid2:${kind}:${name.toLowerCase()}`;
  try { const v = localStorage.getItem(k); if (v) return Number(v); } catch {}
  const id = await fn(name);
  if (id) try { localStorage.setItem(k, String(id)); } catch {}
  return id;
}

// A hand-picked title, matched once and remembered on this device.
export async function findTitle(title, year) {
  const k = `title:${title.toLowerCase()}|${year}`;
  try { const v = JSON.parse(localStorage.getItem(k) || 'null'); if (v) return v; } catch {}
  const it = await tmdb.findMovie(title, year);
  if (it) {
    const keep = { kind: 'movie', id: it.id, title: it.title, originalTitle: it.originalTitle, year: it.year, releaseDate: it.releaseDate, posterPath: it.posterPath, originalLanguage: it.originalLanguage, genres: it.genres, genreIds: it.genreIds, votes: it.votes };
    try { localStorage.setItem(k, JSON.stringify(keep)); } catch {}
    return keep;
  }
  return null;
}

async function inBatches(list, size, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(...await Promise.all(list.slice(i, i + size).map(fn)));
  return out;
}

// An adaptation worth listing: a film enough people have rated to be easy to
// find, or a series built on the author's work (not a single episode they wrote).
const SOURCE_JOBS = /novel|short story|book|characters|story|author|creator|idea/i;
function findable(x, kind) {
  if (isSeen(keyOf(x))) return true;
  if (kind === 'movie') return x.votes >= 100;
  return x.votes >= 20 && SOURCE_JOBS.test(x.job || '') && ![10767, 10763, 10764].some((g) => x.genreIds.includes(g));
}

const built = new Map(); // theme id -> items, this session

// Themes were rebuilt (hand-picked lists, exact keywords, complete authors):
// forget member lists counted by the old recipes, once per device.
try {
  if (localStorage.getItem('themesVersion') !== '3') {
    Object.keys(localStorage).filter((k) => k.startsWith('coll:theme:') || k.startsWith('tmdbid:')).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('themesVersion', '3');
  }
} catch {}

export async function themeItems(t) {
  if (built.has(t.id)) return built.get(t.id);
  const kind = themeKind(t);
  const n = t.n || 30;
  let items = [];
  if (t.top) {
    items = await topItems(t);
  } else if (t.person) {
    const id = await lookup('person', t.person.name, tmdb.personId);
    if (!id) throw new Error(`Couldn't find ${t.person.name} on TMDB`);
    const p = await tmdb.person(id);
    for (const k of kind === 'both' ? ['movie', 'tv'] : [kind]) {
      const all = personList(p, t.person.role, k).all.filter((x) => !x.genreIds.includes(99));
      items.push(...(t.complete ? all.filter((x) => findable(x, k)) : major(all)));
    }
    items.sort((a, b) => (a.releaseDate || '').localeCompare(b.releaseDate || ''));
  } else if (t.titles) {
    const found = await inBatches(t.titles, 8, ([title, year]) => findTitle(title, year).catch(() => null));
    items = found.filter(Boolean).filter((x) => !t.only || t.only(x));
  } else {
    const q = t.q || {};
    const opts = { genre: q.genre, lang: q.lang, from: q.from, to: q.to, minVotes: q.minVotes ?? (kind === 'tv' ? 50 : 150) };
    if (q.kw) {
      const ids = (await Promise.all(q.kw.map((k) => lookup('kw', k, tmdb.keywordId)))).filter(Boolean);
      if (!ids.length) throw new Error('TMDB has no matching keyword for this theme');
      opts.keywords = ids.join('|');
    }
    if (q.company) {
      const id = await lookup('company', q.company, tmdb.companyId);
      if (!id) throw new Error(`Couldn't find ${q.company} on TMDB`);
      opts.companies = id;
    }
    const seen = new Set();
    for (let page = 1; page <= 5 && items.length < n; page++) {
      const r = await tmdb.discover(kind, opts, page);
      for (const x of r.results) if (!seen.has(x.id) && (!x.releaseDate || x.releaseDate <= today())) { seen.add(x.id); items.push(x); }
      if (page >= r.totalPages) break;
    }
  }
  const have = new Set();
  items = items.filter((x) => (have.has(keyOf(x)) ? false : have.add(keyOf(x)))).slice(0, t.titles || t.person || t.top ? undefined : n);
  built.set(t.id, items);
  return items;
}

// The member list a tracked theme needs for its progress bar.
export async function themeMembers(t) {
  const items = await themeItems(t);
  return { keys: items.map(keyOf), posterPath: items.find((x) => x.posterPath)?.posterPath || null, name: t.name };
}

// ---- Theme page ----------------------------------------------------------------

export function themeView(view, id) {
  const t = getTheme(id);
  if (!t) { app.innerHTML = '<p class="muted">That collection no longer exists. <a href="#/library/collections">Back to Collections</a></p>'; return; }
  const cid = db.collectionId('theme', t.id);
  const what = themeKind(t) === 'tv' ? 'shows' : themeKind(t) === 'both' ? 'titles' : 'films';
  let items = null, err = null;
  // "Not seen yet" keeps what was unseen when it was picked, so a title you
  // tap Seen on stays put (ticked) instead of jumping out from under you.
  let show = 'all', frozen = null;
  const shown = () => frozen || items;
  const render = () => {
    const head = `<p class="small">${t.top ? '<a href="#/top100">← Top 100 lists</a>' : '<a href="#/library/collections">← Collections</a>'}</p>
      <div class="theme-head"><span class="theme-emoji" aria-hidden="true">${t.emoji}</span><div><h1>${esc(t.name)}</h1>
      <p class="muted small">${esc(t.group)}${t.blurb ? ` · ${esc(t.blurb)}` : ''}${items ? ` · ${items.length} ${what}` : ''}</p></div></div>`;
    if (err) { app.innerHTML = head + errorText(err); return; }
    if (!items) { app.innerHTML = head + (tmdb.hasKey() ? '<p class="muted center">Putting the collection together…</p>' : '<p class="muted">Add your TMDB key in <a href="#/settings">Settings</a> to load this collection.</p>'); return; }
    app.innerHTML = `${head}
      <section class="panel">${progressLine(items, what)}
        <div class="row"><button type="button" class="btn ${db.isTracked(cid) ? 'on' : ''}" id="trackBtn">${db.isTracked(cid) ? '✓ In your collections' : 'Track in Collections'}</button></div></section>
      ${studioLink(t)}
      ${t.top && items.length ? `<div class="filter-row" role="group" aria-label="Show">${[['all', 'All'], ['unseen', 'Not seen yet']].map(([v, l]) => `<button type="button" class="chip ${show === v ? 'sel' : ''}" data-show="${v}" aria-pressed="${show === v}">${l}</button>`).join('')}</div>` : ''}
      ${items.length ? (shown().length ? seenGrid(shown(), { ranked: !!t.top }) : '<p class="muted">You\'ve seen every one of them. 🎉</p>') : '<p class="muted">Nothing found for this one.</p>'}
      <p class="muted small">${t.top ? esc(topAbout(t)) : t.titles ? 'A hand-picked list, matched on TMDB.' : t.person ? (t.complete ? `Films, series and mini-series based on ${esc(t.person.name)}'s work that are well known enough to find. Fan shorts and one-off episode credits are left out.` : `${esc(t.person.name)}'s well-known films on TMDB.`) : 'Picked from TMDB: the best-known titles that match.'} Tap <b>Seen</b> on everything you've watched.</p>`;
    app.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => { show = b.dataset.show; frozen = show === 'unseen' ? items.filter((x) => !isSeen(keyOf(x))) : null; render(); }));
    app.querySelector('#trackBtn').onclick = () => {
      if (db.isTracked(cid)) db.untrack(cid); else { db.track({ type: 'theme', ref: t.id, name: t.name }); toast(`Tracking ${t.name}`); }
    };
  };
  bindGrid(app, () => items || [], view);
  view.refresh = () => {
    if (!items) return;
    const tb = app.querySelector('#trackBtn');
    if (!tb || tb.classList.contains('on') !== db.isTracked(cid)) { render(); return; }
    paintGrid(app, items);
    const prog = app.querySelector('.catch-progress');
    if (prog) prog.outerHTML = progressLine(items, what);
  };
  render();
  if (!tmdb.hasKey()) return;
  themeItems(t).then((x) => {
    if (view.dead) return;
    items = x;
    setCollCache(cid, { keys: x.map(keyOf), posterPath: x.find((i) => i.posterPath)?.posterPath || null, name: t.name });
    render();
  }).catch((e) => { if (!view.dead) { err = e; render(); } });
}

// A studio theme shows its best-known titles; the Studios page has all of them.
function studioLink(t) {
  const s = t.q?.company && matchStudios(t.q.company)[0];
  return s ? `<p class="small"><a href="#/browse?${new URLSearchParams({ k: 'movie', l: 'studio', v: s.id })}">See every ${esc(s.name)} film, not just the best known →</a></p>` : '';
}

// A small card for the suggestions on the Collections tab.
export function themeCard(t, pr) {
  const pct = pr && pr.total ? Math.round((100 * pr.seen) / pr.total) : null;
  const tracked = db.isTracked(db.collectionId('theme', t.id));
  return `<a class="theme-card ${tracked ? 'tracked' : ''}" href="#/theme/${t.id}">
    <span class="theme-emoji" aria-hidden="true">${t.emoji}</span>
    <span class="theme-name">${esc(t.name)}</span>
    <span class="muted small">${pr && pr.total && pr.seen >= pr.total ? `🏁 Complete · ${pr.total}` : `${tracked ? '✓ Tracking' : ''}${tracked && pct != null ? ' · ' : ''}${pct != null ? `${pr.seen}/${pr.total}` : ''}`}</span>
  </a>`;
}
