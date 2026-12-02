import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity } from '../frontend/js/cityfile.js';
import { mergeCities, mergeNames } from '../frontend/js/citymerge.js';
import { metricsFor, severityTable, nodeIndex, lotFlag } from '../frontend/js/nodestats.js';
import { describeRank } from '../frontend/js/rank.js';
import { COLUMNS, SEV_ORDER, DEFAULT_SORT, PAGE, normSevs, isAllSevs, sortLabel, sortLong, unitFor, parseSort, withSort, normText, matchNames, orderBy, rankRows } from '../frontend/js/ranking.js';

const R = new URL('../', import.meta.url), file = (p) => readFileSync(new URL(p, R));
const YEARS = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const cities = Object.fromEntries(YEARS.map((y) => { const b = file(`frontend/data/city/${y}.bin`); return [y, decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))]; }));
const names = Object.fromEntries(YEARS.map((y) => [y, JSON.parse(file(`frontend/data/city/${y}.names.json`)).names]));
const ALL = { sev: ['fatal', 'injury', 'ftr', 'pd'], users: [] };
const c25 = cities[2025], m25 = severityTable(c25, ALL);

test('defaults: fatal + injury, largest first, 50 rows a page; a column per severity and Total, sortable by each (and by fatal + injury combined)', () => {
  assert.deepEqual(DEFAULT_SORT, { sevs: ['fatal', 'injury'], dir: 'desc' }); assert.equal(PAGE, 50);
  assert.deepEqual(COLUMNS.map((c) => c.key), ['fatal', 'injury', 'pd', 'ftr', 'total']);
  assert.deepEqual(COLUMNS.map((c) => c.label), ['Fatal', 'Injury', 'Property damage', 'Fail to remain', 'Total']);
  assert.deepEqual(SEV_ORDER, ['fatal', 'injury', 'pd', 'ftr']);
  for (const c of COLUMNS) assert.match(c.long, /collisions$/);
});

const SELECTIONS = [['fatal'], ['injury'], ['pd'], ['ftr'], ['fatal', 'injury'], ['injury', 'ftr'], ['fatal', 'pd', 'ftr'], ['fatal', 'injury', 'pd', 'ftr']];
const sumOf = (k, sevs) => sevs.reduce((n, x) => n + m25.values[x][k], 0);

test('the list is sorted by the SUM of the selected severities; zeros are never in a ranking without a search; ties keep intersection-id order', () => {
  for (const sevs of SELECTIONS) for (const dir of ['desc', 'asc']) {
    const { rows, total } = rankRows(c25, m25, names[2025], { sevs, dir, shown: 100000 });
    let want = 0; for (let i = 0; i < c25.nodes.n; i++) if (sumOf(i, sevs) > 0) want++;
    assert.equal(total, want, `${sevs}: exactly the intersections with something of these kinds`);
    for (let k = 1; k < rows.length; k++) {
      const a = rows[k - 1], b = rows[k];
      assert.ok(dir === 'desc' ? a.values.sort >= b.values.sort : a.values.sort <= b.values.sort, `${sevs} ${dir} order`);
      if (a.values.sort === b.values.sort) assert.ok(a.id < b.id, 'ties by intersection id');
    }
    for (const r of rows) assert.equal(r.values.sort, sumOf(r.i, sevs));
    assert.ok(rows.every((r) => r.values.sort > 0));
  }
  // a selection in another order or with repeats is the same selection
  assert.deepEqual(normSevs(['ftr', 'fatal', 'fatal', 'nonsense']), ['fatal', 'ftr']);
  assert.deepEqual(rankRows(c25, m25, names[2025], { sevs: ['injury', 'fatal'], shown: 20 }).rows.map((r) => r.i), rankRows(c25, m25, names[2025], { shown: 20 }).rows.map((r) => r.i));
});

test('labels and wording of a selection: "Injury + Fail to remain", "All severities", collisions units', () => {
  assert.equal(sortLabel(['ftr', 'injury']), 'Injury + Fail to remain'); assert.equal(sortLabel(['fatal', 'injury']), 'Fatal + Injury'); assert.equal(sortLabel(SEV_ORDER), 'All severities');
  assert.equal(sortLong(['fatal', 'injury']), 'fatal + injury collisions'); assert.equal(sortLong(['pd']), 'property damage collisions'); assert.equal(sortLong(SEV_ORDER), 'all collisions');
  assert.ok(isAllSevs(SEV_ORDER) && !isAllSevs(['fatal']));
  assert.deepEqual(unitFor(['fatal', 'injury']), { one: 'fatal or injury collision', many: 'fatal or injury collisions' });
  assert.deepEqual(unitFor(['pd']), { one: 'property-damage collision', many: 'property-damage collisions' });
  assert.deepEqual(unitFor(['fatal', 'pd', 'ftr']), { one: 'fatal, property-damage or fail-to-remain collision', many: 'fatal, property-damage or fail-to-remain collisions' });
  assert.deepEqual(unitFor(SEV_ORDER), { one: 'collision', many: 'collisions' });
});

