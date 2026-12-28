// Films (and shows) for a square of the big yearly bingo board: titles you
// haven't seen that can be watched in your region right now, streaming, to
// rent or to buy (TMDB, from JustWatch). Used twice: a tap on a square
// suggests some, and before a board is saved every square is checked this way,
// so none needs a rewatch or a film you can't get hold of.
//
// A square's "find" (js/bingo-year.js) says how to look:
//   kind      'movie' (left out) or 'tv'
//   q         tmdb.discover options
//   keywords  TMDB keyword names, any of them
//   director  a name; person: a TMDB id (films they direct or have a main part in)
//   scan      go through the best known films and keep those that pass the
//             square's own test (for words and letters in titles)
//   later     not checked beforehand: this year's titles aren't out yet

import * as tmdb from './tmdb.js';
import { norm as svcNorm, myServices } from './streams.js';

const PAGES = 10;       // 200 titles for one square is plenty
const SCAN_PAGES = 60;  // title squares: the 1,200 best known films to be had in the region,
const SCAN_BLOCKS = 5;  // then the next 1,200 and so on, up to 6,000, while too few fit
const DAY = 864e5;

// How many unseen titles must be there: some to spare, since titles come and go.
export const roomFor = (need) => (need <= 2 ? need + 2 : Math.ceil(need * 1.5));

// Titles someone has seen, with or without a date.
export function seenIn(state) {
  const out = new Set((state?.watches || []).map((w) => String(w.movieId)));
  for (const [k, e] of Object.entries(state?.library || {})) if (e.seen || Object.values(e.eps || {}).some((v) => v?.r)) out.add(k);
  return out;
}
export const keyOf = (it) => (it.kind === 'tv' ? `tv:${it.id}` : String(it.id));

// Run fn over list, a few at a time.
export async function each(list, fn, n = 8) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); }));
}

// Answers are kept while the app is open. A failed one is asked again next time.
const mem = new Map();
function once(key, fn) {
  const k = `${tmdb.getRegion()}|${key}`;
  const hit = mem.get(k);
  if (hit && Date.now() - hit.at < DAY) return hit.p;
  const p = fn();
  mem.set(k, { at: Date.now(), p });
  p.catch(() => mem.delete(k));
  return p;
}

const page = (kind, q, n) => once(`${kind}|${JSON.stringify(q)}|${n}`, () => tmdb.discover(kind, { available: true, ...(kind === 'movie' ? { runtimeMin: 45 } : {}), ...q }, n));

// Films for the title squares, best known first, a block of pages at a time.
// TMDB can't search on "starts with Y", so the titles have to be read. Someone
// who has seen most of the famous ones needs more than the first block.
const block = (n) => once(`scan|${n}`, async () => {
  const first = await page('movie', {}, n * SCAN_PAGES + 1);
  const pages = [first];
  await each(Array.from({ length: Math.max(0, Math.min(SCAN_PAGES, first.totalPages - n * SCAN_PAGES) - 1) }, (_, i) => i + 1), async (k) => { pages[k] = await page('movie', {}, n * SCAN_PAGES + 1 + k); });
  return { results: pages.flatMap((r) => r?.results || []), last: first.totalPages <= (n + 1) * SCAN_PAGES };
});

async function scan(sq, fresh, enough) {
  const out = new Map();
  // Suggestions can stop at a handful; a check needs as many as it asks for.
  const stop = Math.min(enough, Math.max(8, roomFor(sq.need)));
  for (let n = 0; n < SCAN_BLOCKS; n++) {
    const b = await block(n);
    for (const it of b.results) if (fresh(it) && sq.test({ w: { movieId: keyOf(it) }, m: it }, {})) out.set(it.id, it);
    if (out.size >= stop || b.last) break;
  }
  return [...out.values()].slice(0, enough);
}

const keywordId = (name) => once(`kw|${name}`, () => tmdb.keywordId(name));
const personId = (name) => once(`person|${name}`, () => tmdb.explainPerson(name).then((p) => (p?.same ? p.id : null)));

// Unseen titles for a square, best known first, stopping once there are `enough`.
export async function titlesFor(sq, seen, enough = 24) {
  const f = sq.find;
  if (!f) return [];
  const kind = f.kind || 'movie';
  const fresh = (it) => !seen.has(keyOf(it));
  if (f.scan) return scan(sq, fresh, enough);
  const q = { ...f.q };
  let keep = null;
  if (f.keywords) {
    const ids = (await Promise.all(f.keywords.map(keywordId))).filter(Boolean);
    if (!ids.length) return [];
    q.keywords = ids.join('|');
  }
  if (f.director || f.person) {
    const id = f.person || await personId(f.director);
    if (!id) return [];
    const p = await tmdb.person(id);
    // Only what the square itself counts: directing, or one of the 12 cast members kept with a film.
    keep = new Set([...p.movieCrew.filter((c) => c.job === 'Director'), ...(f.person ? p.movieCast.filter((c) => c.order != null && c.order < 12) : [])].map((c) => c.id));
    if (f.person) q.people = id; else q.crew = id;
  }
  const out = new Map();
  for (let n = 1; n <= PAGES; n++) {
    const r = await page(kind, q, n);
    for (const it of r.results) if (fresh(it) && (!keep || keep.has(it.id))) out.set(it.id, it);
    if (out.size >= enough || n >= r.totalPages) break;
  }
  return [...out.values()].slice(0, enough);
}

// Which of these squares can be done with unseen titles: a Set of ids.
// seenFor(sq) gives the titles that don't count as new for it. onStep(done, total, sq, found): found is how many turned up, null if the lookup failed.
// Throws when TMDB can't be reached, so a bad connection never decides a board.
export async function doable(squares, seenFor, onStep = () => {}) {
  if (!tmdb.hasKey()) throw new Error('NO_KEY');
  const ok = new Set();
  let done = 0, failed = 0;
  await each(squares, async (sq) => {
    const room = roomFor(sq.need);
    let got = null;
    for (let i = 0; i < 2 && !got; i++) { try { got = await titlesFor(sq, seenFor(sq), room); } catch { /* once more */ } }
    if (!got) failed++;
    else if (got.length >= room) ok.add(sq.id);
    onStep(++done, squares.length, sq, got ? got.length : null);
  });
  if (failed > squares.length / 10) throw new Error('OFFLINE');
  return ok;
}

// Where each title can be watched, your own services first, then other
// streaming, then rent and buy. Titles that turn out to be nowhere are left out.
export async function whereToWatch(items) {
  const mine = new Set(myServices().map(svcNorm));
  const out = [];
  await each(items.map((it, i) => [it, i]), async ([it, i]) => {
    let v;
    try { v = await tmdb.providers(keyOf(it)); } catch { return; }
    const own = v.stream.find((p) => mine.has(svcNorm(p.name)));
    const [rank, where] = own ? [0, own.name] : v.stream.length ? [1, v.stream[0].name] : v.rent.length ? [2, `Rent: ${v.rent[0].name}`] : v.buy.length ? [3, `Buy: ${v.buy[0].name}`] : [9, ''];
    if (rank < 9) out.push({ it, where, rank, i });
  }, 6);
  return out.sort((a, b) => a.rank - b.rank || a.i - b.i);
}
