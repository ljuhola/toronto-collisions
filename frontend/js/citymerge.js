// Combine the city files of several years into ONE object of the same shape the app already uses (cityfile.js decodeCity), so hexagon binning,
// intersection statistics, ranks, the intersection panel and route docs run on a multi-year selection without special cases.
// Intersections are matched by id (each year's file lists only the intersections that had a collision that year); counts are added; the
// collision records of an intersection are the concatenation of its records in each year. Unassigned collisions (located far from any
// intersection) are concatenated. Pure; node-tested: a merged selection must equal the sum of the single years.
import { unpack as unpackFlags } from './cityfile.js';

/** @param cities decoded city files (cityfile.js), in any order @returns the merged city, or the only city itself when there is one */
export function mergeCities(cities) {
  if (!Array.isArray(cities) || !cities.length) throw new RangeError('mergeCities needs at least one city file.');
  if (cities.length === 1) return cities[0];                                   // a one-year selection is exactly today's object
  const sorted = [...cities].sort((a, b) => a.year - b.year);
  const snap = sorted[0].snapM;
  if (sorted.some((c) => c.snapM !== snap)) throw new Error('The city files were built with different snap distances and cannot be combined.');

  const idSet = new Set();
  for (const c of sorted) for (let i = 0; i < c.nodes.n; i++) idSet.add(c.nodes.id[i]);
  const ids = Uint32Array.from(idSet).sort();
  const n = ids.length, at = new Map(); ids.forEach((id, i) => at.set(id, i));

  const lon = new Float64Array(n), lat = new Float64Array(n), count = new Uint32Array(n);   // u32: a 12-year total at one intersection can pass 65,535 in principle
  const seen = new Uint8Array(n);
  for (const c of sorted) {
    for (let i = 0; i < c.nodes.n; i++) {
      const k = at.get(c.nodes.id[i]);
      if (!seen[k]) { seen[k] = 1; lon[k] = c.nodes.lon[i]; lat[k] = c.nodes.lat[i]; }
      count[k] += c.nodes.count[i];
    }
  }
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + count[i];
  const flags = new Uint16Array(start[n]), fill = Uint32Array.from(start.subarray(0, n));
  for (const c of sorted) {
    for (let i = 0; i < c.nodes.n; i++) {
      const k = at.get(c.nodes.id[i]);
      flags.set(c.rec.flags.subarray(c.nodes.start[i], c.nodes.start[i + 1]), fill[k]);
      fill[k] += c.nodes.count[i];
    }
  }
  const recNode = n > 65535 ? new Uint32Array(flags.length) : new Uint16Array(flags.length);
  for (let i = 0; i < n; i++) recNode.fill(i, start[i], start[i + 1]);
  const unLen = sorted.reduce((s, c) => s + c.un.flags.length, 0);
  const unLon = new Float64Array(unLen), unLat = new Float64Array(unLen), unFlags = new Uint16Array(unLen);
  let o = 0;
  for (const c of sorted) { unLon.set(c.un.lon, o); unLat.set(c.un.lat, o); unFlags.set(c.un.flags, o); o += c.un.flags.length; }

  const years = sorted.map((c) => c.year), nYears = years.length;
  const rule = sorted[0].header.lot_rule;
  const header = {
    ...sorted[0].header, years, year: years[years.length - 1], nodes: n, records: flags.length, unassigned: unLen,
    // the parking-lot note's "at least N collisions" threshold is per year: scale it so the flag means the same over a longer period; the shares are scale-free
    lot_rule: rule ? { ...rule, min_total: rule.min_total * nYears } : rule,
    nodes_check: null,                                                          // names are matched per year (loadNames in data.js), not against this
  };
  return {
    year: years[years.length - 1], years, snapM: snap, header,
    nodes: { n, id: ids, lon, lat, count, start },
    rec: { flags, node: recNode, ...unpackFlags(flags) },
    un: { lon: unLon, lat: unLat, flags: unFlags, ...unpackFlags(unFlags) },
  };
}

/** Names for the merged intersections, in the merged node order. `perYear` = [{city, names}] where names are in that city's node order. */
export function mergeNames(merged, perYear) {
  const out = new Array(merged.nodes.n).fill(null), at = new Map();
  for (let i = 0; i < merged.nodes.n; i++) at.set(merged.nodes.id[i], i);
  for (const { city, names } of perYear) {
    for (let i = 0; i < city.nodes.n; i++) {
      const k = at.get(city.nodes.id[i]);
      if (k != null && out[k] == null) out[k] = names[i] ?? null;
    }
  }
  return out;
}

/** Collision docs of one street over several years (street view): the geometry is shared, collisions are concatenated (each keeps its year). */
export function mergeDocs(docs) {
  if (docs.length === 1) return docs[0];
  const sorted = [...docs].sort((a, b) => a.year - b.year), first = sorted[0];
  const collisions = [];
  for (const d of sorted) for (const c of d.collisions) collisions.push({ ...c, year: d.year });
  collisions.sort((a, b) => a.m - b.m);
  const years = sorted.map((d) => d.year);
  return {
    ...first, year: years[years.length - 1], years, collisions,
    stats: { source_rows_matched: collisions.length, dropped_far: sorted.reduce((s, d) => s + (d.stats?.dropped_far ?? 0), 0) },
  };
}
