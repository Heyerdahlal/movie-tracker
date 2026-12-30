// Wrapped (#/wrapped/2027): your year as a swipeable story, for you or for your
// partner (#/wrapped/2027?who=partner). Every slide has its own picture and
// colours. Tap the right side (or swipe left) for the next slide, the left side
// to go back. Every slide can be saved as a picture (1080 x 1920, the size of a
// phone story). The numbers come from stats.js and year-stats.js; a slide with
// too little behind it is left out.

import * as db from './db.js';
import * as stats from './stats.js';
import * as partner from './partner.js';
import * as ys from './year-stats.js';
import { profile, traits, archetype, summary } from './personality.js';
import { byCountry } from './worldmap.js';
import { VIEW, SHAPES, DOTS } from './world-shapes.js';
import { regionName } from './browse.js';
import { app, esc, plural, fmtHours, fmtScore, toast, parseDate } from './ui.js';
import * as tmdb from './tmdb.js';
import { W, H, M, T, P, head, rect, polar, poster, face, bars, wrapSvg, widthOf, lines, fontsReady, toPng, n } from './wrapped-draw.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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

// The slides for a year: { kind, label, draw(photos) }. label says in words what
// the picture shows. people lists who needs a photo looked up. Works on any log
// with db.withState, and holds on to that log, so drawing can happen later.
export function slides(year, name = '') {
  const y = ys.compute(year);
  const { r } = y, t = r.totals;
  if (!t.entries) return [];
  const s = db.getState();
  const mv = (k) => s.movies[k] || { title: 'Unknown' };
  const title = (k) => mv(k).title || 'Unknown';
  const Your = name ? `${name}'s` : 'Your', your = name ? `${name}'s` : 'your', you = name || 'you', You = name || 'You';
  const who = `${Your} ${year}`;
  const shortDate = (d) => parseDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const hours = (min) => `${fmtHours(min)}${min >= 60 ? ' h' : ''}`;
  const out = [];
  const add = (kind, bg, label, draw, { ink = '#fff', people = [] } = {}) => out.push({ kind, label, people, draw: (photos = {}) => wrapSvg(draw(photos), bg, who, { ink, label }) });
  // Equal ratings: your marked favourites first.
  const topRated = [...r.topRated].sort((a, b) => b.rating - a.rating || !!s.library[b.key]?.fav - !!s.library[a.key]?.fav || b.plays - a.plays);
  const film = topRated[0];

  // 1. The opening: this year's own posters.
  const wall = [...new Set([...r.titles].sort((a, b) => (b.rating || 0) - (a.rating || 0)).map((x) => x.key))].filter((k) => mv(k).posterPath).slice(0, 48);
  add('intro', '#0c0d12', `${who} in film and TV`, () => {
    let g = '';
    if (wall.length) for (let row = 0, i = 0; row < 8; row++) for (let col = 0; col < 6; col++, i++) g += poster(mv(wall[(i + row * 2) % wall.length]), col * 92 - 90, row * 134 - 160, 86, 128);
    return `<g transform="rotate(-9 180 320)">${g}</g>${rect(0, 0, W, H, '#0c0d12', 'opacity=".62"')}
      <g class="an">${T(W / 2, 372, year, { f: 'A', s: 158, a: 'middle', max: 320 })}</g>
      <g class="an" style="--d:250ms">${T(W / 2, 414, name ? `Everything ${name} watched` : 'Everything you watched', { f: 'B', s: 20, a: 'middle', max: 300 })}</g>`;
  });

  // 2. Hours, as a ring of days.
  const bm = r.busiestMonth;
  const third = (a) => r.byMonth.slice(a, a + 4).reduce((q, m) => q + m.movie + m.tv, 0);
  const thirds = [third(0), third(4), third(8)];
  const when = ['a loud start', 'a loud summer', 'a loud ending'][thirds.indexOf(Math.max(...thirds))];
  const last = Math.max(1, ...y.days);
  add('ring', '#3a1fa8', `${hours(t.minutes)} of films and TV. ${MONTHS[bm.key]} was the biggest month.`, () => {
    const cy = 340, len = y.days.length;
    const ring = y.days.map((min, d) => {
      if (!min) return '';
      const at = (d + 0.5) / len, [x1, y1] = polar(180, cy, 80, at), [x2, y2] = polar(180, cy, 80 + 4 + 66 * Math.sqrt(min / last), at);
      const big = r.busiestDay && ys.dayOfYear(r.busiestDay.date) === d, inBig = d >= ys.dayOfYear(`${year}-${String(bm.key + 1).padStart(2, '0')}-01`) && (bm.key === 11 || d < ys.dayOfYear(`${year}-${String(bm.key + 2).padStart(2, '0')}-01`));
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${big ? '#ff7a59' : inBig ? '#ffc531' : '#f6efe2'}" stroke-width="${big ? 2.6 : 1.3}"/>`;
    }).join('');
    const names = MONTHS.map((m, i) => { const [x, yy] = polar(180, cy, 67, (i + 0.5) / 12); return T(x, yy + 4, m[0], { f: 'B', s: 11, a: 'middle', fill: '#c9b8ff' }); }).join('');
    return `${head(`${Your} year had`, when, '#fff', '#ffc531')}<g class="spin">${ring}</g>${names}
      ${T(180, cy + 8, fmtHours(t.minutes), { f: 'A', s: 40, a: 'middle', max: 104 })}${T(180, cy + 28, t.minutes >= 60 ? 'hours' : 'minutes', { f: 'B', s: 13, a: 'middle', fill: '#c9b8ff' })}
      <g class="an" style="--d:500ms">${T(M, 540, `${MONTHS[bm.key]} was the biggest month: ${hours(bm.movie + bm.tv)}`, { f: 'B', s: 17, fill: '#ffc531', max: 304 })}
      ${r.busiestDay ? T(M, 566, `Biggest day: ${shortDate(r.busiestDay.date)}, ${hours(r.busiestDay.minutes)}`, { f: 'B', s: 17, fill: '#ff9a80', max: 304 }) : ''}
      ${T(M, 592, `Each line is one day. ${plural(t.activeDays, 'day')} had something on.`, { s: 15, max: 304 })}</g>`;
  });

  // 3. Titles finished: one tile for each.
  const seasons = y.finished.filter((x) => x.season).length, filmsDone = y.finished.length - seasons;
  if (y.finished.length) {
    const goal = stats.goalProgress(year)?.rows || [];
    add('finished', '#0f6e5c', `${plural(y.finished.length, 'title')} finished: ${plural(filmsDone, 'film')} and ${plural(seasons, 'season')}.`, () => {
      const list = [...y.finished].sort((a, b) => a.date.localeCompare(b.date));
      const area = 304 * 210, side = Math.min(40, Math.floor(Math.sqrt(area / list.length))), cols = Math.floor(304 / side);
      const dots = list.map((x, i) => rect(M + (i % cols) * side + 1, 268 + Math.floor(i / cols) * side + 1, side - 2, side - 2, x.season ? '#ff8f6b' : '#fff2c9', `rx="${n(side / 8)}"`)).join('');
      return `<g class="an">${T(M, 178, y.finished.length.toLocaleString(), { f: 'A', s: 120, fill: '#fff2c9', max: 304 })}</g>
        <g class="an" style="--d:150ms">${T(M, 224, `${y.finished.length === 1 ? 'title' : 'titles'} finished`, { f: 'A', s: 34 })}</g>
        <g class="an" style="--d:300ms">${dots}</g>
        ${rect(M, 512, 14, 14, '#fff2c9', 'rx="2"')}${T(M + 22, 525, `${plural(filmsDone, 'film')}`, { f: 'B', s: 17 })}${rect(M + 152, 512, 14, 14, '#ff8f6b', 'rx="2"')}${T(M + 174, 525, plural(seasons, 'season'), { f: 'B', s: 17 })}
        ${goal.slice(0, 2).map((g, i) => T(M, 562 + i * 25, `Goal: ${g.done.toLocaleString()} of ${g.target.toLocaleString()} ${g.what}${g.reached ? ', reached!' : ''}`, { f: 'B', s: 16, fill: g.reached ? '#fff2c9' : '#fff', max: 304 })).join('')}`;
    });
  }

  // 4. Milestones on the way.
  if (y.milestones.length > 2) {
    const all = y.milestones;
    const pick = all.length <= 6 ? all : [all[0], ...all.slice(-5)];
    add('milestones', '#f3e9d8', `Milestones: ${pick.map((m) => `number ${m.n} was ${title(m.key)}`).join(', ')}.`, () => `${head('The ones that', 'made the count', '#22150c', '#c4213a')}
      ${pick.map((m, i) => { const x = M + (i % 2) * 156, yy = 178 + Math.floor(i / 2) * 146; return `<g class="an" style="--d:${150 + i * 110}ms">${poster(mv(m.key), x, yy, 84, 126)}${T(x + 92, yy + 40, m.n === 1 ? '1st' : String(m.n), { f: 'A', s: 32, fill: '#c4213a', max: 56 })}${P(x + 92, yy + 62, shortDate(m.date), { s: 13, fill: '#22150c', max: 58 })}</g>`; }).join('')}`, { ink: '#22150c' });
  }

  // 5. Week by week.
  const weeksOn = y.weeks.filter((w) => w.minutes).length;
  if (weeksOn >= 4) {
    const top = [...y.weeks].sort((a, b) => b.minutes - a.minutes)[0];
    const from = new Date(Number(year), 0, 1 + (top.n - 1) * 7);
    const avg = t.minutes / weeksOn;
    add('weeks', '#ff6b4a', `Week by week. The biggest week had ${hours(top.minutes)}.`, () => {
      const bw = 304 / 52, base = 470;
      return `${head('Week by week', '', '#2b0f08')}
        ${y.weeks.map((w, i) => rect(M + i * bw, base - (280 * w.minutes) / top.minutes, bw - 1.2, (280 * w.minutes) / top.minutes, w.n === top.n ? '#fff' : '#2b0f08', `class="gy" style="--d:${i * 14}ms"`)).join('')}
        ${rect(M, base + 2, 304, 2, '#2b0f08')}${['Jan', 'Apr', 'Jul', 'Oct'].map((m, i) => T(M + i * 76, base + 22, m, { f: 'B', s: 13, fill: '#2b0f08' })).join('')}
        ${T(M, 530, `The white one: ${hours(top.minutes)}`, { f: 'A', s: 28, fill: '#fff', max: 304 })}
        ${T(M, 556, `in the week from ${from.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, { f: 'B', s: 17, fill: '#2b0f08', max: 304 })}
        ${T(M, 584, `${hours(avg)} in a normal week${r.streak.best.length > 1 ? `, ${r.streak.best.length} days in a row at best` : ''}`, { s: 15, fill: '#2b0f08', max: 304 })}`;
    }, { ink: '#2b0f08' });
  }

  // 6. The hours of the day, or the days of the week until enough times are saved.
  const c = y.clock;
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  if (c.entries >= 10) {
    const max = Math.max(...c.hours);
    const near = (h, p) => p != null && Math.min(Math.abs(h - p), 24 - Math.abs(h - p)) <= 1;
    add('clock', '#0b1f3f', `${You} watched most around ${hh(c.peak)}.`, () => `${head(c.second != null ? 'Two prime times' : 'Prime time', c.second != null ? '' : `is ${hh(c.peak)}`, '#fff', '#ff7a59')}
      ${c.hours.map((v, i) => { const r1 = 46, r2 = 50 + 104 * (v / max), a = (i + 0.06) / 24, b = (i + 0.94) / 24, p = [polar(180, 332, r1, a), polar(180, 332, r2, a), polar(180, 332, r2, b), polar(180, 332, r1, b)]; return `<path class="an" style="--d:${i * 25}ms" d="M${p[0]}L${p[1]}A${n(r2)} ${n(r2)} 0 0 1 ${p[2]}L${p[3]}A${r1} ${r1} 0 0 0 ${p[0]}Z" fill="${near(i, c.peak) ? '#ff7a59' : near(i, c.second) ? '#ffc531' : '#5b7bb8'}"/>`; }).join('')}
      ${[0, 6, 12, 18].map((h) => { const [x, yy] = polar(180, 332, 31, h / 24); return T(x, yy + 4, String(h).padStart(2, '0'), { f: 'B', s: 12, a: 'middle', fill: '#9db4dc' }); }).join('')}
      ${T(M, 532, `Around ${hh(c.peak)}, the usual slot`, { f: 'B', s: 18, fill: '#ff7a59', max: 304 })}
      ${c.second != null ? T(M, 558, `Around ${hh(c.second)}, the other one`, { f: 'B', s: 18, fill: '#ffc531', max: 304 }) : ''}
      ${T(M, c.second != null ? 584 : 558, c.late ? `${plural(c.late, 'watch', 'watches')} ended between midnight and 05:00` : 'Nothing ended after midnight', { s: 15, max: 304 })}`);
  } else if (t.activeDays >= 7) {
    const wd = [1, 2, 3, 4, 5, 6, 0].map((i) => r.byWeekday[i]), max = Math.max(...wd.map((d) => d.minutes)), top = wd.find((d) => d.minutes === max);
    add('weekday', '#0b1f3f', `${WEEKDAYS[top.key]} was the biggest day of the week.`, () => `${head(`${WEEKDAYS[top.key]} is`, name ? 'film day' : 'your day', '#fff', '#ffc531')}
      ${wd.map((d, i) => { const h = Math.max(4, (260 * d.minutes) / max); return `${rect(M + i * 44, 490 - h, 38, h, d === top ? '#ffc531' : '#5b7bb8', `rx="4" class="gy" style="--d:${i * 70}ms"`)}${T(M + i * 44 + 19, 512, WEEKDAYS[d.key].slice(0, 2), { f: 'B', s: 14, a: 'middle', fill: '#9db4dc' })}`; }).join('')}
      ${T(M, 562, `${hours(top.minutes)} on ${WEEKDAYS[top.key]}s in all`, { f: 'B', s: 18, max: 304 })}`);
  }

  // 7. Genres, and the themes inside them.
  const genres = y.group('genres');
  if (genres.most[0]) {
    const rows = genres.most.slice(0, 5);
    add('genres', '#8c1c4b', `Top genre: ${rows[0].label}.`, () => `${head(`${Your} taste is`, rows[0].label, '#fff', '#ffb3cf')}
      ${bars(rows.map((g) => ({ label: g.label, v: g.titles, text: String(g.titles) })), M, 200, 304, { step: 54, h: 20, fill: '#ffb3cf' })}
      ${y.themes.length ? `<g class="an" style="--d:700ms">${T(M, 496, 'With a soft spot for', { f: 'B', s: 15, fill: '#ffb3cf' })}${P(M, 526, y.themes.slice(0, 4).map((x) => x.label).join(', '), { f: 'A', s: 24, lh: 1.25, max: 304 })}</g>` : ''}`);
  }

  // 8. The faces: most watched actors on a podium.
  const cast = y.group('actors').most.filter((a) => a.titles > 1).slice(0, 3);
  const isId = (k) => /^\d+$/.test(String(k));
  if (cast.length === 3) {
    add('faces', '#ffb300', `Most watched actors: ${cast.map((a) => `${a.label}, ${a.titles} titles`).join('; ')}.`, (photos) => {
      const spot = [[180, 58, 278, '#20140a'], [74, 44, 366, '#d8432b'], [286, 44, 414, '#17807a']];
      return `${head('The faces of', who.replace(/^Your/, 'your'), '#20140a')}
        ${[1, 0, 2].map((i, k) => { const a = cast[i], [cx, rad, topY, col] = spot[i], block = topY + rad + 10; return `<g class="an" style="--d:${150 + k * 180}ms">${rect(cx - 52, block, 104, H - block, col)}${face(a.label, photos[a.key], cx, topY, rad)}${T(cx, block + (i ? 46 : 62), String(a.titles), { f: 'A', s: i ? 42 : 58, a: 'middle' })}${P(cx, block + (i ? 68 : 86), a.label, { f: 'B', s: 14, lh: 1.2, a: 'middle', max: 92 })}</g>`; }).join('')}`;
    }, { ink: '#20140a', people: cast.map((a) => a.key).filter(isId) });
  }

  // 9. Behind the camera, as rolling credits.
  const crew = [['Directed by', 'directors'], ['Written by', 'writers'], ['Camera', 'camera'], ['Music by', 'music'], ['Edited by', 'editing'], ['Studio', 'studios']]
    .map(([role, g]) => [role, y.group(g).most[0]]).filter(([, x]) => x && x.titles > 1);
  if (crew.length >= 2) add('credits', '#000', `Behind the camera: ${crew.map(([role, x]) => `${role} ${x.label}, ${x.titles}`).join('; ')}.`, () => {
    const step = Math.min(82, 420 / crew.length);
    return `${head('Credits', '', '#fff')}${crew.map(([role, x], i) => `<g class="an" style="--d:${150 + i * 160}ms">${T(M, 160 + i * step, role, { s: 15, fill: '#a9a9a9' })}${T(M, 160 + i * step + 30, x.label, { f: 'A', s: 28, max: 240 })}${T(W - M, 160 + i * step + 30, String(x.titles), { f: 'A', s: 28, fill: '#ffc531', a: 'end' })}</g>`).join('')}
      ${T(M, 608, 'The number is how many titles they worked on', { s: 14, fill: '#a9a9a9', max: 304 })}`;
  });

  // 10. The map.
  const countries = byCountry(s, year);
  if (countries.size) {
    const ranked = [...countries].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const away = ranked.filter(([k]) => k !== 'US').slice(0, 3);
    const shade = (k) => { const q = countries.get(k)?.length || 0; return ['#1d5c4f', '#4fae7c', '#8fdc7d', '#c3ea6d', '#f0f56a', '#fff94f'][q >= 50 ? 5 : q >= 20 ? 4 : q >= 8 ? 3 : q >= 3 ? 2 : q ? 1 : 0]; };
    const lang = r.languages.length;
    add('map', '#0d3b33', `Films and shows from ${plural(countries.size, 'country', 'countries')}.`, () => `${head(plural(countries.size, 'country', 'countries'), `in ${plural(lang, 'language')}`, '#fff', '#d9f26b')}
      <svg class="an" x="-20" y="176" width="400" height="200" viewBox="${VIEW}">${Object.entries(SHAPES).map(([k, d]) => `<path d="${d}" fill="${shade(k)}"/>`).join('')}${Object.entries(DOTS).filter(([k]) => countries.has(k)).map(([k, [x, yy]]) => `<circle cx="${x}" cy="${yy}" r="6" fill="${shade(k)}"/>`).join('')}</svg>
      ${away.length ? `${T(M, 420, countries.has('US') ? 'Most from outside the US' : 'Most of all', { s: 15, fill: '#a9d8c4' })}${bars(away.map(([k, v]) => ({ label: regionName(k), v: v.length, text: String(v.length) })), M, 450, 304, { step: 48, h: 12, fill: '#d9f26b' })}` : ''}`);
  }

  // 11. Old or new.
  if (r.decades.length > 1) {
    const max = Math.max(...r.decades.map((d) => d.titles)), top = r.decades.find((d) => d.titles === max), dw = 304 / r.decades.length;
    add('decades', '#e9dcc3', `Most titles came from the ${top.label}.`, () => `${head('Back in time to', `the ${r.decades[0].label}`, '#2a2118', '#a8451f')}
      ${r.decades.map((d, i) => { const h = Math.max(6, (250 * d.titles) / max); return `${rect(M + i * dw + 2, 480 - h, dw - 4, h, d === top ? '#a8451f' : '#2a2118', `rx="3" class="gy" style="--d:${i * 70}ms"`)}${T(M + i * dw + dw / 2, 472 - h, String(d.titles), { f: 'B', s: 14, a: 'middle', fill: '#2a2118', max: dw })}${T(M + i * dw + dw / 2, 500, `${d.key}s`, { f: 'B', s: 14, a: 'middle', fill: '#2a2118', max: dw - 3, min: 9 })}`; }).join('')}
      ${T(M, 548, `${y.newReleases} new from ${year}`, { f: 'B', s: 19, fill: '#a8451f', max: 304 })}
      ${T(M, 574, `${r.titles.length - y.newReleases} older titles`, { f: 'B', s: 19, fill: '#2a2118', max: 304 })}`, { ink: '#2a2118' });
  }

  // 12. The big show.
  const binge = r.mostEpisodes[0];
  if (binge && binge.eps > 1) add('binge', '#1746a2', `Most episodes: ${title(binge.key)}, ${binge.eps}.`, () => `${head('Just one more', 'episode', '#fff', '#8fd3ff')}
    <g class="an" style="--d:150ms">${poster(mv(binge.key), 80, 178, 200, 300, { r: 8 })}</g>
    ${T(180, 520, title(binge.key), { f: 'B', s: 21, a: 'middle', max: 304 })}
    ${T(180, 562, `${plural(binge.eps, 'episode')}, ${hours(binge.minutes)}`, { f: 'A', s: 32, a: 'middle', fill: '#8fd3ff', max: 304 })}
    ${T(180, 592, `out of ${t.episodes.toLocaleString()} across ${plural(t.shows, 'show')}`, { s: 15, a: 'middle', max: 304 })}`);

  // 13. Reactions.
  const reactions = y.felt.reduce((q, f) => q + f.count, 0);
  if (reactions >= 5) {
    const top = y.felt.slice(0, 5), max = top[0].count;
    add('felt', '#ffd6e4', `Reactions: ${y.felt.map((f) => `${f.label} ${f.count}`).join(', ')}.`, () => `${head(name ? `How ${name}` : 'How you', 'felt about it', '#3d0f24', '#c2185b')}
      ${top.map((f, i) => { const yy = 200 + i * 78, sz = 26 + 24 * (f.count / max); return `<g class="an" style="--d:${150 + i * 120}ms">${T(M + 28, yy + sz * 0.36, f.icon, { s: Math.round(sz), a: 'middle' })}${T(M + 68, yy - 2, f.label, { f: 'B', s: 19, fill: '#3d0f24' })}${T(M + 68, yy + 19, title(f.items[f.items.length - 1]), { s: 14, fill: '#3d0f24', max: 180 })}${T(W - M, yy + 10, String(f.count), { f: 'A', s: 34, a: 'end', fill: '#c2185b' })}</g>`; }).join('')}
      ${T(M, 600, 'Each with the latest title that did it', { s: 14, fill: '#3d0f24' })}`, { ink: '#3d0f24' });
  }

  // 14. Where and with whom.
  const cx = r.context, buddy = cx.people[0];
  const spots = [...cx.services.map((x) => ({ label: x.label, v: x.entries })), ...(cx.cinemaVisits ? [{ label: 'The cinema', v: cx.cinemaVisits }] : [])].sort((a, b) => b.v - a.v).slice(0, 4);
  if (spots.length || buddy) add('where', '#5b2a86', `${spots[0] ? `Watched most on ${spots[0].label}. ` : ''}${buddy ? `Most often with ${buddy.label}.` : ''}`, () => `${head(buddy ? 'Best company:' : 'Where it', buddy ? buddy.label : 'all happened', '#fff', '#f9c80e')}
    ${buddy ? `<g class="an" style="--d:200ms">${T(M, 206, buddy.titles.toLocaleString(), { f: 'A', s: 48, fill: '#f9c80e' })}${T(M + widthOf(buddy.titles.toLocaleString(), 'A', 48) + 12, 206, `${buddy.titles === 1 ? 'title' : 'titles'} together, ${hours(buddy.minutes)}`, { f: 'B', s: 17, max: 200 })}</g>` : ''}
    ${spots.length ? `${T(M, 262, 'Watched on', { s: 15, fill: '#d9c2ee' })}${bars(spots.map((x) => ({ ...x, text: plural(x.v, 'time') })), M, 294, 304, { step: 62, h: 18, fill: '#f9c80e' })}` : ''}`);

  // 15. How you rate.
  if (t.rated >= 3) {
    const max = Math.max(...r.ratingBuckets.map((b) => b.count));
    const best = [['Genre', genres], ['Country', y.group('countries')], ['Actor', y.group('actors')], ['Director', y.group('directors', { min: 2 })]].map(([l, g]) => [l, g.best[0]]).filter(([, b]) => b).slice(0, 3);
    const d = y.crowd?.diff || 0;
    add('ratings', '#1a1a1a', `Average rating ${t.avgRating.toFixed(1)} out of 10.`, () => `${head(`${You} gave out`, `${t.avgRating.toFixed(1)} on average`, '#fff', '#ffc531')}
      ${r.ratingBuckets.map((b, i) => rect(M + i * 15.2, 340 - (150 * b.count) / max, 13, (150 * b.count) / max, b.key >= 9 ? '#ffc531' : '#7d8597', `rx="2" class="gy" style="--d:${i * 30}ms"`)).join('')}${rect(M, 342, 304, 2, '#7d8597')}
      ${[2, 4, 6, 8, 10].map((k) => T(M + (k * 2 - 1) * 15.2 + 6.5, 360, String(k), { f: 'B', s: 12, a: 'middle', fill: '#aab1c0' })).join('')}
      ${y.crowd ? T(M, 398, Math.abs(d) < 0.3 ? 'Almost exactly like everyone else on TMDB' : `${Math.abs(d).toFixed(1)} ${d > 0 ? 'kinder' : 'stricter'} than everyone else on TMDB`, { f: 'B', s: 16, max: 304 }) : ''}
      ${best.length ? `${T(M, 440, 'Highest rated', { s: 15, fill: '#aab1c0' })}${best.map(([l, b], i) => `<g class="an" style="--d:${400 + i * 120}ms">${T(M, 474 + i * 48, l === 'Country' ? regionName(b.key) : b.label, { f: 'A', s: 26, max: 250 })}${T(M, 491 + i * 48, `${l}, ${plural(b.ratings.length, 'rated title')}`, { s: 13, fill: '#aab1c0' })}${T(W - M, 474 + i * 48, b.avg.toFixed(1), { f: 'A', s: 26, fill: '#ffc531', a: 'end' })}</g>`).join('')}` : ''}`);
  }

  // 16. Highs and lows.
  if (y.extremes.length >= 3) {
    const list = y.extremes.slice(0, 6);
    add('extremes', '#c7e8f3', `Highs and lows: ${list.map((x) => `${x.label}, ${title(x.key)}`).join('; ')}.`, () => `${head('Highs and lows', '', '#10242e')}
      ${list.map((x, i) => { const px = M + (i % 3) * 104, py = 140 + Math.floor(i / 3) * 238; return `<g class="an" style="--d:${100 + i * 100}ms">${poster(mv(x.key), px, py, 96, 144)}${T(px, py + 164, x.label, { f: 'B', s: 13, fill: '#10242e', max: 98 })}${P(px, py + 181, x.detail, { s: 12, lh: 1.25, fill: '#10242e', max: 98 })}</g>`; }).join('')}`, { ink: '#10242e' });
  }

  // 17. Title of the year, and the runners-up.
  if (film) {
    const rest = topRated.slice(1, 5);
    add('top', '#14161c', `Top rated: ${topRated.slice(0, 5).map((x) => `${title(x.key)}, ${fmtScore(x.rating)}`).join('; ')}.`, () => `${head(film.kind === 'tv' ? 'Show of the year' : 'Film of the year', '', '#f5b83d')}
      <g class="an" style="--d:200ms">${poster(mv(film.key), 85, 124, 190, 285, { r: 8 })}</g>
      ${T(180, 440, title(film.key), { f: 'B', s: 21, a: 'middle', max: 304 })}${T(180, 466, `${fmtScore(film.rating)} out of 10`, { f: 'B', s: 16, a: 'middle', fill: '#f5b83d' })}
      ${rest.map((x, i) => { const px = 180 - (rest.length * 72 - 8) / 2 + i * 72; return `<g class="an" style="--d:${500 + i * 100}ms">${poster(mv(x.key), px, 488, 64, 96)}${T(px + 32, 603, fmtScore(x.rating), { f: 'B', s: 14, a: 'middle', fill: '#f5b83d' })}</g>`; }).join('')}`);
  }

  // 18. What kind of watcher.
  if (t.movies + t.shows >= 5) {
    const p = profile(r), tr = traits(r, p), kind = archetype(tr, p.taste).replace(/^The /, '');
    const show = Object.values(tr).filter((x) => !x.none).sort((a, b) => Math.abs(b.v - 0.5) - Math.abs(a.v - 0.5)).slice(0, 5);
    add('persona', '#ff4d8d', `${You}: The ${kind}.`, () => `<g class="an">${T(M, 96, `This year ${you} ${name ? 'was' : 'were'} the`, { f: 'B', s: 18, fill: '#2b0415', max: 304 })}</g>
      <g class="an" style="--d:250ms">${P(M, 150, kind, { f: 'A', s: 50, lh: 1.1, max: 304 })}</g>
      ${P(M, 150 + lines(kind, 'A', 50, 304).length * 55 + 10, summary(tr, p), { s: 16, fill: '#2b0415', f: 'B', max: 304 })}
      ${show.map((x, i) => { const yy = 428 + i * 38; return `${T(M, yy, x.left, { f: 'B', s: 13, fill: '#2b0415' })}${T(W - M, yy, x.right, { f: 'B', s: 13, fill: '#2b0415', a: 'end' })}${rect(M, yy + 9, 304, 4, '#2b0415', 'opacity=".35"')}<circle cx="${n(M + 304 * x.v)}" cy="${yy + 11}" r="7" fill="#fff"/>`; }).join('')}`, { ink: '#2b0415' });
  }

  // 19. The ticket, to share.
  const firstUp = r.first && title(r.first.key), lastUp = r.last && title(r.last.key);
  add('outro', '#c4213a', `${who}: ${hours(t.minutes)}, ${plural(t.movies, 'film')}, ${plural(t.episodes, 'episode')}.`, () => {
    const rows = [['Titles finished', y.finished.length.toLocaleString()], ['Films', t.movies.toLocaleString()], ['Episodes', t.episodes.toLocaleString()], ['Hours', fmtHours(t.minutes)], ['Countries', String(countries.size)],
      genres.most[0] && ['Top genre', genres.most[0].label], cast[0] && ['Top actor', cast[0].label], film && ['Top rated', title(film.key)], ['First up', firstUp], ['Last up', lastUp]].filter(Boolean);
    let codes = '', x = 60, seed = Number(year) + t.entries;
    while (x < 296) { seed = (seed * 16807 + 11) % 2147483647; const w = 1 + (seed % 4); codes += rect(x, 520, Math.min(w, 300 - x), 40, '#1a1a1a'); x += w + 1 + (seed % 3); }
    return `<path d="M36 66H324V478A14 14 0 0 0 324 506V584H36V506A14 14 0 0 0 36 478Z" fill="#fbf1dc"/>${T(58, 134, year, { f: 'A', s: 52, fill: '#c4213a' })}${T(302, 112, 'ADMIT ONE', { f: 'B', s: 14, a: 'end', fill: '#1a1a1a' })}${T(302, 132, name || 'Wrapped', { s: 14, a: 'end', fill: '#6b5a4b', max: 110 })}
      ${rows.map(([a, b], i) => `<g class="an" style="--d:${i * 70}ms">${T(58, 172 + i * 31, a, { s: 15, fill: '#6b5a4b' })}${T(302, 172 + i * 31, b, { f: 'B', s: 16, a: 'end', fill: '#1a1a1a', max: 140 })}</g>`).join('')}
      <line x1="58" x2="302" y1="492" y2="492" stroke="#c9b797" stroke-width="2" stroke-dasharray="6 6"/>${codes}${T(180, 614, `See you in ${Number(year) + 1}`, { f: 'B', s: 16, a: 'middle' })}`;
  });
  return out;
}

export const drawSlide = (sl, photos = {}) => toPng(sl.draw(photos));

async function saveSlide(sl, i, year, photos) {
  const blob = await drawSlide(sl, photos);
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
  const make = () => (forPartner ? db.withState(partner.log(), () => slides(year, who)) : slides(year));
  let list = make();
  const photos = {}; // person id -> TMDB photo path
  let i = 0;
  const label = forPartner ? `${who}'s ${year}` : `Your ${year}`;
  if (!list.length) {
    app.innerHTML = `<h1>${esc(label)} Wrapped</h1><section class="empty-hero"><p>Nothing logged with a date in ${esc(year)}${forPartner ? ` by ${esc(who)}` : ''} yet. Every watch logged with a date counts.</p><p><a href="#/stats">Back to stats</a></p></section>`;
    return;
  }
  let shown = -1; // the slide that has played its entrance
  const render = () => {
    if (view.dead) return;
    const still = shown === i;
    shown = i;
    app.innerHTML = `<div class="wrapped">
      <div class="wr-bars">${list.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'now' : ''}"></i>`).join('')}</div>
      <div class="wr-stage" id="wrStage" aria-live="polite"><div class="wr-slide ${still ? 'still' : ''}" data-kind="${list[i].kind}">${list[i].draw(photos)}</div>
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
    app.querySelector('#wrSave').onclick = async (e) => { e.target.disabled = true; await saveSlide(list[i], i, year, photos); e.target.disabled = false; };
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
  fontsReady().then(() => {
    render();
    // Photos of the people on the slides, once looked up.
    const ids = [...new Set(list.flatMap((sl) => sl.people))];
    if (ids.length && tmdb.hasKey()) Promise.all(ids.map(async (id) => { try { photos[id] = (await tmdb.person(id)).profilePath; } catch {} })).then(() => { if (list[i].people.length) render(); });
    // Crew, studios and vote counts for titles saved before those were kept.
    // The slide you are on stays put; new ones join in when it is done.
    if (!forPartner) ys.fill(year).then((done) => {
      if (!done || view.dead) return;
      const kind = list[i].kind;
      list = make();
      i = Math.max(0, list.findIndex((sl) => sl.kind === kind));
      render();
    });
  });
}

export function homeCard() {
  const y = wrappedYear();
  if (!y) return '';
  const has = db.getState().watches.some((w) => (w.date || '').startsWith(y));
  if (!has) return '';
  return `<a class="review-link wrapped-link" href="#/wrapped/${y}">🎁 Your ${y} Wrapped is here. Tap through your year</a>`;
}
