import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardExpression, patchBasemapStyle } from '../frontend/js/basemapfix.js';

// The filter of OpenFreeMap positron's three road-shield layers (copied from the live style, 2026-11-30)
const SHIELD = ['all', ['<=', ['get', 'ref_length'], 6], ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], ['match', ['get', 'network'], ['us-highway', 'us-interstate', 'us-state'], false, true]];

test('a missing ref_length no longer reaches the comparison as null (that was the console warning), and the filter says the same thing as before', () => {
  const g = guardExpression(SHIELD);
  assert.deepEqual(g[1], ['<=', ['coalesce', ['get', 'ref_length'], 1e9], 6]);   // a feature with no ref_length: 1e9 <= 6 is false, as the null comparison was
  assert.deepEqual(g[2], SHIELD[2]); assert.deepEqual(g[3], SHIELD[3]);              // nothing else in the filter changes
  assert.deepEqual(guardExpression(g), g);                                         // idempotent: a second pass changes nothing
});

test('only known numeric properties are guarded, in numeric comparisons only', () => {
  assert.deepEqual(guardExpression(['<', ['get', 'rank'], 5]), ['<', ['get', 'rank'], 5]);                 // another property: left alone
  assert.deepEqual(guardExpression(['==', ['get', 'ref_length'], 3]), ['==', ['get', 'ref_length'], 3]);   // not a numeric ordering comparison
  assert.deepEqual(guardExpression(['>', ['get', 'ref_length'], 2]), ['>', ['coalesce', ['get', 'ref_length'], -1e9], 2]);   // a missing value is "tiny" for > and >=
  assert.deepEqual(guardExpression(['icon-image', 'x']), ['icon-image', 'x']);
  assert.equal(guardExpression('text'), 'text'); assert.equal(guardExpression(null), null);
});

test('patchBasemapStyle patches the layers that have the filter and leaves every other layer and key as it was', () => {
  const plain = { id: 'water', type: 'fill', paint: { 'fill-color': '#ccc' } };
  const style = { version: 8, sources: { a: { type: 'vector' } }, glyphs: 'g', layers: [plain, { id: 'road_shield_us', type: 'symbol', filter: SHIELD, layout: { 'icon-image': ['concat', 'x', ['get', 'ref_length']] } }] };
  const out = patchBasemapStyle(style);
  assert.equal(out.layers[0], plain);                                              // untouched: the same object
  assert.deepEqual(out.layers[1].filter[1], ['<=', ['coalesce', ['get', 'ref_length'], 1e9], 6]);
  assert.deepEqual(out.layers[1].layout, style.layers[1].layout);
  assert.equal(out.glyphs, 'g'); assert.deepEqual(out.sources, style.sources);
  assert.deepEqual(style.layers[1].filter, SHIELD);                                // the input is not modified
  assert.equal(patchBasemapStyle(null), null); assert.deepEqual(patchBasemapStyle({ version: 8 }), { version: 8 });
});
