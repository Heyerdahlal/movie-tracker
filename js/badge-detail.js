// Badge pages: press a badge to see exactly what it is counting.
//
// Each badge gets the view that fits it: a list of the titles that count, a
// breakdown by decade or language with the gaps still to fill, the days of a
// streak, the best days and months, or the year a title was finished in.
// Everything here comes from the same facts the badge numbers come from
// (badges.js), so the list and the number always agree.

import * as db from './db.js';
import * as MW from './must-watch.js';
import { completedCollections, collHref, regionName } from './browse.js';
import * as stats from './stats.js';
import { app, esc, fmtDate, fmtMonth, fmtRuntime, plural, epLabel, linkFor, poster, fmtHours } from './ui.js';
import { all, BADGES, TIERS, MEDAL, medal, filmsFor, showsFor, isFresh, daysAfterRelease, normTitle } from './badges.js';

const PAGE = 60; // titles shown per section before "Show all"

// ---- Building blocks -----------------------------------------------------------
// A section is { title, note, items, fold, open, empty }. An item is a title
// { key, sub } (links to its page) or plain text { text, sub, href }.

const s = () => db.getState();
const titleOf = (key) => s().movies[key]?.title || 'Unknown title';
const byTitle = (a, b) => titleOf(a.key).localeCompare(titleOf(b.key), undefined, { numeric: true, sensitivity: 'base' });
const filmItem = (m, sub = '') => ({ key: String(m.id), sub });
const showItem = (x, sub = `${plural(x.p.episodesSeen, 'episode')} seen`) => ({ key: x.key, sub });
const dayName = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function watchItem(w, sub) {
  const tv = db.isTv(w.movieId);
  return { key: w.movieId, sub: sub ?? [tv ? epLabel(w.season, w.eps) : '', w.date ? fmtDate(w.date) : ''].filter(Boolean).join(' · ') };
}

// Films (and shows) a badge counts with its own test, A to Z.
function titleSections(b, f, sub = (m) => '') {
  const films = filmsFor(b, f).map((m) => filmItem(m, sub(m))).sort(byTitle);
  const shows = showsFor(b, f).map((x) => showItem(x)).sort(byTitle);
  const out = [];
  if (films.length || !shows.length) out.push({ title: b.show ? 'Films' : 'Counted', items: films, empty: `Nothing yet. Every ${b.what.replace(/s$/, '')} you mark as seen lands here.` });
  if (shows.length) out.push({ title: 'Shows', items: shows });
  return out;
}

// Shows with how much of each you've seen.
function showMinutes(key) {
  const show = s().movies[key];
  const dated = new Map();
  let min = 0;
  for (const w of s().watches) {
    if (w.movieId !== key) continue;
    const eps = db.parseRanges(w.eps);
    min += eps.length * db.runtimeFor(show, w.season);
    if (!dated.has(w.season)) dated.set(Number(w.season), new Set());
    eps.forEach((x) => dated.get(Number(w.season)).add(x));
  }
  for (const [n, v] of Object.entries(s().library[key]?.eps || {})) {
    min += db.parseRanges(v.r).filter((x) => !dated.get(Number(n))?.has(x)).length * db.runtimeFor(show, Number(n));
  }
  return min;
}

// Group titles by something (language, country, decade): one folded section each.
function grouped(items, label, { order = (a, b) => b[1].length - a[1].length } = {}) {
  const groups = new Map();
  for (const [k, item] of items) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(item); }
  return [...groups].sort(order).map(([k, list]) => ({ title: label(k), items: list.sort(byTitle), fold: true }));
}

const views = (f) => [...f.views].filter(([, v]) => v > 0).map(([key, v]) => ({ key, v })).sort((a, b) => b.v - a.v || byTitle(a, b));

// ---- What each badge shows --------------------------------------------------------

