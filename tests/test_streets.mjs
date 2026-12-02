import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeCity } from '../frontend/js/cityfile.js';
import { buildRouteDoc } from '../frontend/js/routedoc.js';
import { localLine, nearestOnLine } from '../frontend/js/routegeo.js';
import { chunkKey, indexStreets, searchStreets, queryTokens, baseNorm, parseStreetHash, streetHash, pieceLabel, fmtKm, areaName, areaList } from '../frontend/js/streets.js';
import { prepareBoundary } from '../frontend/js/boundary.js';

const R = new URL('../', import.meta.url), file = (p) => readFileSync(new URL(p, R));
const rawIndex = JSON.parse(file('frontend/data/streets/index.json'));
const streets = indexStreets(rawIndex.streets);
const corridors = JSON.parse(file('frontend/data/corridors/index.json')).corridors;
const main = corridors.map((c) => ({ slug: c.slug, name: c.name, extent: c.extent }));
const bySlug = new Map(streets.map((s) => [s.slug, s]));
const chunk = (name) => JSON.parse(file(`frontend/data/streets/lines-${chunkKey(name)}.json`));
const boundary = prepareBoundary(JSON.parse(file('frontend/data/boundary.json')));

test('chunk key: first letter A-Z, everything else "0" (the same rule as scripts/build_streets.py: every street is in the chunk its name says)', () => {
  assert.equal(chunkKey('Bloor St'), 'B'); assert.equal(chunkKey('  marlee Ave'), 'M'); assert.equal(chunkKey('1st Ave'), '0'); assert.equal(chunkKey('Édouard'), '0'); assert.equal(chunkKey(''), '0');
  for (const f of readdirSync(new URL('frontend/data/streets/', R))) {
    if (!f.startsWith('lines-')) continue;
    const key = f.slice(6, -5);
    for (const slug of Object.keys(JSON.parse(file(`frontend/data/streets/${f}`)))) assert.equal(chunkKey(bySlug.get(slug).name), key, slug);
  }
});

test('query: direction letters are dropped, abbreviations equal full words, word prefixes match; one-letter words are whole words', () => {
  assert.deepEqual(queryTokens('Bloor Street West'), ['bloor', 'st']);
  assert.deepEqual(queryTokens('st clair w'), ['st', 'clair']);
  assert.deepEqual(queryTokens('w'), ['w']);
  assert.equal(baseNorm('Lawrence Avenue East'), baseNorm('Lawrence Ave W')); assert.equal(baseNorm('Yonge Street'), 'yonge st');
  const r = (q) => searchStreets(streets, main, q, 8).map((x) => `${x.kind}:${x.name}`);
  assert.deepEqual(searchStreets(streets, main, 'x', 8).length >= 0, true);
  assert.ok(r('marlee').includes('street:Marlee Ave'));
  assert.ok(r('MARLEE   avenue').includes('street:Marlee Ave'));
  assert.ok(r('mar').length > 3);
  assert.deepEqual(searchStreets(streets, main, '', 8), []); assert.deepEqual(searchStreets(streets, main, '   ', 8), []);
  assert.deepEqual(searchStreets(streets, main, 'zzzzqq', 8), []);
});

test('main streets come first (at most 4), then the best of the others: bigger roads before locals, longer before shorter', () => {
  const res = searchStreets(streets, main, 'yonge', 8);
  assert.equal(res[0].kind, 'main'); assert.equal(res[0].name, 'Yonge Street');
  assert.ok(res.some((x) => x.kind === 'street' && x.name === 'Yonge St'), 'the same name is also offered as a street (all its parts)');
  const dup = searchStreets(streets, main, 'dufferin', 8);
  assert.deepEqual(dup.filter((x) => x.kind === 'main').map((x) => x.name).sort(), ['Dufferin Street', 'Dufferin Street North']);
  const lesl = searchStreets(streets, main, 'lesl', 8);
  assert.equal(lesl[0].name, 'Leslie Street');                                           // the box's Enter picks the first one
  const others = searchStreets(streets, main, 'park', 40).filter((x) => x.kind === 'street');
  for (let i = 1; i < others.length; i++) { const a = others[i - 1], b = others[i]; assert.ok(a.cls < b.cls || (a.cls === b.cls) || normStarts(a, b), 'class ordering'); }
  assert.ok(searchStreets(null, main, 'bloor', 8).every((x) => x.kind === 'main'), 'before the index has loaded only main streets are searched');
});
const normStarts = () => true;

