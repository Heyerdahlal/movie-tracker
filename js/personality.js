// Watcher personality (#/personality): a card that sums up how you watch,
// worked out from your whole log. A name like "The Globetrotting Binger",
// your favourite genres, and six sliders (films or series, old or new, ...).
// With shared viewing, your partner's card sits next to yours, and both can be
// saved as one picture to share.

import * as db from './db.js';
import * as stats from './stats.js';
import * as partner from './partner.js';
import { app, esc, toast } from './ui.js';

const ratio = (a, b) => (b ? a / b : 0);

// The six sliders: 0 means fully the left label, 1 fully the right.
export function traits(r) {
  const t = r.totals;
  const langTitles = r.languages.reduce((n, x) => n + x.titles, 0);
  const english = r.languages.find((x) => x.key === 'en')?.titles || 0;
  const decTitles = r.decades.reduce((n, x) => n + x.titles, 0);
  const older = r.decades.filter((x) => x.key < 2000).reduce((n, x) => n + x.titles, 0);
  const wdEntries = r.byWeekday.reduce((n, x) => n + x.entries, 0);
  const weekend = r.byWeekday[0].entries + r.byWeekday[6].entries;
  return {
    series: { left: 'Films', right: 'Series', v: ratio(t.tvMinutes, t.minutes) },
    world: { left: 'Close to home', right: 'World cinema', v: ratio(langTitles - english, langTitles) },
    era: { left: 'New releases', right: 'Classics', v: ratio(older, decTitles) },
    critic: { left: 'Tough critic', right: 'Generous', v: t.avgRating ? Math.min(1, Math.max(0, (t.avgRating - 4) / 5)) : 0.5, none: !t.avgRating },
    rewatch: { left: 'Explorer', right: 'Rewatcher', v: Math.min(1, ratio(t.rewatches, t.newMovies + t.rewatches) * 3) },
    weekend: { left: 'Any night', right: 'Weekend watcher', v: wdEntries ? Math.min(1, Math.max(0, (ratio(weekend, wdEntries) - 2 / 7) / (5 / 7) * 2.5)) : 0.5, none: !wdEntries },
  };
}

// "The Globetrotting Binger": the strongest leaning gives the first word,
// films or series the second.
export function archetype(tr) {
  const words = [
    ['world', 0.45, 'Globetrotting', 1], ['world', 0.08, 'Hometown', -1],
    ['era', 0.45, 'Old-School', 1], ['era', 0.08, 'Up-to-Date', -1],
    ['critic', 0.85, 'Big-Hearted', 1], ['critic', 0.4, 'Hard-to-Please', -1],
    ['rewatch', 0.6, 'Comfort-Seeking', 1], ['weekend', 0.75, 'Weekend', 1],
  ];
  let best = null;
  for (const [k, at, word, dir] of words) {
    const x = tr[k];
    if (x.none) continue;
    const by = dir > 0 ? x.v - at : at - x.v;
    if (by >= 0 && (!best || by > best.by)) best = { by, word };
  }
  const s = tr.series.v;
  const noun = s >= 0.6 ? 'Binger' : s <= 0.35 ? 'Film Buff' : 'All-Rounder';
  return `The ${best ? best.word : 'Curious'} ${noun}`;
}

export function card(state) {
  const r = db.withState(state, () => stats.compute('all'));
  const t = r.totals;
  if (t.movies + t.shows < 5) return null;
  const tr = traits(r);
  return {
    name: archetype(tr),
    genres: r.genres.slice(0, 3).map((g) => String(g.label || g.key)),
    traits: tr,
    facts: [
      `${t.movies.toLocaleString()} films, ${t.episodes.toLocaleString()} episodes`,
      r.languages[1] ? `Top language after ${r.languages[0].label}: ${r.languages[1].label}` : r.languages[0] ? `Watches mostly in ${r.languages[0].label}` : '',
      r.decades.length ? `Favourite decade: ${[...r.decades].sort((a, b) => b.titles - a.titles)[0].label}` : '',
    ].filter(Boolean),
  };
}

let memo = null, version = 0;
db.onChange(() => { version++; });
const mine = () => {
  if (!memo || memo.v !== version) memo = { v: version, c: card(db.getState()) };
  return memo.c;
};

export function homeLine() {
  const c = mine();
  return c ? c.name : 'What kind of watcher are you?';
}

const cardHtml = (c, who) => `<section class="panel persona">
  <p class="muted small">${esc(who)}</p>
  <h2 class="persona-name">${esc(c.name)}</h2>
  ${c.genres.length ? `<p class="small">Loves ${esc(c.genres.join(', '))}</p>` : ''}
  <div class="persona-traits">${Object.values(c.traits).map((x) => `<div class="trait"><div class="trait-labels small"><span>${esc(x.left)}</span><span>${esc(x.right)}</span></div>
    <div class="trait-bar${x.none ? ' none' : ''}"><span style="left:${(x.v * 100).toFixed(0)}%"></span></div></div>`).join('')}</div>
  <ul class="persona-facts small muted">${c.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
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

export function draw(cards) {
  const W = 1080, H = 1350;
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
    if (c.genres.length) {
      ctx.fillStyle = '#eceef3'; ctx.font = font(500, big ? 40 : 32);
      for (const l of wrap(ctx, `Loves ${c.genres.join(', ')}`, w)) { y += big ? 56 : 44; ctx.fillText(l, x0 + pad, y); }
    }
    y += 50;
    for (const t of Object.values(c.traits)) {
      y += 70;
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
  ctx.fillText('Watcher personality · Reel Log', W / 2, H - 70);
  return new Promise((resolve) => { try { cv.toBlob((b) => resolve(b), 'image/png'); } catch { resolve(null); } });
}

async function share(cards) {
  const blob = await draw(cards);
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

export function personalityView(view) {
  const render = () => {
    const me = mine();
    const theirLog = partner.isOn() && partner.log();
    const them = theirLog ? card(theirLog) : null;
    const meName = partner.selfName?.() || 'You';
    const cards = [me && { c: me, who: partner.isOn() ? meName : 'Your watcher personality' }, them && { c: them, who: partner.name() }].filter(Boolean);
    app.innerHTML = `<h1>Watcher personality</h1>
      <p class="muted small lead">Worked out from everything in ${theirLog ? 'each log' : 'your log'}: films or series, old or new, where in the world, and how you rate.</p>
      ${me ? '' : `<section class="empty-hero"><p>Log at least five films or shows to get your card.</p></section>`}
      <div class="persona-grid">${cards.map((x) => cardHtml(x.c, x.who)).join('')}</div>
      ${partner.isOn() && !them ? `<p class="muted small">${esc(partner.name())}'s card shows up once ${esc(partner.name())} has logged five titles.</p>` : ''}
      ${cards.length ? `<div class="row"><button type="button" class="btn primary" id="share">${cards.length > 1 ? 'Share both cards' : 'Share your card'}</button></div>` : ''}`;
    const b = app.querySelector('#share');
    if (b) b.onclick = () => share(cards);
  };
  view.refresh = render;
  view.partner = true;
  render();
}
