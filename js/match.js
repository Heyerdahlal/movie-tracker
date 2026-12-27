// Two things to do with your partner (see partner.js and couple.js):
//
// Swipe to match: you each say yes or no to suggestions on your own, and the
// app shows only the titles you both said yes to. Answers live in your own
// log, couple.swipes[key] = { v: "y" | "n" | "", title, year, posterPath },
// and the other app reads them through the read-only link. The app never
// shows one person's answers to the other, only the matches.
//
// Rate in secret: after a film you watched together (a diary entry with their
// name under With), you each rate it without seeing the other's score. The
// rating waits in your log under couple.blind["<key>@<date>"] = { key, date,
// r, at, applied } and is not put on the film until you have both rated. Then
// the two scores are revealed side by side, and each app copies its own score
// onto the film and the diary entry (so the other person's log is never
// written to).

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as partner from './partner.js';
import * as couple from './couple.js';
import { app, modal, esc, plural, fmtDate, linkFor, poster, stars, fmtScore, bindStars, toast, trailerButton, fmtRuntime } from './ui.js';

const who = () => esc(partner.name());
const theirLog = () => partner.log();
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const ls = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

// ---- Swipe to match ---------------------------------------------------------------

const mySwipes = () => db.getCouple('swipes');
const theirSwipes = () => theirLog()?.couple?.swipes || {};
const said = (r) => r?.v || '';
const metaOf = (k) => partner.snap(k) || mySwipes()[k] || theirSwipes()[k] || { title: 'Unknown' };

