// Wrapped (#/wrapped/2026): your year as a swipeable story, one big number
// per slide, for you or for your partner (#/wrapped/2026?who=partner).
// Tap the right side (or swipe left) for the next slide, the left side to go
// back. Every slide can be saved as a picture (1080 x 1920, the size of a phone
// story) to send to friends. Built from the same numbers as Stats.

import * as db from './db.js';
import * as stats from './stats.js';
import * as partner from './partner.js';
import { byCountry } from './worldmap.js';
import { regionName } from './browse.js';
import { app, esc, plural, fmtHours, fmtDate, toast } from './ui.js';
import * as tmdb from './tmdb.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const COLORS = [['#3a2d10', '#14161c'], ['#1d2a44', '#14161c'], ['#3b1d3a', '#14161c'], ['#123528', '#14161c'], ['#3d1f17', '#14161c'], ['#22264a', '#14161c']];

// A year's Wrapped opens on 26 December, when the year is all but done.
export const OPENS = { month: 11, day: 26 };
export function isOpen(year, today = new Date()) {
  const y = Number(year), now = today.getFullYear();
  if (y < now) return true;
  return y === now && today.getMonth() === OPENS.month && today.getDate() >= OPENS.day;
}

// Home card: from 26 December to the end of January, for the year that is ending or just ended.
export function wrappedYear(today = new Date()) {
  if (isOpen(today.getFullYear(), today)) return String(today.getFullYear());
  if (today.getMonth() === 0) return String(today.getFullYear() - 1);
  return '';
}

