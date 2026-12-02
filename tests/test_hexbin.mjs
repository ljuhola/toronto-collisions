import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../frontend/js/cityfile.js';
import { HEX_RADII, CIRCLE_ZOOM, levelForZoom, hexCell, hexCentre, toMetres, fromMetres, buildGrid, aggregateCells, aggregateNodes, matcher, rampBreaks, hexFeatures, cellDetail } from '../frontend/js/hexbin.js';

const url = (p) => new URL(`../frontend/data/${p}`, import.meta.url);
const b = await readFile(url('city/2025.bin'));
const city = decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

// ---- independent truth from the raw flag bits (no unpack(), no matcher()): per-intersection rows shaped like the retired pipeline table
function rawTruth(city) {
  const nodes = [];
  for (let i = 0; i < city.nodes.n; i++) {
    const sev = [0, 0, 0, 0], user = [0, 0, 0, 0, 0], hours = Array(24).fill(0);
    for (let k = city.nodes.start[i]; k < city.nodes.start[i + 1]; k++) {
      const f = city.rec.flags[k], codes = [0, 1, 2, 3].map((u) => (f >> (2 + 2 * u)) & 3);
      sev[f & 3]++; codes.forEach((c, u) => { if (c === 1) user[u]++; }); if (codes.every((c) => c === 2)) user[4]++; hours[(f >> 10) & 31]++;
    }
    nodes.push({ id: city.nodes.id[i], total: sev.reduce((a, b) => a + b, 0), sev, user, hours });
  }
  const un = { sev: [0, 0, 0, 0], user: [0, 0, 0, 0, 0] };
  for (const f of city.un.flags) { const codes = [0, 1, 2, 3].map((u) => (f >> (2 + 2 * u)) & 3); un.sev[f & 3]++; codes.forEach((c, u) => { if (c === 1) un.user[u]++; }); if (codes.every((c) => c === 2)) un.user[4]++; }
  return { nodes, un };
}
const truth = rawTruth(city);
const grid = buildGrid(city);
const ALL = { sev: ['fatal', 'injury', 'ftr', 'pd'], users: [] };

test('hex radii run from 500 m down to the 88 m floor and circles take over at zoom 14.5', () => {
  assert.deepEqual(HEX_RADII, [500, 354, 250, 177, 125, 88]);
  assert.equal(CIRCLE_ZOOM, 14.5);
});

test('level follows the zoom: coarse when zoomed out, finer step by step, finest just before the circles', () => {
  const lv = [8, 10.9, 11.5, 12, 12.25, 12.5, 12.75, 13, 13.25, 13.5, 13.75, 14, 14.49].map(levelForZoom);
  assert.deepEqual(lv, [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5]);
  for (let z = 5; z < 15; z += 0.05) assert.ok(levelForZoom(z + 0.05) >= levelForZoom(z), 'never gets coarser when zooming in');
});

test('every hex contains its own centre, and neighbouring centres are sqrt(3)*R apart', () => {
  for (const R of HEX_RADII) {
    for (const [q, r] of [[0, 0], [3, -2], [-5, 7], [12, 12]]) {
      const [x, y] = hexCentre(q, r, R);
      assert.deepEqual(hexCell(x, y, R), [q, r]);
      const [nx, ny] = hexCentre(q + 1, r, R);
      assert.ok(Math.abs(Math.hypot(nx - x, ny - y) - Math.sqrt(3) * R) < 1e-6);
    }
  }
});

test('metres <-> degrees round trip', () => {
  const [x, y] = toMetres(-79.3832, 43.6532), [lon, lat] = fromMetres(x, y);
  assert.ok(Math.abs(lon + 79.3832) < 1e-9 && Math.abs(lat - 43.6532) < 1e-9);
});

test('cell counts per level match the measured prototype (966 ... 7,884 non-empty cells)', () => {
  assert.deepEqual(grid.map((l) => l.n), [966, 1776, 3076, 4693, 6400, 7884]);
});

test('with no filter every mapped collision lands in exactly one cell at every level', () => {
  for (let lv = 0; lv < HEX_RADII.length; lv++) {
    const a = aggregateCells(city, grid, lv, ALL);
    assert.equal(a.matched, 56969);
    assert.equal(a.counts.reduce((s, x) => s + x, 0), 56969);
    assert.equal(a.excludedUnknown, 0);
  }
});

