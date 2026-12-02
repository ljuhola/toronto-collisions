import test from 'node:test';
import assert from 'node:assert/strict';
import { binCollisions, passes, SEVERITIES } from '../frontend/js/binning.js';

const ALL = { sev: [...SEVERITIES], users: [] };
const c = (m, sev = 'pd', o = {}) => ({ m, sev, ped: false, bike: false, moto: false, auto: true, ...o });
const SIZES = [50, 100, 200, 500];

test('bin edges: m on an edge goes to the upper bin', () => {
  const b = binCollisions([c(0), c(199.9), c(200), c(399.9)], 1000, 200, ALL);
  assert.deepEqual(b.map((x) => x.count), [2, 2, 0, 0, 0]);
});

test('last partial bin has a truncated end and receives m === totalM', () => {
  const b = binCollisions([c(1000), c(1049.9)], 1050, 200, ALL);
  assert.equal(b.length, 6);
  assert.equal(b[5].start, 1000); assert.equal(b[5].end, 1050);
  assert.equal(b[5].count, 2);
  const exact = binCollisions([c(1000)], 1000, 200, ALL); // m === totalM on an exact multiple
  assert.equal(exact.length, 5); assert.equal(exact[4].count, 1);
});

test('every bin size: counts sum to total and indices are stable', () => {
  const total = 3292.4;
  const cs = Array.from({ length: 500 }, (_, k) => c((k * 6.5837) % total));
  for (const size of SIZES) {
    const b = binCollisions(cs, total, size, ALL);
    assert.equal(b.reduce((n, x) => n + x.count, 0), cs.length, `size ${size}`);
    assert.equal(b.length, Math.ceil(total / size));
    b.forEach((x, k) => assert.equal(x.i, k));
    assert.equal(b.reduce((n, x) => n + x.items.length, 0), cs.length);
  }
});

test('items are indices into the ORIGINAL array even when filters drop rows', () => {
  const cs = [c(10, 'pd'), c(20, 'fatal'), c(30, 'pd'), c(40, 'injury')];
  const b = binCollisions(cs, 200, 50, { sev: ['fatal', 'injury'], users: [] });
  assert.deepEqual(b[0].items, [1, 3]);
  assert.equal(b[0].worst, 'fatal');
});

test('empty bins are kept so a bin index is never renumbered by filters', () => {
  const cs = [c(10), c(410)];
  const b = binCollisions(cs, 500, 100, { sev: ['pd'], users: [] });
  assert.equal(b.length, 5);
  assert.deepEqual(b.map((x) => x.count), [1, 0, 0, 0, 1]);
  assert.equal(b[4].i, 4);
});

test('severity filter and worst severity', () => {
  const cs = [c(5, 'pd'), c(6, 'ftr'), c(7, 'injury')];
  assert.equal(binCollisions(cs, 100, 100, ALL)[0].worst, 'injury');
  const only = binCollisions(cs, 100, 100, { sev: ['ftr', 'pd'], users: [] })[0];
  assert.equal(only.count, 2); assert.equal(only.worst, 'ftr');
  assert.equal(binCollisions(cs, 100, 100, { sev: [], users: [] })[0].count, 0);
});

test('road-user filter matches true only; unknown (null) never matches', () => {
  const cs = [c(5, 'pd', { ped: true }), c(6, 'pd', { ped: null, bike: null, moto: null, auto: null }), c(7, 'pd', { bike: true })];
  const f = (users) => binCollisions(cs, 100, 100, { sev: [...SEVERITIES], users })[0];
  assert.equal(f([]).count, 3);
  assert.equal(f(['ped']).count, 1);
  assert.equal(f(['ped', 'bike']).count, 2);      // OR across selected users
  assert.equal(f(['moto']).count, 0);
  assert.equal(f([]).unknown, 1);                  // unknown counted separately
  assert.equal(passes(cs[1], { sev: [...SEVERITIES], users: ['auto'] }), false);
});

test('user counts can exceed total (multi-user collisions)', () => {
  const b = binCollisions([c(5, 'pd', { ped: true, bike: true })], 100, 100, ALL)[0];
  assert.equal(b.count, 1); assert.equal(b.user.ped, 1); assert.equal(b.user.bike, 1);
});

test('rejects invalid bin size / length', () => {
  assert.throws(() => binCollisions([], 100, 0, ALL), RangeError);
  assert.throws(() => binCollisions([], 0, 100, ALL), RangeError);
});

test('real data: counts sum for every bin size on committed corridors', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const slug of ['yonge', 'bloor', 'queen']) {
    const rd = async (f) => JSON.parse(await readFile(new URL(`../frontend/data/corridors/${slug}/${f}`, import.meta.url)));
    const d = { ...(await rd('geometry.json')), ...(await rd('2025.json')) };
    for (const size of SIZES) {
      const b = binCollisions(d.collisions, d.total_m, size, ALL);
      assert.equal(b.reduce((n, x) => n + x.count, 0), d.collisions.length, `${slug} ${size}`);
    }
  }
});
