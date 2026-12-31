// The monthly bingo card from January 2027 on: every square has to fit in an
// ordinary month for the person who gets it. (js/bingo.js draws it.)
//
// Each possible square is tried on that person's own diary from the last three
// months: on how many days would it have been ticked? Only squares that would
// have come up about once a month or more get on the card. When the diary is
// too short to fill a card, titles marked as seen without a date help out:
// what share of them fits, times how often this person watches at all.
//
// 👀 squares are only common things, and only from the kind of titles this
// person watches often, so there are many chances to see each one.
// How many ♥ squares there are follows how often the two watch together.

import * as db from './db.js';

export const MONTH_FROM = '2027-01';
export const isHabitMonth = (period) => period.length === 7 && period >= MONTH_FROM;
export const V = 2; // saved with the card, to tell it from one made the old way
const SIZE = 4;

const RECENT = 90, SHORT = 15;  // look 90 days back, or a year if that holds under 15 entries
const OFTEN = 6;                // days a month: more than this ticks itself early
const CHANCES = 4;              // days a month with titles where a 👀 square could turn up

const film = (e) => !db.isTv(e.w.movieId);
const pad = (n) => String(n).padStart(2, '0');
const shift = (d, n) => { const t = new Date(`${d}T12:00`); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 864e5);

// ---- Counting squares, with the number set from how much you usually watch ------------

const COUNTS = {
  days: { text: (n) => `Watch something on ${n} different days`, of: (e) => e.w.date },
  films: { text: (n) => `Watch ${n} different films`, of: (e) => (film(e) ? e.w.movieId : null) },
  shows: { text: (n) => `Episodes of ${n} different shows`, of: (e) => (film(e) ? null : e.w.movieId) },
};
// More of the same: a square this person ticks a lot, on several days (m:on:5:p:tvg:Crime).
const onDays = (sq, ctx) => ({ text: (n) => `${sq.text} on ${n} different days`, of: (e) => (sq.test(e, ctx) ? e.w.date : null) });
// A square from its id (m:days:12), for new cards and saved ones. find: another square by its id.
export function countSquare(id, find = () => null) {
  const [, what, n, ...rest] = id.split(':');
  const base = what === 'on' ? find(rest.join(':')) : null;
  const need = Number(n);
  const c = base?.test ? onDays(base) : COUNTS[what];
  if (!c || !need) return null;
  const of = (ctx) => (base?.test ? onDays(base, ctx).of : c.of);
  const count = (es, ctx = {}) => new Set(es.map(of(ctx)).filter(Boolean)).size;
  return { id, text: c.text(need), need, count, all: (es, ctx = {}) => { const seen = new Set(), fn = of(ctx); for (const e of es) { const v = fn(e); if (v) seen.add(v); if (seen.size >= need) return e; } return null; } };
}

// Squares only monthly cards have, mostly for people who watch more shows than films.
const longest = (es) => { let run = 0, last = ''; for (const d of [...new Set(es.map((e) => e.w.date))].sort()) { run = last && shift(last, 1) === d ? run + 1 : 1; last = d; if (run >= 3) return es.find((e) => e.w.date === d); } return null; };
const pile = (es, key, n) => { const sum = new Map(); for (const e of es) if (!film(e)) { const k = key(e); sum.set(k, (sum.get(k) || 0) + db.rangeSize(e.w.eps)); if (sum.get(k) >= n) return e; } return null; };
export const EXTRA = [
  { id: 'mo:row', text: 'Watch something three days in a row', span: 3, all: longest },
  { id: 'mo:eps3', text: '3 episodes in one day', all: (es) => pile(es, (e) => e.w.date, 3) },
  { id: 'mo:same', text: '5 episodes of the same show', span: 14, all: (es) => pile(es, (e) => e.w.movieId, 5) },
  { id: 'mo:new', text: 'An episode of a show from the last three years', test: (e, c) => !film(e) && Number(e.m?.year) >= Number(c.year) - 3 },
  { id: 'mo:older', text: 'An episode of a show that started over ten years ago', test: (e, c) => !film(e) && Number(e.m?.year) > 0 && Number(e.m.year) < Number(c.year) - 10 },
];