// Titles you both said yes to that neither of you has seen yet, newest first.
export function matches() {
  if (!theirLog()) return [];
  const mine = mySwipes(), theirs = theirSwipes();
  const { me, them } = partner.both();
  return Object.keys(mine)
    .filter((k) => said(mine[k]) === 'y' && said(theirs[k]) === 'y' && !(me.seen.has(k) && them.seen.has(k)))
    .map((k) => ({ key: k, at: [mine[k].updatedAt || '', theirs[k].updatedAt || ''].sort().pop(), seenBy: me.seen.has(k) ? 'you' : them.seen.has(k) ? 'them' : '' }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
const MATCH_SEEN = 'matchesSeenAt';
export const newMatches = () => { const t = ls.get(MATCH_SEEN); return matches().filter((m) => m.at > t && !m.seenBy); };

const deck = { kind: 'movie', items: [], loading: false, built: '', page: 1, history: [], details: new Map() };

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Suggestions in the order that makes matches likely: what they said yes to
// (without telling you), then your watchlists, then well-liked titles from
// TMDB, from recommendations for films you both rated highly.
async function buildDeck(more = false) {
  if (deck.loading) return;
  deck.loading = true;
  try {
    const { me, them } = partner.both();
    const kindOk = (k) => deck.kind === 'all' || (deck.kind === 'tv' ? db.isTv(k) : !db.isTv(k));
    const used = new Set(more ? deck.items.map((x) => x.key) : []);
    const out = more ? [...deck.items] : [];
    const mine = mySwipes();
    const add = (k, meta) => {
      if (!k || used.has(k) || said(mine[k]) || me.seen.has(k) || them.seen.has(k) || !kindOk(k)) return;
      used.add(k);
      out.push({ key: k, title: meta?.title || 'Unknown', year: meta?.year || '', posterPath: meta?.posterPath || null, genres: meta?.genres || [] });
    };
    if (!more) {
      shuffle(Object.entries(theirSwipes()).filter(([, r]) => said(r) === 'y')).forEach(([k, r]) => add(k, partner.snap(k) || r));
      const both = me.watchlist.filter((k) => them.wlSet.has(k));
      shuffle(both).forEach((k) => add(k, partner.snap(k)));
      shuffle([...them.watchlist, ...me.watchlist]).forEach((k) => add(k, partner.snap(k)));
    }
    if (tmdb.hasKey() && navigator.onLine) {
      const kinds = deck.kind === 'all' ? ['movie', 'tv'] : [deck.kind];
      const fromTmdb = [];
      if (!more) {
        // Titles you both rated 8 or more: what TMDB recommends next to them.
        const loved = [...me.seen].filter((k) => kindOk(k) && (db.score(me.rating(k)) || 0) >= 8 && (db.score(them.rating(k)) || 0) >= 8).slice(0, 6);
        for (const k of loved) { try { fromTmdb.push(...(await tmdb.recommendations(k)).slice(0, 8)); } catch {} }
      }
      for (const kind of kinds) {
        try { fromTmdb.push(...(await tmdb.topRated(kind, deck.page)).results, ...(await tmdb.popular(kind, deck.page)).results); } catch {}
      }
      deck.page++;
      shuffle(fromTmdb.filter((it) => it.votes >= 200 || it.voteAvg)).forEach((it) => add(it.kind === 'tv' ? db.showKey(it.id) : String(it.id), it));
    }
    deck.items = out;
    deck.built = deck.kind;
  } finally { deck.loading = false; }
}

const current = () => { const mine = mySwipes(); return deck.items.find((x) => !said(mine[x.key])); };
const leftInDeck = () => { const mine = mySwipes(); return deck.items.filter((x) => !said(mine[x.key])).length; };

function swipe(item, v) {
  const prev = { ...(mySwipes()[item.key] || {}) };
  deck.history.push({ item, prev });
  db.setCouple('swipes', item.key, { v, title: item.title, year: item.year, posterPath: item.posterPath });
  if (v === 'y' && said(theirSwipes()[item.key]) === 'y') {
    ls.set(MATCH_SEEN, new Date().toISOString());
    toast(`It's a match! You and ${partner.name()} both want to watch ${item.title} · ${plural(matches().length, 'match', 'matches')}`);
  }
}

function undoSwipe() {
  const h = deck.history.pop();
  if (!h) return;
  db.setCouple('swipes', h.item.key, { ...h.prev, v: '' });
}

async function loadDetails(item, rerender) {
  if (deck.details.has(item.key)) return;
  deck.details.set(item.key, null);
  try {
    const d = db.isTv(item.key) ? await tmdb.showDetails(db.tmdbIdOf(item.key)) : await tmdb.details(item.key);
    deck.details.set(item.key, d);
    if (current()?.key === item.key) rerender();
  } catch { /* offline: the card works without */ }
}

function swipeTab(view, params, rerender) {
  const name = who();
  if (deck.built !== deck.kind && !deck.loading) buildDeck().then(() => { if (!view.dead) rerender(); });
  const cur = current();
  if (cur) loadDetails(cur, () => { if (!view.dead) rerender(); });
  if (!cur && deck.built === deck.kind && !deck.loading && tmdb.hasKey() && navigator.onLine && deck.page < 6) buildDeck(true).then(() => { if (!view.dead && current()) rerender(); });
  const d = cur ? deck.details.get(cur.key) : null;
  const m = matches();
  if (m[0] && m[0].at > ls.get(MATCH_SEEN)) ls.set(MATCH_SEEN, m[0].at);
  const answered = Object.values(mySwipes()).filter((r) => said(r)).length;
  const theirsN = Object.values(theirSwipes()).filter((r) => said(r)).length;
  const chip = (k, v) => `<button type="button" class="chip ${deck.kind === k ? 'sel' : ''}" data-swkind="${k}" aria-pressed="${deck.kind === k}">${v}</button>`;
  const facts = cur ? [cur.year, d ? (db.isTv(cur.key) ? (d.numberOfSeasons ? plural(d.numberOfSeasons, 'season') : '') : fmtRuntime(d.runtime)) : '', ...(d?.genres || cur.genres || []).slice(0, 3)].filter(Boolean) : [];
  const card = cur ? `<div class="swipe-wrap">
      <div class="swipe-card" id="swipeCard" data-key="${esc(cur.key)}">
        ${poster(cur.posterPath, cur.title, 'w500', 'poster swipe-poster')}
        <span class="swipe-stamp yes" aria-hidden="true">YES</span><span class="swipe-stamp no" aria-hidden="true">NO</span>
        <div class="swipe-info">
          <h2>${esc(cur.title)} ${db.isTv(cur.key) ? '<span class="tag tv">TV</span>' : ''}</h2>
          <p class="small">${facts.map(esc).join(' · ')}</p>
          ${d?.overview ? `<p class="small swipe-overview">${esc(d.overview)}</p>` : ''}
          <div class="row">${trailerButton(d)}<a class="btn small" href="${linkFor(cur.key)}">More</a></div>
        </div>
      </div>
      <div class="swipe-actions">
        <button type="button" class="swipe-btn no" data-sw="n" aria-label="No, not for me">✕</button>
        <button type="button" class="swipe-btn undo" id="swUndo" aria-label="Undo" ${deck.history.length ? '' : 'disabled'}>↺</button>
        <button type="button" class="swipe-btn yes" data-sw="y" aria-label="Yes, I'd watch this">♥</button>
      </div>
      <p class="muted small center">Swipe right for yes, left for no${matchMedia('(hover: hover)').matches ? ', or use ← and →' : ''}. ${name} never sees your answers, only the titles you both said yes to.</p>
    </div>`
    : `<section class="empty-hero"><p>${deck.loading || deck.built !== deck.kind ? 'Finding suggestions…' : tmdb.hasKey() && navigator.onLine ? 'Looking for more…' : "That's everything for now. Come back with a connection for more."}</p>${deck.history.length ? '<p><button type="button" class="btn" id="swUndo">Undo last</button></p>' : ''}</section>`;
  const html = `
    <div class="filter-row" role="group" aria-label="Suggest">${chip('movie', 'Films')}${chip('tv', 'Shows')}${chip('all', 'Both')}<span class="muted small">${plural(answered, 'answer')} from you · ${theirsN ? `${name} has answered ${theirsN}` : `${name} hasn't started yet`}</span></div>
    ${card}
    <section id="matches"><div class="section-head"><h2>Matches <span class="count">${m.length}</span></h2>${m.length > 1 ? '<button type="button" class="btn small" id="matchPick">Pick one for tonight</button>' : ''}</div>
      ${m.length ? `<ul class="grid">${m.map((x) => { const mm = metaOf(x.key); return `<li data-match="${esc(x.key)}"><a href="${linkFor(x.key)}" title="${esc(mm.title)}">${poster(mm.posterPath, mm.title)}<span class="grid-meta small">${x.seenBy ? `<span class="tag">${x.seenBy === 'you' ? 'You’ve seen it' : `${name} has seen it`}</span>` : '<span class="tag wl">Both yes</span>'}</span></a></li>`; }).join('')}</ul>`
        : `<p class="muted small">No matches yet. ${theirsN ? 'Keep swiping.' : `Once ${name} swipes too, the titles you both like show up here.`}</p>`}
    </section>`;
  const bind = (root) => {
    root.querySelectorAll('[data-swkind]').forEach((b) => (b.onclick = () => { deck.kind = b.dataset.swkind; deck.page = 1; rerender(); }));
    const u = root.querySelector('#swUndo');
    if (u) u.onclick = undoSwipe;
    const pickBtn = root.querySelector('#matchPick');
    if (pickBtn) pickBtn.onclick = () => {
      const fresh = m.filter((x) => !x.seenBy);
      const list = fresh.length ? fresh : m;
      const x = list[Math.floor(Math.random() * list.length)];
      root.querySelectorAll('[data-match]').forEach((li) => li.classList.toggle('picked', li.dataset.match === x.key));
      toast(`Tonight: ${metaOf(x.key).title}`);
    };
    const el = root.querySelector('#swipeCard');
    if (!el || !cur) return;
    const decide = (v) => {
      el.classList.add(v === 'y' ? 'fly-right' : 'fly-left');
      setTimeout(() => swipe(cur, v), 180);
    };
    root.querySelectorAll('[data-sw]').forEach((b) => (b.onclick = () => decide(b.dataset.sw)));
    // Drag to swipe (finger or mouse).
    let x0 = null, dx = 0;
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('a,button')) return; x0 = e.clientX; dx = 0; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); });
    el.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      dx = e.clientX - x0;
      el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      el.classList.toggle('lean-yes', dx > 40);
      el.classList.toggle('lean-no', dx < -40);
    });
    const end = () => {
      if (x0 === null) return;
      x0 = null;
      el.classList.remove('dragging');
      if (Math.abs(dx) > 90) decide(dx > 0 ? 'y' : 'n');
      else { el.style.transform = ''; el.classList.remove('lean-yes', 'lean-no'); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    const keys = (e) => {
      if (view.dead || !document.body.contains(el)) { document.removeEventListener('keydown', keys); return; }
      if (document.querySelector('dialog[open]') || e.target.closest?.('input,textarea,select')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); document.removeEventListener('keydown', keys); decide('y'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); document.removeEventListener('keydown', keys); decide('n'); }
    };
    document.addEventListener('keydown', keys);
  };
  return { html, bind };
}

// ---- Rate in secret ---------------------------------------------------------------

const myBlind = () => db.getCouple('blind');
const theirBlind = () => theirLog()?.couple?.blind || {};
const findBlind = (all, key, date) => Object.values(all).find((b) => b && b.key === key && b.r && days(b.date, date) <= 1) || null;
const anyBlind = (all, key, date) => Object.values(all).find((b) => b && b.key === key && days(b.date, date) <= 1) || null;

export function secretFor(withNames, key) {
  return partner.isOn() && !db.isTv(key) && (withNames || []).some((n) => sameName(n, partner.name()));
}
export function setSecret(key, date, r) {
  db.setCouple('blind', `${key}@${date}`, { key, date, r, at: new Date().toISOString() });
  applyReveals();
}
export function clearSecret(key, date) { db.setCouple('blind', `${key}@${date}`, { key, date, r: null, at: new Date().toISOString() }); }

// You gave the film an ordinary rating after the secret one.
const overtaken = (b) => { const e = db.getEntry(b.key); return !!e?.rating && (e.ratedAt || '') > (b.at || ''); };

// Your own secret rating for a diary entry while it waits for your partner's
// (stored scale), so your diary doesn't look as if you never rated it.
export function waitingRating(w) {
  if (db.isTv(w.movieId)) return null;
  const b = findBlind(myBlind(), w.movieId, w.date);
  return b && !b.applied && !overtaken(b) ? b.r : null;
}

// Films you watched together in the last 60 days, with where the secret rating stands.
export function sessions() {
  if (!theirLog()) return [];
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  const used = new Set();
  for (const w of couple.togetherWatches()) {
    if (db.isTv(w.movieId) || days(w.date, today) > 60) continue;
    const id = `${w.movieId}@${w.date}`;
    if (used.has(id)) continue;
    used.add(id);
    const mine = findBlind(myBlind(), w.movieId, w.date);
    const theirs = findBlind(theirBlind(), w.movieId, w.date);
    const skipped = !mine && anyBlind(myBlind(), w.movieId, w.date)?.skip;
    out.push({ id, key: w.movieId, date: (mine || w).date, mine, theirs, skipped, state: mine && theirs ? 'revealed' : mine ? 'waiting' : 'yours' });
  }
  return out;
}

// Both have rated: copy your own score onto the film and your diary entry, once.
export function applyReveals() {
  if (!theirLog()) return;
  for (const b of Object.values(myBlind())) {
    if (!b?.r || b.applied) continue;
    const t = findBlind(theirBlind(), b.key, b.date);
    if (!t) continue;
    const w = db.watchesFor(b.key).find((x) => days(x.date, b.date) <= 1 && !x.rating);
    if (overtaken(b)) { /* you've rated it openly since: that one stands */ }
    else if (w) db.updateWatch(w.id, { rating: b.r });
    else db.setRating(b.key, b.r);
    db.setCouple('blind', `${b.key}@${b.date}`, { ...b, applied: true, revealedAt: new Date().toISOString() });
    const m = partner.snap(b.key) || { title: 'that film' };
    toast(`Revealed: ${m.title} · you ${fmtScore(db.score(b.r))}, ${partner.name()} ${fmtScore(db.score(t.r))}`);
  }
}

// Both scores once revealed: the current ratings, so a later change shows here too.
const revealedScores = (x) => [
  (x.mine.applied && db.getEntry(x.key)?.rating) || x.mine.r,
  (x.theirs.applied && theirLog()?.library?.[x.key]?.rating) || x.theirs.r,
].map(db.score);

const verdict = (a, b) => { const d = Math.abs(a - b); return d === 0 ? 'Exactly the same!' : d <= 1 ? 'Nearly the same' : d <= 2.5 ? `${fmtScore(d)} points apart` : `${fmtScore(d)} points apart. Discuss!`; };

export function openSecret(key, date) {
  const m = partner.snap(key) || { title: 'Unknown' };
  const theirs = findBlind(theirBlind(), key, date);
  let r = null;
  modal.innerHTML = `<form method="dialog" class="log-form">
    <header><h2>Rate in secret</h2><p class="muted">${esc(m.title)} · watched ${fmtDate(date)}</p></header>
    <p class="small">${theirs ? `${who()} has rated it. Their score shows the moment you save yours.` : `${who()} won't see your score until they rate it too. Then you see both at once.`}</p>
    <div class="field"><span id="secretStars"></span></div>
    <footer><span class="spacer"></span><button type="button" class="btn" id="secretCancel">Cancel</button><button type="submit" class="btn primary" id="secretSave" disabled>Save secretly</button></footer>
  </form>`;
  const paint = () => {
    const s = modal.querySelector('#secretStars');
    s.innerHTML = `${stars(r, { interactive: true, size: 'lg' })} <span class="rating-num">${r ? `${fmtScore(r)}<small>/10</small>` : ''}</span>`;
    bindStars(s, () => r, (v) => { r = v; paint(); modal.querySelector('#secretSave').disabled = !r; });
  };
  paint();
  modal.querySelector('#secretCancel').onclick = () => modal.close();
  modal.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!r) return;
    modal.close();
    setSecret(key, date, db.toStored(r));
    if (!theirs) toast(`Saved in secret. You'll both see the scores when ${partner.name()} rates.`, () => clearSecret(key, date));
  });
  modal.showModal();
}

function skipSecret(key, date) {
  db.setCouple('blind', `${key}@${date}`, { key, date, r: null, skip: true, at: new Date().toISOString() });
  toast('Hidden', () => clearSecret(key, date));
}

const REVEAL_SEEN = 'revealsSeenAt';

// Cards for Home and the Together tab.
function cards({ home = false } = {}) {
  const list = sessions();
  const seenAt = ls.get(REVEAL_SEEN);
  const name = who();
  const rows = [];
  for (const x of list) {
    const m = partner.snap(x.key) || { title: 'Unknown' };
    const thumb = `<a href="${linkFor(x.key)}" class="alert-main">${poster(m.posterPath, m.title, 'w92', 'poster thumb')}<span><b>${esc(m.title)}</b>`;
    if (x.state === 'revealed') {
      const at = x.mine.revealedAt || x.mine.updatedAt || '';
      if (home && at <= seenAt) continue;
      const [a, b] = revealedScores(x);
      rows.push(`<li class="alert-card reveal">${thumb}<span class="reveal-scores"><span>You ${stars(a, { size: 'sm' })}</span><span>${name} ${stars(b, { size: 'sm' })}</span></span><span class="muted small">${verdict(a, b)}</span></span></a>${home ? '<span class="alert-actions"><button type="button" class="link small" data-reveal-ok>OK</button></span>' : ''}</li>`);
    } else if (x.state === 'yours' && !x.skipped) {
      if (home && !x.theirs && days(x.date, new Date().toISOString().slice(0, 10)) > 14) continue;
      rows.push(`<li class="alert-card">${thumb}<span class="alert-what">${x.theirs ? `${name} rated it in secret. Your turn!` : 'Rate it in secret'}</span><span class="muted small">Watched together ${fmtDate(x.date)}</span></span></a>
        <span class="alert-actions"><button type="button" class="chip plus" data-secret-rate="${esc(x.key)}" data-date="${esc(x.date)}">Rate</button><button type="button" class="link small" data-secret-skip="${esc(x.key)}" data-date="${esc(x.date)}">Skip</button></span></li>`);
    } else if (x.state === 'waiting' && !home) {
      rows.push(`<li class="alert-card">${thumb}<span class="alert-what">🤫 You rated it. Waiting for ${name}.</span><span class="muted small">Watched together ${fmtDate(x.date)}</span></span></a></li>`);
    }
  }
  return rows;
}

export function homeSection() {
  if (!partner.isOn() || !theirLog()) return '';
  const rows = cards({ home: true });
  const fresh = newMatches();
  if (fresh.length) rows.unshift(`<li class="alert-card"><a href="#/together/swipe#matches" class="alert-main">${poster(metaOf(fresh[0].key).posterPath, metaOf(fresh[0].key).title, 'w92', 'poster thumb')}<span><b>${fresh.length === 1 ? esc(metaOf(fresh[0].key).title) : plural(fresh.length, 'new match', 'new matches')}</b><span class="alert-what">You and ${who()} both said yes</span></span></a><span class="alert-actions"><a class="chip plus" href="#/together/swipe">See</a></span></li>`);
  if (!rows.length) return '';
  return `<section class="alerts" id="matchHome"><div class="section-head"><h2>You &amp; ${who()}</h2><a href="#/together/stats">Together</a></div><ul class="alert-list">${rows.slice(0, 6).join('')}</ul></section>`;
}

// For the Together tab: everything rated in secret, with both scores.
export function secretSection() {
  if (!theirLog()) return '';
  const rows = cards();
  const done = sessions().filter((x) => x.state === 'revealed');
  const same = done.filter((x) => { const [a, b] = revealedScores(x); return Math.abs(a - b) <= 1; }).length;
  return `<section><h2>Rated in secret ${done.length ? `<span class="count">${done.length}</span>` : ''}</h2>
    <p class="muted small">After a film you watched together, you each rate it without seeing the other's score. Both are revealed once you've both rated.${done.length ? ` ${same} of ${done.length} within a point of each other.` : ''}</p>
    ${rows.length ? `<ul class="alert-list">${rows.join('')}</ul>` : '<p class="muted small">Log a film with your partner under “With” to rate it in secret.</p>'}</section>`;
}

// On the log form: say that the rating will be secret when their name is ticked.
export function secretHint() {
  if (!partner.isOn()) return '';
  return `<p class="secret-hint small" hidden>🤫 Watching with ${who()}: your rating stays secret until ${who()} rates it too. Then you both see the two scores.</p>`;
}
export function bindSecretHint(form) {
  const hint = form.querySelector('.secret-hint');
  if (!hint) return;
  const check = () => {
    const names = [...form.querySelectorAll('input[name=with]:checked')].map((i) => i.value).concat(String(form.querySelector('input[name=withNew]')?.value || '').split(','));
    hint.hidden = !names.some((n) => sameName(n, partner.name()));
  };
  form.addEventListener('change', check);
  form.addEventListener('input', check);
  check();
}

// On a film's page: your secret rating while it waits.
export function titleSecret(key) {
  const w = db.watchesFor(key).find(waitingRating);
  return w ? `<p class="small">🤫 You rated this ${fmtScore(db.score(waitingRating(w)))}/10 in secret. It becomes your rating here when ${who()} has rated it too.</p>` : '';
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-secret-rate], [data-secret-skip], [data-reveal-ok]');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.secretRate) openSecret(b.dataset.secretRate, b.dataset.date);
  else if (b.dataset.secretSkip) skipSecret(b.dataset.secretSkip, b.dataset.date);
  else { ls.set(REVEAL_SEEN, new Date().toISOString()); b.closest('li')?.remove(); }
});

export const TAB_VIEWS = { swipe: swipeTab };

export function start() {
  partner.onUpdate(() => applyReveals());
  setTimeout(applyReveals, 2000);
}
