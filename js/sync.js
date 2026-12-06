// Automatic sync. The whole log is one file (reel-log.json) in a private
// GitHub repository that belongs to you. Every device that has your sync
// code reads and writes that same file, so the log follows you to any
// phone or computer and survives losing one.
//
// The device copy (IndexedDB) stays the working copy, so the app is fast and
// works offline. Changes are pushed a moment after you make them, and pulled
// when the app opens or comes back into view. When two devices changed
// things, the copies are merged (see merge() in db.js).
//
// Title details (posters, runtimes, cast: the "movies" part of the log) are
// kept in a second file, reel-log-titles.json. They make up most of the size
// but rarely change, so a new rating or diary entry only uploads the small
// file. Logs saved by an older version (with the details inside) still read
// fine, and the details from both files are merged.

import * as db from './db.js';
import * as tmdb from './tmdb.js';

const API = 'https://api.github.com';
const FILE = 'reel-log.json';
export const TITLES_FILE = 'reel-log-titles.json';
// App settings that should follow you too (for now, the TMDB key). Kept in its
// own file so the log format and backup files stay exactly as they were.
const SETTINGS_FILE = 'settings.json';
export const DEFAULT_REPO_NAME = 'movie-tracker-data';

const ls = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
};

export const isOn = () => !!(ls.get('syncToken') && ls.get('syncRepo'));
export const repoName = () => ls.get('syncRepo');

// state: off | syncing | ok | offline | error
let status = { state: isOn() ? 'syncing' : 'off', message: '', at: ls.get('syncAt') };
const statusListeners = new Set();
export function onStatus(fn) { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); }
export function getStatus() { return status; }
function setStatus(state, message = '') {
  if (state === 'ok') ls.set('syncAt', new Date().toISOString());
  status = { state, message, at: ls.get('syncAt') };
  statusListeners.forEach((fn) => fn(status));
}

class SyncError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function gh(path, { token = ls.get('syncToken'), method = 'GET', body, raw = false } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: {
        authorization: `Bearer ${token}`,
        accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new SyncError('offline', 'No connection');
  }
  return res;
}

// UTF-8 safe base64, in chunks so large logs don't overflow the call stack.
function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function explain(res) {
  if (res.status === 401) return new SyncError('auth', 'GitHub no longer accepts your sync code. Create a new one and paste it in Settings.');
  if (res.status === 403 || res.status === 404) return new SyncError('access', `Your sync code can't write to ${repoName() || 'the storage repository'}. Check the code was given "Contents: Read and write" for it.`);
  return new SyncError('http', `GitHub answered with an error (${res.status}). Will try again.`);
}

let sha = null;          // version of the log file we last saw in the cloud
let remotePrint = null;  // fingerprint of what the cloud's log file holds (without title details)
let titlesSha = null;    // same for the title details file
let titlesPrint = null;

const withoutMovies = (s) => { const { movies, ...rest } = s; return rest; };
const logPrint = (s) => db.fingerprint(withoutMovies(s));
const moviesPrint = (s) => db.fingerprint({ movies: s.movies || {} });

// Read one file; null when it isn't there. Large files come without content,
// so those are fetched raw.
async function getJson(path, ref = '') {
  const repo = repoName();
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const res = await gh(`/repos/${repo}/contents/${path}${q}`);
  if (res.status === 404) return null;
  if (!res.ok) throw explain(res);
  const meta = await res.json();
  let text;
  if (meta.content && meta.encoding === 'base64') text = fromBase64(meta.content);
  else {
    const rawRes = await gh(`/repos/${repo}/contents/${path}${q}`, { raw: true });
    if (!rawRes.ok) throw explain(rawRes);
    text = await rawRes.text();
  }
  try { return { sha: meta.sha, data: JSON.parse(text) }; } catch { throw new SyncError('corrupt', 'The saved log in GitHub could not be read. Nothing was changed.'); }
}

