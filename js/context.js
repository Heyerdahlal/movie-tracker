// "Where and with whom" on a dated watch: the place, what it was watched on,
// and the people there. All optional. Used by both log forms.

import * as db from './db.js';
import * as tmdb from './tmdb.js';
import * as sync from './sync.js';
import { esc, todayStr } from './ui.js';

export const PLACES = { cinema: 'Cinema', home: 'Home', friends: "Friend's place", travel: 'On the go', other: 'Elsewhere' };
export const PLACE_ICON = { cinema: '🎟', home: '🛋', friends: '🏠', travel: '✈', other: '📍' };

// Common in Norway. Your own past choices come first.
const SERVICES = ['Netflix', 'Disney+', 'HBO Max', 'Viaplay', 'Prime Video', 'Apple TV+', 'SkyShowtime', 'NRK TV', 'TV 2 Play', 'Crunchyroll', 'Paramount+', 'Plex', 'Blu-ray', 'DVD', 'TV broadcast', 'Rented', 'Bought digitally'];

function usage(field) {
  const n = new Map();
  for (const w of db.getState().watches) {
    const vals = field === 'with' ? w.with || [] : w[field] ? [w[field]] : [];
    for (const v of vals) n.set(v, (n.get(v) || 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

export const pastPeople = () => usage('with');
export const pastServices = () => usage('service');

// How it went, one tap each and any number of them. Never tied to the rating.
export const FEELINGS = {
  laughed: ['😂', 'Laughed'], sad: ['😢', 'Sad'], cried: ['😭', 'Cried'], scared: ['😱', 'Scared'], tense: ['😬', 'On edge'], amazed: ['🤯', 'Blown away'], bored: ['🥱', 'Bored'], slept: ['😴', 'Fell asleep'],
  moved: ['🥺', 'Touched'], cosy: ['🥰', 'Cosy'], swooned: ['😍', 'Swooned'], pumped: ['🤩', 'Pumped'], shocked: ['😮', 'Shocked'], thinking: ['🤔', 'Made me think'], nostalgic: ['🕰️', 'Nostalgic'],
  confused: ['😕', 'Confused'], angry: ['😡', 'Angry'], grossed: ['🤢', 'Grossed out'],
};
const FELT_SHOWN = 8; // the rest wait behind "More"

// Your most used ones come first; the order above fills in the rest.
function feelingOrder() {
  const used = new Map();
  for (const w of db.getState().watches) for (const f of w.felt || []) used.set(f, (used.get(f) || 0) + 1);
  return Object.keys(FEELINGS).sort((a, b) => (used.get(b) || 0) - (used.get(a) || 0));
}

export function feelingField(existing = null) {
  const on = existing?.felt || [];
  const chips = feelingOrder().map((k, i) => {
    const [icon, label] = FEELINGS[k];
    return `<label class="chip-check" ${i >= FELT_SHOWN && !on.includes(k) ? 'hidden' : ''}><input type="checkbox" name="felt" value="${k}" ${on.includes(k) ? 'checked' : ''}><span>${icon} ${esc(label)}</span></label>`;
  });
  return `<fieldset class="ctx felt"><legend>How was it? <span class="muted small">(optional)</span></legend>
    <div class="chip-pick">${chips.join('')}<button type="button" class="chip" data-felt-more>More…</button></div></fieldset>`;
}

// The time you finished watching. A new entry dated today follows the clock
// until you type a time; any other date starts empty, since the clock says
// nothing about when you watched it.
const nowTime = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export function timeField(existing = null, isNew = !existing) {
  return `<label class="time-field">Finished at <input type="time" name="time" value="${esc(existing?.time || '')}" ${isNew && !existing?.time ? 'data-auto="1"' : ''}></label>`;
}
function followClock(form) {
  const t = form.elements.time;
  if (t?.dataset.auto) t.value = form.elements.date?.value === todayStr() ? nowTime() : '';
}

// HTML for the fields. key = the title, so its Norway streaming services can be suggested.
export function fields(existing = null, key = null) {
  const where = existing?.where || '';
  const service = existing?.service || '';
  const people = existing?.with || [];
  const prov = key ? tmdb.cachedProviders(key) : null;
  const suggest = [...new Set([...(prov?.stream || []).map((p) => p.name), ...pastServices(), ...SERVICES])];
  // Shared viewing: their name is always offered, so watching together is one tap.
  const partnerName = sync.getPartner()?.name;
  const known = [...new Set([...people, ...(partnerName ? [partnerName] : []), ...pastPeople()])].slice(0, 14);
  return `<fieldset class="ctx">
    <legend>Where and with whom <span class="muted small">(optional)</span></legend>
    <div class="chip-pick" role="radiogroup" aria-label="Where">${Object.entries(PLACES).map(([k, v]) => `<label class="chip-radio"><input type="radio" name="where" value="${k}" ${where === k ? 'checked' : ''}><span>${PLACE_ICON[k]} ${esc(v)}</span></label>`).join('')}</div>
    <label class="svc" ${where === 'cinema' ? 'hidden' : ''}>Watched on <input type="text" name="service" list="svcList" value="${esc(service)}" placeholder="Netflix, Blu-ray, NRK TV…" autocomplete="off" enterkeyhint="next">
      <datalist id="svcList">${suggest.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="price" ${paidFor(where, service) || existing?.price ? '' : 'hidden'}>Paid <input type="number" name="price" inputmode="numeric" min="0" step="1" value="${existing?.price || ''}" placeholder="kr" aria-label="What it cost, in kroner"> <span class="muted small">kr, for the money stats</span></label>
    ${prov?.stream?.length && !service ? `<div class="chip-pick small svc-quick">${prov.stream.slice(0, 4).map((p) => `<button type="button" class="chip" data-svc="${esc(p.name)}">${esc(p.name)}</button>`).join('')}</div>` : ''}
    <div class="with-box">
      <span class="label">With</span>
      <div class="chip-pick" id="withChips">${known.map((n) => `<label class="chip-check"><input type="checkbox" name="with" value="${esc(n)}" ${people.includes(n) ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>
      <input type="text" name="withNew" placeholder="${known.length ? 'Someone else? Type a name' : 'Names, separated by commas'}" autocomplete="off" aria-label="Add people">
    </div>
  </fieldset>`;
}

// A cinema ticket, a rental or a digital purchase has a price worth noting.
const PAID = /rent|bought|buy|kjøp|lei|purchase|store/i;
export const paidFor = (where, service) => where === 'cinema' || PAID.test(service || '');

export function bind(root) {
  const time = root.elements?.time;
  if (time) {
    followClock(root);
    time.addEventListener('input', () => { delete time.dataset.auto; });
    root.elements.date?.addEventListener('change', () => followClock(root));
  }
  const more = root.querySelector('[data-felt-more]');
  if (more) more.onclick = () => { root.querySelectorAll('.felt .chip-check').forEach((c) => { c.hidden = false; }); more.remove(); };
  const svc = root.querySelector('.svc');
  const price = root.querySelector('.price');
  const showPrice = () => { if (price) price.hidden = !paidFor(root.querySelector('input[name=where]:checked')?.value || '', root.querySelector('input[name=service]')?.value) && !price.querySelector('input').value; };
  root.querySelector('input[name=service]')?.addEventListener('input', showPrice);
  const quick = root.querySelector('.svc-quick');
  let lastWhere = root.querySelector('input[name=where]:checked')?.value || '';
  root.querySelectorAll('input[name=where]').forEach((r) => {
    // Tap the selected place again to clear it.
    r.addEventListener('click', () => {
      if (r.value === lastWhere) { r.checked = false; lastWhere = ''; } else lastWhere = r.value;
      const cinema = lastWhere === 'cinema';
      svc.hidden = cinema;
      if (quick) quick.hidden = cinema;
      showPrice();
    });
  });
  root.querySelectorAll('[data-svc]').forEach((b) => (b.onclick = () => { root.querySelector('input[name=service]').value = b.dataset.svc; quick.hidden = true; }));
  const add = root.querySelector('input[name=withNew]');
  add.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    addNames(root, add.value);
    add.value = '';
  });
}

function addNames(root, text) {
  const box = root.querySelector('#withChips');
  for (const name of db.cleanNames(String(text).split(','))) {
    const have = [...box.querySelectorAll('input')].find((i) => i.value.toLowerCase() === name.toLowerCase());
    if (have) { have.checked = true; continue; }
    box.insertAdjacentHTML('beforeend', `<label class="chip-check"><input type="checkbox" name="with" value="${esc(name)}" checked><span>${esc(name)}</span></label>`);
  }
}

export function read(form) {
  followClock(form);
  const fd = new FormData(form);
  const people = [...fd.getAll('with'), ...String(fd.get('withNew') || '').split(',')];
  const where = fd.get('where') || '';
  const service = where === 'cinema' ? '' : fd.get('service') || '';
  return { where, service, with: db.cleanNames(people), price: paidFor(where, service) || fd.get('price') ? fd.get('price') || '' : '', time: fd.get('time') || '', felt: fd.getAll('felt') };
}

// Short line for diary rows: "🕘 21:40 · 🎟 Cinema · with Ida, Jon · 😂 Laughed"
export function summary(w) {
  const bits = [];
  if (w.time) bits.push(`🕘 ${w.time}`);
  if (w.where) bits.push(`${PLACE_ICON[w.where] || ''} ${PLACES[w.where] || w.where}`);
  if (w.service) bits.push(w.service);
  if (w.price) bits.push(`${w.price} kr`);
  if (w.with?.length) bits.push(`with ${w.with.join(', ')}`);
  for (const f of w.felt || []) if (FEELINGS[f]) bits.push(FEELINGS[f].join(' '));
  return bits.join(' · ');
}
