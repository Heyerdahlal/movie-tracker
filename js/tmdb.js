// Thin TMDB client. The key is entered once in Settings and kept on this
// device (localStorage). When sync is on, sync.js also saves it next to your
// log in your private storage repository, so other devices get it without
// pasting. It accepts either the v3 "API Key" or the longer v4
// "API Read Access Token".

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const KEY_STORAGE = 'tmdbKey';
const KEY_AT = 'tmdbKeyAt'; // when the key was last saved or removed, so the newest one wins across devices

export function getKey() { try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; } }
export function getKeyAt() { try { return localStorage.getItem(KEY_AT) || ''; } catch { return ''; } }
function store(k, at) {
  try {
    k ? localStorage.setItem(KEY_STORAGE, k) : localStorage.removeItem(KEY_STORAGE);
    at ? localStorage.setItem(KEY_AT, at) : localStorage.removeItem(KEY_AT);
  } catch {}
}
// Saved by you in Settings.
export function setKey(k) { store((k || '').trim(), new Date().toISOString()); }
// Arrived from another device through sync.
export function setKeyFromSync(k, at) { store((k || '').trim(), at || ''); }
// Date a key that was saved before it synced, without changing the key.
export function stampKey(at) { if (!getKeyAt()) store(getKey(), at); }
export function hasKey() { return !!getKey(); }

export function img(path, size = 'w342') { return path ? `${IMG}/${size}${path}` : ''; }

async function get(path, params = {}) {
  const key = getKey();
  if (!key) throw new Error('NO_KEY');
  const url = new URL(API + path);
  const headers = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers });
  if (res.status === 401) throw new Error('BAD_KEY');
  if (!res.ok) throw new Error(`TMDB error ${res.status}`);
  return res.json();
}

// Movies and shows together. TMDB matches original, translated and
// alternative titles, so "Sousou no Frieren", "葬送のフリーレン" and
// "Frieren" all find the same anime.
export async function searchAll(query, page = 1) {
  const data = await get('/search/multi', { query, page, include_adult: 'false' });
  return {
    page: data.page,
    totalPages: data.total_pages,
    results: (data.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv' || r.media_type === 'person').map((m) => (m.media_type === 'person' ? personResult(m) : m.media_type === 'tv' ? {
      kind: 'tv',
      id: m.id,
      title: m.name,
      originalTitle: m.original_name,
      year: (m.first_air_date || '').slice(0, 4),
      posterPath: m.poster_path,
      overview: m.overview,
      originalLanguage: m.original_language,
      popularity: m.popularity,
    } : {
      kind: 'movie',
      id: m.id,
      title: m.title,
      originalTitle: m.original_title,
      year: (m.release_date || '').slice(0, 4),
      posterPath: m.poster_path,
      overview: m.overview,
      originalLanguage: m.original_language,
      popularity: m.popularity,
    })),
  };
}

function personResult(p) {
  return { kind: 'person', id: p.id, title: p.name, profilePath: p.profile_path, department: p.known_for_department || '', knownFor: (p.known_for || []).map((k) => k.title || k.name).filter(Boolean).slice(0, 3), popularity: p.popularity };
}

export async function searchPeople(query, page = 1) {
  const data = await get('/search/person', { query, page, include_adult: 'false' });
  return (data.results || []).map(personResult);
}

export async function searchShows(query, page = 1) {
  const data = await get('/search/tv', { query, page, include_adult: 'false' });
  return (data.results || []).map((m) => ({ kind: 'tv', id: m.id, title: m.name, originalTitle: m.original_name, year: (m.first_air_date || '').slice(0, 4), posterPath: m.poster_path, overview: m.overview, originalLanguage: m.original_language }));
}

export async function search(query, page = 1) {
  const data = await get('/search/movie', { query, page, include_adult: 'false' });
  return {
    page: data.page,
    totalPages: data.total_pages,
    results: (data.results || []).map((m) => ({
      id: m.id,
      title: m.title,
      year: (m.release_date || '').slice(0, 4),
      posterPath: m.poster_path,
      overview: m.overview,
      popularity: m.popularity,
    })),
  };
}

