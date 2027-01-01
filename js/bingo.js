// Movie bingo (#/bingo): a card of watching challenges for a month (4 x 4) or
// a year (10 x 10 from 2027, see js/bingo-year.js; 2026 had a 5 x 5 card with a
// free middle square). Squares tick themselves from the diary.
//
// You and your partner each get your own card. Some squares come from what
// that person usually watches (★, worked out from the year before the card
// starts, so the card doesn't change as you go), some need the partner (♥),
// 👀 squares are things that happen on screen (someone fakes their death, a
// training montage...), which you tick by hand, and the rest are for anyone.
// No square needs going anywhere or giving a particular score. Fill the whole
// board first to win. While the
// card runs, each of you sees only how far the other has come, or nothing at
// all if they keep it secret; the other card is shown once it is filled or
// the month (or year) is over.
//
// Stored in your log under couple.bingo: the secret choice (prefs) and hand
// ticks ("PERIOD|squareId": { key, date }). Everything else is worked out
// from the logs.

import * as db from './db.js';
import * as big from './bingo-year.js';
import * as month from './bingo-month.js';
import * as find from './bingo-find.js';
import { regionName } from './browse.js';
import * as tmdb from './tmdb.js';
import * as partner from './partner.js';
import * as stats from './stats.js';
import { app, esc, linkFor, poster, todayStr, toast } from './ui.js';

const ASIA = new Set(['JP', 'KR', 'CN', 'HK', 'TW', 'IN', 'TH', 'ID', 'PH', 'VN', 'MY', 'SG']);
const NORDIC = new Set(['NO', 'SE', 'DK', 'FI', 'IS']);
const film = (e) => !db.isTv(e.w.movieId);
const year = (e) => Number(e.m?.year) || 0;
const genre = (g) => (e) => (e.m?.genres || []).includes(g);
const filmGenre = (g) => (e) => film(e) && genre(g)(e);

// Each square: id, text, and either test (one diary entry is enough) or all
// (looks at every entry in the period). {buddy} is replaced by the partner's name.
export const SQUARES = [
  { id: 'classic', text: 'A film from before 1970', test: (e) => film(e) && year(e) && year(e) < 1970 },
  { id: '80s', text: 'A film from the 80s', test: (e) => film(e) && year(e) >= 1980 && year(e) < 1990 },
  { id: '90s', text: 'A film from the 90s', test: (e) => film(e) && year(e) >= 1990 && year(e) < 2000 },
  { id: 'new', text: 'A film from this year', test: (e, c) => film(e) && String(year(e)) === c.year },
  { id: 'kdrama', text: 'A K-drama episode', test: (e) => !film(e) && e.m?.originalLanguage === 'ko' },
  { id: 'anime', text: 'Some anime', test: (e) => e.m?.originalLanguage === 'ja' && genre('Animation')(e) },
  { id: 'nonen', text: 'A film not in English', test: (e) => film(e) && e.m?.originalLanguage && e.m.originalLanguage !== 'en' },
  { id: 'asia', text: 'A film from Asia', test: (e) => film(e) && db.countriesOf(e.m).some((x) => ASIA.has(x)) },
  { id: 'nordic', text: 'Something Nordic', test: (e) => db.countriesOf(e.m).some((x) => NORDIC.has(x)) },
  { id: 'horror', text: 'A horror film', test: filmGenre('Horror') },
  { id: 'comedy', text: 'A comedy', test: filmGenre('Comedy') },
  { id: 'doc', text: 'A documentary', test: genre('Documentary') },
  { id: 'scifi', text: 'A sci-fi film', test: filmGenre('Science Fiction') },
  { id: 'animated', text: 'An animated film', test: filmGenre('Animation') },
  { id: 'romance', text: 'A romance', test: genre('Romance') },
  { id: 'thriller', text: 'A thriller', test: filmGenre('Thriller') },
  { id: 'crime', text: 'A crime story', test: genre('Crime') },
  { id: 'fantasy', text: 'A fantasy film', test: filmGenre('Fantasy') },
  { id: 'long', text: 'A film over 2½ hours', test: (e) => film(e) && (e.m?.runtime || 0) >= 150 },
  { id: 'short', text: 'A film under 90 minutes', test: (e) => film(e) && e.m?.runtime > 0 && e.m.runtime < 90 },
  { id: 'franchise', text: 'A film in a franchise', test: (e) => film(e) && !!e.m?.collection },
  { id: 'rewatch', text: 'A rewatch', test: (e) => e.rewatch },
  { id: 'pilot', text: 'Start a new show', test: (e) => !film(e) && Number(e.w.season) === 1 && db.parseRanges(e.w.eps).includes(1) },
  { id: 'binge', text: '5 episodes in one day', all: (es) => { const n = new Map(); for (const e of es) if (!film(e)) n.set(e.w.date, (n.get(e.w.date) || 0) + db.rangeSize(e.w.eps)); return es.find((e) => !film(e) && n.get(e.w.date) >= 5) || null; } },
  { id: 'double', text: 'Two films in one day', all: (es) => { const n = new Map(); for (const e of es) if (film(e)) n.set(e.w.date, (n.get(e.w.date) || 0) + 1); return es.find((e) => film(e) && n.get(e.w.date) >= 2) || null; } },
  { id: 'weekend', text: 'Films on Saturday and Sunday of one weekend', span: 2, all: (es) => {
    const days = new Set(es.filter(film).map((e) => e.w.date));
    for (const d of days) { const t = new Date(`${d}T12:00`); if (t.getDay() !== 6) continue; t.setDate(t.getDate() + 1); const sun = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; if (days.has(sun)) return es.find((e) => e.w.date === d && film(e)); }
    return null;
  } },
];

// A small seeded shuffle, so a period always gets the same card everywhere.
function seeded(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}


