// Pure helpers of the street camera fit and the 3D bar scale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tallestBarM, barTops, TALLEST_SHARE } from '../frontend/js/map3d.js';
import { maxRadiusPx } from '../frontend/js/map2d.js';
import { liftPx } from '../frontend/js/camera.js';

const doc = { total_m: 1000, line: [[-79.4, 43.6], [-79.4, 43.61]], line_m: [0, 1000] };
const bins = [{ start: 0, end: 200, count: 4 }, { start: 200, end: 400, count: 0 }, { start: 400, end: 600, count: 8 }];

test('the tallest bar is 10% of the street\'s length and heights are proportional to counts', () => {
  assert.equal(TALLEST_SHARE, 0.1); assert.equal(tallestBarM(doc), 100); assert.equal(tallestBarM({ total_m: 17760 }), 1776);
  const tops = barTops(doc, bins);
  assert.equal(tops.length, 4);                                  // two footprint ends for each bar with a collision; the empty bin has none
  assert.deepEqual(tops.map((t) => t.h), [50, 50, 100, 100]);
  assert.ok(tops[0].c[1] < tops[1].c[1] && tops[1].c[1] < tops[2].c[1]);      // ends along the street, south to north
});

test('bubble margin: grows with zoom and count, capped at 46 px plus the selection ring and a margin', () => {
  assert.ok(maxRadiusPx(100, 14) > maxRadiusPx(100, 11)); assert.ok(maxRadiusPx(100, 14) > maxRadiusPx(4, 14));
  assert.equal(maxRadiusPx(100000, 16), 46 + 6); assert.equal(maxRadiusPx(100000, 20), 46 + 6);
  assert.ok(maxRadiusPx(1, 10) < 10);
});

test('lift of a vertical rise on screen: zero when looking straight down, grows with height, zoom and pitch', () => {
  assert.equal(liftPx(100, 43.7, 14, 0), 0);
  assert.ok(liftPx(200, 43.7, 14, 55) > liftPx(100, 43.7, 14, 55)); assert.ok(liftPx(100, 43.7, 15, 55) > liftPx(100, 43.7, 14, 55)); assert.ok(liftPx(100, 43.7, 14, 55) > liftPx(100, 43.7, 14, 30));
  assert.ok(Math.abs(liftPx(173.8, 43.65, 14.55, 55) - 60) < 8);      // measured on a real render: about 55 px (the formula is a little generous on purpose)
});