// ---- 👀 squares that turn up often, and where -------------------------------------------

const TENSE = ['Crime', 'Thriller', 'Mystery', 'Horror'];
const ACTION = ['Action', 'Action & Adventure', 'War'];
// Genres where it is common; null: in nearly anything.
const COMMON = {
  's:dies': [...TENSE, ...ACTION], 's:miss': ACTION, 's:chase': [...ACTION, 'Crime', 'Thriller'],
  's:monologue': ACTION, 's:betrayal': ['Crime', 'Thriller', ...ACTION], 's:gasp': ['Horror', 'Thriller', 'Mystery'],
  's:nosignal': ['Horror', 'Thriller'], 's:split': ['Horror', 'Mystery'], 's:slowmo': [...ACTION, 'Romance'],
  's:animal': ['Family', 'Animation', 'Kids'],
  's:untouched': null, 's:hangup': null, 's:overhear': null, 's:late': null, 's:asleep': null, 's:news': null, 's:lie': null,
};
const COMMON_KIND = ['k:wrist', 'k:fall', 'k:soju', 'k:piggy', 'a:power', 'a:attack', 'r:friends', 'r:cry', 'r:storm', 'r:twist'];
const KIND = {
  kdrama: (e) => !film(e) && e.m?.originalLanguage === 'ko' && !(e.m?.genres || []).includes('Reality'),
  anime: (e) => e.m?.originalLanguage === 'ja' && (e.m?.genres || []).includes('Animation'),
  reality: (e) => (e.m?.genres || []).includes('Reality'),
};
// Which diary entries are a chance to spot it, or null if it isn't for monthly cards.
export function chanceOf(sq) {
  if (COMMON_KIND.includes(sq.id)) return KIND[sq.for];
  if (!(sq.id in COMMON)) return null;
  const g = COMMON[sq.id];
  return g ? (e) => (e.m?.genres || []).some((x) => g.includes(x)) : () => true;
}

// ---- Looking back -----------------------------------------------------------------------

// The diary entries to judge by, and how many months they cover.
export function lookBack(es, period) {
  const start = `${period}-01`;
  const before = es.filter((e) => e.w.date && e.w.date < start);
  let list = before.filter((e) => e.w.date >= shift(start, -RECENT)), most = RECENT;
  if (list.length < SHORT) { list = before.filter((e) => e.w.date >= shift(start, -365)); most = 365; }
  const first = list.reduce((a, e) => (e.w.date < a ? e.w.date : a), start);
  const span = Math.min(most, Math.max(30, daysBetween(first, start)));
  return { list, span, months: span / 30 };
}

// The days a square would have been ticked, and by which entries. A rewatch
// never counts here: it says nothing about finding something new.
export function wouldTick(sq, list, ctx = {}) {
  const fresh = list.filter((e) => !e.rewatch);
  const days = new Set(), by = new Set();
  if (sq.all) {
    for (const d of new Set(fresh.map((e) => e.w.date))) {
      const end = shift(d, (sq.span || 1) - 1);
      if (sq.all(fresh.filter((e) => e.w.date >= d && e.w.date <= end), ctx)) { days.add(d); by.add(d); }
    }
  } else for (const e of fresh) if (sq.test(e, { ...ctx, year: e.w.date.slice(0, 4) })) { days.add(e.w.date); by.add(e.w.id); }
  return { days: days.size, by };
}

const alike = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1) >= 0.8; };
const groupOf = (id) => (id.startsWith('p:') ? id.split(':')[1] : '');
const MOST = { g: 3, tvg: 3, svc: 2, dec: 2, lang: 2, tvlang: 2 };

