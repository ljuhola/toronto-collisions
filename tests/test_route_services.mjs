import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routeUrl, parseRoute, createRouter, PROFILES, PROFILE_KEYS, DEFAULT_PROFILE, ROUTING_HOST } from '../frontend/js/routing.js';
import { searchUrl, parseSearch, createGeocoder, TORONTO_BBOX } from '../frontend/js/geocode.js';
import { createPacer } from '../frontend/js/netutil.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/route/${n}.json`, import.meta.url), 'utf8'));
const ok = (body, status = 200) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const noWait = { now: () => 0, sleep: async () => {}, offline: () => false };

test('route URL: the OSRM demo server, driving; coordinates are lon,lat with 5 decimals; steps and full geometry are requested', () => {
  const u = routeUrl('car', { lon: -79.123456789, lat: 43.7 }, { lon: -79.4, lat: 43.65 });
  assert.equal(u, 'https://router.project-osrm.org/route/v1/driving/-79.12346,43.7;-79.4,43.65?overview=full&geometries=geojson&steps=true');
  assert.equal(ROUTING_HOST, 'https://router.project-osrm.org');
  assert.throws(() => routeUrl('boat', { lon: 0, lat: 0 }, { lon: 1, lat: 1 }), RangeError);
});

test('driving only for now: cycling and walking are in the profile table but switched off, so the UI offers one profile and nothing can request them', () => {
  assert.deepEqual(PROFILE_KEYS, ['car']); assert.equal(DEFAULT_PROFILE, 'car');
  for (const p of ['bike', 'foot']) {
    assert.equal(PROFILES[p].enabled, false);
    assert.throws(() => routeUrl(p, { lon: 0, lat: 0 }, { lon: 1, lat: 1 }), /not available yet/);
  }
});

test('a recorded OSRM answer is parsed into a line and steps (names and refs kept)', () => {
  const r = parseRoute({ status: 200, body: fx('car_401') });
  assert.ok(r.coords.length > 100 && r.coords.every((p) => p.length === 2));
  assert.ok(Math.abs(r.distance - 28246) < 5);
  assert.ok(r.steps.some((s) => s.ref === '401' && /Highway 401/.test(s.name)));
});

test('routing errors map to kinds with readable messages', async () => {
  const kinds = async (fetchFn) => { try { await createRouter({ fetchFn, ...noWait }).route('car', { lon: -79.4, lat: 43.7 }, { lon: -79.3, lat: 43.7 }); return 'none'; } catch (e) { return `${e.kind}|${e.message}`; } };
  assert.match(await kinds(ok({ code: 'NoRoute' })), /^noroute\|No route was found/);
  assert.match(await kinds(ok({ code: 'NoSegment' }, 400)), /^nopoint\|.*too far from a road/);
  assert.match(await kinds(ok({}, 429)), /^ratelimited\|The routing service \(OSRM demo server\) .* slow down/);
  assert.match(await kinds(ok({}, 503)), /^unavailable\|The routing service .* not responding/);
  assert.match(await kinds(ok({ code: 'Ok', routes: [] })), /^badresponse\|/);
  assert.match(await kinds(async () => { throw new TypeError('Failed to fetch'); }), /^unavailable\|/);
  assert.match(await kinds(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } })), /^badresponse\|/);
  const off = createRouter({ fetchFn: ok({}), now: () => 0, sleep: async () => {}, offline: () => true });
  await assert.rejects(off.route('car', { lon: -79.4, lat: 43.7 }, { lon: -79.3, lat: 43.7 }), (e) => e.kind === 'offline');
});

test('a hung request times out with a "took too long" message', async () => {
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
  const r = createRouter({ fetchFn: hang, timeoutMs: 20, ...noWait });
  await assert.rejects(r.route('car', { lon: -79.4, lat: 43.7 }, { lon: -79.3, lat: 43.7 }), (e) => e.kind === 'timeout' && /took too long/.test(e.message));
});

test('the pacer keeps requests at least a second apart, and identical routes are served from the cache', async () => {
  let t = 0; const waits = [];
  const sleep = async (ms) => { waits.push(ms); t += ms; };
  const r = createRouter({ fetchFn: ok(fx('car_yonge')), now: () => t, sleep, offline: () => false });
  const a = { lon: -79.38565, lat: 43.67078 }, b = { lon: -79.3765, lat: 43.6447 };
  await r.route('car', a, b);
  await r.route('car', b, a);                        // a different route: second request, must wait the rest of the second
  await r.route('car', a, b);                        // cached: no request
  assert.equal(r.calls, 2);
  assert.deepEqual(waits, [1000]);
  const p = createPacer({ minGapMs: 1000, now: () => t, sleep });
  let order = [];
  await Promise.all([p(async () => order.push(1)), p(async () => order.push(2)), p(async () => order.push(3))]);
  assert.deepEqual(order, [1, 2, 3]);
});

test('search URL: Toronto box, fixed centre (not the visitor\'s view), 6 results', () => {
  const u = new URL(searchUrl('  Union Station '));
  assert.equal(u.origin, 'https://photon.komoot.io');
  assert.equal(u.searchParams.get('q'), 'Union Station');
  assert.equal(u.searchParams.get('bbox'), TORONTO_BBOX.join(','));
  assert.equal(u.searchParams.get('limit'), '6');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['bbox', 'lang', 'lat', 'limit', 'lon', 'q']);
});

