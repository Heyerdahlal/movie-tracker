// Made-up data for the checks: a small log, TMDB answers and a fake GitHub.
// Nothing here is real. No keys or codes.

// The sample log is from "the last few days", and some checks look at "this
// year". In the first weeks of January those days are last year, so the checks
// then pretend it is later in January (run.mjs moves the app's clock too).
const now = new Date();
export const AHEAD = now.getMonth() === 0 && now.getDate() < 20 ? (20 - now.getDate()) * 864e5 : 0;
export const TODAY = new Date(now.getTime() + AHEAD);
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(TODAY); d.setDate(d.getDate() - n); return ymd(d); };
const yearsAgo = (n) => { const d = new Date(TODAY); d.setFullYear(d.getFullYear() - n); return ymd(d); };
const iso = (n = 0) => new Date(Date.now() - n * 1000).toISOString();

const film = (id, title, year, extra = {}) => ({ id, title, originalTitle: title, year: String(year), releaseDate: `${year}-05-01`, genres: ['Drama'], originalLanguage: 'en', posterPath: `/p${id}.jpg`, runtime: 120, directors: [{ id: 900 + id, name: `Director ${id}` }], cast: [{ id: 800, name: 'Actor A', character: 'X' }], countries: ['US'], tmdbRating: 7.5, fetchedAt: iso(), ...extra });
const show = (id, title, extra = {}) => ({ id, kind: 'tv', title, originalTitle: title, year: '2020', genres: ['Drama'], originalLanguage: 'ko', posterPath: `/s${id}.jpg`, countries: ['KR'], seasons: [{ n: 1, name: 'Season 1', episodes: 16, airDate: '2020-01-01', runtime: 60 }], lastAired: { season: 1, episode: 16, date: '2020-03-01' }, cast: [], fetchedAt: iso(), ...extra });

export function sampleLog() {
  const movies = {
    '1': film(1, 'Parasite', 2019, { countries: ['KR'], originalLanguage: 'ko' }),
    '2': film(2, 'Spirited Away', 2001, { countries: ['JP'], originalLanguage: 'ja', genres: ['Animation', 'Fantasy'] }),
    '3': film(3, 'The Thing', 1982, { genres: ['Horror'] }),
    '4': film(4, 'Amélie', 2001, { countries: ['FR', 'DE'], originalLanguage: 'fr' }),
    '5': film(5, 'Dune', 2021, { countries: ['US', 'CA'], genres: ['Science Fiction'] }),
    '6': film(6, 'Infernal Affairs', 2002, { countries: ['HK'], originalLanguage: 'cn' }),
    'tv:10': show(10, 'Crash Landing on You'),
    '7': film(7, 'No Runtime Film', 2015, { runtime: 0 }),
    '8': film(8, 'Coming Soon', 2099, { runtime: 0, releaseDate: '2099-02-13' }),
  };
  const library = {
    '1': { seen: false, rating: 4.5, watchlist: false, updatedAt: iso(50) },
    '2': { seen: true, rating: 5, watchlist: false, seenMarkedAt: iso(60), updatedAt: iso(60) },
    '3': { seen: true, rating: 4, watchlist: false, updatedAt: iso(60) },
    '4': { seen: false, rating: null, watchlist: true, watchlistAddedAt: iso(70), updatedAt: iso(70) },
    '5': { seen: false, rating: 4, watchlist: false, updatedAt: iso(40) },
    '6': { seen: true, rating: 3.5, watchlist: false, updatedAt: iso(40) },
    '7': { seen: true, rating: null, watchlist: false, updatedAt: iso(40) },
    '8': { seen: false, rating: null, watchlist: true, watchlistAddedAt: iso(40), updatedAt: iso(40) },
    'tv:10': { kind: 'tv', rating: 4.5, watchlist: false, eps: { 1: { r: '1-4', at: iso(30) } }, updatedAt: iso(30) },
  };
  const w = (id, movieId, date, extra = {}) => ({ id, movieId, date, rating: null, note: '', createdAt: iso(100), updatedAt: iso(100), source: 'app', ...extra });
  const watches = [
    w('w1', '1', daysAgo(3), { rating: 4.5, where: 'cinema', price: 165, with: ['Anne'] }),
    w('w2', '5', daysAgo(10), { rating: 4, service: 'Netflix' }),
    w('w3', '1', yearsAgo(1), { rating: 4.5 }),
    w('w4', '3', yearsAgo(3), {}),
    w('w5', 'tv:10', daysAgo(2), { kind: 'tv', season: 1, eps: '5-8', service: 'Netflix' }),
    w('w6', 'tv:10', daysAgo(1), { kind: 'tv', season: 1, eps: '9-10', service: 'Netflix' }),
  ];
  return { schemaVersion: 1, movies, library, watches, deletedWatches: {}, lists: {}, goals: { [String(TODAY.getFullYear())]: { films: 10, episodes: 0, hours: 0, updatedAt: iso(10) } }, collections: {}, couple: {}, duels: {} };
}

