// Couple features on top of shared viewing (see partner.js): movie night
// picker, taste match, recommendations, watched together, shared goals,
// couple badges and "they might like this" suggestions.
//
// Each person can only write their own log, so everything one of you sends
// the other lives in the sender's log, under state.couple, and the other side
// reads it through the read-only link:
//
//   couple.recs[id]     a title you recommend to them: { id, key, note, title,
//                       year, posterPath, at, deleted }.
//   couple.answers[id]  what you did with something of theirs: "r:<recId>" for
//                       one of their recommendations ("added", "seen", "no"),
//                       "w:<watchId>" for one of their watched-together entries
//                       ("logged", with mine = your entry's id; "skip"; or
//                       "later": don't pop up again, but keep it on Home).
//   couple.goals[year]  a shared goal: { titles, films, episodes }. titles =
//                       films and seasons finished together; episodes is no
//                       longer offered but kept if saved earlier. The newest of the
//                       two logs counts, so either of you can set it.
//   couple.services.ours  { names: [...] } streaming services you have.
//
// "Watched together" needs nothing new: a diary entry with their name under
// "With" counts. When they log one with your name, your app asks you to log it
// too, with their date, place and service filled in.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as partner from './partner.js';
import * as browseUi from './browse.js';
import * as stats from './stats.js';
import { norm as svcNorm } from './streams.js';
import { TIERS, card as badgeCard } from './badges.js';
import { app, modal, esc, fmtDate, plural, epLabel, linkFor, poster, stars, fmtScore, fmtRuntime, toast } from './ui.js';

const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const theirs = () => partner.log();
const theirCouple = (part) => theirs()?.couple?.[part] || {};
const who = () => esc(partner.name());
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const metaOf = (k) => partner.snap(k) || { title: 'Unknown' };
const runtimeOf = (m) => (m?.kind === 'tv' ? m.episodeRuntime || 0 : m?.runtime || 0);

// ---- Watched together -----------------------------------------------------------

const withName = (w, n) => !!n && (w.with || []).some((x) => sameName(x, n));

// Two diary entries are the same evening if they are the same title (and the
// same episodes) within a day of each other.
function samePair(a, b) {
  if (a.movieId !== b.movieId || days(a.date, b.date) > 1) return false;
  if (!db.isTv(a.movieId)) return true;
  if (Number(a.season) !== Number(b.season)) return false;
  const x = new Set(db.parseRanges(a.eps));
  return db.parseRanges(b.eps).some((e) => x.has(e));
}

// One of you logged this entry from the other's prompt. That keeps the two
// together even if the date was changed along the way.
function linked(mineId, theirId) {
  const a = db.getCouple('answers')['w:' + theirId], b = theirCouple('answers')['w:' + mineId];
  return (a?.status === 'logged' && a.mine === mineId) || (b?.status === 'logged' && b.mine === theirId);
}
const paired = (mine, their) => samePair(mine, their) || linked(mine.id, their.id);

let tMemo = null;
// Every watch you had together: yours with their name, plus theirs with yours
// that you haven't logged a matching entry for.
export function togetherWatches() {
  const mine = db.getState();
  const data = theirs();
  if (tMemo && tMemo.mine === mine && tMemo.data === data && tMemo.n === mine.watches.length && tMemo.v === version) return tMemo.out;
  const pName = partner.name(), me = partner.selfName();
  const out = mine.watches.filter((w) => withName(w, pName)).map((w) => ({ ...w, from: 'me' }));
  for (const w of data?.watches || []) {
    if (!withName(w, me)) continue;
    if (out.some((x) => paired(x, w))) continue;
    out.push({ ...w, from: 'them' });
  }
  out.sort(db.byDateDesc);
  tMemo = { mine, data, n: mine.watches.length, v: version, out };
  return out;
}
let version = 0;
db.onChange(() => { version++; });

export const togetherCount = () => (partner.log() ? togetherWatches().length : 0);

// Their entries with your name that you haven't logged or skipped, if they were
// added in the last 60 days. It goes by when they logged it, not the watch date,
// so an old evening they only now remembered counts too. Episodes of one season
// from the same evening come as one item; ids holds every entry behind it.
export function pendingTogether() {
  const data = theirs();
  const me = partner.selfName();
  if (!data || !me) return [];
  const mine = db.getState().watches;
  const answers = db.getCouple('answers');
  const since = Date.now() - 60 * 864e5;
  const done = (w) => ['logged', 'skip'].includes(answers['w:' + w.id]?.status);
  const out = new Map();
  for (const w of [...(data.watches || [])].sort(db.byDateDesc)) {
    if (!w.date || !withName(w, me) || !(Date.parse(w.updatedAt || w.createdAt || w.date) >= since)) continue;
    if (done(w) || mine.some((x) => paired(x, w))) continue;
    const id = db.isTv(w.movieId) ? [w.movieId, w.season, w.date, ...w.with.map((n) => n.toLowerCase()).sort()].join('|') : w.id;
    const g = out.get(id);
    if (g) { g.eps = db.toRanges([...new Set([...db.parseRanges(g.eps), ...db.parseRanges(w.eps)])].sort((a, b) => a - b)); g.ids.push(w.id); }
    else out.set(id, { ...w, ids: [w.id] });
  }
  return [...out.values()];
}

const answerTogether = (ids, value) => db.setCoupleMany('answers', Object.fromEntries(ids.map((id) => ['w:' + id, { ...value, at: new Date().toISOString() }])));

// Copy their snapshot of a title into your log, so it shows up properly.
async function ensureSnap(key, mini = null) {
  if (db.getState().movies[key] && !db.getState().movies[key].partial) return;
  const s = theirs()?.movies?.[key];
  if (s && !s.partial) { db.isTv(key) ? db.saveShow(s) : db.saveMovie(s); return; }
  try {
    if (db.isTv(key)) db.saveShow(await tmdb.showDetails(db.tmdbIdOf(key)));
    else db.saveMovie(await tmdb.details(key));
  } catch {
    const m = s || mini;
    if (m && !db.isTv(key)) db.saveMovieLite({ id: Number(key), title: m.title, year: m.year, posterPath: m.posterPath, genres: m.genres || [], originalLanguage: m.originalLanguage });
  }
}

// The log forms live in app.js, which hands them over at the start.
let forms = null;
export const useForms = (f) => { forms = f; };

// A copy of the title for the form. Nothing is saved until they press Save.
async function titleFor(key) {
  const own = db.getState().movies[key], s = theirs()?.movies?.[key];
  if (own && !own.partial) return own;
  if (s && !s.partial) return s;
  try { return db.isTv(key) ? await tmdb.showDetails(db.tmdbIdOf(key)) : await tmdb.details(key); }
  catch { return own || s || null; }
}

