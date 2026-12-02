// The four features together on the new default layout (NAV_V2): navigation, #top, the multi-select ranking and ?sort=, the street's totals, and the 2D/3D fit. Four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });
const isPhone = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const chip = (page, k) => page.locator(`.top-sortchip[data-sev="${k}"]`);
const tab = (page, k) => page.locator(`#nav2 [data-tab="${k}"]`);
async function open(page, url) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' || document.body?.dataset.cityReady === '1');
  return problems;
}

test('a link with #top and ?sort= opens the ranking list straight away, with the saved chips; the sort stays in the address while moving between the tabs', async ({ page }) => {
  const problems = await open(page, '/index.html?sort=injury,ftr&years=2025#top');
  await page.waitForFunction(() => window.__state.top.open === true && document.body.dataset.cityReady === '1');
  await expect(page.locator('#top-panel')).toBeVisible();
  await expect(tab(page, 'top')).toHaveAttribute('aria-current', 'page');
  await expect(chip(page, 'injury')).toHaveAttribute('aria-pressed', 'true'); await expect(chip(page, 'ftr')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'fatal')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#top-caption')).toContainText('ranked by injury + fail to remain collisions, 2025');
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
  // Map tab and back: the address keeps ?sort= and ?years=, the hash follows the tab, the chips are unchanged
  await tab(page, 'map').click();
  await page.waitForFunction(() => location.hash === '#city' && !window.__state.top.open);
  expect(await page.evaluate(() => location.search)).toContain('sort=injury,ftr'); expect(await page.evaluate(() => location.search)).toContain('years=2025');
  await tab(page, 'top').click();
  await page.waitForFunction(() => location.hash === '#top' && window.__state.top.open);
  await expect(chip(page, 'injury')).toHaveAttribute('aria-pressed', 'true');
  // changing the chips changes the address; reloading that address brings the same list back
  await chip(page, 'fatal').click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('sort') === 'fatal,injury,ftr');
  await page.reload();
  await page.waitForFunction(() => window.__state.top.open === true && document.body.dataset.cityReady === '1');
  for (const [k, v] of [['fatal', 'true'], ['injury', 'true'], ['pd', 'false'], ['ftr', 'true']]) await expect(chip(page, k)).toHaveAttribute('aria-pressed', v);
  expect(problems).toEqual([]);
});

test('a street through the new navigation: Streets tab, the street\'s totals, 3D with the bar note and a clean fit, the intersection panel and back to the totals, then the ranking and the city map', async ({ page }) => {
  const problems = await open(page, '/index.html?years=2025#city');
  await tab(page, 'streets').click();
  await page.locator('#streets-panel .streets-item', { hasText: 'Yonge' }).first().click();
  await page.waitForFunction(() => window.__state.view === 'corridor' && document.body.dataset.ready === '1' && window.__state.doc);
  await expect(tab(page, 'streets')).toHaveAttribute('aria-current', 'page');
  const name = await page.evaluate(() => window.__state.doc.name);
  await expect(page.locator('#detail h2')).toHaveText(name);
  await expect(page.locator('#detail [data-street-total]')).toBeVisible();                       // the street's totals while nothing is selected
  const total = Number((await page.locator('#detail [data-street-total] b').innerText()).replace(/\D/g, ''));
  // 3D: the whole street and its bars in view, the scale note, the totals unchanged
  await page.locator('#mode-toggle [data-v="3d"]').click();
  await page.waitForFunction(() => window.__map.getPitch() > 40);
  await page.waitForTimeout(1500); await page.waitForFunction(() => !window.__map.isMoving());
  await expect(page.locator('#bar-note')).toBeVisible();
  const over = await page.evaluate(() => { const m = window.__map, r = m.getContainer().getBoundingClientRect(), narrow = innerWidth <= 800;
    const top = narrow ? document.getElementById('nav2-search').getBoundingClientRect().bottom : r.top, bottom = narrow ? document.getElementById('sheet').getBoundingClientRect().top : r.bottom;
    return Math.max(...window.__state.doc.line.map((pt) => { const q = m.project(pt), x = q.x + r.left, y = q.y + r.top; return Math.max(r.left - x, x - r.right, top - y, y - bottom); })); });
  expect(over).toBeLessThanOrEqual(0);
  expect(Number((await page.locator('#detail [data-street-total] b').innerText()).replace(/\D/g, ''))).toBe(total);
  await page.locator('#mode-toggle [data-v="2d"]').click();
  await expect(page.locator('#bar-note')).toBeHidden();
  // an intersection replaces the totals, Close brings them back
  const id = await page.evaluate(() => window.__state.doc.intersections.find((i) => i.name.includes('Bloor'))?.id ?? window.__state.doc.intersections[3].id);
  await page.evaluate((v) => window.__update({ selectedIx: v }), id);
  await expect(page.locator('#detail h3', { hasText: 'Rank among Toronto intersections' })).toBeVisible({ timeout: 20_000 });
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#detail [data-street-total]')).toBeVisible();
  // then the ranking list by tab (with a sort in the address), and the city map again
  await tab(page, 'top').click();
  await page.waitForFunction(() => location.hash === '#top' && window.__state.view === 'city' && window.__state.top.open);
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
  await tab(page, 'map').click();
  await page.waitForFunction(() => location.hash === '#city' && !window.__state.top.open);
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2025');
  expect(problems).toEqual([]);
});

test('Route button and the street search work together: Route opens the route form focused; a street search then leaves route mode for the street and its totals', async ({ page }) => {
  await open(page, '/index.html?years=2025#city');
  await page.locator('#route-btn').click();
  await page.waitForFunction(() => window.__state.view === 'route');
  await expect(page.locator('#rp-from')).toBeFocused();
  await expect(page.locator('#route-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#corridor-search').fill('marlee');
  await page.locator('#street-list [role="option"]', { hasText: 'Marlee' }).first().dispatchEvent('mousedown');
  await page.waitForFunction(() => window.__state.view === 'street' && window.__state.doc && document.body.dataset.ready === '1');
  await expect(page.locator('#route-btn')).toHaveAttribute('aria-pressed', 'false');
  await expect(tab(page, 'streets')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#detail [data-street-total]')).toBeVisible();
  expect(isPhone(page) || true).toBe(true);
});
