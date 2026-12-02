import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../frontend/js/cityfile.js';
import { checkedNames } from '../frontend/js/data.js';

const url = (p) => new URL(`../frontend/data/${p}`, import.meta.url);
const b = await readFile(url('city/2025.bin'));
const city = decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const doc = JSON.parse(await readFile(url('city/2025.names.json')));

test('the committed names file belongs to the committed city file and every intersection has a name', () => {
  const names = checkedNames(doc, city);
  assert.equal(names.length, city.nodes.n);
  assert.ok(names.every((n) => typeof n === 'string' && n.length > 0));
  assert.ok(names.every((n) => !n.includes(' / ')), 'display names joined with &, not the raw " / " descriptions');
  assert.ok(names.filter((n) => /Ramp/.test(n)).length < 100, 'ramps are dropped unless nothing else is left');
});

test('a names file that does not belong to the city file is refused with a readable message', () => {
  const bad = (patch) => ({ ...doc, ...patch });
  for (const patch of [{ year: 2024 }, { names: doc.names.slice(1) }, { check: { ...doc.check, id_sum: doc.check.id_sum + 1 } }, { check: { ...doc.check, first_id: 1 } }, { check: { ...doc.check, count: 5 } }, { check: undefined }]) {
    assert.throws(() => checkedNames(bad(patch), city), (e) => e.name === 'NamesMismatchError' && /does not match the city data file/.test(e.message) && /build_city/.test(e.message), JSON.stringify(Object.keys(patch)));
  }
  assert.throws(() => checkedNames(null, city), (e) => e.name === 'NamesMismatchError');
});
