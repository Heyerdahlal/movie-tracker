// Episode heatmap for a show (#/eps/<id>): every season as a row and every
// episode as a square, coloured by its TMDB score, so a show's best and worst
// stretches stand out. Episodes you've seen get a dot. Tap one for details.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import { app, esc, fmtDate, linkFor, errorText, ensureShow, keyMissingBanner } from './ui.js';

// TMDB scores spread mostly between 6 and 9.5, so the scale uses that range.
export function tone(v) {
  if (!v) return 'ep-none';
  if (v >= 9) return 'ep-9';
  if (v >= 8.5) return 'ep-85';
  if (v >= 8) return 'ep-8';
  if (v >= 7.5) return 'ep-75';
  if (v >= 7) return 'ep-7';
  if (v >= 6) return 'ep-6';
  return 'ep-low';
}

export function epMapView(view, id) {
  const key = db.showKey(id);
  let show = db.getShow(key);
  const seasons = new Map(); // n -> season data or { error }
  let open = '';
  const render = () => {
    if (!show) { app.innerHTML = '<p class="muted center">Loading…</p>'; return; }
    const seen = db.seenEpisodes(key);
    const today = new Date().toISOString().slice(0, 10);
    const list = (show.seasons || []).filter((x) => x.n > 0);
    const all = [...seasons.values()].flatMap((x) => x.episodes || []).filter((e) => e.vote && e.votes >= 3);
    const best = [...all].sort((a, b) => b.vote - a.vote)[0];
    const [on, en] = open.split('x').map(Number);
    const sel = open ? seasons.get(on)?.episodes?.find((e) => e.n === en) : null;
    app.innerHTML = `<h1><a href="${linkFor(key)}">${esc(show.title)}</a>: episode ratings</h1>
      ${tmdb.hasKey() ? '' : keyMissingBanner()}
      <p class="muted small lead">Each square is an episode, coloured by its score on TMDB. A dot means you've seen it.</p>
      <div class="ep-scroll"><table class="ep-map"><tbody>
        ${list.map((sn) => {
          const d = seasons.get(sn.n);
          const cells = d?.episodes ? d.episodes.map((e) => {
            const aired = e.airDate && e.airDate <= today;
            const v = e.votes >= 3 ? e.vote : 0;
            return `<td><button type="button" class="ep ${aired ? tone(v) : 'ep-future'} ${open === `${sn.n}x${e.n}` ? 'sel' : ''}" data-ep="${sn.n}x${e.n}" title="S${sn.n} E${e.n}: ${esc(e.name || '')}${v ? ` · ${v.toFixed(1)}` : ''}">${v ? v.toFixed(1) : ''}${seen.get(sn.n)?.has(e.n) ? '<i></i>' : ''}</button></td>`;
          }).join('') : d?.error ? '<td class="muted small">Couldn\'t load</td>' : '<td class="muted small">…</td>';
          return `<tr><th scope="row">S${sn.n}</th>${cells}</tr>`;
        }).join('')}
      </tbody></table></div>
      <p class="ep-legend small muted"><i class="ep-low"></i>under 6 <i class="ep-6"></i>6 <i class="ep-7"></i>7 <i class="ep-75"></i>7.5 <i class="ep-8"></i>8 <i class="ep-85"></i>8.5 <i class="ep-9"></i>9+</p>
      ${sel ? `<section class="panel small"><b>S${on} E${sel.n}: ${esc(sel.name || '')}</b><br>${sel.votes >= 3 ? `TMDB ${sel.vote.toFixed(1)} from ${sel.votes} votes` : 'Not enough votes yet'}${sel.airDate ? ` · aired ${esc(fmtDate(sel.airDate))}` : ''}${seen.get(on)?.has(sel.n) ? ' · ✓ you have seen it' : ''}</section>` : best ? `<p class="small">Highest rated: <b>${esc(best.name || '')}</b>, ${best.vote.toFixed(1)}.</p>` : ''}`;
    app.querySelectorAll('[data-ep]').forEach((b) => (b.onclick = () => { open = open === b.dataset.ep ? '' : b.dataset.ep; render(); }));
  };
  view.refresh = render;
  render();
  if (!tmdb.hasKey()) return;
  (async () => {
    try { if (!show) { show = await ensureShow(db.tmdbIdOf(key)); render(); } }
    catch (e) { app.innerHTML = errorText(e); return; }
    for (const sn of (show.seasons || []).filter((x) => x.n > 0)) {
      if (view.dead) return;
      try { seasons.set(sn.n, await tmdb.season(db.tmdbIdOf(key), sn.n)); } catch (e) { seasons.set(sn.n, { error: e }); }
      if (!view.dead) render();
    }
  })();
}