// For recommendations: horror lately, an old 10/10 with no date, and two
// cartoons rated well a long time ago.
export function tasteLog() {
  const movies = {}, library = {}, watches = [];
  const add = (key, title, genres, stored, date, extra = {}) => {
    movies[key] = key.startsWith('tv:') ? show(Number(key.slice(3)), title, { genres, originalLanguage: 'en', countries: ['GB'] }) : film(Number(key), title, 2010, { genres });
    library[key] = { seen: !date, rating: stored, watchlist: false, updatedAt: iso(50), ...extra };
    if (date) watches.push({ id: `t${key}`, movieId: key, date, rating: stored, note: '', createdAt: iso(50), updatedAt: iso(50), source: 'app' });
  };
  for (let i = 1; i <= 5; i++) add(String(700 + i), `Horror ${i}`, ['Horror', 'Thriller'], 3.5, daysAgo(i * 20));
  add('710', 'The Lion King', ['Animation', 'Family', 'Drama'], 5, null);
  add('tv:711', 'Hilda', ['Animation', 'Kids'], 4, null, { kind: 'tv', eps: { 1: { r: '1-4', at: iso(30) } } });
  add('712', 'The Fox and the Hound', ['Animation', 'Family'], 4, yearsAgo(6));
  return { schemaVersion: 1, movies, library, watches, deletedWatches: {}, lists: {}, goals: {}, collections: {}, couple: {}, duels: {} };
}

// A partner log, for the shared-viewing parts.
export function partnerLog() {
  const log = sampleLog();
  log.watches = [{ id: 'p1', movieId: '2', date: yearsAgo(2), rating: 5, note: '', createdAt: iso(10), updatedAt: iso(10), source: 'app' }];
  return log;
}

// ---- TMDB ------------------------------------------------------------------------

const tmdbItem = (id, title, year, extra = {}) => ({ id, title, original_title: title, release_date: `${year}-03-01`, poster_path: `/r${id}.jpg`, overview: '', original_language: 'en', genre_ids: [18], vote_count: 500, vote_average: 7.5, popularity: 10, media_type: 'movie', ...extra });

