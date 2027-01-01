// Automatic checks for Reel Log. Opens the app in a real (headless) browser
// with made-up data, a pretend TMDB and a pretend GitHub, and checks that
// pages open without errors and that the important parts still work:
// sync, going back to an earlier version, and the newer features.
//
// Run from this folder:  npm install && npx playwright install chromium && npm test
// Only some of the checks:  ONLY="log it too|goals" npm test
// GitHub runs it on every pull request (.github/workflows/check.yml).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { sampleLog, partnerLog, tasteLog, tmdbAnswer, FakeGitHub, ymd, TODAY, AHEAD } from './fixtures.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const ME = 'tester/movie-tracker-data';
const HER = 'tester/movie-tracker-data-anne';
const YEAR = String(TODAY.getFullYear());

// ---- A tiny static server for the app ----------------------------------------------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || file.includes(`${path.sep}tests${path.sep}`)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
let failed = 0, passed = 0;
const results = [];

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
async function test(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  try { await fn(); passed++; results.push(`  ✓ ${name}`); }
  catch (e) { failed++; results.push(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 4).join('\n      ')}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// TMDB for the big bingo board: enough of everything, except where a test says so.
function bingoTmdb(asked) {
  const words = ['Quiz', 'X', 'Zoo 7', 'Jaws of Love', 'King Red?', 'Up!', 'Vampire Dog', 'Yes: The Day After Monday', 'The Dark Night of a Paris House', 'Dead Mother in the Winter Forest', 'Blood Moon', 'Ox'];
  const film = (id, y, title = `${words[id % words.length]}`) => ({ id, title, original_title: title, release_date: `${y}-03-01`, poster_path: `/r${id}.jpg`, original_language: 'en', genre_ids: [18], vote_count: 100, popularity: 1 });
  return (route) => {
    const u = new URL(route.request().url()), p = u.pathname.replace(/^\/3/, ''), q = (k) => u.searchParams.get(k);
    if (p === '/search/person') return route.fulfill({ json: { results: [{ id: q('query') === 'Christopher Nolan' ? 50 : 51, name: q('query'), popularity: 1 }] } });
    if (p === '/search/keyword') return route.fulfill({ json: { results: [{ id: 9, name: q('query') }], total_pages: 1 } });
    const credits = (id) => Array.from({ length: id === '50' ? 10 : 6 }, (_, i) => film((id === '50' ? 500000 : 510000) + i, 2000 + i));
    if (/^\/person\/\d+$/.test(p)) { const id = p.split('/')[2]; return route.fulfill({ json: { id: Number(id), name: 'P', movie_credits: { cast: [], crew: credits(id).map((m) => ({ ...m, job: 'Director' })) }, tv_credits: { cast: [], crew: [] } } }); }
    if (/^\/movie\/\d+\/watch/.test(p)) return route.fulfill({ json: { results: { NO: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] } } } });
    if (!p.startsWith('/discover/')) return route.fallback();
    asked.push(u);
    if (q('with_origin_country') === 'IR') return route.fulfill({ json: { results: [], total_pages: 1 } });
    if (q('with_crew')) return route.fulfill({ json: { results: [...credits(q('with_crew')), film(599999, 2001)], total_pages: 1 } });
    const page = Number(q('page') || 1), tv = p.endsWith('/tv');
    const results = Array.from({ length: 20 }, (_, i) => film(600000 + page * 20 + i, 1985)).map((m) => (tv ? { ...m, name: m.title, first_air_date: m.release_date } : m));
    return route.fulfill({ json: { results, total_pages: 6, page } });
  };
}

// A fresh app with its own storage, pretend services, and (optionally) a log in the cloud.
async function open({ log = sampleLog(), cloud = true, partner = false, hash = '#/', now = null } = {}) {
  const gh = new FakeGitHub();
  if (cloud && log) gh.seed(`${ME}/reel-log.json`, JSON.stringify({ app: 'movie-tracker', ...log }));
  if (partner) gh.seed(`${HER}/reel-log.json`, JSON.stringify({ app: 'movie-tracker', ...partnerLog() }));
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 420, height: 900 } });
  const errors = [];
  await context.route('https://api.themoviedb.org/**', (route) => route.fulfill({ json: tmdbAnswer(route.request().url()) }));
  await context.route('https://image.tmdb.org/**', (route) => route.fulfill({ body: PNG, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
  await context.route('https://api.github.com/**', (route) => {
    const req = route.request();
    let body = null;
    try { body = req.postDataJSON(); } catch {}
    const [status, json] = gh.handle(req.method(), req.url(), body);
    return route.fulfill({ status, json });
  });
  await context.route(/youtube|jsdelivr|unpkg/, (route) => route.abort());
  await context.addInitScript(({ me, her, withPartner }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('tmdbKey', 'test-key');
    localStorage.setItem('tmdbKeyAt', '2026-01-01T00:00:00.000Z');
    localStorage.setItem('syncToken', 'test-code');
    localStorage.setItem('syncRepo', me);
    if (withPartner) { localStorage.setItem('partner', JSON.stringify({ name: 'Anne', repo: her, token: 'read-code' })); localStorage.setItem('partnerAt', '2026-01-01T00:00:00.000Z'); }
  }, { me: ME, her: HER, withPartner: partner });
  if (AHEAD && !now) await context.addInitScript((ms) => {
    const Real = Date;
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + ms); } static now() { return Real.now() + ms; } };
  }, AHEAD);
  const page = await context.newPage();
  if (now) await page.clock.setFixedTime(now);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + hash);
  await page.waitForFunction(() => document.querySelector('#app')?.children.length > 0);
  await page.waitForFunction(() => document.getElementById('syncBadge')?.dataset.state === 'ok', null, { timeout: 10000 }).catch(() => {});
  const mod = (name) => page.evaluate(async (n) => Object.keys(await import(`/js/${n}.js`)), name);
  return { page, gh, errors, context, mod, close: () => context.close() };
}

const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(250); };
const text = (page) => page.evaluate(() => document.querySelector('#app').innerText);
const noErrors = (errors, where) => assert(!errors.length, `${where}: ${errors.join(' | ')}`);
const cloudJson = (gh, file) => JSON.parse(gh.files.get(`${ME}/${file}`)?.text || 'null');
// Wait until the pretend cloud holds what we expect (sync waits for a pause first).
async function waitCloud(gh, file, test, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (test(cloudJson(gh, file))) return; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  throw new Error(`cloud never got there: ${file}`);
}
const waitSynced = (page) => page.waitForFunction(() => document.getElementById('syncBadge').dataset.state === 'ok', null, { timeout: 10000 });

// ---- The checks ----------------------------------------------------------------------

await test('every page opens without errors', async () => {
  const a = await open({ partner: true });
  const routes = ['#/', '#/search?q=parasite', '#/diary', '#/library', '#/watchlist', '#/library/shows', '#/library/collections', '#/library/lists', '#/favs',
    '#/stats', `#/stats?p=${YEAR}`, `#/review/${YEAR}`, '#/recap', '#/badges', '#/settings', '#/movie/1', '#/show/10', '#/browse', '#/foryou', '#/recs',
    '#/calendar', '#/tonight', '#/rewatch', '#/rank', '#/order', '#/together', '#/history', '#/check', `#/wrapped/${YEAR}`, `#/wrapped/${YEAR}?who=partner`, '#/map', '#/map?y=all',
    '#/bingo', `#/bingo?p=${YEAR}`, '#/crowd', '#/eps/10', '#/people', '#/people?r=directing', '#/quiz',
    '#/blur', '#/blur?m=free', '#/showdown', '#/degrees', '#/degrees?a=Actor%20A&b=Actor%20A&who=both', '#/personality', '#/personality?p=year', '#/personality?p=month', '#/advent', '#/fun', '#/layout', '#/top100', '#/theme/top-horror', '#/theme/top-y2010', '#/theme/top-tv-drama'];
  for (const r of routes) {
    await go(a.page, r);
    await a.page.waitForTimeout(150);
    noErrors(a.errors, r);
    const t = await text(a.page);
    assert(t.trim().length > 0, `${r} is empty`);
  }
  await a.close();
});

await test('a log saved by an older version loads, and syncing splits off title details', async () => {
  const a = await open();
  const t = await text(a.page);
  assert(/Parasite|Dune/.test(t), 'home should show logged titles');
  // Make a change and let it sync.
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.setRating('3', 3); });
  await waitCloud(a.gh, 'reel-log.json', (l) => l.library['3'].rating === 3);
  await waitSynced(a.page);
  const log = cloudJson(a.gh, 'reel-log.json');
  const titles = cloudJson(a.gh, 'reel-log-titles.json');
  assert(log && titles, 'both files should be in the cloud');
  assert(Object.keys(log.movies || {}).length === 0, 'the log file should no longer carry title details');
  assert(log.titlesFile === 'reel-log-titles.json', 'the log should point at the details file');
  assert(titles.movies['1']?.title === 'Parasite', 'details file should have the titles');
  assert(log.library['3'].rating === 3, `the new rating should be saved: ${JSON.stringify(log.library['3'])} puts ${JSON.stringify(a.gh.puts)} errors ${a.errors}`);
  // A second small change uploads only the small file.
  await a.page.waitForTimeout(4000); // let background detail fetching settle
  await waitSynced(a.page);
  const before = a.gh.puts.length;
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.setRating('3', 3.5); });
  await waitCloud(a.gh, 'reel-log.json', (l) => l.library['3'].rating === 3.5);
  const newPuts = a.gh.puts.slice(before).map((p) => p.path);
  assert(newPuts.filter((p) => p.endsWith('reel-log.json')).length === 1, `the log should upload once, got ${newPuts.join(', ')}`);
  const bytes = Object.fromEntries(a.gh.puts.slice(before).map((p) => [p.path.split('/').pop(), p.bytes]));
  console.log(`      (sizes: log ${bytes['reel-log.json']} bytes${bytes['reel-log-titles.json'] ? `, details ${bytes['reel-log-titles.json']} bytes` : ', details not re-sent'})`);
  noErrors(a.errors, 'sync');
  await a.close();
});

await test('a second device reads the split log with all its titles', async () => {
  const a = await open();
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.setRating('3', 3); });
  await waitCloud(a.gh, 'reel-log.json', (l) => l.library['3'].rating === 3);
  const gh = a.gh;
  await a.close();
  // New device: empty storage, same cloud.
  const b = await open({ cloud: false });
  for (const [k, v] of gh.files) b.gh.files.set(k, v);
  b.gh.commits = gh.commits;
  await b.page.evaluate(async () => { const s = await import('/js/sync.js'); await s.syncNow(); });
  const titles = await b.page.evaluate(async () => { const db = await import('/js/db.js'); return Object.values(db.getState().movies).map((m) => m.title); });
  assert(titles.includes('Parasite') && titles.includes('Crash Landing on You'), `titles missing on the new device: ${titles}`);
  noErrors(b.errors, 'second device');
  await b.close();
});

await test('your partner\'s split log shows with its titles', async () => {
  const a = await open({ partner: true });
  const log = partnerLog();
  const { movies, ...rest } = log;
  a.gh.write(`${HER}/reel-log-titles.json`, JSON.stringify({ app: 'reel-log-titles', movies }));
  a.gh.write(`${HER}/reel-log.json`, JSON.stringify({ app: 'movie-tracker', titlesFile: 'reel-log-titles.json', ...rest, movies: {} }));
  const titles = await a.page.evaluate(async () => { const p = await import('/js/partner.js'); await p.refresh(); return Object.values(p.log().movies).map((m) => m.title); });
  assert(titles.includes('Spirited Away'), `partner titles: ${titles}`);
  noErrors(a.errors, 'partner');
  await a.close();
});

await test('going back to an earlier version brings back what was deleted, on every device', async () => {
  const a = await open();
  // Oops: two diary entries and a rating disappear.
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.deleteWatch('w1'); db.deleteWatch('w2'); db.setRating('2', null); });
  await waitCloud(a.gh, 'reel-log.json', (l) => l.watches.length === 4 && !l.library['2'].rating);
  await waitSynced(a.page);
  await go(a.page, '#/history');
  await a.page.waitForSelector('[data-open]');
  // The oldest save is the original log.
  const chips = await a.page.$$('[data-open]');
  await chips[chips.length - 1].click();
  await a.page.waitForSelector('[data-restore]:not([disabled])');
  const t = await text(a.page);
  assert(/would come back/.test(t), 'the page should say the diary entries come back');
  await a.page.click('[data-restore]');
  await waitCloud(a.gh, 'reel-log.json', (l) => l.watches.length === 6 && l.library['2'].rating === 5);
  const st = await a.page.evaluate(async () => { const db = await import('/js/db.js'); const s = db.getState(); return { n: s.watches.length, r: s.library['2'].rating }; });
  assert(st.n === 6 && st.r === 5, `log should be back to 6 entries and rating 5, got ${JSON.stringify(st)}`);
  // Another device that still has the deletes merges in the cloud copy: the restore wins.
  const merged = await a.page.evaluate(async (cloud) => {
    const db = await import('/js/db.js');
    const stale = JSON.parse(JSON.stringify(db.getState()));
    stale.watches = stale.watches.filter((w) => w.id !== 'w1' && w.id !== 'w2');
    for (const id of ['w1', 'w2']) stale.deletedWatches[id] = new Date(Date.now() - 60000).toISOString();
    stale.library['2'] = { ...stale.library['2'], rating: null, updatedAt: new Date(Date.now() - 60000).toISOString() };
    const out = db.merge(stale, cloud);
    return { n: out.watches.length, r: out.library['2'].rating };
  }, cloudJson(a.gh, 'reel-log.json'));
  assert(merged.n === 6 && merged.r === 5, `an older device should not undo the restore: ${JSON.stringify(merged)}`);
  noErrors(a.errors, 'history');
  await a.close();
});

await test('going back also removes what was added after that version', async () => {
  const a = await open();
  const out = await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    const old = JSON.parse(JSON.stringify(db.getState()));
    db.addWatch({ movieId: '4', date: '2026-01-02' });
    db.setWatchlist('5', true);
    db.restoreTo(old);
    const s = db.getState();
    return { has4: s.watches.some((w) => w.movieId === '4'), wl5: !!s.library['5'].watchlist, n: s.watches.length, gone: Object.keys(s.deletedWatches).length };
  });
  assert(!out.has4 && !out.wl5 && out.n === 6 && out.gone === 1, JSON.stringify(out));
  await a.close();
});

await test('recommendations lean less on old films, and ✕ swaps one out', async () => {
  const a = await open();
  await go(a.page, '#/recs');
  await a.page.waitForFunction(() => document.querySelectorAll('.pick-cell').length > 10, null, { timeout: 10000 });
  const first = await a.page.$$eval('.pick-cell .cell-meta .muted', (els) => els.map((e) => Number(e.textContent.slice(0, 4))).filter(Boolean));
  const newer = first.slice(0, 10).filter((y) => y >= 2000).length;
  assert(first.slice(0, 4).every((y) => y >= 2000) && newer >= 6, `most of the first 12 should be newer films, got years ${first}`);
  const before = await a.page.$eval('.pick-cell .cell-title', (e) => e.textContent);
  await a.page.click('.pick-cell [data-hide]');
  await a.page.waitForTimeout(200);
  const after = await a.page.$eval('.pick-cell .cell-title', (e) => e.textContent);
  assert(before !== after, 'the hidden title should be replaced');
  const hidden = await a.page.evaluate(async () => { const db = await import('/js/db.js'); return Object.values(db.getState().hidden).filter((h) => h.until).length; });
  assert(hidden === 1, 'the hide should be saved');
  // Era chip: only before 1990.
  await a.page.click('[data-e="old"]');
  await a.page.waitForTimeout(200);
  const old = await a.page.$$eval('.pick-cell .cell-meta .muted', (els) => els.map((e) => Number(e.textContent.slice(0, 4))).filter(Boolean));
  assert(old.length && old.every((y) => y < 1990), `Before 1990 should only show old films: ${old}`);
  noErrors(a.errors, 'recs');
  await a.close();
});

await test('recommendations follow recent watching, and a long series shows one entry', async () => {
  const a = await open({ log: tasteLog() });
  await go(a.page, '#/recs');
  const ready = () => a.page.waitForFunction(() => !/Looking through your log/.test(document.body.textContent) && document.querySelectorAll('.pick-cell').length > 10, null, { timeout: 10000 });
  await ready();
  const titles = () => a.page.$$eval('.pick-cell .cell-title', (els) => els.map((e) => e.textContent));
  const lately = await titles();
  assert(lately.slice(0, 8).every((t) => t.endsWith('(scary)')), `recent horror should lead, got ${lately.slice(0, 10)}`);
  const barbies = lately.map((t, i) => (t.startsWith('Barbie') ? i : -1)).filter((i) => i >= 0);
  const lastOther = Math.max(...lately.map((t, i) => (t.startsWith('Barbie') ? -1 : i)));
  assert(barbies.length >= 1 && barbies.slice(1).every((i) => i > lastOther), `only one Barbie film should come before the rest: ${lately}`);
  // All time: the 10/10 Lion King counts fully again.
  await a.page.click('[data-m="all"]');
  await ready();
  const all = await titles();
  assert(all.some((t) => t.endsWith('(cartoon)')), 'All time should still include the Lion King picks');
  const lead = await a.page.$eval('details.seeds a', (e) => e.textContent);
  assert(lead === 'The Lion King', `All time should put the 10/10 first, got ${lead}`);
  await a.page.click('[data-m="lately"]');
  await ready();
  const leadNow = await a.page.$eval('details.seeds a', (e) => e.textContent);
  assert(leadNow.startsWith('Horror'), `Lately should put recent watching first, got ${leadNow}`);
  const basis = await a.page.$eval('details.seeds', (d) => d.textContent);
  assert(/8 titles/.test(basis) && /Horror/.test(basis), `the basis should list the whole log and taste: ${basis.slice(0, 200)}`);
  noErrors(a.errors, 'recs taste');
  await a.close();
});