test('severity filter: any selected severity matches (same rule as the corridor view)', () => {
  const sevTotals = [0, 0, 0, 0];
  for (const n of truth.nodes) n.sev.forEach((v, i) => { sevTotals[i] += v; });
  for (let i = 0; i < city.un.sev.length; i++) sevTotals[city.un.sev[i]]++;
  const only = (s) => aggregateCells(city, grid, 3, { sev: [s], users: [] }).matched;
  assert.deepEqual(['fatal', 'injury', 'ftr', 'pd'].map(only), sevTotals);
  assert.equal(aggregateCells(city, grid, 3, { sev: ['fatal', 'injury'], users: [] }).matched, sevTotals[0] + sevTotals[1]);
  assert.equal(aggregateCells(city, grid, 3, { sev: [], users: [] }).matched, 0);
});

test('road-user filter: any selected flag must be true; unknown is never a match and is counted separately (unknown is not false)', () => {
  const ped = aggregateCells(city, grid, 2, { sev: ALL.sev, users: ['ped'] });
  let pedTrue = 0; for (const n of truth.nodes) pedTrue += n.user[0];
  for (let i = 0; i < city.un.user.length; i++) if (city.un.user[i] & 1) pedTrue++;
  assert.equal(ped.matched, pedTrue);
  const both = aggregateCells(city, grid, 2, { sev: ALL.sev, users: ['ped', 'bike'] });
  assert.ok(both.matched >= ped.matched && both.matched <= ped.matched + 1300);
  // collisions with all four flags "not recorded" are excluded by any road-user filter and reported separately
  let unknown = 0; for (const n of truth.nodes) unknown += n.user[4];
  for (let i = 0; i < city.un.unknown.length; i++) unknown += city.un.unknown[i];
  assert.equal(ped.excludedUnknown, unknown);
  assert.equal(aggregateCells(city, grid, 2, ALL).excludedUnknown, 0, 'no road-user filter: nothing excluded');
});

test('per-intersection counts under filters equal the independent bit-level truth; unassigned collisions belong to no intersection', () => {
  const all = aggregateNodes(city, ALL);
  assert.equal(all.counts.reduce((s, x) => s + x, 0), 56155);
  truth.nodes.forEach((n, i) => { assert.equal(all.counts[i], n.total); });
  const ki = aggregateNodes(city, { sev: ['fatal', 'injury'], users: [] });
  truth.nodes.forEach((n, i) => { assert.equal(ki.counts[i], n.sev[0] + n.sev[1]); });
  const bike = aggregateNodes(city, { sev: ALL.sev, users: ['bike'] });
  truth.nodes.forEach((n, i) => { assert.equal(bike.counts[i], n.user[1]); });
  for (let i = 0; i < city.nodes.n; i++) assert.equal(all.bySev[4 * i] + all.bySev[4 * i + 1] + all.bySev[4 * i + 2] + all.bySev[4 * i + 3], all.counts[i]);
});

test('matcher: none selected means no road-user filtering; the severity list is a strict allow-list', () => {
  const m = matcher({ sev: ['injury'], users: [] });
  assert.equal(m.test(1, 0), true); assert.equal(m.test(0, 0b1111), false);
  const u = matcher({ sev: ALL.sev, users: ['bike', 'auto'] });
  assert.equal(u.test(3, 0b0010), true); assert.equal(u.test(3, 0b1000), true); assert.equal(u.test(3, 0b0101), false); assert.equal(u.test(3, 0), false);
});

test('ramp breaks are strictly ascending, never include 1, and cope with empty or all-equal data', () => {
  assert.deepEqual(rampBreaks(new Uint32Array(5)), []);
  assert.deepEqual(rampBreaks(Uint32Array.from([1, 1, 1, 1])), []);
  const b = rampBreaks(Uint32Array.from({ length: 1000 }, (_, i) => 1 + i));
  assert.equal(b.length, 4); assert.ok(b.every((x, i) => i === 0 || x > b[i - 1]) && b[0] > 1);
  const real = rampBreaks(aggregateCells(city, grid, 0, ALL).counts);
  assert.ok(real.length >= 3 && real.every((x, i) => i === 0 || x > real[i - 1]));
});

