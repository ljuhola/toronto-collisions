// City-wide hex binning (display binning in the browser). Corridor binning lives in binning.js; hex binning for the city map lives here only (one bin size per view).
// The grid is a pointy-top hexagonal grid in local metres around a fixed origin (equirectangular, cos(lat0)): across Toronto its distances
// differ from EPSG:26917 by well under 0.5% (tests/test_hexgrid.py). One hex size per zoom, set by levelForZoom(), for the whole city view.
import { SEVERITIES, USERS } from './binning.js';

export const GRID = { lon0: -79.40, lat0: 43.72 };
const KX = 111320 * Math.cos((GRID.lat0 * Math.PI) / 180), KY = 110574;   // metres per degree of longitude / latitude at lat0

/** Hex radius (centre to corner, metres) per level, finest last. 88 m is the floor: finer cells hold about one intersection each. */
export const HEX_RADII = [500, 354, 250, 177, 125, 88];
/** From this zoom on, intersection circles replace the hexagons. */
export const CIRCLE_ZOOM = 14.5;
const LEVEL_MIN_ZOOM = [-Infinity, 11.5, 12.25, 12.75, 13.25, 13.75];

export function levelForZoom(zoom) {
  let lv = 0;
  for (let i = 0; i < LEVEL_MIN_ZOOM.length; i++) if (zoom >= LEVEL_MIN_ZOOM[i]) lv = i;
  return lv;
}

export const toMetres = (lon, lat) => [(lon - GRID.lon0) * KX, (lat - GRID.lat0) * KY];
export const fromMetres = (x, y) => [GRID.lon0 + x / KX, GRID.lat0 + y / KY];

/** Axial coordinates [q, r] of the hexagon (radius R) containing the point (x, y) in metres. */
export function hexCell(x, y, R) {
  const qf = (Math.sqrt(3) / 3 * x - y / 3) / R, rf = (2 / 3 * y) / R, sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf);
  const s = Math.round(sf), dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return [q, r];
}
export const hexCentre = (q, r, R) => [Math.sqrt(3) * R * (q + r / 2), 1.5 * R * r];

/** Dense cell ids for every level, for the intersections and for the unassigned collisions. Computed once per data file. */
export function buildGrid(city) {
  return HEX_RADII.map((R) => {
    const ids = new Map(), cq = [], cr = [];
    const cell = (lon, lat) => {
      const [x, y] = toMetres(lon, lat), [q, r] = hexCell(x, y, R), key = q * 65536 + r;
      let id = ids.get(key);
      if (id === undefined) { id = cq.length; ids.set(key, id); cq.push(q); cr.push(r); }
      return id;
    };
    const nodeCell = new Uint32Array(city.nodes.n);
    for (let i = 0; i < city.nodes.n; i++) nodeCell[i] = cell(city.nodes.lon[i], city.nodes.lat[i]);
    const unCell = new Uint32Array(city.un.flags.length);
    for (let i = 0; i < unCell.length; i++) unCell[i] = cell(city.un.lon[i], city.un.lat[i]);
    return { R, nodeCell, unCell, cq, cr, n: cq.length };
  });
}

/** The filter, exactly as the corridor view applies it: severity = any selected; road users = none selected means no filtering, otherwise any selected flag is `true`
 *  (a collision whose users are all "not recorded" never matches a road-user filter: unknown is not false). Returns a function of (sev, userMask). */
export function matcher(filters) {
  const sevOk = SEVERITIES.map((s) => filters.sev.includes(s));
  const want = USERS.reduce((m, u, k) => (filters.users.includes(u) ? m | (1 << k) : m), 0);
  return { sevOk, want, test: (sev, user) => sevOk[sev] && (want === 0 || (user & want) !== 0) };
}