await test('recommendations: a title put on the watchlist leaves, and refresh brings new ones', async () => {
  const a = await open();
  await go(a.page, '#/recs');
  await a.page.waitForFunction(() => !/Looking at your favourites/.test(document.body.textContent) && document.querySelectorAll('.pick-cell').length > 10, null, { timeout: 10000 });
  const keys = () => a.page.$$eval('.pick-cell', (els) => els.map((e) => e.dataset.key));
  const first = await keys();
  const target = first[0];
  await a.page.click(`.pick-cell[data-key="${target}"] [data-wl]`);
  await a.page.waitForTimeout(300);
  const afterWl = await keys();
  assert(!afterWl.includes(target), 'the watchlisted title should leave the list straight away');
  const onWl = await a.page.evaluate(async (k) => { const db = await import('/js/db.js'); return !!db.getEntry(k)?.watchlist; }, target);
  assert(onWl, 'it should be on the watchlist');
  // Mark one Seen: it stays on screen (easy to undo) until the next batch.
  const seenKey = afterWl[0];
  await a.page.click(`.pick-cell[data-key="${seenKey}"] [data-seen]`);
  await a.page.waitForTimeout(300);
  assert((await keys()).includes(seenKey), 'a title just marked Seen should stay until the next batch');
  // Later visits leave it out too.
  await go(a.page, '#/');
  await go(a.page, '#/recs');
  assert(!(await keys()).includes(target), 'the watchlisted title should stay out on a later visit');
  // Refresh: a different batch.
  const batch1 = await keys();
  assert(await a.page.$('[data-more]'), 'there should be a refresh button');
  await a.page.click('[data-more]');
  await a.page.waitForTimeout(300);
  const batch2 = await keys();
  assert(batch2.length && batch2.every((k) => !batch1.includes(k)), `the new batch should all be different: ${batch2.filter((k) => batch1.includes(k))}`);
  assert(!batch2.includes(target), 'watchlisted title should not come back in a new batch');
  // Into a title and back keeps the batch.
  await go(a.page, '#/movie/1');
  await a.page.goBack();
  await a.page.waitForTimeout(300);
  assert((await keys()).join() === batch2.join(), 'going back should keep the same batch');
  // Keep going until it starts over.
  for (let i = 0; i < 10 && (await a.page.$eval('[data-more]', (b) => b.textContent).catch(() => '')).includes('others'); i++) {
    await a.page.click('[data-more]');
    await a.page.waitForTimeout(200);
  }
  const label = await a.page.$eval('[data-more]', (b) => b.textContent).catch(() => '');
  assert(label.includes('Start over'), `after the last batch the button should say Start over, got "${label}"`);
  await a.page.click('[data-more]');
  await a.page.waitForTimeout(300);
  assert((await keys())[0] === batch1[0], 'starting over should bring back the top picks');
  noErrors(a.errors, 'recs refresh');
  await a.close();
});

await test('On this day shows last year\'s watch, and the partner\'s', async () => {
  const a = await open({ partner: true });
  await a.page.waitForTimeout(800);
  await go(a.page, '#/stats'); await go(a.page, '#/');
  await a.page.waitForSelector('.on-this-day', { timeout: 5000 });
  const t = await a.page.$eval('.on-this-day', (e) => e.innerText);
  assert(/1 year ago/.test(t) && /Parasite/.test(t), `expected Parasite 1 year ago: ${t}`);
  assert(/Anne/.test(t), 'expected Anne\'s watch too');
  noErrors(a.errors, 'on this day');
  await a.close();
});

await test('world map counts one country of origin per film', async () => {
  const a = await open();
  await go(a.page, '#/map');
  // Older saved films get their country of origin filled in from TMDB.
  await a.page.waitForFunction(async () => { const w = await import('/js/worldmap.js'); return w.missingOrigin().length === 0; }, null, { timeout: 10000 });
  await go(a.page, '#/stats'); await go(a.page, '#/map');
  let t = await a.page.$eval('.map-count', (e) => e.innerText);
  // This year: Parasite (KR), Dune (US; Canada co-produced but doesn't count), Crash Landing on You (KR).
  assert(/^2 countries/.test(t), `this year: ${t}`);
  await a.page.click('[data-y="all"]');
  t = await a.page.$eval('.map-count', (e) => e.innerText);
  // All time adds Spirited Away (JP), Infernal Affairs (HK, a dot), The Thing (US).
  assert(/^4 countries/.test(t), `all time: ${t}`);
  const lit = await a.page.$$eval('.world .land:not(.lvl0)', (els) => els.map((e) => e.dataset.c).sort());
  assert(lit.join() === 'HK,JP,KR,US', `coloured: ${lit}`);
  await a.page.click('.world [data-c="KR"]');
  t = await text(a.page);
  assert(/Crash Landing on You/.test(t), 'tapping Korea lists its titles');
  const one = await a.page.evaluate(async () => { const db = await import('/js/db.js'); return [db.countriesOf({ countries: ['AU', 'KR', 'US'], origin: ['US'] }), db.countriesOf({ countries: ['MX', 'US'] }), db.countriesOf({ kind: 'tv', countries: ['KR'] })]; });
  assert(JSON.stringify(one) === '[["US"],["MX","US"],["KR"]]', JSON.stringify(one));
  noErrors(a.errors, 'map');
  await a.close();
});

await test('money stats: ticket prices and cost per hour', async () => {
  const a = await open();
  await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    db.setCouple('services', 'ours', { names: ['Netflix'] });
    db.setPrice('Netflix', 149);
  });
  await go(a.page, `#/stats?p=${YEAR}`);
  const t = await a.page.$eval('.money', (e) => e.innerText);
  assert(/165 kr/.test(t), `cinema ticket should show: ${t}`);
  assert(/Netflix/.test(t) && /an hour/.test(t), `Netflix cost per hour should show: ${t}`);
  // The price field appears for a cinema trip in the log form.
  const ok = await a.page.evaluate(async () => {
    const ctx = await import('/js/context.js');
    const f = document.createElement('form');
    f.innerHTML = ctx.fields(null, '1');
    document.body.appendChild(f);
    ctx.bind(f);
    const price = f.querySelector('.price');
    const hiddenFirst = price.hidden;
    f.querySelector('input[name=where][value=cinema]').click();
    const shown = !price.hidden;
    f.querySelector('input[name=price]').value = '139';
    const read = ctx.read(f);
    f.remove();
    return { hiddenFirst, shown, price: read.price };
  });
  assert(ok.hiddenFirst && ok.shown && ok.price === '139', JSON.stringify(ok));
  noErrors(a.errors, 'money');
  await a.close();
});

await test('Wrapped stays closed until 26 December', async () => {
  const a = await open({ now: new Date(TODAY.getFullYear(), 11, 6, 12) });
  await go(a.page, `#/wrapped/${YEAR}`);
  const t = await text(a.page);
  assert(/opens on 26 December/.test(t), `should say it opens later: ${t.slice(0, 200)}`);
  await go(a.page, '#/');
  assert(!(await a.page.$('.wrapped-link')), 'no Wrapped card on Home yet');
  const opens = await a.page.evaluate(async (y) => { const w = await import('/js/wrapped.js'); return [w.isOpen(y, new Date(Number(y), 11, 26)), w.isOpen(y, new Date(Number(y), 11, 25)), w.wrappedYear(new Date(Number(y) + 1, 0, 10))]; }, YEAR);
  assert(opens[0] === true && opens[1] === false && opens[2] === YEAR, JSON.stringify(opens));
  await a.close();
});

await test('Wrapped: slides for you and your partner, and a picture can be made', async () => {
  const a = await open({ partner: true, now: new Date(TODAY.getFullYear(), 11, 27, 12) });
  await a.page.waitForTimeout(800);
  await go(a.page, `#/wrapped/${YEAR}`);
  const slide = () => a.page.$eval('.wr-slide', (e) => ({ kind: e.dataset.kind, text: e.textContent }));
  await a.page.waitForSelector('.wr-slide > svg');
  let t = await slide();
  assert(t.kind === 'intro' && t.text.includes(YEAR), `the first slide shows the year: ${JSON.stringify(t)}`);
  await a.page.click('#wrNext');
  t = await slide();
  assert(t.kind === 'ring' && /hours/.test(t.text), `second slide is hours: ${JSON.stringify(t)}`);
  const made = await a.page.evaluate(async (y) => {
    const w = await import('/js/wrapped.js');
    const s = w.slides(y);
    const out = [];
    for (const x of s) {
      const blob = await w.drawSlide(x);
      const im = blob && await createImageBitmap(blob);
      out.push([x.kind, im?.width, im?.height, blob?.size > 5000, /undefined|NaN|\[object/.test(x.draw())]);
    }
    return out;
  }, YEAR);
  assert(made.length >= 8 && made.some((x) => x[0] === 'top'), `slides: ${made.map((x) => x[0])}`);
  for (const [kind, w, h, big, bad] of made) assert(w === 1080 && h === 1920 && big && !bad, `${kind}: ${w} x ${h}, big ${big}, bad text ${bad}`);
  // Details saved before crew and vote counts were kept get looked up.
  await a.page.waitForFunction(async () => (await import('/js/db.js')).getMovie('5').votes !== undefined, null, { timeout: 8000 });
  // The partner's year has its own slides, or says there is nothing yet.
  await go(a.page, `#/wrapped/${YEAR}?who=partner`);
  assert(/Anne/.test(await text(a.page)), "the partner's Wrapped opens");
  noErrors(a.errors, 'wrapped');
  await a.close();
});

await test('year numbers: highs and lows, highest rated, hours of the day, reactions and milestones', async () => {
  const Y = '2025';
  const film = (id, o) => ({ id, title: `F${id}`, year: '2000', releaseDate: '2000-01-01', runtime: 100, genres: ['Drama'], cast: [], directors: [], countries: ['US'], originalLanguage: 'en', tmdbRating: 7, votes: 500, crew: { camera: [], music: [], editing: [] }, fetchedAt: '2025-01-01T00:00:00Z', ...o });
  const movies = {
    1: film(1, { runtime: 200 }), 2: film(2, { runtime: 60 }), 3: film(3, { year: '1950', releaseDate: '1950-01-01' }), 4: film(4, { votes: 90000 }),
    5: film(5, { votes: 2 }), 6: film(6, { tmdbRating: 5, genres: ['Horror'] }), 7: film(7, { genres: ['Horror'] }), 8: film(8, { genres: ['Horror'], crew: { camera: [], music: [{ id: 9, name: 'Tune Smith' }], editing: [] } }),
  };
  const library = Object.fromEntries(Object.keys(movies).map((k) => [k, { seen: false, rating: k >= 6 ? 4.5 : k <= 3 ? 3 : null, watchlist: false }]));
  const watches = Object.keys(movies).map((k, i) => ({ id: `y${k}`, movieId: k, date: `2025-01-0${i + 1}`, rating: null, note: '', createdAt: '2025-01-01T00:00:00Z' }));
  Object.assign(watches[0], { time: '00:30', felt: ['cried'] }); // 200 minutes: 21:10 to 00:30
  Object.assign(watches[1], { time: '10:00', felt: ['cried', 'laughed'] }); // 60 minutes: 09:00 to 10:00
  const a = await open({ log: { schemaVersion: 1, movies, library, watches, deletedWatches: {}, lists: {}, goals: {}, collections: {}, couple: {}, duels: {} } });
  const y = await a.page.evaluate(async (p) => {
    const v = (await import('/js/year-stats.js')).compute(p);
    const genres = v.group('genres');
    return { ex: Object.fromEntries(v.extremes.map((x) => [x.id, x.key])), most: genres.most.map((g) => [g.label, g.titles]), best: genres.best.map((g) => [g.label, g.avg]), music: v.group('music').most[0]?.label, hours: v.clock.hours, late: v.clock.late, felt: v.felt.map((f) => [f.key, f.count]), ms: v.milestones.map((m) => [m.n, m.key]), days: v.days.length, week1: v.weeks[0].minutes, week2: v.weeks[1].minutes, done: v.finished.length };
  }, Y);
  assert(JSON.stringify(y.ex) === JSON.stringify({ longest: '1', shortest: '2', oldest: '3', popular: '4', obscure: '5', kinder: '6' }), `highs and lows: ${JSON.stringify(y.ex)}`);
  assert(y.most[0][0] === 'Drama' && y.most[0][1] === 5 && y.best[0][0] === 'Horror' && y.best[0][1] === 9 && y.best[1][1] === 6, `genres: ${JSON.stringify([y.most, y.best])}`);
  assert(y.music === 'Tune Smith', 'crew is counted');
  assert(y.hours[21] === 50 && y.hours[22] === 60 && y.hours[23] === 60 && y.hours[0] === 30 && y.hours[9] === 60 && y.hours.reduce((n, x) => n + x, 0) === 260 && y.late === 1, `hours of the day: ${y.hours}`);
  assert(JSON.stringify(y.felt) === '[["cried",2],["laughed",1]]', `reactions: ${JSON.stringify(y.felt)}`);
  assert(JSON.stringify(y.ms) === '[[1,"1"]]' && y.done === 8 && y.days === 365, `milestones: ${JSON.stringify(y.ms)}`);
  assert(y.week1 === 200 + 60 + 500 && y.week2 === 100, `weeks: ${y.week1}, ${y.week2}`);
  // The Stats page shows them, and can sort by rating.
  await go(a.page, `#/stats?p=${Y}`);
  await a.page.waitForSelector('[data-best="1"]');
  assert(/Highs and lows/.test(await text(a.page)) && /Week by week/.test(await text(a.page)), 'new sections on Stats');
  const first = () => a.page.$eval('.two-col .rank-label', (e) => e.textContent.trim());
  await a.page.click('[data-best="1"]');
  assert((await a.page.$$eval('.panel', (ps) => ps.find((p) => p.querySelector('h2')?.textContent === 'Genres')?.querySelector('.rank-label')?.textContent.trim())) === 'Horror', `highest rated genre first: ${await first()}`);
  noErrors(a.errors, 'year numbers');
  await a.close();
});

await test('the app check finds problems in a log and checks every hand-picked title', async () => {
  const a = await open();
  const problems = await a.page.evaluate(async () => {
    const c = await import('/js/check.js');
    const log = JSON.parse(JSON.stringify((await import('/js/db.js')).getState()));
    log.watches.push({ ...log.watches[0], id: 'dup' });
    log.watches.push({ ...log.watches[0], id: 'future', date: '2999-01-01' });
    return c.logProblems(log).map((x) => x.kind);
  });
  assert(problems.includes('Logged twice') && problems.includes('Future date'), JSON.stringify(problems));
  await go(a.page, '#/check');
  await a.page.click('#runCheck');
  await a.page.waitForSelector('#copyReport', { timeout: 60000 });
  const t = await text(a.page);
  assert(/titles? and \d+ people checked/.test(t), `report should show: ${t.slice(0, 300)}`);
  noErrors(a.errors, 'check');
  await a.close();
});

await test('a seen film with no runtime counts as a typical length, one not out yet does not', async () => {
  const a = await open();
  const r = await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    const c = await import('/js/check.js');
    return { seen: db.filmMinutes(db.getMovie('7')), soon: db.filmMinutes(db.getMovie('8')), problems: c.logProblems(db.getState()).map((x) => x.text) };
  });
  assert(r.seen === 105 && r.soon === 0, JSON.stringify(r));
  assert(!r.problems.some((t) => /Coming Soon/.test(t)), `a film not out yet should not be flagged: ${r.problems}`);
  await a.close();
});

await test('year heatmap colours days and shows what a day held', async () => {
  const a = await open();
  await go(a.page, `#/stats?p=${YEAR}`);
  const lit = await a.page.$$eval('#heatmap [data-day]:not(.hm-0)', (els) => els.length);
  assert(lit >= 3, `expected at least 3 coloured days, got ${lit}`);
  await a.page.click('#heatmap .hm-grid i.hm-2, #heatmap .hm-grid i.hm-1, #heatmap .hm-grid i.hm-3, #heatmap .hm-grid i.hm-4');
  const t = await a.page.$eval('#heatmap', (e) => e.innerText);
  assert(/Parasite|Dune|Crash Landing/.test(t), `tapping a day lists it: ${t.slice(-200)}`);
  noErrors(a.errors, 'heatmap');
  await a.close();
});

