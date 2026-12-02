import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity } from '../frontend/js/cityfile.js';
import { parseRoute } from '../frontend/js/routing.js';
import { buildRouteDoc, normStreet, routeLabel, ROUTE_TOLERANCE_M } from '../frontend/js/routedoc.js';
import { prepareBoundary, insideCity, outsideCity } from '../frontend/js/boundary.js';
import { highwayGaps, elevatedGaps, outsideGaps, mergeGaps, isOpp, isElevated, coverageFor, GAP_LABEL } from '../frontend/js/coverage.js';
import { localLine, nearestOnLine } from '../frontend/js/routegeo.js';
import { binCollisions } from '../frontend/js/binning.js';

const R = new URL('../', import.meta.url);
const file = (p) => readFileSync(new URL(p, R));
const bin = file('frontend/data/city/2025.bin');
const city = decodeCity(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const names = JSON.parse(file('frontend/data/city/2025.names.json')).names;
const boundary = prepareBoundary(JSON.parse(file('frontend/data/boundary.json')));
const fx = (n) => parseRoute({ status: 200, body: JSON.parse(file(`tests/fixtures/route/${n}.json`)) });
const yonge = { y: JSON.parse(file('frontend/data/corridors/yonge/2025.json')), g: JSON.parse(file('frontend/data/corridors/yonge/geometry.json')) };

test('geometry: distance along a line and distance to it, in local metres', () => {
  const L = localLine([[-79.4, 43.7], [-79.4, 43.71]]);           // 0.01 deg of latitude = 1111.95 m
  assert.ok(Math.abs(L.total - 1111.95) < 1);
  const n = nearestOnLine(L, -79.4 + 0.0001, 43.705);              // 0.0001 deg of longitude at 43.7 N = about 8.05 m
  assert.ok(Math.abs(n.dist - 8.05) < 0.2 && Math.abs(n.m - 556) < 1);
  assert.equal(nearestOnLine(L, -79.4, 43.69).m, 0);               // beyond the start: clamped to the end point
});

test('cross-check against the street pipeline: a route drawn exactly along the Yonge street line finds exactly the street view\'s collisions (2025)', () => {
  const doc = buildRouteDoc({ city, names, route: { coords: yonge.g.line, steps: [{ name: 'Yonge Street', ref: '', distance: yonge.g.total_m }] }, from: { label: 'A' }, to: { label: 'B' }, profile: 'car', boundary });
  const sev = (a) => a.reduce((o, c) => { o[c.sev] = (o[c.sev] ?? 0) + 1; return o; }, {});
  assert.equal(doc.collisions.length, yonge.y.collisions.length);
  assert.deepEqual(sev(doc.collisions), sev(yonge.y.collisions));
  assert.ok(Math.abs(doc.total_m - yonge.g.total_m) < 5);
});

test('route doc shape: sorted, within the route, off-route distance within tolerance, tri-state flags, filters and binning work on it', () => {
  const doc = buildRouteDoc({ city, names, route: fx('car_yonge'), from: { label: 'Bloor' }, to: { label: 'Harbour' }, profile: 'car', boundary });
  assert.equal(doc.slug, 'route'); assert.equal(doc.year, 2025); assert.equal(doc.extent, 'Bloor – Harbour');
  assert.equal(doc.line_m.length, doc.line.length); assert.equal(doc.line_m.at(-1), doc.total_m);
  for (let i = 1; i < doc.collisions.length; i++) assert.ok(doc.collisions[i].m >= doc.collisions[i - 1].m);
  for (const c of doc.collisions) { assert.ok(c.m >= 0 && c.m <= doc.total_m); assert.ok(c.off_m <= ROUTE_TOLERANCE_M); }
  for (const c of doc.collisions) for (const u of ['ped', 'bike', 'moto', 'auto']) assert.ok(c[u] === true || c[u] === false || c[u] === null);
  assert.ok(doc.collisions.some((c) => c.ped === null) || doc.collisions.some((c) => c.ped === false));
  const all = { sev: ['fatal', 'injury', 'ftr', 'pd'], users: [] };
  const bins = binCollisions(doc.collisions, doc.total_m, 200, all);
  assert.equal(bins.reduce((n, b) => n + b.count, 0), doc.collisions.length);
  const ped = binCollisions(doc.collisions, doc.total_m, 200, { ...all, users: ['ped'] }).reduce((n, b) => n + b.count, 0);
  assert.equal(ped, doc.collisions.filter((c) => c.ped === true).length);        // unknown never matches a road-user filter (unknown is not false)
  const fatal = binCollisions(doc.collisions, doc.total_m, 200, { sev: ['fatal'], users: [] }).reduce((n, b) => n + b.count, 0);
  assert.equal(fatal, doc.collisions.filter((c) => c.sev === 'fatal').length);
});

test('each intersection is counted once even when the route passes it twice (out and back)', () => {
  const line = yonge.g.line, back = [...line, ...[...line].reverse()];
  const doc = buildRouteDoc({ city, names, route: { coords: back, steps: [] }, from: {}, to: {}, profile: 'foot', boundary: null });
  const one = buildRouteDoc({ city, names, route: { coords: line, steps: [] }, from: {}, to: {}, profile: 'foot', boundary: null });
  assert.equal(doc.collisions.length, one.collisions.length);
  assert.equal(new Set(doc.intersections.map((i) => i.id)).size, doc.intersections.length);
});

test('labels: the chart shows the cross streets (what follows the first "&"); street names compare without type and direction', () => {
  assert.equal(normStreet('Bloor Street West'), normStreet('Bloor St W'));
  assert.equal(normStreet('Yonge Street'), 'yonge st');
  const streets = new Set(['yonge st']);
  assert.equal(routeLabel('Bloor St W & Yonge St', streets), 'Yonge St & Bloor St W');
  assert.equal(routeLabel('Yonge St & Gloucester St / Davenport', streets).split(' & ').slice(1).join(' & '), 'Gloucester St / Davenport');
  assert.equal(routeLabel('A St & B St', new Set()), 'A St & B St');
  assert.equal(routeLabel(undefined, streets), 'Intersection');
});

test('coverage: a recorded 401 trip has one highway gap (about 21 km) and nothing is counted inside it', () => {
  const route = fx('car_401');
  assert.ok(route.steps.some((s) => isOpp(s)));
  const doc = buildRouteDoc({ city, names, route, from: {}, to: {}, profile: 'car', boundary });
  const hw = doc.gaps.filter((g) => g.reason === 'highway');
  assert.equal(hw.length, 1);
  assert.ok(Math.abs((hw[0].to - hw[0].from) - 21096) < 400, `gap ${hw[0].to - hw[0].from}`);
  assert.ok(doc.collisions.every((c) => !doc.gaps.some((g) => c.m >= g.from && c.m <= g.to)));
  assert.ok(doc.gap_share > 0.6 && doc.gap_share < 0.9);
  assert.equal(buildRouteDoc({ city, names, route: fx('car_yonge'), from: {}, to: {}, profile: 'car', boundary }).gaps.length, 0);
});

test('coverage rules: 400-series refs and names, the QEW (OPP); the Gardiner and the DVP are City roads but elevated (separate rule)', () => {
  for (const s of [{ ref: '401' }, { ref: '427;QEW' }, { name: 'Highway 404' }, { name: 'Queen Elizabeth Way' }, { ref: 'QEW' }, { name: 'Highway 409 Express' }]) assert.ok(isOpp(s), JSON.stringify(s));
  for (const s of [{ ref: '' }, { name: 'Gardiner Expressway', ref: '' }, { name: 'Don Valley Parkway', ref: 'DVP' }, { name: 'Highway 27', ref: '27' }, { ref: '4012' }, { name: 'Yonge Street' }]) assert.ok(!isOpp(s), JSON.stringify(s));   // not OPP roads
  for (const s of [{ name: 'Gardiner Expressway' }, { name: 'F G Gardiner Xy' }, { name: 'F G Gardiner C' }, { name: 'F. G. Gardiner Expressway' }, { name: 'Don Valley Parkway' }, { name: 'Don Valley Pkwy' }, { ref: 'DVP' }]) assert.ok(isElevated(s), JSON.stringify(s));
  for (const s of [{ name: 'Gardiner Road' }, { name: 'Lake Shore Boulevard West' }, { name: 'Yonge Street' }, { name: 'Highway 401', ref: '401' }, { name: 'Bayview-Bloor Ramp' }]) assert.ok(!isElevated(s), JSON.stringify(s));
  const g = highwayGaps([{ name: 'A', distance: 100 }, { name: 'H', ref: '401', distance: 300 }, { name: 'B', distance: 100 }], 1000);   // scaled to the route's own length
  assert.deepEqual(g, [{ from: 200, to: 800, reason: 'highway' }]);
  assert.deepEqual(mergeGaps([{ from: 0, to: 10, reason: 'highway' }], [{ from: 8, to: 20, reason: 'outside' }, { from: 30, to: 40, reason: 'outside' }]),
    [{ from: 0, to: 10, reason: 'highway' }, { from: 10, to: 20, reason: 'outside' }, { from: 30, to: 40, reason: 'outside' }]);
});

test('city boundary: Toronto points are inside, nearby cities outside, a point on the edge is not called outside', () => {
  assert.ok(insideCity(boundary, -79.3832, 43.6532));                           // downtown
  assert.ok(insideCity(boundary, -79.2, 43.78));                                // Scarborough
  assert.ok(!insideCity(boundary, -79.7, 43.6));                                // Mississauga
  assert.ok(!insideCity(boundary, -79.3832, 43.4));                             // in the lake
  assert.ok(outsideCity(boundary, -79.7, 43.6) && outsideCity(boundary, -79.3832, 43.4));
  // the 19 collision-bearing intersections that the simplified outline puts just outside are all within the 30 m tolerance
  const o = [];
  for (let i = 0; i < city.nodes.n; i++) if (!insideCity(boundary, city.nodes.lon[i], city.nodes.lat[i])) o.push(i);
  assert.ok(o.length < 40, `${o.length} nodes outside the outline`);
  assert.ok(o.filter((i) => outsideCity(boundary, city.nodes.lon[i], city.nodes.lat[i])).length <= 2);
});

test('a route that leaves the city has an "outside" gap, and the gap ends when it comes back', () => {
  const coords = [[-79.45, 43.64], [-79.45, 43.72], [-79.70, 43.72], [-79.70, 43.65], [-79.45, 43.65]];   // west across Mississauga and back
  const g = outsideGaps(coords, boundary);
  assert.equal(g.length, 1);
  assert.ok(g[0].from > 8000 && g[0].to - g[0].from > 15000);
  const cov = coverageFor({ coords, steps: [], boundary, totalM: localLine(coords).total });
  assert.ok(cov.share > 0.3 && cov.share < 0.5);
});

test('a route along the Gardiner: the elevated stretch is a no-data gap, surface intersections under it are not counted, and the wording says why', () => {
  const route = fx('car_gardiner');
  assert.ok(route.steps.some((s) => /Gardiner Expressway/.test(s.name)));
  const doc = buildRouteDoc({ city, names, route, from: {}, to: {}, profile: 'car', boundary });
  const el = doc.gaps.filter((g) => g.reason === 'elevated');
  assert.equal(el.length, 1);
  assert.ok(Math.abs((el[0].to - el[0].from) - 3636) < 150, `elevated stretch ${el[0].to - el[0].from} m`);
  assert.equal(doc.gaps.filter((g) => g.reason === 'highway').length, 0);               // the Gardiner is not an OPP road
  assert.ok(doc.collisions.every((c) => !doc.gaps.some((g) => c.m >= g.from && c.m <= g.to)));
  assert.ok(doc.intersections.every((i) => !doc.gaps.some((g) => i.m >= g.from && i.m <= g.to)));
  // the same line WITHOUT the elevated rule would have counted surface collisions under the Gardiner: prove the rule is what removes them
  const without = buildRouteDoc({ city, names, route: { ...route, steps: route.steps.map((s) => ({ ...s, name: s.name.replace('Gardiner Expressway', 'Surface Road') })) }, from: {}, to: {}, profile: 'car', boundary });
  assert.ok(without.collisions.length > doc.collisions.length, `${without.collisions.length} vs ${doc.collisions.length}`);
  assert.match(GAP_LABEL.elevated, /^elevated road — collisions on streets below not counted$/);
  assert.deepEqual(elevatedGaps([{ name: 'A', distance: 100 }, { name: 'Gardiner Expressway', distance: 300 }], 400), [{ from: 100, to: 400, reason: 'elevated' }]);
  assert.deepEqual(mergeGaps([{ from: 0, to: 10, reason: 'highway' }], [{ from: 5, to: 20, reason: 'elevated' }]), [{ from: 0, to: 10, reason: 'highway' }, { from: 10, to: 20, reason: 'elevated' }]);
});
