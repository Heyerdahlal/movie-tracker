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

## Finding films in your log

Library → Films has a search box and filters for genre, decade and rating
(`js/films.js`). "Not rated" is just one of the rating choices, on purpose: the
app never counts unrated films or asks for them, since an old watch often can't
be rated fairly.

## Catching up, people and collections

- **Catch up** (`#/browse`, also on Home and Search): the most watched films
  and shows of all time, by year, decade, genre, language, top rated, anime and
  K-dramas, and franchises. Every poster has a **Seen** button, and "Hide what
  I've seen" leaves only what's left.
- **Studios** (Catch up → Studios, `js/studios.js`): everything from Disney,
  Pixar, Ghibli, DreamWorks, anime studios, Hollywood studios, A24 and more, or
  any studio found by name. Shows also have channels and streamers (HBO,
  Netflix, tvN, JTBC…). Lists come live from TMDB, so they stay complete.
  Rules: films need 40+ minutes and 25+ votes, shows 10+ votes. Typing a
  studio name in Search offers its whole list.
- **People**: tap a director, creator or cast name for their films with
  "You've seen 7 of 23". Minor credits, talk shows and appearances as
  themselves are left out (a button shows everything).
- **Collections** (Library → Collections): track franchises, directors,
  actors, the Top 250 movies or Top 100 shows and see progress bars.
- **Lists** (Library → Lists): tags and custom lists, added from any title.

Person pages can hide what you've seen and sort by best known first. **Who's
next?** at the bottom suggests people from your log with plenty left to tick,
ranked by `ranked()` in `js/people.js`: recent dated watches and your ratings
weigh more than a bare count. Picked for you uses the same order.

- **Probably seen** (Catch up, `js/probably.js`): well-known films you may have
  forgotten to log, from the series, people, years and genres you've ticked
  most. ✕ means "haven't seen it" and is remembered for good.
- **Tonight** also offers unseen titles that fit recent watching and stream on
  your services, so it works with an empty watchlist.

## Themed collections and badges

- **Suggested collections** (Library → Collections): about 80 themed ideas,
  like cult classics per genre, Stephen King adaptations, Studio Ghibli,
  Best Picture winners, essential anime and K-dramas. Each one is built live
  from TMDB keywords, studios, people or a fixed title list. Finished
  collections move to a **Completed** tab.
- **Must-watch lists**: hand-picked title lists (cult classics, all-time
  greats, horror and sci-fi essentials) live in `js/must-watch.js` as
  "Title|Year" lines, matched on TMDB by name and year. Author collections
  (Stephen King and others) include every film and series credited to them.