await test('bingo: a personal card each, together squares, and a race to fill it', async () => {
  const a = await open({ partner: true, now: new Date(2026, 11, 20, 12) }); // a month with a card made the old way
  await a.page.waitForTimeout(800);
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js');
    const db = await import('/js/db.js');
    const p = await import('/js/partner.js');
    const ym = '2026-12';
    const ids = (c) => c.squares.map((x) => x.id).join();
    const mine = b.card(ym, { self: db.getState(), duo: true }), again = b.card(ym, { self: db.getState(), duo: true });
    const hers = b.card(ym, { self: p.log(), duo: true });
    // Habits from the year before: lots of K-drama for one person, reality TV for the other.
    const show = (id, lang, genres) => ({ id, kind: 'tv', title: `S${id}`, originalLanguage: lang, genres, seasons: [{ n: 1, runtime: 60 }] });
    const eps = (key, n) => Array.from({ length: n }, (_, i) => ({ id: `${key}${i}`, movieId: key, season: 1, eps: String(i + 1), date: `2025-0${1 + (i % 9)}-10`, createdAt: `2029-01-0${1 + (i % 9)}` }));
    const him = { movies: { 'tv:1': show(1, 'ko', ['Drama']) }, library: {}, watches: eps('tv:1', 12) };
    const her = { movies: { 'tv:2': show(2, 'en', ['Reality']) }, library: {}, watches: eps('tv:2', 12) };
    const texts = (st) => b.card('2026-01', { self: st, duo: true }).squares;
    const hc = texts(him), sc = texts(her);
    // The together squares.
    const T = Object.fromEntries(b.TOGETHER.map((t) => [t.id, t]));
    const e = { w: { movieId: '9', date: '2030-01-05', rating: 4, with: ['Anne'] }, m: { id: 9 }, rewatch: false };
    const other = { library: { 9: { rating: 4, watchlist: true } }, watches: [] };
    const tog = ['t:with', 't:first'].map((id) => T[id].test(e, { buddy: 'Anne', other }));
    tog.push(T['t:comedy'].test({ ...e, m: { id: 9, genres: ['Comedy'] } }, { buddy: 'Anne' }), T['t:two'].test({ w: { movieId: 'tv:3', eps: '1-2', with: ['Anne'] }, m: {} }, { buddy: 'Anne' }));
    // A card saved with a square that was taken out gets its replacement, not a dead square.
    const old = b.cardFor('2026-02', { couple: { bingo: { 'card:2026-02': { size: 4, squares: [{ id: 't:list', text: 'old' }, { id: 't:fav', text: 'old' }] } } } }, true).squares.map((x) => x.id).join();
    tog.push(old === 't:two,t:comedy');
    const epTogether = T['t:eps'].test({ w: { movieId: 'tv:3', with: ['Anne'] }, m: {} }, { buddy: 'Anne' }) && !T['t:eps'].test({ w: { movieId: 'tv:3', with: [] }, m: {} }, { buddy: 'Anne' });
    const outings = b.TOGETHER.filter((x) => /cinema/i.test(x.text)).length;
    const seenAlready = T['t:first'].test(e, { buddy: 'Anne', other: { library: { 9: { seen: true } } } });
    const crd = { squares: [{ id: 'a' }, { id: 'b' }, { id: 'free', free: true }] };
    return {
      stable: ids(mine) === ids(again), differ: ids(mine) !== ids(hers), n: mine.squares.length, year: b.card('2026', { self: db.getState(), duo: true }).squares.length,
      together: mine.squares.filter((x) => x.kind === 'together').length, solo: b.card(ym, { self: db.getState(), duo: false }).squares.filter((x) => x.kind === 'together').length,
      kdrama: hc.some((x) => x.kind === 'mine' && x.text === 'A K-drama episode'), reality: sc.some((x) => x.kind === 'mine' && x.text === 'Some reality TV'), herKdrama: sc.some((x) => x.kind === 'mine' && /K-drama/.test(x.text)),
      tog, seenAlready, epTogether, outings, scoreSquares: [...b.SQUARES, ...b.TOGETHER].filter((x) => /rate something|same score|\/10 or lower/i.test(x.text)).map((x) => x.text),
      filled: b.filledOn(crd, { a: { w: { date: '2030-01-03' } }, b: { w: { date: '2030-01-09' } } }), notYet: b.filledOn(crd, { a: { w: { date: '2030-01-03' } } }),
      win: [b.winner('2030-01-09', '2030-01-12'), b.winner('', '2030-01-12'), b.winner('2030-01-09', '2030-01-09'), b.winner('', '')],
    };
  });
  assert(r.stable && r.differ && r.n === 16 && r.year === 25 && r.together === 3 && r.solo === 0, JSON.stringify(r));
  assert(r.kdrama && r.reality && !r.herKdrama, `habit squares: ${JSON.stringify(r)}`);
  assert(!r.scoreSquares.length, `no square may ask for a particular score: ${r.scoreSquares}`);
  assert(r.epTogether && r.outings === 0, `together squares must work at home: ${JSON.stringify(r)}`);
  assert(r.tog.every(Boolean) && !r.seenAlready, `together squares: ${JSON.stringify(r.tog)}`);
  assert(r.filled === '2030-01-09' && r.notYet === '' && r.win.join() === 'me,them,tie,', JSON.stringify(r));
  await go(a.page, '#/bingo');
  let t = await text(a.page);
  assert(/of 16/.test(t) && /Anne: \d+ of 16/.test(t) && /different card/.test(t) && /when they fill it/.test(t), t.slice(0, 600));
  await a.page.click('#secret');
  await a.page.waitForTimeout(200);
  const secret = await a.page.evaluate(async () => (await import('/js/bingo.js')).isSecret());
  t = await text(a.page);
  assert(secret && /only sees that you're playing/.test(t), 'secret choice saved');
  // Spot squares: some on every card, matched to what each person watches, ticked by hand.
  const sp = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js');
    const show = (id, lang, genres) => ({ id, kind: 'tv', title: `S${id}`, originalLanguage: lang, genres, seasons: [{ n: 1, runtime: 60 }] });
    const eps = (key, n) => Array.from({ length: n }, (_, i) => ({ id: `${key}${i}`, movieId: key, season: 1, eps: String(i + 1), date: `2025-0${1 + (i % 9)}-10`, createdAt: `2029-01-0${1 + (i % 9)}` }));
    const him = { movies: { 'tv:1': show(1, 'ko', ['Drama']) }, library: {}, watches: eps('tv:1', 12) };
    const her = { movies: { 'tv:2': show(2, 'en', ['Reality']) }, library: {}, watches: eps('tv:2', 12) };
    const spots = (st, p) => b.card(p, { self: st, duo: true }).squares.filter((x) => x.kind === 'spot');
    const hs = spots(him, '2026-01'), rs = spots(her, '2026-01');
    const places = [...b.SQUARES, ...b.TOGETHER].filter((x) => /cinema|friend's place/i.test(x.text)).length;
    return { n: hs.length, year: spots(him, '2026').length, k: hs.filter((x) => x.id.startsWith('k:')).length, r: rs.filter((x) => x.id.startsWith('r:')).length, herK: rs.some((x) => x.id.startsWith('k:')), places };
  });
  assert(sp.n === 4 && sp.year === 6 && sp.k === 2 && sp.r === 2 && !sp.herK && sp.places === 0, JSON.stringify(sp));
  // The card is saved the first time it's shown, so refreshed title details can't reshuffle it.
  const frozen = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js'); const db = await import('/js/db.js');
    const ym = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const saved = db.getCouple('bingo')[`card:${ym}`];
    const shown = b.cardFor(ym, db.getState(), true).squares.map((x) => x.id).join();
    db.saveMovie({ ...db.getMovie('1'), genres: ['Western'], cast: [] });
    return { saved: !!saved?.squares?.length, same: shown === b.cardFor(ym, db.getState(), true).squares.map((x) => x.id).join(), match: shown === saved.squares.map((x) => x.id).join() };
  });
  assert(frozen.saved && frozen.same && frozen.match, JSON.stringify(frozen));
  await a.page.waitForTimeout(300); // let the page redraw after the changed title details above
  const before = Number((await text(a.page)).match(/(\d+) of 16/)[1]);
  await a.page.click('.bsq:has(.bkind[title^="Spot"])');
  await a.page.click('#spot');
  await a.page.waitForTimeout(300);
  t = await text(a.page);
  const after = Number(t.match(/(\d+) of 16/)[1]);
  assert(after === before + 1, `hand tick counts: ${before} -> ${after}`);
  await a.page.click('#unspot'); // the square is still open
  await a.page.waitForTimeout(300);
  assert(Number((await text(a.page)).match(/(\d+) of 16/)[1]) === before, 'undo removes the hand tick');
  noErrors(a.errors, 'bingo');
  await a.close();
});

await test('bingo: from January 2027 the monthly card is made from what each person really watches', async () => {
  const a = await open({ partner: true, now: new Date(2027, 0, 3, 12) });
  await a.page.waitForTimeout(500);
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js'), M = await import('/js/bingo-month.js');
    const day = (n) => { const d = new Date(2026, 11, 31, 12); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const log = () => ({ movies: {}, library: {}, watches: [], couple: {} });
    const film = (st, id, n, genres, extra = {}, w = {}) => { st.movies[id] = { id, title: `F${id}`, year: '2015', genres, originalLanguage: 'en', runtime: 110, cast: [{ id: 5, name: 'Actor' }], ...extra }; st.watches.push({ id: `f${id}`, movieId: id, date: day(n), createdAt: day(n), ...w }); };
    const show = (st, id, genres, lang, every, w = {}, until = 90) => { st.movies[`tv:${id}`] = { id, kind: 'tv', title: `S${id}`, year: '2022', genres, originalLanguage: lang }; for (let n = 0, k = 1; n < until; n += every, k++) st.watches.push({ id: `s${id}-${k}`, movieId: `tv:${id}`, kind: 'tv', season: 1, eps: String(k), date: day(n), createdAt: day(n), ...w }); };
    // He: crime shows and K-drama most days, a thriller or comedy a week, one old horror film.
    const him = log();
    show(him, 1, ['Crime', 'Drama'], 'en', 2, { service: 'Netflix', with: ['Anne'] }); show(him, 2, ['Drama', 'Comedy'], 'ko', 3, { service: 'Viki' }); show(him, 3, ['Animation'], 'ja', 5);
    for (let i = 0; i < 12; i++) film(him, String(100 + i), i * 7 + 1, i % 2 ? ['Thriller'] : ['Comedy', 'Romance'], { year: String(1988 + i * 3) }, { service: 'Netflix' });
    film(him, '200', 40, ['Horror'], { year: '1962', originalLanguage: 'it' });
    // She: only reality TV, and nothing together.
    const her = log(); show(her, 9, ['Reality'], 'en', 2); show(her, 8, ['Reality', 'Comedy'], 'en', 4);
    // Three weeks of diary, but a long list of films marked as seen.
    const fresh = log();
    for (let i = 0; i < 40; i++) { fresh.movies[`9${i}`] = { id: `9${i}`, title: 'x', year: '2005', genres: i < 37 ? ['Action'] : ['Western'], originalLanguage: 'en' }; fresh.library[`9${i}`] = { seen: true }; }
    for (let i = 0; i < 6; i++) film(fresh, String(300 + i), i * 3 + 1, ['Drama'], { year: '2021' });
    const card = (st, p = '2027-01', duo = true) => b.card(p, { self: st, duo, buddy: 'Anne' });
    const view = (c) => c.squares.map((x) => `${x.kind}|${x.id}|${x.text}`);
    const pers = [him, her, fresh, log()].map((st) => ['2027-01', '2027-02', '2027-03'].map((p) => view(card(st, p))));
    // A card made the old way by a phone that hadn't updated: what is ticked stays, the rest is new.
    const late = structuredClone(him);
    late.couple.bingo = { 'card:2027-01': { size: 4, squares: ['s:rain', 'nordic', 's:airport', 'horror', 'p:person:77'].map((id) => ({ id, text: id })) }, '2027-01|s:rain': { key: '', date: '2027-01-02' } };
    film(late, '400', -2, ['Horror']);
    const ld = view(b.cardFor('2027-01', late, true, null, 'Anne'));
    const more = M.countSquare('m:on:2:t:with', () => b.TOGETHER[0]), we = (d, w) => ({ w: { movieId: '1', date: d, with: w } });
    const m = M.countSquare('m:days:2'), e = (d) => ({ w: { movieId: '1', date: d } });
    return { pers, ld, solo: card(him, '2027-01', false).squares.filter((x) => x.kind === 'together').length, count: [m.all([e('2027-01-01'), e('2027-01-01')]), m.all([e('2027-01-01'), e('2027-01-04')]).w.date, more.count([we('2027-01-01', ['Anne']), we('2027-01-02', []), we('2027-01-03', ['Anne'])], { buddy: 'Anne' })] };
  });
  if (process.env.SHOW) console.log(JSON.stringify(r, null, 1));
  const [him, her, fresh, none] = r.pers.map((cs) => cs.flat());
  const n = (list, re) => list.filter((x) => re.test(x)).length;
  assert(r.pers.flat().every((c) => c.length === 16 && new Set(c.map((x) => x.split('|')[1])).size === 16 && new Set(c.map((x) => x.split('|')[2])).size === 16), 'always 16 different squares');
  // Nothing he hardly ever watches, no person to track down, and only common things to spot.
  assert(!n(him, /Horror|classic|lang:it|nordic|Reality|r:|person/), him.join('\n'));
  assert(n(him, /tvg:Crime|tvlang:ko/) && n(him, /m:days/) === 3 && !n(him, /^any/), him.join('\n'));
  assert(!n([...him, ...her, ...fresh, ...none], /s:(rain|airport|shake|montage|wedding|fakedeath|countdown|twins)/), 'rare scenes are left out');
  assert(r.pers.flat().every((c) => n(c, /^spot/) === 3), 'three to spot');
  assert(n(him, /^together/) === 9 && n(her, /^together/) === 3 && r.solo === 0, 'together squares follow how often they watch together');
  assert(n(her, /tvg:Reality/) && n(her, /r:/) && !n(her, /\|(k|a):|\|p:g:|film/i), her.join('\n'));
  assert(n(fresh, /g:Action/) && !n(fresh, /Western/), fresh.join('\n'));
  assert(r.ld.length === 16 && n(r.ld, /s:rain|\|horror\|/) === 2 && !n(r.ld, /s:airport|nordic|person/), r.ld.join('\n'));
  assert(r.count[0] === null && r.count[1] === '2027-01-04' && r.count[2] === 2, JSON.stringify(r.count));
  await go(a.page, '#/bingo');
  assert(await a.page.locator('.bingo-4 .bsq').count() === 16 && /made from your diary/.test(await text(a.page)), 'the card opens');
  await a.page.locator('.bsq:has(.bkind[title^="Spot"])').first().click();
  assert(/Films and episodes both count/.test(await a.page.innerText('.bingo-detail')), 'says why a square is there');
  const same = await a.page.evaluate(async () => { const b = await import('/js/bingo.js'), db = await import('/js/db.js'); const s = db.getCouple('bingo')['card:2027-01'], c = b.cardFor('2027-01', db.getState(), true); return s.v === 2 && s.squares.every((q, i) => q.id === c.squares[i].id && q.kind === c.squares[i].kind && (c.squares[i].hand || c.squares[i].test || c.squares[i].all)); });
  assert(same, 'saved and rebuilt the same');
  noErrors(a.errors, 'monthly bingo');
  if (process.env.SHOT) await a.page.screenshot({ path: process.env.SHOT });
  await a.close();
});

