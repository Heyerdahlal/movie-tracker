// Check the app against real data (#/check).
//
// Two checks, run on this device with your own TMDB key and your own log:
//
// 1. Hand-picked lists: every "Title|Year" line in the must-watch lists, cult
//    lists and watch orders, and every person a theme is built around, is
//    looked up on TMDB again. A line that only matched a different film of the
//    same year, or nothing at all, is reported. Fresh answers also replace
//    what this device remembered, so a wrong old match goes away.
// 2. Your log: things that would make stats or badges count wrong, such as
//    diary entries in the future, the same title logged twice on one day,
//    titles with no details, and shows whose episode list never loaded.
//
// The report can be copied and sent along, so lists can be fixed.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import { THEMES } from './themes.js';
import { ORDERS } from './order.js';
import { FESTIVE } from './xmas.js';
import { app, esc, plural, toast, linkFor, todayStr, keyMissingBanner } from './ui.js';

// Every hand-picked line, with the lists it comes from.
export function handPicked() {
  const lines = new Map(); // "title|year" -> { title, year, from: [] }
  const add = (title, year, from) => {
    const k = `${title}|${year}`;
    const cur = lines.get(k) || { title, year, from: [] };
    if (!cur.from.includes(from)) cur.from.push(from);
    lines.set(k, cur);
  };
  for (const t of THEMES) for (const [title, year] of t.titles || []) add(title, year, t.name);
  for (const o of ORDERS) for (const line of o.story) { const [title, y] = line.split('|'); add(title, Number(y), `${o.name} watch order`); }
  for (const t of FESTIVE) add(t.title, t.year, 'Christmas calendar');
  const people = new Map();
  for (const t of THEMES) if (t.person) people.set(t.person.name, [...(people.get(t.person.name) || []), t.name]);
  return { titles: [...lines.values()], people: [...people.entries()].map(([name, from]) => ({ name, from })) };
}

// Problems in a log. Pure, so it can be tested.
export function logProblems(state, today = todayStr()) {
  const out = [];
  const add = (kind, text, key = '') => out.push({ kind, text, key });
  const s = { movies: {}, library: {}, watches: [], ...state };
  const title = (k) => s.movies[k]?.title || 'Unknown title';
  for (const w of s.watches) if (w.date && w.date > today) add('Future date', `${title(w.movieId)} is in the diary for ${w.date}`, w.movieId);
  for (const w of s.watches) if (!w.date || !/^\d{4}-\d{2}-\d{2}$/.test(w.date)) add('No date', `${title(w.movieId)} has a diary entry with no proper date`, w.movieId);
  const seen = new Map();
  for (const w of s.watches) {
    const k = `${w.movieId}|${w.date}|${w.kind === 'tv' ? `${w.season}:${w.eps}` : ''}`;
    if (seen.has(k)) add('Logged twice', `${title(w.movieId)} on ${w.date}${w.kind === 'tv' ? ` (season ${w.season}, episodes ${w.eps})` : ''}`, w.movieId);
    else seen.set(k, w);
  }
  // Titles you have seen. Watchlist titles are left out: a film that isn't out
  // yet has no runtime or cast, and that's fine.
  const keys = new Set([...s.watches.map((w) => w.movieId), ...Object.entries(s.library).filter(([, e]) => e.seen || e.rating || Object.values(e.eps || {}).some((v) => v.r)).map(([k]) => k)]);
  for (const k of keys) {
    const m = s.movies[k];
    if (!m) add('No details', `A title (${k}) has no details saved, so it shows as "Unknown"`, k);
    else if (m.partial) add('Details still loading', `${m.title}: runtime and cast not filled in yet, so hours leave it out`, k);
    else if (db.isTv(k) && !(m.seasons || []).length) add('No episode list', `${m.title}: the season list never loaded`, k);
    else if (!db.isTv(k) && !m.runtime && !(m.releaseDate && m.releaseDate > today)) add('No runtime', `${m.title}: TMDB has no runtime, so it counts as a typical ${db.TYPICAL_FILM} minutes`, k);
  }
  for (const [k, e] of Object.entries(s.library)) if (e.rating != null && (e.rating < 0.25 || e.rating > 5)) add('Odd rating', `${title(k)} has a rating outside 0.5 to 10`, k);
  return out;
}

let last = null; // { at, titles: [{ ... , how, it }], people: [...], log: [...] }

function reportText(r) {
  const lines = [`Reel Log check, ${new Date(r.at).toLocaleString()}`];
  const bad = r.titles.filter((t) => t.how !== 'exact');
  lines.push('', `Hand-picked titles: ${r.titles.length} checked, ${bad.length} to look at`);
  for (const t of bad) lines.push(`- ${t.title}|${t.year} [${t.from.join('; ')}]: ${t.how === 'none' ? `not found${t.hint ? `, maybe ${t.hint}` : ''}` : t.how === 'error' ? 'could not check' : `matched "${t.it.title}" (${t.it.year}) instead`}`);
  const pb = r.people.filter((p) => !p.ok);
  lines.push('', `People: ${r.people.length} checked, ${pb.length} to look at`);
  for (const p of pb) lines.push(`- ${p.name} [${p.from.join('; ')}]: ${p.found ? `found "${p.found}" instead` : 'not found'}`);
  lines.push('', `Your log: ${r.log.length ? plural(r.log.length, 'thing') + ' to look at' : 'nothing odd'}`);
  for (const x of r.log) lines.push(`- ${x.kind}: ${x.text}`);
  return lines.join('\n');
}