export function tmdbAnswer(url) {
  const u = new URL(url);
  const p = u.pathname.replace(/^\/3/, '');
  const q = u.searchParams.get('query') || '';
  if (p === '/search/movie') {
    // Pretend every hand-picked title exists, except one that matches a different film.
    if (/^Nonexistent/.test(q)) return { results: [] };
    return { results: [tmdbItem(5000 + q.length, q, 2000)] };
  }
  if (p === '/search/person') return { results: [{ id: 77, name: q, popularity: 5, known_for_department: 'Directing' }] };
  if (p === '/search/multi') return { results: [tmdbItem(1, 'Parasite', 2019)] };
  if (/^\/(movie|tv)\/7\d\d\/recommendations$/.test(p)) {
    // The taste log (tasteLog below): horror lately, a 10/10 Lion King with no
    // date, and two cartoons that TMDB links to a pile of Barbie films.
    const seed = Number(p.split('/')[2]);
    const SCARY = ['Hereditary', 'Midsommar', 'Babadook', 'Ringu', 'Insidious', 'Sinister', 'Conjuring', 'Annabelle', 'Smile', 'Barbarian', 'Pearl', 'Nope', 'Suspiria', 'Kairo'];
    const TOONS = ['Mulan', 'Tarzan', 'Bambi', 'Dumbo', 'Hercules', 'Pocahontas', 'Aladdin', 'Pinocchio'];
    const horror = Array.from({ length: 8 }, (_, i) => tmdbItem(7100 + i + (seed % 3) * 3, `${SCARY[i + (seed % 3) * 3]} (scary)`, 2015 + (i % 8), { genre_ids: [27, 53] }));
    const disney = TOONS.map((t, i) => tmdbItem(7200 + i, `${t} (cartoon)`, 2001 + i, { genre_ids: [16, 10751] }));
    const barbie = ['Barbie in the Nutcracker', 'Barbie as Rapunzel', 'Barbie and the Magic of Pegasus', 'Barbie: Princess Charm School', 'Barbie in a Mermaid Tale', 'Barbie & Her Sisters'].map((t, i) => tmdbItem(7300 + i, t, 2005 + i, { genre_ids: [16, 10751, 14], vote_average: 7.2 }));
    if (seed >= 701 && seed <= 705) return { results: horror, total_pages: 1 };
    if (seed === 710) return { results: disney, total_pages: 1 };
    const out = [...barbie, tmdbItem(7400 + seed, `Fox Friends ${seed}`, 2012, { genre_ids: [16, 10751] })];
    return { results: p.startsWith('/tv/') ? out.map((m) => ({ ...m, name: m.title, first_air_date: m.release_date, media_type: 'tv' })) : out, total_pages: 1 };
  }
  if (/^\/(movie|tv)\/\d+\/recommendations$/.test(p)) {
    // Lots of old films and a few new ones, to check the era balance.
    // Like TMDB: 20 results, the old ones first.
    const old = Array.from({ length: 14 }, (_, i) => tmdbItem(2000 + i, `Classic ${i}`, 1950 + i, { vote_count: 3000 }));
    const fresh = Array.from({ length: 6 }, (_, i) => tmdbItem(3000 + i, `New ${i}`, 2012 + i, { vote_count: 3000 }));
    // Plus a few only this favourite leads to, so there's more than one batch.
    const seed = Number(p.split('/')[2]);
    const own = Array.from({ length: 6 }, (_, i) => tmdbItem(60000 + seed * 10 + i, `Pick ${seed}-${i}`, 2015, { vote_count: 3000 }));
    return { results: [...old, ...fresh, ...own], total_pages: 1 };
  }
  if (/^\/discover\/(movie|tv)$/.test(p) && u.searchParams.get('sort_by') === 'vote_average.desc') {
    // Top 100 lists: 7 pages of 20, best average first. The very first title
    // has a perfect-looking average from barely enough votes, so the weighted
    // ranking should drop it below the second, rated by 50,000 people.
    const tv = p.endsWith('/tv');
    const floor = Number(u.searchParams.get('vote_count.gte') || 0);
    const page = Number(u.searchParams.get('page') || 1);
    const base = 90000 + (tv ? 5000 : 0) + (Number(u.searchParams.get('with_genres')?.split('|')[0]) || Number(u.searchParams.get('primary_release_year')) || 0) * 7;
    const results = Array.from({ length: 20 }, (_, i) => {
      const n = (page - 1) * 20 + i;
      const m = tmdbItem(base + n * 1000 + 1, `Top pick ${n + 1}`, 2000 + (n % 20), { vote_average: n === 0 ? 9.6 : 9.2 - n * 0.02, vote_count: n === 0 ? floor : 50000 - n * 100 });
      return tv ? { ...m, name: m.title, first_air_date: m.release_date, media_type: 'tv' } : m;
    });
    return { results, total_pages: 7, page };
  }
  const known = sampleLog().movies;
  if (/^\/movie\/\d+$/.test(p)) {
    const id = Number(p.split('/')[2]);
    const k = known[String(id)];
    return { ...tmdbItem(id, k?.title || `Film ${id}`, Number(k?.year) || 2010), runtime: 100, genres: [{ id: 18, name: 'Drama' }], production_countries: (k?.countries || ['US']).map((c) => ({ iso_3166_1: c })), origin_country: (k?.countries || ['US']).slice(0, 1), credits: { cast: [], crew: [] }, keywords: { keywords: [] }, videos: { results: [] }, production_companies: [] };
  }
  if (/^\/tv\/\d+\/season\/\d+$/.test(p)) {
    return { name: 'Season 1', episodes: Array.from({ length: 16 }, (_, i) => ({ episode_number: i + 1, name: `Episode ${i + 1}`, air_date: '2020-01-01', runtime: 60, vote_average: 7 + (i % 5) * 0.5, vote_count: 20 })) };
  }
  if (/^\/tv\/\d+$/.test(p)) {
    const id = Number(p.split('/')[2]);
    const name = known[`tv:${id}`]?.title || `Show ${id}`;
    return { id, name, original_name: name, first_air_date: '2020-01-01', poster_path: null, genres: [], origin_country: known[`tv:${id}`]?.countries || ['KR'], seasons: [{ season_number: 1, episode_count: 16, air_date: '2020-01-01', name: 'Season 1' }], episode_run_time: [60], aggregate_credits: { cast: [] }, external_ids: {}, videos: { results: [] }, last_episode_to_air: { season_number: 1, episode_number: 16, air_date: '2020-03-01' } };
  }
  return { results: [], parts: [], cast: [], crew: [], total_pages: 1 };
}

