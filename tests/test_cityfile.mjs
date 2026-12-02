import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeCity, CityFileError, CITY_VERSION, CITY_MAGIC } from '../frontend/js/cityfile.js';

const url = (p) => new URL(`../frontend/data/${p}`, import.meta.url);
const load = async () => { const b = await readFile(url('city/2025.bin')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const clone = (ab) => ab.slice(0);

test('the committed file starts with the magic marker and the format version, at fixed positions', async () => {
  const ab = await load(), dv = new DataView(ab);
  assert.equal(String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)), CITY_MAGIC);
  assert.equal(dv.getUint16(4, true), CITY_VERSION);
  assert.equal(dv.getUint16(6, true), 0);                        // reserved
  assert.ok(dv.getUint32(8, true) > 100);                        // header length
});

test('decodes the committed file and agrees with the golden values of the retired pipeline table (361 intersections) and the names file', async () => {
  const c = decodeCity(await load());
  const gold = JSON.parse(await readFile(new URL('./fixtures/intersections_2025_golden.json', import.meta.url)));
  assert.equal(c.year, gold.year); assert.equal(c.nodes.n, gold.node_count);
  assert.equal(c.rec.flags.length, gold.assigned); assert.equal(c.un.flags.length, gold.unassigned);
  const where = new Map(Array.from(c.nodes.id, (id, i) => [id, i]));
  for (const row of gold.nodes) {
    const i = where.get(row[0]);
    assert.notEqual(i, undefined, `node ${row[0]}`);
    const total = c.nodes.start[i + 1] - c.nodes.start[i];
    assert.equal(total, row[2]);
    const sev = [0, 0, 0, 0], user = [0, 0, 0, 0, 0], hours = Array(24).fill(0);
    for (let k = c.nodes.start[i]; k < c.nodes.start[i + 1]; k++) {
      sev[c.rec.sev[k]]++;
      for (let u = 0; u < 4; u++) if ((c.rec.user[k] >> u) & 1) user[u]++;
      if (c.rec.unknown[k]) user[4]++;
      hours[c.rec.hour[k]]++;
      assert.equal(c.rec.node[k], i);
    }
    assert.deepEqual(sev, row[3], `node ${row[0]} severity`); assert.deepEqual(user, row[4], `node ${row[0]} road users`); assert.deepEqual(hours, row[5], `node ${row[0]} hours`);
  }
  const names = JSON.parse(await readFile(url('city/2025.names.json')));
  assert.equal(names.names.length, c.nodes.n);
  assert.deepEqual(names.check, c.header.nodes_check);
  for (const row of gold.nodes) assert.equal(names.names[where.get(row[0])], row[1], `name of ${row[0]}`);
});

test('coordinates are in Toronto, one decimal place of a metre-ish: 1e-5 degrees', async () => {
  const c = decodeCity(await load());
  for (const [lon, lat] of [[c.nodes.lon, c.nodes.lat], [c.un.lon, c.un.lat]]) {
    assert.ok(Math.min(...lon) > -79.7 && Math.max(...lon) < -79.0 && Math.min(...lat) > 43.5 && Math.max(...lat) < 44.0);
  }
  assert.ok(Math.abs(c.nodes.lon[0] * 1e5 - Math.round(c.nodes.lon[0] * 1e5)) < 1e-6);
});

test('a wrong format version is refused with a message that names both versions (no garbage)', async () => {
  const ab = clone(await load());
  new DataView(ab).setUint16(4, CITY_VERSION + 1, true);
  assert.throws(() => decodeCity(ab), (e) => e instanceof CityFileError && /format version 2/.test(e.message) && /reads version 1/.test(e.message) && /build_city/.test(e.message));
  new DataView(ab).setUint16(4, 0, true);
  assert.throws(() => decodeCity(ab), (e) => e instanceof CityFileError && /format version 0/.test(e.message));
  // the same bytes written big-endian would read as 256 and must also be refused, not misread
  new DataView(ab).setUint16(4, CITY_VERSION, false);
  assert.throws(() => decodeCity(ab), (e) => e instanceof CityFileError && /format version 256/.test(e.message));
});

test('a wrong magic marker is refused and shows what the file starts with (e.g. an HTML error page)', async () => {
  const html = new TextEncoder().encode('<!doctype html><title>404</title> not found').buffer;
  assert.throws(() => decodeCity(html), (e) => e instanceof CityFileError && /not a city data file/.test(e.message) && /<!do/.test(e.message));
  const ab = clone(await load()); new Uint8Array(ab)[0] = 0x58; // "XITY"
  assert.throws(() => decodeCity(ab), (e) => e instanceof CityFileError && /XITY/.test(e.message));
});