// The slides for a year, as plain data. Run against any log with db.withState.
export function slides(year, name = '') {
  const r = stats.compute(year);
  const t = r.totals;
  if (!t.entries) return [];
  const s = db.getState();
  const title = (k) => s.movies[k]?.title || 'Unknown';
  const posterOf = (k) => s.movies[k]?.posterPath || '';
  const out = [];
  const you = name ? `${name}'s` : 'Your';
  out.push({ kind: 'intro', big: year, small: `${you} year in film and TV`, sub: 'Tap to start' });
  out.push({ big: fmtHours(t.minutes), unit: 'hours', small: `of films and TV across ${plural(t.activeDays, 'day')}`, sub: t.minutes >= 1440 ? `That's ${(t.minutes / 1440).toFixed(1)} days, back to back.` : '' });
  if (t.movies) out.push({ big: t.movies.toLocaleString(), unit: t.movies === 1 ? 'film' : 'films', small: t.newMovies ? `${t.newMovies} of them new to ${name ? 'them' : 'you'}` : '', sub: t.rewatches ? `and ${plural(t.rewatches, 'rewatch', 'rewatches')}` : '' });
  if (t.episodes) out.push({ big: t.episodes.toLocaleString(), unit: t.episodes === 1 ? 'episode' : 'episodes', small: `of ${plural(t.shows, 'show')}`, sub: r.mostEpisodes[0] ? `Most of all: ${title(r.mostEpisodes[0].key)}, ${plural(r.mostEpisodes[0].eps, 'episode')}` : '', poster: r.mostEpisodes[0] ? posterOf(r.mostEpisodes[0].key) : '' });
  const bm = r.busiestMonth;
  if (bm && bm.movie + bm.tv) out.push({ big: MONTHS[bm.key], small: 'was the biggest month', sub: `${fmtHours(bm.movie + bm.tv)} hours, ${plural(bm.movieCount, 'film')}, ${plural(bm.episodes, 'episode')}` });
  if (r.genres[0]) out.push({ big: r.genres[0].key, small: 'was the top genre', sub: r.genres[1] ? `then ${r.genres[1].key}${r.genres[2] ? ` and ${r.genres[2].key}` : ''}` : '' });
  const lang = r.languages.find((x) => x.key !== 'en');
  if (lang) out.push({ big: lang.label, small: `${plural(lang.titles, 'title')} not in English`, sub: r.languages.filter((x) => x.key !== 'en').length > 1 ? `${r.languages.length} languages in all` : '' });
  const countries = byCountry(s, year);
  if (countries.size) {
    const top = [...countries.entries()].sort((a, b) => b[1].length - a[1].length).filter(([c]) => c !== 'US')[0];
    out.push({ big: String(countries.size), unit: countries.size === 1 ? 'country' : 'countries', small: 'on the world map', sub: top ? `Most from outside the US: ${regionName(top[0])}, ${plural(top[1].length, 'title')}` : '' });
  }
  if (r.streak.best.length > 1) out.push({ big: String(r.streak.best.length), unit: 'days', small: 'longest streak', sub: `${fmtDate(r.streak.best.start)} to ${fmtDate(r.streak.best.end)}` });
  if (r.busiestDay) out.push({ big: fmtHours(r.busiestDay.minutes), unit: 'hours', small: `on ${fmtDate(r.busiestDay.date)}`, sub: 'the biggest single day' });
  if (r.context.cinemaVisits) out.push({ big: String(r.context.cinemaVisits), unit: r.context.cinemaVisits === 1 ? 'cinema trip' : 'cinema trips', small: '', sub: '' });
  const buddy = r.context.people[0];
  if (buddy) out.push({ big: buddy.label, small: `was the movie buddy most often`, sub: `${plural(buddy.titles, 'title')} together` });
  if (r.directors[0] && r.directors[0].titles > 1) out.push({ big: r.directors[0].label, small: 'most watched director', sub: plural(r.directors[0].titles, 'film') });
  if (r.topRated.length) out.push({ kind: 'top', big: 'Top rated', small: '', list: r.topRated.slice(0, 5).map((x) => ({ title: title(x.key), score: x.rating, poster: posterOf(x.key) })) });
  if (t.avgRating) out.push({ big: `${t.avgRating.toFixed(1)}`, unit: '/ 10', small: `average rating over ${plural(t.rated, 'title')}` });
  const g = stats.goalProgress(year);
  if (g?.rows?.length) {
    const done = g.rows.filter((x) => x.reached);
    out.push({ big: `${done.length} of ${g.rows.length}`, small: done.length === g.rows.length ? 'goals reached 🎉' : 'goals reached', sub: g.rows.map((x) => `${x.done.toLocaleString()} of ${x.target.toLocaleString()} ${x.what}`).join(' · ') });
  }
  out.push({ kind: 'outro', big: `${fmtHours(t.minutes)} hours`, small: `${plural(t.movies, 'film')} · ${plural(t.episodes, 'episode')}`, sub: `See you in ${Number(year) + 1}` });
  return out;
}

function slideHtml(sl, i, n, who) {
  const [a, b] = COLORS[i % COLORS.length];
  return `<div class="wr-slide ${sl.kind || ''}" style="background: linear-gradient(170deg, ${a}, ${b})">
    <p class="wr-who">${esc(who)}</p>
    ${sl.kind === 'top' ? `<h2 class="wr-small">Top rated</h2><ol class="wr-top">${sl.list.map((x) => `<li>${x.poster ? `<img src="${esc(tmdb.img(x.poster, 'w154'))}" alt="">` : '<span class="wr-blank"></span>'}<span>${esc(x.title)}</span><b>${x.score}</b></li>`).join('')}</ol>` : `
      ${sl.poster ? `<img class="wr-poster" src="${esc(tmdb.img(sl.poster, 'w342'))}" alt="">` : ''}
      <p class="wr-big">${esc(sl.big)}${sl.unit ? `<span class="wr-unit"> ${esc(sl.unit)}</span>` : ''}</p>
      ${sl.small ? `<p class="wr-small">${esc(sl.small)}</p>` : ''}
      ${sl.sub ? `<p class="wr-sub">${esc(sl.sub)}</p>` : ''}`}
    <p class="wr-foot">Reel Log · ${i + 1} / ${n}</p>
  </div>`;
}