async function pull() {
  const repo = repoName();
  const log = await getJson(FILE);
  if (!log) {
    // Either the file doesn't exist yet (fine) or we can't see the repo (not fine).
    const check = await gh(`/repos/${repo}`);
    if (!check.ok) throw explain(check);
    sha = null; remotePrint = null; titlesSha = null; titlesPrint = null;
    return null;
  }
  if (!db.isValid(log.data)) throw new SyncError('corrupt', 'The saved log in GitHub is not in the expected format. Nothing was changed.');
  const titles = await getJson(TITLES_FILE);
  const data = strip(log.data);
  const tMovies = titles?.data?.movies || {};
  sha = log.sha;
  // A log saved by an older version still has the details inside: rewrite it
  // once without them, so later saves stay small.
  remotePrint = Object.keys(data.movies || {}).length ? null : logPrint(data);
  titlesSha = titles?.sha || null;
  titlesPrint = titles ? moviesPrint({ movies: tMovies }) : null;
  // Details from both files: an older version may have saved them inside the log.
  data.movies = db.merge({ movies: tMovies, library: {}, watches: [] }, { movies: data.movies || {}, library: {}, watches: [] }).movies;
  return data;
}

function strip({ app, savedAt, exportedAt, titlesFile, ...rest }) { return rest; }

// Returns true when written, false when the cloud copy changed under us.
async function push() {
  const state = db.getState();
  // Title details first, so a log that mentions a new title never arrives without it.
  const mp = moviesPrint(state);
  if (mp !== titlesPrint) {
    const res = await gh(`/repos/${repoName()}/contents/${TITLES_FILE}`, {
      method: 'PUT',
      body: { message: 'Update title details', content: toBase64(JSON.stringify({ app: 'reel-log-titles', savedAt: new Date().toISOString(), movies: state.movies })), ...(titlesSha ? { sha: titlesSha } : {}) },
    });
    if (res.status === 409 || res.status === 422) return false;
    if (!res.ok) throw explain(res);
    titlesSha = (await res.json()).content.sha;
    titlesPrint = mp;
  }
  const print = logPrint(state);
  if (print === remotePrint) return true;
  const res = await gh(`/repos/${repoName()}/contents/${FILE}`, {
    method: 'PUT',
    body: { message: 'Update movie log', content: toBase64(JSON.stringify({ app: 'movie-tracker', savedAt: new Date().toISOString(), titlesFile: TITLES_FILE, ...withoutMovies(state), movies: {} })), ...(sha ? { sha } : {}) },
  });
  if (res.status === 409 || res.status === 422) return false;
  if (!res.ok) throw explain(res);
  sha = (await res.json()).content.sha;
  remotePrint = print;
  return true;
}

const inSync = () => { const s = db.getState(); return logPrint(s) === remotePrint && moviesPrint(s) === titlesPrint; };

// ---- Earlier versions -----------------------------------------------------------
// GitHub keeps every saved copy of the log. These list them and read one back.

export async function versions(page = 1) {
  const res = await gh(`/repos/${repoName()}/commits?path=${FILE}&per_page=100&page=${page}`);
  if (!res.ok) throw explain(res);
  return (await res.json()).map((c) => ({ sha: c.sha, at: c.commit?.committer?.date || c.commit?.author?.date || '' }));
}

export async function readVersion(commitSha) {
  const log = await getJson(FILE, commitSha);
  if (!log || !db.isValid(log.data)) throw new SyncError('corrupt', 'That copy could not be read.');
  return strip(log.data);
}

// Settings listeners hear when another device's settings arrived here.
const settingsListeners = new Set();
export function onSettings(fn) { settingsListeners.add(fn); return () => settingsListeners.delete(fn); }

// ---- Shared viewing (a partner) ----------------------------------------------
// { name, repo, token }: whose log to show next to yours, where it lives, and a
// read-only code for it. Saved on this device and, with sync on, in your
// settings.json so all your devices have it. Newest saved wins, like the TMDB key.

export function getPartner() {
  try { const p = JSON.parse(ls.get('partner') || 'null'); return p && p.repo && p.token ? p : null; } catch { return null; }
}
export const getPartnerAt = () => ls.get('partnerAt');
function storePartner(p, at) { ls.set('partner', p ? JSON.stringify({ name: p.name || '', repo: p.repo, token: p.token }) : ''); ls.set('partnerAt', at || ''); }
const partnerListeners = new Set();
export function onPartner(fn) { partnerListeners.add(fn); return () => partnerListeners.delete(fn); }
export function setPartner(p) {
  storePartner(p, new Date().toISOString());
  partnerListeners.forEach((fn) => fn(getPartner()));
  syncNow();
}