// Open the log form for one of their entries, filled in to match it.
// asked: it popped up by itself (place = "1 of 3"), so closing it means "not now".
async function openLogToo(w, { asked = false, place = '' } = {}) {
  const m = await titleFor(w.movieId);
  if (!m) { if (!asked) toast("Couldn't load that title"); return false; }
  if (modal.open || (asked && !canAsk())) return false;
  const me = partner.selfName();
  let outcome = '';
  const from = {
    date: w.date, season: w.season, eps: w.eps, where: w.where || '', service: w.service || '',
    with: [partner.name(), ...(w.with || []).filter((n) => !sameName(n, me))],
    title: `Watched with ${partner.name()}`,
    text: `${partner.name()} logged this${place ? ` (${place})` : ''}. The date is filled in to match theirs. Add your own rating.`,
    // Called with your new entry. Returns what Undo should also do.
    saved(mine) {
      outcome = 'logged';
      answerTogether(w.ids, { status: 'logged', mine: mine.id });
      return () => answerTogether(w.ids, { status: 'later' });
    },
    notMe() { outcome = 'skip'; quietUntil = Date.now() + 5200; modal.close(); skipTogether(w.ids); },
  };
  (db.isTv(w.movieId) ? forms.episodes : forms.film)(m, from);
  if (asked) modal.addEventListener('close', () => {
    if (outcome) { setTimeout(askLogToo, outcome === 'skip' ? 5300 : 400); return; }
    answerTogether(pendingTogether().flatMap((x) => x.ids), { status: 'later' });
  }, { once: true });
  return true;
}

function skipTogether(ids) {
  answerTogether(ids, { status: 'skip' });
  toast('Hidden', () => answerTogether(ids, { status: 'later' }));
}

// Ask by itself on Home, once per entry. "Not now" is remembered on all your
// devices, and the entry stays on Home under "From <name>".
let canAsk = () => false;
export const askWhen = (fn) => { canAsk = fn; };
let asking = false;
let quietUntil = 0; // leaves room to press Undo after "Not me"
export async function askLogToo() {
  if (asking || !forms || Date.now() < quietUntil || !canAsk()) return;
  const answers = db.getCouple('answers');
  const fresh = pendingTogether().filter((w) => w.ids.some((id) => answers['w:' + id]?.status !== 'later'));
  if (!fresh.length) return;
  asking = true;
  try { await openLogToo(fresh[0], { asked: true, place: fresh.length > 1 ? `1 of ${fresh.length}` : '' }); }
  finally { asking = false; }
}

// ---- Recommendations ---------------------------------------------------------------

const live = (recs) => Object.values(recs).filter((r) => r && r.key && !r.deleted);
export const sentRecs = () => live(db.getCouple('recs')).sort((a, b) => b.at.localeCompare(a.at));
export const receivedRecs = () => live(theirCouple('recs')).sort((a, b) => b.at.localeCompare(a.at));

function hasSeen(key, state) {
  return db.withState(state, () => (db.isTv(key) ? db.showProgress(key).episodesSeen > 0 : db.isWatched(key)));
}

// What happened to a recommendation on the receiving side.
function recStatus(rec, answers, state) {
  const e = state?.library?.[rec.key];
  if (state && hasSeen(rec.key, state)) return { k: 'seen', label: e?.rating ? `Watched · ${fmtScore(db.score(e.rating))}/10` : 'Watched it' };
  const a = answers?.['r:' + rec.id]?.status;
  if (a === 'seen') return { k: 'seen', label: 'Had seen it' };
  if (a === 'added' || (e?.watchlist && (e.watchlistAddedAt || '') >= rec.at)) return { k: 'added', label: 'Added to watchlist' };
  if (e?.watchlist) return { k: 'had', label: 'Already on watchlist' };
  if (a === 'no') return { k: 'no', label: 'Not for them' };
  return { k: 'new', label: 'Not opened yet' };
}

export function inbox() {
  if (!theirs()) return [];
  const answers = db.getCouple('answers');
  const mine = db.getState();
  return receivedRecs().filter((r) => !answers['r:' + r.id]?.status && !mine.library[r.key]?.watchlist && !hasSeen(r.key, mine));
}
export const inboxCount = () => inbox().length + pendingTogether().length;

async function answerRec(id, status) {
  const rec = receivedRecs().find((r) => r.id === id);
  if (!rec) return;
  if (status === 'added') {
    await ensureSnap(rec.key, rec);
    db.setWatchlist(rec.key, true);
    toast(`${rec.title} added to your watchlist`);
  }
  db.setCouple('answers', 'r:' + id, { status, at: new Date().toISOString() });
  if (status === 'seen') location.hash = linkFor(rec.key);
}

async function openRecommend(key) {
  let m = partner.snap(key);
  if (!m) {
    try { m = db.isTv(key) ? await tmdb.showDetails(db.tmdbIdOf(key)) : await tmdb.details(key); } catch { toast("Couldn't load that title"); return; }
  }
  const prior = sentRecs().find((r) => r.key === key);
  const data = theirs();
  const seen = data && hasSeen(key, data);
  modal.innerHTML = `<form method="dialog" class="log-form" id="recForm">
      <header><h2>Recommend to ${who()}</h2><p class="muted">${esc(m.title)} ${esc(m.year || '')}</p></header>
      ${seen ? `<p class="small">${who()} has already seen this. You can still send it, for a rewatch.</p>` : ''}
      ${prior ? `<p class="small muted">You recommended this on ${fmtDate(prior.at.slice(0, 10))}. Sending again replaces the note.</p>` : ''}
      <label>Note <span class="muted small">(optional)</span><textarea name="note" rows="3" maxlength="300" placeholder="Why they'd like it">${esc(prior?.note || '')}</textarea></label>
      <p class="small muted">It shows up in ${who()}'s app next time it reads your log, with one tap to put it on their watchlist.</p>
      <footer>
        ${prior ? '<button type="button" class="btn danger" id="recUndo">Take back</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" id="recCancel">Cancel</button>
        <button type="submit" class="btn primary">Send</button>
      </footer>
    </form>`;
  const form = modal.querySelector('form');
  modal.querySelector('#recCancel').onclick = () => modal.close();
  const undo = modal.querySelector('#recUndo');
  if (undo) undo.onclick = () => { db.setCouple('recs', prior.id, { ...prior, deleted: true }); modal.close(); toast('Recommendation taken back'); };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const note = String(new FormData(form).get('note') || '').trim();
    const id = prior?.id || uid();
    db.setCouple('recs', id, { id, key, note, title: m.title, year: m.year || '', posterPath: m.posterPath || null, genres: m.genres || [], at: prior?.at || new Date().toISOString(), deleted: false });
    modal.close();
    toast(`Sent to ${partner.name()} · ${plural(sentRecs().length, 'recommendation')} so far`);
  });
  modal.showModal();
}

// Buttons anywhere in the app use data attributes, so lines re-rendered by
// partner.js keep working without binding again.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-recommend], [data-rec-answer], [data-log-too], [data-skip-together]');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.recommend) openRecommend(b.dataset.recommend);
  else if (b.dataset.recAnswer) answerRec(b.dataset.recId, b.dataset.recAnswer);
  else if (b.dataset.logToo) { const w = pendingTogether().find((x) => x.id === b.dataset.logToo); if (w) openLogToo(w); }
  else if (b.dataset.skipTogether) skipTogether(pendingTogether().find((x) => x.id === b.dataset.skipTogether)?.ids || [b.dataset.skipTogether]);
});