/** Collisions per hex cell under the filter. Also returns how many matched and how many were excluded only because their road users are not recorded. */
export function aggregateCells(city, grid, level, filters) {
  const L = grid[level], counts = new Uint32Array(L.n), m = matcher(filters), { sevOk, want } = m;
  const { sev, user, node, unknown } = city.rec;
  let matched = 0, excludedUnknown = 0;
  for (let i = 0; i < sev.length; i++) {
    if (!sevOk[sev[i]]) continue;
    if (want !== 0 && (user[i] & want) === 0) { if (unknown[i]) excludedUnknown++; continue; }
    counts[L.nodeCell[node[i]]]++; matched++;
  }
  const u = city.un;
  for (let i = 0; i < u.sev.length; i++) {
    if (!sevOk[u.sev[i]]) continue;
    if (want !== 0 && (u.user[i] & want) === 0) { if (u.unknown[i]) excludedUnknown++; continue; }
    counts[L.unCell[i]]++; matched++;
  }
  return { counts, matched, excludedUnknown };
}

/** Collisions per intersection under the filter, with the per-severity split (for the circle colour). The unassigned collisions belong to no intersection. */
export function aggregateNodes(city, filters) {
  const n = city.nodes.n, counts = new Uint32Array(n), bySev = new Uint32Array(4 * n), m = matcher(filters);
  const { sev, user, node } = city.rec;
  for (let i = 0; i < sev.length; i++) {
    if (!m.test(sev[i], user[i])) continue;
    counts[node[i]]++; bySev[4 * node[i] + sev[i]]++;
  }
  return { counts, bySev };
}

/** Class breaks (ascending, strictly) for the count ramp from the non-zero cell counts: quantiles so every colour is used. */
export function rampBreaks(counts, classes = 5) {
  const v = [];
  for (const c of counts) if (c > 0) v.push(c);
  if (v.length === 0) return [];
  v.sort((a, b) => a - b);
  const out = [];
  for (let k = 1; k < classes; k++) {
    const b = v[Math.min(v.length - 1, Math.floor((k * v.length) / classes))];
    if (b > 1 && (out.length === 0 || b > out[out.length - 1])) out.push(b);
  }
  return out;
}

/** GeoJSON polygons for the non-empty cells of one level; `n` is the collision count. */
export function hexFeatures(grid, level, counts) {
  const L = grid[level], R = L.R, features = [];
  const vx = [], vy = [];
  for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (30 + 60 * k); vx.push(R * Math.cos(a)); vy.push(R * Math.sin(a)); }
  for (let c = 0; c < L.n; c++) {
    if (!counts[c]) continue;
    const [x, y] = hexCentre(L.cq[c], L.cr[c], R), ring = [];
    for (let k = 0; k <= 6; k++) { const j = k % 6; ring.push(fromMetres(x + vx[j], y + vy[j])); }
    features.push({ type: 'Feature', properties: { n: counts[c], c }, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}

/** Details of ONE hexagon under the filter (for the hover tooltip): collisions, severity and road-user split, how many intersections have a matching collision, and the three busiest. */
export function cellDetail(city, grid, level, cell, filters) {
  const L = grid[level], m = matcher(filters), { sev, user } = city.rec;
  const out = { matched: 0, sev: [0, 0, 0, 0], user: [0, 0, 0, 0], intersections: 0, busiest: 0, unassigned: 0, top: [] };
  for (let i = 0; i < city.nodes.n; i++) {
    if (L.nodeCell[i] !== cell) continue;
    let c = 0;
    for (let k = city.nodes.start[i]; k < city.nodes.start[i + 1]; k++) {
      if (!m.test(sev[k], user[k])) continue;
      c++; out.sev[sev[k]]++;
      for (let u = 0; u < 4; u++) if ((user[k] >> u) & 1) out.user[u]++;
    }
    if (c) { out.intersections++; out.matched += c; if (c > out.busiest) out.busiest = c; out.top.push({ i, n: c }); }
  }
  out.top.sort((a, b) => b.n - a.n || a.i - b.i);
  out.top.length = Math.min(out.top.length, 3);                // the three busiest intersections (node index, count) for the tooltip
  const u = city.un;
  for (let i = 0; i < u.sev.length; i++) {
    if (L.unCell[i] !== cell || !m.test(u.sev[i], u.user[i])) continue;
    out.unassigned++; out.matched++; out.sev[u.sev[i]]++;
    for (let k = 0; k < 4; k++) if ((u.user[i] >> k) & 1) out.user[k]++;
  }
  return out;
}
