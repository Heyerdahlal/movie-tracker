# Reel Log

A personal movie and TV log. Search movies (TMDB), mark ones you've seen, log dated
watches with a rating and note, keep a watchlist and a diary. Works on phone and
computer, and can be installed to the home screen.

No build step and no server: it's plain HTML, CSS and JavaScript modules, so any
static host works (GitHub Pages is the plan).

## Two ways to count a movie

- **Seen it**: you've seen it at some point, no date. Counts toward your totals
  and can be rated, but stays out of the diary.
- **Log a watch**: a dated viewing with optional rating and note. Goes in the
  diary. Log it again for a rewatch.

Rating a movie you haven't marked yet also counts it as seen.

## TV shows

Search finds movies and shows together (original and alternative titles work,
so anime and K-dramas can be found by their native or romanised names). On a
show you can:

- **Watched S1 E5**: logs the next episode in the diary for today (also the
  **+1 episode** button on Home and in Library → Shows).
- **Log episodes…**: a range in one go (a binge is one diary line), with a
  date, or ticked "I don't remember when" to count them without one.
- **Seen it all** / **Mark season seen**: count everything aired, no date.
- Tap episodes to tick them, or switch to "everything up to it" to catch up a
  long anime in one tap.

## Stats

Stats has all time or any year: hours, movies vs shows, hours per month/year,
streaks, day of week, genres, languages, decades, directors, actors, rating
spread, most episodes, most rewatched, highest rated, milestones, and a
year in review (`#/review/2026`). Undated "seen" items count in all time only.

## Your data

The log is one JSON document (see the top of `js/db.js` for the model). The
working copy lives on the device in IndexedDB, so the app is fast and works
offline.

**Sync** (Settings → Sync) saves that document automatically to
`reel-log.json` in a private GitHub repository of your own
(`movie-tracker-data`), using a fine-grained token limited to that one
repository. Every device with the token reads and writes the same file, and
changes from several devices are merged (`merge()` in `js/db.js`, transport in
`js/sync.js`). The token is kept only in the browser's localStorage.

Settings also has Download backup / Restore from backup for a manual copy.

Each movie you touch gets a snapshot of its TMDB details (runtime, genres,
directors, cast, country, language, IMDb id) so version 2 stats and imports
have what they need, even offline.

## TMDB key

Create a free account at themoviedb.org, then copy the API Read Access Token
from Settings → API and paste it into the app's Settings. It is kept only in
the browser's localStorage, never in this repository.

## Run locally

    python3 -m http.server 8000

then open http://localhost:8000.

This product uses the TMDB API but is not endorsed or certified by TMDB.