// Extra bits on a title's partner line: their recommendation, and the button.
export function titleExtra(key) {
  if (!theirs()) return '';
  const got = receivedRecs().find((r) => r.key === key);
  const sent = sentRecs().find((r) => r.key === key);
  return `${got ? `<p class="rec-note small"><b>${who()} recommends this</b>${got.note ? `: “${esc(got.note)}”` : ''}</p>` : ''}
    ${sent || !hasSeen(key, theirs()) ? `<p class="small"><button type="button" class="link" data-recommend="${esc(key)}">${sent ? `✓ Recommended to ${who()}` : `Recommend to ${who()}`}</button></p>` : ''}`;
}

function inboxCards(limit = 20) {
  const pend = pendingTogether();
  const recs = inbox();
  if (!pend.length && !recs.length) return '';
  const pRow = (w) => {
    const m = metaOf(w.movieId);
    return `<li class="alert-card">
      <a href="${linkFor(w.movieId)}" class="alert-main">${poster(m.posterPath, m.title, 'w92', 'poster thumb')}
        <span><b>${esc(m.title)}</b><span class="alert-what">Watched with you${db.isTv(w.movieId) ? ` · ${epLabel(w.season, w.eps)}` : ''}</span><span class="muted small">Watched ${fmtDate(w.date)}</span></span></a>
      <span class="alert-actions"><button type="button" class="chip plus" data-log-too="${esc(w.id)}">Log it too</button><button type="button" class="link small" data-skip-together="${esc(w.id)}">Not me</button></span>
    </li>`;
  };
  const rRow = (r) => `<li class="alert-card">
      <a href="${linkFor(r.key)}" class="alert-main">${poster(r.posterPath, r.title, 'w92', 'poster thumb')}
        <span><b>${esc(r.title)}</b> <span class="muted">${esc(r.year)}</span><span class="alert-what">Recommended by ${who()}</span>${r.note ? `<span class="small rec-note">“${esc(r.note)}”</span>` : ''}</span></a>
      <span class="alert-actions"><button type="button" class="chip plus" data-rec-answer="added" data-rec-id="${esc(r.id)}">+ Watchlist</button><button type="button" class="link small" data-rec-answer="seen" data-rec-id="${esc(r.id)}">Seen it</button><button type="button" class="link small" data-rec-answer="no" data-rec-id="${esc(r.id)}">No thanks</button></span>
    </li>`;
  return `<ul class="alert-list">${[...pend.map(pRow), ...recs.map(rRow)].slice(0, limit).join('')}</ul>`;
}

// Home: things waiting for you from them.
export function homeSection() {
  if (!partner.isOn() || !theirs()) return '';
  const n = inboxCount();
  if (!n) return '';
  return `<section class="alerts" id="coupleInbox"><div class="section-head"><h2>From ${who()} <span class="count">${n}</span></h2><a href="#/together/recs">All</a></div>${inboxCards(6)}</section>`;
}

// ---- Taste match ---------------------------------------------------------------------

function ratedBoth() {
  const { me, them } = partner.both();
  const keys = new Set([...Object.keys(db.getState().library), ...Object.keys(theirs()?.library || {})]);
  const rows = [];
  for (const k of keys) {
    const a = me.rating(k), b = them.rating(k);
    if (a && b) rows.push({ k, a: db.score(a), b: db.score(b) });
  }
  return rows;
}

const pctFromGap = (gap) => Math.max(0, Math.min(100, Math.round(100 * (1 - gap / 8))));
export function matchPct() {
  const rows = ratedBoth();
  return rows.length ? pctFromGap(rows.reduce((n, r) => n + Math.abs(r.a - r.b), 0) / rows.length) : 0;
}
function pearson(rows) {
  if (rows.length < 5) return null;
  const n = rows.length, ma = rows.reduce((s, r) => s + r.a, 0) / n, mb = rows.reduce((s, r) => s + r.b, 0) / n;
  let num = 0, da = 0, dbb = 0;
  for (const r of rows) { num += (r.a - ma) * (r.b - mb); da += (r.a - ma) ** 2; dbb += (r.b - mb) ** 2; }
  return da && dbb ? num / Math.sqrt(da * dbb) : null;
}
const matchWord = (p) => (p >= 90 ? 'Taste twins' : p >= 80 ? 'Very much alike' : p >= 70 ? 'Pretty similar' : p >= 55 ? 'Some common ground' : 'Opposites attract');

function tasteTab() {
  const rows = ratedBoth();
  const name = who();
  if (!rows.length) return { html: `<section class="empty-hero"><p>Rate a few titles you've both seen and your taste match shows up here. ${rows.length} rated by both so far.</p><p><a href="#/together/seen?f=both">See what you've both seen</a></p></section>` };
  const n = rows.length;
  const gap = rows.reduce((s, r) => s + Math.abs(r.a - r.b), 0) / n;
  const pct = pctFromGap(gap);
  const r = pearson(rows);
  const exact = rows.filter((x) => x.a === x.b).length;
  const within1 = rows.filter((x) => Math.abs(x.a - x.b) <= 1).length;
  const far = rows.filter((x) => Math.abs(x.a - x.b) >= 3).length;
  const avgA = rows.reduce((s, x) => s + x.a, 0) / n, avgB = rows.reduce((s, x) => s + x.b, 0) / n;
  const loved = rows.filter((x) => x.a >= 9 && x.b >= 9).sort((x, y) => y.a + y.b - (x.a + x.b));
  const disagree = [...rows].sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).filter((x) => Math.abs(x.a - x.b) >= 2).slice(0, 12);
  // By genre, where you've both rated at least three.
  const g = new Map();
  for (const x of rows) for (const gen of metaOf(x.k).genres || []) {
    const v = g.get(gen) || { n: 0, a: 0, b: 0, gap: 0 };
    v.n++; v.a += x.a; v.b += x.b; v.gap += Math.abs(x.a - x.b);
    g.set(gen, v);
  }
  const genres = [...g].filter(([, v]) => v.n >= 3).map(([gen, v]) => ({ gen, n: v.n, a: v.a / v.n, b: v.b / v.n, pct: pctFromGap(v.gap / v.n) })).sort((x, y) => y.pct - x.pct || y.n - x.n);
  const f1 = (v) => v.toFixed(1);
  const dRow = (x) => { const m = metaOf(x.k); return `<li><a class="watch-row" href="${linkFor(x.k)}"><span class="t">${esc(m.title)} <span class="muted">${esc(m.year || '')}</span></span><span class="who-score">You ${stars(x.a, { size: 'sm' })}</span><span class="who-score">${name} ${stars(x.b, { size: 'sm' })}</span><span class="tag">${fmtScore(Math.abs(x.a - x.b))} apart</span></a></li>`; };
  return { html: `
    <section class="panel match-hero">
      <div class="match-num"><b>${pct}%</b><span>${matchWord(pct)}</span></div>
      <p class="small">Based on ${plural(n, 'title')} you've both rated. On average you are ${f1(gap)} points apart out of 10.${r != null ? ` Your ratings move together with a correlation of ${r.toFixed(2)} (1 is perfect).` : ''}</p>
    </section>
    <section class="tiles six" aria-label="Taste in numbers">
      <span class="tile"><b>${n.toLocaleString()}</b><span>rated by both</span></span>
      <span class="tile"><b>${exact.toLocaleString()}</b><span>exact same score (${Math.round((100 * exact) / n)}%)</span></span>
      <span class="tile"><b>${within1.toLocaleString()}</b><span>within 1 point (${Math.round((100 * within1) / n)}%)</span></span>
      <span class="tile"><b>${far.toLocaleString()}</b><span>3+ points apart</span></span>
      <span class="tile"><b>${f1(avgA)}</b><span>your average</span></span>
      <span class="tile"><b>${f1(avgB)}</b><span>${name}'s average</span></span>
    </section>
    <p class="muted small center">${Math.abs(avgA - avgB) < 0.2 ? 'You score just as generously as each other.' : avgA < avgB ? `You are the tougher critic, by ${f1(avgB - avgA)} points.` : `${name} is the tougher critic, by ${f1(avgA - avgB)} points.`}</p>
    ${loved.length ? `<section><div class="section-head"><h2>You both loved <span class="count">${loved.length}</span></h2></div><p class="muted small">9 or 10 from both of you.</p><div class="row-scroll">${loved.slice(0, 30).map((x) => { const m = metaOf(x.k); return `<a class="mini" href="${linkFor(x.k)}">${poster(m.posterPath, m.title)}<span class="mini-meta">${stars(x.a, { size: 'sm' })}${stars(x.b, { size: 'sm' })}</span></a>`; }).join('')}</div></section>` : ''}
    ${disagree.length ? `<section><h2>Biggest disagreements</h2><ul class="watch-list">${disagree.map(dRow).join('')}</ul></section>` : ''}
    ${genres.length ? `<section><h2>By genre</h2><table class="versus genre-match"><thead><tr><th></th><th>Rated</th><th>You</th><th>${name}</th><th>Match</th></tr></thead><tbody>
      ${genres.map((x) => `<tr><th scope="row">${esc(x.gen)}</th><td>${x.n}</td><td class="${x.a > x.b ? 'lead' : ''}">${f1(x.a)}</td><td class="${x.b > x.a ? 'lead' : ''}">${f1(x.b)}</td><td>${x.pct}%</td></tr>`).join('')}
    </tbody></table><p class="muted small">Genres where you've both rated at least three titles.</p></section>` : ''}` };
}