await test('bingo: the big yearly board from 2027 follows the calendar year and shares nothing', async () => {
  // New Year's Eve: still the 2026 card, and 2027 can't be opened yet.
  const eve = await open({ partner: true, now: new Date(2026, 11, 31, 23, 50) });
  await eve.page.waitForTimeout(500);
  await go(eve.page, '#/bingo?p=2026');
  assert(await eve.page.locator('.bingo-5 .bsq').count() === 25, 'the 2026 card stays 5 x 5');
  await go(eve.page, '#/bingo?p=2027');
  assert(await eve.page.locator('.bingo-10').count() === 0, 'the 2027 board must not open before 1 January');
  assert(await eve.page.evaluate(async () => !(await import('/js/db.js')).getCouple('bingo')['card:2027']), 'nothing saved early');
  noErrors(eve.errors, 'new year eve');
  await eve.close();

  // Just after midnight: the new board, with the old one under "Last year".
  const log = sampleLog();
  log.watches = log.watches.filter((w) => w.date < '2027'); // on this clock nothing is watched in 2027 yet, whatever day the checks run
  log.couple = { bingo: { 'card:2026': { size: 5, squares: Array.from({ length: 25 }, (_, i) => (i === 12 ? { id: 'free', text: 'Free square' } : { id: 'horror', text: 'A horror film' })), updatedAt: new Date().toISOString() } } };
  const a = await open({ partner: true, log, now: new Date(2027, 0, 1, 0, 5) });
  await a.page.waitForTimeout(500);
  // First without a connection: no board is made from guesses.
  await a.page.route('https://api.themoviedb.org/**', (r) => r.abort());
  await go(a.page, '#/bingo?p=2027');
  await a.page.waitForSelector('#makeAgain');
  await a.page.unroute('https://api.themoviedb.org/**');
  // Then for real. Nothing from Iran can be watched here, every Nolan film but one is
  // seen. Everything else has plenty.
  const asked = [];
  await a.page.route('https://api.themoviedb.org/**', bingoTmdb(asked));
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); for (let i = 0; i < 9; i++) db.setSeen(String(500000 + i), true); });
  await a.page.click('#makeAgain');
  await a.page.waitForSelector('.bingo-10', { timeout: 30000 });
  assert(asked.length > 50 && asked.every((u) => u.searchParams.get('watch_region') === 'NO' && /flatrate.*rent/.test(u.searchParams.get('with_watch_monetization_types'))), 'only looks for what can be watched in Norway');
  assert(await a.page.locator('.bingo-10 .bsq').count() === 100, '100 squares on 1 January');
  let t = await text(a.page);
  assert(/1 January to 31 December 2027/.test(t) && /of 100/.test(t) && /Anne hasn't opened this year's board yet/.test(t) && /Last year/.test(t), t.slice(0, 700));
  await a.page.click('[data-p="2026"]');
  assert(await a.page.locator('.bingo-5 .bsq').count() === 25, 'last year\'s card is still there');
  await a.page.click('[data-p="2027"]');
  // Counting, hand ticks and the split between the two boards.
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js'), y = await import('/js/bingo-year.js'), db = await import('/js/db.js'), p = await import('/js/partner.js');
    const me = db.getState(), her = p.log();
    const F = await import('/js/bingo-find.js');
    const mine = b.cardFor('2027', me, true, her), hers = b.cardFor('2027', her, true, me);
    // The same two boards when neither is saved, whoever works them out.
    const bare = (st) => ({ ...st, couple: {} });
    const m2 = b.cardFor('2027', bare(me), true, bare(her)), h2 = b.cardFor('2027', bare(her), true, bare(me));
    const shared = (x, z) => x.squares.filter((q) => z.squares.some((o) => o.id === q.id || o.text === q.text)).map((q) => q.text);
    const kinds = (c) => Object.fromEntries(Object.keys(y.GROUPS).map((g) => [g, c.squares.filter((q) => q.group === g).length]));
    const fake = { movies: {}, library: { 'tv:7': { eps: { 1: { r: '1-6' } } }, 5: { seen: true } }, watches: [], couple: {} };
    const add = (id, date, m, extra = {}) => { fake.movies[id] = { id, genres: [], originalLanguage: 'en', ...m }; fake.watches.push({ id: `x${fake.watches.length}`, movieId: id, date, createdAt: date, ...extra }); };
    for (let i = 1; i <= 16; i++) add(`h${i}`, `2027-01-${String(i).padStart(2, '0')}`, { title: `H ${i}`, genres: ['Horror'], year: '1985' });
    add('h1', '2027-02-01', { title: 'H 1', genres: ['Horror'], year: '1985' });
    add('old', '2026-12-31', { title: 'Q', origin: ['IS'] });
    add('undated', null, { title: 'X', origin: ['FR'] });
    const show = { kind: 'tv', title: 'S', year: '1990', seasons: [{ n: 1, episodes: 8 }] };
    add('tv:7', '2027-03-01', show, { kind: 'tv', season: 1, eps: '7' });
    add('tv:7', '2027-03-02', show, { kind: 'tv', season: 1, eps: '8', with: ['Anne'] });
    const { got, prog } = b.tally('2027', { buddy: 'Anne' }, fake, { size: 10, big: true, squares: y.POOL });
    const sq = (id) => y.POOL.find((q) => q.id === id), seen = F.seenIn(me);
    const okay = await F.doable(['y:c:IR', 'y:c:FR', 'y:d:christophernolan', 'y:d:davidlynch', 'y:g:horror', 'y:t:q', 'y:k:heist'].map(sq), () => seen);
    const ideas = await F.titlesFor(sq('y:d:davidlynch'), seen);
    return {
      okay: [...okay].sort().join(), ideas: ideas.length, unknown: mine.squares.filter((q) => ['y:c:IR', 'y:d:christophernolan'].includes(q.id)).length,
      worst: b.card('2027', { self: bare(me), duo: true, other: bare(her), ok: new Set() }).squares.length, rewatch0: [...y.POOL, ...b.card('2027-01', { self: me, duo: true }).squares].filter((q) => /rewatch/i.test(q.text)).length, need: mine.squares.every((q) => q.need >= 1),
      same: shared(mine, hers), sameBare: shared(m2, h2), n: [mine, hers, m2, h2].map((c) => new Set(c.squares.map((q) => q.id)).size), kinds: [kinds(m2), kinds(h2)],
      late: b.cardFor('2027', { ...me, couple: { bingo: { 'card:2027': { size: 5, squares: [{ id: 'horror', text: 'x' }] } } } }, true, her).squares.length,
      saved: !!me.couple.bingo['card:2027'], alone: b.cardFor('2027', bare(me), false).squares.length, ids: new Set(y.POOL.map((q) => q.id)).size === y.POOL.length,
      ratings: y.POOL.filter((q) => /\brat(e|ed|ing)\b|\/10|cinema|watchlist/i.test(q.text)).map((q) => q.text),
      horror: got['y:g:horror']?.w.date, films: prog['y:b:films'].n, run: got['y:b:run-film']?.w.date, seasons: prog['y:b:seasons'].n, mini: prog['y:b:mini'].n, long: prog['y:b:longseason'].n, withHer: prog['y:w:seasons'].n,
      before: !!got['y:t:q'], undated: !!got['y:c:FR'], pilots: prog['y:b:pilots'].n,
    };
  });
  assert(!r.same.length && !r.sameBare.length, `squares on both boards: ${r.same} ${r.sameBare}`);
  assert(r.n.every((n) => n === 100) && r.alone === 100 && r.late === 100 && r.ids && r.saved, JSON.stringify(r));
  assert(['together', 'spot', 'director', 'big'].every((g) => r.kinds[0][g] >= 7 && r.kinds[1][g] >= 7), JSON.stringify(r.kinds));
  assert(!r.ratings.length, `against the house rules: ${r.ratings}`);
  assert(r.horror === '2027-01-15' && r.films === 16 && r.run === '2027-01-10', JSON.stringify(r));
  assert(r.seasons === 1 && r.mini === 1 && r.long === 0 && r.withHer === 1 && r.pilots === 0, JSON.stringify(r));
  assert(r.okay === 'y:c:FR,y:d:davidlynch,y:g:horror,y:k:heist,y:t:q' && r.ideas === 6 && !r.unknown && !r.rewatch0 && r.worst === 100, `doable squares: ${JSON.stringify([r.okay, r.ideas, r.unknown, r.rewatch0])}`);
  assert(!r.before && !r.undated, 'only entries dated in 2027 count');
  // A tap on a country suggests films, with where to watch them; a title hunt only on request.
  await a.page.locator('.bsq[data-sq^="y:c:"]').first().click();
  await a.page.waitForSelector('.ideas li');
  assert(/You haven't seen/.test(await text(a.page)) && /Netflix/.test(await a.page.locator('.ideas').innerText()), 'suggestions with a service');
  await a.page.locator('.bsq[data-sq^="y:t:"]:not(.on)').first().click();
  assert(await a.page.locator('.ideas').count() === 0, 'no spoilers for a title hunt');
  await a.page.click('#hint');
  await a.page.waitForSelector('.ideas li');
  const score = async () => Number((await text(a.page)).match(/(\d+) of 100/)[1]);
  const before = await score();
  assert(/^Spot it on screen/.test(await a.page.locator('.blist h3').first().innerText()), 'what has to be remembered while watching comes first');
  if (process.env.SHOT_LIST) { await a.page.evaluate(() => document.querySelector('.blist').scrollIntoView()); await a.page.screenshot({ path: process.env.SHOT_LIST }); }
  const spot = a.page.locator('.brow', { hasText: /./ }).and(a.page.locator('[data-row^="y:s:"]')).first();
  await spot.click();
  await a.page.click('#spot');
  await a.page.waitForTimeout(300);
  assert(await score() === before + 1, 'a spotted square counts');
  await a.page.click('[data-show="done"]');
  assert(await a.page.locator('.brow.on').count() === before + 1, 'and shows under Done');
  noErrors(a.errors, 'big bingo');
  await a.close();
});

await test('you vs the crowd lists guilty pleasures', async () => {
  const a = await open();
  await go(a.page, '#/crowd');
  const t = await text(a.page);
  // Spirited Away 10 vs 7.5 crowd: a guilty pleasure by 2.5.
  assert(/Guilty pleasures/i.test(t) && /Spirited Away/.test(t) && /\+2\.5/.test(t), t.slice(0, 500));
  noErrors(a.errors, 'crowd');
  await a.close();
});

await test('episode heatmap colours episodes and marks seen ones', async () => {
  const a = await open();
  await go(a.page, '#/eps/10');
  await a.page.waitForSelector('.ep-map [data-ep]', { timeout: 8000 });
  const r = await a.page.$$eval('.ep-map [data-ep]', (els) => ({ n: els.length, seen: els.filter((e) => e.querySelector('i')).length, colours: new Set(els.map((e) => e.className.split(' ')[1])).size }));
  assert(r.n === 16 && r.seen === 10 && r.colours >= 4, JSON.stringify(r));
  noErrors(a.errors, 'episode map');
  await a.close();
});

await test('people milestones: leaderboard and a toast when a step is passed', async () => {
  const a = await open();
  const r = await a.page.evaluate(async () => {
    const m = await import('/js/milestones.js');
    const list = [{ id: 1, role: 'acting', name: 'X', count: 25 }, { id: 2, role: 'acting', name: 'Y', count: 9 }];
    return { steps: [m.stepOf(9), m.stepOf(10), m.stepOf(26), m.nextStep(26)], up: m.newlyReached(list, { 'acting:1': 10 }).map((p) => p.name) };
  });
  assert(r.steps.join() === '0,10,25,50' && r.up.join() === 'X', JSON.stringify(r));
  await go(a.page, '#/people');
  const t = await text(a.page);
  assert(/Actor A/.test(t), t.slice(0, 300));
  noErrors(a.errors, 'people');
  await a.close();
});

await test('guess the film: ten questions with one right answer each', async () => {
  const a = await open({ partner: true });
  await a.page.waitForTimeout(800);
  await go(a.page, '#/quiz');
  await a.page.waitForSelector('.quiz-opt');
  for (let i = 0; i < 12; i++) {
    const opt = await a.page.$('.quiz-opt:not([disabled])');
    if (!opt) break;
    await opt.click();
    await a.page.click('#next');
  }
  const t = await text(a.page);
  assert(/\/ \d+/.test(t) && /Play again/.test(t), t.slice(0, 300));
  const ok = await a.page.evaluate(async () => {
    const q = await import('/js/quiz.js');
    const db = await import('/js/db.js');
    return q.questions({ s: db.getState(), rated: [], seen: new Set(), first: new Map(), wl: [] }).length === 0;
  });
  assert(ok, 'an empty log gives no questions');
  noErrors(a.errors, 'quiz');
  await a.close();
});

await test('blurry poster: five rounds, points for speed, daily score saved', async () => {
  const a = await open({ partner: true });
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/blur.js');
    const items = Array.from({ length: 8 }, (_, i) => ({ key: String(i), title: `T${i}`, posterPath: '/x.jpg' }));
    const r1 = b.rounds(items, '2030-01-01'), r2 = b.rounds(items, '2030-01-01');
    return { n: r1.length, same: JSON.stringify(r1) === JSON.stringify(r2), fair: r1.every((x) => x.options.length === 4 && x.options.some((o) => o.key === x.it.key)), pts: [b.points(0), b.points(7.5), b.points(15), b.points(40)], few: b.rounds(items.slice(0, 3), 'x').length };
  });
  assert(r.n === 5 && r.same && r.fair && r.pts.join() === '10,6,1,1' && r.few === 0, JSON.stringify(r));
  await go(a.page, '#/blur');
  await a.page.click('#go');
  for (let i = 0; i < 5; i++) {
    await a.page.waitForSelector('.blur-img');
    await a.page.click('.quiz-opt:not([disabled])');
    await a.page.click('#nextR');
  }
  const t = await text(a.page);
  assert(/\/ 50/.test(t), t.slice(0, 300));
  const saved = await a.page.evaluate(async () => Object.values((await import('/js/db.js')).getCouple('blur')).length);
  assert(saved === 1, 'daily score should be saved');
  noErrors(a.errors, 'blur');
  await a.close();
});

await test('monthly showdown: rounds decide the month, trophies go on the shelf', async () => {
  const a = await open({ partner: true });
  const r = await a.page.evaluate(async () => {
    const s = await import('/js/showdown.js');
    const j = (me, them) => s.judge(me, them).winner;
    const shelf = s.shelf([{ month: '2025-01', winner: 'me' }, { month: '2025-02', winner: 'them' }, { month: '2025-03', winner: 'me' }, { month: '2026-01', winner: 'tie' }, { month: '2026-02', winner: 'me', current: true }]);
    return {
      w: [j({ minutes: 300, titles: 1, episodes: 9 }, { minutes: 100, titles: 4, episodes: 2 }), j({ minutes: 100, titles: 2, episodes: 0 }, { minutes: 200, titles: 2, episodes: 0 }), j({ minutes: 0, titles: 0, episodes: 0 }, { minutes: 0, titles: 0, episodes: 0 })],
      shelf,
    };
  });
  assert(r.w.join() === 'me,them,none', JSON.stringify(r.w));
  assert(r.shelf[0].year === '2026' && r.shelf[0].ties === 1 && r.shelf[1].me === 2 && r.shelf[1].them === 1, JSON.stringify(r.shelf));
  await a.page.waitForTimeout(800);
  await go(a.page, '#/showdown');
  const t = await text(a.page);
  assert(/Trophy shelf/.test(t) && /Anne/.test(t) && /Hours/.test(t), t.slice(0, 400));
  noErrors(a.errors, 'showdown');
  await a.close();
});

await test('six degrees finds the shortest link through seen titles', async () => {
  const a = await open();
  const r = await a.page.evaluate(async () => {
    const d = await import('/js/degrees.js');
    const f = (id, cast) => ({ id, title: `F${id}`, cast: cast.map((c) => ({ id: c, name: `P${c}` })) });
    const st = { movies: { 1: f(1, [1, 2]), 2: f(2, [2, 3]), 3: f(3, [3, 4]), 4: f(4, [1, 4]), 5: f(5, [5, 6]) }, library: { 1: { seen: true }, 2: { seen: true }, 3: { seen: true }, 5: { seen: true } }, watches: [] };
    const g = d.graph([st]);
    // Film 4 isn't seen, so 1 to 4 takes three steps, not one.
    return { c: d.chain(g, 1, 4), none: d.chain(g, 1, 5), self: d.chain(g, 2, 2) };
  });
  assert(JSON.stringify(r.c) === JSON.stringify([1, '1', 2, '2', 3, '3', 4]) && r.none === null && r.self.length === 1, JSON.stringify(r));
  noErrors(a.errors, 'degrees');
  await a.close();
});