// Read a file from any repository with any code. Returns { status, text, sha }.
export async function readFile(repo, path, token) {
  const res = await gh(`/repos/${repo}/contents/${path}`, { token });
  if (!res.ok) return { status: res.status, text: null, sha: null };
  const meta = await res.json();
  if (meta.content && meta.encoding === 'base64') return { status: 200, text: fromBase64(meta.content), sha: meta.sha };
  const raw = await gh(`/repos/${repo}/contents/${path}`, { token, raw: true });
  return raw.ok ? { status: 200, text: await raw.text(), sha: meta.sha } : { status: raw.status, text: null, sha: null };
}

export async function writeFile(repo, path, token, text, message, sha = null) {
  return gh(`/repos/${repo}/contents/${path}`, { token, method: 'PUT', body: { message, content: toBase64(text), ...(sha ? { sha } : {}) } });
}

export async function deleteFile(repo, path, token, sha, message) {
  return gh(`/repos/${repo}/contents/${path}`, { token, method: 'DELETE', body: { message, sha } });
}

export async function repoInfo(repo, token) {
  const res = await gh(`/repos/${repo}`, { token });
  return res.ok ? res.json() : null;
}

export async function whoAmI(token) {
  const res = await gh('/user', { token });
  return res.ok ? res.json() : null;
}

// Which side is newer: 'same', 'remote' or 'local'. A value saved before
// syncing existed has no date: it is uploaded when the cloud has none, and
// replaced when the cloud has a dated one.
function newer(local, localAt, remote, remoteAt) {
  if (local === remote && (localAt === remoteAt || !remoteAt)) return 'same';
  const remoteWins = remoteAt ? remoteAt > localAt || (!localAt && !!remote) : !local;
  return remoteWins ? 'remote' : 'local';
}

// Make the TMDB key and the partner link the same here and in the cloud.
async function syncSettings() {
  const path = `/repos/${repoName()}/contents/${SETTINGS_FILE}`;
  const res = await gh(path);
  let remote = {};
  let fileSha = null;
  if (res.ok) {
    const meta = await res.json();
    fileSha = meta.sha;
    try { remote = JSON.parse(fromBase64(meta.content || '')) || {}; } catch { remote = {}; }
  } else if (res.status !== 404) throw explain(res);

  const body = { ...remote, app: 'reel-log' };
  const after = [];
  const notes = [];

  const localKey = tmdb.getKey();
  const remoteKey = typeof remote.tmdbKey === 'string' ? remote.tmdbKey : '';
  const remoteKeyAt = typeof remote.tmdbKeyAt === 'string' ? remote.tmdbKeyAt : '';
  const k = newer(localKey, tmdb.getKeyAt(), remoteKey, remoteKeyAt);
  if (k === 'remote') {
    const changed = localKey !== remoteKey;
    tmdb.setKeyFromSync(remoteKey, remoteKeyAt);
    if (changed && remoteKey) settingsListeners.forEach((fn) => fn({ tmdbKey: true }));
  } else if (k === 'local') {
    const at = tmdb.getKeyAt() || new Date().toISOString();
    Object.assign(body, { tmdbKey: localKey, tmdbKeyAt: at });
    after.push(() => tmdb.stampKey(at));
    notes.push(localKey ? 'Save TMDB key' : 'Remove TMDB key');
  }

  const localP = getPartner();
  const remoteP = remote.partner && remote.partner.repo && remote.partner.token ? remote.partner : null;
  const remotePAt = typeof remote.partnerAt === 'string' ? remote.partnerAt : '';
  const text = (p) => (p ? JSON.stringify({ name: p.name || '', repo: p.repo, token: p.token }) : '');
  const pk = newer(text(localP), getPartnerAt(), text(remoteP), remotePAt);
  if (pk === 'remote') {
    storePartner(remoteP, remotePAt);
    partnerListeners.forEach((fn) => fn(getPartner()));
  } else if (pk === 'local') {
    const at = getPartnerAt() || new Date().toISOString();
    Object.assign(body, { partner: localP ? JSON.parse(text(localP)) : null, partnerAt: at });
    after.push(() => { if (!getPartnerAt()) storePartner(localP, at); });
    notes.push(localP ? 'Save shared viewing' : 'Stop shared viewing');
  }

  if (!notes.length) return;
  const put = await gh(path, {
    method: 'PUT',
    body: { message: notes.join(', '), content: toBase64(JSON.stringify(body, null, 2)), ...(fileSha ? { sha: fileSha } : {}) },
  });
  if (put.status === 409 || put.status === 422) return; // another device wrote first; next sync sorts it out
  if (!put.ok) throw explain(put);
  after.forEach((fn) => fn());
}

