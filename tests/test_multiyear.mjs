import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity } from '../frontend/js/cityfile.js';
import { mergeCities, mergeNames, mergeDocs } from '../frontend/js/citymerge.js';
import { buildGrid, aggregateCells, aggregateNodes } from '../frontend/js/hexbin.js';
import { metricsFor, detail, nodeIndex, lotFlag } from '../frontend/js/nodestats.js';
import { parseSelection, formatSelection, labelSelection, applyClick, modeFor, rangeOf, perYear, fmtAvg, selectionNotes, isContiguous } from '../frontend/js/yearsel.js';
import { YEAR_NOTES, COVID_NOTE } from '../frontend/js/config.js';
import { buildRouteDoc } from '../frontend/js/routedoc.js';
import { parseRoute } from '../frontend/js/routing.js';

const R = new URL('../', import.meta.url), file = (p) => readFileSync(new URL(p, R));
const YEARS = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const cities = Object.fromEntries(YEARS.map((y) => { const b = file(`frontend/data/city/${y}.bin`); return [y, decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))]; }));
const names = Object.fromEntries(YEARS.map((y) => [y, JSON.parse(file(`frontend/data/city/${y}.names.json`)).names]));
const pick = (ys) => ys.map((y) => cities[y]);
const ALL = { sev: ['fatal', 'injury', 'ftr', 'pd'], users: [] };
const FILTERS = [ALL, { sev: ['fatal', 'injury'], users: [] }, { sev: ['fatal', 'injury', 'ftr', 'pd'], users: ['ped'] }, { sev: ['pd'], users: ['bike', 'auto'] }];
const COMBOS = [[2023, 2025], [2014, 2015, 2016, 2017, 2018, 2019], [2019, 2020, 2021], [2014, 2016, 2025], YEARS];

test('selection parsing and writing: ranges, lists, mixtures, old ?year= links, bad input', () => {
  const av = YEARS;
  assert.deepEqual(parseSelection('?years=2014-2019', av), [2014, 2015, 2016, 2017, 2018, 2019]);
  assert.deepEqual(parseSelection('?years=2023,2025', av), [2023, 2025]);
  assert.deepEqual(parseSelection('?years=2019,2014-2016,2023', av), [2014, 2015, 2016, 2019, 2023]);
  assert.deepEqual(parseSelection('?year=2024', av), [2024]);
  assert.deepEqual(parseSelection('?years=2025,2025,2024', av), [2024, 2025]);
  assert.deepEqual(parseSelection('?years=2010-2015', av), [2014, 2015]);          // years that are not offered are dropped
  for (const bad of ['', '?years=', '?years=abc', '?years=2019-2014', '?years=1999', '?years=2014-', '?years=2014;2015', '?years=2026']) assert.equal(parseSelection(bad, av), null, bad);
  assert.equal(formatSelection([2014, 2015, 2016, 2019, 2023]), '2014-2016,2019,2023');
  assert.equal(formatSelection([2025]), '2025'); assert.equal(formatSelection([2023, 2024]), '2023-2024');
  for (const c of COMBOS) assert.deepEqual(parseSelection(`?years=${formatSelection(c)}`, av), c, 'round trip');
  assert.equal(labelSelection([2025]), '2025'); assert.equal(labelSelection([2014, 2015, 2016, 2017, 2018, 2019]), '2014–2019');
  assert.equal(labelSelection([2023, 2025]), '2023 + 2025'); assert.equal(labelSelection([2014, 2015, 2016, 2019]), '2014–2016 + 2019'); assert.equal(labelSelection([2024, 2025]), '2024 + 2025');
});

test('what a click does in each mode; at least one year always stays selected', () => {
  const av = YEARS;
  assert.deepEqual(applyClick([2025], 'one', null, 2019, av), { sel: [2019], anchor: null });
  assert.deepEqual(applyClick([2019, 2020], 'one', null, 2022, av), { sel: [2022], anchor: null });
  assert.deepEqual(applyClick([2025], 'pick', null, 2023, av), { sel: [2023, 2025], anchor: null });
  assert.deepEqual(applyClick([2023, 2025], 'pick', null, 2023, av), { sel: [2025], anchor: null });
  assert.deepEqual(applyClick([2025], 'pick', null, 2025, av), { sel: [2025], anchor: null }, 'the last year cannot be removed');
  const first = applyClick([2025], 'range', null, 2014, av); assert.deepEqual(first, { sel: [2025], anchor: 2014 }, 'the first click only marks the start: the selection (and the data) do not change');
  assert.deepEqual(applyClick(first.sel, 'range', first.anchor, 2019, av), { sel: rangeOf(2014, 2019), anchor: null });
  assert.deepEqual(applyClick([2025], 'range', 2019, 2014, av).sel, rangeOf(2014, 2019), 'the end can be before the start');
  assert.deepEqual(applyClick([2025], 'range', 2019, 2019, av).sel, [2019], 'same chip twice = one year');
  assert.equal(modeFor([2025]), 'one'); assert.equal(modeFor([2014, 2015, 2016]), 'range'); assert.equal(modeFor([2014, 2016]), 'pick'); assert.ok(isContiguous([2014, 2015]));
});

