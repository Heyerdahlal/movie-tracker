// Achievements: badges with bronze, silver, gold, platinum, diamond and legend
// tiers. The early tiers come quickly; Diamond and Legend are meant to take
// years, even with decades of watching already logged.
//
// Everything is worked out from the log on demand, so nothing new is stored
// or synced. Movies marked "seen sometime" count just like dated watches; only
// badges about days, streaks and company need dates, because those facts only
// exist in the diary.
//
// Which tiers this device has already celebrated is kept in localStorage, so
// a newly reached tier gets a toast once.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as stats from './stats.js';
import { completedCollections } from './browse.js';
import { app, esc, toast, plural } from './ui.js';
import * as MW from './must-watch.js';

// Films from the hand-picked lists, matched by title and year (no TMDB needed).
export const normTitle = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function titleSet(...lists) {
  const map = new Map();
  for (const list of lists) for (const [t, y] of list) map.set(normTitle(t), [...(map.get(normTitle(t)) || []), y]);
  return map;
}
export const CULT_SET = titleSet(MW.CULT_HORROR, MW.CULT_SCIFI, MW.CULT_COMEDY, MW.CULT_ACTION, MW.CULT_FANTASY, MW.CULT_ASIA, MW.MIDNIGHT);
export const GREATS_SET = titleSet(MW.GREATS);
export const inSet = (set, m) => [m.title, m.originalTitle].some((t) => (set.get(normTitle(t)) || []).some((y) => Math.abs(y - Number(m.year)) <= 1));

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Legend'];
export const MEDAL = ['🥉', '🥈', '🥇', '💠', '💎', '👑'];

// ---- Facts the badges are counted from ----------------------------------------

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

export const isFresh = (w) => { const r = db.getState().movies[w.movieId]?.releaseDate; return !!(r && w.date && daysBetween(r, w.date) >= -1 && daysBetween(r, w.date) <= 45); };
export const daysAfterRelease = (w) => Math.round(daysBetween(db.getState().movies[w.movieId]?.releaseDate, w.date));