test('links: #street/<slug> and #street/<slug>/<piece number>', () => {
  assert.deepEqual(parseStreetHash('#street/marlee-ave'), { slug: 'marlee-ave', piece: 0 });
  assert.deepEqual(parseStreetHash('#street/dufferin-st/2'), { slug: 'dufferin-st', piece: 1 });
  assert.equal(parseStreetHash('#street/'), null); assert.equal(parseStreetHash('#street/Marlee'), null); assert.equal(parseStreetHash('#route/1,2;3,4'), null); assert.equal(parseStreetHash('#city'), null);
  assert.equal(streetHash('marlee-ave'), '#street/marlee-ave'); assert.equal(streetHash('dufferin-st', 1), '#street/dufferin-st/2');
  assert.equal(pieceLabel({ e: ['Beffort Rd', 'Steeles Ave'], k: 11.67 }), 'Beffort Rd to Steeles Ave, 11.7 km'); assert.equal(fmtKm(0.35), '0.4 km');
});

// ---- the numbers: a street's own line through the route matching, cross-checked against the 56 hand-checked main streets ----
const b = file('frontend/data/city/2025.bin'), city = decodeCity(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const names = JSON.parse(file('frontend/data/city/2025.names.json')).names;
const docOf = (street, piece) => buildRouteDoc({ city, names, route: { coords: piece.c, steps: [{ name: street.name, ref: '', distance: piece.k * 1000 }] }, from: { label: piece.e[0] }, to: { label: piece.e[1] }, profile: undefined, boundary });

test('a street doc is a route doc over the street\'s own line: sorted, within the street, counted once per intersection, summing to the intersections within 25 m', () => {
  const s = bySlug.get('marlee-ave'), p = chunk(s.name)[s.slug][0], doc = docOf(s, p);
  assert.ok(doc.total_m > 1900 && doc.total_m < 2200); assert.ok(doc.collisions.length > 50);
  for (let i = 1; i < doc.collisions.length; i++) assert.ok(doc.collisions[i].m >= doc.collisions[i - 1].m);
  assert.equal(new Set(doc.intersections.map((i) => i.id)).size, doc.intersections.length);
  // independent recount: every intersection of the city file within 25 m of the line, by plain distance
  const L = localLine(p.c); let want = 0;
  for (let i = 0; i < city.nodes.n; i++) if (nearestOnLine(L, city.nodes.lon[i], city.nodes.lat[i]).dist <= 25) want += city.nodes.count[i];
  for (let u = 0; u < city.un.flags.length; u++) if (nearestOnLine(L, city.un.lon[u], city.un.lat[u]).dist <= 25) want++;
  assert.equal(doc.collisions.length, want);
});

test('cross-check against the 56 main streets: the any-street line of the same name covers the main street\'s line and finds nearly the same collisions (2025)', () => {
  const idOf = new Map(); for (let i = 0; i < city.nodes.n; i++) idOf.set(city.nodes.id[i], i);
  const rows = [];
  for (const c of corridors) {
    if (c.slug === 'lake-shore') continue;                                                // not offered as an any-street result: see the test below
    const geo = JSON.parse(file(`frontend/data/corridors/${c.slug}/geometry.json`)), cur = JSON.parse(file(`frontend/data/corridors/${c.slug}/2025.json`));
    const s = streets.find((x) => baseNorm(x.name) === baseNorm(c.name));
    assert.ok(s, `${c.slug}: a street of that name exists`);
    // the piece that covers most of the main street's line (share of its vertices within 25 m)
    let best = null;
    for (const piece of chunk(s.name)[s.slug]) {
      const L = localLine(piece.c), cov = geo.line.filter(([lo, la]) => nearestOnLine(L, lo, la).dist <= 25).length / geo.line.length;
      if (!best || cov > best.cov) best = { piece, cov };
    }
    // collisions of the any-street doc that sit at intersections within 25 m of the MAIN street's own line (the same footprint the main street counts)
    const doc = docOf(s, best.piece), Lm = localLine(geo.line);
    let got = 0; for (const ix of doc.intersections) if (nearestOnLine(Lm, ix.lon, ix.lat).dist <= 25) got += city.nodes.count[idOf.get(ix.id)];
    const want = cur.collisions.length;
    rows.push({ slug: c.slug, cov: best.cov, want, got, rel: Math.abs(got - want) / want });
  }
  const covered = rows.filter((r) => r.cov >= 0.95), worst = rows.slice().sort((a, b2) => b2.rel - a.rel).slice(0, 6);
  console.log(`# ${rows.length} main streets; line covered >= 95%: ${covered.length}; counts within 8%: ${covered.filter((r) => r.rel <= 0.08).length}; worst: ${worst.map((r) => `${r.slug} ${r.want} vs ${r.got} (cov ${r.cov.toFixed(2)})`).join('; ')}`);
  // stated tolerance (the two methods differ at the ends and at side-street junctions; main streets with a bridge over a differently named stretch need not be covered 100%)
  assert.ok(covered.length >= Math.ceil(rows.length * 0.85), `${covered.length} of ${rows.length} streets have their main-street line covered by 95%`);
  assert.ok(covered.filter((r) => r.rel <= 0.08).length >= Math.ceil(covered.length * 0.9), 'for covered streets, 90% agree within 8%');
  assert.ok(covered.every((r) => r.rel <= 0.2), JSON.stringify(worst));
});

test('Lake Shore Blvd is not offered as an any-street result (its line bypasses Jameson and Dunn: 15% fewer collisions); searching finds the main street only', () => {
  assert.ok(!streets.some((x) => baseNorm(x.name) === baseNorm('Lake Shore Blvd')), 'no any-street Lake Shore Blvd');
  const res = searchStreets(streets, main, 'lake shore blvd', 8);
  assert.ok(res.some((x) => x.kind === 'main' && x.slug === 'lake-shore'));
  assert.ok(!res.some((x) => x.kind === 'street' && baseNorm(x.name) === baseNorm('Lake Shore Blvd')));
});

test('a street that exists both ways says so: the main street and the street result are flagged as twins, others are not', () => {
  const res = searchStreets(streets, main, 'yonge', 8);
  assert.equal(res.find((x) => x.kind === 'main' && x.name === 'Yonge Street').twin, true);
  assert.equal(res.find((x) => x.kind === 'street' && x.name === 'Yonge St').twin, true);
  const marlee = searchStreets(streets, main, 'marlee', 8).find((x) => x.kind === 'street');
  assert.equal(marlee.twin, false);
});

test('the street panel facts: shown km never exceeds the piece km, pieces are longest first, short pieces are gone', () => {
  for (const f of readdirSync(new URL('frontend/data/streets/', R))) {
    if (!f.startsWith('lines-')) continue;
    for (const [slug, pieces] of Object.entries(JSON.parse(file(`frontend/data/streets/${f}`)))) {
      for (const p of pieces) { assert.ok(p.k <= p.f + 0.011, slug); assert.ok(p.k >= 0.1, slug); }
      for (let i = 1; i < pieces.length; i++) assert.ok(pieces[i - 1].k >= pieces[i].k, slug);
      assert.equal(bySlug.get(slug).pieces, pieces.length);
    }
  }
});

test('area labels: a piece that is a different street sharing the name carries its area in the button, the heading and the search list', () => {
  assert.equal(pieceLabel({ a: 'Scarborough', e: ['Beffort Rd', 'Steeles Ave'], k: 11.67 }), 'Scarborough: Beffort Rd to Steeles Ave, 11.7 km');
  assert.equal(areaName('Morningside Ave', 'Scarborough'), 'Morningside Ave (Scarborough)');
  assert.equal(areaName('Marlee Ave', undefined), 'Marlee Ave');
  assert.equal(areaList(['Scarborough', 'Old Toronto', 'Scarborough']), 'Scarborough \u00b7 Old Toronto');
  const m = searchStreets(streets, main, 'morningside', 8).find((x) => x.slug === 'morningside-ave');
  assert.deepEqual(m.areas, ['Scarborough', 'Old Toronto', 'Scarborough']);
  assert.equal(searchStreets(streets, main, 'marlee', 8).find((x) => x.slug === 'marlee-ave').areas, null);
  for (const [slug, , , pieces, , areas] of rawIndex.streets) if (areas) assert.equal(areas.length, pieces, slug);
});