// ---- "They might like this" --------------------------------------------------------

// What a person tends to rate above or below their own average, by genre and by
// director or lead actor. Shrunk towards zero when there are only a few ratings.
function tasteModel(state) {
  const ratings = Object.entries(state.library || {}).filter(([, e]) => e.rating).map(([k, e]) => ({ k, r: db.score(e.rating), m: state.movies?.[k] }));
  const mean = ratings.length ? ratings.reduce((s, x) => s + x.r, 0) / ratings.length : 7;
  const acc = (map, key, d) => { const v = map.get(key) || { s: 0, n: 0 }; v.s += d; v.n++; map.set(key, v); };
  const genres = new Map(), people = new Map();
  for (const x of ratings) {
    if (!x.m) continue;
    for (const g of x.m.genres || []) acc(genres, g, x.r - mean);
    for (const p of [...(x.m.directors || x.m.creators || []), ...(x.m.cast || []).slice(0, 3)]) acc(people, p.id, x.r - mean);
  }
  const shrink = (map, k) => new Map([...map].map(([key, v]) => [key, { aff: v.s / (v.n + k), n: v.n }]));
  return { mean, n: ratings.length, genres: shrink(genres, 3), people: shrink(people, 2) };
}

const peopleName = (m, id) => [...(m.directors || m.creators || []), ...(m.cast || [])].find((p) => p.id === id)?.name || '';

// Titles `from` has seen and liked that `to` hasn't seen, scored for `to`.
function suggestFor(fromState, toState, fromSeen, toSeen, toWl, already) {
  const target = tasteModel(toState);
  const source = tasteModel(fromState);
  const out = [];
  for (const k of fromSeen) {
    if (toSeen.has(k) || toWl.has(k) || already.has(k)) continue;
    const m = fromState.movies?.[k];
    if (!m || m.partial && !m.genres?.length) continue;
    const r = fromState.library?.[k]?.rating ? db.score(fromState.library[k].rating) : null;
    if (r != null && r < 7) continue;
    const base = r != null ? r - source.mean : 0;
    let gAff = 0, gBest = null;
    for (const g of m.genres || []) { const v = target.genres.get(g); if (v) { gAff += v.aff; if (!gBest || v.aff > gBest.aff) gBest = { g, ...v }; } }
    gAff = (m.genres || []).length ? gAff / m.genres.length : 0;
    let pAff = 0, pBest = null;
    for (const p of [...(m.directors || m.creators || []), ...(m.cast || []).slice(0, 3)]) { const v = target.people.get(p.id); if (v && (!pBest || v.aff > pBest.aff)) pBest = { id: p.id, ...v }; }
    if (pBest) pAff = pBest.aff;
    const predicted = Math.max(1, Math.min(10, target.mean + base * 0.6 + gAff * 1.5 + pAff));
    const why = [];
    if (r != null) why.push(`you-gave:${fmtScore(r)}`);
    if (pBest && pBest.aff > 0.3) why.push(`person:${peopleName(m, pBest.id)}:${pBest.n}`);
    if (gBest && gBest.aff > 0.2) why.push(`genre:${gBest.g}:${gBest.aff.toFixed(1)}`);
    out.push({ k, predicted, why, r });
  }
  return out.sort((a, b) => b.predicted - a.predicted || (b.r || 0) - (a.r || 0)).slice(0, 24);
}

function whyText(why, giver, getter) {
  return why.map((w) => {
    const [t, a, b] = w.split(':');
    if (t === 'you-gave') return `${giver} gave it ${a}`;
    const rates = getter === 'You' ? 'You rate' : `${getter} rates`;
    if (t === 'person') return `${rates} ${esc(a)} highly (${b} rated)`;
    return `${rates} ${esc(a)} +${b} above average`;
  }).join(' · ');
}

let sMemo = null;
function suggestions() {
  const mine = db.getState(), data = theirs();
  if (sMemo && sMemo.v === version && sMemo.data === data) return sMemo.out;
  const { me, them } = partner.both();
  const sentKeys = new Set(sentRecs().map((r) => r.key));
  const gotKeys = new Set(receivedRecs().map((r) => r.key));
  const out = {
    forThem: suggestFor(mine, data, me.seen, them.seen, them.wlSet, sentKeys),
    forMe: suggestFor(data, mine, them.seen, me.seen, me.wlSet, gotKeys),
  };
  sMemo = { v: version, data, out };
  return out;
}