test('search results: recorded Photon answers parse to plain labels; hostile text stays plain text; bad entries are dropped', () => {
  const r = parseSearch(fx('photon_union'));
  assert.equal(r[0].label, 'Union Station');
  assert.match(r[0].detail, /Bay Street/);
  assert.ok(r.every((x) => Number.isFinite(x.lon) && x.lon >= TORONTO_BBOX[0] && x.lon <= TORONTO_BBOX[2]));
  const evil = parseSearch({ features: [
    { geometry: { coordinates: [-79.38, 43.65] }, properties: { name: '<img src=x onerror=alert(1)>', street: '"><script>', city: 'Toronto' } },
    { geometry: { coordinates: [2.35, 48.85] }, properties: { name: 'Paris' } },                // outside the box
    { geometry: { coordinates: ['x', 1] }, properties: { name: 'broken' } },
    { geometry: null, properties: {} },
  ] });
  assert.equal(evil.length, 1);
  assert.equal(evil[0].label, '<img src=x onerror=alert(1)>');       // untouched text: the page escapes it with escapeHtml()
  assert.throws(() => parseSearch({}), (e) => e.kind === 'badresponse');
});

function manualTimers() {
  let id = 0; const pending = new Map();
  return { setTimer: (f, ms) => { pending.set(++id, { f, ms }); return id; }, clearTimer: (i) => pending.delete(i), fire: () => { for (const [i, t] of [...pending]) { pending.delete(i); t.f(); } }, get n() { return pending.size; } };
}
const tick = () => new Promise((r) => setImmediate(r));

test('address search is debounced: typing fires nothing until the pause; only the last query is sent; earlier ones resolve to null', async () => {
  const T = manualTimers(); const urls = [];
  const g = createGeocoder({ fetchFn: async (u) => { urls.push(u); return { ok: true, status: 200, json: async () => fx('photon_union') }; }, ...noWait, ...T });
  const first = g.search('Uni'), second = g.search('Unio'), third = g.search('Union');
  assert.equal(T.n, 1, 'one timer pending, earlier ones cleared');
  assert.equal(urls.length, 0);
  T.fire();
  assert.equal(await first, null); assert.equal(await second, null);
  const res = await third;
  assert.equal(urls.length, 1);
  assert.match(urls[0], /q=Union/);
  assert.ok(res.length > 0);
  assert.deepEqual(await g.search('ab'), [], 'under 3 characters: no request');
  assert.equal(g.calls, 1);
  const again = g.search('union');                  // cached (case-insensitive): no timer, no request
  assert.equal(T.n, 0); assert.ok((await again).length > 0); assert.equal(g.calls, 1);
});

test('a new search cancels the request in flight; its result is dropped', async () => {
  const T = manualTimers(); let aborted = 0;
  const slow = (u, { signal }) => new Promise((res, rej) => signal.addEventListener('abort', () => { aborted++; rej(new Error('x')); }));
  const g = createGeocoder({ fetchFn: slow, ...noWait, ...T });
  const a = g.search('Queen'); T.fire(); await tick();
  const b = g.search('Queen Street'); // cancels a
  assert.equal(await a, null); assert.equal(aborted, 1);
  g.cancel(); assert.equal(await b, null);
});

test('search failures are typed (so the box can say "not available, click the map")', async () => {
  const T = manualTimers();
  const g = createGeocoder({ fetchFn: ok({}, 503), ...noWait, ...T });
  const p = g.search('Queen Street'); T.fire();
  await assert.rejects(p, (e) => e.kind === 'unavailable' && e.service === 'search' && /address search/i.test(e.message));
});

test('address search: a 429 says the service is busy; a hung request says it took too long; the box can retry (nothing is cached on failure)', async () => {
  const T = manualTimers();
  const g = createGeocoder({ fetchFn: ok({}, 429), ...noWait, ...T });
  const p = g.search('Queen Street'); T.fire();
  await assert.rejects(p, (e) => e.kind === 'ratelimited' && e.service === 'search' && /busy and asked us to slow down/.test(e.message));
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
  const T2 = manualTimers();
  const h = createGeocoder({ fetchFn: hang, timeoutMs: 20, ...noWait, ...T2 });
  const q = h.search('Queen Street'); T2.fire();
  await assert.rejects(q, (e) => e.kind === 'timeout' && /took too long/.test(e.message));
});

test('address search is limited to Toronto: the request carries the Toronto box, and results outside it are dropped', () => {
  const u = new URL(searchUrl('Union Station'));
  assert.equal(u.searchParams.get('bbox'), TORONTO_BBOX.join(','));
  assert.equal(u.searchParams.get('lat'), '43.7');
  const out = parseSearch({ features: [{ geometry: { coordinates: [-73.57, 45.5] }, properties: { name: 'Montreal' } }, { geometry: { coordinates: [-79.38, 43.65] }, properties: { name: 'Toronto place' } }] });
  assert.deepEqual(out.map((r) => r.label), ['Toronto place']);
});
