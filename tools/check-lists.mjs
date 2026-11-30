// Lists any film that appears in more than one must-watch list.
// Run from the repository root: node tools/check-lists.mjs
import * as MW from '../js/must-watch.js';

const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const where = new Map();
for (const [name, list] of Object.entries(MW)) {
  if (!Array.isArray(list)) continue;
  console.log(`${name.padEnd(14)} ${list.length} films`);
  for (const [title, year] of list) {
    const k = `${norm(title)} ${year}`;
    where.set(k, [...(where.get(k) || []), name]);
  }
}
const dupes = [...where].filter(([, names]) => names.length > 1);
for (const [k, names] of dupes) console.log(`In two lists: ${k} -> ${names.join(', ')}`);
console.log(dupes.length ? `${dupes.length} repeated` : 'No film is in two lists.');
process.exit(dupes.length ? 1 : 0);
