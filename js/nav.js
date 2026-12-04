// In-app Back button, and keeping your place when you go back.
//
// The app is often used installed on a phone, and on an iPhone Home Screen
// there is no browser back button at all. Pages you click into (a movie, a
// show, a person, a collection...) get a Back button that returns to where
// you came from, scrolled to where you were.
//
// Each history entry gets a small id in history.state. The scroll position is
// remembered per id, so going back puts you at the same spot even after the
// page has redrawn.

const TOP_LEVEL = new Set(['home', 'search', 'diary', 'library', 'watchlist', 'films', 'shows', 'stats', 'badges', 'settings', 'join']);

const backBar = document.getElementById('backBar');
const backBtn = document.getElementById('backBtn');
const positions = (() => { try { return JSON.parse(sessionStorage.getItem('scrollPos') || '{}'); } catch { return {}; } })();
const savePositions = () => { try { sessionStorage.setItem('scrollPos', JSON.stringify(positions)); } catch {} };

let currentId = null;
let depth = 0;
let restoring = null; // stops the restore when you start scrolling yourself

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// Views update their address in place (search terms, filters). Keep our id on it.
const replace = history.replaceState.bind(history);
history.replaceState = (state, title, url) => replace(state ?? history.state, title, url);

let saveTimer = null;
window.addEventListener('scroll', () => {
  if (currentId == null || restoring) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { positions[currentId] = window.scrollY; savePositions(); }, 120);
}, { passive: true });

const cancelRestore = () => { if (restoring) restoring.stop(); };
['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((t) => window.addEventListener(t, cancelRestore, { passive: true }));

// Pages fill in over a second or two (details arrive from TMDB), so keep
// trying until the page is tall enough or you take over.
function restore(y) {
  cancelRestore();
  if (!y) { window.scrollTo(0, 0); return; }
  const start = Date.now();
  let obs = null, timer = null;
  const stop = () => { obs?.disconnect(); clearInterval(timer); restoring = null; };
  const tryIt = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) < 2 || Date.now() - start > 4000) { stop(); if (currentId != null) positions[currentId] = window.scrollY; }
  };
  restoring = { stop };
  obs = new MutationObserver(tryIt);
  obs.observe(document.getElementById('app'), { childList: true, subtree: true });
  timer = setInterval(tryIt, 150);
  tryIt();
}

// Called by the router before it draws a page. Returns a function to call
// after the page is drawn.
export function beforeRoute(name) {
  // The old page is still on screen: remember where it was scrolled to.
  if (currentId != null && !restoring) { clearTimeout(saveTimer); positions[currentId] = window.scrollY; savePositions(); }
  let st = history.state;
  let returning = true;
  if (!st || st.rlId == null) {
    returning = false;
    depth = currentId == null ? (st?.rlDepth ?? 0) : depth + 1;
    st = { ...(st || {}), rlId: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, rlDepth: depth };
    replace(st, '', location.href);
  } else {
    depth = st.rlDepth ?? 0;
  }
  currentId = st.rlId;
  const show = !TOP_LEVEL.has(name);
  backBar.hidden = !show;
  document.body.classList.toggle('has-back', show);
  return () => restore(returning ? positions[currentId] || 0 : 0);
}

backBtn.addEventListener('click', () => {
  // Opened straight from a link or the Home Screen: nothing to go back to in the app.
  if (depth > 0) history.back();
  else location.hash = '#/';
});