const DETAIL = {
  films: (b, f) => [{ title: 'Every film you have seen', items: f.movies.map((m) => filmItem(m, m.year || '')).sort(byTitle) }],
  episodes: (b, f) => [{ title: 'Episodes per show', items: [...f.shows].sort((a, c) => c.p.episodesSeen - a.p.episodesSeen).map((x) => showItem(x)) }],
  hours: (b, f) => {
    const st = s();
    const films = views(f).map(({ key, v }) => ({ key, min: db.filmMinutes(st.movies[key]) * v, v }));
    const shows = f.shows.map((x) => ({ key: x.key, min: showMinutes(x.key), eps: x.p.episodesSeen }));
    const rows = [...films, ...shows].filter((x) => x.min > 0).sort((a, c) => c.min - a.min);
    return [{ title: 'Where the hours went', note: 'Biggest first. Rewatches count every time.', items: rows.map((x) => ({ key: x.key, sub: `${fmtHours(x.min)}${x.min >= 60 ? ' hours' : ''}${x.v > 1 ? ` · ${x.v} viewings` : ''}${x.eps ? ` · ${plural(x.eps, 'episode')}` : ''}` })) }];
  },
  finished: (b, f) => {
    const done = f.shows.filter((x) => x.p.finished);
    const going = f.shows.filter((x) => !x.p.finished && !db.isDropped(x.key)).sort((a, c) => (a.p.total - a.p.done) - (c.p.total - c.p.done));
    return [
      { title: 'Finished', items: done.map((x) => showItem(x, `All ${plural(x.p.total, 'episode')}`)).sort(byTitle), empty: 'No show finished yet.' },
      { title: 'Closest to finishing', note: 'Shows you are still watching, fewest episodes left first.', items: going.slice(0, 15).map((x) => showItem(x, `${(x.p.total - x.p.done).toLocaleString()} left of ${x.p.total.toLocaleString()}`)), fold: true },
    ];
  },
  started: (b, f) => [{ title: 'Shows started', items: f.shows.map((x) => showItem(x, `${x.p.done}/${x.p.total} episodes${x.p.finished ? ' · finished' : db.isDropped(x.key) ? ' · dropped' : ''}`)).sort(byTitle) }],
  diary: () => {
    const byYear = new Map();
    for (const w of [...s().watches].sort(db.byDateDesc)) { const y = w.date?.slice(0, 4) || 'No date'; if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(watchItem(w)); }
    return [...byYear].map(([y, items], i) => ({ title: `${y} · ${plural(items.length, 'entry', 'entries')}`, items, fold: true, open: i === 0 }));
  },
  rated: () => {
    const rows = Object.entries(s().library).filter(([, e]) => e.rating).map(([key, e]) => ({ key, sc: db.score(e.rating) }));
    rows.sort((a, c) => c.sc - a.sc || byTitle(a, c));
    return [{ title: 'Your ratings', note: 'Highest first.', items: rows.map((x) => ({ key: x.key, sub: `${x.sc}/10` })) }];
  },
  'five-star': () => [{ title: 'Rated 10/10', items: Object.entries(s().library).filter(([, e]) => db.score(e.rating) >= 10).map(([key]) => ({ key })).sort(byTitle), empty: 'No perfect 10 yet.' }],
  greats: (b, f) => {
    const seen = new Set(filmsFor(b, f).flatMap((m) => [m.title, m.originalTitle].map((t) => `${normTitle(t)}|${m.year}`)));
    const has = ([t, y]) => [y - 1, y, y + 1].some((yy) => seen.has(`${normTitle(t)}|${yy}`));
    const missing = MW.GREATS.filter((x) => !has(x));
    return [
      ...titleSections(b, f, (m) => m.year || ''),
      { title: `Still to see · ${missing.length}`, note: 'From the all-time greats list. Press one to search for it.', items: missing.map(([t, y]) => ({ text: t, sub: String(y), href: `#/search?q=${encodeURIComponent(t)}` })), fold: true },
    ];
  },
  'anime-eps': (b, f) => [{ title: 'Anime series', items: f.shows.filter((x) => f.anime(x.m)).sort((a, c) => c.p.episodesSeen - a.p.episodesSeen).map((x) => showItem(x)), empty: 'No anime series yet.' }],
  languages: (b, f) => grouped([...f.movies.map((m) => [m.originalLanguage, filmItem(m, m.year || '')]), ...f.shows.map((x) => [x.m.originalLanguage, showItem(x)])].filter(([k]) => k), (k) => stats.languageName(k)),
  countries: (b, f) => grouped([
    ...f.movies.flatMap((m) => (m.countries || []).map((c) => [c, filmItem(m, m.year || '')])),
    ...f.shows.flatMap((x) => (x.m.countries || []).map((c) => [c, showItem(x, 'Show')])),
  ], (k) => regionName(k)),
  decades: (b, f) => {
    const now = Math.floor(new Date().getFullYear() / 10) * 10;
    const byDec = new Map();
    for (const m of f.movies) if (m.year) { const d = Number(m.year.slice(0, 3)) * 10; if (!byDec.has(d)) byDec.set(d, []); byDec.get(d).push(filmItem(m, m.year)); }
    const first = Math.min(1900, ...byDec.keys());
    const out = [];
    for (let d = now; d >= first; d -= 10) {
      const items = (byDec.get(d) || []).sort(byTitle);
      out.push({ title: `${d}s`, tag: items.length ? plural(items.length, 'film') : 'Still to do', gap: !items.length, items, fold: true,
        empty: d >= 1910 ? `Nothing from the ${d}s yet. <a href="#/browse?k=movie&l=decade&v=${d}">Browse the biggest films of the ${d}s</a>.` : `Nothing from the ${d}s yet.` });
    }
    return out;
  },
  'long-haul': (b, f) => {
    const counted = f.shows.filter((x) => x.p.episodesSeen >= 100).sort((a, c) => c.p.episodesSeen - a.p.episodesSeen);
    const long = f.shows.filter((x) => x.p.episodesSeen < 100 && x.p.total >= 100).sort((a, c) => c.p.episodesSeen - a.p.episodesSeen);
    const close = f.shows.filter((x) => x.p.episodesSeen < 100 && x.p.total < 100).sort((a, c) => c.p.episodesSeen - a.p.episodesSeen).slice(0, 10);
    return [
      { title: 'Counted: 100+ episodes seen', items: counted.map((x) => showItem(x)), empty: 'No show with 100 episodes seen yet.' },
      { title: 'Long shows you have started', note: 'These have 100 or more episodes out. Each counts once you reach 100.', items: long.map((x) => showItem(x, `${x.p.episodesSeen} seen of ${x.p.total} · ${100 - x.p.episodesSeen} to go`)), empty: 'None right now.' },
      ...(close.length ? [{ title: 'Your other biggest shows', note: 'These have under 100 episodes out so far.', items: close.map((x) => showItem(x, `${x.p.episodesSeen} of ${x.p.total} seen`)), fold: true }] : []),
    ];
  },
  streak: (b, f) => {
    const { best, current } = f.streakInfo;
    const on = new Map();
    for (const w of s().watches) if (w.date) { if (!on.has(w.date)) on.set(w.date, []); on.get(w.date).push(w); }
    const run = (end, len) => {
      const out = [];
      for (let i = 0, d = end; i < len; i++) { out.push({ text: dayName(d), sub: [...new Set(on.get(d).map((w) => titleOf(w.movieId)))].join(', ') }); const x = new Date(d + 'T12:00'); x.setDate(x.getDate() - 1); d = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }
      return out;
    };
    const lastDay = [...on.keys()].sort().pop();
    return [
      ...(current ? [{ title: 'Current run', tag: plural(current, 'day'), note: 'Log something today or tomorrow to keep it going.', items: run(lastDay, current), fold: true, open: true }] : []),
      { title: 'Best run', tag: best.length ? plural(best.length, 'day') : '', note: best.length ? `${fmtDate(best.start)} to ${fmtDate(best.end)}` : '', items: best.length ? run(best.end, best.length) : [], empty: 'Log a watch with a date to start a streak.', fold: true, open: !current || current !== best.length },
    ];
  },
  marathon: (b, f) => topDays(f.dayFilms, (ws) => ws.length, 'film', (w) => watchItem(w, '')),
  binge: (b, f) => topDays(f.dayEps, (ws) => ws.reduce((n, w) => n + db.rangeSize(w.eps), 0), 'episode', (w) => watchItem(w, epLabel(w.season, w.eps))),
  month: (b, f) => [...f.monthFilms].sort((a, c) => c[1].length - a[1].length || c[0].localeCompare(a[0])).slice(0, 12)
    .map(([mo, ws], i) => ({ title: fmtMonth(mo), tag: plural(ws.length, 'film'), items: ws.sort(db.byDateDesc).map((w) => watchItem(w)), fold: true, open: i === 0 })),
  'year-titles': (b, f) => [...f.yearItems].sort((a, c) => c[0].localeCompare(a[0])).map(([y, list]) => ({
    title: y, tag: `${list.length}${list.length === f.maxTitlesYear ? ' · best year' : ''}`, fold: true, open: list.length === f.maxTitlesYear,
    items: list.sort((a, c) => c.date.localeCompare(a.date)).map((x) => ({ key: x.key, sub: `${x.season ? `Season ${x.season} finished` : 'Film'} · ${fmtDate(x.date)}` })),
  })),
  cinema: () => [{ title: 'Cinema trips', items: s().watches.filter((w) => w.where === 'cinema').sort(db.byDateDesc).map((w) => watchItem(w)), empty: 'Mark a diary entry as seen at the cinema and it shows up here.' }],
  fresh: (b, f) => [{ title: 'Seen within 45 days of release', items: f.movieWatches.filter(isFresh).sort(db.byDateDesc).map((w) => watchItem(w, `${fmtDate(w.date)} · ${Math.max(0, daysAfterRelease(w))} days after release`)), empty: 'Log a new film with a date soon after it comes out.' }],
  company: () => [{ title: 'Watched with someone', items: s().watches.filter((w) => (w.with || []).length).sort(db.byDateDesc).map((w) => watchItem(w, `With ${(w.with || []).join(', ')} · ${fmtDate(w.date)}`)), empty: 'Add who you watched with on a diary entry.' }],
  rewatch: (b, f) => [{ title: 'Films seen more than once', tag: `${plural(f.rewatches, 'rewatch', 'rewatches')} across ${plural(views(f).filter((x) => x.v > 1).length, 'film')}`, note: '"Seen sometime" is one viewing, each dated watch is another.', items: views(f).filter((x) => x.v > 1).map((x) => ({ key: x.key, sub: `${x.v} viewings · ${plural(x.v - 1, 'rewatch', 'rewatches')}` })), empty: 'No rewatches yet.' }],
  comfort: (b, f) => [{ title: 'Your most-watched films', note: 'The badge counts the one at the top.', items: views(f).filter((x) => x.v > 1).slice(0, 25).map((x) => ({ key: x.key, sub: plural(x.v, 'viewing') })), empty: 'Watch a film twice and it shows up here.' }],
  completionist: () => [{ title: 'Completed collections', items: completedCollections().map((c) => ({ text: c.name, sub: { theme: 'Theme', franchise: 'Franchise', person: 'Filmography' }[c.type] || 'Collection', href: collHref(c) })).sort((a, c) => a.text.localeCompare(c.text)), empty: 'Finish every title in a collection and it shows up here.' }],
  hearts: () => [{ title: 'Your favourites', items: db.favouriteIds().map((key) => ({ key })).sort(byTitle), empty: 'Press the heart on a film or show to mark it.' }],
  auteur: (b, f) => {
    const ds = [...f.directorFilms.values()].sort((a, c) => c.keys.length - a.keys.length || a.name.localeCompare(c.name));
    const at = (d) => (d.id ? `#/person/${d.id}?r=directing&k=movie` : null);
    return [
      ...ds.filter((d) => d.keys.length >= 5).map((d, i) => ({ title: d.name, tag: plural(d.keys.length, 'film'), href: at(d), items: d.keys.map((key) => ({ key, sub: s().movies[key]?.year || '' })).sort(byTitle), fold: true, open: false })),
      { title: 'Getting close', note: 'Directors with 3 or 4 of their films seen.', items: ds.filter((d) => d.keys.length >= 3 && d.keys.length < 5).map((d) => ({ text: d.name, sub: `${d.keys.length} films seen · ${5 - d.keys.length} to go`, href: at(d) })), empty: 'None yet.', fold: true },
    ];
  },
};