await test('watcher personality: a name, sliders, and both cards side by side', async () => {
  const a = await open({ partner: true });
  const r = await a.page.evaluate(async () => {
    const p = await import('/js/personality.js');
    const base = { series: { v: 0.2 }, world: { v: 0.3 }, era: { v: 0.2 }, critic: { v: 0.6 }, rewatch: { v: 0.1 }, weekend: { v: 0.3 } };
    return [p.archetype(base), p.archetype({ ...base, series: { v: 0.8 }, world: { v: 0.7 } }), p.archetype({ ...base, series: { v: 0.5 }, era: { v: 0.7 } })];
  });
  assert(r.join('|') === 'The Curious Film Buff|The Globetrotting Binger|The Old-School All-Rounder', r.join('|'));
  // One very long show must not outweigh a shelf of films.
  const w = await a.page.evaluate(async () => {
    const p = await import('/js/personality.js');
    const film = (i) => ({ key: String(i), kind: 'movie', minutes: 110, eps: 0, snap: { title: `F${i}`, year: '2010', originalLanguage: 'en', genres: ['Comedy'] } });
    const poke = { key: 'tv:1', kind: 'tv', minutes: 1000 * 22, eps: 1000, snap: { title: 'Pocket Show', year: '1997', originalLanguage: 'ja', genres: ['Animation', 'Family'] } };
    const kd = { key: 'tv:2', kind: 'tv', minutes: 16 * 65, eps: 16, snap: { title: 'K', year: '2020', originalLanguage: 'ko', genres: ['Drama'] } };
    const films = Array.from({ length: 40 }, (_, i) => film(i));
    const prof = p.profile({ titles: [...films, poke, kd] });
    const tr = p.traits({ totals: { avgRating: 7, rewatches: 0, newMovies: 40 }, byWeekday: Array.from({ length: 7 }, () => ({ entries: 0 })) }, prof, { started: 2, done: 1 });
    return { poke: p.weight(poke), kd: p.weight(kd), film: p.weight(film(0)), series: tr.series.v, finishNone: tr.finish.none, name: p.archetype(tr, prof.taste), sum: p.summary(tr, prof) };
  });
  assert(w.film === 1 && w.poke > 13 && w.poke < 14 && Math.round(w.kd) === 3 && w.series < 0.35 && w.finishNone, JSON.stringify(w));
  assert(/Film Buff$/.test(w.name) && /^Mostly films/.test(w.sum), JSON.stringify(w));
  // Sub-genres from keywords and language count, and one that stands out goes in the name.
  const k = await a.page.evaluate(async () => {
    const p = await import('/js/personality.js');
    const film = (i, extra = {}) => ({ key: String(i), kind: 'movie', minutes: 100, eps: 0, snap: { title: `F${i}`, year: '2015', originalLanguage: 'en', genres: ['Drama'], kw: [], ...extra } });
    const titles = [...Array.from({ length: 12 }, (_, i) => film(i)), ...Array.from({ length: 4 }, (_, i) => film(100 + i, { genres: ['Science Fiction'], kw: ['time travel'] }))];
    const prof = p.profile({ titles });
    const kd = [...p.kindsOf({ kind: 'tv', snap: { genres: ['Drama'], originalLanguage: 'ko' } })];
    return { taste: prof.taste?.word, stand: prof.standouts.map((x) => x.label), kd };
  });
  assert(k.taste === 'Time-Travel' && k.stand.includes('Time travel') && k.kd.includes('kdrama'), JSON.stringify(k));
  await a.page.waitForTimeout(800);
  await go(a.page, '#/personality');
  const n = await a.page.$$eval('.persona', (els) => els.length);
  const t = await text(a.page);
  assert(n === 2 && /Anne/.test(t) && /Share both cards/.test(t) && /How this is worked out/.test(t) && /Feel-good/.test(t), `${n} ${t.slice(0, 300)}`);
  await a.page.click('[data-p="year"]');
  const ty = await text(a.page);
  assert(/This year, from diary entries with a date/.test(ty) && /#\/personality\?p=year/.test(await a.page.evaluate(() => location.hash)), ty.slice(0, 300));
  await a.page.click('[data-p="month"]');
  noErrors(a.errors, 'personality');
  await a.close();
});

await test('christmas calendar: doors open on their day with an unseen festive film', async () => {
  const a = await open({ now: new Date('2026-12-05T12:00:00') });
  const festive = await a.page.evaluate(() => document.body.classList.contains('festive'));
  assert(festive, 'the festive look should be on in December');
  assert(/Christmas calendar/.test(await text(a.page)), 'home card');
  await go(a.page, '#/advent');
  const ready = await a.page.$$eval('.door.ready', (els) => els.length);
  const shut = await a.page.$$eval('.door.shut', (els) => els.length);
  assert(ready === 5 && shut === 19, `${ready} ready, ${shut} shut`);
  await a.page.click('.door.ready[data-d="1"]');
  await a.page.waitForSelector('.door.open', { timeout: 8000 });
  await a.page.click('.door.ready[data-d="2"]');
  await a.page.waitForFunction(() => document.querySelectorAll('.door.open').length === 2, null, { timeout: 8000 });
  const picks = await a.page.evaluate(async () => Object.values((await import('/js/db.js')).getCouple('advent')).map((p) => p.key));
  assert(picks.length === 2 && picks[0] !== picks[1], JSON.stringify(picks));
  // Turning the look off sticks.
  await a.page.click('#festive');
  assert(!(await a.page.evaluate(() => document.body.classList.contains('festive'))), 'look should turn off');
  const r = await a.page.evaluate(async () => {
    const x = await import('/js/xmas.js');
    return { nov: x.openUpTo(new Date(2026, 10, 30)), dec: x.openUpTo(new Date(2026, 11, 31)), same: x.order(2026).map((t) => t.title).join() === x.order(2026).map((t) => t.title).join(), differ: x.order(2026)[0].title !== x.order(2027)[0].title || x.order(2026)[1].title !== x.order(2027)[1].title };
  });
  assert(r.nov === 0 && r.dec === 24 && r.same && r.differ, JSON.stringify(r));
  noErrors(a.errors, 'advent');
  await a.close();
});

await test('Fun page holds the games, and Home can be rearranged', async () => {
  const a = await open({ partner: true });
  await go(a.page, '#/fun');
  const f = await text(a.page);
  for (const w of ['Play', 'Your numbers', 'Explore', 'Blurry poster', 'Monthly showdown', 'World map', 'Watch order']) assert(f.includes(w), `fun page lacks ${w}`);
  await go(a.page, '#/');
  const home = await text(a.page);
  assert(/Fun & games/.test(home) && !/Blurry poster/.test(home), 'Home shows one Fun button, not every game');
  const r = await a.page.evaluate(async () => {
    const h = await import('/js/homelayout.js');
    // An old saved order that doesn't know about "fun" gets it back after "watch".
    const l = h.layout({ order: ['watchlist', 'watch', 'recent'], hidden: ['recent'] });
    const o = l.order; return { o: [o.indexOf('watchlist') < o.indexOf('watch'), o[o.indexOf('watch') + 1], o[o.indexOf('fun') + 1]], hid: [...l.hidden], n: l.order.length, all: h.SECTIONS.length };
  });
  assert(r.o.join() === 'true,fun,more' && r.hid.join() === 'recent' && r.n === r.all, JSON.stringify(r));
  await go(a.page, '#/layout');
  await a.page.click('[data-show="recent"]');            // hide Recently watched
  const last = await a.page.$$eval('[data-down]', (b) => b.length - 1);
  for (let i = last; i > 0; i--) await a.page.click(`[data-up="${i}"]`); // watchlist to the top
  await go(a.page, '#/');
  const order = await a.page.evaluate(() => [...document.querySelectorAll('#app h2')].map((h) => h.textContent.trim()));
  const home2 = await text(a.page);
  assert(/On your watchlist/.test(order[0]) && !/Recently watched/.test(home2), JSON.stringify(order));
  await go(a.page, '#/layout');
  await a.page.click('#reset');
  await go(a.page, '#/');
  assert(/Recently watched/.test(await text(a.page)), 'reset brings sections back');
  noErrors(a.errors, 'layout');
  await a.close();
});

await test('a long diary and library open a page at a time', async () => {
  const log = sampleLog();
  for (let i = 0; i < 800; i++) {
    const id = String(100 + i), d = new Date(TODAY.getTime() - i * 3 * 864e5);
    log.movies[id] = { id: Number(id), title: `Extra ${i}`, year: '2000', posterPath: `/x${i}.jpg`, runtime: 100, genres: ['Drama'], cast: [] };
    log.watches.push({ id: `x${i}`, movieId: id, date: ymd(d), createdAt: d.toISOString(), updatedAt: d.toISOString() });
  }
  const a = await open({ log });
  await go(a.page, '#/diary');
  const before = await a.page.$$eval('.diary-row', (r) => r.length);
  assert(before >= 300 && before < 400, `first page has ${before}`);
  await a.page.click('[data-more]');
  const after = await a.page.$$eval('.diary-row', (r) => r.length);
  assert(after > before + 250, `${before} then ${after}`);
  await go(a.page, '#/library');
  const tiles = await a.page.$$eval('.grid li', (r) => r.length);
  assert(tiles === 300 && await a.page.$('[data-more]'), `library shows ${tiles}`);
  const m = await a.page.evaluate(async () => {
    const s = await import('/js/showdown.js');
    const st = { movies: { 1: { id: 1, runtime: 100 }, 'tv:2': { id: 2, seasons: [{ n: 1, runtime: 30 }] } }, watches: [{ movieId: '1', date: '2030-01-02' }, { movieId: '1', date: '2030-01-09' }, { movieId: 'tv:2', season: 1, eps: '1-3', date: '2030-01-05' }, { movieId: '1' }] };
    return s.byMonth(st).get('2030-01');
  });
  assert(m.minutes === 290 && m.titles === 2 && m.episodes === 3, JSON.stringify(m));
  noErrors(a.errors, 'paging');
  await a.close();
});

await test('next year\'s goals can be set in December and take over on 1 January', async () => {
  const NEXT = String(Number(YEAR) + 1);
  // Before December there is no next-year part.
  let a = await open({ now: new Date(Number(YEAR), 10, 20, 12) });
  await go(a.page, '#/stats');
  assert(!(await a.page.$(`[data-goal="${NEXT}"]`)), 'no next-year goal button in November');
  await a.close();
  // In December you can set it, and this year's goal is untouched.
  a = await open({ now: new Date(Number(YEAR), 11, 11, 12) });
  await go(a.page, '#/stats');
  await a.page.click(`button[data-goal="${NEXT}"]`);
  await a.page.fill('dialog input[name="films"]', '120');
  await a.page.click('dialog button[type="submit"]');
  await a.page.waitForTimeout(300);
  const t = await text(a.page);
  assert(new RegExp(`${YEAR} goals`).test(t) && /of 10 films/.test(t), `this year's goal still shows: ${t.slice(0, 300)}`);
  assert(new RegExp(`${NEXT} goals`).test(t) && /120 films/.test(t), `next year's goal shows: ${t}`);
  await waitCloud(a.gh, 'reel-log.json', (j) => j.goals?.[NEXT]?.films === 120 && j.goals?.[YEAR]?.films === 10);
  noErrors(a.errors, 'next year goal');
  await a.close();
  // On 1 January it is simply this year's goal.
  const log = sampleLog();
  log.goals[NEXT] = { films: 120, episodes: 0, hours: 0, updatedAt: new Date().toISOString() };
  a = await open({ log, now: new Date(Number(NEXT), 0, 5, 12) });
  await go(a.page, '#/stats');
  const u = await text(a.page);
  assert(new RegExp(`${NEXT} goals`).test(u) && /of 120 films/.test(u), `new year goal is current: ${u.slice(0, 300)}`);
  noErrors(a.errors, 'new year');
  await a.close();
});

await test('a shared goal for next year can be set in December', async () => {
  const NEXT = String(Number(YEAR) + 1);
  const a = await open({ partner: true, now: new Date(Number(YEAR), 11, 11, 12) });
  await a.page.waitForTimeout(800);
  await go(a.page, '#/together/stats');
  await a.page.click(`[data-cgoal="${NEXT}"]`);
  await a.page.fill('dialog input[name="films"]', '40');
  await a.page.click('dialog button[type="submit"]');
  await a.page.waitForTimeout(300);
  const t = await text(a.page);
  assert(new RegExp(`${NEXT} goal together`).test(t) && /40 films/.test(t), `shared next-year goal shows: ${t.slice(0, 600)}`);
  const g = await a.page.evaluate(async (y) => (await import('/js/couple.js')).sharedGoal(y), NEXT);
  assert(g?.films === 40, JSON.stringify(g));
  noErrors(a.errors, 'shared next year goal');
  await a.close();
});

await test('person pages include documentaries about the person, not talk shows or award shows', async () => {
  const a = await open();
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/browse.js');
    const m = (id, title, character, genreIds, order, votes = 500) => ({ kind: 'movie', id, title, character, genreIds, order, votes, releaseDate: '2017-09-22', job: '' });
    const t = (id, title, character, genreIds) => ({ kind: 'tv', id, title, character, genreIds, order: 0, votes: 100, releaseDate: '2015-01-01', job: '' });
    const p = { name: 'Lady Gaga', movieCrew: [], tvCrew: [],
      movieCast: [
        m(1, 'A Star Is Born', 'Ally', [18, 10402], 0),
        m(2, 'Gaga: Five Foot Two', 'Self', [99, 10402], 0),
        m(3, 'Something Beautiful', 'Herself', [10402], 0),
        m(4, 'The 89th Academy Awards', 'Self', [10770], 3),
        m(5, 'Music Legends Talk', 'Self', [99], 12),
        m(6, 'Grammys Tribute to Gaga', 'Self', [10402, 99], 0),
        m(7, 'Gaga Night Live', 'Self - Host', [99], 0),
        m(8, 'Rock Doc', 'Herself (archive footage)', [99], 0),
      ],
      tvCast: [t(10, 'The Late Show', 'Self', [10767]), t(11, 'Gaga: Chromatica Diaries', 'Self', [99]), t(12, 'Pop Stars Uncovered', 'Self', [99])],
    };
    p.movieCast.push(m(9, 'Lady Gaga: Brand New Story', 'Self', [10402], 0, 4),
      m(14, 'Lady Gaga: Live at Roseland Ballroom', 'Self', [10402, 99], 0), m(15, 'The Monster Ball Tour', 'Herself', [10402], 0),
      m(16, 'Gaga: MTV Unplugged', 'Self', [10402], 0), m(17, 'Gaga in Concert', 'Self', [99], 0), m(13, 'Tiny Indie', 'Waitress', [18], 5, 4));
    const films = b.personList(p, 'acting', 'movie').all;
    return { major: b.major(films).map((x) => x.id).sort((x, y) => x - y), movie: films.map((x) => x.id).sort((x, y) => x - y).filter((x) => x < 9), tv: b.personList(p, 'acting', 'tv').all.map((x) => x.id) };
  });
  assert(r.movie.join(',') === '1,2,3,8', `films: ${r.movie}`);
  assert(r.tv.join(',') === '11', `shows: ${r.tv}`);
  assert(r.major.join(',') === '1,2,3,8,9', `well-known: ${r.major}`); // a new film about her shows despite few votes; a tiny role does not
  noErrors(a.errors, 'person docs');
});

