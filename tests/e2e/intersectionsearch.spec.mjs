// The main search also finds intersections (in the browser, no outside request), and #intersection/<id> is the shareable address of one. New layout, four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });
const box = (page) => page.locator('#corridor-search');
const ixRows = (page) => page.locator('#street-list li.ix');
async function open(page, url = '/index.html') {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.body?.dataset.cityReady === '1' || document.body?.dataset.ready === '1');
  return problems;
}
async function type(page, text) { await box(page).click(); await box(page).fill(''); await box(page).pressSequentially(text, { delay: 10 }); }
const BLOOR_YONGE = 'Bloor St E & Yonge St & Bloor St W';

test('placeholder says street or intersection', async ({ page }) => {
  await open(page);
  await expect(box(page)).toHaveAttribute('placeholder', 'Search a street or intersection');
});

test('"Yonge & Bloor", "Yonge and Bloor", "Bloor Yonge", "yonge/bloor" and partial names find the intersection, in either order, with abbreviations', async ({ page }) => {
  const problems = await open(page);
  for (const q of ['Yonge & Bloor', 'Yonge and Bloor', 'Bloor Yonge', 'yonge/bloor', 'yonge st bloor st w', 'Yonge Street and Bloor Street West']) {
    await type(page, q);
    await expect(ixRows(page).first(), q).toContainText(BLOOR_YONGE);
  }
  await type(page, 'kennedy ellesm');
  await expect(ixRows(page).first()).toContainText(/Ellesmere Rd & Kennedy Rd|Kennedy Rd & Ellesmere Rd/);
  await type(page, 'ellesm kenn');
  await expect(ixRows(page).first()).toContainText(/Ellesmere Rd & Kennedy Rd|Kennedy Rd & Ellesmere Rd/);
  await type(page, 'queen west spadina');
  await expect(ixRows(page).first()).toContainText('Spadina Ave & Queen St W');
  expect(problems).toEqual([]);
});

test('results are labelled: Intersection (with an icon and the collisions of the selected years) before the streets; Main street and Street for streets; one street name gives streets only', async ({ page }) => {
  await open(page);
  await type(page, 'yonge bloor');
  const first = ixRows(page).first();
  await expect(first).toContainText('Intersection'); await expect(first).toContainText(/\d+ collisions? in 2025/); await expect(first.locator('svg.ix-icon')).toBeVisible();
  expect(await page.locator('#street-list li').first().getAttribute('class')).toContain('ix');           // intersections come first
  await type(page, 'bloor');
  await expect(page.locator('#street-list li', { hasText: 'Main street' }).first()).toBeVisible();
  await expect(page.locator('#street-list li', { hasText: /Street ·/ }).first()).toBeVisible();
  expect(await ixRows(page).count()).toBe(0);                                              // one street name: no intersections
  await type(page, 'yonge st');
  expect(await ixRows(page).count()).toBe(0);
});

test('the most busy intersection comes first; the count follows the selected years', async ({ page }) => {
  await open(page, '/index.html?years=2023-2025');
  await type(page, 'dundas yonge');
  const rows = await ixRows(page).allInnerTexts();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]).toMatch(/in 2023–2025/);
  const counts = rows.map((r) => Number(/· ([\d,]+) collision/.exec(r)[1].replace(/,/g, '')));
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
});

test('picking an intersection flies the map there and opens its panel; the address is #intersection/<id> without ?pos=; a reload and Back/Close work', async ({ page }) => {
  const problems = await open(page, '/index.html?years=2025');
  await type(page, 'yonge and bloor');
  await ixRows(page).first().dispatchEvent('mousedown');
  await page.waitForFunction(() => window.__state.selectedIx != null && /^#intersection\/\d+$/.test(location.hash));
  const id = await page.evaluate(() => window.__state.selectedIx);
  expect(await page.evaluate(() => location.hash)).toBe(`#intersection/${id}`);
  await expect(page.locator('#detail h2')).toHaveText(BLOOR_YONGE);
  await expect(page.locator('#detail h2')).toBeInViewport();                                // the panel is in view, not under the legend and filters
  await page.waitForFunction(() => Math.abs(window.__map.getZoom() - 16.5) < 0.05, null, { timeout: 8000 });
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => location.search)).toBe('?years=2025');                  // the hash defines the view: no ?pos=
  const c = await page.evaluate(() => window.__map.getCenter());
  expect(Math.abs(c.lat - 43.670)).toBeLessThan(0.01); expect(Math.abs(c.lng + 79.387)).toBeLessThan(0.01);
  await page.reload();                                                                      // the shared address opens the same panel and flies there
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__state.selectedIx != null);
  await expect(page.locator('#detail h2')).toHaveText(BLOOR_YONGE);
  await page.waitForFunction(() => Math.abs(window.__map.getZoom() - 16.5) < 0.05, null, { timeout: 8000 });
  await page.locator('#detail button.back').click();                                        // Close
  await page.waitForFunction(() => window.__state.selectedIx == null && location.hash === '#city');
  await page.goBack().catch(() => {});
  expect(problems).toEqual([]);
});