const shuffleWith = (rnd) => (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const withBuddy = (e, c) => !!c.buddy && (e.w.with || []).some((n) => same(n, c.buddy));
// Had the other person seen this before the given day?
const seenBy = (st, key, day) => !!st && (!!st.library?.[key]?.seen || (st.watches || []).some((w) => w.movieId === key && w.date && w.date < day));

// Squares that need the partner. {buddy} is their name.
export const TOGETHER = [
  { id: 't:with', text: 'Watch something with {buddy}', test: withBuddy },
  { id: 't:eps', text: 'Watch a show episode with {buddy}', test: (e, c) => !film(e) && withBuddy(e, c) },
  // No square may depend on the other person having done something first
  // (rated films, filled a watchlist): only on watching together.
  { id: 't:comedy', text: 'A comedy with {buddy}', test: (e, c) => genre('Comedy')(e) && withBuddy(e, c) },
  { id: 't:two', text: 'Two episodes in a row with {buddy}', test: (e, c) => !film(e) && db.rangeSize(e.w.eps) >= 2 && withBuddy(e, c) },
  { id: 't:first', text: 'A film new to you both, together', test: (e, c) => film(e) && !e.rewatch && withBuddy(e, c) && !seenBy(c.other, e.w.movieId, e.w.date) },
];

// ---- Squares from your own habits ---------------------------------------------------

const LANG_SHOW = { ko: 'A K-drama episode', ja: 'An anime episode', zh: 'A C-drama episode', cn: 'A C-drama episode', th: 'A Thai show episode', es: 'A Spanish-language show episode' };
const GENRE_NAME = { 'Science Fiction': 'sci-fi', 'Sci-Fi & Fantasy': 'sci-fi or fantasy', 'Action & Adventure': 'action', 'War & Politics': 'war or politics', 'TV Movie': 'TV' };
const TV_GENRE_TEXT = { Reality: 'Some reality TV', Documentary: 'A documentary episode', Kids: 'A kids show episode', Animation: 'An animated show episode' };
const gname = (g) => GENRE_NAME[g] || g.toLowerCase();
const people6 = (m) => [...(m?.directors || []), ...(m?.cast || []).slice(0, 6)];

// The habit squares a title fits: its language, genres and decade.
function describe(key, m) {
  const out = [], lang = m.originalLanguage, foreign = lang && lang !== 'en';
  const add = (id, weight = 1) => out.push({ id, text: habitText(id), test: habitTest(id), weight });
  const genres = (m.genres || []).filter((g) => g !== 'Drama');
  if (db.isTv(key)) {
    if (foreign) add(`p:tvlang:${lang}`);
    for (const g of genres) add(`p:tvg:${g}`);
  } else {
    if (foreign) add(`p:lang:${lang}`);
    for (const g of genres) add(`p:g:${g}`);
    const d = Math.floor((Number(m.year) || 0) / 10) * 10;
    if (d) add(`p:dec:${d}`, 0.5);
  }
  return out;
}
function habitText(id) {
  const [, kind, ...rest] = id.split(':');
  const v = rest.join(':');
  const a = (x) => `${/^[aeiou]/i.test(x) ? 'An' : 'A'} ${x}`;
  switch (kind) {
    case 'tvlang': return LANG_SHOW[v] || `An episode of a ${stats.languageName(v)} show`;
    case 'tvg': return TV_GENRE_TEXT[v] || a(`${gname(v)} show episode`);
    case 'lang': return `A film in ${stats.languageName(v)}`;
    case 'g': return a(`${gname(v)} film`);
    case 'dec': return `A film from the ${v}s`;
    case 'svc': return `Something on ${v}`;
    default: return '';
  }
}
describe.person = (key, m) => (db.isTv(key) ? [] : people6(m).filter((p) => p?.id != null).map((p) => ({ id: `p:person:${p.id}`, text: `Something with ${p.name}`, test: habitTest(`p:person:${p.id}`), weight: 0.7 })));
describe.service = (name) => (name ? [{ id: `p:svc:${name}`, text: habitText(`p:svc:${name}`), test: habitTest(`p:svc:${name}`), weight: 0.6 }] : []);

// What this person usually watches, from the year before the card starts (or
// everything before, for a short log), most watched first. Drama is left out:
// nearly everything is a drama.
export function habits(state, period) {
  const s = { movies: {}, watches: [], ...state };
  const start = period.length === 4 ? `${period}-01-01` : `${period}-01`;
  const from = `${Number(start.slice(0, 4)) - 1}${start.slice(4)}`;
  let ws = s.watches.filter((w) => w.date && w.date < start && w.date >= from);
  if (ws.length < 10) ws = s.watches.filter((w) => w.date && w.date < start);
  const found = new Map();
  for (const w of ws) {
    const m = s.movies[w.movieId];
    if (!m) continue;
    const eps = db.isTv(w.movieId) ? Math.min(db.rangeSize(w.eps) || 1, 3) : 1;
    for (const { weight = 1, ...x } of [...describe(w.movieId, m), ...describe.person(w.movieId, m), ...describe.service(w.service)]) {
      const c = found.get(x.id) || { ...x, n: 0 };
      c.n += weight * (x.id.startsWith('p:svc:') ? 1 : eps);
      found.set(x.id, c);
    }
  }
  return [...found.values()].filter((x) => x.n >= 2).sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
}

// ---- Spot it: things that happen on screen, ticked by hand ---------------------------

// for: 'any', or a kind of viewing the card's owner does a lot of. 'month': only on
// monthly cards from 2027, which pick the common ones (js/bingo-month.js).
export const SPOTS = [
  { id: 's:dies', text: 'Someone dies', for: 'any' },
  { id: 's:miss', text: 'A crowd of bad guys shoots and misses the hero', for: 'any' },
  { id: 's:makeover', text: 'A makeover changes how everyone sees them', for: 'any' },
  { id: 's:shake', text: 'Someone drinks a milkshake', for: 'any' },
  { id: 's:untouched', text: 'Food is ordered and never eaten', for: 'any' },
  { id: 's:explosion', text: 'Someone walks away from an explosion', for: 'any' },
  { id: 's:montage', text: 'A training montage', for: 'any' },
  { id: 's:chase', text: 'A car chase', for: 'any' },
  { id: 's:title', text: 'Someone says the title', for: 'any' },
  { id: 's:dream', text: 'A scene turns out to be a dream', for: 'any' },
  { id: 's:gasp', text: 'Someone wakes up with a gasp', for: 'any' },
  { id: 's:monologue', text: 'The villain explains the plan', for: 'any' },
  { id: 's:betrayal', text: 'A friend turns traitor', for: 'any' },
  { id: 's:airport', text: 'A run through an airport or station', for: 'any' },
  { id: 's:rain', text: 'A kiss in the rain', for: 'any' },
  { id: 's:fakedeath', text: 'Someone fakes their death', for: 'any' },
  { id: 's:sacrifice', text: 'A heroic sacrifice', for: 'any' },
  { id: 's:hacker', text: 'Hacking by typing really fast', for: 'any' },
  { id: 's:countdown', text: 'A bomb timer stops at the last second', for: 'any' },
  { id: 's:split', text: '"Let\'s split up"', for: 'any' },
  { id: 's:nosignal', text: 'No signal on the phone', for: 'any' },
  { id: 's:wedding', text: 'A wedding goes wrong', for: 'any' },
  { id: 's:twins', text: 'Twins or a look-alike', for: 'any' },
  { id: 's:fourth', text: 'A character talks straight to the audience', for: 'any' },
  { id: 's:credits', text: 'A scene after the credits', for: 'any' },
  { id: 's:animal', text: 'An animal steals the scene', for: 'any' },
  { id: 's:mirror', text: 'A scary face in the mirror', for: 'any' },
  { id: 's:slowmo', text: 'A dramatic slow-motion moment', for: 'any' },
  { id: 's:hangup', text: 'Someone hangs up without saying goodbye', for: 'month' },
  { id: 's:overhear', text: 'Someone listens in on a conversation', for: 'month' },
  { id: 's:late', text: 'Someone is running late', for: 'month' },
  { id: 's:asleep', text: 'Someone falls asleep somewhere other than a bed', for: 'month' },
  { id: 's:news', text: 'The news is on a TV in the background', for: 'month' },
  { id: 's:lie', text: 'Someone is caught lying', for: 'month' },
  { id: 'k:wrist', text: 'A wrist grab', for: 'kdrama' },
  { id: 'k:piggy', text: 'A piggyback ride', for: 'kdrama' },
  { id: 'k:fall', text: 'Someone trips and falls into another\'s arms', for: 'kdrama' },
  { id: 'k:truck', text: 'A truck nearly hits someone', for: 'kdrama' },
  { id: 'k:mother', text: 'A rich parent pays someone to leave their child', for: 'kdrama' },
  { id: 'k:amnesia', text: 'Memory loss', for: 'kdrama' },
  { id: 'k:soju', text: 'Someone gets drunk on soju', for: 'kdrama' },
  { id: 'k:childhood', text: 'The couple turns out to have met as children', for: 'kdrama' },
  { id: 'a:power', text: 'A hero powers up or transforms', for: 'anime' },
  { id: 'a:attack', text: 'Someone shouts the name of their attack', for: 'anime' },
  { id: 'a:beach', text: 'A beach or hot spring episode', for: 'anime' },
  { id: 'a:tournament', text: 'A tournament starts', for: 'anime' },
  { id: 'a:recap', text: 'A recap of earlier episodes', for: 'anime' },
  { id: 'a:bread', text: 'Running late with toast in their mouth', for: 'anime' },
  { id: 'r:friends', text: '"I\'m not here to make friends"', for: 'reality' },
  { id: 'r:cry', text: 'Someone cries while talking to the camera', for: 'reality' },
  { id: 'r:storm', text: 'Someone storms off', for: 'reality' },
  { id: 'r:twist', text: 'The host announces a surprise twist', for: 'reality' },
  { id: 'r:dinner', text: 'A fight at the dinner table', for: 'reality' },
  { id: 'r:out', text: 'Someone leaves the show unexpectedly', for: 'reality' },
];

// Kinds of viewing found in someone's habits, for the matching spot squares on
// cards from before 2027. The yearly board has its own stricter rule.
function spotKinds(h) {
  const ids = new Set(h.map((x) => x.id));
  const kinds = new Set(['any']);
  if (ids.has('p:tvlang:ko')) kinds.add('kdrama');
  if (ids.has('p:tvlang:ja') || ids.has('p:tvg:Animation') || ids.has('p:g:Animation')) kinds.add('anime');
  if (ids.has('p:tvg:Reality')) kinds.add('reality');
  return kinds;
}

// ---- Cards --------------------------------------------------------------------------

// Something that tells one log from another on both phones: its oldest diary entry.
function seedOf(state) {
  let best = null;
  for (const w of state?.watches || []) if (!best || (w.createdAt || '') < (best.createdAt || '') || ((w.createdAt || '') === (best.createdAt || '') && w.id < best.id)) best = w;
  return best?.id || 'new';
}

// What the big yearly board needs to know about one person.
// ctx: { buddy, other } as in tally, to see what is done on a board already saved.
function profile(period, state, ctx = {}) {
  const h = habits(state, period), saved = savedCard(period, state);
  return { state, seed: seedOf(state), habits: h, kinds: big.spotKindsOf(state, h.some((x) => x.id === 'p:tvg:Reality')), taste: big.taste(state), saved,
    done: new Set(big.outdated(saved) ? Object.keys(tally(period, ctx, state, big.unpack(saved)).got) : []) };
}

// One person's card. kind: 'mine' (from their habits), 'together' or 'any'.
// other: the partner's log, which the big yearly board uses to share nothing with theirs.
export function card(period, { self = db.getState(), duo = partner.isOn(), other = null, ok = null, buddy = '' } = {}) {
  if (big.isBig(period)) return big.build(period, profile(period, self, { buddy: partner.name(), other }), duo && other ? profile(period, other, { buddy: partner.selfName() || '', other: self }) : null, { seeded, shuffleWith }, ok);
  if (month.isHabitMonth(period)) {
    const state = { movies: {}, library: {}, watches: [], ...self };
    const ctx = { buddy, other };
    // A card a phone made the old way before it updated: squares already ticked stay.
    const old = self?.couple?.bingo?.[cardKey(period)];
    let keep = [];
    if (old?.squares?.length && old.v !== month.V) { const crd = rebuild(old); const { got } = tally(period, ctx, state, crd); keep = crd.squares.filter((x) => got[x.id]); }
    return month.build(period, { state, es: entries(state), squares: { general: [...SQUARES.filter((x) => FOR_MONTH.has(x.id)), ...month.EXTRA], together: TOGETHER, spots: SPOTS }, describe, count: countSquare, shuffle: shuffleWith(seeded(`bingo:${period}:${seedOf(self)}`)), duo, ctx, keep });
  }
  const size = period.length === 4 ? 5 : 4;
  const total = size * size - (size === 5 ? 1 : 0);
  const shuffle = shuffleWith(seeded(`bingo:${period}:${seedOf(self)}`));
  const nMine = size === 5 ? 7 : 5, nTogether = duo ? (size === 5 ? 5 : 3) : 0, nSpot = size === 5 ? 6 : 4;
  const h = habits(self, period);
  const mine = shuffle(h.slice(0, nMine * 2)).slice(0, nMine).map((x) => ({ ...x, kind: 'mine' }));
  const together = shuffle(TOGETHER).slice(0, nTogether).map((x) => ({ ...x, kind: 'together' }));
  // Spot squares: some from what this person watches a lot (K-drama, anime, reality), the rest for anything.
  const kinds = spotKinds(h);
  const special = shuffle(SPOTS.filter((x) => x.for !== 'any' && kinds.has(x.for))).slice(0, Math.floor(nSpot / 2));
  const spots = [...special, ...shuffle(SPOTS.filter((x) => x.for === 'any'))].slice(0, nSpot).map((x) => ({ ...x, kind: 'spot', hand: true }));
  const used = new Set([...mine, ...together].map((x) => x.text));
  const general = shuffle(SQUARES.filter((x) => !used.has(x.text) && (x.id !== 'rewatch' || period < '2027'))).slice(0, total - mine.length - together.length - spots.length).map((x) => ({ ...x, kind: 'any' }));
  const picks = shuffle([...mine, ...together, ...spots, ...general]);
  if (size === 5) picks.splice(12, 0, { id: 'free', text: 'Free square', free: true, kind: 'any' });
  return { size, squares: picks };
}

// Squares a monthly card can use besides the habit ones (genres and decades come from those).
const FOR_MONTH = new Set(['classic', 'new', 'anime', 'nonen', 'asia', 'nordic', 'long', 'short', 'franchise', 'pilot', 'binge', 'double', 'weekend']);

// A habit square's test, from its id.
function habitTest(id) {
  const [, kind, ...rest] = id.split(':');
  const v = rest.join(':');
  switch (kind) {
    case 'tvlang': return (e) => !film(e) && e.m?.originalLanguage === v;
    case 'tvg': return (e) => !film(e) && (e.m?.genres || []).includes(v);
    case 'lang': return (e) => film(e) && e.m?.originalLanguage === v;
    case 'g': return filmGenre(v);
    case 'dec': return (e) => film(e) && Math.floor(year(e) / 10) * 10 === Number(v);
    case 'person': return (e) => people6(e.m).some((x) => String(x?.id) === v);
    case 'svc': return (e) => same(e.w.service, v);
    default: return () => false;
  }
}
const KNOWN = new Map([...SQUARES.map((x) => [x.id, { ...x, kind: 'any' }]), ...TOGETHER.map((x) => [x.id, { ...x, kind: 'together' }]), ...SPOTS.map((x) => [x.id, { ...x, kind: 'spot', hand: true }])]);
for (const x of month.EXTRA) KNOWN.set(x.id, { ...x, kind: 'any' });
const countSquare = (id) => month.countSquare(id, (of) => (of.startsWith('p:') ? { id: of, text: habitText(of), test: habitTest(of) } : KNOWN.get(of)));
// Squares that were taken out, and what takes their place on cards saved before.
const REPLACED = { 't:fav': 't:comedy', 't:list': 't:two' };

function rebuild(saved) {
  if (saved.size === big.SIZE) return big.unpack(saved);
  return {
    size: saved.size,
    squares: saved.squares.map((q) => ({ ...(q.id === 'free' ? { id: 'free', text: 'Free square', free: true, kind: 'any' }
      : q.id.startsWith('p:') ? { id: q.id, text: q.text, test: habitTest(q.id), kind: 'mine' }
        : (q.id.startsWith('m:') && { ...countSquare(q.id), text: q.text, kind: 'mine' }) || KNOWN.get(q.id) || KNOWN.get(REPLACED[q.id]) || { id: q.id, text: q.text, kind: 'any', test: () => false }), ...(saved.v && q.kind ? { kind: q.kind } : {}) })),
  };
}

// The card as first shown, so it doesn't shift during the month when title
// details are refreshed. Saved in each person's own log the first time they
// open it; until then it is worked out.
const cardKey = (period) => `card:${period}`;
// A monthly card made the old way in 2027 doesn't count either, and neither does
// a card saved for a big-board year by a phone that hadn't updated yet (small, or not checked).
function savedCard(period, state) {
  const c = state?.couple?.bingo?.[cardKey(period)];
  return c?.squares?.length && (!big.isBig(period) || (c.size === big.SIZE && c.checked)) && (!month.isHabitMonth(period) || c.v === month.V) ? c : null;
}
export function cardFor(period, state, duo, other = null, buddy = '') {
  const saved = savedCard(period, state);
  return saved ? rebuild(saved) : card(period, { self: state, duo, other, buddy });
}
export function keepCard(period, duo, other = null, buddy = '') {
  if (big.isBig(period)) return; // made by makeBoard
  if (savedCard(period, db.getState())) return;
  const c = card(period, { self: db.getState(), duo, other, buddy });
  db.setCouple('bingo', cardKey(period), { size: c.size, ...(month.isHabitMonth(period) ? { v: month.V } : {}), squares: c.squares.map((x) => ({ id: x.id, text: x.text, kind: x.kind })) });
}

// Make this person's big yearly board and save it: check which squares can be
// done with titles they haven't seen (for ♥ squares: neither has), then draw.
// A board made with earlier rules only gets the squares that break them swapped.
// Needs a connection. onStep(done, total). Resolves to how many squares were swapped.
let making = null;
export function makeBoard(period, other = null, onStep = () => {}) {
  if (making) return making;
  making = (async () => {
    const self = db.getState();
    const mine = find.seenIn(self), both = new Set([...mine, ...find.seenIn(other)]);
    const list = big.candidates(period, profile(period, self, { buddy: partner.name(), other }), other ? profile(period, other, { buddy: partner.selfName() || '', other: self }) : null, { seeded, shuffleWith });
    const ok = await find.doable(list, (sq) => (sq.kind === 'together' ? both : mine), onStep);
    const now = savedCard(period, db.getState());
    if (now && !big.outdated(now)) return 0; // another device got there first
    const made = big.pack(card(period, { self: db.getState(), duo: !!other, other, ok }));
    db.setCouple('bingo', cardKey(period), made);
    return now ? made.squares.filter((x) => !now.squares.some((y) => y.id === x.id)).length : 0;
  })().finally(() => { making = null; });
  return making;
}

// A dry run of next year's boards, yours and your partner's, on the real logs and
// the real film database. Saves nothing and gives nothing away: it only names
// squares that have too few films, and those never get on a board.
export async function testBoards(period, other = null, onStep = () => {}) {
  const me = db.getState();
  const tools = { seeded, shuffleWith };
  const prof = (st, saved = null) => ({ ...profile(period, st), saved });
  const sides = [{ who: 'me', self: me, them: other }, ...(other ? [{ who: 'them', self: other, them: me }] : [])];
  for (const s of sides) s.list = big.candidates(period, prof(s.self), s.them ? prof(s.them) : null, tools);
  const total = sides.reduce((n, s) => n + s.list.length, 0);
  let before = 0, first = null;
  const out = [];
  for (const s of sides) {
    const mine = find.seenIn(s.self), both = new Set([...mine, ...find.seenIn(s.them)]);
    const few = [], missed = [];
    const ok = await find.doable(s.list, (sq) => (sq.kind === 'together' ? both : mine), (n, _, sq, found) => {
      if (found == null) missed.push(sq.text); else if (found < find.roomFor(sq.need)) few.push({ text: sq.text, found, room: find.roomFor(sq.need) });
      onStep(before + n, total);
    });
    before += s.list.length;
    // The second board is drawn as if the first was already saved, like on the day.
    const crd = big.build(period, prof(s.self), s.them ? prof(s.them, first) : null, tools, ok);
    first = big.pack(crd);
    out.push({ who: s.who, squares: crd.squares.length, plain: crd.squares.filter(big.isFill).length, checked: s.list.length, few, missed });
  }
  return out;
}

function testReport(period, res, pn) {
  const all = big.SIZE * big.SIZE;
  const lines = [];
  for (const r of res) {
    const mine = r.who === 'me';
    if (lines.length) lines.push('');
    lines.push(`${mine ? 'Your' : `${pn}'s`} ${period} board: ${r.plain ? `${all - r.plain} of ${all} squares are ready. The other ${r.plain} would be plain "finish titles" squares.` : `ready. All ${all} squares can be done.`}`);
    if (r.few.length) {
      lines.push(`Left out, because ${mine ? 'you have' : `${pn} has`} too few unseen films to choose from in ${regionName(tmdb.getRegion())} right now:`);
      for (const x of r.few) lines.push(`- ${x.text.replace('{buddy}', mine ? pn : 'you')} (${x.found ? `only ${x.found}` : 'none'} found, the board wants at least ${x.room} to pick from)`);
    }
    if (r.missed.length) lines.push(`Could not be looked up this time: ${r.missed.join('; ')}`);
  }
  return lines.join('\n');
}

// Ticks for one log on a card: { squareId: entry that ticked it }.
// c: { buddy: the partner's name, other: the partner's log }.
export function ticks(period, c = {}, state = db.getState(), crd = cardFor(period, state, !!c.other, c.other, c.buddy)) {
  return tally(period, c, state, crd).got;
}

// Every diary entry, oldest first, with its title and whether it was a rewatch.
function entries(s) {
  const sorted = [...s.watches].sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const seenBefore = new Set(Object.entries(s.library).filter(([, e]) => e.seen).map(([k]) => k));
  return sorted.map((w) => {
    const rewatch = !db.isTv(w.movieId) && seenBefore.has(w.movieId);
    if (!db.isTv(w.movieId)) seenBefore.add(w.movieId);
    return { w, m: s.movies[w.movieId], rewatch };
  });
}

// The same, with how far each square that counts up has come (prog).
export function tally(period, c, state, crd) {
  const s = { movies: {}, library: {}, watches: [], ...state };
  const es = entries(s).filter((e) => (e.w.date || '').startsWith(period));
  const ctx = { year: period.slice(0, 4), ...c };
  const marks = s.couple?.bingo || {};
  if (crd.big) return big.score(crd, es, { state: s, period, ctx, marks });
  const out = {}, prog = {};
  for (const sq of crd.squares) {
    if (sq.free) { out.free = { free: true }; continue; }
    if (sq.hand) {
      const m = marks[`${period}|${sq.id}`];
      if (m && !m.off && m.date) out[sq.id] = { hand: true, w: { movieId: m.key || '', date: m.date } };
      continue;
    }
    if (sq.count) prog[sq.id] = { n: sq.count(es, ctx), need: sq.need };
    const hit = sq.all ? sq.all(es, ctx) : es.find((e) => sq.test(e, ctx));
    if (hit) out[sq.id] = hit;
  }
  return { got: out, prog };
}

export function lines(crd, got) {
  const { size, squares } = crd;
  const on = (r, c) => !!got[squares[r * size + c].id];
  let n = 0;
  for (let r = 0; r < size; r++) if ([...Array(size).keys()].every((c) => on(r, c))) n++;
  for (let c = 0; c < size; c++) if ([...Array(size).keys()].every((r) => on(r, c))) n++;
  if ([...Array(size).keys()].every((i) => on(i, i))) n++;
  if ([...Array(size).keys()].every((i) => on(i, size - 1 - i))) n++;
  return n;
}

// The day the whole card was filled (the latest of the entries that ticked it), or ''.
export function filledOn(crd, got) {
  let last = '';
  for (const sq of crd.squares) {
    if (sq.free) continue;
    const hit = got[sq.id];
    if (!hit) return '';
    if ((hit.w?.date || '') > last) last = hit.w.date;
  }
  return last;
}

// Who won the race: 'me', 'them', 'tie' or '' (nobody yet).
export function winner(myDay, theirDay) {
  if (!myDay && !theirDay) return '';
  if (myDay && theirDay) return myDay < theirDay ? 'me' : myDay > theirDay ? 'them' : 'tie';
  return myDay ? 'me' : 'them';
}

const count = (got) => Object.keys(got).filter((k) => k !== 'free').length;
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const periodName = (p) => (p.length === 4 ? p : new Date(Number(p.slice(0, 4)), Number(p.slice(5)) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
const dayName = (d) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const isOver = (p, today = new Date()) => (p.length === 4 ? Number(p) < today.getFullYear() : p < ym(today));

export const isSecret = () => !!db.getCouple('bingo').prefs?.secret;
const theirSecret = () => !!partner.log()?.couple?.bingo?.prefs?.secret;

let memo = null, version = 0;
db.onChange(() => { version++; });

// Both cards and their ticks for a period.
function both(period) {
  const theirLog = partner.isOn() ? partner.log() : null;
  const key = `${period}|${version}`;
  if (memo && memo.key === key && memo.theirLog === theirLog) return memo.out;
  const myState = db.getState();
  const duo = !!theirLog;
  const myCard = cardFor(period, myState, duo, theirLog, duo ? partner.name() : '');
  const mine = tally(period, { buddy: duo ? partner.name() : '', other: theirLog }, myState, myCard);
  let them = null;
  if (duo) {
    them = db.withState(theirLog, () => {
      const st = db.getState();
      const crd = cardFor(period, st, true, myState, partner.selfName() || '');
      return { card: crd, ...tally(period, { buddy: partner.selfName() || 'you', other: myState }, st, crd) };
    });
  }
  const out = { me: { card: myCard, ...mine, day: filledOn(myCard, mine.got) }, them: them && { ...them, day: filledOn(them.card, them.got), unopened: big.isBig(period) && !savedCard(period, theirLog) } };
  memo = { key, theirLog, out };
  return out;
}

export function homeLine() {
  const p = ym(new Date());
  const { me, them } = both(p);
  const total = me.card.squares.filter((x) => !x.free).length;
  const pn = partner.name();
  const theirs = !them ? '' : them.day ? ` · ${pn} filled theirs!` : theirSecret() ? ` · ${pn} 🤫` : ` · ${pn} ${count(them.got)}`;
  return me.day ? `You filled your card!${theirs}` : `${count(me.got)} of ${total} this month${theirs}`;
}

function grid(crd, got, { open = '', buddy = '', who = 'me', prog = null } = {}) {
  if (crd.big) return bigGrid(crd, got, prog, { open, buddy, who });
  return `<div class="bingo bingo-${crd.size}">${crd.squares.map((x) => {
    const on = !!got[x.id];
    const text = x.text.replace('{buddy}', buddy || 'someone');
    const mark = x.kind === 'mine' ? '<i class="bkind" title="From what you usually watch">★</i>' : x.kind === 'together' ? '<i class="bkind" title="Needs your partner">♥</i>' : x.kind === 'spot' ? '<i class="bkind" title="Spot it on screen, tick it yourself">👀</i>' : '';
    return `<button type="button" class="bsq ${on ? 'on' : ''} ${x.free ? 'free' : ''} ${open === x.id ? 'open' : ''}" data-sq="${esc(x.id)}" data-who="${who}" aria-pressed="${on}"><span>${esc(text)}</span>${x.free ? '' : mark}${on && !x.free ? '<i class="bmark">✓</i>' : ''}</button>`;
  }).join('')}</div>`;
}

// The big yearly board: 100 small squares. On a phone each shows its picture
// and how full it is, and a tap tells what it is and suggests titles; on a wide screen the text fits.
function bigGrid(crd, got, prog, { open, buddy, who }) {
  return `<div class="bingo bingo-10">${crd.squares.map((x) => {
    const on = !!got[x.id], p = prog?.[x.id] || { n: 0, need: x.need };
    const text = x.text.replace('{buddy}', buddy || 'someone');
    const far = on ? 'done' : x.need > 1 ? `${p.n} of ${p.need}` : 'not yet';
    return `<button type="button" class="bsq ${on ? 'on' : ''} ${open === x.id ? 'open' : ''}" data-sq="${esc(x.id)}" data-who="${who}" aria-pressed="${on}" aria-label="${esc(`${text}, ${far}`)}" title="${esc(text)}"><i class="bico" aria-hidden="true">${x.icon}</i><span class="btxt">${esc(text)}</span>${{ mine: '<i class="bkind">★</i>', together: '<i class="bkind">♥</i>', spot: '<i class="bkind">👀</i>' }[x.kind] || ''}${on ? '<i class="bmark">✓</i>' : p.n ? `<i class="bfill" style="width:${Math.round((100 * p.n) / p.need)}%"></i>` : ''}</button>`;
  }).join('')}</div>`;
}

const bigLead = (period, pn) => `1 January to 31 December ${esc(period)}. 100 squares, meant to last most of the year. Tap a square to see what it is and get titles you haven't seen, or read them all in the list below. They tick themselves from the dated entries in your diary, except 👀 things to spot on screen, which you tick yourself.${pn ? ` ${esc(pn)}'s board has no squares in common with yours. Fill yours first to win!` : ''}`;

// The titles that count toward a square of the big board so far.
function counted(sq, list, st) {
  const keys = list.prog[sq.id].keys;
  if (sq.need < 2 || !keys.length) return '';
  return `<br><span class="muted">Counted: ${keys.slice(-12).reverse().map((k) => `<a href="${linkFor(k)}">${esc(st?.movies?.[k]?.title || 'Unknown')}</a>`).join(', ')}${keys.length > 12 ? ` and ${keys.length - 12} more` : ''}</span>`;
}

const SHOWN = { left: 'Still to do', close: 'Started', done: 'Done' };
// Every square of the big board in words, by group.
function bigList(crd, got, prog, { buddy, show, open }) {
  const row = (x) => {
    const p = prog[x.id], on = !!got[x.id];
    return `<li><button type="button" class="brow ${on ? 'on' : ''} ${open === x.id ? 'open' : ''}" data-row="${esc(x.id)}"><i aria-hidden="true">${x.icon}</i><span>${esc(x.text.replace('{buddy}', buddy || 'someone'))}${!on && p.need > 1 ? `<span class="bar"><i style="width:${Math.round((100 * p.n) / p.need)}%"></i></span>` : ''}</span><b>${on ? '✓' : p.need > 1 ? `${p.n}/${p.need}` : ''}</b></button></li>`;
  };
  const wanted = (x) => (show === 'done' ? !!got[x.id] : show === 'close' ? !got[x.id] && prog[x.id].n > 0 : !got[x.id]);
  const list = crd.squares.filter(wanted);
  const share = (x) => prog[x.id].n / prog[x.id].need;
  const body = show === 'close' ? `<ul class="brows">${[...list].sort((a, b) => share(b) - share(a)).map(row).join('')}</ul>`
    : Object.entries(big.GROUPS).map(([g, name]) => { const of = crd.squares.filter((x) => x.group === g), xs = list.filter((x) => x.group === g); return xs.length ? `<h3>${esc(g === 'together' && buddy ? `Together with ${buddy}` : name)} <span class="muted small">${of.filter((x) => got[x.id]).length} of ${of.length}</span></h3><ul class="brows">${xs.map(row).join('')}</ul>` : ''; }).join('');
  return `<section class="blist"><h2>All squares</h2>
    <div class="filter-row" role="group" aria-label="Which squares">${Object.entries(SHOWN).map(([k, t]) => `<button type="button" class="chip ${k === show ? 'sel' : ''}" data-show="${k}">${t} (${crd.squares.filter((x) => (k === 'done' ? got[x.id] : k === 'close' ? !got[x.id] && prog[x.id].n > 0 : !got[x.id])).length})</button>`).join('')}</div>
    ${list.length ? body : `<p class="muted">${show === 'done' ? 'Nothing yet.' : show === 'close' ? 'Nothing started yet.' : 'Every square is done!'}</p>`}</section>`;
}

export function bingoView(view, _, params) {
  const now = new Date();
  const thisYear = String(now.getFullYear()), lastYear = String(now.getFullYear() - 1);
  const choices = [[ym(now), 'This month'], [ym(new Date(now.getFullYear(), now.getMonth() - 1, 1)), 'Last month'], [thisYear, 'This year']];
  // Last year's card stays, with how the race ended.
  if (db.getCouple('bingo')[cardKey(lastYear)] || partner.log()?.couple?.bingo?.[cardKey(lastYear)]) choices.push([lastYear, 'Last year']);
  const asked = params?.get('p') || '';
  // A card can't be opened before its month or year has started.
  let period = /^\d{4}(-\d{2})?$/.test(asked) && asked <= (asked.length === 4 ? thisYear : ym(now)) ? asked : choices[0][0];
  let show = 'left', open = '', openWho = 'me', showTheirs = false;
  // Wait for the partner's log, so the saved card has its together squares.
  const keep = () => { if (!isOver(period, now) && !(partner.isOn() && !partner.log())) keepCard(period, partner.isOn(), partner.log(), partner.isOn() ? partner.name() : ''); };
  let step = '', failed = '';
  // The big board is checked against your log and what's available before it is
  // first shown, which takes a little while.
  const make = () => {
    const other = partner.isOn() ? partner.log() : null;
    if (partner.isOn() && !other) return;
    failed = ''; step = 'Starting…';
    makeBoard(period, other, (n, of) => { step = `${n} of ${of} squares checked`; const el = app.querySelector('#makeStep'); if (el) el.textContent = step; })
      .catch((e) => { failed = e.message === 'NO_KEY' ? 'Add your TMDB token in Settings first.' : "Couldn't reach the film database. Check your connection and try again."; })
      .finally(() => { step = ''; if (!view.dead) render(); });
  };
  // A board made with earlier rules stays up while its unfair squares are swapped.
  let fixing = false;
  const fix = () => {
    const other = partner.isOn() ? partner.log() : null;
    if (fixing || (partner.isOn() && !other)) return;
    fixing = true; // once per visit: without a connection it tries again next time
    makeBoard(period, other).then((n) => { if (n) toast(`${n} ${n === 1 ? 'square' : 'squares'} swapped for fairer ones. The rest of your board is the same.`); if (!view.dead) render(); }).catch(() => {});
  };
  const makingPage = () => {
    if (!step && !failed) make();
    const wait = partner.isOn() && !partner.log();
    app.innerHTML = `<h1>Movie bingo</h1>${chips()}
      <section class="panel"><h2>Making your ${esc(period)} board</h2>
      ${failed ? `<p>${esc(failed)}</p><button type="button" class="btn primary" id="makeAgain">Try again</button>` : `<p>Checking that every square can be done with titles you haven't seen and can watch where you live. This happens once and can take a minute.</p><p class="muted small" id="makeStep" role="status">${wait ? `Getting ${esc(partner.name())}'s log first, so your boards don't share squares.` : esc(step)}</p>`}</section>`;
    bindChips();
    const again = app.querySelector('#makeAgain'); if (again) again.onclick = () => { failed = ''; render(); };
  };
  const chips = () => `<div class="filter-row" role="group" aria-label="Card">${choices.map(([p, name]) => `<button type="button" class="chip ${p === period ? 'sel' : ''}" data-p="${p}">${name}</button>`).join('')}</div>`;
  const bindChips = () => app.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { period = b.dataset.p; open = ''; showTheirs = false; history.replaceState(null, '', `#/bingo?p=${period}`); render(); }));
  // Titles for the open square.
  const ideas = new Map(); // square id -> { list, at, busy, asked }
  const loadIdeas = async (sq) => {
    const x = { list: null, n: 0, failed: false };
    ideas.set(sq.id, x);
    try {
      const seen = find.seenIn(db.getState());
      if (sq.kind === 'together') for (const k of find.seenIn(partner.log())) seen.add(k);
      const late = sq.find.later && { ...sq, find: { ...sq.find, q: { from: `${period}-01-01`, to: `${period}-12-31` } } };
      x.list = await find.whereToWatch(await find.titlesFor(late || sq, seen, 24));
    } catch { x.failed = true; }
    if (!view.dead && open === sq.id) paintIdeas(sq);
  };
  const paintIdeas = (sq) => {
    const el = app.querySelector('#ideas');
    if (!el) return;
    const x = ideas.get(sq.id);
    if (!x) {
      if (!tmdb.hasKey()) { el.innerHTML = ''; return; }
      // Title hunts are fun to work out yourself, so those only show on request.
      if (sq.group === 'title') { el.innerHTML = '<button type="button" class="btn small" id="hint">Give me some ideas</button>'; el.querySelector('#hint').onclick = () => { loadIdeas(sq); paintIdeas(sq); }; return; }
      loadIdeas(sq);
    }
    const y = ideas.get(sq.id);
    if (y.failed) { el.innerHTML = '<p class="muted small">Couldn\'t look up titles. <button type="button" class="link small" id="retry">Try again</button></p>'; el.querySelector('#retry').onclick = () => { ideas.delete(sq.id); loadIdeas(sq); paintIdeas(sq); }; return; }
    if (!y.list) { el.innerHTML = '<p class="muted small">Finding titles you haven\'t seen…</p>'; return; }
    const show8 = y.list.slice(y.n, y.n + 8);
    el.innerHTML = show8.length ? `<h3>${sq.kind === 'together' && partner.isOn() ? 'Neither of you has seen' : "You haven't seen"}</h3><ul class="grid ideas">${show8.map(({ it, where }) => `<li><a href="${linkFor(find.keyOf(it))}">${poster(it.posterPath, it.title)}<b>${esc(it.title)}</b><span class="muted small">${esc(it.year)} · ${esc(where)}</span></a></li>`).join('')}</ul>${y.list.length > 8 ? '<button type="button" class="btn small" id="moreIdeas">Show others</button>' : ''}`
      : '<p class="muted small">Nothing you haven\'t seen is available right now.</p>';
    const more = el.querySelector('#moreIdeas'); if (more) more.onclick = () => { y.n = y.n + 8 >= y.list.length ? 0 : y.n + 8; paintIdeas(sq); };
  };
  const render = () => { draw(); paintTest(); };
  const draw = () => {
    if (big.isBig(period) && !isOver(period, now) && !savedCard(period, db.getState())) { makingPage(); return; }
    if (big.isBig(period) && !isOver(period, now) && big.outdated(savedCard(period, db.getState()))) fix();
    keep();
    const { me, them } = both(period);
    const pn = partner.isOn() ? partner.name() : '';
    const total = me.card.squares.filter((x) => !x.free).length;
    const over = isOver(period, now);
    const canSee = !!them && (over || !!them.day);
    const win = them ? winner(me.day, them.day) : '';
    const myLines = lines(me.card, me.got);
    let race = '';
    if (them) {
      const theirLine = them.unopened ? `${esc(pn)} hasn't opened this year's board yet.` : them.day ? `${esc(pn)} filled their card on ${esc(dayName(them.day))}.` : theirSecret() && !over ? `${esc(pn)} is keeping their progress secret 🤫` : `${esc(pn)}: <b>${count(them.got)}</b> of ${them.card.squares.filter((x) => !x.free).length}`;
      const verdict = win === 'me' ? '🏆 You won the race!' : win === 'them' ? `🏆 ${esc(pn)} won the race.` : win === 'tie' ? '🏆 You both filled your cards on the same day!' : '';
      race = `<section class="panel bingo-race">${verdict ? `<p class="bingo-verdict">${verdict}</p>` : ''}<p>${theirLine}</p>
        ${canSee ? `<button type="button" class="btn small" id="theirs">${showTheirs ? 'Hide' : 'Show'} ${esc(pn)}'s card</button>` : `<p class="muted small">You'll see ${esc(pn)}'s card when they fill it or the ${period.length === 4 ? 'year' : 'month'} is over.</p>`}
        ${showTheirs && canSee ? grid(them.card, them.got, { prog: them.prog, buddy: partner.selfName() || 'you', who: 'them', open: openWho === 'them' ? open : '' }) : ''}
        <label class="check small"><input type="checkbox" id="secret" ${isSecret() ? 'checked' : ''}> Keep my progress secret from ${esc(pn)}</label>
        <p class="muted small">${isSecret() ? `${esc(pn)} only sees that you're playing, until you fill your card.` : `${esc(pn)} sees how many squares you have, but never which.`}</p></section>`;
    }
    const list = openWho === 'them' ? them : me;
    const sq = list?.card.squares.find((x) => x.id === open);
    const hit = sq && list.got[sq.id];
    const st = openWho === 'them' ? partner.log() : db.getState();
    const kindText = (x) => (x.kind === 'mine' ? (openWho === 'them' ? `from what ${pn} usually watches` : 'from what you usually watch') : x.kind === 'together' ? (openWho === 'them' ? 'needs you' : `needs ${pn}`) : x.kind === 'spot' ? 'spot it on screen and tick it yourself' : 'for anyone');
    // Titles in the diary for this card, newest first, to say where a spot square was seen.
    const seenNow = [...new Map([...db.getState().watches].filter((w) => (w.date || '').startsWith(period)).sort(db.byDateDesc).map((w) => [w.movieId, db.getState().movies[w.movieId]?.title || 'Unknown'])).entries()].slice(0, 40);
    const spotForm = () => (over ? '<span class="muted">not spotted</span>' : `<span class="spot-form"><label class="sr-only" for="spotIn">Seen in</label><select id="spotIn">${seenNow.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}<option value="">Something else</option></select> <button type="button" class="btn small primary" id="spot">Spotted it!</button></span>`);
    const habitMonth = month.isHabitMonth(period);
    const because = sq && habitMonth && openWho === 'me' ? month.why(sq, entries(db.getState()), period, { buddy: pn, other: partner.log() }) : '';
    const reason = because ? `<br><span class="muted">${esc(because)}</span>` : '';
    app.innerHTML = `<h1>Movie bingo</h1>
      ${chips()}
      <p class="muted small lead">${me.card.big ? bigLead(period, pn) : `${esc(periodName(period))}. Your own card${habitMonth ? ', made from your diary so it fits in a normal month for you' : ''}: ★ squares come from what you usually watch${pn ? `, ♥ squares need ${esc(pn)}` : ''}, 👀 squares are ${habitMonth ? 'common things to spot on screen, in a film or an episode' : 'things to spot on screen, the rest are for anyone'}. All but 👀 tick themselves from your diary.${pn ? ` ${esc(pn)} has a different card. Fill yours first to win!` : ' Can you fill the whole card?'}`}</p>
      <div class="bingo-score"><span><b>${count(me.got)}</b> of ${total}${me.day ? ` · <b class="bingo-word">FULL CARD!</b>` : myLines ? ` · ${myLines === 1 ? '1 line' : `${myLines} lines`}` : ''}</span></div>
      ${grid(me.card, me.got, { prog: me.prog, buddy: pn, open: openWho === 'me' ? open : '' })}
      ${sq && sq.hand && openWho === 'me' ? `<div class="small bingo-detail"><b>${esc(sq.text)}</b> (${esc(kindText(sq))}): ${hit ? `spotted${hit.w.movieId ? ` in <a href="${linkFor(hit.w.movieId)}">${esc(st?.movies?.[hit.w.movieId]?.title || 'Unknown')}</a>` : ''} on ${esc(dayName(hit.w.date))} <button type="button" class="link small" id="unspot">Undo</button>` : spotForm()}${reason}</div>`
      : sq && !sq.free ? `<p class="small bingo-detail"><b>${esc(sq.text.replace('{buddy}', openWho === 'them' ? (partner.selfName() || 'you') : pn || 'someone'))}</b> (${esc(kindText(sq))}): ${hit ? `${hit.w ? `<a href="${linkFor(hit.w.movieId)}">${esc(st?.movies?.[hit.w.movieId]?.title || 'Unknown')}</a> on ${esc(dayName(hit.w.date))}` : 'done'}` : sq.need > 1 ? `${list.prog[sq.id].n} of ${sq.need}` : 'not yet'}${list.card.big ? counted(sq, list, st) : ''}${reason}</p><div id="ideas"></div>` : `<p class="small muted bingo-detail">${me.card.big ? 'Tap a square to see what it is and how far you are.' : 'Tap a square to see what ticked it.'} 👀 squares you tick yourself when you spot them.</p>`}
      ${race}
      ${me.card.big ? bigList(me.card, me.got, me.prog, { buddy: pn, show, open: openWho === 'me' ? open : '' }) : ''}`;
    bindChips();
    if (sq?.find && openWho === 'me' && !hit && !over) paintIdeas(sq);
    app.querySelectorAll('[data-sq]').forEach((b) => (b.onclick = () => { const same = open === b.dataset.sq && openWho === b.dataset.who; open = same ? '' : b.dataset.sq; openWho = b.dataset.who; render(); }));
    app.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => { show = b.dataset.show; render(); }));
    app.querySelectorAll('[data-row]').forEach((b) => (b.onclick = () => { open = b.dataset.row; openWho = 'me'; render(); app.querySelector('.bingo-detail')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }));
    const t = app.querySelector('#theirs'); if (t) t.onclick = () => { showTheirs = !showTheirs; render(); };
    const sp = app.querySelector('#spot');
    if (sp) sp.onclick = () => { db.setCouple('bingo', `${period}|${open}`, { key: app.querySelector('#spotIn').value, date: todayStr(), off: false }); };
    const un = app.querySelector('#unspot');
    if (un) un.onclick = () => { const id = `${period}|${open}`; const prev = db.getCouple('bingo')[id]; db.setCouple('bingo', id, { ...prev, off: true }); toast('Unticked', () => db.setCouple('bingo', id, { ...prev, off: false })); };
    const sc = app.querySelector('#secret'); if (sc) sc.onchange = () => db.setCouple('bingo', 'prefs', { secret: sc.checked });
  };
  // In December: try next year's board before it opens.
  const next = String(now.getFullYear() + 1);
  const test = { busy: false, step: '', text: '', failed: '' };
  const paintTest = () => {
    if (now.getMonth() !== 11 || !big.isBig(next)) return;
    let el = app.querySelector('#boardTest');
    if (!el) { el = document.createElement('section'); el.id = 'boardTest'; el.className = 'panel'; app.append(el); }
    const wait = partner.isOn() && !partner.log();
    el.innerHTML = `<h2>The ${next} board</h2>
      <p class="small">It opens on 1 January. You can test now that it fills up with films you haven't seen and can watch where you live. Nothing is saved, and the squares on your board stay a surprise.</p>
      ${test.busy ? `<p class="muted small" id="testStep" role="status">${esc(test.step)}</p>` : ''}${test.failed ? `<p class="small">${esc(test.failed)}</p>` : ''}
      ${test.text ? `<pre class="test-report">${esc(test.text)}</pre>` : ''}
      <div class="row"><button type="button" class="btn" id="testBoard" ${test.busy || wait ? 'disabled' : ''}>${test.text ? 'Test again' : 'Test my board'}</button>${test.text ? '<button type="button" class="btn" id="copyTest">Copy result</button>' : ''}</div>
      ${test.text ? '<p class="muted small">Squares that were left out are replaced by others, so there is nothing you need to do.</p>' : ''}`;
    el.querySelector('#testBoard').onclick = async () => {
      Object.assign(test, { busy: true, step: 'Starting…', text: '', failed: '' });
      paintTest();
      try {
        const res = await testBoards(next, partner.isOn() ? partner.log() : null, (n, of) => { test.step = `${n} of ${of} squares checked`; const p = app.querySelector('#testStep'); if (p) p.textContent = test.step; });
        test.text = testReport(next, res, partner.name());
      } catch (e) { test.failed = e.message === 'NO_KEY' ? 'Add your TMDB token in Settings first.' : "Couldn't reach the film database. Check your connection and try again."; }
      test.busy = false;
      if (!view.dead) paintTest();
    };
    const copy = el.querySelector('#copyTest');
    if (copy) copy.onclick = async () => {
      try { await navigator.clipboard.writeText(test.text); toast('Result copied'); }
      catch { getSelection().selectAllChildren(el.querySelector('.test-report')); toast('Selected. Copy it from here.'); }
    };
  };
  view.refresh = render;
  view.partner = true;
  render();
}