let running = null;
let again = false;

// Pull, merge, and push if this device has something the cloud lacks.
export function syncNow({ quick = false } = {}) {
  if (!isOn()) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    setStatus('syncing');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        // Quick path after a local edit: we know what the cloud holds, so just write.
        if (!(quick && attempt === 0 && sha)) {
          const remote = await pull();
          if (remote) db.applyRemote(remote);
        }
        if (inSync()) break;
        if (await push()) break;
        if (attempt === 3) throw new SyncError('busy', 'Could not save to GitHub just now. Will try again.');
      }
      // Settings ride along on every full sync. A problem there never blocks the log.
      if (!quick) { try { await syncSettings(); } catch (e) { console.warn('Settings sync:', e.message); } }
      setStatus('ok');
    } catch (e) {
      if (e.code === 'offline') setStatus('offline', 'Offline. Changes are saved on this device and will sync when you are back online.');
      else setStatus('error', e.message || 'Sync failed');
    } finally {
      running = null;
      if (again) { again = false; syncNow(); }
    }
  })();
  return running;
}

// Check a sync code, find the storage repository, and switch sync on.
export async function connect(token, repo = '') {
  token = (token || '').trim();
  if (!token) throw new SyncError('input', 'Paste your sync code first.');
  const me = await gh('/user', { token });
  if (me.status === 401) throw new SyncError('auth', "GitHub didn't recognise that code. Copy it again, all of it.");
  if (!me.ok) throw new SyncError('http', `GitHub answered with an error (${me.status}).`);
  const login = (await me.json()).login;
  repo = (repo || '').trim() || `${login}/${DEFAULT_REPO_NAME}`;
  if (!repo.includes('/')) repo = `${login}/${repo}`;
  const r = await gh(`/repos/${repo}`, { token });
  if (!r.ok) throw new SyncError('access', `The code works, but it can't see ${repo}. Make sure that repository exists and that the code was created with access to it.`);
  const info = await r.json();
  if (info.private === false) throw new SyncError('public', `${repo} is public, so anyone could read your log. Make it private first (or create a private one), then try again.`);
  ls.set('syncToken', token);
  ls.set('syncRepo', repo);
  sha = null; remotePrint = null; titlesSha = null; titlesPrint = null;
  await syncNow();
  if (status.state === 'error') { const msg = status.message; disconnect(); throw new SyncError('access', msg); }
  return repo;
}

export function disconnect() {
  ls.set('syncToken', ''); ls.set('syncRepo', ''); ls.set('syncAt', '');
  sha = null; remotePrint = null; titlesSha = null; titlesPrint = null;
  setStatus('off');
}

let timer = null;
let pendingSince = 0;
let lastPull = 0;

export function start() {
  // Push shortly after any change made on this device.
  db.onChange((_, fromSync) => {
    if (fromSync || !isOn()) return;
    // Wait for a pause, so tapping Seen on twenty posters is one upload, not
    // twenty. Never wait more than ten seconds in all, even if changes keep coming.
    if (!timer) pendingSince = Date.now();
    clearTimeout(timer);
    const wait = Math.max(0, Math.min(3000, pendingSince + 10000 - Date.now()));
    timer = setTimeout(() => { timer = null; syncNow({ quick: true }); }, wait);
  });
  // Pull when the app comes back into view or the connection returns.
  const refresh = () => {
    if (!isOn() || document.visibilityState !== 'visible') return;
    if (Date.now() - lastPull < 20000 && status.state === 'ok') return;
    lastPull = Date.now();
    syncNow();
  };
  document.addEventListener('visibilitychange', refresh);
  // Leaving the app with a change still waiting: send it now.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer && isOn()) { clearTimeout(timer); timer = null; syncNow({ quick: true }); }
  });
  window.addEventListener('online', () => { lastPull = 0; refresh(); });
  window.addEventListener('focus', refresh);
  if (isOn()) { lastPull = Date.now(); syncNow(); }
}
