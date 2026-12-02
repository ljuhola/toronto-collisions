import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../frontend/js/cityfile.js';
import { METRICS, nodeIndex, metricsFor, detail, lotFlag, describeFilter, isDefaultFilter } from '../frontend/js/nodestats.js';

const url = (p) => new URL(`../frontend/data/${p}`, import.meta.url);
const b = await readFile(url('city/2025.bin'));
const city = decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const SEV = ['fatal', 'injury', 'ftr', 'pd'], USERS = ['ped', 'bike', 'moto', 'auto'];
const ALL = { sev: [...SEV], users: [] };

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
const gold = JSON.parse(await readFile(new URL('./fixtures/intersections_2025_golden.json', import.meta.url)));
const truth = rawTruth(city);
const KEYS = METRICS.map((m) => m.key);

// ---- independent brute force: decodes the raw flag bits itself (no unpack(), no matcher()) -------------------------------------------------
function brute(filters) {
  const sevOk = SEV.map((s) => filters.sev.includes(s)), wantBits = USERS.map((u) => filters.users.includes(u));
  const out = { all: new Array(city.nodes.n).fill(0), ki: new Array(city.nodes.n).fill(0), ped: new Array(city.nodes.n).fill(0), bike: new Array(city.nodes.n).fill(0) };
  for (let node = 0; node < city.nodes.n; node++) {
    for (let k = city.nodes.start[node]; k < city.nodes.start[node + 1]; k++) {
      const f = city.rec.flags[k], sev = f & 3;
      const code = (u) => (f >> (2 + 2 * u)) & 3;                          // 0 false, 1 true, 2 not recorded
      if (!sevOk[sev]) continue;
      if (wantBits.some(Boolean) && !USERS.some((_, u) => wantBits[u] && code(u) === 1)) continue;
      out.all[node]++; if (sev <= 1) out.ki[node]++; if (code(0) === 1) out.ped[node]++; if (code(1) === 1) out.bike[node]++;
    }
  }
  return out;
}
const naiveRank = (values, i) => (values[i] === 0 ? null : [1 + values.filter((x) => x > values[i]).length, values.filter((x) => x === values[i]).length]);

test('PARITY (golden): the city file reproduces the values of the retired pipeline table: global totals, ranked counts, node count and ids', () => {
  assert.equal(gold.node_count, city.nodes.n);
  assert.equal(city.rec.flags.length, gold.assigned); assert.equal(city.un.flags.length, gold.unassigned);
  assert.equal(truth.nodes.reduce((s, n) => s + n.total, 0), gold.total_collisions);
  assert.deepEqual([0, 1, 2, 3].map((k) => truth.nodes.reduce((s, n) => s + n.sev[k], 0)), gold.severity_totals);
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => truth.nodes.reduce((s, n) => s + n.user[k], 0)), gold.user_totals);
  assert.equal(city.nodes.id[0], gold.first_id); assert.equal(city.nodes.id[city.nodes.n - 1], gold.last_id);
  assert.equal(Array.from(city.nodes.id).reduce((s, x) => s + x, 0), gold.id_sum);
  assert.deepEqual(city.header.nodes_check, { count: gold.node_count, first_id: gold.first_id, last_id: gold.last_id, id_sum: gold.id_sum });
  assert.deepEqual(gold.rank_by, KEYS);
  const m = metricsFor(city, ALL);
  KEYS.forEach((k) => assert.equal(m.ranked[k], gold.ranked[k], `ranked ${k}`));
});

test('PARITY (golden): ranks and tie sizes of 361 intersections (busiest, parking-lot flagged, an even sample, every tie situation) equal the retired table', () => {
  const m = metricsFor(city, ALL);
  assert.ok(gold.nodes.length > 300);
  for (const row of gold.nodes) {
    const i = nodeIndex(city, row[0]);
    assert.ok(i >= 0, `node ${row[0]} exists`);
    KEYS.forEach((k, j) => assert.deepEqual(m.rankOf(k, i), row[6][j], `node ${row[0]} ${k}`));
  }
});

test('PARITY (golden): the parking-lot flag from the file header rule equals the retired table (33 flagged intersections in all)', () => {
  assert.deepEqual(city.header.lot_rule, gold.lot_rule);
  let flagged = 0;
  for (let i = 0; i < city.nodes.n; i++) if (lotFlag(city, i).flag) flagged++;
  assert.equal(flagged, gold.lot_flagged);
  for (const row of gold.nodes) assert.equal(lotFlag(city, nodeIndex(city, row[0])).flag ? 1 : 0, row[7], `node ${row[0]}`);
});

test('PARITY (golden): unfiltered detail (total, severity, road users incl. not recorded, 24 hours) equals the retired table for the golden intersections', () => {
  for (const row of gold.nodes) {
    const i = nodeIndex(city, row[0]), d = detail(city, i, ALL);
    assert.equal(d.matched, row[2]); assert.equal(d.unfiltered, row[2]);
    assert.deepEqual(d.sev, row[3], `node ${row[0]} severity`); assert.deepEqual(d.user, row[4], `node ${row[0]} users`); assert.deepEqual(d.hours, row[5], `node ${row[0]} hours`);
  }
});

test('unfiltered detail equals the independent bit-level truth for EVERY intersection', () => {
  truth.nodes.forEach((t, i) => {
    const d = detail(city, i, ALL);
    assert.equal(d.matched, t.total); assert.deepEqual(d.sev, t.sev); assert.deepEqual(d.user, t.user); assert.deepEqual(d.hours, t.hours);
  });
});

