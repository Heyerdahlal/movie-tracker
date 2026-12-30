// Watcher personality (#/personality): a card that sums up how you watch,
// for all time, this year or this month. A name like "The Old-School Anime
// Binger", a one-line summary, your mix of genres and sub-genres, and sliders
// (films or series, old or new, ...).
// With shared viewing, your partner's card sits next to yours, and both can be
// saved as one picture to share.

import * as db from './db.js';
import * as stats from './stats.js';
import * as partner from './partner.js';
import { app, esc, toast } from './ui.js';

const ratio = (a, b) => (b ? a / b : 0);
const clamp = (x) => Math.min(1, Math.max(0, x));

// How much one title counts. A film counts as 1. A show counts more the more
// of it you have watched, but each extra hour adds less (the square root of
// half its hours), so one very long show can't outweigh everything else:
// a 12-episode anime is about 1.5 films, a K-drama about 3, Breaking Bad
// about 5, a thousand Pokémon episodes about 13.
export function weight(x) {
  if (x.kind !== 'tv') return 1;
  return Math.max(1, Math.sqrt((x.minutes || 0) / 60 / 2));
}

const DARK = new Set(['Horror', 'Thriller', 'Crime', 'War', 'War & Politics', 'Mystery']);
const LIGHT = new Set(['Comedy', 'Family', 'Kids', 'Romance', 'Music']);
const REAL = new Set(['Documentary', 'History', 'War', 'War & Politics', 'Reality', 'truestory']);
const MAKE = new Set(['Science Fiction', 'Sci-Fi & Fantasy', 'Fantasy', 'superhero', 'timetravel', 'monster', 'vampire', 'zombie']);

// Kinds of title: genres from TMDB, sub-genres from a film's keywords, and a
// few made from language and genre together (anime, K-drama, Nordic noir).
// Each has a label, roughly how big a share of an ordinary log it takes (so
// the name picks what stands out rather than Drama for everyone), and the
// word it gives the name (none for kinds that read oddly there).
export const KINDS = {
  Drama: ['Drama', 0.45, 'Drama'], Comedy: ['Comedy', 0.3, 'Comedy'], Action: ['Action', 0.2, 'Action'], 'Action & Adventure': ['Action', 0.2, 'Action'],
  Thriller: ['Thriller', 0.2, 'Thriller'], Adventure: ['Adventure', 0.15, 'Adventure'], Romance: ['Romance', 0.12, 'Romance'], Crime: ['Crime', 0.15, 'Crime'],
  Animation: ['Animation', 0.08, 'Animation'], Horror: ['Horror', 0.08, 'Horror'], 'Science Fiction': ['Sci-fi', 0.08, 'Sci-Fi'], 'Sci-Fi & Fantasy': ['Sci-fi', 0.08, 'Sci-Fi'],
  Fantasy: ['Fantasy', 0.08, 'Fantasy'], Family: ['Family', 0.08, 'Family'], Kids: ['Family', 0.08, 'Family'], Mystery: ['Mystery', 0.08, 'Mystery'],
  Documentary: ['Documentary', 0.04, 'Documentary'], War: ['War', 0.03, 'War'], 'War & Politics': ['War', 0.03, 'War'], History: ['History', 0.04, 'History'],
  Music: ['Music', 0.03, 'Music'], Western: ['Western', 0.02, 'Western'], Reality: ['Reality TV', 0.03, 'Reality TV'],
  anime: ['Anime', 0.04, 'Anime'], kdrama: ['K-drama', 0.03, 'K-Drama'], jdrama: ['J-drama', 0.02, 'J-Drama'], cdrama: ['C-drama', 0.02, 'C-Drama'],
  bollywood: ['Bollywood', 0.02, 'Bollywood'], nordic: ['Nordic noir', 0.02, 'Nordic Noir'], romcom: ['Romcom', 0.05, 'Romcom'],
  superhero: ['Superhero', 0.03, 'Superhero'], zombie: ['Zombie', 0.01, 'Zombie'], timetravel: ['Time travel', 0.015, 'Time-Travel'],
  heist: ['Heist', 0.015, 'Heist'], vampire: ['Vampire', 0.01, 'Vampire'], monster: ['Monster', 0.01, 'Monster'],
  martial: ['Martial arts', 0.015, 'Martial-Arts'], dystopia: ['Dystopia', 0.015, 'Dystopian'], killer: ['Serial killer', 0.015, 'True-Crime'],
  slasher: ['Slasher', 0.01, 'Slasher'], footage: ['Found footage', 0.005, 'Found-Footage'], robot: ['Robots and AI', 0.015, 'Robot'],
  samurai: ['Samurai', 0.005, 'Samurai'], spy: ['Spy', 0.015, 'Spy'], musical: ['Musical', 0.015, 'Musical'], christmas: ['Christmas', 0.02, 'Christmas'],
  manga: ['Based on manga', 0.01, 'Manga'], comic: ['Based on comics', 0.03, null], truestory: ['True stories', 0.05, null], book: ['Based on books', 0.1, null], game: ['Based on games', 0.005, 'Gamer'],
};
const KW = [
  [/superhero/, 'superhero'], [/zombie/, 'zombie'], [/time travel/, 'timetravel'], [/heist/, 'heist'], [/vampire/, 'vampire'],
  [/dinosaur|kaiju|giant monster/, 'monster'], [/martial arts/, 'martial'], [/dystopia/, 'dystopia'], [/serial killer/, 'killer'],
  [/slasher/, 'slasher'], [/found footage/, 'footage'], [/artificial intelligence|robot/, 'robot'], [/samurai/, 'samurai'], [/^spy$/, 'spy'],
  [/musical/, 'musical'], [/christmas/, 'christmas'], [/based on manga/, 'manga'], [/based on comic/, 'comic'], [/based on true story/, 'truestory'],
  [/based on (novel|book)/, 'book'], [/based on video game/, 'game'],
];
const NORDIC = new Set(['no', 'sv', 'da', 'is', 'fi']);