await test('person pages: hide what is seen, best known first, and who is next from the watch data', async () => {
  const log = sampleLog();
  const cast = (...ids) => ids.map((id) => ({ id, name: `Actor ${id}`, character: 'X' }));
  const add = (id, who, extra = {}, date = null) => {
    log.movies[id] = { ...log.movies['1'], id: Number(id), title: `Film ${id}`, cast: who, directors: [], collection: null, kw: [], origin: ['US'] }; // complete, so no details are fetched over it
    log.library[id] = { seen: !date, rating: null, watchlist: false, updatedAt: new Date().toISOString(), ...extra };
    if (date) log.watches.push({ id: `n${id}`, movieId: id, date, createdAt: date, updatedAt: date });
  };
  // 61: three undated. 62: two watched this month. 63: often seen, but nothing left to tick. 65: page we are on.
  const lately = ymd(new Date(TODAY.getTime() - 5 * 864e5));
  add('301', cast(61, 65)); add('302', cast(61)); add('303', cast(61));
  add('304', cast(62), {}, lately); add('305', cast(62), {}, lately);
  for (const id of ['311', '312', '313', '314', '315']) add(id, cast(63));
  const a = await open({ log, hash: '#/diary' }); // not Home, which would look some of these people up already
  await a.page.route('https://api.themoviedb.org/3/person/**', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    const c = (fid, votes, date) => ({ id: fid, title: `Film ${fid}`, release_date: date, genre_ids: [18], vote_count: votes, character: 'X', order: 1, poster_path: '/x.jpg' });
    const own = { 65: [c(301, 100, '2001-01-01'), c(401, 9000, '1990-01-01'), c(402, 200, '2020-01-01')], 63: ['311', '312', '313', '314', '315'].map((x) => c(Number(x), 500, '2000-01-01')) }[id] || Array.from({ length: 10 }, (_, i) => c(id * 100 + i, 500, '2005-01-01'));
    return route.fulfill({ json: { id, name: `Actor ${id}`, known_for_department: 'Acting', profile_path: '/f.jpg', movie_credits: { cast: own, crew: [] }, tv_credits: { cast: [], crew: [] } } });
  });
  await go(a.page, '#/person/65');
  await a.page.waitForSelector('.next-people li');
  const films = () => a.page.$$eval('.seen-grid .cell-title', (x) => x.map((e) => e.textContent).join());
  assert(await films() === 'Film 402,Film 301,Film 401', `newest first: ${await films()}`);
  await a.page.selectOption('#pOrder', 'known');
  assert(await films() === 'Film 401,Film 402,Film 301', `best known first: ${await films()}`);
  await a.page.check('#pHide');
  assert(await films() === 'Film 401,Film 402', `seen one hidden: ${await films()}`);
  assert(/You've seen 1 of 3/.test(await text(a.page)), 'the count still covers everything');
  await a.page.click('[data-seen="401"]');
  await a.page.waitForTimeout(200);
  assert(await films() === 'Film 401,Film 402' && /You've seen 2 of 3/.test(await text(a.page)), 'a ticked one stays put for now');
  const names = await a.page.$$eval('.next-people b', (x) => x.map((e) => e.textContent));
  assert(names.includes('Actor 61') && names.indexOf('Actor 62') < names.indexOf('Actor 61') && names.includes('Actor 62') && !names.includes('Actor 63') && !names.includes('Actor 65'), `recent watching leads, finished people are left out: ${names}`);
  assert(/2 titles watched in the last year/.test(await a.page.innerText('.next-people')), await a.page.innerText('.next-people'));
  // Remembered on the next person, reached through "Who's next?".
  await a.page.click('.next-people a:has-text("Actor 62")');
  await a.page.waitForSelector('#pHide');
  assert(/#\/person\/62/.test(a.page.url()) && await a.page.isChecked('#pHide') && await a.page.inputValue('#pOrder') === 'known', 'choices are kept');
  noErrors(a.errors, 'person page');
  await a.close();
});

await test('episodes: whole season in one tap, and finishing a show asks for a rating of it', async () => {
  const a = await open({ hash: '#/show/10' });
  const show = () => a.page.evaluate(async () => { const db = await import('/js/db.js'); return { r: db.getEntry('tv:10')?.rating, done: db.showProgress('tv:10').done, n: db.watchesFor('tv:10').length }; });
  await a.page.waitForSelector('#logEpsBtn');
  await a.page.click('#logEpsBtn');
  const chips = await a.page.$$eval('.ep-quick button', (b) => b.map((x) => x.textContent));
  assert(chips.join('|') === 'Whole season (16)|Rest: 11 to 16', chips.join('|'));
  await a.page.click('.ep-quick button:has-text("Rest")');
  assert(await a.page.inputValue('[name="from"]') === '11' && await a.page.inputValue('[name="to"]') === '16', 'fills the boxes');
  await a.page.click('.log-form button[type="submit"]');
  await a.page.waitForSelector('.rate-show');
  assert(/You gave it 9\/10 before/.test(await a.page.innerText('.rate-show')), await a.page.innerText('.rate-show'));
  await a.page.click('#skipRate');
  let s = await show();
  assert(s.done === 16 && s.r === 4.5, `skipping keeps things as they were: ${JSON.stringify(s)}`);
  assert(/logged/.test(await a.page.innerText('#toast')), 'and still says what was logged');
  await a.page.click('#toast button');
  await a.page.waitForTimeout(200);
  assert((await show()).done === 10, 'undo still works after skipping');
  // An old date is no fresh memory: no question.
  await a.page.click('#logEpsBtn');
  await a.page.click('.ep-quick button:has-text("Rest")');
  await a.page.fill('[name="date"]', '2020-05-01');
  await a.page.click('.log-form button[type="submit"]');
  await a.page.waitForTimeout(200);
  assert(!(await a.page.isVisible('.rate-show')) && (await show()).done === 16, 'no question for an old date');
  await a.page.click('#toast button');
  await a.page.waitForTimeout(200);
  // Up to 15 the long way, then the last one with the quick button.
  await a.page.evaluate(async () => { (await import('/js/db.js')).setEpisodesSeen('tv:10', 1, [11, 12, 13, 14, 15], true); });
  await a.page.click('#nextBtn');
  await a.page.click('#qeSave');
  await a.page.waitForSelector('.rate-show');
  await a.page.click('.rate-show [data-star="7"]');
  await a.page.click('#saveRate');
  await a.page.waitForTimeout(200);
  s = await show();
  assert(s.done === 16 && s.r === 3.5, `rated 7: ${JSON.stringify(s)}`);
  noErrors(a.errors, 'finishing a show');
  await a.close();
});

await test('goals count titles finished, matching the Full Calendar badge', async () => {
  const log = sampleLog();
  log.goals[YEAR] = { films: 0, episodes: 40, hours: 0, updatedAt: new Date().toISOString() };
  const a = await open({ log });
  await go(a.page, '#/stats');
  // An old episodes goal still shows and can be removed; no hours box is offered.
  await a.page.click(`button[data-goal="${YEAR}"]`);
  assert(await a.page.$('dialog input[name="episodes"]'), 'old episodes goal is still editable');
  assert(!(await a.page.$('dialog input[name="hours"]')), 'no hours box');
  await a.page.fill('dialog input[name="titles"]', '365');
  await a.page.fill('dialog input[name="episodes"]', '');
  await a.page.click('dialog button[type="submit"]');
  await a.page.waitForTimeout(300);
  const r = await a.page.evaluate(async (y) => {
    const stats = await import('/js/stats.js');
    const g = stats.goalProgress(y);
    return { rows: g.rows.map((x) => [x.what, x.done, x.target]), finished: (stats.finishedByYear().get(y) || []).length };
  }, YEAR);
  assert(r.rows.length === 1 && r.rows[0][0] === 'titles finished' && r.rows[0][2] === 365, JSON.stringify(r));
  assert(r.rows[0][1] === r.finished && r.finished > 0, `goal counts the same as the badge: ${JSON.stringify(r)}`);
  const t = await text(a.page);
  assert(new RegExp(`of 365 titles finished`).test(t), t.slice(0, 400));
  await waitCloud(a.gh, 'reel-log.json', (j) => j.goals?.[YEAR]?.titles === 365 && !j.goals?.[YEAR]?.episodes);
  noErrors(a.errors, 'titles goal');
  await a.close();
});

await test('a shared goal counts titles finished together', async () => {
  const a = await open({ partner: true });
  await a.page.waitForTimeout(800);
  await go(a.page, '#/together/stats');
  await a.page.click('#cGoalSet');
  assert(!(await a.page.$('dialog input[name="episodes"]')), 'no episodes box for a new goal');
  await a.page.fill('dialog input[name="titles"]', '50');
  await a.page.click('dialog button[type="submit"]');
  await a.page.waitForTimeout(300);
  const t = await text(a.page);
  assert(/\/ 50 titles finished together/.test(t), t.slice(0, 600));
  noErrors(a.errors, 'shared titles goal');
  await a.close();
});

await test('goals page tracks each goal and shows to finish', async () => {
  const log = sampleLog();
  log.goals[YEAR] = { titles: 50, films: 10, episodes: 0, hours: 0, updatedAt: new Date().toISOString() };
  const a = await open({ log, now: new Date(Number(YEAR), 5, 15, 12) });
  await go(a.page, '#/stats');
  await a.page.click(`a[href="#/goals/${YEAR}"]`);
  await a.page.waitForTimeout(300);
  let t = await text(a.page);
  assert(new RegExp(`${YEAR} goals`).test(t) && /Titles finished/.test(t) && /days left/.test(t) && /pace/i.test(t), `goals page: ${t.slice(0, 600)}`);
  assert(await a.page.$('[data-goal-card="titles"] .month-chart'), 'month chart');
  // Add a show to finish.
  await a.page.click('#addShow');
  const btn = await a.page.$('dialog [data-add]');
  assert(btn, 'a show to pick');
  const key = await btn.getAttribute('data-add');
  await btn.click();
  await a.page.waitForTimeout(300);
  t = await text(a.page);
  assert(/Shows to finish/.test(t) && /to go|Finished/.test(t), `show goal: ${t.slice(0, 900)}`);
  if (process.env.SHOT) await a.page.screenshot({ path: process.env.SHOT, fullPage: true });
  await waitCloud(a.gh, 'reel-log.json', (j) => j.goals?.[YEAR]?.shows?.includes(key) && j.goals?.[YEAR]?.titles === 50);
  // Editing the numbers keeps the show.
  await a.page.click(`button[data-goal="${YEAR}"]`);
  await a.page.fill('dialog input[name="titles"]', '60');
  await a.page.click('dialog button[type="submit"]');
  await waitCloud(a.gh, 'reel-log.json', (j) => j.goals?.[YEAR]?.shows?.includes(key) && j.goals?.[YEAR]?.titles === 60);
  noErrors(a.errors, 'goals page');
  await a.close();
});

await test('quick "Watched" on an episode asks rating, platform and company, starting from last time', async () => {
  const a = await open({ partner: true, hash: '#/show/10' });
  await a.page.waitForSelector('#nextBtn');
  await a.page.click('#nextBtn');
  await a.page.waitForSelector('dialog .quick-ep');
  const svc = await a.page.inputValue('dialog input[name="service"]');
  assert(svc === 'Netflix', `platform should start as last time, got "${svc}"`);
  await a.page.click('dialog .quick-ep [data-star="8"]');
  await a.page.click('dialog .quick-ep .chip-check:has-text("Anne")');
  if (process.env.SHOT) await a.page.screenshot({ path: process.env.SHOT });
  await a.page.click('#qeSave');
  await a.page.waitForTimeout(200);
  const w = await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    return db.watchesFor('tv:10').find((x) => x.eps === '11');
  });
  assert(w, 'episode 11 in the diary');
  assert(w.rating === 4 && w.service === 'Netflix' && w.with?.includes('Anne'), `details kept: ${JSON.stringify(w)}`);
  // Cancel logs nothing.
  await a.page.click('#nextBtn');
  await a.page.waitForSelector('dialog .quick-ep');
  await a.page.click('dialog #cancel');
  const n = await a.page.evaluate(async () => (await import('/js/db.js')).watchesFor('tv:10').length);
  assert(n === 3, `cancel should not log, have ${n}`);
  // Home "Next up" opens the same sheet.
  await go(a.page, '#/');
  const b = await a.page.$('[data-next="tv:10"]');
  if (b) { await a.page.click('[data-next="tv:10"]'); await a.page.waitForSelector('dialog .quick-ep'); await a.page.click('dialog #cancel'); } // by selector: Home may redraw in between
  noErrors(a.errors, 'quick episode');
  await a.close();
});

await test('time of day and feelings: filled in for today, kept through edit, undo and sync', async () => {
  const now = new Date(TODAY); now.setHours(21, 40, 0, 0);
  const a = await open({ hash: '#/movie/2', now });
  await a.page.waitForSelector('#logBtn');
  await a.page.click('#logBtn');
  const t = () => a.page.inputValue('dialog input[name=time]');
  const setDate = (d) => a.page.fill('dialog input[name=date]', d);
  assert(await t() === '21:40', `today starts at the clock, got "${await t()}"`);
  await setDate('2020-05-05');
  assert(await t() === '', 'an earlier date starts without a time');
  await setDate(ymd(now));
  assert(await t() === '21:40', 'back to today, back to the clock');
  await a.page.fill('dialog input[name=time]', '01:15');
  await setDate('2020-05-05');
  assert(await t() === '01:15', 'a typed time stays');
  await a.page.click('dialog .felt .chip-check:has-text("Laughed")');
  const shown = () => a.page.$$eval('dialog .felt .chip-check', (c) => c.filter((x) => x.offsetParent).length);
  assert(await shown() === 8, `eight reactions to start with, got ${await shown()}`);
  if (process.env.SHOT_TIME) await a.page.screenshot({ path: process.env.SHOT_TIME });
  await a.page.click('dialog [data-felt-more]');
  assert(await shown() === 18 && await a.page.isChecked('dialog input[name=felt][value=laughed]'), 'More shows the rest and keeps what was picked');
  await a.page.click('dialog .felt .chip-check:has-text("Cried")');
  await a.page.click('dialog button[type=submit]');
  await waitCloud(a.gh, 'reel-log.json', (l) => l.watches.some((w) => w.movieId === '2' && w.date === '2020-05-05' && w.time === '01:15' && w.felt.join() === 'laughed,cried'));
  const get = () => a.page.evaluate(async () => (await import('/js/db.js')).watchesFor('2').find((w) => w.date === '2020-05-05'));
  const id = (await get()).id;
  await a.page.click(`[data-watch="${id}"]`);
  assert(await t() === '01:15' && await a.page.isChecked('dialog input[name=felt][value=cried]'), 'the edit form shows what was saved');
  await a.page.click('dialog .felt .chip-check:has-text("Cried")');
  await a.page.fill('dialog input[name=time]', '');
  await a.page.click('dialog button[type=submit]');
  await a.page.waitForTimeout(200);
  let w = await get();
  assert(!w.time && w.felt.join() === 'laughed', `edited: ${JSON.stringify(w)}`);
  await a.page.click('#toast button');
  await a.page.waitForTimeout(200);
  w = await get();
  assert(w.time === '01:15' && w.felt.join() === 'laughed,cried', `undone: ${JSON.stringify(w)}`);
  await a.page.evaluate(async (i) => (await import('/js/db.js')).updateWatch(i, { note: 'x' }), id);
  assert((await get()).time === '01:15', 'an unrelated edit keeps the time');
  // An older entry has no time, and opening it must not invent one.
  await go(a.page, '#/show/10');
  await a.page.waitForSelector('#nextBtn');
  await a.page.click('#nextBtn');
  await a.page.click('#qeSave');
  await a.page.waitForTimeout(200);
  const ep = await a.page.evaluate(async () => (await import('/js/db.js')).watchesFor('tv:10').find((x) => x.eps === '11'));
  assert(ep.time === '21:40' && !ep.felt, `a quick episode gets the time by itself: ${JSON.stringify(ep)}`);
  const old = await a.page.evaluate(async () => (await import('/js/db.js')).watchesFor('tv:10').find((x) => !x.time)?.id);
  await a.page.click(`[data-watch="${old}"]`);
  assert(await t() === '', 'an older entry stays without a time');
  noErrors(a.errors, 'time and feelings');
  await a.close();
});

await test('Top 100 lists: tabs, progress, weighted ranking and the not-seen filter', async () => {
  const a = await open();
  await go(a.page, '#/library/collections');
  assert(await a.page.$('a.top100-link[href="#/top100"]'), 'Collections should link to the Top 100 lists');
  await go(a.page, '#/top100');
  await a.page.waitForFunction(() => document.querySelectorAll('.top-card .bar').length >= 18, null, { timeout: 15000 });
  let t = await text(a.page);
  assert(/0 of 100/.test(t), 'genre cards should show progress out of 100');
  assert(/animated films/.test(t) && /horror films/.test(t) && /action films/.test(t), 'genre lists should be there');
  await a.page.click('[data-group="Years"]');
  await a.page.click('[data-decade="1990"]');
  await a.page.waitForFunction(() => document.querySelectorAll('.year-grid .top-card').length === 10);
  t = await a.page.$eval('.year-grid', (g) => g.textContent);
  assert(/1999/.test(t) && /1990/.test(t) && !/2010/.test(t), 'the 1990s tab should hold 1990 to 1999 only');
  await a.page.click('[data-group="World and anime"]');
  t = await text(a.page);
  assert(/anime series/.test(t) && /K-dramas/.test(t), 'anime and K-drama lists should be there');
  // A list: 100 ranked titles, the weighted score drops the barely-rated 9.6.
  await go(a.page, '#/theme/top-horror');
  await a.page.waitForSelector('.rank-badge');
  const first = await a.page.$eval('.seen-cell .cell-meta', (m) => m.innerText.replace(/\s+/g, ' '));
  assert(/^Top pick 2 /.test(first) && /★ 9\.2/.test(first), `number 1 should be the well-rated title, got ${first}`);
  assert((await a.page.$$('.seen-cell')).length === 100, 'the list should hold 100 titles');
  t = await text(a.page);
  assert(/IMDb/.test(t) && /at least 800 votes/.test(t), 'the list should say what it is based on');
  await a.page.click('.seen-cell .seen-btn');
  await a.page.waitForTimeout(200);
  await a.page.click('[data-show="unseen"]');
  assert((await a.page.$$('.seen-cell')).length === 99, 'not seen yet should hide the one seen');
  await go(a.page, '#/top100');
  await a.page.click('[data-group="Film genres"]');
  t = await a.page.$eval('a[href="#/theme/top-horror"]', (c) => c.textContent);
  assert(/1 of 100/.test(t), 'progress should count the title just seen');
  noErrors(a.errors, 'top 100');
  await a.close();
});

// Their log gets new entries, and the app reads it again.
async function theyLog(a, watches, { answers = {}, myName = 'Sam' } = {}) {
  a.gh.write(`${HER}/settings.json`, JSON.stringify({ partner: { name: myName } }));
  a.gh.write(`${HER}/reel-log.json`, JSON.stringify({ app: 'movie-tracker', ...partnerLog(), watches, couple: { answers } }));
  await a.page.evaluate(async () => { const p = await import('/js/partner.js'); await p.refresh(); });
  await a.page.waitForTimeout(400);
}
const theirWatch = (id, movieId, date, extra = {}) => { const now = new Date().toISOString(); return { id, movieId, date, rating: 5, note: 'their note', createdAt: now, updatedAt: now, source: 'app', with: ['Sam'], ...extra }; };
const formState = (page) => page.evaluate(() => { const d = document.querySelector('#modal'); if (!d.open) return null; const f = d.querySelector('form'); return { text: d.innerText, date: f.elements.date.value, from: f.elements.from?.value, to: f.elements.to?.value, service: f.elements.service.value, where: f.elements.where.value, with: [...f.querySelectorAll('input[name=with]:checked')].map((x) => x.value), rated: !!d.querySelector('.star.full') }; });

const press = async (page, sel) => { await page.click(sel); await page.waitForTimeout(250); };

await test('log it too: a small card on Home, and the form it opens matches theirs apart from the rating', async () => {
  const a = await open({ partner: true });
  // An evening from years ago that they only logged now, with someone else there too.
  await theyLog(a, [theirWatch('p9', '4', '2016-02-14', { service: 'Netflix', where: 'home', time: '22:15', felt: ['cried'], with: ['Sam', 'Ida'] })]);
  assert(!(await formState(a.page)), 'nothing opens by itself');
  if (process.env.SHOT) await (await a.page.$('#coupleInbox')).screenshot({ path: process.env.SHOT });
  await press(a.page, '[data-log-too]');
  const f = await formState(a.page);
  assert(f.date === '2016-02-14' && f.service === 'Netflix' && f.where === 'home', `filled in: ${JSON.stringify(f)}`);
  assert(await a.page.inputValue('#modal input[name=time]') === '22:15' && !(await a.page.$('#modal input[name=felt]:checked')), 'their time comes along, their reaction does not');
  assert(f.with.join() === 'Anne,Ida', `with: ${f.with}`);
  assert(/Watched with Anne/.test(f.text) && /Amélie/.test(f.text) && !f.rated && !/their note/.test(f.text), f.text);
  await press(a.page, '#modal #cancel');
  assert(await a.page.$('[data-log-too]'), 'Cancel leaves the card');
  await press(a.page, '[data-log-too]');
  await press(a.page, '#modal button[type=submit]');
  assert(!(await a.page.$('[data-log-too]')), 'logged, so gone from Home');
  await waitCloud(a.gh, 'reel-log.json', (l) => l.watches.some((w) => w.movieId === '4' && w.date === '2016-02-14' && w.where === 'home' && w.with.includes('Anne')) && l.couple.answers['w:p9'].status === 'logged');
  noErrors(a.errors, 'log it too');
  await a.close();
});

