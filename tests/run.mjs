// Automatic checks for Reel Log. Opens the app in a real (headless) browser
// with made-up data, a pretend TMDB and a pretend GitHub, and checks that
// pages open without errors and that the important parts still work:
// sync, going back to an earlier version, and the newer features.
//
// Run from this folder:  npm install && npx playwright install chromium && npm test
// GitHub runs it on every pull request (.github/workflows/check.yml).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { sampleLog, partnerLog, tmdbAnswer, FakeGitHub, ymd, TODAY } from './fixtures.mjs';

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

async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ✓ ${name}`); }
  catch (e) { failed++; results.push(`  ✗ ${name}\n      ${String(e.stack || e).split('\n').slice(0, 4).join('\n      ')}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// A fresh app with its own storage, pretend services, and (optionally) a log in the cloud.
async function open({ log = sampleLog(), cloud = true, partner = false, hash = '#/' } = {}) {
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
  const page = await context.newPage();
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
    '#/calendar', '#/tonight', '#/rewatch', '#/rank', '#/order', '#/together', '#/history', '#/check', `#/wrapped/${YEAR}`, `#/wrapped/${YEAR}?who=partner`, '#/map', '#/map?y=all'];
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

await test('world map counts countries this year and all time', async () => {
  const a = await open();
  await go(a.page, '#/map');
  let t = await a.page.$eval('.map-count', (e) => e.innerText);
  // This year: Parasite (KR), Dune (US, CA), Crash Landing on You (KR) -> 3.
  assert(/^3 countries/.test(t), `this year: ${t}`);
  await a.page.click('[data-y="all"]');
  t = await a.page.$eval('.map-count', (e) => e.innerText);
  // All time adds JP, HK (a dot) and US from The Thing: KR, US, CA, JP, HK = 5.
  assert(/^5 countries/.test(t), `all time: ${t}`);
  const lit = await a.page.$$eval('.world .land:not(.lvl0)', (els) => els.map((e) => e.dataset.c).sort());
  assert(lit.join() === 'CA,HK,JP,KR,US', `coloured: ${lit}`);
  await a.page.click('.world [data-c="KR"]');
  t = await text(a.page);
  assert(/Crash Landing on You/.test(t), 'tapping Korea lists its titles');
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

await test('Wrapped: slides for you and your partner, and a picture can be made', async () => {
  const a = await open({ partner: true });
  await a.page.waitForTimeout(800);
  await go(a.page, `#/wrapped/${YEAR}`);
  await a.page.waitForSelector('.wr-slide');
  let t = await text(a.page);
  assert(new RegExp(YEAR).test(t), 'intro shows the year');
  await a.page.click('#wrNext');
  t = await a.page.$eval('.wr-slide', (e) => e.innerText);
  assert(/hours/.test(t), `second slide is hours: ${t}`);
  const size = await a.page.evaluate(async (y) => {
    const w = await import('/js/wrapped.js');
    const s = w.slides(y);
    const blob = await w.drawSlide(s[s.length - 1], s.length - 1, s.length, 'Your ' + y);
    return { n: s.length, bytes: blob?.size || 0, top: s.some((x) => x.kind === 'top') };
  }, YEAR);
  assert(size.n >= 6 && size.bytes > 1000 && size.top, JSON.stringify(size));
  noErrors(a.errors, 'wrapped');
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

await test('hand-picked lists never put a film in two lists', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'check-lists.mjs')], { cwd: ROOT, stdio: 'pipe' });
});

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