// Which kinds one title belongs to.
export function kindsOf(x) {
  const m = x.snap || {};
  const gs = m.genres || [];
  const lang = m.originalLanguage;
  const out = new Set(gs.filter((g) => KINDS[g]));
  for (const k of m.kw || []) for (const [re, key] of KW) if (re.test(k)) out.add(key);
  if (gs.includes('Animation') && lang === 'ja') out.add('anime');
  if (x.kind === 'tv' && !gs.includes('Animation')) {
    if (lang === 'ko') out.add('kdrama');
    if (lang === 'ja') out.add('jdrama');
    if (lang === 'zh' || lang === 'cn') out.add('cdrama');
  }
  if (lang === 'hi') out.add('bollywood');
  if (NORDIC.has(lang) && (gs.includes('Crime') || gs.includes('Thriller'))) out.add('nordic');
  if (gs.includes('Romance') && gs.includes('Comedy')) out.add('romcom');
  return out;
}

// The weighted picture of a log: shares that the sliders and the name use.
export function profile(r) {
  const list = r.titles || [];
  let all = 0, tv = 0, langW = 0, foreign = 0, yearW = 0, older = 0, dark = 0, light = 0, real = 0, make = 0;
  const langs = new Map(), decades = new Map(), kinds = new Map();
  const add = (map, k, w) => map.set(k, (map.get(k) || 0) + w);
  const shows = [];
  for (const x of list) {
    const w = weight(x), m = x.snap || {};
    all += w;
    if (x.kind === 'tv') { tv += w; shows.push({ key: x.key, title: m.title || 'Unknown', eps: x.eps, w }); }
    if (m.originalLanguage) { langW += w; if (m.originalLanguage !== 'en') foreign += w; add(langs, m.originalLanguage, w); }
    const yr = Number(m.year);
    if (yr) { yearW += w; if (yr < 2000) older += w; add(decades, Math.floor(yr / 10) * 10, w); }
    const ks = kindsOf(x);
    // A kind label can come from two TMDB names (Action, Action & Adventure): count it once.
    const labels = new Set();
    for (const k of ks) { const label = KINDS[k][0]; if (!labels.has(label)) { labels.add(label); add(kinds, k, w); } }
    const has = (set) => [...ks].some((k) => set.has(k));
    const d = has(DARK), l = has(LIGHT), re = has(REAL), mk = has(MAKE);
    if (d && !l) dark += w; else if (l && !d) light += w;
    if (re && !mk) real += w; else if (mk && !re) make += w;
  }
  // Every kind with its share of the log, and how far above an ordinary log it is.
  const merged = new Map();
  for (const [k, w] of kinds) {
    const [label, usual, word] = KINDS[k];
    const cur = merged.get(label) || { key: k, label, usual, word, w: 0 };
    cur.w += w;
    merged.set(label, cur);
  }
  const kindList = [...merged.values()].map((x) => ({ ...x, share: ratio(x.w, all), by: ratio(x.w, all) / x.usual })).sort((a, b) => b.w - a.w);
  // The favourite kind for the name: the one most above its usual share, if it is a real part of the log.
  const enough = (x) => x.share >= 0.06 && x.w >= 2 && x.by >= 1.5;
  const taste = [...kindList].filter((x) => x.word && enough(x)).sort((a, b) => b.by - a.by)[0] || null;
  const standouts = [...kindList].filter((x) => enough(x) && x.by >= 2).sort((a, b) => b.by - a.by).slice(0, 4);
  const sortDesc = (map) => [...map].sort((a, b) => b[1] - a[1]);
  return {
    all, tv, langW, foreign, yearW, older, dark, light, real, make, taste, standouts,
    kinds: kindList,
    genres: kindList.filter((x) => KINDS[x.key] && /^[A-Z]/.test(x.key)).map((x) => x.label),
    langs: sortDesc(langs).map(([k]) => k),
    decade: sortDesc(decades)[0]?.[0] ?? null,
    shows: shows.sort((a, b) => b.w - a.w),
  };
}

