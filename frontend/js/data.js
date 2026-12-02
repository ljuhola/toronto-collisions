import { decodeCity } from './cityfile.js';
import { prepareBoundary } from './boundary.js';
import { mergeCities, mergeNames, mergeDocs } from './citymerge.js';

// Fetch + cache corridor JSON: geometry once per corridor, collisions once per corridor and year.
const cache = new Map();
async function getJson(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.json();
    }).catch((e) => { cache.delete(url); throw e; }));
  }
  return cache.get(url);
}
export const loadIndex = () => getJson('data/corridors/index.json');
/** One doc shaped like the old single file, so the rest of the app is unchanged: geometry + that year's collisions. */
export async function loadCorridor(slug, year) {
  const base = `data/corridors/${encodeURIComponent(slug)}`;
  const [geo, yr] = await Promise.all([getJson(`${base}/geometry.json`), getJson(`${base}/${Number(year)}.json`)]);
  return { ...geo, year: yr.year, collisions: yr.collisions, stats: yr.stats };
}

/** Display names of the intersections (city/{year}.names.json), in the city file's node order. Loaded lazily when an intersection panel first opens. */
const namesCache = new Map();
export function loadNamesDoc(year) {
  const y = Number(year);
  if (!namesCache.has(y)) {
    namesCache.set(y, getJson(`data/city/${y}.names.json`).catch((e) => { namesCache.delete(y); throw e; }));
  }
  return namesCache.get(y);
}

/** The names, if (and only if) the file belongs to this city file: same year, same intersections (count, first id, last id, sum of ids). A mismatch would
 *  show wrong names, so it is an error with a readable message rather than a silent mix-up. */
export function checkedNames(doc, city) {
  const c = city.header.nodes_check, d = doc?.check;
  const same = doc && d && doc.year === city.year && Array.isArray(doc.names) && doc.names.length === city.nodes.n
    && d.count === c.count && d.first_id === c.first_id && d.last_id === c.last_id && d.id_sum === c.id_sum;
  if (!same) {
    throw Object.assign(new Error(`The intersection names file does not match the city data file (names for ${d?.count ?? '?'} intersections, data for ${c.count}). The two are out of sync: reload the page, or rebuild both with scripts/build_city.py.`), { name: 'NamesMismatchError' });
  }
  return doc.names;
}

/** The city collision file for one year (binary; decoded and validated by cityfile.js, which throws a readable CityFileError on a bad marker/version). Cached. */
const cityCache = new Map();
export function loadCity(year) {
  const y = Number(year);
  if (!cityCache.has(y)) {
    cityCache.set(y, fetch(`data/city/${y}.bin`)
      .then((r) => { if (!r.ok) throw new Error(`data/city/${y}.bin: HTTP ${r.status}`); return r.arrayBuffer(); })
      .then(decodeCity)
      .catch((e) => { cityCache.delete(y); throw e; }));
  }
  return cityCache.get(y);
}

/** Every intersection with a collision in any built year: {v, years:[first, last], n, ids (ascending), names, lon, lat (degrees * 1e5)}. Loaded lazily by the search (about 250 KB gzipped). */
export const loadAllIntersections = () => getJson('data/city/intersections.json');

/** Simplified overview lines of every corridor (for the city map). Not essential: callers treat a failure as "no lines". */
export const loadCorridorLines = () => getJson('data/corridors/lines.json');

/** The City of Toronto outline (route coverage and the limits of start/end points). A failure returns null: callers say that the limits could not be checked. */
let boundaryP = null;
export function loadBoundary() {
  if (!boundaryP) boundaryP = getJson('data/boundary.json').then(prepareBoundary).catch((e) => { console.warn('city boundary unavailable', e); return null; });
  return boundaryP;
}

// ---- several years at once (multi-year selection). Each year's file is loaded and cached on its own; the combination is a cheap in-memory merge.
const progressive = (years, load, onProgress) => {
  let done = 0;
  return Promise.all(years.map((y) => load(y).then((r) => { onProgress?.(++done, years.length, y); return r; })));
};
const lru = (cap) => { const m = new Map(); return { get: (k) => { const v = m.get(k); if (v) { m.delete(k); m.set(k, v); } return v; }, set: (k, v) => { m.set(k, v); while (m.size > cap) m.delete(m.keys().next().value); } }; };
const mergedCities = lru(4);

/** The city files of `years` (ascending) as one object (the only city itself when there is one year). `onProgress(done, total, year)` fires as each file arrives. */
export async function loadCities(years, onProgress) {
  const key = years.join(',');
  const hit = mergedCities.get(key);
  if (hit) { onProgress?.(years.length, years.length, null); return hit; }
  const merged = mergeCities(await progressive(years, loadCity, onProgress));
  mergedCities.set(key, merged);
  return merged;
}

/** One street over `years`: the geometry once, the collisions of every year (each marked with its year). */
export async function loadCorridorYears(slug, years, onProgress) {
  return mergeDocs(await progressive(years, (y) => loadCorridor(slug, y), onProgress));
}

/** Intersection names for a (merged) city object, in its node order. Each year's names file is checked against that year's city file (checkedNames);
 *  a mismatch is an error with a readable message, never a silent mix-up. */
export async function loadNames(years, merged) {
  if (years.length === 1) return checkedNames(await loadNamesDoc(years[0]), merged);
  const per = await Promise.all(years.map(async (y) => { const city = await loadCity(y); return { city, names: checkedNames(await loadNamesDoc(y), city) }; }));
  return mergeNames(merged, per);
}
