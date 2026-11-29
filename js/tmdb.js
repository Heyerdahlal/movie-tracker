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