test('per-year average = total / number of selected years; notes appear once each; COVID note for 2020 or 2021', () => {
  assert.equal(perYear(120, 6), 20); assert.equal(fmtAvg(2236, 6), '373'); assert.equal(fmtAvg(7, 6), '1.2'); assert.equal(fmtAvg(0, 3), '0');
  assert.equal(fmtAvg(1234567, 12), '102,881');
  assert.deepEqual(selectionNotes([2023, 2024, 2025]), []);
  assert.ok(selectionNotes([2020]).includes(COVID_NOTE)); assert.ok(selectionNotes([2023, 2021]).includes(COVID_NOTE));
  assert.ok(!selectionNotes([2022]).includes(COVID_NOTE), '2022 has the comparability note only');
  assert.equal(selectionNotes([2020, 2021, 2022]).length, 2);                                 // the 2020-2022 note once, and COVID once
  assert.equal(selectionNotes(YEARS).length, YEAR_NOTES.length + 1);
  assert.equal(new Set(selectionNotes(YEARS)).size, selectionNotes(YEARS).length);
});

test('a one-year selection is exactly today\'s object (no copy, no change)', () => {
  assert.equal(mergeCities([cities[2025]]), cities[2025]);
});

test('merged city = sum of the single years: totals, per intersection, severity, road users, hours, unassigned (every combination)', () => {
  for (const ys of COMBOS) {
    const m = mergeCities(pick(ys));
    const sum = (f) => ys.reduce((s, y) => s + f(cities[y]), 0);
    assert.equal(m.rec.flags.length, sum((c) => c.rec.flags.length), `${ys[0]}-${ys.at(-1)} records`);
    assert.equal(m.un.flags.length, sum((c) => c.un.flags.length));
    assert.equal(m.nodes.start[m.nodes.n], m.rec.flags.length);
    assert.deepEqual([...m.nodes.id], [...m.nodes.id].sort((a, b) => a - b), 'ids ascending (nodeIndex relies on it)');
    // every intersection of every year is in the merge, with the summed count
    const byId = new Map(); for (let i = 0; i < m.nodes.n; i++) byId.set(m.nodes.id[i], i);
    const want = new Map();
    for (const y of ys) for (let i = 0; i < cities[y].nodes.n; i++) want.set(cities[y].nodes.id[i], (want.get(cities[y].nodes.id[i]) ?? 0) + cities[y].nodes.count[i]);
    assert.equal(byId.size, want.size);
    for (const [id, n] of want) assert.equal(m.nodes.count[byId.get(id)], n, `node ${id}`);
    // detail() of a sample of intersections (busy, quiet, present in one year only) equals the sum of the single years, under filters
    const sample = [...byId.keys()].filter((_, i) => i % 97 === 0);
    for (const f of FILTERS) for (const id of sample) {
      const d = detail(m, nodeIndex(m, id), f), t = { matched: 0, unfiltered: 0, sev: [0, 0, 0, 0], user: [0, 0, 0, 0, 0], hours: Array(24).fill(0) };
      for (const y of ys) { const i = nodeIndex(cities[y], id); if (i < 0) continue; const e = detail(cities[y], i, f); t.matched += e.matched; t.unfiltered += e.unfiltered; e.sev.forEach((v, k) => { t.sev[k] += v; }); e.user.forEach((v, k) => { t.user[k] += v; }); e.hours.forEach((v, k) => { t.hours[k] += v; }); }
      assert.deepEqual(d, t, `node ${id}`);
    }
  }
});

test('hexagon totals and intersection circles follow the sum, under every filter (the map level)', () => {
  for (const ys of COMBOS) {
    const m = mergeCities(pick(ys)), gm = buildGrid(m);
    for (const f of FILTERS) {
      let matched = 0, unknown = 0;
      for (const y of ys) { const c = cities[y], a = aggregateCells(c, buildGrid(c), 0, f); matched += a.matched; unknown += a.excludedUnknown; }
      const got = aggregateCells(m, gm, 0, f);
      assert.equal(got.matched, matched, `${ys.length} years, filter ${JSON.stringify(f)}`);
      assert.equal(got.excludedUnknown, unknown);
      assert.equal(got.counts.reduce ? got.counts.reduce((s, v) => s + v, 0) : [...got.counts.values()].reduce((s, v) => s + v, 0), matched, 'cells add up to the matched total');
      // finer levels: the total does not change with the level
      assert.equal(aggregateCells(m, gm, 3, f).matched, matched);
    }
  }
});