test('from a street view the search opens the intersection on the city map; a link to a place with no collisions goes to the city map', async ({ page }) => {
  await open(page, '/index.html#street/bloor');
  await page.waitForFunction(() => window.__state.view === 'corridor' && document.body.dataset.ready === '1');
  await type(page, 'spadina bloor');
  await expect(ixRows(page).first()).toContainText('Intersection');
  await ixRows(page).first().dispatchEvent('mousedown');
  await page.waitForFunction(() => window.__state.view === 'city' && window.__state.selectedIx != null && /^#intersection\//.test(location.hash));
  await expect(page.locator('#detail h2')).toContainText(/Spadina/);
  await page.goto('/index.html#intersection/1');
  await page.waitForFunction(() => document.body?.dataset.cityReady === '1');
  expect(await page.evaluate(() => [window.__state.view, window.__state.selectedIx, location.hash])).toEqual(['city', null, '#city']);
});

test('an intersection with no collisions in the selected years is still found (zero last), opens its panel with "No collisions in <years>", and has a shareable link', async ({ page }) => {
  const problems = await open(page, '/index.html?years=2025');
  const zero = await page.evaluate(async () => {                                            // the first two-street intersection that has collisions in 2014 but none in 2025
    const d = await import('/js/data.js'); const [all, c] = await Promise.all([d.loadAllIntersections(), d.loadCity(2025)]);
    const have = new Set(c.nodes.id);
    for (let i = 0; i < all.n; i++) if (!have.has(all.ids[i]) && / & /.test(all.names[i]) && !/ & .* & /.test(all.names[i])) return { id: all.ids[i], name: all.names[i] };
    return null;
  });
  expect(zero, 'some intersection has collisions only in other years').not.toBeNull();
  await type(page, zero.name);
  const row = ixRows(page).filter({ hasText: zero.name }).first();
  await expect(row).toContainText('No collisions in 2025');
  const counts = (await ixRows(page).allInnerTexts()).map((r) => (/No collisions/.test(r) ? 0 : Number(/· ([\d,]+) collision/.exec(r)[1].replace(/,/g, ''))));
  expect(counts).toEqual([...counts].sort((a, b) => b - a));                                // zero last
  await row.dispatchEvent('mousedown');
  await page.waitForFunction((id) => window.__state.selectedIx === id && location.hash === `#intersection/${id}`, zero.id);
  await expect(page.locator('#detail h2')).toHaveText(zero.name);
  await expect(page.locator('#detail [data-none]')).toHaveText('No collisions in 2025');
  await expect(page.locator('#detail h2')).toBeInViewport();
  await page.waitForFunction(() => Math.abs(window.__map.getZoom() - 16.5) < 0.05, null, { timeout: 8000 });
  await page.reload();                                                                      // the link opens the same panel (it does not fall back to the city map)
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__state.selectedIx != null);
  await expect(page.locator('#detail [data-none]')).toHaveText('No collisions in 2025');
  expect(await page.evaluate(() => location.hash)).toBe(`#intersection/${zero.id}`);
  await page.evaluate(() => document.querySelector('#year-toggle button[data-y="2014"]').click());   // changing the year with the panel open keeps the intersection (it must not fall back to the city map)
  await page.waitForFunction(() => { const s = window.__state; return s.yearsSel.includes(2014) && !s.yearsPending; }, null, { timeout: 30_000 });
  await expect(page.locator('#detail h2')).toHaveText(zero.name);
  expect(await page.evaluate(() => window.__state.selectedIx)).toBe(zero.id);
  expect(await page.evaluate(() => location.hash)).toBe(`#intersection/${zero.id}`);
  await page.goto(`/index.html?years=2014#intersection/${zero.id}`);                         // in a year that has them it is an ordinary panel
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__state.selectedIx != null);
  await expect(page.locator('#detail .big b').first()).not.toHaveText('No collisions');
  await expect(page.locator('#detail h2')).toHaveText(zero.name);
  expect(problems).toEqual([]);
});

test('the search makes no outside request, and typing stays quick', async ({ page }) => {
  const hosts = new Set();
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http')) hosts.add(u.host); });
  await open(page);
  await type(page, 'yonge bloor'); await expect(ixRows(page).first()).toBeVisible();      // the data is loaded now
  hosts.clear();
  const ms = await page.evaluate(async () => {
    const el = document.getElementById('corridor-search'), t = performance.now(); let n = 0;
    for (const q of ['kennedy e', 'kennedy el', 'kennedy ell', 'kennedy elle', 'kennedy ellesm']) { el.value = q; el.dispatchEvent(new Event('input', { bubbles: true })); n++; }
    return (performance.now() - t) / n;
  });
  expect(ms, `${ms.toFixed(1)} ms per keystroke`).toBeLessThan(150);                       // generous: a Pixel 7 profile is throttled by the test machine
  expect([...hosts].filter((h) => !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h))).toEqual([]);
});