test('the address keeps the selection: ?sort=fatal,injury[&dir=asc]; the default is not written; other parameters stay; junk is ignored', () => {
  assert.deepEqual(parseSort('?sort=injury,ftr'), { sevs: ['injury', 'ftr'], dir: 'desc' });
  assert.deepEqual(parseSort('?sort=FTR,fatal&dir=asc'), { sevs: ['fatal', 'ftr'], dir: 'asc' });
  assert.equal(parseSort('?years=2025'), null); assert.equal(parseSort('?sort=nonsense'), null); assert.equal(parseSort('?sort='), null);
  assert.equal(withSort('?years=2023-2025', ['fatal', 'injury'], 'desc'), '?years=2023-2025');
  assert.equal(withSort('?years=2023-2025', ['injury', 'ftr'], 'desc'), '?years=2023-2025&sort=injury,ftr');
  assert.equal(withSort('?sort=pd&pos=14/43.6/-79.3', ['fatal', 'injury'], 'asc'), '?pos=14%2F43.6%2F-79.3&sort=fatal,injury&dir=asc');
  assert.equal(withSort('?sort=pd&dir=asc', ['fatal', 'injury'], 'desc'), '');
  for (const [sevs, dir] of [[['fatal'], 'desc'], [['injury', 'pd', 'ftr'], 'asc'], [SEV_ORDER, 'desc']]) assert.deepEqual(parseSort(withSort('', sevs, dir)), { sevs, dir });
});

test('independent check: every column and the fatal + injury sort equal a plain count of the raw records (sev codes 0 fatal, 1 injury, 2 fail to remain, 3 property damage)', () => {
  const n = c25.nodes.n, sev = c25.rec.sev, node = c25.rec.node;
  const want = { fatal: 0, injury: 1, ftr: 2, pd: 3 };
  const raw = Object.fromEntries(Object.keys(want).map((k) => [k, new Array(n).fill(0)])); raw.ki = new Array(n).fill(0); raw.total = new Array(n).fill(0);
  for (let k = 0; k < sev.length; k++) { const i = node[k]; raw.total[i]++; if (sev[k] <= 1) raw.ki[i]++; for (const [name, code] of Object.entries(want)) if (sev[k] === code) raw[name][i]++; }
  for (const key of ['ki', 'fatal', 'injury', 'ftr', 'pd', 'total']) {
    for (let i = 0; i < n; i++) assert.equal(m25.values[key][i], raw[key][i], `${key} at node ${i}`);
    const best = Math.max(...raw[key]), firstIdx = raw[key].indexOf(best);
    const { rows } = rankRows(c25, m25, names[2025], { sevs: key === 'ki' ? ['fatal', 'injury'] : key === 'total' ? SEV_ORDER : [key], shown: 3 });
    assert.equal(rows[0].values.sort, best); assert.equal(rows[0].i, firstIdx);
  }
  for (let i = 0; i < n; i++) assert.equal(raw.fatal[i] + raw.injury[i] + raw.ftr[i] + raw.pd[i], raw.total[i]);
});

test('severity filters decide only what counts in Total; the severity columns and the fatal + injury sort never go empty because fatal/injury are switched off', () => {
  const pdOnly = severityTable(c25, { sev: ['pd'], users: [] });
  for (let i = 0; i < c25.nodes.n; i++) { assert.equal(pdOnly.values.total[i], m25.values.pd[i]); assert.equal(pdOnly.values.fatal[i], m25.values.fatal[i]); assert.equal(pdOnly.values.ki[i], m25.values.ki[i]); }
  const a = rankRows(c25, pdOnly, names[2025], { shown: 100000 }), b = rankRows(c25, m25, names[2025], { shown: 100000 });
  assert.ok(a.total > 1000); assert.deepEqual(a.rows.map((r) => r.i), b.rows.map((r) => r.i));
  const none = severityTable(c25, { sev: [], users: [] });
  assert.equal(none.ranked.total, 0); assert.ok(rankRows(c25, none, names[2025], {}).rows.length === 50);   // the default list is still there
  const ped = severityTable(c25, { sev: ['fatal', 'injury', 'ftr', 'pd'], users: ['ped'] });                          // road-user filters apply to every column
  for (let i = 0; i < c25.nodes.n; i++) { assert.ok(ped.values.total[i] <= m25.values.total[i]); assert.ok(ped.values.pd[i] <= m25.values.pd[i]); }
  assert.ok(ped.ranked.total < m25.ranked.total);
});