test('hex polygons: closed six-sided rings, one per non-empty cell, carrying the count', () => {
  const a = aggregateCells(city, grid, 1, ALL);
  const fc = hexFeatures(grid, 1, a.counts);
  assert.equal(fc.features.length, grid[1].n);
  const f = fc.features[0], ring = f.geometry.coordinates[0];
  assert.equal(ring.length, 7); assert.deepEqual(ring[0], ring[6]); assert.ok(f.properties.n > 0);
  assert.equal(hexFeatures(grid, 1, new Uint32Array(grid[1].n)).features.length, 0);
});

test('hexagon polygons carry their cell id, and cellDetail for that cell matches the cell count under any filter (and a brute-force recount)', () => {
  const FILTERS = [ALL, { sev: ['fatal', 'injury'], users: [] }, { sev: ALL.sev, users: ['ped'] }, { sev: ['injury', 'ftr'], users: ['bike', 'auto'] }];
  for (const level of [0, 3, 5]) {
    for (const f of FILTERS) {
      const a = aggregateCells(city, grid, level, f), fc = hexFeatures(grid, level, a.counts);
      for (const feat of fc.features.filter((_, i) => i % 37 === 0)) {
        const c = feat.properties.c, d = cellDetail(city, grid, level, c, f);
        assert.equal(feat.properties.n, a.counts[c]);
        assert.equal(d.matched, a.counts[c], `level ${level} cell ${c}`);
        assert.equal(d.sev.reduce((x, y) => x + y, 0), d.matched);
        assert.ok(d.intersections >= 0 && d.busiest <= d.matched && (d.matched === 0 || d.intersections + (d.unassigned ? 1 : 0) >= 1));
        // brute force: walk every intersection and every unassigned point, using the raw flag bits
        let n = 0; const want = f.sev.map(() => 0);
        const ok = (flags) => { const sev = flags & 3; if (!f.sev.includes(['fatal', 'injury', 'ftr', 'pd'][sev])) return false; if (!f.users.length) return true; return f.users.some((u) => ((flags >> (2 + 2 * ['ped', 'bike', 'moto', 'auto'].indexOf(u))) & 3) === 1); };
        for (let i = 0; i < city.nodes.n; i++) if (grid[level].nodeCell[i] === c) for (let k = city.nodes.start[i]; k < city.nodes.start[i + 1]; k++) if (ok(city.rec.flags[k])) n++;
        for (let i = 0; i < city.un.flags.length; i++) if (grid[level].unCell[i] === c && ok(city.un.flags[i])) n++;
        assert.equal(d.matched, n);
      }
    }
  }
});

test('cellDetail on an empty or unknown cell is all zeros', () => {
  const d = cellDetail(city, grid, 2, 999999, ALL);
  assert.deepEqual(d, { matched: 0, sev: [0, 0, 0, 0], user: [0, 0, 0, 0], intersections: 0, busiest: 0, unassigned: 0, top: [] });
});

test('cellDetail lists the three busiest intersections of the hexagon: node index and count, busiest first, counts match the filter', () => {
  const f = { sev: ['fatal', 'injury'], users: [] };
  const a = aggregateCells(city, grid, 2, f), fc = hexFeatures(grid, 2, a.counts);
  let checked = 0;
  for (const feat of fc.features.filter((_, i) => i % 41 === 0)) {
    const c = feat.properties.c, d = cellDetail(city, grid, 2, c, f);
    assert.ok(d.top.length <= 3 && d.top.length <= d.intersections);
    assert.ok(d.top.every((t, k) => k === 0 || t.n <= d.top[k - 1].n), 'busiest first');
    if (d.top.length) assert.equal(d.top[0].n, d.busiest);
    for (const t of d.top) {
      assert.equal(grid[2].nodeCell[t.i], c, 'the intersection is inside this hexagon');
      let n = 0; for (let k = city.nodes.start[t.i]; k < city.nodes.start[t.i + 1]; k++) if (city.rec.sev[k] <= 1) n++;
      assert.equal(t.n, n, 'its count under the filter');
    }
    checked++;
  }
  assert.ok(checked > 10);
});