test('empty, truncated and damaged files give readable errors', async () => {
  assert.throws(() => decodeCity(new ArrayBuffer(0)), CityFileError);
  assert.throws(() => decodeCity('not a buffer'), CityFileError);
  const ab = await load();
  assert.throws(() => decodeCity(ab.slice(0, 10)), (e) => e instanceof CityFileError);
  assert.throws(() => decodeCity(ab.slice(0, 200)), (e) => e instanceof CityFileError && /truncated/.test(e.message));
  assert.throws(() => decodeCity(ab.slice(0, ab.byteLength - 50)), (e) => e instanceof CityFileError && /truncated/.test(e.message));
  const bad = clone(ab); new Uint8Array(bad)[13] = 0x7f;                      // corrupt the JSON header
  assert.throws(() => decodeCity(bad), (e) => e instanceof CityFileError && /header is damaged/.test(e.message));
});

test('byte order is explicit: values are read little-endian through DataView, never through typed-array views on the file buffer', async () => {
  const src = await readFile(new URL('../frontend/js/cityfile.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /new (Int|Uint)(16|32)Array\(\s*(buf|dv\.buffer)\b/, 'no typed-array view directly on the input buffer');
  assert.match(src, /getUint16\(4, true\)/); assert.match(src, /getUint32\(8, true\)/); assert.match(src, /getInt32\(off \+ 4 \* i, true\)/);
  // a hand-built buffer with known little-endian values decodes to exactly those values
  const hdr = JSON.stringify({ year: 2000, snap_m: 25, coord_scale: 1e5, nodes: 1, records: 1, unassigned: 0, columns: [
    { name: 'node_id_delta', type: 'u32', length: 1, offset: 0 }, { name: 'node_lon', type: 'i32', length: 1, offset: 4 }, { name: 'node_lat', type: 'i32', length: 1, offset: 8 },
    { name: 'node_count', type: 'u16', length: 1, offset: 12 }, { name: 'rec_flags', type: 'u16', length: 1, offset: 16 },
    { name: 'un_lon', type: 'i32', length: 0, offset: 20 }, { name: 'un_lat', type: 'i32', length: 0, offset: 20 }, { name: 'un_flags', type: 'u16', length: 0, offset: 20 }] });
  const hb = new TextEncoder().encode(hdr + ' '.repeat((4 - (hdr.length % 4)) % 4));
  const ab = new ArrayBuffer(12 + hb.length + 20), dv = new DataView(ab);
  [67, 73, 84, 89].forEach((b, i) => dv.setUint8(i, b));
  dv.setUint16(4, CITY_VERSION, true); dv.setUint32(8, hb.length, true); new Uint8Array(ab).set(hb, 12);
  const o = 12 + hb.length;
  dv.setUint32(o, 13441586, true); dv.setInt32(o + 4, -7917719, true); dv.setInt32(o + 8, 4384701, true); dv.setUint16(o + 12, 1, true); dv.setUint16(o + 16, 1 | (1 << 2) | (7 << 10), true);   // injury, pedestrian = true, hour 7
  const c = decodeCity(ab);
  assert.equal(c.nodes.id[0], 13441586); assert.ok(Math.abs(c.nodes.lon[0] + 79.17719) < 1e-9); assert.ok(Math.abs(c.nodes.lat[0] - 43.84701) < 1e-9);
  assert.equal(c.rec.sev[0], 1); assert.equal(c.rec.user[0], 0b0001); assert.equal(c.rec.hour[0], 7); assert.equal(c.rec.unknown[0], 0);
});

test('every built year: the city file decodes, its counts add up to the index, and its names file belongs to it', async () => {
  const idx = JSON.parse(await readFile(url('corridors/index.json')));
  assert.deepEqual(idx.city, Object.keys(idx.years).map(Number).sort());
  for (const year of idx.city) {
    const bb = await readFile(url(`city/${year}.bin`));
    const c = decodeCity(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.byteLength));
    const names = JSON.parse(await readFile(url(`city/${year}.names.json`)));
    const y = idx.years[String(year)];
    assert.equal(c.year, year); assert.equal(names.year, year);
    assert.equal(c.rec.flags.length + c.un.flags.length, y.total - y.unmapped, `${year}: every mapped collision is in the file`);
    assert.deepEqual(names.check, c.header.nodes_check, `${year}: names belong to the city file`);
    assert.equal(names.names.length, c.nodes.n);
    assert.equal(c.nodes.start[c.nodes.n], c.rec.flags.length);
  }
});