const detailCache = new Map();

// Only the TMDB keywords that badges look at are kept, so the synced log
// stays small. A snapshot without kw is fetched again in the background.
const BADGE_KW = /superhero|zombie|time travel|christmas|based on (novel|book|comic|manga|true story|video game)|heist|vampire|dinosaur|kaiju|giant monster|martial arts|dystopia|serial killer|found footage|slasher|artificial intelligence|robot|samurai|^spy$|musical/;
function badgeKeywords(list) {
  return [...new Set((list || []).map((k) => String(k.name || '').toLowerCase()).filter((n) => BADGE_KW.test(n)))];
}

// The best YouTube trailer: an official English one if there is one, else one
// in the original language, else any trailer, else a teaser.
export function pickTrailer(videos, lang) {
  const yt = (videos || []).filter((v) => v.site === 'YouTube' && v.key);
  const score = (v) => (v.type === 'Trailer' ? 100 : v.type === 'Teaser' ? 50 : 0) + (v.official ? 20 : 0) + (v.iso_639_1 === 'en' ? 10 : v.iso_639_1 === lang ? 8 : 0) + (v.size >= 1080 ? 2 : 0);
  const best = yt.filter((v) => v.type === 'Trailer' || v.type === 'Teaser').sort((a, b) => score(b) - score(a) || (b.published_at || '').localeCompare(a.published_at || ''))[0];
  return best ? { key: best.key, name: best.name || 'Trailer' } : null;
}

const pickCrew = (crew, job) => crew.filter((c) => c.job === job).slice(0, 2).map((c) => ({ id: c.id, name: c.name }));

// Full details, shaped into the snapshot we store with the library.
// Everything version 2 stats need is captured here.
export async function details(id) {
  if (detailCache.has(id)) return detailCache.get(id);
  const m = await get(`/movie/${id}`, { append_to_response: 'credits,keywords,videos', include_video_language: 'en,null,no,ja,ko' });
  const crew = m.credits?.crew || [];
  const snap = {
    id: m.id,
    title: m.title,
    originalTitle: m.original_title,
    year: (m.release_date || '').slice(0, 4),
    releaseDate: m.release_date || null,
    runtime: m.runtime || 0,
    genres: (m.genres || []).map((g) => g.name),
    directors: crew.filter((c) => c.job === 'Director').map((c) => ({ id: c.id, name: c.name })),
    writers: crew.filter((c) => c.department === 'Writing').slice(0, 4).map((c) => ({ id: c.id, name: c.name })),
    crew: { camera: pickCrew(crew, 'Director of Photography'), music: pickCrew(crew, 'Original Music Composer'), editing: pickCrew(crew, 'Editor') },
    cast: (m.credits?.cast || []).slice(0, 12).map((c) => ({ id: c.id, name: c.name, character: c.character, profilePath: c.profile_path })),
    countries: (m.production_countries || []).map((c) => c.iso_3166_1),
    origin: m.origin_country || [],
    originalLanguage: m.original_language,
    overview: m.overview,
    tagline: m.tagline,
    posterPath: m.poster_path,
    backdropPath: m.backdrop_path,
    imdbId: m.imdb_id || null,
    tmdbRating: m.vote_average,
    votes: m.vote_count || 0,
    collection: m.belongs_to_collection ? { id: m.belongs_to_collection.id, name: m.belongs_to_collection.name } : null,
    companies: (m.production_companies || []).slice(0, 5).map((c) => c.name),
    kw: badgeKeywords(m.keywords?.keywords),
    trailer: pickTrailer(m.videos?.results, m.original_language),
    fetchedAt: new Date().toISOString(),
  };
  detailCache.set(id, snap);
  return snap;
}

// ---- TV ---------------------------------------------------------------------

const showCache = new Map();

