// Choose your Home (#/layout): which sections Home shows, and in what order.
// Kept on this device (a phone and a computer can differ), under homeLayout:
// { order: [ids], hidden: [ids] }. Sections added in later versions show up in
// their default place.

import * as tonight from './tonight.js';
import { app, esc, toast } from './ui.js';

const KEY = 'homeLayout';

// In the default order. "note" says when a section only shows sometimes.
export const SECTIONS = [
  { id: 'alerts', name: 'New episodes and seasons', note: 'when something new is out' },
  { id: 'nextup', name: 'Next up', note: 'shows you are watching' },
  { id: 'season', name: 'Christmas calendar and Wrapped', note: 'in December and January' },
  { id: 'onthisday', name: 'On this day', note: 'when you watched something on this date before' },
  { id: 'together', name: 'From your partner and swipe matches', note: 'with shared viewing' },
  { id: 'streams', name: 'Now on your services' },
  { id: 'recap', name: 'Monthly recap card' },
  { id: 'numbers', name: 'Your numbers' },
  { id: 'goal', name: 'Year goal' },
  { id: 'watch', name: 'What to watch', note: 'Tonight, Recommended, Coming soon' },
  { id: 'fun', name: 'Fun & games' },
  { id: 'more', name: 'More ways to log', note: 'Catch up, Collections, Badges, Lists' },
  { id: 'picks', name: 'Picked for you' },
  { id: 'recent', name: 'Recently watched' },
  { id: 'coming', name: 'Coming up' },
  { id: 'rewatch', name: 'Time for a rewatch?' },
  { id: 'watchlist', name: 'On your watchlist' },
];
const IDS = SECTIONS.map((s) => s.id);

function saved() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch { return {}; }
}
function store(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} }

// The order to show, with any section the saved order doesn't know put back in
// after the section it follows by default.
export function layout(v = saved()) {
  const order = (v.order || []).filter((id) => IDS.includes(id));
  IDS.forEach((id, i) => {
    if (order.includes(id)) return;
    const before = IDS.slice(0, i).reverse().find((x) => order.includes(x));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  const hidden = new Set((v.hidden || []).filter((id) => IDS.includes(id)));
  return { order, hidden };
}

export const isDefault = () => { const v = saved(); return !v.order && !v.hidden?.length; };

// Put the parts of Home in the chosen order, leaving out hidden ones.
export function arrange(parts) {
  const { order, hidden } = layout();
  return order.filter((id) => !hidden.has(id)).map((id) => parts[id]?.() || '').join('');
}

export function layoutView(view) {
  const render = () => {
    const { order, hidden } = layout();
    const by = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
    app.innerHTML = `<h1>Choose your Home</h1>
      <p class="muted small lead">Tick the sections you want on Home and move them up or down. This is saved on this device only, so your phone and computer can differ.</p>
      <ol class="layout-list">${order.map((id, i) => `<li class="${hidden.has(id) ? 'off' : ''}">
        <label class="check"><input type="checkbox" data-show="${id}" ${hidden.has(id) ? '' : 'checked'}> <span><b>${esc(by[id].name)}</b>${by[id].note ? `<span class="muted small"> · ${esc(by[id].note)}</span>` : ''}</span></label>
        <span class="layout-move"><button type="button" class="chip" data-up="${i}" aria-label="Move ${esc(by[id].name)} up" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" class="chip" data-down="${i}" aria-label="Move ${esc(by[id].name)} down" ${i === order.length - 1 ? 'disabled' : ''}>↓</button></span>
      </li>`).join('')}</ol>
      <label class="check layout-extra"><input type="checkbox" id="rewatchOn" ${tonight.rewatchOn() ? 'checked' : ''}> <span><b>Suggest rewatches</b><span class="muted small"> · untick to remove the Rewatch button and the "Time for a rewatch?" row from Home, on all your devices</span></span></label>
      <div class="row"><a class="btn primary" href="#/">Done</a><button type="button" class="btn" id="reset" ${isDefault() ? 'disabled' : ''}>Back to the standard Home</button></div>`;
    const save = (o, h) => { store({ order: o, hidden: [...h] }); render(); };
    app.querySelectorAll('[data-show]').forEach((c) => (c.onchange = () => { const h = new Set(hidden); if (c.checked) h.delete(c.dataset.show); else h.add(c.dataset.show); save(order, h); }));
    const swap = (i, j) => { const o = [...order]; [o[i], o[j]] = [o[j], o[i]]; save(o, hidden); app.querySelector(`[data-${j < i ? 'up' : 'down'}="${j}"]`)?.focus(); };
    app.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.up); swap(i, i - 1); }));
    app.querySelectorAll('[data-down]').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.down); swap(i, i + 1); }));
    app.querySelector('#rewatchOn').onchange = (e) => { tonight.setRewatch(e.target.checked); toast(e.target.checked ? 'Rewatch suggestions are back' : 'No more rewatch suggestions on Home'); };
    app.querySelector('#reset').onclick = () => { try { localStorage.removeItem(KEY); } catch {} render(); toast('Home is back to standard'); };
  };
  view.refresh = null;
  render();
}