function suggestGrid(list, { giver, getter, recommend }) {
  if (!list.length) return `<p class="muted small">Nothing yet. This fills in as you both rate more.</p>`;
  return `<ul class="sugg-list">${list.map((x) => {
    const m = metaOf(x.k);
    return `<li class="sugg">
      <a href="${linkFor(x.k)}">${poster(m.posterPath, m.title, 'w92', 'poster thumb')}</a>
      <span class="sugg-body"><a href="${linkFor(x.k)}"><b>${esc(m.title)}</b> <span class="muted">${esc(m.year || '')}</span></a>
        <span class="small">Predicted ${stars(Math.round(x.predicted * 2) / 2, { size: 'sm' })} for ${getter === 'You' ? 'you' : getter}</span>
        <span class="muted small">${whyText(x.why, giver, getter) || `Fits ${getter === 'You' ? 'your' : `${getter}'s`} taste`}</span>
        ${recommend ? `<button type="button" class="chip" data-recommend="${esc(x.k)}">Recommend</button>` : ''}</span>
    </li>`;
  }).join('')}</ul>`;
}

function recsTab() {
  const name = who();
  const data = theirs();
  const sent = sentRecs();
  const { forThem, forMe } = suggestions();
  const theirAnswers = theirCouple('answers');
  const statuses = sent.map((r) => ({ r, s: recStatus(r, theirAnswers, data) }));
  const took = statuses.filter((x) => x.s.k === 'added' || x.s.k === 'seen').length;
  const got = receivedRecs();
  const myAnswers = db.getCouple('answers');
  const gotTook = got.filter((r) => ['added', 'seen'].includes(recStatus(r, myAnswers, db.getState()).k)).length;
  const inbox = inboxCards(50);
  return { html: `
    <section class="tiles" aria-label="Recommendations">
      <span class="tile"><b>${sent.length}</b><span>sent to ${name}</span></span>
      <span class="tile"><b>${took}</b><span>${name} took up</span></span>
      <span class="tile"><b>${got.length}</b><span>from ${name}</span></span>
      <span class="tile"><b>${gotTook}</b><span>you took up</span></span>
    </section>
    ${inbox ? `<section><h2>From ${name}</h2>${inbox}</section>` : ''}
    <section><div class="section-head"><h2>${name} might like</h2></div>
      <p class="muted small">From what you've seen and liked that ${name} hasn't, ranked by how ${name} rates genres, directors and actors.</p>
      ${suggestGrid(forThem, { giver: 'You', getter: name, recommend: true })}</section>
    <section><div class="section-head"><h2>You might like, from ${name}'s log</h2></div>
      ${suggestGrid(forMe, { giver: name, getter: 'You', recommend: false })}</section>
    ${got.length ? `<section><h2>${name} recommended <span class="count">${got.length}</span></h2><ul class="watch-list">${got.map((r) => { const st = recStatus(r, myAnswers, db.getState()); return `<li><a class="watch-row" href="${linkFor(r.key)}"><span class="date">${fmtDate(r.at.slice(0, 10))}</span><span class="t">${esc(r.title)}${r.note ? ` <span class="muted small">“${esc(r.note)}”</span>` : ''}</span><span class="tag ${st.k === 'new' ? '' : st.k === 'no' ? 'off' : 'wl'}">${esc(st.k === 'new' ? 'New' : st.k === 'no' ? 'Passed' : st.k === 'seen' ? st.label : st.label)}</span></a></li>`; }).join('')}</ul></section>` : ''}
    ${sent.length ? `<section><h2>You recommended <span class="count">${sent.length}</span></h2><ul class="watch-list">${statuses.map(({ r, s }) => `<li><a class="watch-row" href="${linkFor(r.key)}"><span class="date">${fmtDate(r.at.slice(0, 10))}</span><span class="t">${esc(r.title)}${r.note ? ` <span class="muted small">“${esc(r.note)}”</span>` : ''}</span><span class="tag ${s.k === 'new' ? '' : s.k === 'no' ? 'off' : 'wl'}">${esc(s.label)}</span></a></li>`).join('')}</ul></section>` : `<p class="muted small">Recommend anything from its page: tap <b>Recommend to ${name}</b> under ${name}'s line.</p>`}` };
}

// ---- Movie night picker ----------------------------------------------------------------

const POOLS = { both: 'On both lists', either: 'Either list', mine: 'Your list', theirs: "Their list" };
const LENGTHS = { 0: 'Any length', 100: 'Under 1h 40', 120: 'Under 2h', 150: 'Under 2h 30' };
const pick = { pool: 'either', kind: 'movie', len: 0, genre: '', ours: false, fresh: true, current: '', shown: [] };
let provs = null, provsFor = '', provsLoading = false;

const ourServices = () => db.getCouple('services').ours?.names || [];
function setOurServices(names) { db.setCouple('services', 'ours', { names }); }

function pickPool() {
  const { me, them } = partner.both();
  const set = pick.pool === 'both' ? me.watchlist.filter((k) => them.wlSet.has(k))
    : pick.pool === 'mine' ? me.watchlist : pick.pool === 'theirs' ? them.watchlist
    : [...new Set([...me.watchlist, ...them.watchlist])];
  return { me, them, keys: set };
}

function filtered(keys, me, them) {
  const ours = new Set(ourServices().map(svcNorm));
  return keys.filter((k) => {
    const m = metaOf(k);
    if (pick.kind === 'movie' && db.isTv(k)) return false;
    if (pick.kind === 'tv' && !db.isTv(k)) return false;
    if (pick.fresh && (me.seen.has(k) || them.seen.has(k))) return false;
    if (pick.len && (runtimeOf(m) === 0 || runtimeOf(m) > pick.len)) return false;
    if (pick.genre && !(m.genres || []).includes(pick.genre)) return false;
    if (pick.ours) { const p = provs?.get(k); if (!p || !p.stream.some((s) => ours.has(svcNorm(s.name)))) return false; }
    return true;
  });
}

function pickTab(view, params, rerender) {
  const name = who();
  const { me, them, keys } = pickPool();
  const poolKey = keys.slice().sort().join(',');
  if (provsFor !== poolKey && !provsLoading && tmdb.hasKey() && keys.length) {
    provsLoading = true;
    browseUi.watchlistProviders(keys, (map) => { provs = map; provsFor = poolKey; provsLoading = false; if (!view.dead) rerender(); });
  }
  const byKind = keys.filter((k) => (pick.kind === 'all' ? true : pick.kind === 'tv' ? db.isTv(k) : !db.isTv(k)));
  const genres = [...new Set(byKind.flatMap((k) => metaOf(k).genres || []))].sort();
  if (pick.genre && !genres.includes(pick.genre)) pick.genre = '';
  const svcSeen = new Map();
  for (const k of byKind) for (const s of provs?.get(k)?.stream || []) svcSeen.set(s.name, (svcSeen.get(s.name) || 0) + 1);
  const ours = ourServices();
  const list = filtered(keys, me, them);
  if (pick.current && !list.includes(pick.current)) pick.current = '';
  const cur = pick.current;
  const whose = (k) => (me.wlSet.has(k) && them.wlSet.has(k) ? 'On both lists' : me.wlSet.has(k) ? 'On your list' : `On ${name}'s list`);
  const chip = (attr, val, label, on) => `<button type="button" class="chip ${on ? 'sel' : ''}" data-${attr}="${esc(val)}" aria-pressed="${on}">${label}</button>`;
  let card = '';
  if (cur) {
    const m = metaOf(cur);
    const p = provs?.get(cur);
    const rt = runtimeOf(m);
    card = `<section class="panel pick-card">
      <a href="${linkFor(cur)}">${poster(m.posterPath, m.title, 'w342', 'poster')}</a>
      <div><p class="muted small">Tonight's pick</p><h2><a href="${linkFor(cur)}">${esc(m.title)}</a> <span class="year">${esc(m.year || '')}</span></h2>
        <p class="facts">${[rt ? (db.isTv(cur) ? `${rt} min episodes` : fmtRuntime(rt)) : '', ...(m.genres || [])].filter(Boolean).map(esc).join(' · ')}</p>
        <p class="small"><span class="tag wl">${whose(cur)}</span>${m.tmdbRating ? ` <span class="muted">TMDB ${Number(m.tmdbRating).toFixed(1)}</span>` : ''}</p>
        ${p?.stream?.length ? `<p class="small">Stream on ${p.stream.slice(0, 4).map((s) => `<b class="${ours.includes(s.name) ? 'ours' : ''}">${esc(s.name)}</b>`).join(', ')}</p>` : provs ? '<p class="small muted">Not streaming in Norway right now.</p>' : ''}
        <div class="row"><button type="button" class="btn primary" id="pickAgain">Pick another</button><a class="btn" href="${linkFor(cur)}">Open</a></div>
      </div>
    </section>`;
  }
  const html = `
    <p class="muted small">Pick something you'd both enjoy from your watchlists. ${plural(keys.length, 'title')} in the pool.</p>
    <div class="row pick-go"><button type="button" class="btn primary big" id="pickGo" ${list.length ? '' : 'disabled'}>${cur ? 'Pick again' : 'Pick for us'}</button><span class="muted small">${plural(list.length, 'match', 'matches')}</span></div>
    ${card}
    <div class="filter-row" role="group" aria-label="From">${Object.entries(POOLS).map(([k, v]) => chip('pool', k, k === 'theirs' ? `${name}'s list` : v, pick.pool === k)).join('')}</div>
    <div class="filter-row" role="group" aria-label="Kind">${[['movie', 'Films'], ['tv', 'Shows'], ['all', 'Both']].map(([k, v]) => chip('kind', k, v, pick.kind === k)).join('')}
      ${chip('fresh', '1', 'New to both of us', pick.fresh)}</div>
    <div class="filter-row" role="group" aria-label="Length">${Object.entries(LENGTHS).map(([k, v]) => chip('len', k, pick.kind === 'tv' && k !== '0' ? v.replace('Under', 'Episodes under') : v, String(pick.len) === k)).join('')}</div>
    ${genres.length ? `<div class="filter-row" role="group" aria-label="Genre">${chip('genre', '', 'Any genre', !pick.genre)}${genres.map((g) => chip('genre', g, esc(g), pick.genre === g)).join('')}</div>` : ''}
    <details class="panel svc-pick" ${pick.ours && !ours.length ? 'open' : ''}><summary><b>Our streaming services</b> <span class="muted small">${ours.length ? esc(ours.join(', ')) : 'none chosen yet'}</span></summary>
      <p class="small muted">Tap the services you have. Saved in your log, on all your devices.</p>
      <div class="filter-row">${[...new Set([...ours, ...[...svcSeen].sort((a, b) => b[1] - a[1]).map(([s]) => s), ...(svcSeen.size ? [] : ['Netflix', 'Disney Plus', 'HBO Max', 'Viaplay', 'Amazon Prime Video', 'Apple TV+', 'SkyShowtime', 'NRK TV', 'TV 2 Play', 'Crunchyroll'])])].map((s) => chip('svc', s, `${esc(s)}${svcSeen.get(s) ? ` ${svcSeen.get(s)}` : ''}`, ours.includes(s))).join('')}</div>
    </details>
    <div class="filter-row">${chip('ours', '1', ours.length ? 'Only on our services' : 'Only on our services (choose them above)', pick.ours)}${pick.ours && !provs ? '<span class="muted small">Checking where these stream…</span>' : ''}</div>
    ${list.length ? `<section><h2>All matches <span class="count">${list.length}</span></h2><ul class="grid">${list.map((k) => { const m = metaOf(k); return `<li><a href="${linkFor(k)}" title="${esc(m.title)}">${poster(m.posterPath, m.title)}<span class="grid-meta small">${me.wlSet.has(k) && them.wlSet.has(k) ? '<span class="tag wl">Both</span>' : ''}${browseUi.providerLogos(provs?.get(k), 2)}</span></a></li>`; }).join('')}</ul></section>`
      : `<section class="empty-hero"><p>${keys.length ? 'Nothing matches these filters. Loosen one of them.' : pick.pool === 'both' ? "Nothing is on both your watchlists yet. Try Either list." : 'This watchlist is empty.'}</p></section>`}`;
  const bind = (root) => {
    const go = () => {
      const pool = filtered(pickPool().keys, me, them);
      if (!pool.length) return;
      // Titles on both lists count double; avoid repeating the last few picks.
      const fresh = pool.filter((k) => !pick.shown.includes(k));
      const from = fresh.length ? fresh : pool;
      if (!fresh.length) pick.shown = [];
      const weights = from.map((k) => (me.wlSet.has(k) && them.wlSet.has(k) ? 2 : 1));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      let i = 0;
      while ((r -= weights[i]) > 0) i++;
      pick.current = from[Math.min(i, from.length - 1)];
      pick.shown = [...pick.shown, pick.current].slice(-Math.max(1, Math.floor(pool.length / 2)));
      rerender();
      root.querySelector('.pick-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    root.querySelector('#pickGo')?.addEventListener('click', go);
    root.querySelector('#pickAgain')?.addEventListener('click', go);
    const set = (attr, fn) => root.querySelectorAll(`[data-${attr}]`).forEach((b) => (b.onclick = () => { fn(b.dataset[attr]); rerender(); }));
    set('pool', (v) => { pick.pool = v; });
    set('kind', (v) => { pick.kind = v; });
    set('len', (v) => { pick.len = Number(v); });
    set('genre', (v) => { pick.genre = v; });
    set('fresh', () => { pick.fresh = !pick.fresh; });
    set('ours', () => { pick.ours = !pick.ours; });
    root.querySelectorAll('[data-svc]').forEach((b) => (b.onclick = () => {
      const s = b.dataset.svc;
      const now = ourServices();
      setOurServices(now.includes(s) ? now.filter((x) => x !== s) : [...now, s]);
      // db change re-renders the page; keep the panel open.
      requestAnimationFrame(() => { const d = document.querySelector('.svc-pick'); if (d) d.open = true; });
    }));
  };
  return { html, bind };
}

// ---- Together: stats, goals and couple badges ----------------------------------

const year = () => String(new Date().getFullYear());

function togetherFacts() {
  const all = togetherWatches();
  const films = all.filter((w) => !db.isTv(w.movieId));
  const eps = all.filter((w) => db.isTv(w.movieId));
  const epCount = (list) => list.reduce((n, w) => n + db.rangeSize(w.eps), 0);
  const minutes = films.reduce((n, w) => n + db.filmMinutes(metaOf(w.movieId)), 0)
    + eps.reduce((n, w) => { const m = metaOf(w.movieId); return n + db.rangeSize(w.eps) * (db.runtimeFor(m, w.season) || m.episodeRuntime || 0); }, 0);
  const byYear = new Map();
  for (const w of films) { const y = w.date.slice(0, 4); byYear.set(y, (byYear.get(y) || 0) + 1); }
  const months = new Set(all.map((w) => w.date.slice(0, 7)));
  const cinema = all.filter((w) => w.where === 'cinema').length;
  const genres = new Map();
  for (const w of films) for (const g of metaOf(w.movieId).genres || []) genres.set(g, (genres.get(g) || 0) + 1);
  const shows = new Map();
  for (const w of eps) shows.set(w.movieId, (shows.get(w.movieId) || 0) + db.rangeSize(w.eps));
  const places = new Map();
  for (const w of all) if (w.service || w.where) { const k = w.where === 'cinema' ? 'Cinema' : w.service || ''; if (k) places.set(k, (places.get(k) || 0) + 1); }
  return { all, films, eps, epCount: epCount(eps), minutes, byYear, months, cinema, genres, shows, places,
    filmsThisYear: films.filter((w) => w.date.startsWith(year())).length,
    epsThisYear: epCount(eps.filter((w) => w.date.startsWith(year()))),
    done: finishedTogether(all, year()) };
}

// Titles finished together in a year, counted like your own "titles finished":
// each film watched together counts once, and each season you finished counts
// when the episode that finished it was watched together.
function finishedTogether(all, y) {
  const films = new Set(all.filter((w) => !db.isTv(w.movieId) && w.date.startsWith(y)).map((w) => w.movieId));
  const seasons = (stats.finishedByYear().get(y) || []).filter((x) => x.season && all.some((w) =>
    w.movieId === x.key && Number(w.season) === x.season && days(w.date, x.date) <= 1)).length;
  return { films: films.size, titles: films.size + seasons };
}

export function sharedGoal(y = year()) {
  const a = db.getCouple('goals')[y], b = theirCouple('goals')[y];
  const g = !a ? b : !b ? a : (a.updatedAt || '') >= (b.updatedAt || '') ? a : b;
  return g && (g.titles || g.films || g.episodes) ? g : null;
}

function couplesBadges(f) {
  const { me, them } = partner.both();
  const bothSeenMovies = [...me.seen].filter((k) => !db.isTv(k) && them.seen.has(k)).length;
  const bothFinished = [...me.shows].filter(([k, p]) => p.finished && them.shows.get(k)?.finished).length;
  const rows = ratedBoth();
  const close = rows.filter((x) => Math.abs(x.a - x.b) <= 1).length;
  const tookUp = (recs, answers, state) => recs.filter((r) => ['added', 'seen'].includes(recStatus(r, answers, state).k)).length;
  const recsTaken = tookUp(sentRecs(), theirCouple('answers'), theirs()) + tookUp(receivedRecs(), db.getCouple('answers'), db.getState());
  let pairColl = 0;
  for (const c of browseUi.completedCollections()) {
    const cache = browseUi.collCache(c.id);
    if (cache?.keys?.length && cache.keys.every((k) => them.seen.has(k))) pairColl++;
  }
  const bestYear = Math.max(0, ...f.byYear.values());
  const defs = [
    { id: 'c-films', emoji: '🍿', name: 'Date Night', what: 'films watched together', tiers: [5, 25, 75, 150, 300, 500], dated: true, value: f.films.length },
    { id: 'c-eps', emoji: '🛋️', name: 'Couch Co-op', what: 'episodes watched together', tiers: [25, 100, 300, 750, 1500, 3000], dated: true, value: f.epCount },
    { id: 'c-cinema', emoji: '🎟️', name: 'Two Tickets', what: 'cinema trips together', tiers: [3, 10, 25, 50, 100, 200], dated: true, value: f.cinema },
    { id: 'c-months', emoji: '📆', name: 'Regulars', what: 'months with a watch together', tiers: [3, 12, 24, 48, 96, 180], dated: true, value: f.months.size },
    { id: 'c-year', emoji: '🗓️', name: 'Big Year Together', what: 'films together in one year (best year)', tiers: [12, 26, 52, 75, 100, 150], dated: true, value: bestYear },
    { id: 'c-both', emoji: '🤝', name: 'Common Ground', what: 'movies you have both seen', tiers: [50, 200, 500, 1000, 1500, 2500], value: bothSeenMovies },
    { id: 'c-shows', emoji: '🏁', name: 'Finish Line', what: 'shows you have both finished', tiers: [3, 10, 25, 50, 100, 175], value: bothFinished },
    { id: 'c-agree', emoji: '🎯', name: 'Same Page', what: 'titles you rated within 1 point', tiers: [10, 50, 150, 300, 600, 1000], value: close },
    { id: 'c-recs', emoji: '💌', name: 'Matchmaker', what: 'recommendations taken up', tiers: [1, 5, 15, 40, 80, 150], value: recsTaken },
    { id: 'c-coll', emoji: '🏆', name: 'Pair Collectors', what: 'collections finished by both', tiers: [1, 3, 8, 15, 25, 40], value: pairColl },
  ];
  return defs.map((b) => {
    let tier = -1;
    b.tiers.forEach((t, i) => { if (b.value >= t) tier = i; });
    const next = b.tiers[tier + 1] ?? null;
    const prev = tier >= 0 ? b.tiers[tier] : 0;
    return { ...b, tier, next, pct: next == null ? 1 : Math.max(0, Math.min(1, (b.value - prev) / (next - prev))) };
  });
}

function bars(entries, max = 8) {
  const list = [...entries].sort((a, b) => b[1] - a[1]).slice(0, max);
  const top = Math.max(1, ...list.map((x) => x[1]));
  return `<ul class="couple-bars">${list.map(([k, v]) => `<li><span class="lbl">${k}</span><span class="bar"><i style="width:${Math.round((100 * v) / top)}%"></i></span><b>${v}</b></li>`).join('')}</ul>`;
}

function goalBox(f) {
  const g = sharedGoal();
  const y = year();
  if (!g) return `<section class="panel"><h2>${y} goal together</h2><p class="small">Set a goal for the two of you, like 50 titles finished together this year. ${who()} sees it too.</p><div class="row"><button type="button" class="btn primary" id="cGoalSet">Set a goal</button></div>${nextGoalPart()}</section>`;
  const line = (label, have, want) => {
    if (!want) return '';
    const pct = Math.min(100, Math.round((100 * have) / want));
    const start = new Date(Number(y), 0, 1), end = new Date(Number(y) + 1, 0, 1);
    const pace = Math.round((want * (Date.now() - start)) / (end - start));
    return `<div class="goal-line"><span><b>${have}</b> / ${want} ${label}</span><span class="bar"><i style="width:${pct}%"></i></span><span class="muted small">${have >= want ? 'Goal reached!' : have >= pace ? `Ahead of pace (${pace} by today)` : `${pace - have} behind pace`}</span></div>`;
  };
  return `<section class="panel"><div class="section-head"><h2>${y} goal together</h2><button type="button" class="link small" id="cGoalSet">Change</button></div>
    ${line('titles finished together', f.done.titles, g.titles)}${line('films together', f.done.films, g.films)}${line('episodes together', f.epsThisYear, g.episodes)}${nextGoalPart()}</section>`;
}

// From 1 December the two of you can set next year's goal ahead of time.
// It is stored under that year, so on 1 January it becomes the current goal.
function nextYear() {
  const d = new Date();
  return d.getMonth() === 11 ? String(d.getFullYear() + 1) : null;
}

function nextGoalPart() {
  const ny = nextYear();
  if (!ny) return '';
  const g = sharedGoal(ny);
  const what = g ? [g.titles ? `${g.titles} titles finished` : '', g.films ? `${g.films} films` : '', g.episodes ? `${g.episodes} episodes` : ''].filter(Boolean).join(' · ') : '';
  return `<div class="goal-next"><div class="section-head"><h3>${ny} goal together</h3><button type="button" class="link small" data-cgoal="${ny}">${g ? 'Change' : 'Set it now'}</button></div>
    <p class="muted small">${g ? `<b>${what}</b>. Counting starts on 1 January.` : `Get next year ready now. ${who()} sees it too.`}</p></div>`;
}

function openGoal(y = year()) {
  const g = sharedGoal(y) || {};
  modal.innerHTML = `<form method="dialog" class="log-form"><header><h2>${y} goal together</h2><p class="muted">You and ${who()}</p></header>
    <label>Titles finished together <input type="number" name="titles" min="0" max="5000" inputmode="numeric" value="${g.titles || ''}" placeholder="e.g. 50"></label>
    <label>Films together <input type="number" name="films" min="0" max="1000" inputmode="numeric" value="${g.films || ''}" placeholder="e.g. 30"></label>
    ${g.episodes ? `<label>Episodes together <input type="number" name="episodes" min="0" max="10000" inputmode="numeric" value="${g.episodes}"></label><p class="small muted">Episodes goals are no longer offered. Empty the box to remove it.</p>` : ''}
    <p class="small muted">Titles finished counts films and seasons. A film counts once. A season counts when the episode that finished it was watched together. Counts diary entries where one of you ticked the other under “With”.</p>
    <footer><span class="spacer"></span><button type="button" class="btn" id="gCancel">Cancel</button><button type="submit" class="btn primary">Save</button></footer></form>`;
  const form = modal.querySelector('form');
  modal.querySelector('#gCancel').onclick = () => modal.close();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    db.setCouple('goals', y, { titles: n(form.titles.value), films: n(form.films.value), episodes: n(form.episodes?.value) });
    modal.close();
    toast('Goal saved');
  });
  modal.showModal();
}

function statsTab() {
  const f = togetherFacts();
  const name = who();
  const badges = couplesBadges(f);
  const earned = badges.filter((b) => b.tier >= 0).length;
  const hours = Math.round(f.minutes / 60);
  const first = f.all[f.all.length - 1];
  const years = [...f.byYear].sort((a, b) => a[0].localeCompare(b[0])).slice(-10);
  const html = `
    <section class="tiles six" aria-label="Together in numbers">
      <span class="tile"><b>${f.films.length.toLocaleString()}</b><span>films together</span></span>
      <span class="tile"><b>${f.epCount.toLocaleString()}</b><span>episodes together</span></span>
      <span class="tile"><b>${hours.toLocaleString()}</b><span>hours together</span></span>
      <span class="tile"><b>${f.filmsThisYear}</b><span>films in ${year()}</span></span>
      <span class="tile"><b>${f.cinema}</b><span>cinema trips</span></span>
      <span class="tile"><b>${f.months.size}</b><span>months with a movie night</span></span>
    </section>
    ${goalBox(f)}
    ${!f.all.length ? `<section class="empty-hero"><p>When you log a watch, tick <b>${name}</b> under “With”. It counts here, and ${name} gets asked to log it too, with the same date filled in.</p></section>` : `
    <p class="muted small center">${first ? `First logged together: ${esc(metaOf(first.movieId).title)}, ${fmtDate(first.date)}.` : ''}</p>
    ${years.length > 1 ? `<section><h2>Films together by year</h2>${bars(years.map(([y, n]) => [y, n]).reverse(), 10)}</section>` : ''}
    ${f.genres.size ? `<section><h2>Your genres together</h2>${bars([...f.genres].map(([g, n]) => [esc(g), n]))}</section>` : ''}
    ${f.shows.size ? `<section><h2>Shows together</h2>${bars([...f.shows].map(([k, n]) => [`<a href="${linkFor(k)}">${esc(metaOf(k).title)}</a>`, n]), 6)}<p class="muted small">Episodes watched together.</p></section>` : ''}
    ${f.places.size ? `<section><h2>Where you watch</h2>${bars([...f.places].map(([k, n]) => [esc(k), n]), 6)}</section>` : ''}
    <section><h2>Latest together</h2><ul class="watch-list">${f.all.slice(0, 10).map((w) => { const m = metaOf(w.movieId); return `<li><a class="watch-row" href="${linkFor(w.movieId)}"><span class="date">${fmtDate(w.date)}</span><span class="t">${esc(m.title)}${db.isTv(w.movieId) ? ` <span class="muted">${epLabel(w.season, w.eps)}</span>` : ''}</span><span class="muted small">${w.from === 'me' ? 'you logged' : `${name} logged`}</span></a></li>`; }).join('')}</ul></section>`}
    <section><h2>Couple badges <span class="count">${earned}/${badges.length}</span></h2>
      <p class="muted small">${TIERS.join(', ')}. The top tiers are meant to take years.</p>
      <ul class="badge-grid">${badges.map(badgeCard).join('')}</ul></section>`;
  return { html, bind: (root) => {
    root.querySelector('#cGoalSet')?.addEventListener('click', () => openGoal());
    root.querySelectorAll('[data-cgoal]').forEach((b) => b.addEventListener('click', () => openGoal(b.dataset.cgoal)));
  } };
}

// A short block for the Overview tab.
export function overviewExtra() {
  const n = inboxCount();
  const g = sharedGoal();
  const f = g ? togetherFacts() : null;
  return `${n ? `<section><div class="section-head"><h2>Waiting for you <span class="count">${n}</span></h2><a href="#/together/recs">All</a></div>${inboxCards(4)}</section>` : ''}
    <nav class="quick" aria-label="Together">
      <a href="#/together/pick"><b>Movie night</b><span>Pick from your watchlists</span></a>
      <a href="#/together/swipe"><b>Swipe to match</b><span>Say yes or no, see what you both want</span></a>
      <a href="#/together/recs"><b>Recommend</b><span>What ${who()} might like</span></a>
      <a href="#/together/stats"><b>Together</b><span>${g ? (g.titles ? `${f.done.titles}/${g.titles} titles finished toward your ${year()} goal` : g.films ? `${f.done.films}/${g.films} films toward your ${year()} goal` : `${f.epsThisYear}/${g.episodes} episodes toward your ${year()} goal`) : 'Stats, goals and couple badges'}</span></a>
    </nav>`;
}

export const TAB_VIEWS = { pick: pickTab, taste: () => tasteTab(), stats: () => statsTab(), recs: () => recsTab() };
