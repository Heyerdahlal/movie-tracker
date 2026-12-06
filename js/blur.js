// Blurry poster game (#/blur): a poster from your logs starts heavily blurred
// and sharpens over 15 seconds. Pick the right title of four; the sooner,
// the more points (up to 10 a round, 5 rounds).
//
// The daily round is the same five posters for you and your partner (picked
// from the titles you've both logged, seeded by the date), and each of you
// saves your score in your own log (couple.blur[date]), so you can compare.
// Free play picks new posters every time.

import * as db from './db.js';
import * as partner from './partner.js';
import * as tmdb from './tmdb.js';
import { app, esc } from './ui.js';

const ROUNDS = 5;
const SECONDS = 15;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function seeded(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
const shuffle = (a, rnd) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

// Titles with a poster that someone has logged. For the daily round, both logs
// together, so the posters match on both phones.
export function pool(states) {
  const out = new Map();
  for (const s of states) {
    if (!s) continue;
    const keys = new Set([...(s.watches || []).map((w) => w.movieId), ...Object.entries(s.library || {}).filter(([, e]) => e.seen || e.rating || Object.values(e.eps || {}).some((v) => v.r)).map(([k]) => k)]);
    for (const k of keys) { const m = s.movies?.[k]; if (m?.posterPath && m.title && !out.has(k)) out.set(k, { key: k, title: m.title, year: m.year || '', posterPath: m.posterPath }); }
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function rounds(items, seed) {
  const rnd = seed ? seeded(`blur:${seed}`) : Math.random;
  if (items.length < 4) return [];
  const picks = shuffle(items, rnd).slice(0, ROUNDS);
  return picks.map((it) => {
    const others = shuffle(items.filter((x) => x.key !== it.key && x.title !== it.title), rnd).slice(0, 3);
    return { it, options: shuffle([it, ...others], rnd) };
  });
}

// Points for an answer after t seconds: 10 at once, down to 1 at the end.
export const points = (t) => Math.max(1, Math.round(10 - (9 * Math.min(t, SECONDS)) / SECONDS));

const myScores = () => db.getCouple('blur');
const theirScores = () => (partner.isOn() && partner.log()?.couple?.blur) || {};

export function homeLine() {
  const d = today();
  const mine = myScores()[d], theirs = theirScores()[d];
  if (mine && theirs) return `Today: you ${mine.score}, ${partner.name()} ${theirs.score}`;
  if (mine) return `Today: ${mine.score} points`;
  return theirs ? `${partner.name()} scored ${theirs.score} today. Your turn!` : 'Guess the film from a blurry poster';
}

export function blurView(view, _, params) {
  const both = partner.isOn() && partner.log();
  let mode = params?.get('m') === 'free' ? 'free' : 'daily';
  let game = null; // { list, i, score, answered, started, picked }
  let timer = null;

  const stop = () => { clearInterval(timer); timer = null; };
  const start = () => {
    const items = pool(mode === 'daily' ? [db.getState(), both ? partner.log() : null] : [db.getState()]);
    game = { list: rounds(items, mode === 'daily' ? today() : ''), i: 0, score: 0, answered: null, started: 0 };
    next();
  };
  const next = () => {
    stop();
    game.answered = null;
    game.started = Date.now();
    render();
    timer = setInterval(() => {
      if (view.dead) { stop(); return; }
      const img = app.querySelector('.blur-img');
      const t = (Date.now() - game.started) / 1000;
      if (img) img.style.filter = `blur(${Math.max(0, 28 * (1 - t / SECONDS)).toFixed(1)}px)`;
      const pts = app.querySelector('#blurPts');
      if (pts) pts.textContent = `${points(t)} points if right now`;
      if (t >= SECONDS + 0.5) stop();
    }, 100);
  };

  const scoreboard = () => {
    const mine = myScores(), theirs = theirScores();
    const days = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].sort().reverse().slice(0, 7);
    if (!days.length) return '';
    let wins = 0, losses = 0;
    for (const d of Object.keys(mine)) if (theirs[d]) { if (mine[d].score > theirs[d].score) wins++; else if (mine[d].score < theirs[d].score) losses++; }
    return `<section class="panel"><h2>Daily scores</h2>
      ${both ? `<p class="small">Days won: you <b>${wins}</b>, ${esc(partner.name())} <b>${losses}</b></p>` : ''}
      <table class="compare small"><thead><tr><th></th><th>You</th>${both ? `<th>${esc(partner.name())}</th>` : ''}</tr></thead><tbody>
      ${days.map((d) => `<tr><th scope="row">${d === today() ? 'Today' : esc(d)}</th><td>${mine[d]?.score ?? '–'}</td>${both ? `<td>${theirs[d]?.score ?? '–'}</td>` : ''}</tr>`).join('')}
      </tbody></table></section>`;
  };

  const render = () => {
    const playedToday = myScores()[today()];
    const tabs = `<div class="filter-row" role="group">${[['daily', 'Daily round'], ['free', 'Free play']].map(([k, l]) => `<button type="button" class="chip ${mode === k ? 'sel' : ''}" data-m="${k}">${l}</button>`).join('')}</div>`;
    if (!game) {
      app.innerHTML = `<h1>Blurry poster</h1>${tabs}
        <p class="muted small lead">A poster from ${mode === 'daily' && both ? `your and ${esc(partner.name())}'s logs` : 'your log'} starts blurred and sharpens over ${SECONDS} seconds. Pick the title: the sooner, the more points. ${ROUNDS} rounds.${mode === 'daily' ? (both ? ` The daily round is the same for both of you, and only your first go counts.` : ' Only your first go of the day counts.') : ''}</p>
        ${mode === 'daily' && playedToday ? `<section class="panel center"><p>You scored <b>${playedToday.score}</b> today.${theirScores()[today()] ? ` ${esc(partner.name())}: <b>${theirScores()[today()].score}</b>.` : both ? ` Waiting for ${esc(partner.name())}.` : ''}</p><p class="muted small">A new round tomorrow. Try free play meanwhile.</p></section>` : `<button type="button" class="btn primary" id="go">Start</button>`}
        ${scoreboard()}`;
    } else if (!game.list.length) {
      app.innerHTML = `<h1>Blurry poster</h1>${tabs}<section class="empty-hero"><p>Log a few more titles first. The game needs at least four with posters.</p></section>`;
    } else if (game.i >= game.list.length) {
      const max = game.list.length * 10;
      if (mode === 'daily' && !myScores()[today()]) db.setCouple('blur', today(), { score: game.score, max });
      const theirs = theirScores()[today()];
      app.innerHTML = `<h1>Blurry poster</h1>${tabs}<section class="panel center quiz-end"><p class="quiz-score"><b>${game.score}</b> / ${max}</p>
        ${mode === 'daily' && theirs ? `<p>${esc(partner.name())} scored <b>${theirs.score}</b>. ${game.score > theirs.score ? 'You win today! 🏆' : game.score < theirs.score ? `${esc(partner.name())} wins today.` : "It's a tie!"}</p>` : ''}
        <button type="button" class="btn primary" id="again">${mode === 'daily' ? 'Free play' : 'Play again'}</button></section>${mode === 'daily' ? scoreboard() : ''}`;
    } else {
      const r = game.list[game.i];
      const done = game.answered != null;
      app.innerHTML = `<h1>Blurry poster</h1>
        <p class="muted small">Round ${game.i + 1} of ${game.list.length} · ${game.score} points</p>
        <div class="blur-frame"><img class="blur-img" src="${esc(tmdb.img(r.it.posterPath, 'w342'))}" alt="A blurred poster" style="filter:${done ? 'none' : 'blur(28px)'}"></div>
        <p class="small center" id="blurPts">${done ? '' : '10 points if right now'}</p>
        <div class="quiz-options">${r.options.map((o, k) => `<button type="button" class="quiz-opt ${done ? (o.key === r.it.key ? 'right' : k === game.answered ? 'wrong' : '') : ''}" data-k="${k}" ${done ? 'disabled' : ''}><span>${esc(o.title)}${o.year ? ` <span class="muted">(${esc(o.year)})</span>` : ''}</span></button>`).join('')}</div>
        ${done ? `<p class="center small">${r.options[game.answered]?.key === r.it.key ? `✓ +${game.last} points` : `✗ It was ${esc(r.it.title)}`}</p><div class="row center"><button type="button" class="btn primary" id="nextR">${game.i + 1 < game.list.length ? 'Next poster' : 'See your score'}</button></div>` : ''}`;
    }
    app.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { stop(); mode = b.dataset.m; game = null; history.replaceState(null, '', mode === 'free' ? '#/blur?m=free' : '#/blur'); render(); }));
    const go = app.querySelector('#go'); if (go) go.onclick = start;
    const again = app.querySelector('#again'); if (again) again.onclick = () => { mode = 'free'; history.replaceState(null, '', '#/blur?m=free'); start(); };
    const nr = app.querySelector('#nextR'); if (nr) nr.onclick = () => { game.i++; if (game.i < game.list.length) next(); else render(); };
    app.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => {
      if (game.answered != null) return;
      stop();
      const r = game.list[game.i];
      game.answered = Number(b.dataset.k);
      game.last = r.options[game.answered].key === r.it.key ? points((Date.now() - game.started) / 1000) : 0;
      game.score += game.last;
      render();
    }));
  };
  view.refresh = null;
  render();
}
