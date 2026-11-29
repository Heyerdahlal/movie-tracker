// Thin TMDB client. The key is entered once in Settings and kept only on
// this device (localStorage). It accepts either the v3 "API Key" or the
// longer v4 "API Read Access Token".

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const KEY_STORAGE = 'tmdbKey';

export function getKey() { try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; } }
export function setKey(k) { localStorage.setItem(KEY_STORAGE, (k || '').trim()); }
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
    results: (data.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv').map((m) => (m.media_type === 'tv' ? {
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

// Full details, shaped into the snapshot we store with the library.
// Everything version 2 stats need is captured here.
export async function details(id) {
  if (detailCache.has(id)) return detailCache.get(id);
  const m = await get(`/movie/${id}`, { append_to_response: 'credits' });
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
    cast: (m.credits?.cast || []).slice(0, 12).map((c) => ({ id: c.id, name: c.name, character: c.character, profilePath: c.profile_path })),
    countries: (m.production_countries || []).map((c) => c.iso_3166_1),
    originalLanguage: m.original_language,
    overview: m.overview,
    tagline: m.tagline,
    posterPath: m.poster_path,
    backdropPath: m.backdrop_path,
    imdbId: m.imdb_id || null,
    tmdbRating: m.vote_average,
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
  const t = await get(`/tv/${id}`, { append_to_response: 'aggregate_credits,external_ids' });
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
    episodeRuntime: avg.length ? Math.round(avg.reduce((a, b) => a + b, 0) / avg.length) : (last?.runtime || next?.runtime || (isAnimation ? 24 : 45)),
    numberOfSeasons: t.number_of_seasons || 0,
    numberOfEpisodes: t.number_of_episodes || 0,
    seasons: (t.seasons || []).map((s) => ({ n: s.season_number, name: s.name, episodes: s.episode_count || 0, airDate: s.air_date || null, posterPath: s.poster_path })),
    lastAired: last ? { season: last.season_number, episode: last.episode_number, date: last.air_date } : null,
    nextAir: next ? { season: next.season_number, episode: next.episode_number, date: next.air_date } : null,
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
  const eps = (s.episodes || []).map((e) => ({ n: e.episode_number, name: e.name, airDate: e.air_date || null, runtime: e.runtime || 0 }));
  const rts = eps.map((e) => e.runtime).filter(Boolean);
  const out = { n: Number(n), name: s.name, episodes: eps, runtime: rts.length ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length) : 0 };
  seasonCache.set(k, out);
  return out;
}