test('"hide likely parking-lot locations": off by default; on, every flagged intersection is gone and the count of hidden ones is reported; ranks stay the global ones', () => {
  const all = rankRows(c25, m25, names[2025], { sevs: ['ftr'], shown: 100000 }), hid = rankRows(c25, m25, names[2025], { sevs: ['ftr'], shown: 100000, hideLots: true });
  assert.equal(all.hidden, 0); assert.ok(all.rows.some((r) => r.lot.flag));
  assert.ok(hid.rows.every((r) => !r.lot.flag)); assert.equal(hid.hidden, all.rows.filter((r) => r.lot.flag).length); assert.equal(hid.total, all.total - hid.hidden);
  assert.deepEqual(hid.rows.map((r) => r.i), all.rows.filter((r) => !r.lot.flag).map((r) => r.i));
  for (const r of hid.rows.slice(0, 20)) assert.deepEqual(r.rank, m25.rankOf('ftr', r.i));
  assert.equal(rankRows(c25, m25, names[2025], { hideLots: false, shown: 5 }).hidden, 0);
});

test('the rank shown is the global competition rank of the SUM, in the same words as the intersection panel (ties included)', () => {
  for (const sevs of [['fatal', 'injury'], SEV_ORDER, ['pd'], ['injury', 'ftr']]) {
    const { rows } = rankRows(c25, m25, names[2025], { sevs, shown: 400 });
    const unit = unitFor(sevs), sums = Array.from({ length: c25.nodes.n }, (_, i) => sumOf(i, sevs));
    const ranked = sums.filter((x) => x > 0).length;
    for (const r of rows) {
      const greater = sums.filter((x) => x > r.values.sort).length, tied = sums.filter((x) => x === r.values.sort).length;
      assert.equal(r.rankText, describeRank(greater + 1, tied, ranked, r.values.sort, unit), `${sevs}: ${r.name}`);
    }
    assert.ok(rows.some((r) => /^tied /.test(r.rankText)), 'a tie wording appears among the first rows');
    assert.match(rows[0].rankText, /of [\d,]+$/);
  }
  const deep = rankRows(c25, m25, names[2025], { shown: 100000 }).rows.at(-1);
  assert.match(deep.rankText, /^lowest group \(tied with [\d,]+ others at 1 fatal or injury collision\)$/, 'a huge tie group is described as the panel does');
  const asc = rankRows(c25, m25, names[2025], { dir: 'asc', shown: 5 }).rows;
  assert.equal(asc[0].values.sort, 1); assert.match(asc[0].rankText, /lowest group/);   // ascending shows the same global ranks, smallest values first
});

test('search: every word must start a word of the name (a one-letter word is a direction, a whole word); abbreviations and case do not matter; a search never changes a rank', () => {
  assert.equal(normText('Bloor Street West & Yonge St'), 'bloor st w yonge st');
  assert.equal(normText("St. Clair Ave W / O'Connor Dr"), normText('St Clair Avenue West OConnor Drive'));
  const q = rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, query: 'yonge bloor', shown: 50 });
  assert.ok(q.rows.length >= 1);
  for (const r of q.rows) { assert.match(normText(r.name), /yonge/); assert.match(normText(r.name), /bloor/); }
  const full = rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, shown: 100000 }).rows;
  for (const r of q.rows) assert.deepEqual(r.rank, full.find((x) => x.i === r.i)?.rank ?? m25.rankOf('total', r.i), 'the rank is the global one');
  assert.deepEqual(rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, query: 'YONGE   Bloor' }).rows.map((r) => r.i), q.rows.map((r) => r.i));
  assert.equal(rankRows(c25, m25, names[2025], { query: 'zzzzqq' }).total, 0);
  const marlee = matchNames(['Marlee Ave & Glencairn Ave', 'Bloor St W & Yonge St', 'Bloor St E & Walmer Rd'], 'mar glen');
  assert.deepEqual(marlee, [0]);                                                      // word prefixes
  assert.deepEqual(matchNames(['Bloor St W & Yonge St', 'Bloor St E & Walmer Rd'], 'bloor st w'), [0]);   // "w" is the direction W, not the w of Walmer
  assert.deepEqual(matchNames(['Bloor St W & Yonge St'], 'onge'), []);                // not a substring search
  assert.equal(matchNames(names[2025], '   '), null);
  assert.equal(rankRows(c25, m25, null, { query: 'yonge' }).needsNames, true);            // names still loading: the search says so
  assert.equal(rankRows(c25, m25, null, {}).rows.length, 50);                              // the ranking itself needs no names
  // zeros are findable by search (an intersection with no fatal collision), shown last
  const z = rankRows(c25, m25, names[2025], { sevs: ['fatal'], query: 'yonge', shown: 500 }).rows;
  assert.ok(z.some((r) => r.values.fatal === 0)); assert.ok(z.findIndex((r) => r.values.fatal === 0) >= z.filter((r) => r.values.fatal > 0).length);
});

