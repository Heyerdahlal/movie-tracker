// Guess the film (#/quiz): a quick ten-question quiz made from your own log
// and, with shared viewing, your partner's. Questions like "Which of these did
// Anne rate highest?" or "Which did you watch first?". Your best score is
// kept on this device.

import * as db from './db.js';
import * as partner from './partner.js';
import { app, esc, poster, fmtDate } from './ui.js';

const BEST = 'quizBest';
const shuffle = (a, rnd = Math.random) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const pick = (a, n, rnd) => shuffle(a, rnd).slice(0, n);

// Facts about one log: rated titles, seen titles, diary.
function facts(state) {
  const s = { movies: {}, library: {}, watches: [], ...state };
  const has = (k) => !!s.movies[k]?.title;
  const rated = Object.entries(s.library).filter(([k, e]) => e.rating && has(k)).map(([k, e]) => ({ key: k, score: db.score(e.rating) }));
  const seen = new Set();
  for (const w of s.watches) if (has(w.movieId)) seen.add(w.movieId);
  for (const [k, e] of Object.entries(s.library)) if (has(k) && (e.seen || Object.values(e.eps || {}).some((v) => v.r))) seen.add(k);
  const first = new Map();
  for (const w of s.watches) if (has(w.movieId) && w.date && (!first.has(w.movieId) || w.date < first.get(w.movieId))) first.set(w.movieId, w.date);
  const wl = Object.entries(s.library).filter(([k, e]) => e.watchlist && has(k)).map(([k]) => k);
  return { s, rated, seen, first, wl };
}

// Every question is { q, options: [{ key?, label }], answer: index, explain }.
export function questions(mine, theirs = null, name = 'Partner', rnd = Math.random) {
  const out = [];
  const title = (k) => mine.s.movies[k]?.title || theirs?.s.movies[k]?.title || 'Unknown';
  const posterOf = (k) => mine.s.movies[k]?.posterPath || theirs?.s.movies[k]?.posterPath || '';
  const opt = (k) => ({ key: k, label: title(k), poster: posterOf(k) });
  const highest = (f, who, whose) => {
    for (let t = 0; t < 4; t++) {
      const four = pick(f.rated, 4, rnd);
      if (four.length < 4) return;
      const top = Math.max(...four.map((x) => x.score));
      if (four.filter((x) => x.score === top).length !== 1) continue;
      const i = four.findIndex((x) => x.score === top);
      out.push({ q: `Which of these did ${who} rate highest?`, options: four.map((x) => opt(x.key)), answer: i, explain: four.map((x) => `${title(x.key)} ${x.score}`).join(' · '), whose });
      return;
    }
  };
  const firstWatched = (f, who) => {
    const dated = [...f.first.entries()];
    for (let t = 0; t < 4; t++) {
      const four = pick(dated, 4, rnd);
      if (four.length < 4) return;
      const min = four.reduce((a, b) => (b[1] < a[1] ? b : a));
      if (four.filter((x) => x[1] === min[1]).length !== 1) continue;
      out.push({ q: `Which did ${who} watch first?`, options: four.map(([k]) => opt(k)), answer: four.indexOf(min), explain: four.map(([k, d]) => `${title(k)}: ${fmtDate(d)}`).join(' · ') });
      return;
    }
  };
  const notSeen = (f, who) => {
    if (f.wl.length < 1 || f.seen.size < 3) return;
    const odd = pick(f.wl, 1, rnd)[0];
    const three = pick([...f.seen], 3, rnd);
    const opts = shuffle([odd, ...three], rnd);
    out.push({ q: `Which of these ${who === 'you' ? 'have you' : `has ${who}`} not seen yet?`, options: opts.map(opt), answer: opts.indexOf(odd), explain: `${title(odd)} is on the watchlist.` });
  };
  for (let i = 0; i < 3; i++) highest(mine, 'you');
  for (let i = 0; i < 2; i++) firstWatched(mine, 'you');
  notSeen(mine, 'you');
  if (theirs) {
    for (let i = 0; i < 3; i++) highest(theirs, name);
    for (let i = 0; i < 2; i++) firstWatched(theirs, name);
    notSeen(theirs, name);
    // Who rated it higher?
    const both = mine.rated.filter((x) => theirs.rated.some((y) => y.key === x.key));
    for (const x of pick(both, 3, rnd)) {
      const y = theirs.rated.find((r) => r.key === x.key);
      out.push({ q: `Who rated ${title(x.key)} higher?`, options: [{ label: 'You' }, { label: name }, { label: 'Exactly the same' }], answer: x.score > y.score ? 0 : x.score < y.score ? 1 : 2, explain: `You ${x.score}, ${name} ${y.score}`, poster: posterOf(x.key) });
    }
    // Which of these has the partner seen?
    const onlyMine = [...mine.seen].filter((k) => !theirs.seen.has(k));
    const theirsSeen = [...theirs.seen].filter((k) => mine.s.movies[k]?.title || theirs.s.movies[k]?.title);
    if (onlyMine.length >= 3 && theirsSeen.length) {
      const yes = pick(theirsSeen, 1, rnd)[0];
      const opts = shuffle([yes, ...pick(onlyMine.filter((k) => k !== yes), 3, rnd)], rnd);
      out.push({ q: `Which of these has ${name} seen?`, options: opts.map(opt), answer: opts.indexOf(yes), explain: `${name} has seen ${title(yes)}.` });
    }
  }
  return shuffle(out, rnd).slice(0, 10);
}

