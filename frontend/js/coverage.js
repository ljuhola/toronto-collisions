// Where a route has no usable collision data: 400-series highways and the QEW (OPP jurisdiction, not in the TPS data), elevated expressways
// (the Gardiner, the Don Valley Parkway: surface intersections under them are within 25 m of the route but are not on it) and stretches outside the City of Toronto. Pure: takes the route's steps and the boundary, returns intervals in metres along the route.
import { localLine, sampleLine } from './routegeo.js';
import { outsideCity } from './boundary.js';

// OSRM step `ref` is e.g. "401" or "401;409"; the name is e.g. "Highway 401 Collector" or "Queen Elizabeth Way". 400-series = 400..499.
const REF = /(^|;)\s*(4\d\d|QEW)\s*(;|$)/i;
const NAME = /\b(highway|hwy)\s+4\d\d\b|queen elizabeth way|\bq\.?e\.?w\b/i;
export const isOpp = (step) => REF.test(step.ref ?? '') || NAME.test(step.name ?? '');

// Elevated roads by name (the routing service gives no "bridge" flag). Add a name here to treat another elevated road the same way.
const ELEVATED = /\b(gardiner (expressway|expy|xy|c)|don valley (parkway|pkwy)|d\.?v\.?p\.?)\b/i;   // routing names ("Gardiner Expressway") and Centreline names ("F G Gardiner Xy")
export const isElevated = (step) => ELEVATED.test(step.name ?? '') || /^DVP$/i.test(step.ref ?? '');

export const GAP_LABEL = {
  highway: '400-series highway or QEW (not in the data: OPP jurisdiction)',
  elevated: 'elevated road — collisions on streets below not counted',
  outside: 'Outside the City of Toronto (not in the data)',
};
/** Short wording for chart tooltips. */
export const GAP_SHORT = { highway: '400-series highway or QEW', elevated: 'elevated road, streets below not counted', outside: 'outside the City of Toronto' };

/** Intervals of the steps that match `test`, tagged `reason`. Step distances come from the routing engine; they are scaled to the route's own length so the two agree. */
function stepGaps(steps, totalM, test, reason) {
  const sum = steps.reduce((s, x) => s + (x.distance || 0), 0) || 1, k = totalM / sum, out = [];
  let at = 0;
  for (const s of steps) {
    const from = at, to = at + (s.distance || 0) * k; at = to;
    if (test(s) && to > from) out.push({ from, to, reason });
  }
  return out;
}
export const highwayGaps = (steps, totalM) => stepGaps(steps, totalM, isOpp, 'highway');
export const elevatedGaps = (steps, totalM) => stepGaps(steps, totalM, isElevated, 'elevated');

/** Stretches outside the city, sampled every `stepM` metres. A run is closed at the first inside sample. */
export function outsideGaps(coords, boundary, stepM = 50) {
  const L = localLine(coords), out = [];
  let from = null, last = 0;
  for (const p of sampleLine(coords, L, stepM)) {
    const out_ = outsideCity(boundary, p.lon, p.lat);
    if (out_ && from === null) from = Math.max(0, last);
    if (!out_ && from !== null) { out.push({ from, to: p.m, reason: 'outside' }); from = null; }
    last = p.m;
  }
  if (from !== null) out.push({ from, to: L.total, reason: 'outside' });
  return out;
}

/** Union of intervals of any reason; where they overlap the earlier list wins (highway, then elevated, then outside). Sorted by `from`. */
export function mergeGaps(...lists) {
  const all = lists.flat().filter((g) => g.to > g.from).sort((a, b) => a.from - b.from), out = [];
  for (const g of all) {
    const prev = out[out.length - 1];
    if (prev && g.from <= prev.to + 1) {
      if (g.reason === prev.reason) prev.to = Math.max(prev.to, g.to);
      else if (g.to > prev.to) out.push({ ...g, from: prev.to });
    } else out.push({ ...g });
  }
  return out.map((g) => ({ ...g, from: Math.round(g.from * 10) / 10, to: Math.round(g.to * 10) / 10 }));
}

export function coverageFor({ coords, steps, boundary, totalM }) {
  const gaps = mergeGaps(highwayGaps(steps ?? [], totalM), elevatedGaps(steps ?? [], totalM), boundary ? outsideGaps(coords, boundary) : []);
  const gapM = gaps.reduce((s, g) => s + (g.to - g.from), 0);
  return { gaps, gapM, share: totalM > 0 ? gapM / totalM : 0 };
}