// ---- The card ---------------------------------------------------------------------------

// es: all diary entries, oldest first. squares: { general, together, spots } to
// choose from. describe(key, m): the habit squares a title fits. keep: squares to
// carry over from a card made the old way.
export function build(period, { state, es, squares, describe, count, shuffle, duo, ctx, keep = [] }) {
  const { list, months } = lookBack(es, period);
  const total = SIZE * SIZE;
  const out = [...keep].slice(0, total);
  const has = (x) => out.some((y) => y.id === x.id || y.text === x.text);
  const rate = (fn) => new Set(list.filter(fn).map((e) => e.w.date)).size / months;

  // Things to spot: two from what this person watches a lot, the rest from anything.
  const spots = squares.spots.map((x) => ({ ...x, kind: 'spot', hand: true, chance: chanceOf(x) })).filter((x) => x.chance && !has(x));
  const everywhere = (x) => COMMON[x.id] === null;
  const fits = shuffle(spots.filter((x) => !everywhere(x) && rate(x.chance) >= CHANCES)).slice(0, 2);
  const spotted = [...fits, ...shuffle(spots.filter(everywhere))].slice(0, Math.max(0, 3 - out.filter((x) => x.kind === 'spot').length));

  // With the partner: more squares the more often they watch together.
  let together = [];
  if (duo) {
    const often = rate((e) => squares.together[0].test(e, ctx));
    const n = (often >= 4 ? 3 : often >= 2 ? 2 : 1) - out.filter((x) => x.kind === 'together').length;
    const known = squares.together.filter((x) => !has(x)).map((x) => ({ ...x, kind: 'together', days: wouldTick(x, list, ctx).days }));
    const good = shuffle(known.filter((x) => x.days / months >= 1));
    together = (good.length || n < 1 ? good : known).slice(0, good.length ? Math.max(0, n) : 1);
    // Often together, but always the same way: the same on several days.
    if (often >= 4 && n > 0 && together.length < n) together.push({ ...count(`m:on:${Math.min(8, Math.floor(often * 0.6))}:t:with`), kind: 'together' });
  }
  out.push(...spotted, ...together);
  const add = (x, kind) => { if (out.length < total && !has(x)) { out.push({ ...x, kind }); return true; } return false; };

  // What the diary would have ticked. In spring, "a film from this year" is still hard to find.
  const pool = new Map(squares.general.filter((x) => x.id !== 'new' || period.slice(5) > '03').map((x) => [x.id, x]));
  const titles = new Set([...list.map((e) => e.w.movieId)]);
  for (const k of titles) if (state.movies[k]) for (const x of describe(k, state.movies[k])) pool.set(x.id, x);
  for (const e of list) if (e.w.service) for (const x of describe.service(e.w.service)) pool.set(x.id, x);
  const tried = [...pool.values()].sort((a, b) => a.id.localeCompare(b.id)).map((x) => ({ ...x, ...wouldTick(x, list, ctx) }));
  const mine = shuffle(tried.filter((x) => x.days >= 2 && x.days / months >= 1));
  const often = mine.filter((x) => x.days / months > OFTEN), some = mine.filter((x) => x.days / months <= OFTEN);

  // A target for the month, a bit under what is normal for this person.
  const month = list.filter((e) => e.w.date >= shift(`${period}-01`, -30));
  const usual = { days: rate(() => true), films: new Set(list.filter((e) => film(e) && !e.rewatch).map((e) => e.w.movieId)).size / months, shows: new Set(month.filter((e) => !film(e)).map((e) => e.w.movieId)).size };
  for (const [what, n] of Object.entries(usual)) { const need = Math.floor(n * 0.7); if (need >= 2) add(count(`m:${what}:${Math.min(need, 20)}`), 'mine'); }

  const picked = [];
  const take = (xs, max, strict) => {
    let n = 0;
    for (const x of xs) {
      if (n >= max || out.length >= total) break;
      const g = groupOf(x.id);
      if (strict && ((MOST[g] && picked.filter((y) => groupOf(y.id) === g).length >= MOST[g]) || picked.some((y) => !y.all === !x.all && alike(x.by, y.by)))) continue;
      if (add(x, 'mine')) { picked.push(x); n++; }
    }
  };
  take(often, 4, true);
  take(some, total, true);
  take(often, total, true);
  // Not much variety: more of what they do watch.
  for (const x of [...often, ...some]) { const need = Math.min(10, Math.floor((x.days / months) * 0.6)); if (x.test && need >= 2) add(count(`m:on:${need}:${x.id}`), 'mine'); }
  take([...some, ...often], total, false);

  // A short diary: go by everything marked as seen, and how often they watch films and shows.
  if (out.length < total) {
    const fake = Object.keys(state.movies).filter((k) => { const l = state.library[k]; return l?.seen || Object.keys(l?.eps || {}).length || titles.has(k); }).map((k) => ({ w: { movieId: k, date: '' }, m: state.movies[k] }));
    const taste = new Map();
    for (const e of fake) for (const x of describe(e.w.movieId, e.m)) { const t = taste.get(x.id) || { ...x, n: 0, tv: !film(e) }; t.n++; taste.set(x.id, t); }
    const size = { true: fake.filter((e) => !film(e)).length, false: fake.filter(film).length };
    const pace = { true: rate((e) => !film(e)), false: rate(film) };
    const likely = [...taste.values()].map((x) => ({ ...x, chance: (x.n / size[x.tv]) * pace[x.tv] })).filter((x) => x.n >= 3 && x.chance >= 1);
    for (const x of likely.sort((a, b) => b.chance - a.chance || a.id.localeCompare(b.id))) add(x, 'mine');
    // Then what comes up less than once a month, most often first.
    for (const x of tried.filter((y) => y.days >= 2).sort((a, b) => b.days - a.days || a.id.localeCompare(b.id))) add(x, 'mine');
    // Still room: easy ones for anybody, films last for someone who only watches shows.
    const easy = [
      ...describe('tv:0', { genres: ['Comedy', 'Crime', 'Mystery'] }), ...squares.general.filter((x) => ['pilot', 'binge', 'mo:row', 'mo:eps3', 'mo:same', 'mo:new'].includes(x.id)),
      ...describe('0', { genres: ['Comedy', 'Thriller', 'Action', 'Adventure', 'Crime', 'Romance', 'Family'], year: '2010' }), ...describe('0', { year: '2000' }),
      ...squares.general.filter((x) => ['franchise', 'short', 'double'].includes(x.id)),
    ];
    const showsOnly = pace.true > 0 && !pace.false;
    for (const x of showsOnly ? easy : shuffle(easy)) add(x, 'any');
  }
  return { size: SIZE, squares: shuffle(out) };
}

// Why a square is on the card, in one sentence for its owner.
export function why(sq, es, period, ctx) {
  const { list, span } = lookBack(es, period);
  const when = span >= 80 && span <= RECENT ? 'three months' : `${span} days`;
  const n = (x) => `${x} ${x === 1 ? 'day' : 'days'}`;
  const tail = `in the ${when} before this card`;
  if (sq.kind === 'spot') {
    const fn = chanceOf(sq);
    const d = fn ? new Set(list.filter(fn).map((e) => e.w.date)).size : 0;
    return d ? `Films and episodes both count. You watched something where it could turn up on ${n(d)} ${tail}.` : 'Films and episodes both count.';
  }
  if (sq.need) return 'The number is a bit under what is normal for you.';
  if (!sq.test && !sq.all) return '';
  const d = wouldTick(sq, list, ctx).days;
  return d ? `Your diary would have ticked this on ${n(d)} ${tail}.` : sq.kind === 'mine' ? 'It fits the titles you have marked as seen.' : '';
}