function facts() {
  const s = db.getState();
  const c = db.counts();
  const movieIds = [...db.watchedIds()];
  const movies = movieIds.map((id) => s.movies[id]).filter(Boolean);
  const has = (m, g) => (m.genres || []).includes(g);
  const kw = (m, re) => (m.kw || []).some((k) => re.test(k));

  // Shows with at least one episode seen.
  const shows = [...db.showIds()].map((key) => ({ key, m: s.movies[key], p: db.showProgress(key) })).filter((x) => x.m && x.p.started);
  const anime = (m) => has(m, 'Animation') && m.originalLanguage === 'ja';

  // Views of each movie: "seen sometime" counts as one, then every dated watch.
  const views = new Map();
  for (const id of movieIds) views.set(id, s.library[id]?.seen ? 1 : 0);
  const movieWatches = s.watches.filter((w) => !db.isTv(w.movieId));
  for (const w of movieWatches) views.set(w.movieId, (views.get(w.movieId) || 0) + 1);
  let rewatches = 0, mostViews = 0;
  for (const v of views.values()) { rewatches += Math.max(0, v - 1); mostViews = Math.max(mostViews, v); }

  // Per day and per month counts from the diary.
  // The diary entries behind each day and month are kept for the badge detail pages.
  const filmsPerDay = new Map(), epsPerDay = new Map(), filmsPerMonth = new Map();
  const dayFilms = new Map(), dayEps = new Map(), monthFilms = new Map();
  const push = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  for (const w of s.watches) {
    if (!w.date) continue;
    if (db.isTv(w.movieId)) { epsPerDay.set(w.date, (epsPerDay.get(w.date) || 0) + db.rangeSize(w.eps)); push(dayEps, w.date, w); }
    else { filmsPerDay.set(w.date, (filmsPerDay.get(w.date) || 0) + 1); filmsPerMonth.set(w.date.slice(0, 7), (filmsPerMonth.get(w.date.slice(0, 7)) || 0) + 1); push(dayFilms, w.date, w); push(monthFilms, w.date.slice(0, 7), w); }
  }
  const max = (m) => Math.max(0, ...m.values());

  // Titles finished per calendar year: each film with a dated watch that year
  // (once per year, however often it was seen), plus each season finished that
  // year. A season counts in the year of the latest diary date among its
  // episodes, once every episode of a fully aired season is seen.
  const titlesPerYear = new Map(), yearItems = new Map();
  const bump = (y, item) => { titlesPerYear.set(y, (titlesPerYear.get(y) || 0) + 1); push(yearItems, y, item); };
  const filmYears = new Map(); // "id@year" -> latest date that year
  for (const w of movieWatches) if (w.date) { const k = `${w.movieId}@${w.date.slice(0, 4)}`; if (w.date > (filmYears.get(k) || '')) filmYears.set(k, w.date); }
  for (const [k, d] of filmYears) bump(k.slice(-4), { key: k.slice(0, -5), date: d });
  for (const x of shows) {
    const seen = db.seenEpisodes(x.key);
    const lastDate = new Map(); // season -> latest dated watch
    for (const w of s.watches) if (w.movieId === x.key && w.kind === 'tv' && w.date && w.date > (lastDate.get(Number(w.season)) || '')) lastDate.set(Number(w.season), w.date);
    for (const sn of x.m.seasons || []) {
      const n = sn.n, eps = sn.episodes || 0, d = lastDate.get(n);
      if (!n || !eps || !d || db.airedCount(x.m, n) < eps) continue;
      const set = seen.get(n) || new Set();
      let all = true;
      for (let i = 1; i <= eps && all; i++) all = set.has(i);
      if (all) bump(d.slice(0, 4), { key: x.key, season: n, date: d });
    }
  }
  const streakInfo = stats.streaks(s.watches.map((w) => w.date).filter(Boolean), dayStr(new Date()));
  const streak = streakInfo.best.length;

  // Directors with five or more of their films seen.
  const byDirector = new Map(), directorFilms = new Map();
  for (const m of movies) for (const d of m.directors || []) {
    byDirector.set(d.id ?? d.name, (byDirector.get(d.id ?? d.name) || 0) + 1);
    if (!directorFilms.has(d.id ?? d.name)) directorFilms.set(d.id ?? d.name, { id: d.id, name: d.name, keys: [] });
    directorFilms.get(d.id ?? d.name).keys.push(String(m.id));
  }

  const langs = new Set(), countries = new Set(), decades = new Set();
  for (const m of [...movies, ...shows.map((x) => x.m)]) {
    if (m.originalLanguage) langs.add(m.originalLanguage);
    for (const k of db.countriesOf(m)) countries.add(k);
  }
  for (const m of movies) if (m.year) decades.add(m.year.slice(0, 3));

  const rated = Object.values(s.library).filter((e) => e.rating);
  let animeEps = 0;
  for (const x of shows) if (anime(x.m)) animeEps += x.p.episodesSeen;

  return {
    c, movies, shows, has, kw, anime, rewatches, mostViews, streak, animeEps, maxTitlesYear: max(titlesPerYear),
    // Kept for the badge detail pages (what each badge is counting).
    views, streakInfo, dayFilms, dayEps, monthFilms, yearItems, directorFilms, movieWatches,
    maxFilmsDay: max(filmsPerDay), maxEpsDay: max(epsPerDay), maxFilmsMonth: max(filmsPerMonth),
    cinema: s.watches.filter((w) => w.where === 'cinema').length,
    company: s.watches.filter((w) => (w.with || []).length).length,
    fresh: movieWatches.filter(isFresh).length,
    auteurs: [...byDirector.values()].filter((n) => n >= 5).length,
    langs: langs.size, countries: countries.size, decades: decades.size,
    rated: rated.length, fiveStar: rated.filter((e) => db.score(e.rating) >= 10).length,
    missingKw: movies.filter((m) => m.kw === undefined).length,
    completed: completedCollections().length,
  };
}

// ---- The badges ----------------------------------------------------------------
// tiers: what it takes for each tier, Bronze to Legend. Lifetime counts go
// high on purpose; one-day badges stay within what a person can really do.
// kw: the badge reads TMDB keywords, which older log entries get in the background.