export function checkView(view) {
  let running = false, done = 0, total = 0;

  const render = () => {
    const log = logProblems(db.getState());
    const r = last;
    const bad = r ? r.titles.filter((t) => t.how !== 'exact') : [];
    const badPeople = r ? r.people.filter((p) => !p.ok) : [];
    const groups = new Map();
    for (const x of log) groups.set(x.kind, [...(groups.get(x.kind) || []), x]);
    app.innerHTML = `<h1>Check the app</h1>
      <p class="muted small lead">Many features were built and tested with made-up data. This looks at the real thing: the hand-picked lists against TMDB, and your own log for anything that would make numbers count wrong. Nothing is changed in your log.</p>
      <section class="panel">
        <h2>Your log</h2>
        ${!log.length ? '<p class="small">✓ Nothing odd found.</p>' : [...groups.entries()].map(([k, xs]) => `<details class="small"><summary><b>${esc(k)}</b> · ${xs.length}</summary><ul>${xs.slice(0, 50).map((x) => `<li>${x.key ? `<a href="${linkFor(x.key)}">${esc(x.text)}</a>` : esc(x.text)}</li>`).join('')}${xs.length > 50 ? `<li class="muted">and ${xs.length - 50} more</li>` : ''}</ul></details>`).join('')}
        ${log.some((x) => x.kind === 'Details still loading' || x.kind === 'No details' || x.kind === 'No episode list') ? '<p class="small muted">Missing details fill in by themselves over a few app openings when there is a connection.</p>' : ''}
      </section>
      <section class="panel">
        <h2>Hand-picked lists</h2>
        ${!tmdb.hasKey() ? keyMissingBanner() : ''}
        ${running ? `<p class="small">Checking… ${done} of ${total}</p><progress max="${total}" value="${done}"></progress>` : r ? `
          <p class="small">${plural(r.titles.length, 'title')} and ${plural(r.people.length, 'person', 'people')} checked. ${bad.length + badPeople.length ? `<b>${bad.length + badPeople.length}</b> to look at.` : '✓ All matched.'}</p>
          ${bad.length ? `<ul class="small check-list">${bad.map((t) => `<li><b>${esc(t.title)} (${t.year})</b> in ${esc(t.from.join(', '))}: ${t.how === 'none' ? `not found${t.hint ? `. Maybe ${esc(t.hint)}?` : ''}` : t.how === 'error' ? 'could not check' : `matched <a href="${linkFor(String(t.it.id))}">${esc(t.it.title)} (${esc(t.it.year)})</a> instead`}</li>`).join('')}</ul>` : ''}
          ${badPeople.length ? `<ul class="small check-list">${badPeople.map((p) => `<li><b>${esc(p.name)}</b> in ${esc(p.from.join(', '))}: ${p.found ? `found ${esc(p.found)} instead` : 'not found'}</li>`).join('')}</ul>` : ''}
        ` : '<p class="small">Looks up every hand-picked title again (about 900 lookups, a minute or two).</p>'}
        <div class="row">
          <button class="btn primary" type="button" id="runCheck" ${running || !tmdb.hasKey() ? 'disabled' : ''}>${r ? 'Check again' : 'Check the lists'}</button>
          ${r ? '<button class="btn" type="button" id="copyReport">Copy report</button>' : ''}
        </div>
        ${r ? '<p class="small muted">Copy the report and paste it to Claude to get the lists fixed.</p>' : ''}
      </section>`;
    const run = app.querySelector('#runCheck');
    if (run) run.onclick = runCheck;
    const copy = app.querySelector('#copyReport');
    if (copy) copy.onclick = async () => {
      const text = reportText({ ...last, log: logProblems(db.getState()) });
      try { await navigator.clipboard.writeText(text); toast('Report copied'); }
      catch { const ta = document.createElement('textarea'); ta.value = text; ta.className = 'copy-box'; copy.after(ta); ta.select(); toast('Select all and copy'); }
    };
  };

  async function runCheck() {
    const { titles, people } = handPicked();
    running = true; done = 0; total = titles.length + people.length;
    render();
    const out = { at: Date.now(), titles: [], people: [] };
    let i = 0, tick = Date.now();
    const jobs = [
      ...titles.map((t) => async () => {
        try {
          const m = await tmdb.explainMatch(t.title, t.year);
          out.titles.push({ ...t, ...m });
          // Remember the fresh answer, so a wrong old match on this device goes away.
          const k = `title:${t.title.toLowerCase()}|${t.year}`;
          try { if (m.it) localStorage.removeItem(k); } catch {}
        } catch (e) { if (e.message === 'BAD_KEY' || e.message === 'NO_KEY') throw e; out.titles.push({ ...t, how: 'error' }); }
      }),
      ...people.map((p) => async () => {
        try { const r = await tmdb.explainPerson(p.name); out.people.push({ ...p, ok: !!r?.same, found: r?.name || '' }); }
        catch (e) { out.people.push({ ...p, ok: false, found: '' }); }
      }),
    ];
    let fatal = null;
    const worker = async () => {
      while (i < jobs.length && !fatal && !view.dead) {
        try { await jobs[i++](); } catch (e) { fatal = e; }
        done++;
        if (Date.now() - tick > 300) { tick = Date.now(); if (!view.dead) render(); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    running = false;
    if (fatal) { toast("TMDB didn't accept your key"); if (!view.dead) render(); return; }
    out.titles.sort((a, b) => a.from[0].localeCompare(b.from[0]));
    last = out;
    // Watch orders were matched with the old answers: match them again next time.
    for (const o of ORDERS) try { localStorage.removeItem(`order:${o.id}`); } catch {}
    if (!view.dead) render();
  }

  view.refresh = () => { if (!running) render(); };
  render();
}