export function quizView(view) {
  const theirs = partner.isOn() && partner.log() ? facts(partner.log()) : null;
  let qs = [], i = 0, score = 0, answered = null;
  const best = () => { try { return Number(localStorage.getItem(BEST) || 0); } catch { return 0; } };
  const start = () => { qs = questions(facts(db.getState()), theirs, partner.name()); i = 0; score = 0; answered = null; render(); };
  const render = () => {
    if (!qs.length) {
      app.innerHTML = `<h1>Guess the film</h1><section class="empty-hero"><p>Rate and log a few more titles and the quiz has something to ask you about.</p></section>`;
      return;
    }
    if (i >= qs.length) {
      const b = Math.max(best(), score);
      try { localStorage.setItem(BEST, String(b)); } catch {}
      app.innerHTML = `<h1>Guess the film</h1><section class="panel center quiz-end"><p class="quiz-score"><b>${score}</b> / ${qs.length}</p>
        <p>${score === qs.length ? 'Perfect! You know your logs inside out. 🏆' : score >= qs.length * 0.7 ? 'Great memory!' : score >= qs.length * 0.4 ? 'Not bad at all.' : 'Time to look through the diary again. 😄'}</p>
        <p class="muted small">Best on this device: ${b} / ${qs.length}</p>
        <button type="button" class="btn primary" id="again">Play again</button></section>`;
      app.querySelector('#again').onclick = start;
      return;
    }
    const q = qs[i];
    app.innerHTML = `<h1>Guess the film</h1>
      <p class="muted small">Question ${i + 1} of ${qs.length} · ${score} right${theirs ? '' : ' · connect with your partner in Settings for questions about them too'}</p>
      <section class="panel quiz">
        ${q.poster ? poster(q.poster, '', 'w185', 'poster quiz-poster') : ''}
        <h2>${esc(q.q)}</h2>
        <div class="quiz-options ${q.options.some((o) => o.key) ? 'with-posters' : ''}">${q.options.map((o, k) => `<button type="button" class="quiz-opt ${answered != null ? (k === q.answer ? 'right' : k === answered ? 'wrong' : '') : ''}" data-k="${k}" ${answered != null ? 'disabled' : ''}>${o.key ? poster(o.poster, o.label, 'w185') : ''}<span>${esc(o.label)}</span></button>`).join('')}</div>
        ${answered != null ? `<p class="small">${answered === q.answer ? '✓ Right!' : '✗ Not quite.'} ${esc(q.explain)}</p><button type="button" class="btn primary" id="next">${i + 1 < qs.length ? 'Next question' : 'See your score'}</button>` : ''}
      </section>`;
    app.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { answered = Number(b.dataset.k); if (answered === q.answer) score++; render(); }));
    const n = app.querySelector('#next');
    if (n) n.onclick = () => { i++; answered = null; render(); };
  };
  view.refresh = null;
  start();
}
