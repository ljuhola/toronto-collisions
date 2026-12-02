// Filter-aware statistics for one intersection and ranks among all intersections, computed in the browser from the city file.
// Pure functions (no DOM). The unfiltered results must equal the golden values frozen from the retired pipeline table (tests/fixtures/intersections_2025_golden.json; tests/test_nodestats.mjs).
import { matcher } from './hexbin.js';
import { SEVERITIES, USERS } from './binning.js';
import { USER_LABEL } from './util.js';

/** Ranked metrics, in display order. Each counts, per intersection, the collisions that MATCH THE ACTIVE FILTER and also fall in the category. */
export const METRICS = [
  { key: 'ki', inCategory: (sev) => sev <= 1 },              // fatal or injury
  { key: 'all', inCategory: () => true },
  { key: 'ped', inCategory: (sev, user) => (user & 1) !== 0 },
  { key: 'bike', inCategory: (sev, user) => (user & 2) !== 0 },
];

/** Index of the intersection with this Centreline id in the city file (ids are ascending), or -1. */
export function nodeIndex(city, id) {
  const ids = city.nodes.id;
  let lo = 0, hi = ids.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (ids[mid] === id) return mid; if (ids[mid] < id) lo = mid + 1; else hi = mid - 1; }
  return -1;
}

export const isDefaultFilter = (f) => SEVERITIES.every((s) => f.sev.includes(s)) && f.users.length === 0;
const filterKey = (f) => `${SEVERITIES.filter((s) => f.sev.includes(s)).join(',')}|${USERS.filter((u) => f.users.includes(u)).join(',')}`;

let cache = null; // { city, key, result }

/** Per-intersection metric values under the filter, and competition ranks computed from histograms (O(records), a few ms). */
export function metricsFor(city, filters) {
  const key = filterKey(filters);
  if (cache && cache.city === city && cache.key === key) return cache.result;
  const n = city.nodes.n, m = matcher(filters), { sev, user, node } = city.rec;
  const values = Object.fromEntries(METRICS.map((x) => [x.key, new Uint16Array(n)]));
  for (let i = 0; i < sev.length; i++) {
    if (!m.test(sev[i], user[i])) continue;
    const k = node[i];
    values.all[k]++;
    if (sev[i] <= 1) values.ki[k]++;
    if (user[i] & 1) values.ped[k]++;
    if (user[i] & 2) values.bike[k]++;
  }
  const ranked = {}, greater = {}, same = {};
  for (const { key: k } of METRICS) {
    const v = values[k];
    let max = 0; for (let i = 0; i < n; i++) if (v[i] > max) max = v[i];
    const hist = new Uint32Array(max + 2);
    for (let i = 0; i < n; i++) hist[v[i]]++;
    const gt = new Uint32Array(max + 2);               // gt[x] = number of intersections with a value strictly greater than x
    for (let x = max; x >= 0; x--) gt[x] = gt[x + 1] + hist[x + 1];
    ranked[k] = n - hist[0]; greater[k] = gt; same[k] = hist;
  }
  const result = { values, ranked, rankOf: (k, i) => { const x = values[k][i]; return x === 0 ? null : [greater[k][x] + 1, same[k][x]]; } };
  cache = { city, key, result };
  return result;
}

/** The ranking list's numbers: one column per severity plus Total. Years are already in the city file; road-user filters apply to every column; the severity filter decides only
 *  what counts in Total (the severity columns and the combined fatal + injury sort always show what is there, so turning fatal/injury off never empties the list). Pure. */