export async function showDetails(id) {
  id = String(id).replace(/^tv:/, '');
  if (showCache.has(id)) return showCache.get(id);
  const t = await get(`/tv/${id}`, { append_to_response: 'aggregate_credits,external_ids,videos', include_video_language: 'en,null,no,ja,ko' });
  const last = t.last_episode_to_air;
  const next = t.next_episode_to_air;
  const isAnimation = (t.genres || []).some((g) => g.id === 16);
  const avg = (t.episode_run_time || []).filter(Boolean);
  const snap = {
    kind: 'tv',
    id: t.id,
    title: t.name,
    originalTitle: t.original_name,
    year: (t.first_air_date || '').slice(0, 4),
    endYear: t.status === 'Ended' || t.status === 'Canceled' ? (t.last_air_date || '').slice(0, 4) : '',
    firstAirDate: t.first_air_date || null,
    status: t.status || '',
    genres: (t.genres || []).map((g) => g.name),
    creators: (t.created_by || []).map((c) => ({ id: c.id, name: c.name })),
    cast: (t.aggregate_credits?.cast || []).slice(0, 12).map((c) => ({ id: c.id, name: c.name, character: c.roles?.[0]?.character || '', episodes: c.total_episode_count })),
    countries: t.origin_country || [],
    originalLanguage: t.original_language,
    networks: (t.networks || []).slice(0, 3).map((n) => n.name),
    overview: t.overview,
    tagline: t.tagline,
    posterPath: t.poster_path,
    backdropPath: t.backdrop_path,
    imdbId: t.external_ids?.imdb_id || null,
    tmdbRating: t.vote_average,
    votes: t.vote_count || 0,
    companies: (t.production_companies || []).slice(0, 5).map((c) => c.name),
    episodeRuntime: avg.length ? Math.round(avg.reduce((a, b) => a + b, 0) / avg.length) : (last?.runtime || next?.runtime || (isAnimation ? 24 : 45)),
    numberOfSeasons: t.number_of_seasons || 0,
    numberOfEpisodes: t.number_of_episodes || 0,
    seasons: (t.seasons || []).map((s) => ({ n: s.season_number, name: s.name, episodes: s.episode_count || 0, airDate: s.air_date || null, posterPath: s.poster_path })),
    lastAired: last ? { season: last.season_number, episode: last.episode_number, date: last.air_date } : null,
    nextAir: next ? { season: next.season_number, episode: next.episode_number, date: next.air_date } : null,
    trailer: pickTrailer(t.videos?.results, t.original_language),
    fetchedAt: new Date().toISOString(),
  };
  showCache.set(id, snap);
  return snap;
}

const seasonCache = new Map();

export async function season(id, n) {
  id = String(id).replace(/^tv:/, '');
  const k = `${id}/${n}`;
  if (seasonCache.has(k)) return seasonCache.get(k);
  const s = await get(`/tv/${id}/season/${n}`);
  const eps = (s.episodes || []).map((e) => ({ n: e.episode_number, name: e.name, airDate: e.air_date || null, runtime: e.runtime || 0, vote: e.vote_average || 0, votes: e.vote_count || 0 }));
  const rts = eps.map((e) => e.runtime).filter(Boolean);
  const out = { n: Number(n), name: s.name, episodes: eps, runtime: rts.length ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length) : 0 };
  seasonCache.set(k, out);
  return out;
}

// ---- Browse lists (catch-up) -------------------------------------------------

