// The map position in the address (?pos=zoom/lat/lon, zoom to 1 decimal and coordinates to 4): only the city map view carries it; shared city-map links open at that spot, and the address follows the map. Street, Streets list, route and Top views are defined by their hash and drop it.
import { test, expect, NEW_LAYOUT } from './fixtures.mjs';
import { readFileSync } from 'node:fs';

const FX = (n) => JSON.parse(readFileSync(new URL(`../fixtures/route/${n}.json`, import.meta.url), 'utf8'));
async function boot(page, url) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${url}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return problems;
}
const cam = (page) => page.evaluate(() => { const c = window.__map.getCenter(); return { lon: c.lng, lat: c.lat, zoom: window.__map.getZoom(), pitch: window.__map.getPitch(), bearing: window.__map.getBearing() }; });
const posOf = (page) => page.evaluate(() => new URLSearchParams(location.search).get('pos'));
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const near = (c, lat, lon, zoom) => { expect(Math.abs(c.lat - lat)).toBeLessThan(0.0002); expect(Math.abs(c.lon - lon)).toBeLessThan(0.0002); expect(Math.abs(c.zoom - zoom)).toBeLessThan(0.05); };

test('a link with a position opens the map exactly there (city view), and nothing moves it away', async ({ page }) => {
  const problems = await boot(page, '?pos=14.5/43.65321/-79.38318#city');
  near(await cam(page), 43.65321, -79.38318, 14.5);
  await settle(page, 1200);
  near(await cam(page), 43.65321, -79.38318, 14.5);              // data loading and fits do not pull it back to the whole-city view
  expect(await posOf(page)).toBe('14.5/43.6532/-79.3832');
  expect(problems).toEqual([]);
});

test('the address follows the map in the city map view, other parameters stay, and the link reopens at the same spot', async ({ page }) => {
  await boot(page, '?years=2023-2025#city');
  await page.waitForFunction(() => /pos=/.test(location.search));
  await page.evaluate(() => window.__map.jumpTo({ center: [-79.4001, 43.6702], zoom: 13.2 }));
  await page.waitForFunction(() => new URLSearchParams(location.search).get('pos') === '13.2/43.6702/-79.4001');
  expect(await page.evaluate(() => new URLSearchParams(location.search).get('years'))).toBe('2023-2025');
  expect(await page.evaluate(() => location.search)).toContain('years=2023-2025');
  const url = page.url();
  await page.goto(url);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  near(await cam(page), 43.6702, -79.4001, 13.2);
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2023, 2024, 2025]);
});

test('a street link that carries a position fits the street instead and the position is dropped from the address; other parameters stay', async ({ page }) => {
  await boot(page, '?years=2025&pos=16/43.66891/-79.38573#street/bloor');
  await page.waitForFunction(() => window.__state.view === 'corridor' && window.__state.doc?.slug === 'bloor');
  await settle(page, 1200);
  expect(Math.abs((await cam(page)).zoom - 16), 'the street is fitted, not the position').toBeGreaterThan(0.3);
  expect(await posOf(page)).toBeNull();
  expect(await page.evaluate(() => location.search)).toBe('?years=2025');
  await page.evaluate(() => window.__map.jumpTo({ center: [-79.4, 43.67], zoom: 14 })); await settle(page);   // moving the map in a street view adds nothing
  expect(await posOf(page)).toBeNull();
});

test('a link to an any-street piece, the Streets list, the Top list or a route drops a position; the city map keeps it', async ({ page }) => {
  await page.route('https://router.project-osrm.org/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FX('car_gardiner')) }));
  await boot(page, '?pos=15.5/43.7007/-79.4640#street/marlee-ave');
  await page.waitForFunction(() => window.__state.view === 'street' && window.__state.street?.status === 'ready' && window.__state.doc?.slug === 'street', null, { timeout: 30_000 });
  await settle(page, 800); expect(await posOf(page)).toBeNull();
  await boot(page, '?pos=13.5/43.64102/-79.42311#route/-79.469,43.637;-79.378,43.645/car');
  await page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.slug === 'route', null, { timeout: 30_000 });
  await settle(page, 800); expect(await posOf(page)).toBeNull();
  if (NEW_LAYOUT) {
    await boot(page, '?pos=13.5/43.64102/-79.42311#streets'); await settle(page, 800); expect(await posOf(page)).toBeNull();
    await boot(page, '?pos=13.5/43.64102/-79.42311#top'); await settle(page, 800); expect(await posOf(page)).toBeNull();
  }
  await boot(page, '?pos=13.5/43.6410/-79.4231#city'); await settle(page, 800);
  expect(await posOf(page)).toBe('13.5/43.6410/-79.4231');
});

test('a position that is not in Toronto, or not a position, is ignored', async ({ page }) => {
  for (const bad of ['?pos=15/10/10', '?pos=abc', '?pos=15/43.65', '?pos=99/43.65/-79.38', '?pos=15/43.65/-79.38/5/7']) {
    await boot(page, `${bad}#city`);
    await settle(page, 900);
    const c = await cam(page);
    expect(c.zoom, bad).toBeLessThan(13);                                       // the whole-city view, not the garbage
    expect(c.lat, bad).toBeGreaterThan(NEW_LAYOUT ? 43.4 : 43.5); expect(c.lat, bad).toBeLessThan(43.9);
  }
});

test('panning and zooming never add back-button entries: the address is replaced, not pushed', async ({ page }) => {
  await boot(page, '#city');
  await page.waitForFunction(() => /pos=/.test(location.search));
  const before = await page.evaluate(() => history.length);
  for (const [lon, lat, z] of [[-79.41, 43.66, 13], [-79.37, 43.7, 14.5], [-79.3, 43.72, 12]]) {
    await page.evaluate(([a, b, c]) => window.__map.jumpTo({ center: [a, b], zoom: c }), [lon, lat, z]);
    await page.waitForFunction((l) => (new URLSearchParams(location.search).get('pos') ?? '').split('/')[1] === l, lat.toFixed(4));
  }
  expect(await page.evaluate(() => history.length)).toBe(before);
});
