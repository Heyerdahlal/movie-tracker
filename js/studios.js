// Studios and channels: every film or show from Disney, Pixar, Ghibli, HBO and
// so on, straight from TMDB, so the list is always complete and up to date.
//
// Studios are looked up by name on the device (all TMDB entries with exactly
// that name count, since some studios have an old and a new entry). TV
// channels can't be searched on TMDB, so they carry their TMDB id, and the
// name is checked against TMDB before the list is used.
//
// Inclusion rules, so lists stay findable rather than ballooning:
// films need 40+ minutes (no shorts) and 25+ votes on TMDB; shows need 10+
// votes. Anything you've already logged is never hidden by these rules,
// since it is in your log anyway.

import * as tmdb from './tmdb.js';

// kind: 'movie', 'tv' or 'both'. companies: TMDB names (any that exist count).
// network: [TMDB id, ...names it may go by] for TV channels and streamers.
// genre: only titles in this TMDB genre. alias: extra words search matches.
export const STUDIOS = [
  // Disney and friends
  { id: 'disney', group: 'Disney and family', emoji: '🏰', name: 'Disney', blurb: 'Every Disney film, animated and live action', kind: 'movie', companies: ['Walt Disney Pictures', 'Walt Disney Animation Studios', 'Walt Disney Productions'], alias: 'walt disney' },
  { id: 'disney-animation', group: 'Disney and family', emoji: '🧜', name: 'Disney animation', blurb: 'The animated classics, Snow White to now', kind: 'movie', companies: ['Walt Disney Animation Studios', 'Walt Disney Productions'], genre: 16, alias: 'disney classics' },
  { id: 'pixar', group: 'Disney and family', emoji: '💡', name: 'Pixar', kind: 'movie', companies: ['Pixar'] },
  { id: 'marvel', group: 'Disney and family', emoji: '🛡️', name: 'Marvel Studios', kind: 'movie', companies: ['Marvel Studios'], alias: 'marvel mcu' },
  { id: 'lucasfilm', group: 'Disney and family', emoji: '🌌', name: 'Lucasfilm', kind: 'movie', companies: ['Lucasfilm Ltd.', 'Lucasfilm'], alias: 'star wars' },
  { id: 'disney-plus', group: 'Disney and family', emoji: '✨', name: 'Disney+', kind: 'tv', network: [2739, 'Disney+'], alias: 'disney plus' },
  { id: 'disney-channel', group: 'Disney and family', emoji: '📺', name: 'Disney Channel', kind: 'tv', network: [54, 'Disney Channel'] },

  // Animation
  { id: 'ghibli', group: 'Animation', emoji: '🌳', name: 'Studio Ghibli', kind: 'movie', companies: ['Studio Ghibli'], alias: 'ghibli miyazaki' },
  { id: 'dreamworks', group: 'Animation', emoji: '🐉', name: 'DreamWorks Animation', kind: 'movie', companies: ['DreamWorks Animation'], alias: 'dreamworks' },
  { id: 'illumination', group: 'Animation', emoji: '🍌', name: 'Illumination', kind: 'movie', companies: ['Illumination', 'Illumination Entertainment'], alias: 'minions' },
  { id: 'sony-animation', group: 'Animation', emoji: '🕷️', name: 'Sony Pictures Animation', kind: 'movie', companies: ['Sony Pictures Animation'] },
  { id: 'blue-sky', group: 'Animation', emoji: '🦣', name: 'Blue Sky Studios', kind: 'movie', companies: ['Blue Sky Studios'], alias: 'ice age' },
  { id: 'aardman', group: 'Animation', emoji: '🧀', name: 'Aardman', kind: 'movie', companies: ['Aardman', 'Aardman Animations'], alias: 'wallace gromit' },
  { id: 'laika', group: 'Animation', emoji: '🧵', name: 'Laika', kind: 'movie', companies: ['LAIKA'] },
  { id: 'cartoon-network', group: 'Animation', emoji: '🎨', name: 'Cartoon Network', kind: 'tv', network: [56, 'Cartoon Network'] },
  { id: 'adult-swim', group: 'Animation', emoji: '🌀', name: 'Adult Swim', kind: 'tv', network: [80, 'Adult Swim', '[adult swim]'] },
  { id: 'nickelodeon', group: 'Animation', emoji: '🟠', name: 'Nickelodeon', kind: 'tv', network: [13, 'Nickelodeon'], alias: 'nick' },

  // Anime studios: films and series
  { id: 'toei', group: 'Anime studios', emoji: '🐲', name: 'Toei Animation', kind: 'both', companies: ['Toei Animation'], alias: 'toei' },
  { id: 'mappa', group: 'Anime studios', emoji: '🗡️', name: 'MAPPA', kind: 'both', companies: ['MAPPA'] },
  { id: 'kyoani', group: 'Anime studios', emoji: '🎐', name: 'Kyoto Animation', kind: 'both', companies: ['Kyoto Animation'], alias: 'kyoani' },
  { id: 'madhouse', group: 'Anime studios', emoji: '🏚️', name: 'Madhouse', kind: 'both', companies: ['Madhouse'] },
  { id: 'ufotable', group: 'Anime studios', emoji: '🔥', name: 'ufotable', kind: 'both', companies: ['ufotable'] },
  { id: 'bones', group: 'Anime studios', emoji: '🦴', name: 'Bones', kind: 'both', companies: ['Bones', 'BONES'] },
  { id: 'wit', group: 'Anime studios', emoji: '🪽', name: 'Wit Studio', kind: 'both', companies: ['Wit Studio', 'WIT STUDIO'] },
  { id: 'production-ig', group: 'Anime studios', emoji: '👾', name: 'Production I.G', kind: 'both', companies: ['Production I.G'] },
  { id: 'sunrise', group: 'Anime studios', emoji: '🤖', name: 'Sunrise', kind: 'both', companies: ['Sunrise'], alias: 'gundam' },
  { id: 'pierrot', group: 'Anime studios', emoji: '🍥', name: 'Studio Pierrot', kind: 'both', companies: ['Studio Pierrot', 'Pierrot'], alias: 'pierrot naruto' },
  { id: 'comix-wave', group: 'Anime studios', emoji: '☄️', name: 'CoMix Wave Films', kind: 'movie', companies: ['CoMix Wave Films'], alias: 'shinkai' },
  { id: 'crunchyroll', group: 'Anime studios', emoji: '🍙', name: 'Crunchyroll', kind: 'tv', network: [1112, 'Crunchyroll'] },

  // Hollywood
  { id: 'warner', group: 'Hollywood studios', emoji: '🎬', name: 'Warner Bros.', kind: 'movie', companies: ['Warner Bros. Pictures'], alias: 'warner brothers' },
  { id: 'universal', group: 'Hollywood studios', emoji: '🌍', name: 'Universal', kind: 'movie', companies: ['Universal Pictures'] },
  { id: 'paramount', group: 'Hollywood studios', emoji: '⛰️', name: 'Paramount', kind: 'movie', companies: ['Paramount Pictures', 'Paramount'] },
  { id: 'fox', group: 'Hollywood studios', emoji: '🔦', name: '20th Century', kind: 'movie', companies: ['20th Century Fox', '20th Century Studios'], alias: 'fox twentieth' },
  { id: 'columbia', group: 'Hollywood studios', emoji: '🗽', name: 'Columbia Pictures', kind: 'movie', companies: ['Columbia Pictures'], alias: 'sony' },
  { id: 'mgm', group: 'Hollywood studios', emoji: '🦁', name: 'MGM', kind: 'movie', companies: ['Metro-Goldwyn-Mayer'], alias: 'metro goldwyn mayer' },
  { id: 'new-line', group: 'Hollywood studios', emoji: '🎞️', name: 'New Line Cinema', kind: 'movie', companies: ['New Line Cinema'] },
  { id: 'lionsgate', group: 'Hollywood studios', emoji: '🏛️', name: 'Lionsgate', kind: 'movie', companies: ['Lionsgate', 'Lions Gate Films'] },
  { id: 'dc', group: 'Hollywood studios', emoji: '🦇', name: 'DC', blurb: 'Batman, Superman and the rest of DC on film', kind: 'movie', companies: ['DC Entertainment', 'DC Comics', 'DC Films', 'DC Studios'], alias: 'dc comics batman superman' },
  { id: 'amblin', group: 'Hollywood studios', emoji: '🚲', name: 'Amblin', kind: 'movie', companies: ['Amblin Entertainment'], alias: 'spielberg' },
  { id: 'legendary', group: 'Hollywood studios', emoji: '🦖', name: 'Legendary', kind: 'movie', companies: ['Legendary Pictures'] },

  // Indie and genre
  { id: 'a24', group: 'Indie and genre', emoji: '🔺', name: 'A24', kind: 'both', companies: ['A24'] },
  { id: 'blumhouse', group: 'Indie and genre', emoji: '🎃', name: 'Blumhouse', kind: 'movie', companies: ['Blumhouse Productions'] },
  { id: 'neon', group: 'Indie and genre', emoji: '🌃', name: 'Neon', kind: 'movie', companies: ['NEON'] },
  { id: 'searchlight', group: 'Indie and genre', emoji: '🔦', name: 'Searchlight', kind: 'movie', companies: ['Fox Searchlight Pictures', 'Searchlight Pictures'] },
  { id: 'focus', group: 'Indie and genre', emoji: '🎯', name: 'Focus Features', kind: 'movie', companies: ['Focus Features'] },
  { id: 'miramax', group: 'Indie and genre', emoji: '🎬', name: 'Miramax', kind: 'movie', companies: ['Miramax'] },
  { id: 'hammer', group: 'Indie and genre', emoji: '🧛', name: 'Hammer', kind: 'movie', companies: ['Hammer Films', 'Hammer Film Productions'] },

  // Around the world
  { id: 'toho', group: 'Around the world', emoji: '🦎', name: 'Toho', kind: 'movie', companies: ['Toho', 'TOHO'], alias: 'godzilla' },
  { id: 'cj', group: 'Around the world', emoji: '🇰🇷', name: 'CJ Entertainment', kind: 'both', companies: ['CJ Entertainment', 'CJ ENM'], alias: 'korean' },
  { id: 'shaw', group: 'Around the world', emoji: '🥋', name: 'Shaw Brothers', kind: 'movie', companies: ['Shaw Brothers'], alias: 'kung fu' },
  { id: 'golden-harvest', group: 'Around the world', emoji: '🐉', name: 'Golden Harvest', kind: 'movie', companies: ['Golden Harvest'], alias: 'bruce lee jackie chan' },
  { id: 'nordisk', group: 'Around the world', emoji: '🇳🇴', name: 'Nordisk Film', kind: 'movie', companies: ['Nordisk Film'] },
  { id: 'sf', group: 'Around the world', emoji: '❄️', name: 'SF Studios', kind: 'movie', companies: ['SF Studios', 'SF Norge', 'Svensk Filmindustri'] },
  { id: 'studiocanal', group: 'Around the world', emoji: '🇫🇷', name: 'StudioCanal', kind: 'movie', companies: ['StudioCanal'] },

  // Streamers and channels
  { id: 'netflix', group: 'Streamers and channels', emoji: '🟥', name: 'Netflix', kind: 'both', companies: ['Netflix'], network: [213, 'Netflix'] },
  { id: 'hbo', group: 'Streamers and channels', emoji: '⬛', name: 'HBO', kind: 'both', companies: ['HBO Films', 'HBO'], network: [49, 'HBO'] },
  { id: 'apple', group: 'Streamers and channels', emoji: '🍎', name: 'Apple TV+', kind: 'both', companies: ['Apple Original Films', 'Apple Studios'], network: [2552, 'Apple TV+', 'Apple TV'], alias: 'apple' },
  { id: 'amazon', group: 'Streamers and channels', emoji: '📦', name: 'Prime Video', kind: 'both', companies: ['Amazon MGM Studios', 'Amazon Studios'], network: [1024, 'Prime Video', 'Amazon'], alias: 'amazon' },
  { id: 'hulu', group: 'Streamers and channels', emoji: '🟩', name: 'Hulu', kind: 'tv', network: [453, 'Hulu'] },
  { id: 'amc', group: 'Streamers and channels', emoji: '🧪', name: 'AMC', kind: 'tv', network: [174, 'AMC'], alias: 'breaking bad walking dead' },
  { id: 'fx', group: 'Streamers and channels', emoji: '🎭', name: 'FX', kind: 'tv', network: [88, 'FX'] },
  { id: 'showtime', group: 'Streamers and channels', emoji: '🎟️', name: 'Showtime', kind: 'tv', network: [67, 'Showtime'] },
  { id: 'bbc', group: 'Streamers and channels', emoji: '🇬🇧', name: 'BBC One', kind: 'tv', network: [4, 'BBC One'], alias: 'bbc' },

  // K-drama channels
  { id: 'tvn', group: 'K-drama channels', emoji: '🌸', name: 'tvN', kind: 'tv', network: [866, 'tvN'], alias: 'kdrama k drama' },
  { id: 'jtbc', group: 'K-drama channels', emoji: '💠', name: 'JTBC', kind: 'tv', network: [885, 'JTBC'], alias: 'kdrama k drama' },
  { id: 'sbs', group: 'K-drama channels', emoji: '🔵', name: 'SBS', kind: 'tv', network: [156, 'SBS'], alias: 'kdrama k drama' },
  { id: 'mbc', group: 'K-drama channels', emoji: '🟣', name: 'MBC', kind: 'tv', network: [97, 'MBC'], alias: 'kdrama k drama' },
  { id: 'kbs', group: 'K-drama channels', emoji: '🟡', name: 'KBS2', kind: 'tv', network: [342, 'KBS2'], alias: 'kbs kdrama k drama' },
];

