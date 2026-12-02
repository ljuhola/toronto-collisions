// Loads the street index (when the street search is first used) and one street's lines (one file per first letter). Both are cached; a failure is not cached.
import { indexStreets, chunkKey } from './streets.js';

const cache = new Map();
async function getJson(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); }).catch((e) => { cache.delete(url); throw e; }));
  }
  return cache.get(url);
}

let indexed = null;
/** The street index, searchable (about 93 KB gzipped). */
export async function loadStreetIndex() {
  const raw = await getJson('data/streets/index.json');
  if (!raw || raw.v !== 1 || !Array.isArray(raw.streets)) throw new Error('The street index file is not in the expected format.');
  return (indexed ??= indexStreets(raw.streets));
}

/** The pieces of one street: [{k (km shown), f (km in the piece), e [end, end], c [[lon, lat], ...]}], longest first. */
export async function loadStreetPieces(street) {
  const chunk = await getJson(`data/streets/lines-${chunkKey(street.name)}.json`);
  const pieces = chunk?.[street.slug];
  if (!Array.isArray(pieces) || !pieces.length) throw new Error(`The lines of ${street.name} are missing from the street data.`);
  return pieces;
}
