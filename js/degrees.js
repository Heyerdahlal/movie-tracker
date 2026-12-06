// Six degrees (#/degrees): link two actors through films and shows you've
// seen. Each step is a title both actors were in (the top 12 billed). With
// shared viewing you can also use what your partner has seen.
//
// Worked out from the cast saved with each title, so it needs no internet.

import * as db from './db.js';
import * as partner from './partner.js';
import { app, esc, poster, linkFor } from './ui.js';

// What counts as seen in one log: watched films and shows you've started.
function seenKeys(state) {
  const keys = new Set();
  db.withState(state, () => {
    for (const k of db.watchedIds()) keys.add(String(k));
    for (const k of db.showIds()) if (db.showProgress(k).started) keys.add(String(k));
  });
  return keys;
}

// { actors: Map id -> { id, name, titles: Set }, titles: Map key -> { key, title, year, posterPath, cast: [ids] } }
export function graph(states) {
  const actors = new Map(), titles = new Map();
  for (const s of states) {
    if (!s) continue;
    for (const key of seenKeys(s)) {
      if (titles.has(key)) continue;
      const m = s.movies?.[key];
      if (!m?.cast?.length) continue;
      const cast = m.cast.filter((c) => c?.id != null);
      titles.set(key, { key, title: m.title, year: m.year || '', posterPath: m.posterPath, cast: cast.map((c) => c.id) });
      for (const c of cast) {
        const a = actors.get(c.id) || { id: c.id, name: c.name, titles: new Set() };
        a.titles.add(key);
        actors.set(c.id, a);
      }
    }
  }
  return { actors, titles };
}

// Shortest chain from actor a to actor b: [actorId, titleKey, actorId, ...], or null.
export function chain(g, a, b) {
  if (!g.actors.has(a) || !g.actors.has(b)) return null;
  if (a === b) return [a];
  const prev = new Map([[a, null]]);
  let frontier = [a];
  while (frontier.length) {
    const next = [];
    for (const id of frontier) {
      for (const key of g.actors.get(id).titles) {
        for (const other of g.titles.get(key).cast) {
          if (prev.has(other)) continue;
          prev.set(other, { from: id, via: key });
          if (other === b) {
            const out = [b];
            for (let cur = b; prev.get(cur); cur = prev.get(cur).from) out.unshift(prev.get(cur).from, prev.get(cur).via);
            return out;
          }
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return null;
}

// Actors in the most titles first, for the pickers.
const ranked = (g) => [...g.actors.values()].sort((x, y) => y.titles.size - x.titles.size || x.name.localeCompare(y.name));

export function degreesView(view, _, params) {
  const both = partner.isOn() && partner.log();
  let ours = both && params?.get('who') === 'both';
  let a = params?.get('a') || '', b = params?.get('b') || '';
  let g = null, list = [];

  const build = () => {
    g = graph(ours ? [db.getState(), partner.log()] : [db.getState()]);
    list = ranked(g);
  };
  const find = (name) => {
    const n = String(name).trim().toLowerCase();
    if (!n) return null;
    return list.find((x) => x.name.toLowerCase() === n) || list.find((x) => x.name.toLowerCase().startsWith(n)) || list.find((x) => x.name.toLowerCase().includes(n)) || null;
  };
  const random = () => {
    // Two of the 150 most-seen actors who aren't in a title together.
    const top = list.slice(0, 150);
    if (top.length < 2) return;
    for (let tries = 0; tries < 40; tries++) {
      const x = top[Math.floor(Math.random() * top.length)], y = top[Math.floor(Math.random() * top.length)];
      if (x === y || [...x.titles].some((k) => y.titles.has(k))) continue;
      a = x.name; b = y.name;
      return;
    }
    a = top[0].name; b = top[top.length - 1].name;
  };

  const result = () => {
    const x = find(a), y = find(b);
    if (!a || !b) return '';
    if (!x || !y) return `<p class="muted">${esc(!x ? a : b)} isn't in anything ${ours ? 'either of you has' : "you've"} seen. Try a name from the list.</p>`;
    const c = chain(g, x.id, y.id);
    if (!c) return `<section class="panel center"><p>No link between <b>${esc(x.name)}</b> and <b>${esc(y.name)}</b> through what ${ours ? 'you two have' : "you've"} seen.</p></section>`;
    const steps = (c.length - 1) / 2;
    const parts = c.map((id, i) => {
      if (i % 2 === 0) return `<div class="deg-actor"><a href="#/person/${encodeURIComponent(id)}">${esc(g.actors.get(id).name)}</a></div>`;
      const t = g.titles.get(id);
      return `<a class="deg-title" href="${linkFor(t.key)}">${poster(t.posterPath, t.title, 'w92')}<span>${esc(t.title)}${t.year ? ` <span class="muted">(${esc(t.year)})</span>` : ''}</span></a>`;
    });
    return `<section class="panel"><p class="deg-count"><b>${steps === 0 ? 'Same person' : steps === 1 ? '1 degree' : `${steps} degrees`}</b>${steps > 6 ? ' (more than six!)' : ''}</p>
      <div class="deg-chain">${parts.join('')}</div></section>`;
  };

  const render = () => {
    build();
    app.innerHTML = `<h1>Six degrees</h1>
      <p class="muted small lead">Pick two actors and see how they link up through films and shows ${ours ? 'either of you has' : "you've"} seen, one shared title at a time.</p>
      ${both ? `<div class="filter-row" role="group">${[[false, 'My titles'], [true, `Me and ${esc(partner.name())}`]].map(([k, l]) => `<button type="button" class="chip ${ours === k ? 'sel' : ''}" data-who="${k}">${l}</button>`).join('')}</div>` : ''}
      ${list.length < 2 ? `<section class="empty-hero"><p>Log a few more films first. This links actors through the cast of what you've seen.</p></section>` : `
      <form id="degForm" class="deg-form">
        <label>From <input name="a" list="degActors" value="${esc(a)}" placeholder="${esc(list[0]?.name || '')}" autocomplete="off"></label>
        <label>To <input name="b" list="degActors" value="${esc(b)}" placeholder="${esc(list[1]?.name || '')}" autocomplete="off"></label>
        <datalist id="degActors">${list.slice(0, 800).map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>
        <div class="row"><button type="submit" class="btn primary">Link them</button><button type="button" class="btn" id="degRandom">Surprise me</button></div>
      </form>
      <div id="degResult">${result()}</div>
      <p class="muted small">${list.length.toLocaleString()} actors across ${g.titles.size.toLocaleString()} titles.</p>`}`;
    const save = () => {
      const q = new URLSearchParams();
      if (a) q.set('a', a);
      if (b) q.set('b', b);
      if (ours) q.set('who', 'both');
      history.replaceState(history.state, '', `#/degrees${q.toString() ? '?' + q : ''}`);
    };
    app.querySelectorAll('[data-who]').forEach((btn) => (btn.onclick = () => { ours = btn.dataset.who === 'true'; save(); render(); }));
    const form = app.querySelector('#degForm');
    if (form) form.onsubmit = (e) => { e.preventDefault(); a = form.a.value; b = form.b.value; save(); app.querySelector('#degResult').innerHTML = result(); };
    const r = app.querySelector('#degRandom');
    if (r) r.onclick = () => { random(); save(); render(); };
  };
  view.refresh = null;
  render();
}