- **Picked for you** (#/foryou, and on Home): unseen, well-known films with
  the actors and directors you have watched most.
- **Badges** (#/badges): tiered achievements (bronze, silver, gold,
  platinum, diamond, legend; the top tiers are meant to take years) for totals, genres, themes like superheroes, world cinema, eras,
  habits and collecting. They are computed from the log, so nothing extra is
  synced. Movies get a few theme keywords saved with them for this; older
  entries are filled in the background.

## Where, with whom, goals, streaming and alerts

- A dated watch can say where (cinema, home, friend's place...), what on
  (Netflix, Blu-ray...) and who with. Stats and the year in review count it.
- **Goals**: films, episodes and hours per year, with a pace marker.
- **Where to watch**: streaming, rent and buy options in Norway (changeable in
  Settings), on title pages and the watchlist, from JustWatch via TMDB.
- **New for you**: once a day the app checks every show you've logged, on the
  watchlist or not, and flags new seasons and episodes that aired since you
  last logged it (`js/alerts.js`).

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

Since December 2026 the title details (the `movies` part) are saved in a
second file, `reel-log-titles.json`, next to the log. They are most of the
size but rarely change, so an everyday change uploads only the small file.
Logs saved by an older version (details inside) still load, and are rewritten
in the new shape on the next sync.

Settings also has Download backup / Restore from backup for a manual copy.

**Earlier versions** (`#/history`, Settings → Sync): GitHub keeps every saved
copy of the log. The page lists them by day, compares a copy with the log now,
and can go back to it (`restoreTo()` in `js/db.js` stamps the old copy as
changed now, so it wins the merge on every device).

**Check the app** (`#/check`, Settings): looks for things in the log that would
make numbers count wrong, and looks up every hand-picked title again on TMDB
with your key, reporting any that match a different film or none.

## Year and world

- **Wrapped** (`#/wrapped/2026`): the year as a story, one slide per number,
  for you or your partner. Each slide can be saved as a 1080 x 1920 picture.
  Home shows it from 1 December to 15 January.
- **On this day** (Home): what you and your partner watched on today's date
  in earlier years.
- **World map** (`#/map`): each film's one country of origin on TMDB (not every co-producing country) and each show's home country, coloured
  by how many, for this year, any earlier year, or all time. Shapes are
  Natural Earth (public domain) via world-atlas, in `js/world-shapes.js`.
- **Money** (Stats): a price on cinema trips and rentals, what each streaming
  service costs a month (Settings), and what each cost per hour watched.
- **Recommendations** lean towards newer films (older ones count for less,
  never left out), have era filters, and ✕ hides a suggestion for half a year.

## More for fun (December 2026)

- **Wrapped** opens on 26 December (`isOpen()` in `js/wrapped.js`) and stays on Home through January.
- **Year heatmap** (Stats, `js/heatmap.js`): each day of the year coloured by time watched; tap a day.
- **Movie bingo** (`#/bingo`, `js/bingo.js`): a 4 x 4 card a month and, from 2027, a 10 x 10 board a year (1 January to 31 December; `js/bingo-year.js` has its squares, and the two boards share none; `js/bingo-find.js` checks each square can be done with unseen titles available in the region before the board is saved, and suggests some on a tap), different for each partner: squares from your own habits (★, from the year before), squares that need your partner (♥, all doable at home), 👀 things to spot on screen that you tick by hand, and general ones. No square needs going out or a particular rating. On the yearly board nobody is sent to a language or country they have never picked themselves: a stack of films in one language needs three seen in it (two such stacks at most), K-drama and anime squares need five titles seen, all counted over the whole log, dated or not. A board saved before those rules keeps its other squares and has the rest swapped once. From January 2027 the monthly card is made from the owner's diary (`js/bingo-month.js`): each square is tried on their last three months and only gets on if it would have come up about once a month or more, 👀 squares are common things in what they watch often, and the number of ♥ squares follows how often the two watch together. A card is saved the first time it is shown, so it stays put for the month. Fill the card first to win; progress can be kept secret. Squares tick themselves from the diary.
- **You vs the crowd** (`#/crowd`): your ratings next to the TMDB score saved with each title.
- **Episode ratings** (`#/eps/<id>`, button on a show): every episode coloured by its TMDB score, seen ones marked.
- **Most watched people** (`#/people`) and a toast at 10, 25, 50... titles with the same actor or director.
- **Guess the film** (`#/quiz`): ten questions from your log and your partner's.
- **Blurry poster** (`#/blur`): guess the film as its poster sharpens. A daily round, the same for both of you, with a scoreboard, plus free play.
- **Monthly showdown** (`#/showdown`): hours, titles and episodes against your partner each month; the winner gets a trophy on the shelf.
- **Six degrees** (`#/degrees`): link two actors through films and shows you've seen (or either of you has seen).
- **Watcher personality** (`#/personality`): a card that sums up how you watch, next to your partner's, saved as one picture to share.
- **Fun & games** (`#/fun`): every game and extra in one place; Home has a single button for it.
- **Choose your Home** (`#/layout`): show, hide and reorder Home sections (saved per device).
- **Christmas calendar** (`#/advent`): a door a day from 1 to 24 December with a festive film you haven't seen, and a festive look through December (can be turned off there).
- Films you've seen with no runtime on TMDB count as 105 minutes (`db.filmMinutes`); films not out yet count as nothing and aren't flagged.
- When a new version arrives while the app is open, a bar offers **Update now**.

## Automatic checks

`tests/run.mjs` opens the app in a headless browser with made-up data and a
pretend TMDB and GitHub, opens every page, and checks sync, earlier versions
and the newer features. GitHub runs it on every pull request
(`.github/workflows/check.yml`). To run it yourself: `cd tests && npm install
&& npx playwright install chromium && npm test`.

Each movie you touch gets a snapshot of its TMDB details (runtime, genres,
directors, cast, country, language, IMDb id) so version 2 stats and imports
have what they need, even offline.

## Shared viewing (two people)

Settings → Shared viewing gives one other person their own Reel Log, connected
to yours (`js/partner.js`). Each of you logs your own watches in your own
private repository; each can see the other's seen list, watchlist, ratings and
diary on **You & them** (`#/together`) and on every movie and show page.

- Their log lives in a second private repository in your GitHub account
  (`movie-tracker-data-<name>`), so they need no GitHub account.
- Their sync code can read and write only that repository. A second,
  shared reading code is **Read-only** on both repositories. The app checks
  both before making the invite: the reading code must fail to write, and
  their code must not reach your log.
- The invite link (`#/join/RL1.…`) carries their sync code. Opening it on
  their phone starts their log; their TMDB key and the link back to your log
  come from `settings.json`, which the app writes into their repository.
- On iPhone the Home Screen app has its own storage, separate from Safari, so
  the join page asks to add it to the Home Screen first and paste the code
  there.

### Together features

The "You & <name>" page also has:

- **Movie night**: picks a title from both watchlists (or either, or one), with
  filters for movies or shows, length, genre, "new to both of us" and the
  streaming services you have in Norway. Titles on both lists are picked twice
  as often.
- **Taste match**: a match score from every title you have both rated, exact
  and near matches, averages, who is the tougher critic, what you both loved,
  your biggest disagreements and a genre by genre comparison.
- **Together**: films, episodes and hours watched together, a shared yearly
  goal, breakdowns by year, genre, show and service, and ten couple badges
  with six tiers each.
- **Recommend**: send a title with a note, see what the other did with it,
  and "might like" suggestions both ways, based on each person's ratings by
  genre, director and actor.

Neither person can write the other's log, so everything one sends lives in the
sender's own log (`couple` in reel-log.json) and the other reads it. Watching
together is a diary entry with the other's name under "With"; the other app
offers to log the same entry in one tap.

- **Swipe** (`js/match.js`): each person says yes or no to suggestions on
  their own; only titles you both said yes to show up as matches. Answers are
  never shown to the other person.
- **Rate in secret**: after a film logged with the other's name under "With",
  your rating shows on your own screens at once, but the other person's app
  leaves it out everywhere (`couple.blind`, `match.masked`) until they have
  rated the film too. Then both scores are revealed side by side.

## Everyday shortcuts

- **Next up** on Home: every show you're partway through, one tap logs the
  next episode for today.
- **Undo** on every log, rating, watchlist change and diary edit.
- **Works without signal**: everything is saved on the device first and syncs
  when you're back. TMDB pages you've opened before are kept by the service
  worker, and search falls back to titles already in your log.
- **Trailers** on every title page (YouTube, privacy-enhanced player).
- **Now on your services** (`js/streams.js`): choose your services in
  Settings; once a day the watchlist is checked and Home tells you when a
  title arrives on one of them or leaves one. TMDB has no leaving dates.
- **Watchlist notes and must-sees** (`js/watchnote.js`).

## For fun

- **Head to head** (`#/rank`, `js/rank.js`): pick the better of two titles;
  an Elo score turns the picks (stored as `duels`) into a ranked list.
- **Monthly recap** (`#/recap/2026-11`, `js/recap.js`).
- **Watch order** (`#/order`, `js/order.js`): story and release order for
  big franchises, hand-picked, plus the next film on every collection page.

## TMDB key

Create a free account at themoviedb.org, then copy the API Read Access Token
from Settings → API and paste it into the app's Settings. It is kept in the
browser's localStorage, never in this repository. When sync is on, it is also
saved as `settings.json` in your private storage repository, next to the log,
so a new device only needs the sync code. The most recently saved key wins.

## Run locally

    python3 -m http.server 8000

then open http://localhost:8000.

This product uses the TMDB API but is not endorsed or certified by TMDB.