// Badges that count films (and shows) say which ones with film (and show):
// a test for each title. The number on the badge is how many pass, and the
// badge page lists exactly those titles.
const G = (genre) => ({ film: (f, m) => f.has(m, genre) });
const K = (re) => ({ film: (f, m) => f.kw(m, re) });

export const BADGES = [
  // Milestones
  { id: 'films', group: 'Milestones', emoji: '🎬', name: 'Film Buff', what: 'movies seen', tiers: [50, 250, 500, 1000, 2000, 3000], value: (f) => f.c.moviesSeen },
  { id: 'episodes', group: 'Milestones', emoji: '📺', name: 'Binge Machine', what: 'episodes seen', tiers: [250, 1000, 2500, 5000, 10000, 20000], value: (f) => f.c.episodesSeen },
  { id: 'hours', group: 'Milestones', emoji: '⏱️', name: 'Time Well Spent', what: 'hours watched', tiers: [250, 1000, 2500, 5000, 10000, 15000], value: (f) => f.c.hours },
  { id: 'finished', group: 'Milestones', emoji: '🏁', name: 'Finisher', what: 'shows finished', tiers: [5, 25, 50, 100, 200, 350], value: (f) => f.c.showsFinished },
  { id: 'started', group: 'Milestones', emoji: '🍿', name: 'Pilot Season', what: 'shows started', tiers: [10, 50, 100, 200, 350, 500], value: (f) => f.shows.length },
  { id: 'diary', group: 'Milestones', emoji: '📔', name: 'Dear Diary', what: 'diary entries', tiers: [25, 100, 365, 1000, 2500, 5000], value: (f) => f.c.diaryEntries },
  { id: 'rated', group: 'Milestones', emoji: '⭐', name: 'Critic', what: 'titles rated', tiers: [25, 100, 300, 750, 1500, 3000], value: (f) => f.rated },
  { id: 'five-star', group: 'Milestones', emoji: '🌟', name: 'Hall of Fame', what: 'perfect 10 ratings', tiers: [5, 15, 40, 100, 200, 350], value: (f) => f.fiveStar },

  // Genres
  { id: 'superhero', group: 'Genres', emoji: '🦸', name: 'Superhero', what: 'superhero movies', tiers: [10, 25, 50, 100, 150, 200], kw: true, ...K(/superhero/) },
  { id: 'horror', group: 'Genres', emoji: '👻', name: 'Horror Hound', what: 'horror movies', tiers: [10, 50, 100, 250, 500, 800], ...G('Horror') },
  { id: 'scifi', group: 'Genres', emoji: '🛸', name: 'Spaced Out', what: 'sci-fi movies', tiers: [10, 50, 100, 200, 350, 500], ...G('Science Fiction') },
  { id: 'action', group: 'Genres', emoji: '💥', name: 'Action Hero', what: 'action movies', tiers: [25, 100, 250, 500, 800, 1200], ...G('Action') },
  { id: 'comedy', group: 'Genres', emoji: '😂', name: 'Laugh Track', what: 'comedies', tiers: [25, 100, 250, 500, 800, 1200], ...G('Comedy') },
  { id: 'drama', group: 'Genres', emoji: '🎭', name: 'Drama Club', what: 'dramas', tiers: [25, 100, 300, 600, 1000, 1500], ...G('Drama') },
  { id: 'thriller', group: 'Genres', emoji: '😰', name: 'Edge of Your Seat', what: 'thrillers', tiers: [10, 50, 150, 300, 500, 800], ...G('Thriller') },
  { id: 'crime', group: 'Genres', emoji: '🕵️', name: 'Case Closed', what: 'crime and mystery movies', tiers: [10, 50, 150, 300, 500, 800], film: (f, m) => f.has(m, 'Crime') || f.has(m, 'Mystery') },
  { id: 'romance', group: 'Genres', emoji: '💘', name: 'Hopeless Romantic', what: 'romance movies', tiers: [10, 30, 75, 150, 250, 400], ...G('Romance') },
  { id: 'fantasy', group: 'Genres', emoji: '🧙', name: 'Dragon Slayer', what: 'fantasy movies', tiers: [10, 30, 75, 150, 250, 350], ...G('Fantasy') },
  { id: 'animation', group: 'Genres', emoji: '🎨', name: 'Drawn In', what: 'animated movies', tiers: [10, 40, 100, 200, 300, 450], ...G('Animation') },
  { id: 'family', group: 'Genres', emoji: '👨‍👩‍👧', name: 'Family Night', what: 'family movies', tiers: [10, 40, 100, 200, 300, 450], ...G('Family') },
  { id: 'war', group: 'Genres', emoji: '🎖️', name: 'Tour of Duty', what: 'war movies', tiers: [5, 15, 40, 80, 125, 175], ...G('War') },
  { id: 'western', group: 'Genres', emoji: '🤠', name: 'Into the West', what: 'westerns', tiers: [3, 10, 25, 50, 100, 150], ...G('Western') },
  { id: 'history', group: 'Genres', emoji: '📜', name: 'History Buff', what: 'history movies', tiers: [5, 20, 50, 100, 175, 250], ...G('History') },
  { id: 'music', group: 'Genres', emoji: '🎸', name: 'Encore', what: 'music movies', tiers: [5, 15, 40, 80, 125, 175], ...G('Music') },
  { id: 'documentary', group: 'Genres', emoji: '🎙️', name: 'True Story Seeker', what: 'documentaries', tiers: [5, 25, 75, 150, 300, 500], ...G('Documentary') },

  // Themes
  { id: 'zombies', group: 'Themes', emoji: '🧟', name: 'Zombie Survivor', what: 'zombie movies', tiers: [5, 15, 30, 60, 100, 150], kw: true, ...K(/zombie/) },
  { id: 'time-travel', group: 'Themes', emoji: '⏳', name: 'Time Traveller', what: 'time travel movies', tiers: [5, 15, 30, 60, 100, 150], kw: true, ...K(/time travel/) },
  { id: 'cult', group: 'Themes', emoji: '🕯️', name: 'Cult Following', what: 'films from the cult classics lists', tiers: [5, 20, 50, 100, 150, 200], film: (f, m) => inSet(CULT_SET, m) },
  { id: 'greats', group: 'Themes', emoji: '🎖️', name: 'Canon Club', what: 'of the all-time greats', tiers: [10, 25, 50, 75, 100, MW.GREATS.length], film: (f, m) => inSet(GREATS_SET, m) },
  { id: 'vampires', group: 'Themes', emoji: '🧛', name: 'Night Stalker', what: 'vampire movies', tiers: [3, 10, 25, 50, 80, 120], kw: true, ...K(/vampire/) },
  { id: 'heists', group: 'Themes', emoji: '💰', name: 'The Big Score', what: 'heist movies', tiers: [5, 15, 35, 60, 100, 150], kw: true, ...K(/heist/) },
  { id: 'monsters', group: 'Themes', emoji: '🦖', name: 'Creature Feature', what: 'dinosaur and kaiju movies', tiers: [3, 10, 25, 50, 80, 120], kw: true, ...K(/dinosaur|kaiju|giant monster/) },
  { id: 'martial-arts', group: 'Themes', emoji: '🥋', name: 'Black Belt', what: 'martial arts movies', tiers: [5, 20, 50, 100, 175, 250], kw: true, ...K(/martial arts|samurai/) },
  { id: 'dystopia', group: 'Themes', emoji: '🏙️', name: 'Bleak Future', what: 'dystopian movies', tiers: [5, 15, 35, 70, 120, 175], kw: true, ...K(/dystopia/) },
  { id: 'robots', group: 'Themes', emoji: '🦾', name: 'Ghost in the Machine', what: 'robot and AI movies', tiers: [5, 15, 35, 70, 120, 175], kw: true, ...K(/robot|artificial intelligence/) },
  { id: 'christmas', group: 'Themes', emoji: '🎄', name: 'Holiday Spirit', what: 'Christmas movies', tiers: [3, 10, 25, 50, 80, 120], kw: true, ...K(/christmas/) },
  { id: 'books', group: 'Themes', emoji: '📖', name: 'Bookworm', what: 'movies based on a book', tiers: [10, 50, 150, 300, 500, 800], kw: true, ...K(/based on (novel|book)/) },
  { id: 'comics', group: 'Themes', emoji: '💬', name: 'Panel to Screen', what: 'movies based on comics or manga', tiers: [10, 40, 100, 200, 300, 400], kw: true, ...K(/based on (comic|manga)/) },
  { id: 'true-story', group: 'Themes', emoji: '📰', name: 'Based on Real Events', what: 'true story movies', tiers: [10, 40, 100, 200, 350, 500], kw: true, ...K(/based on true story/) },
  { id: 'king', group: 'Themes', emoji: '🎈', name: 'King of Horror', what: 'Stephen King adaptations', tiers: [3, 10, 20, 35, 50, 65], film: (f, m) => (m.writers || []).some((p) => /^Stephen King$/.test(p.name)) },
  { id: 'ghibli', group: 'Themes', emoji: '🌳', name: 'Spirited Away', what: 'Studio Ghibli films', tiers: [3, 6, 10, 15, 20, 24], film: (f, m) => (m.companies || []).some((n) => /Studio Ghibli/i.test(n)) },
  { id: 'pixar', group: 'Themes', emoji: '💡', name: 'To Infinity', what: 'Pixar films', tiers: [5, 10, 15, 20, 25, 29], film: (f, m) => (m.companies || []).some((n) => /^Pixar/i.test(n)) },

  // Around the world
  { id: 'anime', group: 'Around the world', emoji: '🍥', name: 'Otaku', what: 'anime films and series', tiers: [10, 50, 100, 250, 400, 600], film: (f, m) => f.anime(m), show: (f, m) => f.anime(m) },
  { id: 'anime-eps', group: 'Around the world', emoji: '🍜', name: 'Filler Survivor', what: 'anime episodes', tiers: [250, 1000, 2500, 5000, 8000, 12000], value: (f) => f.animeEps },
  { id: 'kdrama', group: 'Around the world', emoji: '🫶', name: 'Hallyu Wave', what: 'K-dramas started', tiers: [5, 20, 50, 100, 175, 250], show: (f, m) => m.originalLanguage === 'ko' },
  { id: 'korean-film', group: 'Around the world', emoji: '🇰🇷', name: 'K-Cinema', what: 'Korean films', tiers: [5, 15, 40, 80, 125, 200], film: (f, m) => m.originalLanguage === 'ko' },
  { id: 'subtitles', group: 'Around the world', emoji: '🔤', name: 'Subtitles On', what: 'films not in English', tiers: [25, 100, 250, 500, 800, 1200], film: (f, m) => !!m.originalLanguage && m.originalLanguage !== 'en' },
  { id: 'languages', group: 'Around the world', emoji: '🗣️', name: 'Polyglot', what: 'languages watched in', tiers: [5, 10, 20, 30, 40, 50], value: (f) => f.langs },
  { id: 'countries', group: 'Around the world', emoji: '🌍', name: 'Globetrotter', what: 'countries watched from', tiers: [10, 25, 45, 70, 100, 130], value: (f) => f.countries },
  { id: 'norwegian', group: 'Around the world', emoji: '🇳🇴', name: 'Hjemme', what: 'Norwegian films and shows', tiers: [5, 15, 40, 80, 125, 200], film: (f, m) => ['no', 'nb'].includes(m.originalLanguage), show: (f, m) => ['no', 'nb'].includes(m.originalLanguage) },

  // Eras and lengths
  { id: 'decades', group: 'Eras and lengths', emoji: '🕰️', name: 'Through the Decades', what: 'decades covered', tiers: [4, 6, 8, 10, 11, 12], value: (f) => f.decades },
  { id: 'classics', group: 'Eras and lengths', emoji: '🎞️', name: 'Golden Oldies', what: 'films from before 1970', tiers: [10, 50, 100, 250, 400, 600], film: (f, m) => !!m.year && m.year < '1970' },
  { id: 'silent', group: 'Eras and lengths', emoji: '🤐', name: 'Silent Treatment', what: 'films from before 1930', tiers: [1, 5, 15, 30, 50, 80], film: (f, m) => !!m.year && m.year < '1930' },
  { id: 'epics', group: 'Eras and lengths', emoji: '🏔️', name: 'Epic Endurance', what: 'films of 2½ hours or more', tiers: [10, 40, 100, 200, 300, 450], film: (f, m) => m.runtime >= 150 },
  { id: 'shorts', group: 'Eras and lengths', emoji: '⚡', name: 'Short and Sweet', what: 'films under 90 minutes', tiers: [25, 100, 250, 500, 800, 1200], film: (f, m) => !!m.runtime && m.runtime < 90 },
  { id: 'long-haul', group: 'Eras and lengths', emoji: '🚂', name: 'Long Haul', what: 'shows with 100+ episodes seen', tiers: [1, 3, 6, 12, 20, 30], value: (f) => f.shows.filter((x) => x.p.episodesSeen >= 100).length },

  // Habits (these need dated watches)
  { id: 'streak', group: 'Habits', emoji: '🔥', name: 'On a Roll', what: 'days in a row with a watch', tiers: [3, 7, 30, 90, 180, 365], dated: true, value: (f) => f.streak },
  { id: 'marathon', group: 'Habits', emoji: '🏃', name: 'Movie Marathon', what: 'films in one day', tiers: [2, 3, 4, 5, 6, 7], dated: true, value: (f) => f.maxFilmsDay },
  { id: 'binge', group: 'Habits', emoji: '🛋️', name: 'Just One More', what: 'episodes in one day', tiers: [3, 5, 8, 12, 16, 20], dated: true, value: (f) => f.maxEpsDay },
  { id: 'month', group: 'Habits', emoji: '📅', name: 'Big Month', what: 'films in one month', tiers: [5, 10, 15, 20, 30, 45], dated: true, value: (f) => f.maxFilmsMonth },
  { id: 'year-titles', group: 'Habits', emoji: '🗓️', name: 'Full Calendar', what: 'films and seasons finished in one year (best year)', tiers: [25, 50, 100, 175, 250, 365], dated: true, value: (f) => f.maxTitlesYear },
  { id: 'cinema', group: 'Habits', emoji: '🎟️', name: 'Big Screen', what: 'cinema trips', tiers: [5, 25, 75, 150, 300, 500], dated: true, value: (f) => f.cinema },
  { id: 'fresh', group: 'Habits', emoji: '🆕', name: 'Opening Week', what: 'films watched within 45 days of release', tiers: [3, 10, 25, 50, 100, 200], dated: true, value: (f) => f.fresh },
  { id: 'company', group: 'Habits', emoji: '👯', name: 'Watch Party', what: 'watches with someone', tiers: [5, 25, 75, 150, 300, 500], dated: true, value: (f) => f.company },
  { id: 'rewatch', group: 'Habits', emoji: '🔁', name: 'Again!', what: 'rewatches', tiers: [10, 50, 150, 300, 500, 800], value: (f) => f.rewatches },
  { id: 'comfort', group: 'Habits', emoji: '🧸', name: 'Comfort Film', what: 'views of your most-watched film', tiers: [3, 5, 10, 15, 25, 50], value: (f) => f.mostViews },

  // Collecting
  { id: 'completionist', group: 'Collecting', emoji: '🏆', name: 'Completionist', what: 'collections completed', tiers: [1, 5, 15, 30, 50, 80], value: (f) => f.completed },
  { id: 'hearts', group: 'Collecting', emoji: '💗', name: 'Close to My Heart', what: 'films and shows marked as a favourite', tiers: [5, 10, 25, 50, 100, 200], value: (f) => f.c.favourites || 0 },
  { id: 'auteur', group: 'Collecting', emoji: '🎬', name: 'Auteur Hunter', what: 'directors with 5+ films seen', tiers: [1, 5, 15, 30, 50, 75], value: (f) => f.auteurs },
];