// ---- Saving a slide as a picture ------------------------------------------------

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

function wrapText(ctx, text, maxW) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

// Fit text into a width by shrinking the font, never below min.
function fitFont(ctx, text, weight, size, min, maxW) {
  let s = size;
  do { ctx.font = `${weight} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; s -= 4; } while (ctx.measureText(text).width > maxW && s > min);
  return s + 4;
}

export async function drawSlide(sl, i, n, who) {
  const W = 1080, H = 1920;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const [a, b] = COLORS[i % COLORS.length];
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, a); g.addColorStop(1, b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9aa1b2';
  ctx.font = '600 40px system-ui, sans-serif';
  ctx.fillText(who.toUpperCase(), W / 2, 150);
  let y = 760;
  if (sl.kind === 'top') {
    ctx.fillStyle = '#eceef3'; ctx.font = '800 96px system-ui, sans-serif';
    ctx.fillText('Top rated', W / 2, 330);
    const imgs = await Promise.all(sl.list.map((x) => loadImg(x.poster ? tmdb.img(x.poster, 'w185') : '')));
    sl.list.forEach((x, k) => {
      const top = 430 + k * 270;
      if (imgs[k]) ctx.drawImage(imgs[k], 120, top, 160, 240);
      ctx.textAlign = 'left'; ctx.fillStyle = '#eceef3';
      fitFont(ctx, x.title, 700, 56, 34, 560);
      ctx.fillText(x.title, 320, top + 135);
      ctx.textAlign = 'right'; ctx.fillStyle = '#f5b83d'; ctx.font = '800 72px system-ui, sans-serif';
      ctx.fillText(String(x.score), W - 110, top + 140);
    });
    ctx.textAlign = 'center';
  } else {
    if (sl.poster) {
      const im = await loadImg(tmdb.img(sl.poster, 'w342'));
      if (im) { ctx.drawImage(im, W / 2 - 170, 240, 340, 510); y = 1020; }
    }
    ctx.fillStyle = '#f5b83d';
    const bigSize = fitFont(ctx, sl.big, 800, sl.big.length > 12 ? 150 : 260, 80, W - 140);
    ctx.fillText(sl.big, W / 2, y);
    let yy = y + 30;
    if (sl.unit) { ctx.fillStyle = '#eceef3'; ctx.font = '700 72px system-ui, sans-serif'; yy += 90; ctx.fillText(sl.unit, W / 2, yy); }
    ctx.fillStyle = '#eceef3'; ctx.font = '600 58px system-ui, sans-serif';
    for (const line of wrapText(ctx, sl.small || '', W - 180)) { yy += 84; ctx.fillText(line, W / 2, yy); }
    ctx.fillStyle = '#9aa1b2'; ctx.font = '500 46px system-ui, sans-serif';
    yy += 30;
    for (const line of wrapText(ctx, sl.sub || '', W - 180)) { yy += 66; ctx.fillText(line, W / 2, yy); }
    void bigSize;
  }
  ctx.fillStyle = '#9aa1b2'; ctx.font = '600 38px system-ui, sans-serif';
  ctx.fillText('Reel Log', W / 2, H - 120);
  return new Promise((resolve) => {
    try { cv.toBlob((blob) => resolve(blob), 'image/png'); } catch { resolve(null); }
  });
}

async function saveSlide(sl, i, n, who, year) {
  let blob = await drawSlide(sl, i, n, who);
  if (!blob) {
    // A poster that won't allow copying blocks the picture: draw it without posters.
    blob = await drawSlide({ ...sl, poster: '', list: sl.list?.map((x) => ({ ...x, poster: '' })) }, i, n, who);
  }
  if (!blob) { toast("Couldn't make the picture on this device"); return; }
  const file = new File([blob], `reel-log-${year}-${i + 1}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `${year} in Reel Log` }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Picture saved to your downloads');
}

// ---- The story view --------------------------------------------------------------

