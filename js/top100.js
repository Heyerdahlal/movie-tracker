// Top 100 lists: the best-rated films and shows per genre, country, decade
// and year, in the spirit of IMDb's top lists.
//
// IMDb has no open data feed, so these are built from TMDB's user ratings
// (the same database the rest of the app uses), ranked with the weighted
// formula IMDb uses for its Top 250:
//
//   score = (v / (v + m)) * R + (m / (v + m)) * C
//
// R is the title's average rating, v its number of votes, m the vote floor for
// the list (a title needs at least m votes to be in it) and C a typical TMDB
// rating. A film with a 9.0 from a few hundred fans doesn't jump ahead of a
// 8.5 from fifty thousand people.
//
// Like the themed collections, each list is a recipe, so it stays current as
// new films come out and ratings move. Tracking one stores only
// { type: "theme", ref: <list id> } in the synced log.

import * as tmdb from './tmdb.js';

const C = 6.5; // a typical rating for a well-known title on TMDB
const NOW = new Date().getFullYear();

// Not what people mean by "best action film": concert recordings, TV films,
// documentaries (they get a list of their own) and stand-up specials.
const SKIP_MOVIE = '99,10770,10402';
const SKIP_TV = '10763,10764,10767'; // news, reality, talk shows
const STANDUP = 'stand-up comedy';

const G = (id, emoji, name, genre, m, extra = {}) => ({ id: `top-${id}`, group: 'Film genres', emoji, name: `Top 100 ${name}`, top: { genre, m, ...extra } });
const S = (id, emoji, name, extra) => ({ id: `top-tv-${id}`, group: 'Shows', emoji, name: `Top 100 ${name}`, kind: 'tv', top: { m: 300, ...extra } });
const W = (id, emoji, name, extra, kind) => ({ id: `top-${id}`, group: 'World and anime', emoji, name: `Top 100 ${name}`, ...(kind ? { kind } : {}), top: extra });

export const GENRES = [
  G('action', '💥', 'action films', 28, 1000),
  G('adventure', '🗺️', 'adventure films', 12, 1000),
  G('animated', '🎨', 'animated films', 16, 500),
  G('comedy', '😂', 'comedies', 35, 1000),
  G('crime', '🕵️', 'crime films', 80, 1000),
  G('drama', '🎭', 'dramas', 18, 1500),
  G('family', '👨‍👩‍👧', 'family films', 10751, 800),
  G('fantasy', '🧙', 'fantasy films', 14, 1000),
  G('history', '🏛️', 'historical films', 36, 500),
  G('horror', '👻', 'horror films', 27, 800),
  G('mystery', '🔎', 'mysteries', 9648, 800),
  G('romance', '💘', 'romance films', 10749, 800),
  G('scifi', '🪐', 'sci-fi films', 878, 1000),
  G('thriller', '😱', 'thrillers', 53, 1000),
  G('war', '🪖', 'war films', 10752, 400),
  G('western', '🤠', 'westerns', 37, 250),
  G('music', '🎸', 'music films and musicals', 10402, 300, { keepMusic: true }),
  G('documentary', '📽️', 'documentaries', 99, 150, { keepDocs: true }),
];

export const SHOWS = [
  S('drama', '🎭', 'drama series', { genre: 18 }),
  S('comedy', '😂', 'comedy series', { genre: 35 }),
  S('crime', '🕵️', 'crime series', { genre: 80 }),
  S('scifi', '🪐', 'sci-fi and fantasy series', { genre: 10765 }),
  S('action', '💥', 'action and adventure series', { genre: 10759 }),
  S('mystery', '🔎', 'mystery series', { genre: 9648 }),
  S('animated', '🎨', 'animated series', { genre: 16 }),
  S('war', '🪖', 'war and politics series', { genre: 10768, m: 100 }),
  S('documentary', '📽️', 'documentary series', { genre: 99, m: 50, keepDocs: true }),
  S('kids', '🧸', 'kids and family series', { genre: '10762|10751', m: 100 }),
  S('british', '🇬🇧', 'British series', { origin: 'GB', m: 150 }),
  S('nordic', '❄️', 'Nordic series', { lang: 'no|sv|da|fi|is', m: 30 }),
];

export const WORLD = [
  W('anime-series', '🍥', 'anime series', { genre: 16, lang: 'ja', m: 200 }, 'tv'),
  W('anime-films', '🎏', 'anime films', { genre: 16, lang: 'ja', m: 150 }),
  W('kdramas', '🫶', 'K-dramas', { lang: 'ko', m: 50, notGenre: 16 }, 'tv'),
  W('korean-films', '🇰🇷', 'Korean films', { lang: 'ko', m: 100, notGenre: 16 }),
  W('japanese-films', '🇯🇵', 'Japanese live-action films', { lang: 'ja', m: 150, notGenre: 16 }),
  W('jdramas', '🌸', 'Japanese live-action series', { lang: 'ja', m: 20, notGenre: 16 }, 'tv'),
  W('cdramas', '🏮', 'Chinese-language series', { lang: 'zh|cn', m: 30, notGenre: 16 }, 'tv'),
  W('chinese-films', '🐉', 'Chinese-language films', { lang: 'zh|cn', m: 100 }),
  W('indian-films', '🪷', 'Indian films', { lang: 'hi|ta|te|ml|kn|bn', m: 80 }),
  W('french-films', '🥐', 'French films', { lang: 'fr', m: 300 }),
  W('italian-films', '🍝', 'Italian films', { lang: 'it', m: 200 }),
  W('spanish-films', '💃', 'Spanish-language films', { lang: 'es', m: 200 }),
  W('german-films', '🥨', 'German-language films', { lang: 'de', m: 200 }),
  W('nordic-films', '❄️', 'Nordic films', { lang: 'no|sv|da|fi|is', m: 100 }),
  W('norwegian-films', '🇳🇴', 'Norwegian films', { lang: 'no|nb|nn', m: 25 }),
  W('foreign-films', '🌍', 'films not in English', { lang: 'ja|ko|fr|it|es|de|zh|cn|hi|ta|te|ml|sv|da|no|fi|is|ru|pt|fa|tr|pl|nl|th|ar|he|el|cs|hu|ro|id|tl|vi|uk|bn', m: 1000 }),
];

