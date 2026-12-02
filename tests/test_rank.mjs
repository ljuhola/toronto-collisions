import test from 'node:test';
import assert from 'node:assert/strict';
import { ordinal, describeRank, BIG_TIE, RANK_METRICS } from '../frontend/js/rank.js';

test('ordinals, including the 11th-13th exceptions and thousands separators', () => {
  const got = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 312, 1000, 1011].map(ordinal);
  assert.deepEqual(got, ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '312th', '1,000th', '1,011th']);
});

test('unique rank: plain position', () => {
  assert.equal(describeRank(1, 1, 9620, 256), '1st of 9,620');
  assert.equal(describeRank(312, 1, 9620, 31), '312th of 9,620');
});

test('small tie groups say "tied" explicitly', () => {
  assert.equal(describeRank(312, 2, 9620, 31), 'tied 312th of 9,620');
  assert.equal(describeRank(3, 2, 3608, 31), 'tied 3rd of 3,608');
  assert.equal(describeRank(50, BIG_TIE, 9620, 10), 'tied 50th of 9,620');
});

test('very large tie groups become a share of the ranked intersections', () => {
  // 684 intersections share rank 927 of 3,608: all of them are within the top ceil(100*1610/3608)=45%
  assert.equal(describeRank(927, 684, 3608, 2), 'top 45% (tied with 683 others at 2 collisions)');
  assert.equal(describeRank(1, BIG_TIE + 1, 1000, 9), 'top 3% (tied with 20 others at 9 collisions)');
});

test('the lowest tie group is called the lowest group, not "top 100%"', () => {
  assert.equal(describeRank(1611, 1998, 3608, 1), 'lowest group (tied with 1,997 others at 1 collision)');
});

test('percentages never show 0% or more than 100%', () => {
  assert.match(describeRank(1, 50, 100000, 3), /^top 1% /);
  assert.match(describeRank(90, 50, 100, 3), /^lowest group /);
});

test('metric definitions: headline is fatal + injury, in pipeline order, values from the row arrays', () => {
  assert.deepEqual(RANK_METRICS.map((m) => m.key), ['ki', 'all', 'ped', 'bike']);
  const sev = [1, 30, 20, 72], user = [4, 3, 1, 118, 2];
  assert.deepEqual(RANK_METRICS.map((m) => m.value(sev, user)), [31, 123, 4, 3]);
});

test('the unit says what the number counts: singular for 1, plural otherwise, per metric', () => {
  const [ki, all, ped, bike] = RANK_METRICS.map((m) => m.unit);
  assert.equal(describeRank(1611, 1998, 3608, 1, ki), 'lowest group (tied with 1,997 others at 1 fatal or injury collision)');
  assert.equal(describeRank(927, 684, 3608, 2, ki), 'top 45% (tied with 683 others at 2 fatal or injury collisions)');
  assert.equal(describeRank(246, 886, 1131, 1, ped), 'lowest group (tied with 885 others at 1 pedestrian collision)');
  assert.equal(describeRank(246, 131, 951, 2, bike), 'top 40% (tied with 130 others at 2 cyclist collisions)');
  assert.equal(describeRank(5, 100, 9620, 3, all), 'top 2% (tied with 99 others at 3 collisions)');
  assert.equal(describeRank(312, 2, 9620, 31, ki), 'tied 312th of 9,620', 'ties of up to 20 and unique ranks do not mention the unit');
  for (const m of RANK_METRICS) assert.ok(m.unit.one && m.unit.many && m.unit.many.startsWith(m.unit.one));
});