await test('log it too: Undo brings the card back after saving and after "Not me"', async () => {
  const a = await open({ partner: true });
  await theyLog(a, [theirWatch('p9', '4', '2020-05-05')]);
  await press(a.page, '[data-log-too]');
  await press(a.page, '#modal button[type=submit]');
  await press(a.page, '#toast button');
  assert(await a.page.$('[data-log-too]'), 'Undo after saving');
  await press(a.page, '[data-skip-together]');
  assert(!(await a.page.$('[data-log-too]')), 'Not me hides it');
  await press(a.page, '#toast button');
  assert(await a.page.$('[data-log-too]'), 'Undo after Not me');
  noErrors(a.errors, 'undo');
  await a.close();
});

await test('log it too: one evening of episodes is one card, and Home shows three cards at most', async () => {
  const a = await open({ partner: true });
  const ep = (id, eps) => theirWatch(id, 'tv:10', '2024-03-02', { kind: 'tv', season: 1, eps });
  await theyLog(a, [ep('e1', '11'), ep('e2', '12'), ep('e3', '14'), ...[1, 2, 3, 4].map((i) => theirWatch(`q${i}`, '4', `201${i}-05-05`))]);
  assert((await a.page.$$('#coupleInbox [data-log-too]')).length === 3, 'three cards');
  assert(/2 more/.test(await a.page.$eval('#coupleInbox', (e) => e.innerText)), 'the rest behind a link');
  await press(a.page, '[data-log-too]');
  const f = await formState(a.page);
  assert(f.date === '2024-03-02' && f.from === '11' && f.to === '14', JSON.stringify(f));
  await press(a.page, '#modal button[type=submit]');
  const eps = await a.page.evaluate(async () => (await import('/js/db.js')).getState().watches.find((w) => w.date === '2024-03-02').eps);
  assert(eps === '11-12,14', `episodes ${eps}`);
  await go(a.page, '#/together/recs');
  assert((await a.page.$$('[data-log-too]')).length === 4, 'all of them on the You & Anne page');
  noErrors(a.errors, 'episodes together');
  await a.close();
});

await test('log it too: no card for what you already have, and none bounces back if the date was changed', async () => {
  const a = await open({ partner: true });
  const mine = sampleLog().watches.find((w) => w.id === 'w1');
  await theyLog(a, [
    theirWatch('p1', '1', mine.date),                       // same evening as yours
    theirWatch('p2', '1', '2019-06-01'),                    // their copy of w1, with another date
    theirWatch('p3', '4', '2020-05-05', { with: ['Ida'] }), // without you
  ], { answers: { 'w:w1': { status: 'logged', mine: 'p2', updatedAt: new Date().toISOString() } } });
  assert(!(await a.page.$('[data-log-too]')), 'nothing to ask');
  noErrors(a.errors, 'already logged');
  await a.close();
});

// ---- One rating everywhere ------------------------------------------------------------

const rateOnPage = async (page, n) => { await page.click(`#status .star[data-star="${n}"]`); await page.waitForTimeout(250); };
const filmLine = (page, title) => page.evaluate((t) => [...document.querySelectorAll('.diary-row, .watch-row, a.mini')].filter((e) => e.innerText.includes(t) || e.querySelector(`[alt*="${t}"], [title*="${t}"]`) || e.innerHTML.includes(t)).map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '), title);

await test('ratings: rating a film on its page shows in the diary, on Home and in the recap', async () => {
  const a = await open({ hash: '#/movie/5' });
  await a.page.waitForSelector('#status .star');
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); const w = db.getState().watches.find((x) => x.id === 'w2'); w.rating = null; }); // logged without a rating
  await rateOnPage(a.page, 9);
  const now = await a.page.evaluate(async () => { const db = await import('/js/db.js'); return db.score(db.getEntry('5').rating); });
  assert(now >= 8.5, `the page should have saved a new rating: ${now}`);
  assert((await a.page.$eval('#history', (e) => e.innerText)).includes(String(now)), 'the diary list on the film page');
  for (const hash of ['#/diary', '#/']) {
    await go(a.page, hash);
    const line = await filmLine(a.page, 'Dune');
    assert(new RegExp(`★\\s*${now}(?!\\d)`).test(line), `${hash} should show ${now}: ${line}`);
  }
  const csv = await a.page.evaluate(async () => (await import('/js/export.js')).diaryCsv());
  assert(new RegExp(`Dune.*${now}`).test(csv), 'the diary download');
  noErrors(a.errors, 'rating everywhere');
  await a.close();
});

await test('ratings: a rewatch updates every entry, a note edit keeps the rating, clearing and undo work', async () => {
  const a = await open({ hash: '#/diary' });
  const film = () => a.page.evaluate(async () => { const db = await import('/js/db.js'); return { film: db.getEntry('1').rating, diary: db.watchesFor('1').map((w) => db.watchRating(w)) }; });
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.addWatch({ movieId: '1', date: '2025-01-01', rating: 3 }); });
  let r = await film();
  assert(r.film === 3 && r.diary.every((x) => x === 3), `all entries follow the rewatch: ${JSON.stringify(r)}`);
  await press(a.page, '[data-watch="w3"]');
  await a.page.fill('#modal textarea', 'Still great');
  await press(a.page, '#modal button[type=submit]');
  r = await film();
  assert(r.film === 3, `editing a note on an old entry must not bring back its old rating: ${r.film}`);
  await press(a.page, '[data-watch="w3"]');
  await press(a.page, '#clearRating');
  await press(a.page, '#modal button[type=submit]');
  r = await film();
  assert(r.film === null && r.diary.every((x) => x === null), `clearing clears it everywhere: ${JSON.stringify(r)}`);
  await press(a.page, '#toast button');
  r = await film();
  assert(r.film === 3 && r.diary.every((x) => x === 3), `Undo brings it back: ${JSON.stringify(r)}`);
  noErrors(a.errors, 'rewatch rating');
  await a.close();
});

await test('ratings: the latest rating wins between devices, and an episode rating stays its own', async () => {
  const a = await open();
  const out = await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    const base = JSON.parse(JSON.stringify(db.getState()));
    const phone = JSON.parse(JSON.stringify(base)), laptop = JSON.parse(JSON.stringify(base));
    Object.assign(phone.library['5'], { rating: 2.5, ratedAt: '2099-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z' });
    Object.assign(laptop.library['5'], { fav: '2099-01-01T11:00:00Z', updatedAt: '2099-01-01T11:00:00Z' });
    const m = [db.merge(phone, laptop), db.merge(laptop, phone)].map((s) => s.library['5']);
    const ep = db.addEpisodeWatch({ showId: 'tv:10', season: 1, episodes: [11], date: '2026-01-01', rating: 2 });
    return { m, ep: db.watchRating(ep), show: db.getEntry('tv:10').rating };
  });
  assert(out.m.every((e) => e.rating === 2.5 && e.fav), `rating and favourite both kept: ${JSON.stringify(out.m)}`);
  assert(out.ep === 2 && out.show === 4.5, JSON.stringify(out));
  await a.close();
});

await test('ratings: your secret rating shows on your own screens, and an older waiting one is put on the film', async () => {
  const a = await open({ partner: true, hash: '#/movie/4' });
  await a.page.waitForFunction(async () => !!(await import('/js/partner.js')).log(), null, { timeout: 10000 });
  // Logged through the form with Anne ticked.
  await a.page.click('#logBtn');
  await a.page.evaluate(async () => {
    const f = document.querySelector('dialog .log-form');
    f.querySelector('input[name=withNew]') ? (f.querySelector('input[name=withNew]').value = 'Anne') : (f.querySelector('input[name=with][value=Anne]').checked = true);
  });
  await a.page.locator('#logStars .star').nth(3).click();
  await a.page.click('.log-form button[type=submit]');
  const got = await a.page.evaluate(async () => {
    const db = await import('/js/db.js');
    return { film: db.getEntry('4').rating, diary: db.watchesFor('4')[0].rating, blind: Object.values(db.getCouple('blind'))[0] };
  });
  assert(got.film && got.film === got.diary && got.blind?.r === got.film && got.blind.shown && !got.blind.applied, JSON.stringify(got));
  await a.page.waitForTimeout(200);
  assert(/hidden from Anne/.test(await text(a.page)), 'the film page says Anne cannot see it');
  await go(a.page, '#/diary');
  const line = await a.page.evaluate(() => { const r = [...document.querySelectorAll('.diary-row')].find((e) => /Amélie/.test(e.innerText)); return { stars: /★\s*\d/.test(r.innerText), text: r.innerText }; });
  assert(line.stars && /🤫/.test(line.text), JSON.stringify(line));
  // The way it was stored before: only in the note, not on the film.
  const old = await a.page.evaluate(async () => {
    const db = await import('/js/db.js'), match = await import('/js/match.js');
    const date = new Date().toISOString().slice(0, 10);
    const w = db.addWatch({ movieId: '900', date, with: ['Anne'] });
    db.setCouple('blind', `900@${date}`, { key: '900', date, r: 4, at: new Date().toISOString() });
    match.applyReveals();
    const first = db.getEntry('900').rating;
    db.setRating('900', 3); // changed your mind while it is hidden
    (await import('/js/partner.js')).log().couple = { blind: { x: { key: '900', date, r: 5, at: new Date().toISOString() } } };
    match.applyReveals();
    return { first, diary: db.watchesFor('900').find((x) => x.id === w.id).rating, now: db.getEntry('900').rating, applied: db.getCouple('blind')[`900@${date}`].applied };
  });
  assert(old.first === 4 && old.diary === 4 && old.now === 3 && old.applied, JSON.stringify(old));
  noErrors(a.errors, 'secret rating');
  await a.close();
});

await test('ratings: a partner\'s secret rating is hidden everywhere until you have rated the film', async () => {
  const a = await open({ partner: true });
  await a.page.waitForFunction(async () => !!(await import('/js/partner.js')).log(), null, { timeout: 10000 });
  const out = await a.page.evaluate(async () => {
    const db = await import('/js/db.js'), partner = await import('/js/partner.js'), match = await import('/js/match.js');
    const date = new Date().toISOString().slice(0, 10);
    const raw = partner.log();
    raw.library['4'] = { ...raw.library['4'], rating: 4.5, ratedAt: new Date().toISOString() };
    raw.watches.push({ id: 'p9', movieId: '4', date, rating: 4.5, with: ['Me'], createdAt: date, updatedAt: date });
    raw.couple = { blind: { x: { key: '4', date, r: 4.5, at: new Date().toISOString(), shown: true } } };
    const see = () => { const l = partner.log(); return [l.library['4'].rating, db.watchRating(l.watches.find((w) => w.id === 'p9'), l), partner.both().them.rating('4'), /★/.test(partner.titlePanel('4'))]; };
    db.addWatch({ movieId: '4', date, with: ['Anne'] });
    const before = see();
    match.setSecret('4', date, 3);
    return { before, after: see(), mine: db.getEntry('4').rating };
  });
  assert(JSON.stringify(out.before) === '[null,null,null,false]', JSON.stringify(out));
  assert(JSON.stringify(out.after) === '[4.5,4.5,4.5,true]' && out.mine === 3, JSON.stringify(out));
  noErrors(a.errors, 'hidden partner rating');
  await a.close();
});

await test('every script is saved for offline use, and the app opens without a connection', async () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const missing = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js') && !sw.includes(`'js/${f}'`));
  assert(!missing.length, `not in the offline list in sw.js: ${missing}`);
  const context = await browser.newContext();
  await context.route('https://**', (r) => r.abort());
  const page = await context.newPage();
  await page.goto(BASE);
  // One visit only: just what the service worker saves by itself.
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#app')?.children.length > 0, null, { timeout: 5000 });
  await context.close();
});

await test('library films: search, filters, and a quiet "Not rated" with rating in place', async () => {
  const a = await open();
  const titles = () => a.page.$$eval('#filmList .grid li > a', (x) => x.map((e) => e.title));
  await go(a.page, '#/library/films');
  const all = (await titles()).length;
  assert(all === 6, `six seen films, got ${all}`);
  assert(!/not rated/i.test((await text(a.page)).replace(/Any rating[\s\S]*?Not rated/, '')), 'nothing pushes unrated films');
  await a.page.locator('#libQ').pressSequentially('spir');
  assert((await titles()).join() === 'Spirited Away 2001', JSON.stringify(await titles()));
  // A change arriving while typing keeps the cursor in the box.
  await a.page.evaluate(async () => { (await import('/js/db.js')).setWatchlist('4', false); });
  await a.page.keyboard.type('ited');
  assert(await a.page.inputValue('#libQ') === 'spirited', 'typing goes on after a redraw');
  await a.page.fill('#libQ', '');
  await a.page.selectOption('[data-ff="genre"]', 'Horror');
  assert((await titles()).join() === 'The Thing 1982', JSON.stringify(await titles()));
  await a.page.selectOption('[data-ff="decade"]', '2000');
  assert(/No films match/.test(await text(a.page)), 'filters combine');
  // Filters are still there after opening a film and going back.
  await a.page.selectOption('[data-ff="genre"]', '');
  await go(a.page, '#/movie/2');
  await a.page.goBack();
  await a.page.waitForSelector('#libQ');
  assert(await a.page.inputValue('[data-ff="decade"]') === '2000' && (await titles()).length === 2, JSON.stringify(await titles()));
  await a.page.selectOption('[data-ff="decade"]', '');
  await a.page.selectOption('[data-ff="rating"]', '9');
  assert((await titles()).length === 2, `9 to 10: ${await titles()}`);
  await a.page.selectOption('[data-ff="rating"]', 'none');
  assert((await titles()).join() === 'No Runtime Film 2015' && !/\d+ films?\b/.test(await a.page.innerText('#filmList')), 'only unrated ones, no count');
  await a.page.click('[data-rate="7"]');
  await a.page.click('#modal [data-star="8"]');
  await a.page.click('#rateSave');
  await a.page.waitForTimeout(200);
  assert(/No films match/.test(await text(a.page)), 'a rated film leaves the list');
  assert(await a.page.evaluate(async () => (await import('/js/db.js')).getEntry('7').rating) === 4, 'saved as 8 out of 10');
  await a.page.click('#toast button');
  await a.page.waitForTimeout(200);
  assert((await titles()).length === 1, 'undo brings it back');
  noErrors(a.errors, 'library filters');
  await a.close();
});