export const GROUPS = [...new Set(BADGES.map((b) => b.group))];

// tier: -1 for none yet, else the index into TIERS.
export const filmsFor = (b, f) => (b.film ? f.movies.filter((m) => b.film(f, m)) : []);
export const showsFor = (b, f) => (b.show ? f.shows.filter((x) => b.show(f, x.m)) : []);
const valueOf = (b, f) => (b.value ? b.value(f) : filmsFor(b, f).length + showsFor(b, f).length);

function score(b, f) {
  const value = valueOf(b, f) || 0;
  let tier = -1;
  b.tiers.forEach((t, i) => { if (value >= t) tier = i; });
  const next = b.tiers[tier + 1] ?? null;
  const prev = tier >= 0 ? b.tiers[tier] : 0;
  return { ...b, value, tier, next, pct: next == null ? 1 : Math.max(0, Math.min(1, (value - prev) / (next - prev))) };
}

let memo = null;
db.onChange(() => { memo = null; });
export function all() {
  if (!memo) { const f = facts(); memo = { list: BADGES.map((b) => score(b, f)), missingKw: f.missingKw, f }; }
  return memo;
}

export function summary() {
  const { list } = all();
  const tiers = list.reduce((n, b) => n + b.tier + 1, 0);
  return { earned: list.filter((b) => b.tier >= 0).length, tiers, maxTiers: list.length * TIERS.length, total: list.length, byTier: TIERS.map((_, i) => list.filter((b) => b.tier === i).length) };
}