// The sliders: 0 means fully the left label, 1 fully the right.
export function traits(r, p = profile(r), finish = null) {
  const t = r.totals;
  const wdEntries = r.byWeekday.reduce((n, x) => n + x.entries, 0);
  const weekend = r.byWeekday[0].entries + r.byWeekday[6].entries;
  const moodW = p.dark + p.light;
  return {
    series: { left: 'Films', right: 'Series', v: ratio(p.tv, p.all) },
    world: { left: 'Close to home', right: 'World cinema', v: ratio(p.foreign, p.langW), none: !p.langW },
    era: { left: 'New releases', right: 'Classics', v: ratio(p.older, p.yearW), none: !p.yearW },
    mood: { left: 'Feel-good', right: 'Dark', v: ratio(p.dark, moodW), none: moodW < 3 },
    fantasy: { left: 'Real life', right: 'Make-believe', v: ratio(p.make, p.real + p.make), none: p.real + p.make < 3 },
    critic: { left: 'Tough critic', right: 'Generous', v: t.avgRating ? clamp((t.avgRating - 4) / 5) : 0.5, none: !t.avgRating },
    finish: { left: 'Sampler', right: 'Finisher', v: finish ? ratio(finish.done, finish.started) : 0.5, none: !finish || finish.started < 3 },
    rewatch: { left: 'Explorer', right: 'Rewatcher', v: Math.min(1, ratio(t.rewatches, t.newMovies + t.rewatches) * 3) },
    weekend: { left: 'Any night', right: 'Weekend watcher', v: wdEntries ? clamp((ratio(weekend, wdEntries) - 2 / 7) / (5 / 7) * 2.5) : 0.5, none: !wdEntries },
  };
}

