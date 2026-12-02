// Visitor-facing wording: the app counts COLLISIONS, never people. Fatal collisions are never "deaths" or "people killed".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEV_COUNT_LABEL } from '../frontend/js/util.js';
import { COLUMNS, sortLong } from '../frontend/js/ranking.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend');
const files = [...fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`), 'index.html', 'about.html'];
const FORBIDDEN = /\b(deaths?|died|dying|killed|killing|kills?|people killed|lives lost|fatalities)\b/i;

test('no visitor-facing file talks about deaths or people killed', () => {
  const bad = [];
  for (const f of files) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, i) => { if (FORBIDDEN.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
  assert.deepEqual(bad, []);
});

test('wherever a count sits beside a severity, the unit is "collisions"', () => {
  assert.equal(SEV_COUNT_LABEL.fatal, 'Fatal collisions');
  for (const label of Object.values(SEV_COUNT_LABEL)) assert.match(label, /collisions$/);
  assert.equal(sortLong(['fatal', 'injury']), 'fatal + injury collisions');
  for (const c of COLUMNS) assert.match(c.long, /collisions$/);
});

test('the severity counts of the panels, the chart tooltip and the city side panel use the collision labels (and nothing prints a bare "Fatal" beside a number)', () => {
  for (const f of ['js/panel.js', 'js/chart.js', 'js/intersections.js', 'js/cityview.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(src.includes('SEV_COUNT_LABEL'), `${f} uses SEV_COUNT_LABEL`);
    assert.ok(!/SEV_LABEL\[[a-z]+\]\)\}<\/span><b>/.test(src), `${f}: no SEV_LABEL beside a count`);
  }
});
