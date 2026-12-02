// The welcome card at the top of the city-map panel (new layout): a first visit shows it, the three buttons do what they say, the close button is remembered in this browser
// (and blocked storage never breaks anything), and on phones the sheet is raised only as far as the card needs.
import { test, expect } from './fixtures.mjs';

test.use({ welcome: 'show', navLayout: 'default' });                       // a first visit, on the new layout

const isPhone = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
async function open(page, hash = '#city', search = '') {
  await page.goto(`/index.html${search}${hash}`);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' && window.__map?.isStyleLoaded());
  await page.waitForFunction(() => document.body.dataset.view !== 'city' || document.body.dataset.cityReady === '1');
}
const card = (page) => page.locator('#welcome');
const geometry = (page) => page.evaluate(() => {
  const c = document.querySelector('#welcome'), b = document.querySelector('#sheet-body'), s = document.querySelector('#sheet');
  const cr = c.getBoundingClientRect(), br = b.getBoundingClientRect();
  return { cardTop: cr.top, cardBottom: cr.bottom, bodyTop: br.top, bodyBottom: br.bottom, bodyH: b.clientHeight, scrollTop: b.scrollTop, sheetVar: document.documentElement.style.getPropertyValue('--sheet-h'), sheetH: s.getBoundingClientRect().height, w: innerWidth, h: innerHeight };
});

test('first visit: a heading, the live number for the selected year, three buttons and a close button, above the legend', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Where do collisions happen in Toronto?' })).toHaveCount(1);
  await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('Where do collisions happen in Toronto?');
  await expect(page.locator('#welcome-line')).toHaveText('56,969 police-reported collisions mapped in 2025');
  expect(await card(page).locator('.w-btn').evaluateAll((b) => b.map((x) => x.firstChild.textContent.trim()))).toEqual(['Search your street', 'Check a route', 'Top intersections']);
  expect(await card(page).locator('button').evaluateAll((b) => b.map((x) => x.dataset.w))).toEqual(['search', 'route', 'top', 'close']);   // focus order
  await expect(card(page).getByRole('button', { name: 'Close the welcome card' })).toBeVisible();
  const y = await page.evaluate(() => ({ card: document.querySelector('#welcome').getBoundingClientRect().bottom, intro: document.querySelector('#intro').getBoundingClientRect().top }));
  expect(y.card).toBeLessThanOrEqual(y.intro);
  await expect(page.locator('#intro-legend li').first()).toBeVisible();             // legend, years and filters stay below it
});

test('the number follows the selected years and ignores the filters', async ({ page }) => {
  await open(page, '#city', '?years=2014-2025');
  await expect(page.locator('#welcome-line')).toHaveText('661,597 police-reported collisions mapped in 2014–2025');
  await page.evaluate(() => window.__update({ filters: { sev: ['fatal'], users: ['pedestrian'] } }));
  await page.waitForTimeout(300);
  await expect(page.locator('#welcome-line')).toHaveText('661,597 police-reported collisions mapped in 2014–2025');
  await open(page);
  await page.evaluate(() => document.querySelector('#year-toggle button[data-y="2024"]').click());
  await page.waitForFunction(() => window.__state.yearsSel.join() === '2024' && !window.__state.yearsPending, null, { timeout: 30000 });
  const want = await page.evaluate(() => { const r = window.__state.index.years['2024']; return (r.total - r.unmapped).toLocaleString('en-CA'); });
  await expect(page.locator('#welcome-line')).toHaveText(`${want} police-reported collisions mapped in 2024`);
});

test('"Search your street" focuses the search box (a phone folds the sheet first), "Check a route" opens route mode, "Top intersections" opens the list', async ({ page }) => {
  await open(page);
  await card(page).locator('[data-w="search"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('corridor-search');
  if (isPhone(page)) await expect(page.locator('#sheet')).toHaveClass(/collapsed/);
  await open(page);
  await card(page).locator('[data-w="route"]').click();
  await page.waitForFunction(() => document.body.dataset.view === 'route');
  await expect(card(page)).toBeHidden();
  await open(page);
  await card(page).locator('[data-w="top"]').click();
  await page.waitForFunction(() => location.hash === '#top');
  await expect(card(page)).toBeHidden();
  await page.locator('#nav2 [data-tab="map"]').click();                              // back on the city map the card is there again (it was not closed)
  await expect(card(page)).toBeVisible();
});

test('it shows only in the city map view: not in a street, the Streets list, Top, a route or an intersection; not in the old layout', async ({ page }) => {
  for (const hash of ['#street/yonge', '#street/dufferin-st', '#streets', '#top', '#route', '#intersection/13463436']) {
    await open(page, hash);
    await expect(card(page), hash).toBeHidden();
  }
  await open(page, '#city'); await expect(card(page)).toBeVisible();
  await page.goto('/index.html?nav=off#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1' && document.body.dataset.cityReady === '1');
  await expect(card(page)).toBeHidden();
});

test('closing it is remembered in this browser: one flag, focus stays in the panel, a reload keeps it closed', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);                  // visiting writes nothing
  await card(page).locator('.w-close').click();
  await expect(card(page)).toBeHidden();
  expect(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))).toEqual({ 'tcm-welcome-closed': '1' });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('intro-text');
  await expect(page.locator('#intro-legend li').first()).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await expect(card(page)).toBeHidden();
  await open(page, '#city', '?years=2023');
  await expect(card(page)).toBeHidden();
});

test('blocked or full storage breaks nothing: the card shows, closes for this visit, and shows again next time', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().addInitScript(() => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  await open(page);
  await expect(card(page)).toBeVisible();
  await card(page).locator('.w-close').click();
  await expect(card(page)).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await expect(card(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a full storage (setItem throws) also breaks nothing', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await open(page);
  await card(page).locator('.w-close').click();
  await expect(card(page)).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await expect(card(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('the buttons are at least 40 px high and wide', async ({ page }) => {
  await open(page);
  for (const b of await card(page).locator('button').all()) {
    const r = await b.boundingBox();
    expect(Math.min(r.width, r.height), await b.getAttribute('data-w')).toBeGreaterThanOrEqual(40);
  }
});

test('phone: the card is always fully visible without dragging; the sheet keeps its default height when the card fits and is raised only as much as needed on small screens', async ({ page }) => {
  test.skip(!isPhone(page), 'phone sizes only');
  for (const [w, h] of [[null, null], [375, 667], [320, 568]]) {
    if (w) await page.setViewportSize({ width: w, height: h });
    await open(page);
    await page.waitForTimeout(400);
    const g = await geometry(page);
    expect(g.cardBottom, `${g.w}x${g.h}: the card is fully inside the sheet`).toBeLessThanOrEqual(g.bodyBottom + 0.5);
    expect(g.cardTop).toBeGreaterThanOrEqual(g.bodyTop - 0.5);
    if (g.sheetVar) {                                                                 // raised: only just enough (the card plus a 12 px gap)
      const slack = g.bodyBottom - g.cardBottom;
      expect(slack, `${g.w}x${g.h}: raised only as much as needed`).toBeLessThanOrEqual(14);
      expect(g.sheetH).toBeLessThanOrEqual(g.h * 0.72 + 1);
    }
    if (g.w === 412 && g.h >= 800) expect(g.sheetVar, 'Pixel 7: the default 52% is enough').toBe('');
    await card(page).locator('.w-close').click();                                    // closed: back to the default height
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--sheet-h'))).toBe('');
    await page.evaluate(() => localStorage.clear());
  }
});
