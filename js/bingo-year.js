// The big all-year bingo board, used from 2027 on: 10 x 10, 100 squares, no
// free square, 1 January to 31 December. (js/bingo.js draws it, and still
// makes the small monthly cards and the 2026 card.)
//
// It is meant to take most of a year: nearly half the squares count up ("15
// horror films") and show how far along you are.
//
// The two boards share no square. The pool below is split in two halves by a
// seed both phones work out the same way, and each person's board is drawn
// from their own half, plus squares from their own habits. A habit you share
// goes to whoever watches the larger share of it.
//
// House rules for squares: none may reward giving a rating, need an outing, a
// rewatch, or wait for the other person to do something first. The wording has
// to be clear on its own. Only dated diary entries count.
//
// Before a board is saved, every square that names a country, person, genre,
// theme and so on is checked against that person's log and what can be watched
// in their region (js/bingo-find.js). One without enough unseen titles is left out.
//
// Languages and countries only get on a board when that person has seen
// something from there (see fits), and a board has at most two stacks of films
// in one language. A board made before those rules keeps its other squares.

import * as db from './db.js';
import * as stats from './stats.js';
import { MOVIE_GENRES, TV_GENRES } from './tmdb.js';
import { seenIn } from './bingo-find.js';

export const BIG_FROM = 2027;
export const isBig = (period) => period.length === 4 && Number(period) >= BIG_FROM;
export const SIZE = 10;

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const yearOf = (m) => Number(m?.year) || 0;
const has = (g) => (e) => (e.m?.genres || []).includes(g);
const between = (a, b) => (e) => yearOf(e.m) >= a && yearOf(e.m) <= b;
const all = (...fs) => (e, c) => fs.every((f) => f(e, c));
const runtime = (e) => Number(e.m?.runtime) || 0;
const title = (e) => String(e.m?.title || '');
const lang = (e) => e.m?.originalLanguage || '';
const country = (e) => db.countriesOf(e.m);
const from = (e) => (e.m?.origin?.length ? e.m.origin : e.m?.countries || []);
const idOf = (list, g) => Object.keys(list).find((k) => list[k] === g);
const years = (a, b) => ({ ...(a > 1900 ? { from: `${a}-01-01` } : {}), ...(b < 2099 ? { to: `${b}-12-31` } : {}) });
const people = (m) => [...(m?.directors || []), ...(m?.cast || [])];
const buddy = (e, c) => !!c.buddy && (e.w.with || []).some((n) => norm(n) === norm(c.buddy));
const flag = (cc) => String.fromCodePoint(...[...cc].map((x) => 127397 + x.charCodeAt(0)));
const pad = (n) => String(n).padStart(2, '0');
const dayAfter = (d, n = 1) => { const t = new Date(`${d}T12:00`); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
// The Saturday of a weekend day, or null on a weekday.
const weekendOf = (d) => { const wd = new Date(`${d}T12:00`).getDay(); return wd === 6 ? d : wd === 0 ? dayAfter(d, -1) : null; };

// ---- Squares ------------------------------------------------------------------------
// id, group, icon, text ({buddy} is the partner's name), and how it is counted:
//   of    what to look at: 'film', 'show' (episodes), 'season' (seasons
//         finished), 'finish' (films and seasons finished) or 'any'
//   test  which of those count (all, if left out)
//   need  how many different ones it takes (1 if left out)
//   by    what to count different ones of (titles, if left out)
//   top   count titles for each "by" and use the biggest pile
//   days  a day only counts once it holds this many different titles
//   run   days in a row
//   hand  ticked by hand
//   find  how to look up titles for it (js/bingo-find.js)
// topic: what the square is about, so a habit square never doubles it.

const COUNTRIES = { FR: 'France', DE: 'Germany', ES: 'Spain', IT: 'Italy', DK: 'Denmark', SE: 'Sweden', FI: 'Finland', IS: 'Iceland', PL: 'Poland', CZ: 'the Czech Republic', HU: 'Hungary', RO: 'Romania', GR: 'Greece', TR: 'Turkey', IR: 'Iran', IL: 'Israel', IN: 'India', TH: 'Thailand', ID: 'Indonesia', PH: 'the Philippines', VN: 'Vietnam', CN: 'China', TW: 'Taiwan', HK: 'Hong Kong', AU: 'Australia', NZ: 'New Zealand', ZA: 'South Africa', NG: 'Nigeria', MA: 'Morocco', BR: 'Brazil', MX: 'Mexico', AR: 'Argentina', CL: 'Chile', CO: 'Colombia', IE: 'Ireland', BE: 'Belgium', NL: 'the Netherlands', AT: 'Austria', CH: 'Switzerland', PT: 'Portugal', UA: 'Ukraine', CA: 'Canada' };

const DIRECTORS = ['Alfred Hitchcock', 'Stanley Kubrick', 'Akira Kurosawa', 'Hayao Miyazaki', 'Steven Spielberg', 'Martin Scorsese', 'Quentin Tarantino', 'Christopher Nolan', 'David Fincher', 'Denis Villeneuve', 'Bong Joon Ho', 'Park Chan-wook', 'Wes Anderson', 'Greta Gerwig', 'Joel Coen', 'Ridley Scott', 'James Cameron', 'Billy Wilder', 'Sergio Leone', 'Satoshi Kon', 'Wong Kar-Wai', 'Jane Campion', 'Kathryn Bigelow', 'Sofia Coppola', 'Guillermo del Toro', 'Tim Burton', 'Peter Jackson', 'David Lynch', 'John Carpenter', 'Joachim Trier', 'Charlie Chaplin', 'Edgar Wright', 'Hirokazu Kore-eda', 'Mamoru Hosoda', 'Makoto Shinkai', 'Clint Eastwood', 'Francis Ford Coppola', 'Robert Zemeckis'];

// A genre in one decade: [genre, first year, last year, text].
const ERAS = [
  ['Comedy', 1920, 1949, 'A comedy from before 1950'], ['Comedy', 1960, 1969, 'A comedy from the 60s'], ['Comedy', 1970, 1979, 'A comedy from the 70s'], ['Comedy', 1980, 1989, 'A comedy from the 80s'],
  ['Horror', 1900, 1959, 'A horror film from before 1960'], ['Horror', 1960, 1969, 'A horror film from the 60s'], ['Horror', 1970, 1979, 'A horror film from the 70s'], ['Horror', 1980, 1989, 'A horror film from the 80s'], ['Horror', 1990, 1999, 'A horror film from the 90s'],
  ['Science Fiction', 1950, 1959, 'A sci-fi film from the 50s'], ['Science Fiction', 1960, 1969, 'A sci-fi film from the 60s'], ['Science Fiction', 1970, 1979, 'A sci-fi film from the 70s'], ['Science Fiction', 1980, 1989, 'A sci-fi film from the 80s'],
  ['Western', 1900, 1959, 'A western from before 1960'], ['Western', 1960, 1969, 'A western from the 60s'], ['Western', 1990, 2099, 'A western from 1990 or later'],
  ['Romance', 1900, 1959, 'A romance from before 1960'], ['Romance', 1980, 1989, 'A romance from the 80s'], ['Romance', 1990, 1999, 'A romance from the 90s'],
  ['Animation', 1900, 1959, 'An animated film from before 1960'], ['Animation', 1960, 1979, 'An animated film from the 60s or 70s'], ['Animation', 1980, 1989, 'An animated film from the 80s'],
  ['Thriller', 1960, 1969, 'A thriller from the 60s'], ['Thriller', 1970, 1979, 'A thriller from the 70s'], ['Thriller', 1980, 1989, 'A thriller from the 80s'],
  ['Crime', 1900, 1959, 'A crime film from before 1960'], ['Crime', 1970, 1979, 'A crime film from the 70s'],
  ['War', 1900, 1969, 'A war film from before 1970'], ['War', 1980, 1989, 'A war film from the 80s'],
  ['Adventure', 1900, 1969, 'An adventure film from before 1970'], ['Fantasy', 1980, 1989, 'A fantasy film from the 80s'], ['Music', 1970, 1989, 'A music film from the 70s or 80s'],
  ['Action', 1970, 1979, 'An action film from the 70s'], ['Action', 1980, 1989, 'An action film from the 80s'],
];

// Directors whose films are nearly all in another language than English.
const SPEAKS = { 'Akira Kurosawa': 'ja', 'Hayao Miyazaki': 'ja', 'Satoshi Kon': 'ja', 'Hirokazu Kore-eda': 'ja', 'Mamoru Hosoda': 'ja', 'Makoto Shinkai': 'ja', 'Bong Joon Ho': 'ko', 'Park Chan-wook': 'ko', 'Wong Kar-Wai': 'cn', 'Joachim Trier': 'no' };
const ENGLISH = ['AU', 'NZ', 'IE', 'CA', 'ZA'];

// How many films of a genre make a hard square, and what to call them.
const GENRES = { Comedy: [25, 'comedies'], Horror: [15, 'horror films'], 'Science Fiction': [15, 'sci-fi films'], Thriller: [20, 'thrillers'], Action: [20, 'action films'], Adventure: [15, 'adventure films'], Fantasy: [12, 'fantasy films'], Animation: [15, 'animated films'], Romance: [12, 'romance films'], Crime: [15, 'crime films'], Mystery: [12, 'mystery films'], Family: [12, 'family films'], Documentary: [8, 'documentary films'], War: [6, 'war films'], History: [8, 'history films'], Music: [5, 'music films'], Western: [5, 'westerns'] };
const DECADES = { 1930: 3, 1940: 4, 1950: 5, 1960: 6, 1970: 8, 1980: 12, 1990: 15, 2000: 15, 2010: 20 };
const LANGS = { fr: 5, es: 5, de: 4, it: 4, sv: 4, da: 4, no: 6, ja: 8, ko: 8, hi: 3, cn: 4, zh: 4 };

// Two genres at once: [genre, genre, how many, what to call them].
const MIXES = [
  ['Romance', 'Comedy', 8, 'romantic comedies'], ['Horror', 'Comedy', 4, 'horror comedies'], ['Action', 'Comedy', 8, 'action comedies'], ['Crime', 'Comedy', 6, 'crime comedies'],
  ['Family', 'Comedy', 8, 'family comedies'], ['Fantasy', 'Comedy', 5, 'fantasy comedies'], ['Science Fiction', 'Comedy', 4, 'sci-fi comedies'], ['Crime', 'Thriller', 10, 'crime thrillers'],
  ['Action', 'Thriller', 10, 'action thrillers'], ['Mystery', 'Thriller', 8, 'mystery thrillers'], ['Horror', 'Thriller', 8, 'horror thrillers'], ['Horror', 'Mystery', 5, 'horror mysteries'],
  ['Science Fiction', 'Action', 8, 'sci-fi action films'], ['Science Fiction', 'Thriller', 5, 'sci-fi thrillers'], ['Science Fiction', 'Adventure', 6, 'sci-fi adventures'], ['Action', 'Adventure', 10, 'action adventures'],
  ['Fantasy', 'Adventure', 6, 'fantasy adventures'], ['Romance', 'Drama', 8, 'romantic dramas'], ['Crime', 'Drama', 10, 'crime dramas'], ['Animation', 'Adventure', 6, 'animated adventures'],
];

const THEMES = [
  ['heist', '💰', 3, 'heist films', /heist/, ['heist']], ['vampire', '🧛', 3, 'vampire films', /vampire/, ['vampire']], ['zombie', '🧟', 3, 'zombie films', /zombie/, ['zombie']], ['dino', '🦖', 2, 'dinosaur films', /dinosaur/, ['dinosaur']],
  ['time', '⏳', 4, 'time travel films', /time travel/, ['time travel']], ['hero', '🦸', 8, 'superhero films', /superhero/, ['superhero']], ['fight', '🥋', 4, 'martial arts films', /martial arts/, ['martial arts']], ['footage', '📹', 2, 'found footage films', /found footage/, ['found footage']],
  ['samurai', '⚔️', 2, 'samurai films', /samurai/, ['samurai']], ['spy', '🕵️', 4, 'spy films', /^spy$/, ['spy']], ['robot', '🤖', 4, 'robot films', /robot/, ['robot']], ['musical', '🎶', 5, 'musicals', /musical/, ['musical']],
  ['book', '📚', 20, 'films based on a book', /based on (novel|book)/, ['based on novel or book']], ['comic', '💬', 8, 'films based on a comic or manga', /based on (comic|manga)/, ['based on comic', 'based on manga']], ['true', '📰', 10, 'films based on a true story', /based on true story/, ['based on true story']], ['game', '🎮', 3, 'films based on a video game', /based on video game/, ['based on video game']],
  ['killer', '🔪', 5, 'serial killer films', /serial killer/, ['serial killer']], ['dystopia', '🏚️', 5, 'dystopian films', /dystopia/, ['dystopia']], ['ai', '🧠', 3, 'films about artificial intelligence', /artificial intelligence/, ['artificial intelligence (a.i.)', 'artificial intelligence']], ['monster', '🦑', 3, 'giant monster films', /kaiju|giant monster/, ['giant monster', 'kaiju']], ['slasher', '🩸', 4, 'slasher films', /slasher/, ['slasher']],
];

const wordIn = (re) => (e) => re.test(title(e));
const TITLES = [
  ['number', '🔢', 'A film with a number in the title', wordIn(/\d|\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand|million)\b/i)],
  ['colour', '🎨', 'A film with a colour in the title', wordIn(/\b(red|blue|green|yellow|black|white|pink|purple|orange|gr[ae]y|brown|gold|golden|silver|scarlet)\b/i)],
  ['animal', '🐾', 'A film with an animal in the title', wordIn(/\b(dogs?|cats?|wolf|wolves|lions?|tigers?|bears?|birds?|horses?|foxe?s?|fox|rats?|mouse|mice|monkeys?|apes?|sharks?|snakes?|spiders?|ants?|bees?|dragons?|rabbits?|pigs?|deer|elephants?|fish|ducks?|eagles?|frogs?|panda|penguins?|crow|swan|bull|lambs?|butterfly|lobster)\b/i)],
  ['oneword', '1️⃣', '15 films with a one-word title', (e) => /^\S+$/.test(title(e).trim()), 15],
  ['long', '📏', '3 films with six or more words in the title', (e) => title(e).trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length >= 6, 3],
  ['short', '🤏', 'A film with a title of three letters or fewer', (e) => { const n = (title(e).match(/[\p{L}\p{N}]/gu) || []).length; return n > 0 && n <= 3; }],
  ['question', '❓', 'A film with a question mark in the title', wordIn(/\?/)],
  ['shout', '❗', 'A film with an exclamation mark in the title', wordIn(/!/)],
  ['q', '🇶', 'A film starting with Q', wordIn(/^q/i)], ['x', '❎', 'A film starting with X', wordIn(/^x/i)], ['z', '💤', 'A film starting with Z', wordIn(/^z/i)], ['j', '🎷', 'A film starting with J', wordIn(/^j/i)],
  ['k', '🥝', 'A film starting with K', wordIn(/^k/i)], ['u', '☂️', 'A film starting with U', wordIn(/^u/i)], ['v', '🌋', 'A film starting with V', wordIn(/^v/i)], ['y', '🪀', 'A film starting with Y', wordIn(/^y/i)],
  ['night', '🌙', 'A film with "night" or "dark" in the title', wordIn(/\b(nights?|midnight|dark|darkness|darkest)\b/i)],
  ['love', '❤️', 'A film with "love" in the title', wordIn(/\b(love|loves|loved|lover|lovers|loving)\b/i)],
  ['death', '💀', 'A film with "dead", "death" or "die" in the title', wordIn(/\b(dead|death|deadly|die|dies|dying)\b/i)],
  ['family', '👪', 'A film with a family member in the title', wordIn(/\b(mothers?|fathers?|mom|mum|dad|daddy|sons?|daughters?|sisters?|brothers?|wife|husband|uncle|aunt|grandma|grandpa|godfather|parents?)\b/i)],
  ['royal', '👑', 'A film with a king, queen, prince or princess in the title', wordIn(/\b(kings?|queens?|prince|princess|emperor|empress)\b/i)],
  ['day', '📅', 'A film with a weekday or month in the title', wordIn(/\b((mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|june|july|august|september|october|november|december)\b/i)],
  ['place', '🏙️', 'A film with a city in the title', wordIn(/\b(paris|london|new york|manhattan|tokyo|rome|berlin|vegas|los angeles|chicago|boston|philadelphia|casablanca|venice|moscow|busan|seoul|oslo|dallas|vienna|bruges|barcelona|istanbul|shanghai|chinatown|hollywood|miami|seattle|havana|madrid|dublin|cairo|bangkok|mumbai|delhi|hong kong|marseille|stockholm|copenhagen|munich|budapest|warsaw|amsterdam|sydney)\b/i)],
  ['body', '👁️', 'A film with a body part in the title', wordIn(/\b(eyes?|hands?|heart|hearts|head|face|faces|skin|blood|bones?|feet|foot|legs?|arms?|fingers?|teeth|tooth|brain|mouth|hair)\b/i)],
  ['nature', '🌲', 'A film with sea, river, mountain or forest in the title', wordIn(/\b(sea|ocean|river|mountains?|forest|woods?|lake|island|beach|desert)\b/i)],
  ['season', '❄️', 'A film with a season or weather in the title', wordIn(/\b(spring|summer|autumn|winter|snow|rain|storm|wind|thunder|ice|frozen|sunshine)\b/i)],
  ['the', '🅰️', '25 films starting with "The"', wordIn(/^the\b/i), 25],
  ['colon', '➗', '10 films with a colon in the title', wordIn(/:/), 10],
  ['name', '🌍', 'A film with "world", "earth", "moon" or "star" in the title', wordIn(/\b(worlds?|earth|moon|moonlight|stars?|planet)\b/i)],
  ['house', '🏠', 'A film with a house, castle or hotel in the title', wordIn(/\b(house|home|castle|hotel|motel|mansion|cabin)\b/i)],
];

const BIG = [
  { id: 'finish', icon: '🏁', text: 'Finish 150 titles (films or seasons)', of: 'finish', need: 150 },
  { id: 'films', icon: '🎬', text: 'Watch 100 different films', of: 'film', need: 100 },
  { id: 'countries', icon: '🗺️', text: 'Films from 20 countries', of: 'film', by: country, need: 20 },
  { id: 'langs', icon: '💬', text: 'Films in 12 languages', of: 'film', by: lang, need: 12 },
  { id: 'letters', icon: '🔤', text: 'Films starting with 20 different letters', of: 'film', by: (e) => (norm(title(e)).match(/^[a-z]/) || [])[0], need: 20 },
  { id: 'genres', icon: '🎭', text: 'Films in 16 different genres', of: 'film', by: (e) => e.m?.genres, need: 16 },
  { id: 'director', icon: '🎥', text: '6 films by the same director', of: 'film', by: (e) => (e.m?.directors || []).map((x) => x.name), top: true, need: 6 },
  { id: 'actor', icon: '🌟', text: '8 films with the same actor', of: 'film', by: (e) => (e.m?.cast || []).map((x) => x.name), top: true, need: 8 },
  { id: 'series', icon: '🧩', text: 'Films from 15 different film series', of: 'film', by: (e) => e.m?.collection?.id, need: 15 },
  { id: 'directors', icon: '📣', text: 'Films by 60 different directors', of: 'film', by: (e) => (e.m?.directors || []).map((x) => x.name), need: 60 },
  { id: 'pre2000', icon: '📼', text: '40 films from before 2000', of: 'film', test: (e) => yearOf(e.m) > 0 && yearOf(e.m) < 2000, need: 40, find: { q: years(1900, 1999) } },
  { id: 'run-film', icon: '🔥', text: 'A film every day for 10 days in a row', of: 'film', run: true, need: 10 },
  { id: 'run-any', icon: '📆', text: 'Watch something 30 days in a row', of: 'any', run: true, need: 30 },
  { id: 'weekends', icon: '🛋️', text: 'A film on 10 different weekends', of: 'film', by: (e) => weekendOf(e.w.date), need: 10 },
  { id: 'days', icon: '🗓️', text: 'Films on 75 different days', of: 'film', by: (e) => e.w.date, need: 75 },
  { id: 'doubles', icon: '✌️', text: 'Two films in one day, on 12 days', of: 'film', days: 2, need: 12 },
  { id: 'marathon', icon: '🏃', text: 'Four films in one day', of: 'film', days: 4, need: 1 },
  { id: 'long', icon: '⏱️', text: '12 films over 2½ hours', of: 'film', test: (e) => runtime(e) > 150, need: 12, find: { q: { runtimeMin: 151 } } },
  { id: 'verylong', icon: '🐘', text: '4 films over 3 hours', of: 'film', test: (e) => runtime(e) > 180, need: 4, find: { q: { runtimeMin: 181 } } },
  { id: 'short', icon: '⚡', text: '15 films under 90 minutes', of: 'film', test: (e) => runtime(e) > 0 && runtime(e) < 90, need: 15, find: { q: { runtimeMax: 89 } } },
  { id: 'new', icon: '🆕', text: '15 films released this year', of: 'film', test: (e, c) => String(yearOf(e.m)) === c.year, need: 15, find: { later: true } },
  { id: 'seasons', icon: '📺', text: 'Finish 30 seasons of shows', of: 'season', need: 30 },
  { id: 'oneshow', icon: '📚', text: 'Finish 5 seasons of the same show', of: 'season', by: (e) => e.w.movieId, top: true, need: 5 },
  { id: 'pilots', icon: '🌱', text: 'Start 15 new shows', of: 'show', test: (e) => Number(e.w.season) === 1 && db.parseRanges(e.w.eps).includes(1), need: 15 },
  { id: 'showlands', icon: '🌐', text: 'Shows from 8 countries', of: 'show', by: country, need: 8 },
  { id: 'showlangs', icon: '🗣️', text: 'Finish seasons in 5 languages', of: 'season', by: lang, need: 5 },
  { id: 'longseason', icon: '🧱', text: 'Finish 4 seasons with 20 or more episodes', of: 'season', test: (e) => e.episodes >= 20, need: 4 },
  { id: 'mini', icon: '🍬', text: 'Finish 8 seasons with 8 or fewer episodes', of: 'season', test: (e) => e.episodes <= 8, need: 8 },
  { id: 'oldshow', icon: '📻', text: 'Finish 3 seasons of shows that began before 2000', of: 'season', test: (e) => yearOf(e.m) > 0 && yearOf(e.m) < 2000, need: 3, find: { kind: 'tv', q: years(1900, 1999) } },
  { id: 'newshow', icon: '✨', text: 'Finish 5 seasons of shows that began this year', of: 'season', test: (e, c) => String(yearOf(e.m)) === c.year, need: 5, find: { kind: 'tv', later: true } },
];

// Things to spot on screen. Rarer than on the monthly cards. for: 'any', or a
// kind of viewing the board's owner does a lot of.
const SPOTS = [
  ['chess', '♟️', 'Two people play chess'], ['piano', '🎹', 'Someone plays the piano'], ['karaoke', '🎤', 'Someone sings karaoke'], ['dance', '💃', 'A whole crowd breaks into dance'],
  ['norway', '🇳🇴', 'Someone mentions Norway'], ['quicksand', '🏜️', 'Someone sinks into quicksand'], ['vent', '🌀', 'Someone crawls through an air vent'], ['wrongwire', '✂️', 'Someone has to choose which wire to cut'],
  ['ghost', '👻', 'A ghost talks to someone'], ['bodyswap', '🔄', 'Two people swap bodies'], ['train', '🚂', 'A fight on top of a train'], ['pie', '🥧', 'Someone gets food thrown in their face'],
  ['wig', '🥸', 'Someone wears a fake moustache'], ['letter', '✉️', 'A letter arrives too late'], ['lighthouse', '🗼', 'A lighthouse'], ['submarine', '🌊', 'A scene inside a submarine'],
  ['balloon', '🎈', 'A ride in a hot-air balloon'], ['courtroom', '⚖️', 'Someone shouts "Objection!" in court'], ['elevator', '🛗', 'People get stuck in a lift'], ['prison', '🔓', 'Someone breaks out of prison'],
  ['tattoo', '🖋️', 'Someone gets a tattoo'], ['parachute', '🪂', 'Someone jumps with a parachute'], ['birth', '👶', 'A baby is born somewhere that isn\'t a hospital'], ['lottery', '🎟️', 'Someone wins the lottery'],
  ['haircut', '💇', 'Someone cuts their own hair'], ['bookcase', '📖', 'A secret door behind a bookcase'], ['bar', '🍺', 'A fight that wrecks a whole bar'], ['narrator', '🎙️', 'The narrator turns out to be dead'],
  ['snowglobe', '🔮', 'A snow globe'], ['altar', '💒', 'Someone is left at the altar'],
  ['k-umbrella', '☔', 'Two people share one umbrella', 'kdrama'], ['k-ramyeon', '🍜', 'Someone eats noodles straight from the pot', 'kdrama'], ['k-rooftop', '🏢', 'Someone lives in a rooftop flat', 'kdrama'], ['k-chaebol', '💼', 'The heir of a rich company falls for someone poor', 'kdrama'], ['k-shower', '🩹', 'Someone puts a plaster on another\'s wound', 'kdrama'], ['k-contract', '📝', 'A fake relationship with a contract', 'kdrama'],
  ['a-nosebleed', '👃', 'A nosebleed played for laughs', 'anime'], ['a-festival', '🎆', 'A summer festival with fireworks', 'anime'], ['a-council', '🏫', 'A student council with far too much power', 'anime'], ['a-isekai', '🌀', 'Someone ends up in another world', 'anime'], ['a-mecha', '🦾', 'Someone pilots a giant robot', 'anime'], ['a-window', '🪟', 'The main character sits by the classroom window', 'anime'],
  ['r-alliance', '🤝', 'Two people make a secret alliance', 'reality'], ['r-drink', '🥂', 'Someone throws a drink', 'reality'], ['r-return', '🚪', 'Someone who left comes back', 'reality'], ['r-propose', '💍', 'A proposal on a reality show', 'reality'], ['r-mic', '🎧', 'Someone forgets their microphone is on', 'reality'], ['r-tie', '🗳️', 'A vote ends in a tie', 'reality'],
];

const seenBy = (st, key, day) => !!st && (!!st.library?.[key]?.seen || (st.watches || []).some((w) => w.movieId === key && w.date && w.date < day));
const TOGETHER = [
  { id: 'films', icon: '🍿', text: '15 films with {buddy}', of: 'film', need: 15 },
  { id: 'seasons', icon: '📺', text: 'Finish 5 seasons with {buddy}', of: 'season', need: 5 },
  { id: 'horror', icon: '😱', text: '4 horror films with {buddy}', of: 'film', test: has('Horror'), need: 4, find: { q: { genre: 27 } } },
  { id: 'comedy', icon: '😂', text: '6 comedies with {buddy}', of: 'film', test: has('Comedy'), need: 6, find: { q: { genre: 35 } } },
  { id: 'animation', icon: '🖍️', text: '4 animated films with {buddy}', of: 'film', test: has('Animation'), need: 4, find: { q: { genre: 16 } } },
  { id: 'doc', icon: '🎞️', text: '2 documentaries with {buddy}', of: 'any', test: has('Documentary'), need: 2, find: { q: { genre: 99 } } },
  { id: 'old', icon: '📼', text: '5 films from before 2000 with {buddy}', of: 'film', test: (e) => yearOf(e.m) > 0 && yearOf(e.m) < 2000, need: 5, find: { q: years(1900, 1999) } },
  { id: 'classic', icon: '🎩', text: 'A film from before 1970 with {buddy}', of: 'film', test: (e) => yearOf(e.m) > 0 && yearOf(e.m) < 1970, find: { q: years(1900, 1969) } },
  { id: 'countries', icon: '🗺️', text: 'Films from 6 countries with {buddy}', of: 'film', by: country, need: 6 },
  { id: 'foreign', icon: '💬', text: '5 films not in English with {buddy}', of: 'film', test: (e) => lang(e) && lang(e) !== 'en', need: 5 },
  { id: 'double', icon: '✌️', text: 'Two films in one day with {buddy}', of: 'film', days: 2 },
  { id: 'evenings', icon: '🌆', text: 'Watch with {buddy} on 40 different days', of: 'any', by: (e) => e.w.date, need: 40 },
  { id: 'long', icon: '⏱️', text: '2 films over 2½ hours with {buddy}', of: 'film', test: (e) => runtime(e) > 150, need: 2, find: { q: { runtimeMin: 151 } } },
  { id: 'thriller', icon: '🔦', text: '5 thrillers with {buddy}', of: 'film', test: has('Thriller'), need: 5, find: { q: { genre: 53 } } },
  { id: 'scifi', icon: '🚀', text: '4 sci-fi films with {buddy}', of: 'film', test: has('Science Fiction'), need: 4, find: { q: { genre: 878 } } },
  { id: 'new', icon: '🎁', text: '8 films new to you both, together', of: 'film', test: (e, c) => !e.rewatch && !seenBy(c.other, e.w.movieId, e.w.date), need: 8, find: { q: {} } },
  { id: 'pilots', icon: '🌱', text: 'Start 4 new shows with {buddy}', of: 'show', test: (e) => Number(e.w.season) === 1 && db.parseRanges(e.w.eps).includes(1), need: 4 },
];

export const POOL = [
  ...Object.entries(COUNTRIES).map(([cc, name]) => ({ id: `y:c:${cc}`, land: cc, group: 'country', icon: flag(cc), text: `A film from ${name}`, of: 'film', test: (e) => from(e).includes(cc), find: { q: { origin: cc } } })),
  ...DIRECTORS.map((n) => ({ id: `y:d:${norm(n)}`, speaks: SPEAKS[n], group: 'director', icon: '🎥', text: `2 films directed by ${n}`, of: 'film', test: (e) => (e.m?.directors || []).some((d) => norm(d.name) === norm(n)), need: 2, find: { director: n } })),
  ...ERAS.map(([g, a, b, text]) => ({ id: `y:e:${norm(g)}${a}`, group: 'era', icon: '🎞️', text, of: 'film', test: all(has(g), between(a, b)), find: { q: { genre: idOf(MOVIE_GENRES, g), ...years(a, b) } } })),
  ...Object.entries(GENRES).map(([g, [need, name]]) => ({ id: `y:g:${norm(g)}`, topic: `g:${g}`, group: 'count', icon: '🎭', text: `${need} ${name}`, of: 'film', test: has(g), need, find: { q: { genre: idOf(MOVIE_GENRES, g) } } })),
  ...MIXES.map(([a, b, need, name]) => ({ id: `y:m:${norm(a)}${norm(b)}`, group: 'count', icon: '🎭', text: `${need} ${name}`, of: 'film', test: all(has(a), has(b)), need, find: { q: { genre: `${idOf(MOVIE_GENRES, a)},${idOf(MOVIE_GENRES, b)}` } } })),
  ...Object.entries(DECADES).map(([d, need]) => ({ id: `y:dec:${d}`, topic: `dec:${d}`, group: 'count', icon: '🕰️', text: `${need} films from the ${d}s`, of: 'film', test: between(Number(d), Number(d) + 9), need, find: { q: years(Number(d), Number(d) + 9) } })),
  ...Object.entries(LANGS).map(([l, need]) => ({ id: `y:l:${l}`, stack: l, topic: `lang:${l}`, group: 'count', icon: '💬', text: `${need} films in ${l === 'zh' ? 'Mandarin' : stats.languageName(l === 'cn' ? 'yue' : l)}`, of: 'film', test: (e) => lang(e) === l, need, find: { q: { lang: l } } })),
  ...THEMES.map(([id, icon, need, name, re, keywords]) => ({ id: `y:k:${id}`, group: 'theme', icon, text: `${need} ${name}`, of: 'film', test: (e) => (e.m?.kw || []).some((k) => re.test(k)), need, find: { keywords } })),
  ...TITLES.map(([id, icon, text, test, need]) => ({ id: `y:t:${id}`, group: 'title', icon, text, of: 'film', test, need, find: { scan: true } })),
  ...BIG.map((x) => ({ ...x, id: `y:b:${x.id}`, group: 'big' })),
  ...SPOTS.map(([id, icon, text, kind = 'any']) => ({ id: `y:s:${id}`, group: 'spot', icon, text, for: kind, hand: true })),
  ...TOGETHER.map((x) => ({ ...x, id: `y:w:${x.id}`, group: 'together', test: x.test ? all(buddy, x.test) : buddy })),
].map((x) => ({ need: 1, ...x, need: x.need || 1, kind: x.group === 'spot' ? 'spot' : x.group === 'together' ? 'together' : 'any' }));
// Only used when so many squares aren't doable that a board would have gaps.
// They can always be done, and the two boards get different numbers.
const FILL = Array.from({ length: 180 }, (_, i) => ({ id: `y:f:${i}`, group: 'big', kind: 'any', icon: '🏁', text: `Finish ${6 + i * 3} titles (films or seasons)`, of: 'finish', need: 6 + i * 3 })).filter((x) => x.need !== 150);
export const isFill = (x) => x.id.startsWith('y:f:');
const BY_ID = new Map([...POOL, ...FILL].map((x) => [x.id, x]));

// In the order the list shows them. Spot it comes first: it has to be remembered while watching and ticked by hand.
export const GROUPS = { spot: 'Spot it on screen', mine: 'From what you usually watch', together: 'Together', big: 'Milestones', count: 'Stacks of films', country: 'Around the world', director: 'Directors', era: 'Back in time', theme: 'Themes', title: 'Title hunt' };
// Squares of each kind on a board: 100 in all.
const QUOTA = { mine: 12, together: 7, big: 12, count: 11, country: 10, director: 8, era: 11, theme: 9, title: 10, spot: 10 };

const MAX_STACKS = 2; // stacks of films in one language on a board

// ---- What someone has seen -------------------------------------------------------------

// Languages, countries and kinds of viewing in a whole log, dated or not. The
// diary alone isn't enough: most of a long log has no date.
export function taste(state) {
  const t = { films: new Map(), shows: new Map(), lands: new Set(), filmLands: new Set(), showLands: new Set(), anime: 0, kdrama: 0 };
  const add = (map, k) => k && map.set(k, (map.get(k) || 0) + 1);
  for (const key of seenIn(state)) {
    const m = state?.movies?.[key];
    if (!m) continue;
    const l = m.originalLanguage || '', tv = db.isTv(key), genres = m.genres || [];
    add(tv ? t.shows : t.films, l);
    // An American film partly made in Hungary doesn't make anyone a fan of Hungarian films.
    for (const cc of from({ m })) if (l !== 'en' || ENGLISH.includes(cc)) t.lands.add(cc);
    for (const cc of db.countriesOf(m)) (tv ? t.showLands : t.filmLands).add(cc);
    if (l === 'ja' && genres.includes('Animation')) t.anime++;
    if (tv && l === 'ko' && !genres.includes('Reality')) t.kdrama++;
  }
  return t;
}
const filmsIn = (t, l) => t.films.get(l) || 0, showsIn = (t, l) => t.shows.get(l) || 0;
// Something someone really watches, not a single K-drama they once tried.
const regular = (n) => n >= 5;

// Kinds of viewing with their own spot squares. reality: found in the diary.
export function spotKindsOf(state, reality) {
  const t = taste(state);
  return new Set(['any', ...(regular(t.kdrama) ? ['kdrama'] : []), ...(regular(t.anime) ? ['anime'] : []), ...(reality ? ['reality'] : [])]);
}

// Is this square for someone who has seen this? Nobody is sent to a language
// or country they have never picked themselves.
function fits(x, me, them) {
  const t = me.taste;
  if (x.stack) return filmsIn(t, x.stack) >= 3;
  if (x.land) return t.lands.has(x.land) || ENGLISH.includes(x.land);
  if (x.speaks) return filmsIn(t, x.speaks) + showsIn(t, x.speaks) > 0;
  if (x.group === 'spot') return !x.for || me.kinds.has(x.for);
  const [kind, v] = x.group === 'mine' ? split(x.id) : [];
  if (kind === 'lang') return filmsIn(t, v) >= 3;
  if (kind === 'tvlang') return regular(showsIn(t, v));
  switch (x.id) {
    case 'y:b:countries': return t.filmLands.size >= x.need;
    case 'y:b:langs': return t.films.size >= x.need;
    case 'y:b:showlands': return t.showLands.size >= x.need;
    case 'y:b:showlangs': return t.shows.size >= x.need;
    case 'y:k:samurai': return filmsIn(t, 'ja') > 0;
    case 'y:w:countries': return [me, them].every((p) => !p || p.taste.filmLands.size >= x.need);
    case 'y:w:foreign': return [me, them].every((p) => !p || [...p.taste.films].reduce((n, [l, k]) => n + (l === 'en' ? 0 : k), 0) >= 3);
    default: return true;
  }
}

// ---- Squares from habits --------------------------------------------------------------

const TV_NAME = { Reality: 'reality shows', Documentary: 'documentary shows', Kids: 'kids shows', Animation: 'animated shows', Comedy: 'comedy shows', Crime: 'crime shows', Mystery: 'mystery shows', Family: 'family shows', 'Action & Adventure': 'action and adventure shows', 'Sci-Fi & Fantasy': 'sci-fi and fantasy shows', 'War & Politics': 'war and politics shows', Talk: 'talk shows', Soap: 'soaps' };
const CAP = { person: 4, svc: 2, tvlang: 2, tvg: 3, lang: 2, g: 3, dec: 2 };
const split = (hid) => { const [, kind, ...rest] = hid.split(':'); return [kind, rest.join(':')]; };

function habitRule(kind, v) {
  switch (kind) {
    case 'tvlang': return { of: 'season', icon: '📺', test: (e) => lang(e) === v, find: { kind: 'tv', q: { lang: v } } };
    case 'tvg': return { of: 'season', icon: '📺', test: has(v), find: { kind: 'tv', q: { genre: idOf(TV_GENRES, v) } } };
    case 'lang': return { of: 'film', icon: '💬', test: (e) => lang(e) === v, find: { q: { lang: v } } };
    case 'g': return { of: 'film', icon: '🎭', test: has(v), find: { q: { genre: idOf(MOVIE_GENRES, v) } } };
    case 'dec': return { of: 'film', icon: '🕰️', test: between(Number(v), Number(v) + 9), find: { q: years(Number(v), Number(v) + 9) } };
    case 'person': return { of: 'film', icon: '🌟', test: (e) => people(e.m).some((x) => String(x?.id) === v), find: { person: Number(v) } };
    case 'svc': return { of: 'finish', icon: '📡', test: (e) => norm(e.w.service) === norm(v) };
    default: return { of: 'film', icon: '⭐', test: () => false };
  }
}
const habitSquare = (id, text, need) => ({ id, text, need, group: 'mine', kind: 'mine', topic: id.slice(3), ...habitRule(...split(id)) });

// Someone's habits (from bingo.js) as big squares, most watched first. A person
// needs at least three films in the log to count as a habit.
function habitSquares({ habits: diary, state, taste: t }) {
  // The language they watch most shows in counts even if the diary is too new to show it.
  const top = [...t.shows].filter(([l, n]) => l !== 'en' && regular(n)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const topId = `p:tvlang:${top}`;
  const habits = top ? [diary.find((h) => h.id === topId) || { id: topId, n: 0 }, ...diary.filter((h) => h.id !== topId)] : diary;
  const known = new Map();
  for (const [key, m] of Object.entries(state?.movies || {})) if (!db.isTv(key)) for (const id of new Set(people(m).map((p) => p?.id))) known.set(String(id), (known.get(String(id)) || 0) + 1);
  const total = habits.reduce((n, h) => n + h.n, 0) || 1;
  const out = [];
  for (const h of habits) {
    const [kind, v] = split(h.id);
    let need, text;
    if (kind === 'person') { if ((known.get(v) || 0) < 3) continue; need = 3; text = `3 films with ${h.text.replace(/^Something with /, '')}`; }
    else if (kind === 'svc') { need = 25; text = `Finish 25 titles on ${v}`; }
    else if (kind === 'tvlang') { need = 5; text = `Finish 5 seasons of ${stats.languageName(v)}-language shows`; }
    else if (kind === 'tvg') { if (!idOf(TV_GENRES, v)) continue; need = 6; text = `Finish 6 seasons of ${TV_NAME[v] || `${v.toLowerCase()} shows`}`; }
    else if (kind === 'lang') { need = Math.ceil((LANGS[v] || 4) * 1.5); text = `${need} films in ${v === 'cn' ? 'Cantonese' : v === 'zh' ? 'Mandarin' : stats.languageName(v)}`; }
    else if (kind === 'g') { const g = GENRES[v]; if (!g) continue; need = Math.ceil(g[0] * 1.4); text = `${need} ${g[1]}`; }
    else if (kind === 'dec') { need = Math.ceil((DECADES[v] || 20) * 1.4); text = `${need} films from the ${v}s`; }
    else continue;
    // A language you both watch goes to whoever has seen most in it, the rest to the larger share.
    const share = kind === 'lang' ? filmsIn(t, v) : kind === 'tvlang' ? showsIn(t, v) : h.n / total;
    out.push({ ...habitSquare(`y${h.id}`, text, need), share, first: h.id === topId });
  }
  return out.filter((x) => fits(x, { taste: t }));
}

// ---- Building the two boards -------------------------------------------------------------

const topicOf = (id) => (id.startsWith('yp:') ? id.slice(3) : BY_ID.get(id)?.topic);

const needsCheck = (x) => !!x.find && !x.find.later;

// The half of the pool this person's board is drawn from, and both people's habits.
function pools(period, me, them, { seeded, shuffleWith }) {
  const first = !them || me.seed <= them.seed;
  // Split the pool: every other square of each group, in an order both share.
  const deal = shuffleWith(seeded(`big:${period}:${them ? [me.seed, them.seed].sort().join('+') : me.seed}`));
  const half = {};
  for (const g of Object.keys(QUOTA)) {
    const kinds = [...new Set(POOL.filter((x) => x.group === g).map((x) => x.for || ''))];
    // Split each kind of spot square on its own, so both get some of theirs.
    half[g] = kinds.flatMap((k) => deal(POOL.filter((x) => x.group === g && (x.for || '') === k)).filter((_, i) => !them || (i % 2 === 0) === first));
  }
  for (const g of Object.keys(half)) half[g] = half[g].filter((x) => fits(x, me, them));
  const mineAll = habitSquares(me);
  const theirsAll = them ? habitSquares(them) : [];
  return { half, first, mineAll, theirsAll };
}

// A saved board made before the rules in fits, and what it keeps: every square
// that follows them, and any that is already done.
export const outdated = (saved) => !!saved && saved.v !== V;
function keptOf(p, other) {
  if (!p?.saved) return [];
  const squares = unpack(p.saved).squares;
  if (!outdated(p.saved)) return squares;
  let stacks = 0;
  return squares.filter((x) => p.done?.has(x.id) || (fits(x, p, other) && (!x.stack || ++stacks <= MAX_STACKS)));
}

// The squares to check before making this person's board: their half of the
// pool and their strongest habits (a few more than fit).
export function candidates(period, me, them, tools) {
  const { half, mineAll } = pools(period, me, them, tools);
  const n = {}, kept = new Set(keptOf(me, them).map((x) => x.id));
  const habits = mineAll.filter((x) => { const k = split(x.id)[0]; return (n[k] = (n[k] || 0) + 1) <= CAP[k] * 3; });
  return [...habits, ...Object.entries(half).filter(([g]) => g !== 'together' || them).flatMap(([, xs]) => xs)].filter((x) => needsCheck(x) && !kept.has(x.id));
}

// me and them: { state, seed, habits, kinds, taste, saved, done }, them null when
// alone. done: ids of the squares ticked on a saved board.
// Both phones get the same answer whoever asks. tools: { seeded, shuffleWith }.
// ok: ids of squares found doable (see candidates), or null when unchecked.
// With an outdated board saved, only the squares it can't keep are swapped.
export function build(period, me, them, { seeded, shuffleWith }, ok = null) {
  const { half, first, mineAll, theirsAll } = pools(period, me, them, { seeded, shuffleWith });
  const theirs = keptOf(them, me), settled = theirs.length > 0 && !outdated(them.saved);
  const savedIds = new Set(theirs.map((q) => q.id));
  const old = outdated(me.saved) ? unpack(me.saved).squares : [];
  const kept = keptOf(old.length ? me : null, them).filter((x) => me.done?.has(x.id) || !savedIds.has(x.id));
  const keptIds = new Set(kept.map((x) => x.id));
  const can = (x) => keptIds.has(x.id) || !ok || !needsCheck(x) || ok.has(x.id);
  const share = (list) => new Map(list.map((x) => [x.topic, x.share]));
  const pickHabits = (list, other, wins, taken) => {
    const o = share(other), n = {};
    return list.filter((x) => {
      if (taken.has(x.topic)) return false;
      const s = o.get(x.topic);
      if (s != null && (x.share < s || (x.share === s && !wins))) return false;
      const k = split(x.id)[0];
      return (n[k] = (n[k] || 0) + 1) <= CAP[k];
    }).slice(0, QUOTA.mine);
  };
  const taken = new Set([...savedIds].map(topicOf).filter(Boolean));
  const mine = pickHabits(mineAll.filter(can), settled ? [] : theirsAll, first, taken);
  if (them && !settled) for (const x of pickHabits(theirsAll, mineAll, !first, new Set())) taken.add(x.topic);
  for (const x of [...mine, ...kept]) if (x.topic) taken.add(x.topic);

  const shuffle = shuffleWith(seeded(`big:${period}:${me.seed}`));
  const stay = [], fresh = [], spare = [], spots = [];
  for (const g of Object.keys(QUOTA)) {
    const was = kept.filter((x) => x.group === g).sort((a, b) => !!me.done?.has(b.id) - !!me.done?.has(a.id));
    const limit = Math.max(QUOTA[g], was.length);
    const add = (list) => { for (const [i, x] of list.entries()) (i >= limit ? (g === 'spot' ? spots : spare) : keptIds.has(x.id) ? stay : fresh).push(x); };
    if (g === 'mine') {
      // A habit that is on the board in another way ("15 horror films") isn't added again.
      const on = new Set(kept.map((x) => x.topic).filter(Boolean));
      const more = mine.filter((x) => !on.has(x.topic)), must = more.filter((x) => x.first);
      for (const x of [...was.filter((y) => me.done?.has(y.id)), ...must, ...was.filter((y) => !me.done?.has(y.id)), ...more.filter((y) => !y.first)].slice(0, limit)) (keptIds.has(x.id) ? stay : fresh).push(x);
      continue;
    }
    if (g === 'together' && !them) { stay.push(...was); continue; }
    let stacks = was.filter((x) => x.stack).length;
    const more = shuffle(half[g].filter((x) => can(x) && !keptIds.has(x.id) && !savedIds.has(x.id) && !(x.topic && taken.has(x.topic)))).filter((x) => !x.stack || ++stacks <= MAX_STACKS);
    if (g === 'spot') {
      // Up to four from what this person watches a lot, some of each kind, the rest for anything.
      const all2 = [...was, ...more], special = [];
      const byKind = [...me.kinds].filter((k) => k !== 'any').map((k) => all2.filter((x) => x.for === k));
      for (let i = 0; byKind.some((xs) => xs[i]); i++) for (const xs of byKind) if (xs[i]) special.push(xs[i]);
      add([...new Set([...was.filter((x) => me.done?.has(x.id)), ...special.slice(0, 4), ...all2])]);
    } else if (g === 'together') add([...was, ...more].slice(0, limit));
    else add([...was, ...more]);
  }
  // Short of habits (a new log), alone, or many squares not doable: fill up from the rest.
  const total = SIZE * SIZE;
  const short = (g) => old.filter((x) => x.group === g).length - kept.filter((x) => x.group === g).length;
  const picks = [...stay, ...fresh.sort((a, b) => short(b.group) - short(a.group))].slice(0, total);
  const rest = [...shuffle(spare), ...shuffle(spots)];
  // A language stack left over is only for a board with fewer than it may have.
  let stacks = picks.filter((x) => x.stack).length;
  picks.push(...rest.filter((x) => !x.stack || ++stacks <= MAX_STACKS).slice(0, total - picks.length));
  const on = new Set(picks.map((x) => x.id));
  picks.push(...FILL.filter((x) => (Number(x.id.slice(4)) % 2 === 0) === first && !on.has(x.id) && !savedIds.has(x.id)).slice(0, total - picks.length));
  if (!old.length) return { size: SIZE, big: true, squares: shuffle(picks) };
  // The squares that stay keep their place.
  const ids = new Set(old.map((x) => x.id)), placed = new Set(picks.map((x) => x.id));
  const news = picks.filter((x) => !ids.has(x.id));
  return { size: SIZE, big: true, squares: old.map((x) => (placed.has(x.id) ? x : news.shift())) };
}

// v: which rules a board was made with (see outdated).
const V = 2;
// checked: made from squares found doable. A board without it (from the first
// version of the app that had this board) is made again.
export const pack = (crd) => ({ size: crd.size, checked: true, v: V, squares: crd.squares.map((x) => ({ id: x.id, text: x.text, need: x.need })) });
export const unpack = (saved) => ({
  size: saved.size, big: true,
  squares: saved.squares.map((q) => (q.id.startsWith('yp:') ? habitSquare(q.id, q.text, q.need || 1) : BY_ID.get(q.id) || { id: q.id, text: q.text, need: 1, group: 'big', kind: 'any', icon: '⭐', of: 'film', test: () => false })),
});

// ---- Counting ----------------------------------------------------------------------------

// Seasons finished in the period: the diary entry that saw the last missing
// episode of a fully aired season. A season already finished earlier counts
// again only when all of it is watched again.
export function seasonsFinished(state, es, period) {
  const seen = new Map(); // "show|season" -> { all: seen so far, now: seen in the period, full, before }
  const at = (key, n) => {
    const k = `${key}|${n}`;
    if (!seen.has(k)) seen.set(k, { all: new Set(db.parseRanges(state.library?.[key]?.eps?.[n]?.r)), now: new Set() });
    return seen.get(k);
  };
  for (const w of state.watches || []) if (db.isTv(w.movieId) && w.date && w.date < `${period}-01-01`) for (const x of db.parseRanges(w.eps)) at(w.movieId, Number(w.season)).all.add(x);
  const out = [];
  for (const e of es) {
    if (!db.isTv(e.w.movieId)) continue;
    const n = Number(e.w.season), s = e.m?.seasons?.find((x) => x.n === n), eps = s?.episodes || 0;
    if (!n || !eps || db.airedCount(e.m, n) < eps) continue;
    const r = at(e.w.movieId, n);
    const full = (set) => { for (let i = 1; i <= eps; i++) if (!set.has(i)) return false; return true; };
    if (r.before == null) r.before = full(r.all);
    for (const x of db.parseRanges(e.w.eps)) { r.all.add(x); r.now.add(x); }
    if (!r.done && full(r.before ? r.now : r.all)) { r.done = true; out.push({ ...e, season: n, episodes: eps }); }
  }
  return out;
}

// { got: { squareId: entry that finished it }, prog: { squareId: { n, need, keys } } }
// for one log. es: the period's diary entries, oldest first. marks: hand ticks.
export function score(crd, es, { state, period, ctx, marks }) {
  const film = es.filter((e) => !db.isTv(e.w.movieId));
  const season = seasonsFinished(state, es, period);
  const order = new Map(es.map((e, i) => [e.w.id, i]));
  const src = { any: es, film, show: es.filter((e) => db.isTv(e.w.movieId)), season, finish: [...film, ...season].sort((a, b) => order.get(a.w.id) - order.get(b.w.id)) };
  const got = {}, prog = {};
  for (const sq of crd.squares) {
    if (sq.hand) {
      const m = marks[`${period}|${sq.id}`];
      if (m && !m.off && m.date) got[sq.id] = { hand: true, w: { movieId: m.key || '', date: m.date } };
      prog[sq.id] = { n: got[sq.id] ? 1 : 0, need: 1, keys: [] };
      continue;
    }
    const piles = new Map(), done = new Set(), titles = new Set();
    let n = 0, best = null;
    for (const e of src[sq.of] || []) {
      if (sq.test && !sq.test(e, ctx)) continue;
      const item = e.season ? `${e.w.movieId}|${e.season}` : e.w.movieId;
      const put = (k) => { if (!piles.has(k)) piles.set(k, new Set()); piles.get(k).add(item); return piles.get(k); };
      if (sq.days) { if (put(e.w.date).size >= sq.days) done.add(e.w.date); n = done.size; }
      else if (sq.run) {
        done.add(e.w.date);
        let len = 1;
        for (let d = e.w.date; done.has(d = dayAfter(d, -1));) len++;
        n = Math.max(n, len);
      } else {
        const by = sq.by ? [].concat(sq.by(e, ctx) ?? []).filter((k) => k !== '' && k != null) : [item];
        if (!by.length) continue;
        for (const k of by) { const p = put(k); if (sq.top && p.size > n) { n = p.size; best = p; } }
        if (!sq.top) n = piles.size;
      }
      titles.add(e.w.movieId);
      if (n >= sq.need) { got[sq.id] = e; break; }
    }
    prog[sq.id] = { n: Math.min(n, sq.need), need: sq.need, keys: sq.top ? [...new Set([...(best || [])].map((k) => k.split('|')[0]))] : [...titles] };
  }
  return { got, prog };
}