// Best days (marathon, binge): the top ten, most first.
function topDays(map, count, unit, item) {
  return [...map].map(([d, ws]) => ({ d, ws, n: count(ws) })).sort((a, c) => c.n - a.n || c.d.localeCompare(a.d)).slice(0, 10)
    .map((x, i) => ({ title: dayName(x.d), tag: plural(x.n, unit), items: x.ws.map(item), fold: true, open: i === 0 }));
}

function sectionsFor(b, f) {
  if (DETAIL[b.id]) return DETAIL[b.id](b, f);
  if (b.film || b.show) {
    const sub = b.id === 'epics' || b.id === 'shorts' ? (m) => [m.year, fmtRuntime(m.runtime)].filter(Boolean).join(' · ') : (m) => m.year || '';
    return titleSections(b, f, sub);
  }
  return [];
}

// What the badge counts, in one line.
function explain(b) {
  if (b.dated) return 'Only diary entries with a date count here. "Seen sometime" titles have no date, so they can\'t.';
  if (b.kw) return 'Uses TMDB keywords. Older log entries get theirs in the background, so a few may still turn up.';
  return 'Everything you have seen counts, with or without a date.';
}

// ---- The page ------------------------------------------------------------------

function itemHtml(it) {
  if (it.key) {
    const m = s().movies[it.key] || {};
    const title = m.title || 'Unknown title';
    return `<li><a href="${linkFor(it.key)}">${poster(m.posterPath, title, 'w92', 'poster bd-thumb')}<span class="bd-text"><b>${esc(title)}</b>${it.sub ? `<span class="muted small">${esc(it.sub)}</span>` : ''}</span></a></li>`;
  }
  const inner = `<span class="bd-text"><b>${esc(it.text)}</b>${it.sub ? `<span class="muted small">${esc(it.sub)}</span>` : ''}</span>`;
  return `<li class="bd-plain">${it.href ? `<a href="${esc(it.href)}">${inner}</a>` : `<div>${inner}</div>`}</li>`;
}