// "The Old-School Anime Binger": the strongest leaning gives the first word,
// the favourite kind of title the next, and films or series the last.
export function archetype(tr, taste = null) {
  const words = [
    ['world', 0.45, 'Globetrotting', 1], ['world', 0.08, 'Hometown', -1],
    ['era', 0.45, 'Old-School', 1], ['era', 0.08, 'Up-to-Date', -1],
    ['critic', 0.85, 'Big-Hearted', 1], ['critic', 0.4, 'Hard-to-Please', -1],
    ['mood', 0.75, 'Brooding', 1], ['mood', 0.25, 'Sunny', -1],
    ['fantasy', 0.8, 'Dreamy', 1], ['fantasy', 0.2, 'Down-to-Earth', -1],
    ['finish', 0.85, 'Dedicated', 1], ['finish', 0.35, 'Restless', -1],
    ['rewatch', 0.6, 'Comfort-Seeking', 1], ['weekend', 0.75, 'Weekend', 1],
  ];
  let best = null;
  for (const [k, at, word, dir] of words) {
    const x = tr[k];
    if (!x || x.none) continue;
    const by = dir > 0 ? x.v - at : at - x.v;
    if (by >= 0 && (!best || by > best.by)) best = { by, word };
  }
  const s = tr.series.v;
  const kind = taste?.word;
  const noun = s >= 0.6 ? 'Binger' : s <= 0.35 && !['K-Drama', 'J-Drama', 'C-Drama', 'Reality TV'].includes(kind) ? 'Film Buff' : kind ? 'Fan' : 'All-Rounder';
  return ['The', best ? best.word : kind ? '' : 'Curious', kind || '', noun].filter(Boolean).join(' ');
}

const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');

// One plain sentence that says what the card shows.
export function summary(tr, p) {
  const out = [];
  const s = tr.series.v;
  out.push(s >= 0.6 ? 'Mostly series' : s <= 0.35 ? 'Mostly films' : 'A mix of films and series');
  if (!tr.world.none) {
    const foreign = p.langs.filter((k) => k !== 'en').slice(0, 2).map(languageName);
    out.push(tr.world.v >= 0.25 && foreign.length ? `lots in ${and(foreign)}` : 'mostly in English');
  }
  if (!tr.era.none) out.push(tr.era.v >= 0.45 ? 'plenty of classics' : tr.era.v <= 0.1 ? 'mostly recent titles' : '');
  if (!tr.mood.none) out.push(tr.mood.v >= 0.7 ? 'drawn to the dark stuff' : tr.mood.v <= 0.3 ? 'happiest with feel-good picks' : '');
  return `${out.filter(Boolean).join(', ')}.`;
}

const languageName = stats.languageName;

const fmt = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 2) / 2).toLocaleString();

// The periods a card can cover. Year and month count diary entries with a
// date only, like the rest of the stats; all time also counts "seen sometime".
export const PERIODS = { all: 'All time', year: 'This year', month: 'This month' };
const MIN = { all: 5, year: 5, month: 3 };
export function periodKey(which, today = new Date()) {
  const y = String(today.getFullYear());
  return which === 'year' ? y : which === 'month' ? `${y}-${String(today.getMonth() + 1).padStart(2, '0')}` : 'all';
}

export function card(state, which = 'all', today = new Date()) {
  return db.withState(state, () => {
    const r = stats.compute(periodKey(which, today), today);
    const t = r.totals;
    if (t.movies + t.shows < (MIN[which] || 5)) return null;
    const p = profile(r);
    const started = p.shows.filter((x) => x.eps > 0);
    const finish = { started: started.length, done: started.filter((x) => db.showProgress(x.key).finished).length };
    const tr = traits(r, p, finish);
    const big = p.shows.filter((x) => x.w >= 1.5).slice(0, 3);
    return {
      name: archetype(tr, p.taste),
      summary: summary(tr, p),
      // Leave out Animation when it is nearly all anime, so the same titles don't show twice.
      mix: p.kinds.filter((x) => x.share >= 0.03 && !(x.label === 'Animation' && (p.kinds.find((y) => y.label === 'Anime')?.w || 0) >= x.w * 0.8)).slice(0, 8).map((x) => ({ label: x.label, pct: Math.round(x.share * 100) })),
      standouts: p.standouts.map((x) => x.label),
      genres: p.genres.slice(0, 3),
      traits: tr,
      facts: [
        `${t.movies.toLocaleString()} films, ${t.episodes.toLocaleString()} episodes`,
        p.langs[1] ? `Top language after ${languageName(p.langs[0])}: ${languageName(p.langs[1])}` : p.langs[0] ? `Watches mostly in ${languageName(p.langs[0])}` : '',
        p.decade != null ? `Favourite decade: ${p.decade}s` : '',
      ].filter(Boolean),
      weighting: big.map((x) => `${x.title} (${x.eps.toLocaleString()} episodes) counts as ${fmt(x.w)} films`),
    };
  });
}