export function summaryLine() {
  const s = summary();
  return s.earned ? `${s.earned} of ${s.total} earned` : 'Unlock tiered badges';
}

// ---- Toasts for newly reached tiers -------------------------------------------

const SEEN_KEY = 'badgeTiers';
function seenTiers() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch { return null; } }
function saveTiers(map) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(map)); } catch {} }

let timer;
function checkNew() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const now = Object.fromEntries(all().list.map((b) => [b.id, b.tier]));
    const before = seenTiers();
    // On a Roll was respaced to run up to 365 days (Dec 2026). Reset what this
    // device remembers for it to the new tier, so later tiers still get a toast.
    if (before && !before['streak-365']) { before.streak = now.streak; before['streak-365'] = 1; }
    saveTiers(before ? { ...before, ...Object.fromEntries(Object.entries(now).filter(([k, t]) => t > (before[k] ?? -1))) } : now);
    if (!before) return; // first run on this device: no fanfare for old history
    const up = all().list.filter((b) => b.tier > (before[b.id] ?? -1));
    if (!up.length) return;
    const best = up.sort((a, b) => b.tier - a.tier)[0];
    toast(`${MEDAL[best.tier]} ${TIERS[best.tier]} badge: ${best.name}${up.length > 1 ? ` and ${up.length - 1} more` : ''}!`);
    document.querySelector('[data-nav=badges]')?.setAttribute('data-badge', '★');
  }, 1200);
}
db.onChange(checkNew);
export function start() { checkNew(); }

