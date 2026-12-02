// Intersection search for the main search box: "Yonge & Bloor", "yonge and bloor", "Bloor Yonge", "yonge/bloor", "kennedy ellesm" (partial, either order).
// Pure functions (no DOM, no fetching), node-tested. The names come from the city files (names.json per year, aligned with city.nodes), so it all happens in the browser.
// A name is "A & B" or "A & B & C" (or a single street for a dead end). A query is an intersection query when it has at least TWO name words (words that are not
// street types, directions or "and"): every word must start a word of the name (a one-letter word is a direction and must be a whole word), and the name words must
// reach at least two different streets of the intersection; and when ONE street of the intersection explains every word ("lake shore" fits Lake Shore Blvd W &
// Shore Breeze Dr), it is only an intersection query if the visitor typed a separator (&, "and", /). So "yonge bloor" finds Yonge St & Bloor St W, while "yonge st" or "bloor st w" (one street) finds none.
import { normText } from './ranking.js';

const NOISE = new Set(['and', 'at', 'st', 'ave', 'rd', 'blvd', 'dr', 'cres', 'crt', 'ct', 'ln', 'pl', 'pkwy', 'terr', 'ter', 'trl', 'sq', 'cir', 'crcl', 'gdns', 'gdn', 'mews', 'way', 'hwy', 'e', 'w', 'n', 's']);
const splitParts = (name) => String(name ?? '').split(/\s*(?:&|\/)\s*/).map((p) => normText(p).split(' ').filter(Boolean)).filter((p) => p.length);

/** @param names display names in node order (null while not loaded)  @param counts collisions at each node in the selection  @param ids Centreline intersection ids */
export function buildIxIndex(names, counts, ids) {
  const n = names.length, parts = new Array(n), flat = new Array(n);
  for (let i = 0; i < n; i++) { parts[i] = splitParts(names[i]); flat[i] = ` ${parts[i].map((p) => p.join(' ')).join(' ')}`; }
  return { n, names, counts, ids, parts, flat };
}

/** The query as words ("yonge and bloor" -> yonge, bloor; "&" and "/" separate), and the words that name a street (not a type, direction or "and"). */
export function queryWords(query) {
  const all = normText(query).split(' ').filter((w) => w && w !== 'and' && w !== 'at');
  return { all, named: all.filter((w) => !NOISE.has(w)) };
}
/** Does this text look like two streets? (Used to load the intersection data only when it is needed.) */
export const wantsIntersections = (query) => queryWords(query).named.length >= 2;

const hasWord = (words, t) => (t.length === 1 ? words.includes(t) : words.some((w) => w.startsWith(t)));

/** @returns [{i, id, name, count}] best first: most collisions in the selected years, then name. */
export function searchIx(index, query, limit = 8) {
  const { all, named } = queryWords(query);
  if (!index || named.length < 2) return [];
  const separated = /[&/]|\band\b/i.test(query);
  const hits = [];
  for (let i = 0; i < index.n; i++) {
    const flat = index.flat[i];
    let ok = true;
    for (const t of all) { if (t.length === 1 ? !flat.includes(` ${t} `) && !flat.endsWith(` ${t}`) : !flat.includes(` ${t}`)) { ok = false; break; } }   // quick reject on the whole name
    if (!ok) continue;
    const parts = index.parts[i];
    if (parts.length < 2) continue;
    let reach = 0, common = -1;
    for (const t of named) {
      let m = 0;
      for (let p = 0; p < parts.length; p++) if (hasWord(parts[p], t)) m |= 1 << p;
      if (!m) { ok = false; break; }
      reach |= m; common &= m;
    }
    if (!ok || (reach & (reach - 1)) === 0) continue;                                    // the words reach only one street
    if (common > 0 && !separated) continue;                                              // one street explains all the words: a street name, not two streets
    for (const t of all) if (NOISE.has(t) && !parts.some((w) => hasWord(w, t))) { ok = false; break; }   // type and direction words must be there too
    if (ok) hits.push(i);
  }
  hits.sort((a, b) => (index.counts[b] - index.counts[a]) || String(index.names[a]).localeCompare(String(index.names[b]), 'en'));
  return hits.slice(0, limit).map((i) => ({ i, id: index.ids[i], name: index.names[i], count: index.counts[i] }));
}
