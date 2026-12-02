// The site icon (a white map pin on our blue), its links in both pages, and a clean browser console on load.
import { test, expect } from './fixtures.mjs';

const pages = [['/index.html', 'the map'], ['/about.html', 'the About page']];

for (const [url, name] of pages) {
  test(`${name} links the SVG icon, the ICO and the Apple touch icon`, async ({ page }) => {
    await page.goto(url);
    expect(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')).toBe('favicon.svg');
    expect(await page.locator('link[rel="icon"][sizes="16x16 32x32"]').getAttribute('href')).toBe('favicon.ico');
    expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('apple-touch-icon.png');
  });
}

test('the three icon files exist with the right types; the ICO holds 16 and 32 px images and the Apple icon is 180 px; the SVG uses our blue and no green', async ({ page }) => {
  // fetched through the test runner, not the page: the browser tool itself refuses a page fetch of /favicon.ico
  const get = async (u) => { const r = await page.request.get(u); return { status: r.status(), type: r.headers()['content-type'], buf: await r.body() }; };
  const ico = await get('/favicon.ico'), apple = await get('/apple-touch-icon.png'), svg = await get('/favicon.svg');
  expect([ico.status, apple.status, svg.status]).toEqual([200, 200, 200]);
  expect(ico.type).toBe('image/x-icon'); expect(apple.type).toBe('image/png'); expect(svg.type).toContain('image/svg+xml');
  expect([ico.buf.readUInt16LE(0), ico.buf.readUInt16LE(2), ico.buf.readUInt16LE(4)]).toEqual([0, 1, 2]);          // reserved, type = icon, two images
  expect([0, 1].map((i) => [ico.buf[6 + 16 * i], ico.buf[7 + 16 * i]])).toEqual([[16, 16], [32, 32]]);
  for (const i of [0, 1]) expect([...ico.buf.subarray(ico.buf.readUInt32LE(6 + 16 * i + 12), ico.buf.readUInt32LE(6 + 16 * i + 12) + 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);   // PNG images inside the ICO
  expect([...apple.buf.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect([apple.buf.readUInt32BE(16), apple.buf.readUInt32BE(20)]).toEqual([180, 180]);
  const text = svg.buf.toString('utf8');
  expect(text).toContain('#0b5cad');
  const hues = [...text.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi)].map(([, h]) => {                                    // every colour in the icon: none may be green (the project palette has no green)
    const v = h.length === 3 ? [...h].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
    const [r, g, b] = v.map((x) => x / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const hue = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    return { hex: h, hue, sat: max === 0 ? 0 : d / max };
  });
  expect(hues.length).toBeGreaterThan(1);
  for (const c of hues) expect(c.sat < 0.2 || c.hue < 80 || c.hue > 170, `#${c.hex} is green`).toBe(true);
});

test('the console is clean on load: no warnings or errors (the favicon is found, and the basemap style produces no "Expected value to be of type number" warning)', async ({ page }) => {
  const bad = [];
  page.on('console', (m) => { if (['warning', 'error'].includes(m.type()) && !/GL Driver|Failed to load resource.*(tiles|openfreemap)|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\//i.test(m.text())) bad.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => bad.push(`pageerror: ${e}`));
  const notFound = [];
  page.on('response', (r) => { if (r.status() >= 400 && /\.(ico|svg|png)$/.test(new URL(r.url()).pathname)) notFound.push(`${r.status()} ${r.url()}`); });
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  await page.waitForTimeout(1500);
  expect(bad).toEqual([]);
  expect(notFound).toEqual([]);
});

test('the basemap style is patched as it loads: the three road-shield layers filter on ref_length with a default', async ({ page }) => {
  // a tiny hermetic style (an empty GeoJSON source: no tiles are requested) carrying the real filter of OpenFreeMap positron's three road-shield layers
  const FILTER = ['all', ['<=', ['get', 'ref_length'], 6], ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], ['match', ['get', 'network'], ['us-highway', 'us-interstate', 'us-state'], false, true]];
  const IDS = ['highway-shield-non-us', 'highway-shield-us-interstate', 'road_shield_us'];
  const style = { version: 8, sources: { s: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } }, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: IDS.map((id) => ({ id, type: 'symbol', source: 's', filter: FILTER, layout: { 'text-field': 'x', 'text-font': ['Noto Sans Regular'] } })) };
  await page.route('https://tiles.openfreemap.org/styles/positron', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(style) }));   // later routes win over the fixture's
  await page.goto('/index.html#city');
  await page.waitForFunction((ids) => ids.every((id) => window.__map?.getLayer(id)), IDS);
  const filters = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, JSON.stringify(window.__map.getLayer(id).filter)])), IDS);
  for (const [id, f] of Object.entries(filters)) {
    expect(f, id).toContain('["coalesce",["get","ref_length"],1000000000]');
    expect(f, id).not.toContain('["<=",["get","ref_length"]');
  }
});