test('paging: 50 rows, "more" counts what is left, asking for more extends the same order', () => {
  const a = rankRows(c25, m25, names[2025], { shown: 50 }), b = rankRows(c25, m25, names[2025], { shown: 100 });
  assert.equal(a.rows.length, 50); assert.equal(a.more, a.total - 50); assert.equal(b.rows.length, 100);
  assert.deepEqual(b.rows.slice(0, 50).map((r) => r.i), a.rows.map((r) => r.i));
});

test('filters: the list follows severity and road-user filters (ranks and values come from the filtered metrics)', () => {
  const ped = { ...ALL, users: ['ped'] }, mp = severityTable(c25, ped);
  const { rows } = rankRows(c25, mp, names[2025], { sevs: SEV_ORDER, shown: 20 });
  for (const r of rows) assert.equal(r.values.total, mp.values.total[r.i]);
  assert.ok(rows[0].values.total <= m25.values.total[rows[0].i]);                                   // a filter can only reduce
  const fatalOnly = severityTable(c25, { sev: ['fatal'], users: [] });
  assert.equal(rankRows(c25, fatalOnly, names[2025], { sevs: ['fatal'], shown: 100000 }).total, fatalOnly.ranked.fatal);       // sorting by Fatal lists the intersections with a fatal collision
  assert.equal(fatalOnly.ranked.total, fatalOnly.ranked.fatal);                                                                  // with only fatal selected in the filter, Total is the fatal count
  assert.equal(rankRows(c25, fatalOnly, names[2025], { sevs: SEV_ORDER, shown: 100000 }).total, m25.ranked.total);               // the severity filter does not change which intersections a sort lists
});

test('multi-year: the list is the sum of the single years; the per-year average is under the total; the parking-lot threshold scales', () => {
  const ys = [2023, 2024, 2025], merged = mergeCities(ys.map((y) => cities[y])), mm = severityTable(merged, ALL);
  const nm = mergeNames(merged, ys.map((y) => ({ city: cities[y], names: names[y] })));
  const { rows } = rankRows(merged, mm, nm, { shown: 60 });
  for (const r of rows) {
    let sum = 0; for (const y of ys) { const j = nodeIndex(cities[y], r.id); if (j >= 0) sum += severityTable(cities[y], ALL).values.ki[j]; }
    assert.equal(r.values.sort, sum, `${r.name}: the merged fatal + injury equals the sum of the years`);
    assert.equal(r.avg, (Math.round((r.values.total / 3) * (r.values.total / 3 >= 100 ? 1 : 10)) / (r.values.total / 3 >= 100 ? 1 : 10)).toLocaleString('en-CA'));
  }
  assert.equal(rankRows(c25, m25, names[2025], { shown: 3 }).rows[0].avg, null, 'one year: no average line');
  for (const r of rows) { const l = lotFlag(merged, r.i); assert.equal(r.lot.flag, l.flag); }
});

test('the parking-lot flag is the panel\'s: Progress Ave and Highland Hill & Alcester Crt carry it in 2025, Lake Shore Blvd W & Jameson Ave and Yonge & Bloor do not', () => {
  const find = (re) => names[2025].findIndex((n) => re.test(n));
  for (const [re, want] of [[/^Progress Ave$/, true], [/^Highland Hill & Alcester Crt$/, true], [/Lake Shore Blvd W & Jameson/, false]]) {
    const i = find(re); assert.ok(i >= 0, String(re));
    const row = rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, query: names[2025][i], shown: 20 }).rows.find((r) => r.i === i);
    assert.equal(row.lot.flag, want, names[2025][i]); assert.equal(row.lot.flag, lotFlag(c25, i).flag);
  }
  assert.equal(rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, query: 'yonge bloor', shown: 1 }).rows[0].lot.flag, false);
  const flagged = rankRows(c25, m25, names[2025], { sevs: SEV_ORDER, shown: 100000 }).rows.filter((r) => r.lot.flag);
  assert.equal(flagged.length, 33, 'the number of flagged intersections in 2025 (the panel and the golden table agree)');
});

test('orderBy keeps zeros last in both directions', () => {
  const v = Uint16Array.from([0, 3, 1, 3, 0, 2]);
  assert.deepEqual(orderBy(v, [0, 1, 2, 3, 4, 5], 'desc').ordered, [1, 3, 5, 2, 0, 4]);
  assert.deepEqual(orderBy(v, [0, 1, 2, 3, 4, 5], 'asc').ordered, [2, 5, 1, 3, 0, 4]);
});