// ---- GitHub ------------------------------------------------------------------------
// Just enough of the contents and commits API for sync and earlier versions.

export class FakeGitHub {
  constructor() { this.files = new Map(); this.commits = []; this.n = 0; this.puts = []; }
  b64(text) { return Buffer.from(text, 'utf8').toString('base64'); }
  seed(path, text, at = new Date().toISOString()) { this.write(path, text, at); }
  write(path, text, at = new Date().toISOString()) {
    const sha = `sha${++this.n}`;
    this.files.set(path, { sha, text });
    this.commits.unshift({ sha: `c${this.n}`, path, at, snapshot: new Map([...this.files].map(([k, v]) => [k, { ...v }])) });
    return sha;
  }
  handle(method, url, body) {
    const u = new URL(url);
    const p = u.pathname;
    if (p === '/user') return [200, { login: 'tester' }];
    let m = p.match(/^\/repos\/([^/]+\/[^/]+)$/);
    if (m) return [200, { full_name: m[1], private: true }];
    m = p.match(/^\/repos\/([^/]+\/[^/]+)\/commits$/);
    if (m) {
      const path = `${m[1]}/${u.searchParams.get('path')}`;
      const page = Number(u.searchParams.get('page') || 1);
      const list = this.commits.filter((c) => c.path === path).slice((page - 1) * 100, page * 100);
      return [200, list.map((c) => ({ sha: c.sha, commit: { committer: { date: c.at } } }))];
    }
    m = p.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/);
    if (m) {
      const path = `${m[1]}/${decodeURIComponent(m[2])}`;
      if (method === 'GET') {
        const ref = u.searchParams.get('ref');
        const f = ref ? this.commits.find((c) => c.sha === ref)?.snapshot.get(path) : this.files.get(path);
        if (!f) return [404, { message: 'Not Found' }];
        return [200, { sha: f.sha, encoding: 'base64', content: this.b64(f.text) }];
      }
      if (method === 'PUT') {
        const have = this.files.get(path);
        if (have && body.sha !== have.sha) return [409, { message: 'conflict' }];
        if (!have && body.sha) return [422, { message: 'sha given for new file' }];
        const text = Buffer.from(body.content, 'base64').toString('utf8');
        this.puts.push({ path, bytes: text.length });
        const sha = this.write(path, text);
        return [200, { content: { sha } }];
      }
    }
    return [404, { message: 'Not Found' }];
  }
}
