// Watchlist notes and must-sees. A title on your watchlist can carry a short
// note ("Kim says it's the best anime of the decade") and a must-see flag.
// Both live on the title's library entry (wlNote, wlPriority), so they sync.

import * as db from './db.js';
import { modal, esc, toast } from './ui.js';

export const isMustSee = (key) => !!db.getEntry(key)?.wlPriority;
export const noteOf = (key) => db.getEntry(key)?.wlNote || '';

// Must-sees first, then newest first (the order the rest of the app uses).
export function sortedWatchlist() {
  const ids = db.watchlistIds();
  return [...ids.filter(isMustSee), ...ids.filter((k) => !isMustSee(k))];
}

// The line under the buttons on a title page.
export function panel(key) {
  const e = db.getEntry(key);
  if (!e?.watchlist) return '';
  return `<div class="wl-info">
    <button type="button" class="chip ${e.wlPriority ? 'on must' : ''}" data-wl-must aria-pressed="${!!e.wlPriority}">${e.wlPriority ? '★ Must see' : '☆ Mark as must see'}</button>
    ${e.wlNote ? `<button type="button" class="wl-note" data-wl-note title="Edit note">“${esc(e.wlNote)}”</button>` : '<button type="button" class="link small" data-wl-note>Add a note (who recommended it?)</button>'}
  </div>`;
}

export function bind(root, key, beforeSave = () => {}) {
  const must = root.querySelector('[data-wl-must]');
  if (must) must.onclick = () => {
    beforeSave();
    const was = isMustSee(key);
    db.setWatchlistInfo(key, { priority: !was });
    toast(was ? 'No longer a must see' : `Must see · ${db.watchlistIds().filter(isMustSee).length} on your list`, () => db.setWatchlistInfo(key, { priority: was }));
  };
  const note = root.querySelector('[data-wl-note]');
  if (note) note.onclick = () => openNote(key, beforeSave);
}

export function openNote(key, beforeSave = () => {}) {
  const m = db.getState().movies[key] || {};
  const before = noteOf(key);
  modal.innerHTML = `<form method="dialog" class="log-form">
    <header><h2>Watchlist note</h2><p class="muted">${esc(m.title || '')}</p></header>
    <label>Note <input type="text" name="note" maxlength="200" value="${esc(before)}" placeholder="Recommended by Kim · watch in the cinema" autocomplete="off"></label>
    <footer>${before ? '<button type="button" class="btn danger" id="noteDel">Remove</button>' : ''}<span class="spacer"></span>
      <button type="button" class="btn" id="noteCancel">Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
  const form = modal.querySelector('form');
  const save = (text) => { beforeSave(); db.setWatchlistInfo(key, { note: text }); modal.close(); toast(text ? 'Note saved' : 'Note removed', () => db.setWatchlistInfo(key, { note: before })); };
  modal.querySelector('#noteCancel').onclick = () => modal.close();
  const del = modal.querySelector('#noteDel');
  if (del) del.onclick = () => save('');
  form.addEventListener('submit', (e) => { e.preventDefault(); save(String(new FormData(form).get('note') || '').trim()); });
  modal.showModal();
  form.querySelector('input').focus();
}