test('ranks follow the sum: the per-intersection metric values of the merge equal the summed single years', () => {
  const ys = [2023, 2025], m = mergeCities(pick(ys));
  for (const f of FILTERS) {
    const mm = metricsFor(m, f);
    for (const key of ['ki', 'all', 'ped', 'bike']) {
      for (let i = 0; i < m.nodes.n; i += 53) {
        let t = 0; for (const y of ys) { const j = nodeIndex(cities[y], m.nodes.id[i]); if (j >= 0) t += metricsFor(cities[y], f).values[key][j]; }
        assert.equal(mm.values[key][i], t, `${key} node ${m.nodes.id[i]}`);
      }
    }
  }
});

test('parking-lot threshold is scaled by the number of years; shares are not', () => {
  const m = mergeCities(pick([2023, 2024, 2025]));
  assert.equal(m.header.lot_rule.min_total, cities[2025].header.lot_rule.min_total * 3);
  assert.equal(m.header.lot_rule.min_ftr_share, cities[2025].header.lot_rule.min_ftr_share);
  assert.equal(m.header.lot_rule.max_ki_share, cities[2025].header.lot_rule.max_ki_share);
  assert.deepEqual(m.header.years, [2023, 2024, 2025]); assert.equal(m.year, 2025);
  assert.equal(typeof lotFlag(m, 0), 'object');
});

test('names are matched by intersection id across years', () => {
  const ys = [2014, 2019, 2025], m = mergeCities(pick(ys));
  const nm = mergeNames(m, ys.map((y) => ({ city: cities[y], names: names[y] })));
  assert.equal(nm.length, m.nodes.n);
  assert.ok(nm.every((x) => typeof x === 'string' && x.length > 0), 'every merged intersection has a name');
  for (let i = 0; i < m.nodes.n; i += 41) { const j = nodeIndex(cities[2025], m.nodes.id[i]); if (j >= 0) assert.equal(nm[i], names[2025][j]); }
});

test('street docs: the merged street has the summed collisions, sorted along the street, each with its year; geometry shared', () => {
  const load = (y) => ({ ...JSON.parse(file('frontend/data/corridors/yonge/geometry.json')), ...JSON.parse(file(`frontend/data/corridors/yonge/${y}.json`)) });
  const ys = [2014, 2019, 2023, 2025], docs = ys.map(load), m = mergeDocs(docs);
  assert.equal(m.collisions.length, docs.reduce((s, d) => s + d.collisions.length, 0));
  assert.deepEqual([...new Set(m.collisions.map((c) => c.year))].sort(), ys);
  for (let i = 1; i < m.collisions.length; i++) assert.ok(m.collisions[i].m >= m.collisions[i - 1].m);
  assert.equal(m.total_m, docs[0].total_m); assert.deepEqual(m.years, ys);
  assert.equal(mergeDocs([docs[3]]), docs[3]);
  const idx = JSON.parse(file('frontend/data/corridors/index.json'));
  const yo = idx.corridors.find((c) => c.slug === 'yonge').counts;
  assert.equal(m.collisions.length, ys.reduce((s, y) => s + yo[y], 0), 'equals the counts in index.json');
});

test('route doc over several years = the sum of the route docs of the single years (one route, many years)', () => {
  const route = parseRoute({ status: 200, body: JSON.parse(file('tests/fixtures/route/car_yonge.json')) });
  const ys = [2014, 2019, 2025], build = (c, nm) => buildRouteDoc({ city: c, names: nm, route, from: {}, to: {}, profile: 'car' });
  const merged = mergeCities(pick(ys)), nm = mergeNames(merged, ys.map((y) => ({ city: cities[y], names: names[y] })));
  const doc = build(merged, nm), singles = ys.map((y) => build(cities[y], names[y]));
  assert.equal(doc.collisions.length, singles.reduce((s, d) => s + d.collisions.length, 0));
  const sev = (d) => d.collisions.reduce((o, c) => { o[c.sev] = (o[c.sev] ?? 0) + 1; return o; }, {});
  const want = {}; for (const d of singles) for (const [k, v] of Object.entries(sev(d))) want[k] = (want[k] ?? 0) + v;
  assert.deepEqual(sev(doc), want);
  assert.equal(doc.total_m, singles[0].total_m);
});