const FILTERS = [
  { sev: ['fatal', 'injury'], users: [] },
  { sev: ['pd'], users: [] },
  { sev: [...SEV], users: ['ped'] },
  { sev: [...SEV], users: ['bike', 'moto'] },
  { sev: ['injury'], users: ['ped', 'bike'] },
  { sev: ['fatal', 'ftr'], users: ['auto'] },
  { sev: ['ftr', 'pd'], users: ['moto'] },
];

test('filtered values equal an independent brute-force count for combined severity x road-user filters', () => {
  for (const f of FILTERS) {
    const m = metricsFor(city, f), want = brute(f);
    for (const k of KEYS) assert.deepEqual(Array.from(m.values[k]), want[k], `${JSON.stringify(f)} ${k}`);
  }
});

test('filtered ranks (competition ranking with ties) equal a naive sort-based rank', () => {
  for (const f of FILTERS) {
    const m = metricsFor(city, f);
    for (const k of KEYS) {
      const v = Array.from(m.values[k]);
      assert.equal(m.ranked[k], v.filter((x) => x > 0).length);
      for (let i = 0; i < v.length; i += 7) assert.deepEqual(m.rankOf(k, i), naiveRank(v, i), `${JSON.stringify(f)} ${k} node ${i}`);
    }
  }
});

test('a filter changes the rank: the same intersection has different ranks under different filters, and rank 1 always has the highest value', () => {
  const busiest = [...city.nodes.count].reduce((best, c, i, a) => (c > a[best] ? i : best), 0);
  const all = metricsFor(city, ALL).rankOf('all', busiest), ped = metricsFor(city, { sev: [...SEV], users: ['ped'] });
  assert.equal(all[0], 1);
  for (const f of FILTERS) {
    const m = metricsFor(city, f);
    for (const k of KEYS) {
      const top = Math.max(...m.values[k]);
      if (top === 0) { assert.equal(m.ranked[k], 0); continue; }
      const first = Array.from(m.values[k]).findIndex((x) => x === top);
      assert.equal(m.rankOf(k, first)[0], 1);
    }
  }
  assert.notDeepEqual(ped.rankOf('all', busiest), all);
});

test('filtered detail equals brute force for the busiest intersections; hours add up; excluded severities are zero', () => {
  const order = [...city.nodes.count].map((c, i) => [c, i]).sort((a, b) => b[0] - a[0]).slice(0, 25).map((x) => x[1]);
  for (const f of FILTERS) {
    const want = brute(f);
    for (const i of order) {
      const d = detail(city, i, f);
      assert.equal(d.matched, want.all[i]);
      assert.equal(d.hours.reduce((a, c) => a + c, 0), d.matched);
      assert.equal(d.sev.reduce((a, c) => a + c, 0), d.matched);
      SEV.forEach((s, k) => { if (!f.sev.includes(s)) assert.equal(d.sev[k], 0, `${s} is filtered out`); });
      assert.equal(d.unfiltered, city.nodes.count[i]);
    }
  }
});

test('road-user filter: collisions with unrecorded road users never match, so "not recorded" is 0 while a road-user filter is on (unknown is not false)', () => {
  const unrec = truth.nodes.findIndex((r) => r.user[4] > 0);
  assert.ok(unrec >= 0);
  assert.ok(detail(city, unrec, ALL).user[4] > 0);
  assert.equal(detail(city, unrec, { sev: [...SEV], users: ['ped'] }).user[4], 0);
});

test('nothing selected means nothing matches: no ranks at all', () => {
  const m = metricsFor(city, { sev: [], users: [] });
  for (const k of KEYS) { assert.equal(m.ranked[k], 0); assert.equal(m.rankOf(k, 0), null); }
});

test('the cache is keyed by the filter content, not the object identity', () => {
  const a = metricsFor(city, { sev: [...SEV], users: [] }), b2 = metricsFor(city, { sev: [...SEV].reverse(), users: [] });
  assert.equal(a, b2);                                                    // same filter, different array order
  const f = { sev: [...SEV], users: [] }; const before = metricsFor(city, f);
  f.users.push('bike');
  assert.notEqual(metricsFor(city, f), before);                           // mutated in place: recomputed
});

test('nodeIndex finds every id and rejects ids that are not in the file', () => {
  for (let i = 0; i < city.nodes.n; i += 13) assert.equal(nodeIndex(city, city.nodes.id[i]), i);
  assert.equal(nodeIndex(city, 1), -1); assert.equal(nodeIndex(city, 999999999), -1);
  assert.equal(nodeIndex(city, city.nodes.id[city.nodes.n - 1]), city.nodes.n - 1);
});

test('the rank wording says which filter it refers to', () => {
  assert.equal(describeFilter(ALL), 'all collisions (no filter active)');
  assert.ok(isDefaultFilter(ALL) && !isDefaultFilter({ sev: ['injury'], users: [] }));
  assert.equal(describeFilter({ sev: ['fatal', 'injury'], users: [] }), 'fatal or injury collisions');
  assert.equal(describeFilter({ sev: ['injury'], users: ['ped'] }), 'injury collisions involving a pedestrian');
  assert.equal(describeFilter({ sev: [...SEV], users: ['ped', 'bike'] }), 'collisions involving a pedestrian or a cyclist');
  assert.equal(describeFilter({ sev: ['fatal', 'injury', 'ftr'], users: ['bike', 'moto', 'auto'] }), 'fatal, injury or fail-to-remain collisions involving a cyclist, a motorcyclist or a car');
  assert.equal(describeFilter({ sev: [], users: [] }), 'no collisions (no severity is selected)');
});
