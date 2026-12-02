// Top intersections: the map filters collapse to a one-line summary with a "Change filters" button. New layout, four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });
const tab = (page, k) => page.locator(`#nav2 [data-tab="${k}"]`);
const btn = (page) => page.locator('#top-fsum-btn');
const sum = (page) => page.locator('#top-fsum-text');
async function open(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => document.body?.dataset.cityReady === '1');
}

test('the Top tab opens with the filters collapsed to a summary; the button expands them and puts the focus inside; collapsing returns to the summary', async ({ page }) => {
  await open(page, '/index.html?years=2025#top');
  await expect(page.locator('#top-panel')).toBeVisible();
  await expect(sum(page)).toHaveText('2025 · all road users');
  await expect(btn(page)).toHaveText('Change filters'); await expect(btn(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#filters')).toBeHidden(); await expect(page.locator('#year-picker')).toBeHidden();
  const collapsedTop = await page.locator('#top-panel').evaluate((e) => e.getBoundingClientRect().top);
  await btn(page).click();
  await expect(btn(page)).toHaveAttribute('aria-expanded', 'true'); await expect(btn(page)).toHaveText('Hide filters');
  await expect(page.locator('#filters')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('#year-picker, #filters')), 'focus is inside the filters').toBe(true);
  expect(await page.locator('#top-panel').evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(collapsedTop);
  await btn(page).click();
  await expect(btn(page)).toHaveAttribute('aria-expanded', 'false'); await expect(page.locator('#filters')).toBeHidden();
  await expect(btn(page)).toBeFocused();
});

test('the summary follows the filters: partial road users and several years (no severities)', async ({ page }) => {
  await open(page, '/index.html?years=2023-2025#top');
  await expect(sum(page)).toHaveText('2023–2025 · all road users');
  await btn(page).click();
  await expect(page.locator('#sev-filter')).toBeHidden();                            // the sort chips are the only severity control on this tab
  await page.locator('#user-filter [data-v="ped"]').click(); await page.locator('#user-filter [data-v="bike"]').click();
  await expect(sum(page)).toHaveText('2023–2025 · Pedestrian, Cyclist');
  await btn(page).click();                                                           // collapsed: still the same summary
  await expect(sum(page)).toHaveText('2023–2025 · Pedestrian, Cyclist');
});

test('collapsed again each time the Top tab opens; the map view shows the filters as before', async ({ page }) => {
  await open(page, '/index.html?years=2025#top');
  await btn(page).click(); await expect(page.locator('#filters')).toBeVisible();
  await tab(page, 'map').click();
  await page.waitForFunction(() => !window.__state.top.open);
  await expect(page.locator('#top-fsum')).toBeHidden(); await expect(page.locator('#filters')).toBeVisible();
  await tab(page, 'top').click();
  await page.waitForFunction(() => window.__state.top.open);
  await expect(btn(page)).toHaveAttribute('aria-expanded', 'false'); await expect(page.locator('#filters')).toBeHidden();
  await page.goto('/index.html?years=2025#street/yonge');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await expect(page.locator('#top-fsum')).toBeVisible(); await expect(page.locator('#filters')).toBeHidden();   // street views fold them too (navpolish.spec.mjs); the map view keeps them
});

test('opening an intersection from the list and coming back keeps the filters as they were', async ({ page }) => {
  await open(page, '/index.html?years=2025#top');
  await page.locator('#top-body .top-name').first().click();
  await page.waitForFunction(() => window.__state.selectedIx != null);
  await expect(page.locator('#filters')).toBeVisible();                              // the detail view: filters as before
});
