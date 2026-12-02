import test from 'node:test';
import assert from 'node:assert/strict';
import { filterSummary } from '../frontend/js/topfilters.js';
import { groupAZ } from '../frontend/js/streetslist.js';

const ALL = { sev: ['fatal', 'injury', 'ftr', 'pd'], users: [] };
test('one year, all road users', () => assert.equal(filterSummary([2025], ALL), '2025 · all road users'));
test('several years: runs and gaps', () => {
  assert.equal(filterSummary([2023, 2024, 2025], ALL), '2023–2025 · all road users');
  assert.equal(filterSummary([2019, 2024, 2025], ALL), '2019 + 2024 + 2025 · all road users');
});
test('partial road users, in a fixed order', () => assert.equal(filterSummary([2025], { sev: ['injury'], users: ['bike', 'ped'] }), '2025 · Pedestrian, Cyclist'));
test('the Top tab leaves the severities out (the sort chips are the only severity control there)', () => assert.equal(filterSummary([2025], { sev: [], users: [] }), '2025 · all road users'));
test('all four road users is listed, not "all" (unknown is not counted)', () => assert.equal(filterSummary([2025], { ...ALL, users: ['ped', 'bike', 'moto', 'auto'] }), '2025 · Pedestrian, Cyclist, Motorcycle, Car'));
test('street views: the severities are part of the summary', () => {
  const o = { severities: true };
  assert.equal(filterSummary([2025], ALL, o), '2025 · all severities · all road users');
  assert.equal(filterSummary([2023, 2024], { sev: ['injury', 'fatal'], users: ['bike', 'ped'] }, o), '2023 + 2024 · Fatal, injury · Pedestrian, Cyclist');
  assert.equal(filterSummary([2025], { sev: [], users: [] }, o), '2025 · no severity selected · all road users');
});
test('Streets list: A to Z under letter headings, sorted by name', () => {
  const g = groupAZ([{ name: 'Bloor Street', slug: 'bloor' }, { name: 'Albion Road', slug: 'albion' }, { name: 'Avenue Road South', slug: 'ave-s' }, { name: 'Bay Street', slug: 'bay' }]);
  assert.deepEqual(g.map(([L, a]) => [L, a.map((s) => s.slug)]), [['A', ['albion', 'ave-s']], ['B', ['bay', 'bloor']]]);
});