export const MIN_VOTES = { movie: 25, tv: 10 };
export const MIN_RUNTIME = 40;

export const getStudio = (id) => STUDIOS.find((s) => s.id === id) || null;

// Which studios make sense on the Movies or Shows tab.
export function studiosFor(kind) {
  return STUDIOS.filter((s) => {
    if (kind === 'movie') return s.companies && s.kind !== 'tv';
    return s.network || (s.companies && s.kind !== 'movie');
  });
}

// Studios whose name or alias matches what was typed in search, like "disney" or "ghibli".
const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();
export function matchStudios(q) {
  const n = norm(q);
  if (n.length < 2) return [];
  const words = (s) => `${norm(s.name)} ${norm(s.alias)} ${s.companies ? s.companies.map(norm).join(' ') : ''}`;
  const hit = (s) => {
    const w = words(s);
    return w.split(' ').some((x) => x === n) || norm(s.name) === n || (n.length >= 4 && w.includes(n));
  };
  return STUDIOS.filter(hit).slice(0, 4);
}

// ---- Turning a studio into TMDB filters --------------------------------------------

const cacheGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const cacheSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

async function companyIdsFor(names) {
  const k = `studio:co:${names.join('|').toLowerCase()}`;
  const hit = cacheGet(k);
  if (hit && hit.length) return hit;
  const ids = [...new Set((await Promise.all(names.map((n) => tmdb.companyIds(n).catch(() => [])))).flat())];
  if (ids.length) cacheSet(k, ids);
  return ids;
}

