// url-cleanup: #street/<slug> for the main streets (a main street wins over an any-street slug), old #corridor/<slug> links redirect for good, ?pos= only in the city map view. Four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });
async function open(page, url) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' || document.body?.dataset.cityReady === '1');
  return problems;
}

test('a main street opens at #street/<slug> and writes that hash; the old #corridor form redirects to it and keeps the other parameters', async ({ page }) => {
  const problems = await open(page, '/index.html?years=2024#corridor/yonge');
  await page.waitForFunction(() => window.__state.view === 'corridor' && window.__state.corridor === 'yonge');
  expect(await page.evaluate(() => [location.hash, location.search])).toEqual(['#street/yonge', '?years=2024']);
  await open(page, '/index.html#/corridor/bloor');                                       // the old forms with the extra slash too
  expect(await page.evaluate(() => [location.hash, window.__state.corridor])).toEqual(['#street/bloor', 'bloor']);
  expect(problems).toEqual([]);
});

test('the old form of a slug that is not a main street goes to the city map; Back from a redirected link does not loop', async ({ page }) => {
  await open(page, '/index.html#corridor/no-such-street');
  expect(await page.evaluate(() => [location.hash, window.__state.view])).toEqual(['#city', 'city']);
  await page.goto('/index.html#city'); await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await page.evaluate(() => { location.hash = '#corridor/jane'; });                      // a visitor pasting an old link into a running page
  await page.waitForFunction(() => window.__state.view === 'corridor' && window.__state.corridor === 'jane');
  expect(await page.evaluate(() => location.hash)).toBe('#street/jane');
});

test('a main street wins over an any-street slug; any-street slugs and pieces keep working; a main street has no pieces', async ({ page }) => {
  await open(page, '/index.html#street/yonge');
  expect(await page.evaluate(() => [window.__state.view, window.__state.corridor])).toEqual(['corridor', 'yonge']);         // the curated main street
  await open(page, '/index.html#street/yonge-st');                                       // the City-data street of the same road: an any-street slug
  await page.waitForFunction(() => window.__state.view === 'street' && window.__state.street?.status === 'ready', null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__state.street.slug)).toBe('yonge-st');
  await open(page, '/index.html#street/yonge/2');                                        // the piece is ignored for a main street
  expect(await page.evaluate(() => [window.__state.view, location.hash])).toEqual(['corridor', '#street/yonge']);
  await open(page, '/index.html#street/dufferin-st/2');
  await page.waitForFunction(() => window.__state.view === 'street' && window.__state.street?.status === 'ready', null, { timeout: 30_000 });
  expect(await page.evaluate(() => [window.__state.street.slug, window.__state.street.piece, location.hash])).toEqual(['dufferin-st', 1, '#street/dufferin-st/2']);
});

test('no any-street slug equals a main street slug in the shipped data', async ({ page }) => {
  const res = await page.request.get('/data/streets/index.json'), idx = (await res.json()).streets.map((r) => r[0]);
  const mains = (await (await page.request.get('/data/corridors/index.json')).json()).corridors.map((c) => c.slug);
  expect(mains.length).toBe(56);
  expect(mains.filter((m) => idx.includes(m))).toEqual([]);
});

test('?pos= is only in the city map view: the Streets list, a street, the Top list and a route drop it; coming back to the map writes it again, rounded', async ({ page }) => {
  await open(page, '/index.html?years=2025#city');
  await page.waitForFunction(() => /pos=/.test(location.search));
  await page.evaluate(() => window.__map.jumpTo({ center: [-79.40019, 43.67021], zoom: 13.26 }));
  await page.waitForFunction(() => new URLSearchParams(location.search).get('pos') === '13.3/43.6702/-79.4002');
  const posOf = () => page.evaluate(() => new URLSearchParams(location.search).get('pos'));
  await page.locator('#nav2 [data-tab="streets"]').click();
  await page.waitForFunction(() => location.hash === '#streets' && !/pos=/.test(location.search));
  await page.locator('#nav2 [data-tab="top"]').click();
  await page.waitForFunction(() => location.hash === '#top' && !/pos=/.test(location.search));
  await page.evaluate(() => window.__map.jumpTo({ center: [-79.39, 43.66], zoom: 12 })); await page.waitForTimeout(700);
  expect(await posOf()).toBeNull();                                                      // moving the map under the Top list adds nothing
  await page.evaluate(() => { location.hash = '#street/bloor'; });
  await page.waitForFunction(() => window.__state.view === 'corridor' && !/pos=/.test(location.search));
  expect(await page.evaluate(() => location.search)).toBe('?years=2025');
  await page.locator('#nav2 [data-tab="map"]').click();
  await page.waitForFunction(() => window.__state.view === 'city' && /pos=/.test(location.search));
  expect(await posOf()).toMatch(/^\d{1,2}(\.\d)?\/43\.\d{1,4}\/-79\.\d{1,4}$/);
});