// A decade's floor grows with how many people rate films from then on TMDB.
const DECADE_FLOOR = { 1920: 100, 1930: 150, 1940: 200, 1950: 250, 1960: 300, 1970: 400, 1980: 600, 1990: 800, 2000: 1000, 2010: 1000, 2020: 500 };
export const DECADES = Object.entries(DECADE_FLOOR).map(([d, m]) => ({
  id: `top-${d}s`, group: 'Decades', emoji: '📅', name: `Top 100 films of the ${d}s`, decade: Number(d),
  top: { from: `${d}-01-01`, to: `${Number(d) + 9}-12-31`, m },
}));

const yearFloor = (y) => (y >= NOW ? 50 : y >= NOW - 1 ? 150 : y < 1960 ? 80 : y < 1980 ? 150 : y < 1995 ? 300 : 500);
export const FIRST_YEAR = 1950;
export const YEARS = [];
for (let y = NOW; y >= FIRST_YEAR; y--) {
  YEARS.push({ id: `top-y${y}`, group: 'Years', emoji: '🗓️', name: `Top 100 films of ${y}${y === NOW ? ' so far' : ''}`, short: String(y), year: y, top: { year: y, m: yearFloor(y) } });
}

export const TOP_THEMES = [...GENRES, ...SHOWS, ...WORLD, ...DECADES, ...YEARS];
export const TOP_GROUPS = ['Film genres', 'Shows', 'World and anime', 'Decades', 'Years'];
export const isTop = (t) => !!t?.top;

// ---- Building a list -------------------------------------------------------------

let standupId;
async function standup() {
  if (standupId !== undefined) return standupId;
  const k = `tmdbid2:kw:${STANDUP}`;
  try { const v = localStorage.getItem(k); if (v) return (standupId = Number(v)); } catch {}
  try { standupId = await tmdb.keywordId(STANDUP); } catch { standupId = null; }
  if (standupId) try { localStorage.setItem(k, String(standupId)); } catch {}
  return standupId;
}

export const weighted = (it, m) => (it.votes / (it.votes + m)) * it.voteAvg + (m / (it.votes + m)) * C;

const PAGES = 7; // 140 best-rated candidates, re-ranked by the weighted score

export async function topItems(t) {
  const kind = t.kind || 'movie';
  const q = t.top;
  const skip = new Set((kind === 'tv' ? SKIP_TV : SKIP_MOVIE).split(','));
  if (q.keepDocs) skip.delete('99');
  if (q.keepMusic) skip.delete('10402');
  if (q.notGenre) skip.add(String(q.notGenre));
  const opts = {
    sort: 'vote_average.desc', minVotes: q.m, genre: q.genre, lang: q.lang, origin: q.origin,
    year: q.year, from: q.from, to: q.to, withoutGenres: [...skip].join(','),
    runtimeMin: kind === 'movie' ? 60 : undefined, // features, not shorts
  };
  if (kind === 'movie' && q.genre === 35) opts.withoutKeywords = await standup() || undefined;
  const first = await tmdb.discover(kind, opts, 1);
  const rest = await Promise.all(Array.from({ length: Math.min(PAGES, first.totalPages) - 1 }, (_, i) => tmdb.discover(kind, opts, i + 2).catch(() => ({ results: [] }))));
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  const pool = [];
  for (const r of [first, ...rest]) for (const x of r.results) {
    if (seen.has(x.id) || (x.releaseDate && x.releaseDate > today)) continue;
    seen.add(x.id);
    pool.push(x);
  }
  return pool
    .map((x) => ({ ...x, score: weighted(x, q.m) }))
    .sort((a, b) => b.score - a.score || b.votes - a.votes)
    .slice(0, 100)
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

// What the list is based on, in plain words, for the bottom of its page.
export function about(t) {
  const q = t.top;
  return `Ranked by TMDB user ratings, weighted the way IMDb ranks its Top 250, so a title needs plenty of votes to rank high. Only titles with at least ${q.m.toLocaleString()} votes count${(t.kind || 'movie') === 'movie' ? ', and only feature-length films' : ''}${q.keepDocs ? '' : '. Documentaries, concert films and TV films have lists of their own or are left out'}. The list follows the ratings, so it can shift a little over time.`;
}