// ---- Badge page ------------------------------------------------------------------

export function medal(b, cls = '') {
  return `<span class="medal ${cls} ${b.tier >= 0 ? `t${b.tier}` : 'locked'}" aria-hidden="true"><span>${b.emoji}</span></span>`;
}

// link: make the whole card open the badge's page (the couple badges have none).
export function card(b, link = false) {
  const tierName = b.tier >= 0 ? TIERS[b.tier] : 'Locked';
  const nextLine = b.next == null
    ? `<span class="badge-next done">All tiers earned</span>`
    : `<span class="bar"><i style="width:${Math.round(b.pct * 100)}%"></i></span><span class="badge-next">${b.value.toLocaleString()} / ${b.next.toLocaleString()} for ${TIERS[b.tier + 1]} · ${(b.next - b.value).toLocaleString()} to go</span>`;
  return `<li class="badge-card ${b.tier >= 0 ? `t${b.tier}` : 'locked'}${link ? ' pressable' : ''}">
    ${link ? `<a class="badge-hit" href="#/badge/${b.id}" aria-label="${esc(b.name)}: see what counts"></a>` : ''}
    ${medal(b)}
    <div class="badge-body">
      <div class="badge-top"><b>${esc(b.name)}</b><span class="tier-tag">${tierName}</span></div>
      <span class="muted small">${b.value.toLocaleString()} ${esc(b.what)}${b.dated ? ' <span class="dated" title="Counts diary entries with a date">· dated</span>' : ''}</span>
      ${nextLine}
      <span class="pips" aria-label="Tiers: ${b.tiers.join(', ')}">${b.tiers.map((t, i) => `<i class="${i <= b.tier ? `on t${i}` : ''}" title="${TIERS[i]}: ${t.toLocaleString()}">${t.toLocaleString()}</i>`).join('')}</span>
    </div>
  </li>`;
}