export const MOVIE_GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science Fiction', 53: 'Thriller', 10752: 'War', 37: 'Western' };
export const TV_GENRES = { 10759: 'Action & Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 10762: 'Kids', 9648: 'Mystery', 10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10768: 'War & Politics', 37: 'Western' };

// Any TMDB list item (movie or show), in one shape.
export function item(m, kind = m.media_type || 'movie') {
  const tv = kind === 'tv';
  const genres = tv ? TV_GENRES : MOVIE_GENRES;
  return {
    kind,
    id: m.id,
    title: tv ? m.name : m.title,
    originalTitle: tv ? m.original_name : m.original_title,
    year: ((tv ? m.first_air_date : m.release_date) || '').slice(0, 4),
    releaseDate: (tv ? m.first_air_date : m.release_date) || null,
    posterPath: m.poster_path,
    originalLanguage: m.original_language,
    genres: (m.genre_ids || []).map((g) => genres[g]).filter(Boolean),
    genreIds: m.genre_ids || [],
    votes: m.vote_count || 0,
    popularity: m.popularity || 0,
    voteAvg: m.vote_average || 0,
  };
}

async function list(path, params, kind, page) {
  const data = await get(path, { include_adult: 'false', page, ...params });
  return { page: data.page || page, totalPages: Math.min(data.total_pages || 1, 500), results: (data.results || []).map((m) => item(m, kind)) };
}

// kind "movie" or "tv". Sorting by number of votes finds the films most
// people have actually seen, which is what catching up needs.
export function discover(kind, { year, from, to, genre, lang, keywords, companies, networks, runtimeMin, sort = 'vote_count.desc', minVotes, withoutGenres, withoutKeywords, origin, runtimeMax, people, crew, available } = {}, page = 1) {
  // Date sorts are named differently for films and shows.
  if (kind === 'tv') sort = sort.replace('primary_release_date', 'first_air_date');
  else sort = sort.replace('first_air_date', 'primary_release_date');
  const p = { sort_by: sort };
  if (kind === 'movie') {
    if (year) p.primary_release_year = year;
    if (from) p['primary_release_date.gte'] = from;
    if (to) p['primary_release_date.lte'] = to;
  } else {
    if (year) p.first_air_date_year = year;
    if (from) p['first_air_date.gte'] = from;
    if (to) p['first_air_date.lte'] = to;
  }
  if (genre) p.with_genres = genre;
  if (lang) p.with_original_language = lang;
  if (minVotes) p['vote_count.gte'] = minVotes;
  if (keywords) p.with_keywords = keywords;
  if (companies) p.with_companies = companies;
  if (networks && kind === 'tv') p.with_networks = networks;
  if (runtimeMin) p['with_runtime.gte'] = runtimeMin;
  if (runtimeMax) p['with_runtime.lte'] = runtimeMax;
  if (people) p.with_people = people;
  if (crew) p.with_crew = crew;
  // Only what can be watched in your region: streaming, rent or buy.
  if (available) { p.watch_region = getRegion(); p.with_watch_monetization_types = 'flatrate|free|ads|rent|buy'; }
  if (withoutGenres) p.without_genres = withoutGenres;
  if (withoutKeywords) p.without_keywords = withoutKeywords;
  if (origin) p.with_origin_country = origin;
  return list(`/discover/${kind}`, p, kind, page);
}

export const topRated = (kind, page = 1) => list(`/${kind}/top_rated`, {}, kind, page);
export const popular = (kind, page = 1) => list(`/${kind}/popular`, {}, kind, page);

// The first n titles of a top list, for tracking progress through it.
export async function topList(kind, n) {
  const pages = Math.ceil(n / 20);
  const out = [];
  for (let p = 1; p <= pages; p++) {
    const r = await topRated(kind, p);
    out.push(...r.results);
    if (p >= r.totalPages) break;
  }
  return out.slice(0, n);
}

// ---- Names to TMDB ids (for themed collections) -------------------------------

const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Keywords and studios must match exactly; a look-alike is worse than nothing.
const exactName = (results, name) => results.find((r) => norm(r.name) === norm(name)) || null;
// People: the exact name, the most popular one if several share it.
const pickByName = (results, name) => results.filter((r) => norm(r.name) === norm(name)).sort((a, b) => (b.popularity || 0) - (a.popularity || 0))[0] || results[0] || null;
export async function keywordId(name) {
  for (let page = 1; page <= 3; page++) {
    const data = await get('/search/keyword', { query: name, page });
    const hit = exactName(data.results || [], name);
    if (hit) return hit.id;
    if (page >= (data.total_pages || 1)) break;
  }
  return null;
}
export async function companyId(name) {
  const data = await get('/search/company', { query: name });
  return exactName(data.results || [], name)?.id || null;
}
// Every studio with exactly this name. TMDB sometimes has two entries for the
// same studio (an old and a new one), and a film may be credited to either.
export async function companyIds(name) {
  const data = await get('/search/company', { query: name });
  return (data.results || []).filter((r) => norm(r.name) === norm(name)).map((r) => r.id);
}
// Any studio, for "find a studio". Logos first: those are the real, active ones.
export async function searchCompanies(query) {
  const data = await get('/search/company', { query });
  return (data.results || []).map((c) => ({ id: c.id, name: c.name, logo: c.logo_path || null, country: c.origin_country || '' }))
    .sort((a, b) => (!!b.logo - !!a.logo));
}
export async function company(id) {
  const c = await get(`/company/${id}`);
  return { id: c.id, name: c.name, logo: c.logo_path || null, country: c.origin_country || '' };
}
export async function network(id) {
  const n = await get(`/network/${id}`);
  return { id: n.id, name: n.name, logo: n.logo_path || null, country: n.origin_country || '' };
}
export const sameName = (a, b) => norm(a) === norm(b);
export async function personId(name) {
  const data = await get('/search/person', { query: name, include_adult: 'false' });
  return pickByName(data.results || [], name)?.id || null;
}
// A title from a hand-picked list, matched by name and year. Among results
// released within a year of it, an exact title wins, then the most voted one.
export async function findMovie(title, year) {
  return (await explainMatch(title, year)).it;
}

// The same match, explained, for the list check in Settings: "exact" when the
// name matches, "close" when only the most voted film of that year was found
// (often right, sometimes a different film), "none" when nothing was found.
export async function explainMatch(title, year) {
  const data = await get('/search/movie', { query: title, include_adult: 'false' });
  const all = (data.results || []).map((m) => item(m, 'movie'));
  const off = (x) => Math.abs(Number(x.year) - year);
  const byVotes = (a, b) => b.votes - a.votes;
  const same = (x) => norm(x.title) === norm(title) || norm(x.originalTitle) === norm(title);
  // The same name within a year either way; then within three years, since
  // TMDB sometimes dates a film by a later release (The Evil Dead: 1981 or 1983).
  const exact = all.filter((x) => same(x) && off(x) <= 1).sort(byVotes)[0] || all.filter((x) => same(x) && off(x) <= 3).sort(byVotes)[0];
  if (exact) return { how: 'exact', it: exact, yearOff: Number(exact.year) !== year };
  // A slightly different name ("Life of Brian" for "Monty Python's Life of
  // Brian") only counts when one name contains the other. Anything else is
  // left out rather than risk showing a different film.
  const near = (x) => { const a = norm(x.title), b = norm(title); return a.length > 3 && (a.includes(b) || b.includes(a)); };
  const close = all.filter((x) => near(x) && off(x) <= 1).sort(byVotes)[0];
  if (close) return { how: 'close', it: close };
  const other = all.filter(same).sort(byVotes)[0];
  return { how: 'none', it: null, hint: other ? `${other.title} (${other.year})` : '' };
}

export async function explainPerson(name) {
  const data = await get('/search/person', { query: name, include_adult: 'false' });
  const p = pickByName(data.results || [], name);
  return p ? { id: p.id, name: p.name, same: norm(p.name) === norm(name) } : null;
}

// ---- Franchises (TMDB collections) ---------------------------------------------

export async function searchCollections(query) {
  const data = await get('/search/collection', { query, include_adult: 'false' });
  return (data.results || []).map((c) => ({ id: c.id, name: c.name, posterPath: c.poster_path }));
}

const collCache = new Map();
export async function collection(id) {
  if (collCache.has(String(id))) return collCache.get(String(id));
  const c = await get(`/collection/${id}`);
  const out = {
    id: c.id,
    name: c.name,
    overview: c.overview,
    posterPath: c.poster_path,
    backdropPath: c.backdrop_path,
    parts: (c.parts || []).map((m) => item(m, 'movie')).sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999')),
  };
  collCache.set(String(id), out);
  return out;
}

// ---- People ------------------------------------------------------------------

const personCache = new Map();
export async function person(id) {
  if (personCache.has(String(id))) return personCache.get(String(id));
  const p = await get(`/person/${id}`, { append_to_response: 'movie_credits,tv_credits' });
  const credits = (arr, kind) => (arr || []).map((c) => ({ ...item(c, kind), character: c.character || '', job: c.job || '', department: c.department || '', episodes: c.episode_count || 0, order: c.order ?? null }));
  const out = {
    id: p.id,
    name: p.name,
    profilePath: p.profile_path,
    department: p.known_for_department || '',
    birthday: p.birthday || null,
    deathday: p.deathday || null,
    placeOfBirth: p.place_of_birth || '',
    biography: p.biography || '',
    movieCast: credits(p.movie_credits?.cast, 'movie'),
    movieCrew: credits(p.movie_credits?.crew, 'movie'),
    tvCast: credits(p.tv_credits?.cast, 'tv'),
    tvCrew: credits(p.tv_credits?.crew, 'tv'),
  };
  personCache.set(String(id), out);
  return out;
}

// ---- Where to stream ------------------------------------------------------------
// From TMDB, who get it from JustWatch. Kept on this device for a day.

const REGION_KEY = 'region';
export function getRegion() { try { return localStorage.getItem(REGION_KEY) || 'NO'; } catch { return 'NO'; } }
export function setRegion(r) { try { localStorage.setItem(REGION_KEY, (r || 'NO').toUpperCase()); } catch {} }

const provMem = new Map();
export function cachedProviders(key) {
  const k = `prov:${getRegion()}:${key}`;
  if (provMem.has(k)) return provMem.get(k);
  try {
    const v = JSON.parse(localStorage.getItem(k) || 'null');
    if (v && Date.now() - v.at < 864e5) { provMem.set(k, v); return v; }
  } catch {}
  return null;
}

// key is "123" for a movie or "tv:123" for a show.
export async function providers(key) {
  const hit = cachedProviders(key);
  if (hit) return hit;
  const tv = String(key).startsWith('tv:');
  const id = String(key).replace(/^tv:/, '');
  const data = await get(`/${tv ? 'tv' : 'movie'}/${id}/watch/providers`);
  const r = data.results?.[getRegion()] || {};
  const pick = (arr) => (arr || []).sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99)).map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path }));
  const v = { at: Date.now(), link: r.link || '', stream: [...pick(r.flatrate), ...pick(r.free), ...pick(r.ads)].filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i), rent: pick(r.rent), buy: pick(r.buy) };
  const k = `prov:${getRegion()}:${key}`;
  provMem.set(k, v);
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  return v;
}

// ---- Recommendations ------------------------------------------------------------
// TMDB's "people who liked this also liked" list for one title. key is "123"
// for a movie or "tv:123" for a show. Kept on this device for a week.

export async function recommendations(key) {
  const k = `recs:${key}`;
  try {
    const v = JSON.parse(localStorage.getItem(k) || 'null');
    if (v && Date.now() - v.at < 7 * 864e5) return v.items;
  } catch {}
  const tv = String(key).startsWith('tv:');
  const id = String(key).replace(/^tv:/, '');
  const data = await get(`/${tv ? 'tv' : 'movie'}/${id}/recommendations`, { page: 1 });
  const items = (data.results || []).map((m) => ({ ...item(m, tv ? 'tv' : 'movie'), voteAvg: m.vote_average || 0 }));
  try { localStorage.setItem(k, JSON.stringify({ at: Date.now(), items })); } catch {}
  return items;
}
