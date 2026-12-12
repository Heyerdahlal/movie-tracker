// The Top 100 lists page (#/top100): every best-rated list by genre, show
// type, country, decade and year, sorted into tabs so it isn't one long
// scroll. Each card shows how far you are through that list.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import { app, esc } from './ui.js';
import { TOP_THEMES, TOP_GROUPS, FIRST_YEAR } from './top100.js';
import { themeMembers } from './themes.js';
import { collCache, setCollCache, isSeen } from './browse.js';

let group = TOP_GROUPS[0];
let decade = Math.floor(new Date().getFullYear() / 10) * 10; // for the Years tab
const counting = new Set(); // lists being counted this session
const FRESH_DAYS = 30;

function progress(t) {
  const c = collCache(db.collectionId('theme', t.id));
  if (!c?.keys?.length) return null;
  let seen = 0;
  for (const k of c.keys) if (isSeen(k)) seen++;
  return { seen, total: c.keys.length, fresh: Date.now() - (c.at || 0) < FRESH_DAYS * 864e5 };
}

function card(t, pr) {
  const tracked = db.isTracked(db.collectionId('theme', t.id));
  const pct = pr ? Math.round((100 * pr.seen) / pr.total) : 0;
  const done = pr && pr.seen >= pr.total;
  const title = t.short ? `<span class="top-year">${esc(t.short)}</span>` : `<span class="theme-name">${esc(t.name.replace(/^Top 100 /, ''))}</span>`;
  return `<a class="theme-card top-card ${tracked ? 'tracked' : ''} ${done ? 'complete' : ''}" href="#/theme/${t.id}">
    ${t.short ? '' : `<span class="theme-emoji" aria-hidden="true">${t.emoji}</span>`}
    ${title}
    ${pr ? `<span class="bar"><i style="width:${pct}%"></i></span><span class="muted small">${done ? `🏁 All ${pr.total}` : `${pr.seen} of ${pr.total}`}${tracked ? ' · ✓' : ''}</span>` : `<span class="muted small">${tracked ? '✓ Tracking · ' : ''}${tmdb.hasKey() ? 'Counting…' : ''}</span>`}
  </a>`;
}

const inGroup = () => TOP_THEMES.filter((t) => t.group === group && (group !== 'Years' || Math.floor(t.year / 10) * 10 === decade));

export function top100View(view) {
  const render = () => {
    const shown = inGroup();
    const all = TOP_THEMES.map((t) => [t, progress(t)]);
    const finished = all.filter(([, p]) => p && p.seen >= p.total).length;
    const seenAny = all.filter(([, p]) => p && p.seen).length;
    const decades = [];
    for (let d = Math.floor(new Date().getFullYear() / 10) * 10; d >= Math.floor(FIRST_YEAR / 10) * 10; d -= 10) decades.push(d);
    app.innerHTML = `
      <p class="small"><a href="#/library/collections">← Collections</a></p>
      <div class="theme-head"><span class="theme-emoji" aria-hidden="true">🏆</span><div><h1>Top 100 lists</h1>
        <p class="muted small">${TOP_THEMES.length} lists of the best-rated films and shows${seenAny ? ` · started ${seenAny}` : ''}${finished ? ` · 🏁 finished ${finished}` : ''}</p></div></div>
      ${tmdb.hasKey() ? '' : '<p class="muted">Add your TMDB key in <a href="#/settings">Settings</a> to load these lists.</p>'}
      <div class="filter-row" role="group" aria-label="Kind of list">${TOP_GROUPS.map((g) => `<button type="button" class="chip ${g === group ? 'sel' : ''}" data-group="${esc(g)}" aria-pressed="${g === group}">${esc(g)}</button>`).join('')}</div>
      ${group === 'Years' ? `<div class="filter-row" role="group" aria-label="Decade">${decades.map((d) => `<button type="button" class="chip ${d === decade ? 'sel' : ''}" data-decade="${d}" aria-pressed="${d === decade}">${d}s</button>`).join('')}</div>` : ''}
      <div class="theme-grid ${group === 'Years' ? 'year-grid' : ''}">${shown.map((t) => card(t, progress(t))).join('')}</div>
      <p class="muted small">Ranked by TMDB user ratings (IMDb itself has no open data), weighted the way IMDb ranks its Top 250 so a title needs lots of votes to rank high. Open a list to tick off what you've seen, or track it to follow it under Collections. Finish one and it lands in Completed by itself.</p>`;
    app.querySelectorAll('[data-group]').forEach((b) => (b.onclick = () => { group = b.dataset.group; render(); count(); }));
    app.querySelectorAll('[data-decade]').forEach((b) => (b.onclick = () => { decade = Number(b.dataset.decade); render(); count(); }));
  };

  // Count the lists on screen that haven't been counted lately, two at a time.
  const count = async () => {
    if (!tmdb.hasKey()) return;
    const todo = inGroup().filter((t) => !counting.has(t.id) && !progress(t)?.fresh);
    todo.forEach((t) => counting.add(t.id));
    const next = async () => {
      const t = todo.shift();
      if (!t || view.dead) return;
      try {
        const m = await themeMembers(t);
        setCollCache(db.collectionId('theme', t.id), m);
        if (!view.dead) {
          const el = app.querySelector(`a[href="#/theme/${t.id}"]`);
          if (el) el.outerHTML = card(t, progress(t));
        }
      } catch { counting.delete(t.id); }
      await next();
    };
    await Promise.all([next(), next()]);
  };

  view.refresh = render;
  render();
  count();
}
