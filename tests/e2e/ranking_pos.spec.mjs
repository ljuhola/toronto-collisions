// Choosing a row of the ranking list flies the map there, but the address stays #top: ?pos= belongs to the city map view only.
import { test, expect } from './fixtures.mjs';
test('clicking a row of the ranking list flies the map there and the address carries no position', async ({ page }) => {
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  await page.locator('#tab-top').click();
  await page.locator('#top-body tr').first().locator('.top-name').click();
  await page.waitForFunction(() => window.__state.selectedIx != null);
  await page.waitForFunction(() => Math.abs(window.__map.getZoom() - 16.5) < 0.05, null, { timeout: 8000 });     // the map did fly there
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => new URLSearchParams(location.search).get('pos'))).toBeNull();
});
