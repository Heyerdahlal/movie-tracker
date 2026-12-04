// "Now on your services": tells you when something on your watchlist arrives
// on a streaming service you have, or has left one.
//
// The services you have are the same list Movie night uses
// (couple.services.ours), so you choose them once. About once a day the app
// looks up where each watchlist title streams in your region (TMDB, from
// JustWatch) and compares with what it saw last time, kept in your log under
// couple.streams[key] = { s: [every service it streams on], news, gone, at,
// off }. Only changes are written. Every service is remembered, not just
// yours, so adding a service later doesn't flag old news.
//
// TMDB has no "leaving soon" dates, so leaving shows once it has happened.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import { esc, plural, linkFor, poster, toast, fmtDate, todayStr } from './ui.js';

const COMMON = ['Netflix', 'Disney Plus', 'HBO Max', 'Viaplay', 'Amazon Prime Video', 'Apple TV+', 'SkyShowtime', 'NRK TV', 'TV 2 Play', 'Crunchyroll', 'Paramount Plus', 'MUBI'];

export const myServices = () => db.getCouple('services').ours?.names || [];
export function setMyServices(names) { db.setCouple('services', 'ours', { names }); }

// "Netflix basic with Ads", "Netflix" and "netflix" are one service; so are
// "Disney Plus" and "Disney+", "Max" and "HBO Max", "Prime Video" and
// "Amazon Prime Video".
export function norm(name) {
  let n = String(name || '').toLowerCase()
    .replace(/\s+(with ads|basic with ads|basic|standard|premium)$/g, '')
    .replace(/\s+(amazon|apple tv) channel$/, '')
    .replace(/\bplus\b/g, '+').replace(/[^a-z0-9+]/g, '');
  const alias = { max: 'hbomax', amazonprimevideo: 'primevideo', amazonvideo: 'primevideo', tv2play: 'tv2play', nrk: 'nrktv' };
  return alias[n] || n;
}
export const sameService = (a, b) => norm(a) === norm(b);
const mineSet = () => new Set(myServices().map(norm));
export const onMine = (prov) => { const m = mineSet(); return !!prov?.stream?.some((p) => m.has(norm(p.name))); };

// ---- Checking ------------------------------------------------------------------

