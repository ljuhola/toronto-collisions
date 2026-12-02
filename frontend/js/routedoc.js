// Route doc: a route line + one year's city file -> a doc shaped like a street-view doc (line, line_m, total_m, collisions with `m`,
// intersections with names), so binning.js, the chart, the 2D/3D bars, the filters and the panels work on it unchanged.
// Collisions are the ones the city file assigns to intersections within ROUTE_TOLERANCE_M of the route line (each intersection once, at the
// distance along the route of its nearest point), plus unassigned collisions (located > snap distance from any intersection) within the same distance.
// Binning stays in binning.js. Road-user flags stay tri-state (true / false / null = unknown, never coerced to false).
import { localLine, nearestOnLine } from './routegeo.js';
import { coverageFor } from './coverage.js';

export const ROUTE_TOLERANCE_M = 25;
const SEV = ['fatal', 'injury', 'ftr', 'pd'];
const USER_KEYS = ['ped', 'bike', 'moto', 'auto'];

const ABBR = { street: 'st', avenue: 'ave', road: 'rd', boulevard: 'blvd', drive: 'dr', crescent: 'cres', court: 'crt', lane: 'ln', place: 'pl', parkway: 'pkwy', terrace: 'terr', trail: 'trl', square: 'sq', circle: 'cir', east: 'e', west: 'w', north: 'n', south: 's' };
/** "Yonge Street" and "Yonge St" and "Bloor Street West" / "Bloor St W" compare equal (a trailing direction is dropped). */
export function normStreet(name) {
  const t = String(name ?? '').toLowerCase().replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean).map((w) => ABBR[w] ?? w);
  if (t.length > 1 && ['e', 'w', 'n', 's'].includes(t[t.length - 1])) t.pop();
  return t.join(' ');
}

/** The chart shows what follows the first "&": make it the cross streets (the streets that are not on the route). */
export function routeLabel(name, routeStreets) {
  const tokens = String(name ?? '').split(' & ').map((s) => s.trim()).filter(Boolean);
  if (tokens.length < 2) return name || 'Intersection';
  const onRoute = tokens.filter((t) => routeStreets.has(normStreet(t))), cross = tokens.filter((t) => !routeStreets.has(normStreet(t)));
  if (onRoute.length && cross.length) return `${onRoute[0]} & ${cross.join(' / ')}`;
  return `${tokens[0]} & ${tokens.slice(1).join(' / ')}`;
}

const triState = (flags, k) => { const c = (flags >> (2 + 2 * k)) & 3; return c === 1 ? true : c === 0 ? false : null; };
function collisionFrom(flags, m, off) {
  const hour = (flags >> 10) & 31;
  const c = { id: null, date: null, dow: null, hour: hour === 31 ? null : hour, sev: SEV[flags & 3], m: Math.round(m * 10) / 10, off_m: Math.round(off * 10) / 10 };
  USER_KEYS.forEach((u, k) => { c[u] = triState(flags, k); });
  return c;
}

/**
 * @param city     decoded city file for the year (cityfile.js)
 * @param names    display names in node order, or null (labels are then generic)
 * @param route    {coords: [[lon,lat]...], steps: [{name, ref, distance}], distance}
 * @param from,to  {label} (only used for the title)
 */
export function buildRouteDoc({ city, names, route, from, to, profile, boundary = null, toleranceM = ROUTE_TOLERANCE_M }) {
  const coords = route.coords;
  if (!Array.isArray(coords) || coords.length < 2) throw new RangeError('A route needs at least two points.');
  const L = localLine(coords);
  const streets = new Set((route.steps ?? []).map((s) => normStreet(s.name)).filter(Boolean));
  const totalM = Math.round(L.total * 10) / 10;
  const pad = toleranceM + 5;
  let [lo0, la0, lo1, la1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) { lo0 = Math.min(lo0, x); lo1 = Math.max(lo1, x); la0 = Math.min(la0, y); la1 = Math.max(la1, y); }
  const dLon = pad / L.kx, dLat = pad / L.ky;
  lo0 -= dLon; lo1 += dLon; la0 -= dLat; la1 += dLat;

  // stretches with no data (400-series, QEW, outside the city): nothing is counted there. A surface street that crosses a highway under or over the
  // route is within 25 m of it, but it is not on the route.
  const cov = coverageFor({ coords, steps: route.steps, boundary, totalM });
  const inGap = (m) => cov.gaps.some((g) => m >= g.from && m <= g.to);
  const collisions = [], intersections = [];
  const { nodes, rec, un } = city;
  for (let i = 0; i < nodes.n; i++) {
    const lon = nodes.lon[i], lat = nodes.lat[i];
    if (lon < lo0 || lon > lo1 || lat < la0 || lat > la1) continue;
    const near = nearestOnLine(L, lon, lat);
    if (near.dist > toleranceM || inGap(near.m)) continue;
    intersections.push({ id: nodes.id[i], name: names?.[i] ? routeLabel(names[i], streets) : 'Intersection', m: Math.round(Math.min(near.m, totalM) * 10) / 10, lat, lon });
    for (let r = nodes.start[i]; r < nodes.start[i + 1]; r++) collisions.push(collisionFrom(rec.flags[r], Math.min(near.m, totalM), near.dist));
  }
  let unassigned = 0;
  for (let u = 0; u < un.flags.length; u++) {
    const lon = un.lon[u], lat = un.lat[u];
    if (lon < lo0 || lon > lo1 || lat < la0 || lat > la1) continue;
    const near = nearestOnLine(L, lon, lat);
    if (near.dist > toleranceM || inGap(near.m)) continue;
    unassigned++; collisions.push(collisionFrom(un.flags[u], Math.min(near.m, totalM), near.dist));
  }
  collisions.sort((a, b) => a.m - b.m);
  intersections.sort((a, b) => a.m - b.m);
  return {
    slug: 'route', name: 'Your route', extent: `${from?.label ?? 'Start'} – ${to?.label ?? 'End'}`, year: city.year, years: city.years ?? [city.year], profile,
    total_m: totalM, line: coords.map(([x, y]) => [x, y]), line_m: Array.from(L.m, (v) => Math.round(v * 10) / 10),
    intersections, collisions, gaps: cov.gaps, gap_m: Math.round(cov.gapM), gap_share: cov.share,
    stats: { source_rows_matched: collisions.length, intersections: intersections.length, unassigned_used: unassigned, tolerance_m: toleranceM },
  };
}