const memo = {};
let version = 0;
db.onChange(() => { version++; });
const mine = (which = 'all') => {
  const m = memo[which];
  if (!m || m.v !== version || m.day !== new Date().toDateString()) memo[which] = { v: version, day: new Date().toDateString(), c: card(db.getState(), which) };
  return memo[which].c;
};

export function homeLine() {
  const c = mine();
  return c ? c.name : 'What kind of watcher are you?';
}

const cardHtml = (c, who, which) => `<section class="panel persona">
  <p class="muted small">${esc(who)}</p>
  <h2 class="persona-name">${esc(c.name)}</h2>
  ${c.summary ? `<p class="small">${esc(c.summary)}</p>` : ''}
  ${c.mix.length ? `<div class="persona-mix">${c.mix.map((x) => `<span class="chip small">${esc(x.label)} ${x.pct}%</span>`).join('')}</div>` : ''}
  ${c.standouts.length ? `<p class="small">More than most people: ${esc(c.standouts.join(', '))}</p>` : ''}
  <div class="persona-traits">${Object.values(c.traits).map((x) => `<div class="trait"><div class="trait-labels small"><span>${esc(x.left)}</span><span>${esc(x.right)}</span></div>
    <div class="trait-bar${x.none ? ' none' : ''}"><span style="left:${(x.v * 100).toFixed(0)}%"></span></div></div>`).join('')}</div>
  <ul class="persona-facts small muted">${c.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
  <details class="persona-how small muted"><summary>How this is worked out</summary>
    <p>${which === 'all' ? 'Everything ever logged counts, dated or not.' : `Only diary entries with a date ${which === 'year' ? 'this year' : 'this month'} count.`} Each film counts once. A show counts more the more of it has been watched, but each extra hour adds less, so one very long show can't outweigh everything else.</p>
    ${c.weighting.length ? `<ul>${c.weighting.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    <p>The percentages show how much of the log each genre makes up. A title can be in several, so they add up to more than 100. Sub-genres like time travel or martial arts come from film keywords on TMDB. "More than most people" lists the ones that make up a much bigger share than in an ordinary log, and the name uses the one that stands out most.</p>
    <p>Generous or tough comes from the average rating, Rewatcher from films seen more than once, Weekend from diary entries with a date, and Finisher from how many started shows are finished or caught up.</p>
  </details>
</section>`;

// ---- The picture ----------------------------------------------------------------

function wrap(ctx, text, maxW) {
  const out = [];
  let line = '';
  for (const w of String(text).split(' ')) {
    const tryLine = line ? `${line} ${w}` : w;
    if (ctx.measureText(tryLine).width > maxW && line) { out.push(line); line = w; } else line = tryLine;
  }
  if (line) out.push(line);
  return out;
}

export function draw(cards, title = 'Watcher personality') {
  const W = 1080, H = 1620;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, '#1d2340'); g.addColorStop(1, '#3b1f3f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const font = (w, s) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const colW = W / cards.length;
  const big = cards.length === 1;
  cards.forEach(({ c, who }, i) => {
    const x0 = i * colW, pad = big ? 90 : 50, w = colW - pad * 2;
    let y = 140;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9aa1b2'; ctx.font = font(600, 34);
    ctx.fillText(who.toUpperCase(), x0 + pad, y);
    ctx.fillStyle = '#f5b83d'; ctx.font = font(800, big ? 84 : 58);
    for (const l of wrap(ctx, c.name, w)) { y += big ? 100 : 72; ctx.fillText(l, x0 + pad, y); }
    if (c.summary) {
      ctx.fillStyle = '#c9cdd8'; ctx.font = font(500, big ? 34 : 26);
      y += 12;
      for (const l of wrap(ctx, c.summary, w)) { y += big ? 48 : 38; ctx.fillText(l, x0 + pad, y); }
    }
    const mix = (c.mix || []).slice(0, 5).map((x) => `${x.label} ${x.pct}%`).join(' · ');
    if (mix) {
      ctx.fillStyle = '#eceef3'; ctx.font = font(500, big ? 36 : 28);
      y += 10;
      for (const l of wrap(ctx, mix, w)) { y += big ? 52 : 40; ctx.fillText(l, x0 + pad, y); }
    }
    y += 30;
    for (const t of Object.values(c.traits)) {
      y += 64;
      ctx.font = font(500, big ? 32 : 26); ctx.fillStyle = '#9aa1b2';
      ctx.textAlign = 'left'; ctx.fillText(t.left, x0 + pad, y);
      ctx.textAlign = 'right'; ctx.fillText(t.right, x0 + pad + w, y);
      ctx.textAlign = 'left';
      y += 24;
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x0 + pad, y, w, 10);
      if (!t.none) { ctx.fillStyle = '#f5b83d'; ctx.beginPath(); ctx.arc(x0 + pad + t.v * w, y + 5, 16, 0, Math.PI * 2); ctx.fill(); }
    }
    y += 60;
    ctx.fillStyle = '#c9cdd8'; ctx.font = font(500, big ? 34 : 26);
    for (const f of c.facts) for (const l of wrap(ctx, f, w)) { y += big ? 50 : 40; ctx.fillText(l, x0 + pad, y); }
    if (i > 0) { ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x0, 100, 2, H - 260); }
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#9aa1b2'; ctx.font = font(600, 34);
  ctx.fillText(`${title} · Reel Log`, W / 2, H - 70);
  return new Promise((resolve) => { try { cv.toBlob((b) => resolve(b), 'image/png'); } catch { resolve(null); } });
}

async function share(cards, title) {
  const blob = await draw(cards, title);
  if (!blob) { toast("Couldn't make the picture on this device"); return; }
  const file = new File([blob], 'reel-log-personality.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Watcher personality' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Picture saved to your downloads');
}

export function personalityView(view, _, params) {
  let which = PERIODS[params?.get('p')] ? params.get('p') : 'all';
  const render = () => {
    const me = mine(which);
    const theirLog = partner.isOn() && partner.log();
    const them = theirLog ? card(theirLog, which) : null;
    const meName = partner.selfName?.() || 'You';
    const label = PERIODS[which];
    const cards = [me && { c: me, who: partner.isOn() ? meName : 'Your watcher personality' }, them && { c: them, who: partner.name() }].filter(Boolean);
    const need = MIN[which] === 3 ? 'three' : 'five';
    const span = which === 'all' ? '' : which === 'year' ? ' with a date this year' : ' with a date this month';
    app.innerHTML = `<h1>Watcher personality</h1>
      <div class="filter-row" role="group" aria-label="Period">${Object.entries(PERIODS).map(([k, v]) => `<button type="button" class="chip ${k === which ? 'sel' : ''}" data-p="${k}" aria-pressed="${k === which}">${v}</button>`).join('')}</div>
      <p class="muted small lead">${which === 'all' ? `Worked out from everything in ${theirLog ? 'each log' : 'your log'}` : `${label}, from diary entries with a date`}: films or series, old or new, where in the world, which genres, and how you rate.</p>
      ${me ? '' : `<section class="empty-hero"><p>Log at least ${need} films or shows${span} to get this card.</p></section>`}
      <div class="persona-grid">${cards.map((x) => cardHtml(x.c, x.who, which)).join('')}</div>
      ${partner.isOn() && !them ? `<p class="muted small">${esc(partner.name())}'s card shows up once ${esc(partner.name())} has logged ${need} titles${span}.</p>` : ''}
      ${cards.length ? `<div class="row"><button type="button" class="btn primary" id="share">${cards.length > 1 ? 'Share both cards' : 'Share your card'}</button></div>` : ''}`;
    app.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { which = b.dataset.p; history.replaceState(null, '', `#/personality${which === 'all' ? '' : `?p=${which}`}`); render(); }; });
    const b = app.querySelector('#share');
    if (b) b.onclick = () => share(cards, which === 'all' ? 'Watcher personality' : `Watcher personality · ${label}`);
  };
  view.refresh = render;
  view.partner = true;
  render();
}