function header(b) {
  const nextLine = b.next == null
    ? '<p class="badge-next done">All tiers earned</p>'
    : `<span class="bar"><i style="width:${Math.round(b.pct * 100)}%"></i></span><p class="badge-next">${(b.next - b.value).toLocaleString()} more for ${TIERS[b.tier + 1]} ${MEDAL[b.tier + 1]}</p>`;
  return `<section class="bd-head panel badge-card ${b.tier >= 0 ? `t${b.tier}` : 'locked'}">
    ${medal(b, 'big')}
    <div class="badge-body">
      <div class="badge-top"><h1>${esc(b.name)}</h1><span class="tier-tag">${b.tier >= 0 ? TIERS[b.tier] : 'Locked'}</span></div>
      <p class="bd-value"><b>${b.value.toLocaleString()}</b> ${esc(b.what)}</p>
      ${nextLine}
      <span class="pips" aria-label="Tiers: ${b.tiers.join(', ')}">${b.tiers.map((t, i) => `<i class="${i <= b.tier ? `on t${i}` : ''}" title="${TIERS[i]}: ${t.toLocaleString()}">${t.toLocaleString()}</i>`).join('')}</span>
      <p class="muted small">${esc(explain(b))}</p>
    </div>
  </section>`;
}

export function badgeView(view, id) {
  const base = BADGES.find((x) => x.id === id);
  if (!base) { app.innerHTML = '<h1>Badge not found</h1><p><a href="#/badges">All badges</a></p>'; return; }
  let q = '';
  const expanded = new Set();
  const render = () => {
    const { list, f } = all();
    const b = list.find((x) => x.id === id);
    const secs = sectionsFor(b, f);
    const total = secs.reduce((n, x) => n + x.items.length, 0);
    app.innerHTML = `${header(b)}
      ${total > 12 ? `<input type="search" class="bd-filter" placeholder="Find a title in this badge" aria-label="Find a title in this badge" value="${esc(q)}">` : ''}
      <div id="bdBody"></div>`;
    const body = app.querySelector('#bdBody');
    const paint = () => {
      const nq = normTitle(q);
      body.innerHTML = secs.map((sec, i) => {
        const items = nq ? sec.items.filter((it) => matches(it, nq)) : sec.items;
        if (nq && !items.length) return '';
        const cap = nq || expanded.has(i) ? items.length : PAGE;
        const listHtml = items.length
          ? `<ul class="bd-list">${items.slice(0, cap).map(itemHtml).join('')}</ul>${items.length > cap ? `<button type="button" class="btn ghost bd-more" data-more="${i}">Show all ${items.length.toLocaleString()}</button>` : ''}`
          : `<p class="muted small bd-empty">${sec.empty || 'Nothing yet.'}</p>`;
        const head = `${sec.href ? `<a href="${esc(sec.href)}">${esc(sec.title)}</a>` : esc(sec.title)} <span class="count">${sec.tag ? esc(sec.tag) : items.length.toLocaleString()}</span>`;
        const note = sec.note ? `<p class="muted small">${esc(sec.note)}</p>` : '';
        return sec.fold
          ? `<details class="bd-fold ${sec.gap ? 'gap' : ''}" ${sec.open || nq ? 'open' : ''}><summary>${head}</summary>${note}${listHtml}</details>`
          : `<section class="bd-sec"><h2>${head}</h2>${note}${listHtml}</section>`;
      }).join('') || `<p class="muted">${nq ? 'No title here matches that.' : 'Nothing counted yet.'}</p>`;
      body.querySelectorAll('[data-more]').forEach((btn) => (btn.onclick = () => { expanded.add(Number(btn.dataset.more)); paint(); }));
    };
    paint();
    const input = app.querySelector('.bd-filter');
    if (input) input.oninput = () => { q = input.value; paint(); };
  };
  let pending;
  view.refresh = () => { clearTimeout(pending); pending = setTimeout(() => { if (!view.dead && !app.querySelector('.bd-filter:focus')) render(); }, 300); };
  render();
}

function matches(it, nq) {
  const m = it.key ? s().movies[it.key] || {} : null;
  const text = m ? `${m.title || ''} ${m.originalTitle || ''}` : `${it.text} ${it.sub || ''}`;
  return normTitle(text).includes(nq);
}