let fillRunning = false;
async function fillKeywords(view, onDone) {
  if (fillRunning || !tmdb.hasKey()) return;
  fillRunning = true;
  try {
    const { fillMovies } = await import('./alerts.js');
    for (let i = 0; i < 20 && all().missingKw > 0; i++) { // up to 1,200 films, 60 at a time
      const before = all().missingKw;
      await fillMovies(60);
      if (view.dead) break;
      onDone();
      if (all().missingKw >= before) break; // nothing changed: offline or key trouble
    }
  } finally { fillRunning = false; }
}

let filter = 'all';
export function badgesView(view) {
  document.querySelector('[data-nav=badges]')?.setAttribute('data-badge', '');
  const render = () => {
    const { list, missingKw } = all();
    const s = summary();
    const shown = filter === 'earned' ? list.filter((b) => b.tier >= 0) : filter === 'close' ? list.filter((b) => b.next != null).sort((a, b) => b.pct - a.pct).slice(0, 12) : list;
    const groups = filter === 'close' ? [['Closest to the next tier', shown]] : GROUPS.map((g) => [g, shown.filter((b) => b.group === g)]).filter(([, l]) => l.length);
    app.innerHTML = `<h1>Badges</h1>
      <section class="badge-summary panel">
        <div class="badge-score"><b>${s.tiers}</b><span class="muted small">of ${s.maxTiers} tiers</span></div>
        <div class="badge-counts">${TIERS.map((t, i) => `<span class="medal-count t${i}"><span>${MEDAL[i]}</span><b>${s.byTier.slice(i).reduce((a, b) => a + b, 0)}</b><span class="muted small">${t}</span></span>`).join('')}</div>
        <span class="bar big"><i style="width:${Math.round((100 * s.tiers) / s.maxTiers)}%"></i></span>
        <p class="muted small">${s.earned} of ${s.total} badges unlocked. Everything you've seen counts, with or without a date. Badges marked <i>dated</i> count diary entries only. Press a badge to see which titles count.</p>
      </section>
      ${missingKw && tmdb.hasKey() ? `<p class="muted small" id="kwNote">Checking ${plural(missingKw, 'older film')} for superheroes, zombies and other themes…</p>` : ''}
      <div class="filter-row" role="group" aria-label="Show">
        ${[['all', 'All'], ['close', 'Almost there'], ['earned', 'Earned']].map(([k, l]) => `<button type="button" class="chip ${filter === k ? 'sel' : ''}" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}
      </div>
      ${groups.map(([g, l]) => `<section><h2>${esc(g)} <span class="count">${l.filter((b) => b.tier >= 0).length}/${l.length}</span></h2><ul class="badge-grid">${l.map((b) => card(b, true)).join('')}</ul></section>`).join('') || '<p class="muted">No badges yet. Mark a few films as seen and they start rolling in.</p>'}`;
    app.querySelectorAll('[data-filter]').forEach((b) => (b.onclick = () => { filter = b.dataset.filter; render(); }));
  };
  let pending;
  view.refresh = () => { clearTimeout(pending); pending = setTimeout(() => { if (!view.dead) render(); }, 300); };
  render();
  if (all().missingKw) fillKeywords(view, view.refresh);
}
