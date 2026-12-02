import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePos, formatPos, withPos, withoutPos } from '../frontend/js/urlpos.js';

test('parsePos reads zoom/lat/lon, ignores anything that is not a position in Toronto', () => {
  assert.deepEqual(parsePos('?pos=15.2/43.65321/-79.38318'), { center: [-79.38318, 43.65321], zoom: 15.2 });
  assert.deepEqual(parsePos('?years=2023-2025&pos=11/43.7/-79.4'), { center: [-79.4, 43.7], zoom: 11 });
  for (const bad of ['', '?pos=', '?pos=abc', '?pos=15/43.65', '?pos=15/43.65/-79.38/1', '?pos=15/10/10', '?pos=99/43.65/-79.38', '?pos=15/43.65/79.38', '?pos=NaN/43/-79', '?pos=15/43.65/-79.38/', '?pos=1e1/43.65/-79.38']) assert.equal(parsePos(bad), null, bad);
});

test('formatPos: zoom to one decimal, coordinates to four', () => {
  assert.equal(formatPos(15.2, 43.653210000, -79.383184), '15.2/43.6532/-79.3832');
  assert.equal(formatPos(11, 43.7, -79.4), '11/43.7000/-79.4000');
  assert.equal(formatPos(12.34567, 43.7, -79.4), '12.3/43.7000/-79.4000');
});
test('older links with more decimals still parse', () => assert.deepEqual(parsePos('?pos=15.23/43.65321/-79.38318'), { center: [-79.38318, 43.65321], zoom: 15.23 }));
test('withoutPos drops only the position', () => {
  assert.equal(withoutPos('?years=2014-2016,2019&pos=12/43.7/-79.4'), '?years=2014-2016,2019');
  assert.equal(withoutPos('?pos=12/43.7/-79.4'), '');
  assert.equal(withoutPos('?sort=injury,ftr&pos=9/43.5/-79.3&dir=asc'), '?sort=injury,ftr&dir=asc');
  assert.equal(withoutPos(''), '');
});

test('withPos keeps the other parameters (commas stay readable) and replaces an old position', () => {
  assert.equal(withPos('?years=2014-2016,2019', 12, 43.7, -79.4), '?years=2014-2016,2019&pos=12/43.7000/-79.4000');
  assert.equal(withPos('?pos=9/43.5/-79.3&route=1', 12, 43.7, -79.4), '?pos=12/43.7000/-79.4000&route=1');
  assert.equal(withPos('', 12, 43.7, -79.4), '?pos=12/43.7000/-79.4000');
  assert.deepEqual(parsePos(withPos('?years=2019', 14.2, 43.65321, -79.38318)), { center: [-79.3832, 43.6532], zoom: 14.2 });
});