await test('Probably seen: forgotten films worked out from the log, and "haven\'t seen it" is kept', async () => {
  const log = sampleLog();
  // One film of a series, a favourite actor in five films, and mostly 1999.
  const kim = { id: 900, name: 'Kim Star' };
  for (let i = 1; i <= 5; i++) {
    log.movies[`8${i}`] = { ...log.movies['3'], id: 80 + i, title: `Old ${i}`, year: '1999', releaseDate: '1999-02-01', genres: ['Comedy'], originalLanguage: 'en', cast: [kim], collection: i === 1 ? { id: 55, name: 'Saga Collection' } : null, kw: [] };
    log.library[`8${i}`] = { seen: true, rating: null, watchlist: false, updatedAt: '2026-01-01T00:00:00.000Z' };
  }
  const a = await open({ log, hash: '#/diary' });
  const film = (id, title, y, votes = 9000, extra = {}) => ({ id, title, original_title: title, release_date: `${y}-03-01`, poster_path: null, original_language: 'en', genre_ids: [35], vote_count: votes, vote_average: 7, ...extra });
  await a.page.context().route('https://api.themoviedb.org/3/**', (route) => {
    const u = new URL(route.request().url()), p = u.pathname.replace(/^\/3/, '');
    if (p === '/collection/55') return route.fulfill({ json: { id: 55, name: 'Saga Collection', parts: [film(81, 'Old 1', 1999), film(9001, 'Saga 2', 2001), film(9002, 'Saga 9', 2099)] } });
    if (p === '/person/900') return route.fulfill({ json: { id: 900, name: 'Kim Star', movie_credits: { cast: [...[1, 2, 3, 4, 5].map((i) => film(80 + i, `Old ${i}`, 1999)), film(9010, 'Kim Again', 2003), film(9011, 'Kim Obscure', 2003, 60)].map((m) => ({ ...m, character: 'Lead', order: 0 })), crew: [] }, tv_credits: { cast: [], crew: [] } } });
    if (p === '/discover/movie' && u.searchParams.get('primary_release_year') === '1999') return route.fulfill({ json: { page: 1, total_pages: 1, results: [film(9020, 'Huge in 1999', 1999, 30000), film(82, 'Old 2', 1999), film(4, 'Amélie', 1999)] } });
    return route.fallback();
  });
  await go(a.page, '#/browse?k=movie&l=likely');
  await a.page.waitForSelector('[data-notseen="9001"]');
  const cells = () => a.page.$$eval('#grid .cell-meta', (x) => x.map((e) => e.textContent.trim()));
  let list = await cells();
  const has = (t) => list.some((x) => x.startsWith(t));
  assert(has('Saga 2') && has('Kim Again') && has('Huge in 1999'), JSON.stringify(list));
  assert(!has('Saga 9') && !has('Old') && !has('Amélie') && !has('Kim Obscure'), `nothing unreleased, seen, listed or obscure: ${list}`);
  assert(list.some((x) => /Kim Again.*with Kim Star/.test(x)) && list.some((x) => /Saga 2.*you've seen 1 in this series/.test(x)), `reasons: ${list}`);
  await a.page.click('[data-notseen="9010"]');
  await a.page.waitForSelector('[data-notseen="9010"]', { state: 'detached' });
  list = await cells();
  assert(!has('Kim Again'), 'leaves the list');
  await a.page.click('#toast button');
  await a.page.waitForSelector('[data-notseen="9010"]');
  list = await cells();
  assert(has('Kim Again'), 'undo brings it back');
  await a.page.click('[data-notseen="9010"]');
  await a.page.click('[data-seen="9001"]');
  await a.page.waitForTimeout(200);
  assert(await a.page.evaluate(async () => (await import('/js/db.js')).isWatched('9001')), 'one tap logs it');
  await go(a.page, '#/library/films');
  await go(a.page, '#/browse?k=movie&l=likely');
  await a.page.waitForSelector('[data-notseen="9020"]');
  list = await cells();
  assert(!has('Kim Again') && !has('Saga 2'), `both stay away: ${list}`);
  assert(await a.page.evaluate(async () => !(await import('/js/db.js')).isHidden('9010')), 'it can still be recommended');
  noErrors(a.errors, 'probably seen');
  await a.close();
});

await test('Tonight suggests new titles on your services, also with an empty watchlist', async () => {
  const log = tasteLog();
  log.couple = { services: { ours: { names: ['Netflix'], updatedAt: '2026-01-01T00:00:00.000Z' } } };
  delete log.movies['tv:711']; delete log.library['tv:711'];
  const a = await open({ log, hash: '#/diary' });
  await a.page.context().route(/\/3\/(movie|tv)\/\d+\/watch\/providers/, (route) => {
    const id = Number(route.request().url().match(/\/(\d+)\/watch/)[1]);
    route.fulfill({ json: { results: { NO: { flatrate: [id % 2 ? { provider_id: 8, provider_name: 'Netflix' } : { provider_id: 9, provider_name: 'Viaplay' }] } } } });
  });
  await go(a.page, '#/tonight');
  await a.page.waitForSelector('.tonight-pick');
  const keys = await a.page.$$eval('.row-scroll a.mini', (x) => x.map((e) => Number(e.hash.split('/').pop())));
  assert(keys.length > 1 && keys.every((k) => k % 2), `only what Netflix has: ${keys}`);
  assert(keys[0] > 7100 && keys[0] < 7200, `what fits recent horror comes first: ${keys}`);
  // The pick itself is random, so the reason can name any title in the log.
  assert(/New for you\. .*(Horror \d|The Lion King|The Fox and the Hound)/s.test(await a.page.innerText('.tonight-pick')), await a.page.innerText('.tonight-pick'));
  assert(!(await a.page.$('[data-from]')), 'no choice of source when there is only one');
  // With something on the watchlist, both are there and can be told apart.
  await a.page.evaluate(async () => { const db = await import('/js/db.js'); db.saveMovieLite({ id: 555, title: 'My Own Pick', year: '2001', genres: ['Drama'], releaseDate: '2001-01-01', runtime: 90 }); db.setWatchlist('555', true); });
  await a.page.waitForSelector('[data-from="mine"]');
  await a.page.click('[data-from="mine"]');
  // By address: the pretend TMDB renames the film when its details are filled in.
  assert(await a.page.$('.tonight-pick a[href="#/movie/555"]'), `my list only: ${await a.page.innerText('.tonight-pick')}`);
  await a.page.click('[data-from="new"]');
  assert(await a.page.$('.tonight-pick') && !(await a.page.$('a[href="#/movie/555"]')), 'new only');
  noErrors(a.errors, 'tonight');
  await a.close();
});

await test('library shows: search and filters, with the sections kept until you use them', async () => {
  const log = sampleLog();
  log.movies['tv:11'] = { ...log.movies['tv:10'], id: 11, title: 'Old Cartoon', year: '1994', genres: ['Animation'] };
  log.library['tv:11'] = { kind: 'tv', rating: null, watchlist: false, eps: { 1: { r: '1-16', at: '2026-01-01T00:00:00.000Z' } }, updatedAt: '2026-01-01T00:00:00.000Z' };
  const a = await open({ log });
  const titles = () => a.page.$$eval('#filmList .grid li > a', (x) => x.map((e) => e.title));
  await go(a.page, '#/library/shows');
  assert(/Watching/.test(await a.page.innerText('#filmList')) && await a.page.$('#filmList [data-next]'), 'sections by default');
  await a.page.locator('#libQ').pressSequentially('cart');
  assert((await titles()).join() === 'Old Cartoon 1994', JSON.stringify(await titles()));
  assert(a.page.url().includes('#/library/shows?'), a.page.url());
  await a.page.fill('#libQ', '');
  assert(/Watching/.test(await a.page.innerText('#filmList')), 'sections come back');
  await a.page.click('#filmList [data-next]');
  await a.page.waitForTimeout(200);
  assert(await a.page.$('dialog[open]') || await a.page.$('#toast button'), 'Watched still works after filtering');
  await a.page.keyboard.press('Escape');
  await a.page.selectOption('[data-ff="decade"]', '2020');
  assert((await titles()).join() === 'Crash Landing on You 2020', JSON.stringify(await titles()));
  await a.page.selectOption('[data-ff="decade"]', '');
  await a.page.selectOption('[data-ff="rating"]', 'none');
  assert((await titles()).join() === 'Old Cartoon 1994' && !/\d+ shows?\b/.test(await a.page.innerText('#filmList')), 'unrated, no count');
  await a.page.click('[data-rate="tv:11"]');
  await a.page.click('#modal [data-star="8"]');
  await a.page.click('#rateSave');
  await a.page.waitForTimeout(200);
  assert(/No shows match/.test(await text(a.page)), 'a rated show leaves');
  noErrors(a.errors, 'library shows');
  await a.close();
});

await test('bingo: no languages or K-dramas for someone who never watches them, and old boards get only those swapped', async () => {
  const at = '2026-06-01T10:00:00.000Z';
  const make = (tag, n, extra) => {
    const log = { ...sampleLog(), movies: {}, library: {}, watches: [], couple: {} };
    const add = (key, m, date) => { log.movies[key] = { id: key, title: `T ${key}`, year: '2010', genres: ['Comedy'], originalLanguage: 'en', origin: ['US'], cast: [], directors: [], ...m }; log.library[key] = { seen: true, updatedAt: at }; if (date) log.watches.push({ id: `${tag}${log.watches.length}`, movieId: key, date, createdAt: at, updatedAt: at, ...(key.startsWith('tv') ? { kind: 'tv', season: 1, eps: '1-3' } : {}) }); };
    for (let i = 0; i < n; i++) add(`${tag}00${i}`, {}, i < 20 ? `2026-10-${String(i + 1).padStart(2, '0')}` : null);
    extra(add);
    return log;
  };
  const ko = { kind: 'tv', originalLanguage: 'ko', countries: ['KR'], seasons: [] };
  // Much logged, K-dramas and Spanish films among it, all without a date. And a small log with one K-drama in the diary.
  const big = make('1', 200, (add) => { for (let i = 0; i < 8; i++) { add(`tv:9${i}`, ko); add(`88${i}`, { originalLanguage: 'es', origin: ['ES'] }); } });
  const small = make('2', 30, (add) => add('tv:90', ko, '2026-11-01'));
  const a = await open({ partner: true, log: big, now: new Date(2027, 0, 1, 12) });
  await a.page.waitForTimeout(500);
  await a.page.route('https://api.themoviedb.org/**', bingoTmdb([]));
  const r = await a.page.evaluate(async ({ big, small }) => {
    const b = await import('/js/bingo.js'), y = await import('/js/bingo-year.js'), db = await import('/js/db.js');
    const old = (ids) => ({ size: 10, checked: true, squares: ids.map((id) => { const q = y.POOL.find((x) => x.id === id); return { id, text: q.text, need: q.need }; }) });
    const pool = y.POOL.map((x) => x.id), strange = /^y:(l:|s:k-|c:)/, plain = pool.filter((id) => !/^y:(l|s:[kar]-|c|d|b|w|m)(:|$)/.test(id) && !/^y:(s:[kar]-|k:samurai)/.test(id));
    // Her board from before: all twelve languages, K-drama things to spot, countries. One of them is already ticked.
    const bad = ['y:l:hi', 'y:l:fr', 'y:l:es', 'y:l:de', 'y:l:it', 'y:l:sv', 'y:l:da', 'y:l:ja', 'y:l:ko', 'y:l:cn', 'y:l:zh', 'y:s:k-umbrella', 'y:s:k-rooftop', 'y:c:IN', 'y:c:IR'];
    const hers = { ...small, couple: { bingo: { 'card:2027': old([...bad, ...plain.slice(0, 85)]), '2027|y:s:k-rooftop': { key: '', date: '2027-01-01' } } } };
    const mine = { ...big, couple: { bingo: { 'card:2027': old(pool.filter((id) => !bad.includes(id) && !plain.slice(0, 85).includes(id) && !/^y:(w|s:k-)/.test(id)).slice(0, 100)) } } };
    const card = (self, other) => b.card('2027', { self, duo: true, other });
    const H = card(hers, mine), M = card(mine, { ...hers, couple: { bingo: { ...hers.couple.bingo, 'card:2027': y.pack(H) } } }), N = card({ ...small, couple: {} }, { ...big, couple: {} }), F = card({ ...big, couple: {} }, { ...small, couple: {} });
    const ids = (c) => c.squares.map((x) => x.id), was = hers.couple.bingo['card:2027'].squares.map((x) => x.id);
    // And in the app itself: an old board on this phone is put right when it is opened.
    db.setCouple('bingo', 'card:2027', { size: 10, checked: true, squares: [...old(['y:l:hi', 'y:l:ja', 'y:l:es']).squares, ...old(plain.slice(0, 97)).squares] });
    return {
      left: ids(H).filter((id) => strange.test(id) && id !== 'y:c:CA' && !/^y:c:(AU|NZ|IE|ZA)$/.test(id)), moved: was.filter((id, i) => !bad.includes(id) && ids(H)[i] !== id).length,
      n: [H, M, N, F].map((c) => new Set(ids(c)).size), both: [[H, M], [N, F]].map(([p, q]) => ids(p).filter((id) => ids(q).includes(id)).length),
      fresh: ids(N).filter((id) => /^y:(l:|s:k-)|lang:/.test(id)), hisK: ids(F).filter((id) => /^y:s:k-|tvlang:ko/.test(id)).length, hisNew: ids(M).filter((id) => /^y:s:k-|tvlang:ko/.test(id)).length, hisL: ids(F).filter((id) => /^y:l:/.test(id)),
    };
  }, { big, small });
  assert(r.left.join() === 'y:s:k-rooftop' && r.moved === 0, `only the ticked one stays, the rest keep their place: ${JSON.stringify(r)}`);
  assert(r.n.every((n) => n === 100) && r.both.every((n) => n === 0), JSON.stringify(r));
  assert(!r.fresh.length && r.hisK > 1 && r.hisNew > 0 && r.hisL.every((id) => id === 'y:l:es'), JSON.stringify(r));
  await go(a.page, '#/bingo?p=2027');
  await a.page.waitForFunction(async () => (await import('/js/db.js')).getCouple('bingo')['card:2027'].v === 2, null, { timeout: 30000 });
  await a.page.waitForTimeout(300);
  const now = await a.page.evaluate(async () => (await import('/js/db.js')).getCouple('bingo')['card:2027'].squares.map((x) => x.id));
  assert(now.length === 100 && !now.includes('y:l:hi') && !now.includes('y:l:ja') && now[2] === 'y:l:es', now.slice(0, 4).join());
  assert(/swapped for fairer ones/.test(await a.page.innerText('#toast')) && await a.page.locator('.bingo-10 .bsq').count() === 100, 'says so once');
  noErrors(a.errors, 'fair boards');
  await a.close();
});

await test('bingo: title squares look past the best known films, only when needed', async () => {
  const a = await open();
  let asked = [];
  // 200 pages. Three films with Y are far down, on page 130, and one, already seen, is on page 1.
  await a.page.route('https://api.themoviedb.org/**', (route) => {
    const u = new URL(route.request().url());
    if (!u.pathname.endsWith('/discover/movie')) return route.fallback();
    const n = Number(u.searchParams.get('page') || 1);
    asked.push(n);
    const film = (i, title) => ({ id: 700000 + n * 20 + i, title, original_title: title, release_date: '1999-01-01', genre_ids: [18], vote_count: 9, popularity: 1 });
    return route.fulfill({ json: { page: n, total_pages: 200, results: n === 130 ? [film(0, 'Yentl'), film(1, 'Yi Yi'), film(2, 'Yojimbo')] : n === 1 ? [film(0, 'Yesterday'), ...Array.from({ length: 5 }, (_, i) => film(i + 1, `Jaws ${i}`))] : [film(0, 'Alien')] } });
  });
  const look = (id) => a.page.evaluate(async (sid) => {
    const F = await import('/js/bingo-find.js'), y = await import('/js/bingo-year.js');
    const sq = y.POOL.find((q) => q.id === sid);
    return { ok: (await F.doable([sq], () => new Set(['700020']))).size, titles: (await F.titlesFor(sq, new Set(['700020']))).map((x) => x.title) };
  }, id);
  assert((await look('y:t:j')).ok === 1, 'J is found at once');
  assert(Math.max(...asked) <= 200, 'no pages past the end');
  const r = await look('y:t:y');
  assert(r.ok === 1 && r.titles.join() === 'Yentl,Yi Yi,Yojimbo', JSON.stringify(r));
  assert(new Set(asked).size === asked.length && asked.length === 200, `each page is asked for once: ${asked.length}`);
  noErrors(a.errors, 'title squares');
  await a.close();
});

await test('one switch takes rewatch suggestions off Home', async () => {
  const log = sampleLog();
  log.watches.find((w) => w.id === 'w4').rating = 4.5; log.library['3'].rating = 4.5;
  const a = await open({ log });
  assert(/Time for a rewatch\?/.test(await text(a.page)) && await a.page.locator('a[href="#/rewatch"]').count() === 2, 'on to start with');
  assert(!/One tap logs/.test(await text(a.page)), 'the Next up text matches what the button does');
  await go(a.page, '#/layout');
  await a.page.click('#rewatchOn');
  await go(a.page, '#/');
  assert(!/rewatch/i.test(await text(a.page)) && await a.page.locator('a[href="#/rewatch"]').count() === 0, 'both gone');
  await waitCloud(a.gh, 'reel-log.json', (l) => l.couple.home.prefs.rewatch === false);
  noErrors(a.errors, 'rewatch switch');
  await a.close();
});

await test('bingo: next year\'s boards can be tested in December without saving or giving anything away', async () => {
  const a = await open({ partner: true, now: new Date(2026, 11, 28, 12) });
  await a.page.waitForTimeout(500);
  await a.page.route('https://api.themoviedb.org/**', bingoTmdb([]));
  await go(a.page, '#/bingo');
  await a.page.click('#testBoard');
  await a.page.waitForSelector('.test-report', { timeout: 40000 });
  const t = await a.page.innerText('.test-report');
  assert(/Your 2027 board: ready\. All 100/.test(t) && /Anne's 2027 board: ready\. All 100/.test(t) && /found, the board wants at least \d+ to pick from\)/.test(t) && !/A film from Iran/.test(t) && /in Norway/.test(t), t);
  const r = await a.page.evaluate(async () => {
    const b = await import('/js/bingo.js'), db = await import('/js/db.js'), p = await import('/js/partner.js');
    const res = await b.testBoards('2027', p.log());
    return { n: res.map((x) => x.squares), saved: Object.keys(db.getCouple('bingo')).filter((k) => k.includes('2027')) };
  });
  assert(r.n.join() === '100,100' && !r.saved.length, JSON.stringify(r));
  noErrors(a.errors, 'board test');
  await a.close();
  const jan = await open({ now: new Date(2027, 0, 2, 12) });
  await go(jan.page, '#/bingo');
  assert(await jan.page.locator('#boardTest').count() === 0, 'only in December');
  await jan.close();
});

await test('hand-picked lists never put a film in two lists', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'check-lists.mjs')], { cwd: ROOT, stdio: 'pipe' });
});

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