async function checkedNetwork([id, ...names]) {
  const k = `studio:net:${id}`;
  if (cacheGet(k)) return id;
  const n = await tmdb.network(id);
  if (!names.some((x) => tmdb.sameName(x, n.name))) return null;
  cacheSet(k, true);
  return id;
}

// The discover filters for a studio on the Movies or Shows tab, or an error
// message if TMDB doesn't know it.
export async function filtersFor(s, kind) {
  const f = { minVotes: MIN_VOTES[kind], genre: s.genre };
  if (kind === 'movie') f.runtimeMin = MIN_RUNTIME;
  if (kind === 'tv' && s.network) {
    const id = await checkedNetwork(s.network);
    if (id) return { ...f, networks: String(id) };
    if (!s.companies) throw new Error(`Couldn't find ${s.name} on TMDB`);
  }
  const ids = await companyIdsFor(s.companies);
  if (!ids.length) throw new Error(`Couldn't find ${s.name} on TMDB`);
  return { ...f, companies: ids.join('|') };
}

// A studio someone found with "find a studio": just its TMDB id.
export function customStudio(id, name) {
  return { id: `c${id}`, name: name || 'Studio', emoji: '🏢', kind: 'both', companyId: Number(id) };
}
export async function customFilters(s, kind) {
  const f = { minVotes: MIN_VOTES[kind], companies: String(s.companyId) };
  if (kind === 'movie') f.runtimeMin = MIN_RUNTIME;
  return f;
}

export const SORTS = {
  votes: { label: 'Most seen first', sort: 'vote_count.desc' },
  old: { label: 'Oldest first', sort: 'primary_release_date.asc' },
  new: { label: 'Newest first', sort: 'primary_release_date.desc' },
  rated: { label: 'Best rated first', sort: 'vote_average.desc' },
};