const CHECK_KEY = 'svcCheckAt';
let running = null;
const listeners = new Set();
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function check({ force = false } = {}) {
  if (running) return running;
  if (!myServices().length || !tmdb.hasKey() || !navigator.onLine) return Promise.resolve();
  let last = 0;
  try { last = Number(localStorage.getItem(CHECK_KEY) || 0); } catch {}
  if (!force && Date.now() - last < 20 * 3600e3) return Promise.resolve();
  try { localStorage.setItem(CHECK_KEY, String(Date.now())); } catch {}
  running = (async () => {
    const keys = db.watchlistIds().slice(0, 250);
    const recs = db.getCouple('streams');
    const changes = {};
    const now = new Date().toISOString();
    let i = 0;
    const worker = async () => {
      while (i < keys.length) {
        const key = keys[i++];
        let v;
        try { v = await tmdb.providers(key); } catch { continue; }
        const s = [...new Set(v.stream.map((p) => p.name))].sort();
        const r = recs[key];
        if (!r) { changes[key] = { s, news: [], gone: [], at: now }; continue; }
        const was = new Set((r.s || []).map(norm));
        const is = new Set(s.map(norm));
        const added = s.filter((n) => !was.has(norm(n)));
        const left = (r.s || []).filter((n) => !is.has(norm(n)));
        if (!added.length && !left.length) continue;
        // Keep earlier news that is still true and wasn't dismissed.
        const keepNews = r.off ? [] : (r.news || []).filter((n) => is.has(norm(n)));
        const keepGone = r.off ? [] : (r.gone || []).filter((n) => !is.has(norm(n)));
        changes[key] = { s, news: [...new Set([...keepNews, ...added])], gone: [...new Set([...keepGone, ...left])], at: now, off: false };
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    db.setCoupleMany('streams', changes);
    listeners.forEach((fn) => fn());
  })().finally(() => { running = null; });
  return running;
}

// What to tell you about: titles still on your watchlist whose change
// involves one of your services, from the last 30 days.
export function alerts() {
  const mine = mineSet();
  if (!mine.size) return [];
  const s = db.getState();
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
  const out = [];
  for (const [key, r] of Object.entries(db.getCouple('streams'))) {
    if (r.off || (r.at || '') < cutoff || !s.library[key]?.watchlist) continue;
    const news = (r.news || []).filter((n) => mine.has(norm(n)));
    const gone = (r.gone || []).filter((n) => mine.has(norm(n)));
    if (news.length || gone.length) out.push({ key, news, gone, at: r.at, m: s.movies[key] || { title: 'Unknown' } });
  }
  return out.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

export function dismiss(key) {
  const r = db.getCouple('streams')[key];
  if (r) db.setCouple('streams', key, { ...r, off: true });
}

// ---- Home ------------------------------------------------------------------------

export function homeSection() {
  const list = alerts();
  if (!list.length) return '';
  return `<section class="alerts" id="svcAlerts">
    <div class="section-head"><h2>On your services <span class="count">${list.length}</span></h2><a href="#/library/watchlist">Watchlist</a></div>
    <ul class="alert-list">${list.slice(0, 8).map((a) => `<li class="alert-card">
      <a href="${linkFor(a.key)}" class="alert-main">${poster(a.m.posterPath, a.m.title, 'w92', 'poster thumb')}
        <span><b>${esc(a.m.title)}</b>${a.news.length ? `<span class="alert-what">Now on ${esc(a.news.join(', '))}</span>` : ''}${a.gone.length ? `<span class="alert-what gone">Left ${esc(a.gone.join(', '))}</span>` : ''}<span class="muted small">Noticed ${fmtDate(todayStr(new Date(a.at)))}</span></span></a>
      <span class="alert-actions"><button type="button" class="link small" data-svc-off="${esc(a.key)}">Got it</button></span>
    </li>`).join('')}</ul>
  </section>`;
}

export function bindHome(root) {
  root.querySelectorAll('[data-svc-off]').forEach((b) => (b.onclick = () => {
    const key = b.dataset.svcOff;
    const r = { ...db.getCouple('streams')[key] };
    dismiss(key);
    toast('Hidden', () => db.setCouple('streams', key, { ...r, off: false }));
  }));
}

// ---- Settings ----------------------------------------------------------------------

export function settingsPanel() {
  const mine = myServices();
  const all = [...new Set([...mine, ...COMMON.filter((c) => !mine.some((m) => sameService(m, c)))])];
  let last = 0;
  try { last = Number(localStorage.getItem(CHECK_KEY) || 0); } catch {}
  return `<section class="panel" id="svcPanel">
    <h2>Your streaming services</h2>
    <p class="small">Tap the ones you have. You get a note on Home when something on your watchlist arrives on one of them, or leaves one. Movie night uses the same list.</p>
    <div class="filter-row">${all.map((n) => `<button type="button" class="chip ${mine.includes(n) ? 'sel' : ''}" data-my-svc="${esc(n)}" aria-pressed="${mine.includes(n)}">${esc(n)}</button>`).join('')}</div>
    <p class="muted small">${mine.length ? `Checked about once a day${last ? `, last ${new Date(last).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. The first check only notes where things are, so alerts start after that. Streaming services don't publish leaving dates to TMDB, so you hear about a title once it has left.` : 'None chosen yet.'}</p>
    ${mine.length ? '<button type="button" class="btn" id="svcCheck">Check now</button>' : ''}
  </section>`;
}

export function bindSettings(root, rerender) {
  root.querySelectorAll('[data-my-svc]').forEach((b) => (b.onclick = () => {
    const n = b.dataset.mySvc;
    const now = myServices();
    setMyServices(now.includes(n) ? now.filter((x) => x !== n) : [...now, n]);
    rerender();
  }));
  const c = root.querySelector('#svcCheck');
  if (c) c.onclick = async () => {
    c.disabled = true; c.textContent = 'Checking…';
    await check({ force: true });
    const n = alerts().length;
    toast(n ? `${plural(n, 'title')} changed on your services. See Home.` : 'Checked. Nothing new on your services.');
    rerender();
  };
}