export const SEV_KEYS = ['fatal', 'injury', 'ftr', 'pd'];                       // the city file's severity codes 0..3
/** Competition ranks of an array of counts, from histograms (O(n)): {ranked: how many are above zero, rankOf(i): [rank, tied] or null for zero}. */
export function rankTools(v) {
  const n = v.length; let max = 0; for (let i = 0; i < n; i++) if (v[i] > max) max = v[i];
  const hist = new Uint32Array(max + 2); for (let i = 0; i < n; i++) hist[v[i]]++;
  const gt = new Uint32Array(max + 2); for (let x = max; x >= 0; x--) gt[x] = gt[x + 1] + hist[x + 1];
  return { ranked: n - hist[0], rankOf: (i) => { const x = v[i]; return x === 0 ? null : [gt[x] + 1, hist[x]]; } };
}
const tableCache = new Map();
export function severityTable(city, filters) {
  const key = filterKey(filters), hit = tableCache.get(city);
  if (hit && hit.key === key) return hit.result;
  const n = city.nodes.n, { sev, user, node } = city.rec;
  const byUsers = matcher({ sev: SEVERITIES, users: filters.users }), selected = matcher(filters);
  const values = Object.fromEntries([...SEV_KEYS, 'ki', 'total'].map((k) => [k, new Uint16Array(n)]));
  for (let i = 0; i < sev.length; i++) {
    const k = node[i];
    if (byUsers.test(sev[i], user[i])) { values[SEV_KEYS[sev[i]]][k]++; if (sev[i] <= 1) values.ki[k]++; }
    if (selected.test(sev[i], user[i])) values.total[k]++;
  }
  const ranked = {}, rankers = {};
  for (const k of Object.keys(values)) { const t = rankTools(values[k]); ranked[k] = t.ranked; rankers[k] = t.rankOf; }
  const result = { values, ranked, rankOf: (k, i) => rankers[k](i) };
  tableCache.set(city, { key, result });
  return result;
}

/** Parking-lot flag of every intersection (the same rule as lotFlag), computed once per city file. */
const lotCache = new WeakMap();
export function lotFlags(city) {
  let f = lotCache.get(city); if (f) return f;
  f = new Uint8Array(city.nodes.n); for (let i = 0; i < f.length; i++) f[i] = lotFlag(city, i).flag ? 1 : 0;
  lotCache.set(city, f); return f;
}

/** Counts for one intersection: what matches the filter, and the unfiltered total for context. */
export function detail(city, i, filters) {
  const m = matcher(filters), { sev, user, hour, unknown } = city.rec;
  const out = { unfiltered: 0, matched: 0, sev: [0, 0, 0, 0], user: [0, 0, 0, 0, 0], hours: Array(24).fill(0) };
  for (let k = city.nodes.start[i]; k < city.nodes.start[i + 1]; k++) {
    out.unfiltered++;
    if (!m.test(sev[k], user[k])) continue;
    out.matched++; out.sev[sev[k]]++;
    for (let u = 0; u < 4; u++) if ((user[k] >> u) & 1) out.user[u]++;
    if (unknown[k]) out.user[4]++;
    if (hour[k] < 24) out.hours[hour[k]]++;
  }
  return out;
}

/** Parking-lot note: decided on ALL of the intersection's collisions (not the filtered ones) with the thresholds from the file header (defined once, in the pipeline). */
export function lotFlag(city, i) {
  const rule = city.header.lot_rule, { sev } = city.rec;
  const total = city.nodes.start[i + 1] - city.nodes.start[i];
  let ftr = 0, ki = 0;
  for (let k = city.nodes.start[i]; k < city.nodes.start[i + 1]; k++) { if (sev[k] === 2) ftr++; else if (sev[k] <= 1) ki++; }
  return { flag: total >= rule.min_total && ftr / total >= rule.min_ftr_share && ki / total <= rule.max_ki_share, ftrShare: total ? ftr / total : 0, total };
}

const SEV_PHRASE = { fatal: 'fatal', injury: 'injury', ftr: 'fail-to-remain', pd: 'property-damage' };
const USER_PHRASE = { ped: 'a pedestrian', bike: 'a cyclist', moto: 'a motorcyclist', auto: 'a car' };
const list = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`);

/** What a rank refers to, in words: "all collisions (no filter)", "fatal or injury collisions involving a pedestrian". */
export function describeFilter(filters) {
  if (isDefaultFilter(filters)) return 'all collisions (no filter active)';
  const sev = SEVERITIES.filter((s) => filters.sev.includes(s)), users = USERS.filter((u) => filters.users.includes(u));
  if (sev.length === 0) return 'no collisions (no severity is selected)';
  const sevText = sev.length === SEVERITIES.length ? '' : `${list(sev.map((s) => SEV_PHRASE[s]))} `;
  const usersText = users.length ? ` involving ${list(users.map((u) => USER_PHRASE[u]))}` : '';
  return `${sevText}collisions${usersText}`;
}
export { USER_LABEL };
