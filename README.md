# Reel Log

A personal movie log. Search movies (TMDB), mark ones you've seen, log dated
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

## Your data

Everything is stored on the device in IndexedDB as one JSON document (see the
top of `js/db.js` for the model). Settings → Download backup saves it as a JSON
file; Restore from backup loads it on any device.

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