export function wrappedView(view, yearArg, params) {
  const year = /^\d{4}$/.test(yearArg || '') ? yearArg : wrappedYear() || String(new Date().getFullYear() - 1);
  if (!isOpen(year)) {
    app.innerHTML = `<h1>${esc(year)} Wrapped</h1><section class="empty-hero"><p>🎁 Your ${esc(year)} Wrapped opens on 26 December, when the year is nearly done. Keep logging!</p><p><a href="#/review/${esc(year)}">See ${esc(year)} so far</a></p></section>`;
    return;
  }
  const forPartner = params?.get('who') === 'partner' && partner.isOn() && partner.log();
  const who = forPartner ? partner.name() : '';
  const list = forPartner ? db.withState(partner.log(), () => slides(year, who)) : slides(year);
  let i = 0;
  const label = forPartner ? `${who}'s ${year}` : `Your ${year}`;
  if (!list.length) {
    app.innerHTML = `<h1>${esc(label)} Wrapped</h1><section class="empty-hero"><p>Nothing logged with a date in ${esc(year)}${forPartner ? ` by ${esc(who)}` : ''} yet. Every watch logged with a date counts.</p><p><a href="#/stats">Back to stats</a></p></section>`;
    return;
  }
  const render = () => {
    app.innerHTML = `<div class="wrapped">
      <div class="wr-bars">${list.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'now' : ''}"></i>`).join('')}</div>
      <div class="wr-stage" id="wrStage" aria-live="polite">${slideHtml(list[i], i, list.length, label)}
        <button type="button" class="wr-tap prev" aria-label="Previous"></button><button type="button" class="wr-tap next" aria-label="Next"></button>
      </div>
      <div class="row center wr-actions">
        <button type="button" class="btn" id="wrPrev" ${i === 0 ? 'disabled' : ''}>Back</button>
        <button type="button" class="btn" id="wrSave">Save picture</button>
        <button type="button" class="btn primary" id="wrNext">${i === list.length - 1 ? 'Start over' : 'Next'}</button>
      </div>
      <p class="center small">${partner.isOn() && partner.log() ? (forPartner ? `<a href="#/wrapped/${year}">See your own ${esc(year)}</a>` : `<a href="#/wrapped/${year}?who=partner">See ${esc(partner.name())}'s ${esc(year)}</a>`) : ''} · <a href="#/review/${year}">${esc(year)} in review</a></p>
    </div>`;
    const go = (d) => { i = (i + d + list.length) % list.length; if (d < 0 && i === list.length - 1) i = 0; render(); };
    app.querySelector('.wr-tap.next').onclick = () => go(1);
    app.querySelector('.wr-tap.prev').onclick = () => { if (i > 0) go(-1); };
    app.querySelector('#wrNext').onclick = () => go(1);
    app.querySelector('#wrPrev').onclick = () => { if (i > 0) go(-1); };
    app.querySelector('#wrSave').onclick = async (e) => { e.target.disabled = true; await saveSlide(list[i], i, list.length, label, year); e.target.disabled = false; };
    const stage = app.querySelector('#wrStage');
    let x0 = null;
    stage.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) { if (dx < 0) go(1); else if (i > 0) go(-1); }
    });
  };
  const key = (e) => {
    if (view.dead) { document.removeEventListener('keydown', key); return; }
    if (e.key === 'ArrowRight') { i = Math.min(list.length - 1, i + 1); render(); }
    if (e.key === 'ArrowLeft') { i = Math.max(0, i - 1); render(); }
  };
  document.addEventListener('keydown', key);
  view.refresh = null;
  render();
}

export function homeCard() {
  const y = wrappedYear();
  if (!y) return '';
  const has = db.getState().watches.some((w) => (w.date || '').startsWith(y));
  if (!has) return '';
  return `<a class="review-link wrapped-link" href="#/wrapped/${y}">🎁 Your ${y} Wrapped is here. Tap through your year</a>`;
}
