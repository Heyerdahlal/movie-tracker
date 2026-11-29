// Tags and custom lists, like "Favourites" or "Christmas movies".
// A list works as a tag too: the lists a title is in show on its page.

import * as db from './db.js';
import { app, modal, esc, plural, poster, toast, linkFor } from './ui.js';

const IDEAS = ['Favourites', 'Comfort watches', 'Christmas', 'Halloween', 'Mind-benders', 'Watch with friends', 'Rewatch someday'];

// Chips under a title's buttons: its lists, plus "Add to list".
export function listChips(key) {
  const ls = db.listsFor(key);
  return `<div class="list-chips">${ls.map((l) => `<a class="chip tagchip" href="#/list/${l.id}">${esc(l.name)}</a>`).join('')}<button type="button" class="chip" data-addlist="${esc(key)}">${ls.length ? '+ List' : '+ Add to a list'}</button></div>`;
}

export function bindListChips(root, key, beforeSave) {
  root.querySelectorAll('[data-addlist]').forEach((b) => (b.onclick = () => openListPicker(key, beforeSave)));
}

export function openListPicker(key, beforeSave) {
  const render = () => {
    const lists = db.allLists();
    const ideas = IDEAS.filter((n) => !lists.some((l) => l.name.toLowerCase() === n.toLowerCase())).slice(0, 4);
    modal.innerHTML = `<form method="dialog" class="log-form">
      <header><h2>Lists</h2><p class="muted">${esc(db.getState().movies[key]?.title || '')}</p></header>
      ${lists.length ? `<div class="list-pick">${lists.map((l) => `<label class="check"><input type="checkbox" value="${esc(l.id)}" ${l.items[key]?.on ? 'checked' : ''}> ${esc(l.name)} <span class="muted small">${db.listKeys(l.id).length}</span></label>`).join('')}</div>` : '<p class="muted small">No lists yet. Make one below.</p>'}
      <div class="row"><input type="text" name="newList" placeholder="New list, like Favourites" autocomplete="off" aria-label="New list name"><button type="button" class="btn" id="mk">Add</button></div>
      ${ideas.length ? `<div class="filter-row small">${ideas.map((n) => `<button type="button" class="chip" data-idea="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}
      <footer><span class="spacer"></span><button type="submit" class="btn primary">Done</button></footer>
    </form>`;
    modal.querySelectorAll('.list-pick input').forEach((c) => (c.onchange = () => {
      beforeSave?.();
      db.setInList(c.value, key, c.checked);
    }));
    const make = (name) => {
      const l = db.createList(name);
      if (!l) return;
      beforeSave?.();
      db.setInList(l.id, key, true);
      toast(`Added to ${l.name}`);
      render();
    };
    modal.querySelector('#mk').onclick = () => make(modal.querySelector('[name=newList]').value);
    modal.querySelector('[name=newList]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); make(e.target.value); } });
    modal.querySelectorAll('[data-idea]').forEach((b) => (b.onclick = () => make(b.dataset.idea)));
  };
  render();
  if (!modal.open) modal.showModal();
}

// Library → Lists
export function listsBody() {
  const lists = db.allLists();
  const s = db.getState();
  const html = `<div class="toolbar"><span class="muted small">Tag anything from its page with <b>+ Add to a list</b>.</span><button type="button" class="btn" id="newList">New list</button></div>
    ${lists.length ? `<ul class="coll-list">${lists.map((l) => {
      const keys = db.listKeys(l.id);
      return `<li><a href="#/list/${l.id}" class="list-card"><span class="list-posters">${keys.slice(0, 4).map((k) => poster(s.movies[k]?.posterPath, s.movies[k]?.title || '', 'w92', 'poster tiny')).join('')}</span><span class="coll-text"><b>${esc(l.name)}</b><span class="muted small">${plural(keys.length, 'title')}</span></span></a></li>`;
    }).join('')}</ul>` : `<section class="empty-hero"><p>Make lists for anything: favourites, Christmas movies, ones to show a friend. Open any movie or show and tap <b>+ Add to a list</b>, or start one here.</p></section>`}`;
  const bind = (root) => {
    root.querySelector('#newList').onclick = () => {
      const name = prompt('Name the new list');
      const l = db.createList(name);
      if (l) location.hash = `#/list/${l.id}`;
    };
  };
  return { html, bind };
}

// One list.
export function listView(view, id) {
  const render = () => {
    const l = db.getList(id);
    if (!l) { app.innerHTML = '<section class="empty-hero"><p>This list was deleted.</p><p><a href="#/library/lists">Back to lists</a></p></section>'; return; }
    const s = db.getState();
    const keys = db.listKeys(id);
    const seen = keys.filter((k) => (db.isTv(k) ? db.showProgress(k).finished : db.isWatched(k))).length;
    app.innerHTML = `<div class="section-head"><h1>${esc(l.name)} <span class="count">${plural(keys.length, 'title')}</span></h1><a href="#/library/lists">All lists</a></div>
      ${keys.length ? `<p class="muted small">${seen} of ${keys.length} seen</p><ul class="grid">${keys.map((k) => {
        const m = s.movies[k] || { title: 'Unknown' };
        return `<li><a href="${linkFor(k)}" title="${esc(m.title)}">${poster(m.posterPath, m.title)}<span class="cell-meta small"><span class="cell-title">${esc(m.title)}</span><span class="muted">${esc(m.year || '')}</span></span></a><button type="button" class="link small" data-rm="${esc(k)}">Remove</button></li>`;
      }).join('')}</ul>` : '<section class="empty-hero"><p>Empty for now. Open any movie or show and tap <b>+ Add to a list</b>.</p></section>'}
      <div class="row list-actions"><button type="button" class="btn" id="rename">Rename</button><button type="button" class="btn danger" id="del">Delete list</button></div>`;
    app.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.rm;
      db.setInList(id, k, false);
      toast(`Removed from ${l.name}`, () => db.setInList(id, k, true));
    }));
    app.querySelector('#rename').onclick = () => { const n = prompt('New name', l.name); if (n) db.renameList(id, n); };
    app.querySelector('#del').onclick = () => {
      db.deleteList(id);
      location.hash = '#/library/lists';
      toast(`Deleted ${l.name}`, () => { db.restoreList(id); });
    };
  };
  view.refresh = render;
  render();
}
