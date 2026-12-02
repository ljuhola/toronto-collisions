import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildIxIndex, searchIx, wantsIntersections, queryWords } from '../frontend/js/ixsearch.js';

const names = ['Yonge St & Bloor St W', 'Bloor St E & Yonge St & Bloor St W', 'Yonge St & Dundas St E', 'Kennedy Rd & Ellesmere Rd', 'Kennedy Rd & Eglinton Ave E', 'Bloor St W & Spadina Rd', 'Raynes Cres', 'Yonge St & Florence Ave & Avondale Ave', 'Queen St W & Markham St'];
const counts = [100, 240, 80, 55, 70, 90, 3, 12, 40];
const ix = buildIxIndex(names, counts, names.map((_, i) => 1000 + i));
const find = (q) => searchIx(ix, q).map((r) => r.name);

test('order, "&", "and", "/" and punctuation do not matter', () => {
  const want = ['Bloor St E & Yonge St & Bloor St W', 'Yonge St & Bloor St W'];            // most collisions first
  for (const q of ['Yonge & Bloor', 'Yonge and Bloor', 'Bloor Yonge', 'yonge/bloor', 'BLOOR  &  YONGE', 'yonge st & bloor st w', 'Yonge Street and Bloor Street West']) assert.deepEqual(find(q), want, q);
});
test('partial names, either order', () => {
  assert.deepEqual(find('kennedy ellesm'), ['Kennedy Rd & Ellesmere Rd']);
  assert.deepEqual(find('ellesm kenn'), ['Kennedy Rd & Ellesmere Rd']);
  assert.deepEqual(find('kennedy eglinton e'), ['Kennedy Rd & Eglinton Ave E']);            // one letter is a direction: a whole word only
  assert.deepEqual(find('kennedy eglinton w'), []);
});
test('abbreviations and directions', () => {
  assert.deepEqual(find('queen west markham'), ['Queen St W & Markham St']);
  assert.deepEqual(find('markham st queen ave'), []);                                      // "ave" is not in that name
  assert.deepEqual(find('yonge avenue florence'), ['Yonge St & Florence Ave & Avondale Ave']);
});
test('one street is not an intersection query', () => {
  for (const q of ['yonge', 'yonge st', 'bloor st w', 'bloor', 'raynes cres']) { assert.equal(wantsIntersections(q), false, q); assert.deepEqual(find(q), [], q); }
  assert.equal(wantsIntersections('yonge bloor'), true);
  assert.deepEqual(queryWords('Yonge and Bloor St W').named, ['yonge', 'bloor']);
});
test('a street name of several words is not an intersection query unless a separator says so', () => {
  const ix2 = buildIxIndex(['Lake Shore Blvd W & Shore Breeze Dr', 'Lake Shore Blvd E & Kipling Ave'], [5, 9], [1, 2]);
  assert.deepEqual(searchIx(ix2, 'lake shore').map((r) => r.name), []);
  assert.deepEqual(searchIx(ix2, 'lake shore & shore breeze').map((r) => r.name), ['Lake Shore Blvd W & Shore Breeze Dr']);
  assert.deepEqual(searchIx(ix2, 'lake shore kipling').map((r) => r.name), ['Lake Shore Blvd E & Kipling Ave']);
});
test('the words must reach two different streets', () => {
  assert.deepEqual(find('kennedy yonge'), []);
});
test('results are capped and carry the id and the count', () => {
  const r = searchIx(ix, 'yonge bloor', 1); assert.equal(r.length, 1); assert.deepEqual(r[0], { i: 1, id: 1001, name: 'Bloor St E & Yonge St & Bloor St W', count: 240 });
});
test('the real 2025 names: the famous corners are found, and a search is fast', () => {
  const real = JSON.parse(fs.readFileSync(new URL('../frontend/data/city/2025.names.json', import.meta.url), 'utf8')).names;
  const big = buildIxIndex(real, real.map((_, i) => real.length - i), real.map((_, i) => i));
  assert.ok(searchIx(big, 'yonge bloor').some((r) => /^Yonge St & Bloor St/.test(r.name) || /Bloor St E & Yonge St/.test(r.name)));
  assert.ok(searchIx(big, 'kennedy ellesm').some((r) => /Kennedy Rd/.test(r.name) && /Ellesmere Rd/.test(r.name)));
  const t = performance.now(); for (let k = 0; k < 20; k++) searchIx(big, 'steeles mar'); const per = (performance.now() - t) / 20;
  assert.ok(per < 25, `search takes ${per.toFixed(1)} ms`);
});
