// NAV_V2 (on by default): the view row, the search + Route block, the phone bottom bar. Four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });                                                          // these tests are about the page's own default, which is the new layout now

async function boot(page, search = '?nav=2', hash = '#city') {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${search}${hash}`);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return problems;
}
const isPhone = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const tab = (page, k) => page.locator(`#nav2 [data-tab="${k}"]`);
const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));

test('on by default: the view row and the search + Route block; ?nav=off shows the old layout (Route and search in the header, no view row)', async ({ page }) => {
  await boot(page, '');
  await expect(page.locator('#nav2')).toHaveCount(1);
  expect(await page.evaluate(() => document.body.dataset.nav)).toBe('2');
  expect(await page.evaluate(() => !!document.querySelector('#nav2-search #corridor-picker'))).toBe(true);
  await boot(page, '?nav=off');
  await expect(page.locator('#nav2')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.dataset.nav ?? null)).toBeNull();
  expect(await page.evaluate(() => !!document.querySelector('#topbar #corridor-picker'))).toBe(true);
  expect(await page.evaluate(() => !!document.querySelector('#nav2-brand'))).toBe(false);
});

test('?nav=off wins; ?nav=2 turns it on', async ({ page }) => {
  await boot(page, '?nav=off'); await expect(page.locator('#nav2')).toHaveCount(0);
  await boot(page, '?nav=2'); await expect(page.locator('#nav2')).toHaveCount(1);
});

test('the row has Map, Streets, Top intersections and About; Route is not a tab but a button beside the search, once', async ({ page }) => {
  const problems = await boot(page);
  await expect(page.locator('#nav2 .nav-tab')).toHaveCount(4);
  expect(await page.locator('#nav2 .nav-tab').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent.replace(/\s+/g, ' ').trim()))).toEqual(['Map', 'Streets', 'Top intersections', 'About']);
  await expect(page.locator('#nav2 [data-tab="about"]')).toHaveAttribute('href', 'about.html');
  expect(await page.locator('button, a').filter({ hasText: /^\s*Route\s*$/ }).count()).toBe(1);
  expect(await page.evaluate(() => document.querySelector('#route-btn').parentElement.id === 'nav2-search' && document.querySelector('#corridor-picker').parentElement.id === 'nav2-search')).toBe(true);
  await expect(page.locator('#corridor-search')).toHaveAttribute('placeholder', 'Search a street or intersection');
  expect(problems).toEqual([]);
});

test('touch targets: every tab, the search field and Route are at least 40 px', async ({ page }) => {
  await boot(page);
  for (const sel of ['#nav2 .nav-tab', '#corridor-search', '#route-btn']) {
    for (const b of await page.locator(sel).all()) { const box = await b.boundingBox(); expect(box.height, sel).toBeGreaterThanOrEqual(40); expect(box.width, sel).toBeGreaterThanOrEqual(40); }
  }
});

test('layout: desktop has the row in the header and the search first in the panel; phone has the search over the map and the bar at the bottom with the sheet standing on it', async ({ page }) => {
  await boot(page);
  const vp = page.viewportSize();
  if (isPhone(page)) {
    const nav = await page.locator('#nav2').boundingBox(), search = await page.locator('#nav2-search').boundingBox(), sheet = await page.locator('#sheet').boundingBox();
    expect(search.y).toBeLessThan(12);
    expect(nav.y + nav.height).toBeGreaterThanOrEqual(vp.height - 1);
    expect(nav.height).toBeGreaterThanOrEqual(56);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(nav.y + 1);
    await expect(page.locator('#topbar')).toBeHidden();
    await expect(page.locator('#nav2-brand')).toBeVisible();
    await expect(page.locator('#nav2-brand')).toHaveText('Toronto Collision Map · 2025');
    expect(await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].every((e) => getComputedStyle(e.querySelector('.nl-short')).display !== 'none'))).toBe(true);
  } else {
    expect(await page.evaluate(() => !!document.querySelector('#topbar #nav2') && document.querySelector('#side').firstElementChild.id === 'nav2-search')).toBe(true);
    expect(await page.evaluate(() => { const a = document.querySelector('#nav2'), b = document.querySelector('#corridor-search'), c = document.querySelector('#route-btn'); return !!(a.compareDocumentPosition(b) & 4) && !!(b.compareDocumentPosition(c) & 4); })).toBe(true);
    expect(await page.evaluate(() => [...document.querySelectorAll('.nav-tab')].map((e) => getComputedStyle(e.querySelector('.nl-full')).display !== 'none'))).toEqual([true, true, true, true]);
  }
});

test('the bottom bar respects the iPhone safe-area inset and keeps a vh fallback before dvh', async ({ request }) => {
  const css = await (await request.get('/css/app.css')).text();
  expect(css).toMatch(/--nav-h: calc\(60px \+ env\(safe-area-inset-bottom/);
  expect(css).toMatch(/padding: 0 4px env\(safe-area-inset-bottom/);
});

test('the phone brand line follows the selected years', async ({ page }) => {
  test.skip(!isPhone(page), 'phone only');
  await boot(page, '?nav=2&years=2023-2025');
  await expect(page.locator('#nav2-brand')).toContainText('2023');
  await expect(page.locator('#nav2-brand')).toContainText('2025');
});

test('Top intersections: the tab sets #top, shows the ranking list and is current; Map goes back to #city; Back works; a cold #top link opens the list', async ({ page }) => {
  await boot(page);
  await expect(tab(page, 'map')).toHaveAttribute('aria-current', 'page');
  await tab(page, 'top').click();
  await page.waitForFunction(() => location.hash === '#top' && window.__state.top.open);
  await expect(tab(page, 'top')).toHaveAttribute('aria-current', 'page');
  await expect(tab(page, 'map')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#top-panel')).toBeVisible();
  await tab(page, 'map').click();
  await page.waitForFunction(() => location.hash === '#city' && !window.__state.top.open);
  await page.goBack();
  await page.waitForFunction(() => location.hash === '#top' && window.__state.top.open);
  await boot(page, '?nav=2', '#top');
  await page.waitForFunction(() => window.__state.top.open === true);
  await expect(tab(page, 'top')).toHaveAttribute('aria-current', 'page');
});

test('Streets: the tab opens the Streets view with the main streets listed; picking one opens it and the tab stays current; Map returns to the city', async ({ page }) => {
  await boot(page);
  await tab(page, 'streets').click();
  await page.waitForFunction(() => location.hash === '#streets');
  await expect(page.locator('#streets-panel .streets-item').first()).toBeVisible();
  expect(await page.locator('#streets-panel .streets-item').count()).toBeGreaterThanOrEqual(40);
  await page.locator('#streets-panel .streets-item', { hasText: 'Yonge' }).first().click();
  await page.waitForFunction(() => window.__state.view === 'corridor' && location.hash.startsWith('#street/'));
  await expect(tab(page, 'streets')).toHaveAttribute('aria-current', 'page');
  await tab(page, 'map').click();
  await page.waitForFunction(() => window.__state.view === 'city' && location.hash === '#city');
  await expect(tab(page, 'map')).toHaveAttribute('aria-current', 'page');
});

test('Route: the button beside the search opens route mode and is highlighted (pressed, with a check mark); no tab is current', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#route-btn')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#route-btn').click();
  await page.waitForFunction(() => window.__state.view === 'route');
  await expect(page.locator('#route-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#route-btn')).toBeVisible();
  await expect(page.locator('#nav2 [aria-current="page"]')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#route-btn'), '::before').content)).toContain('✓');
  await tab(page, 'map').click();
  await page.waitForFunction(() => window.__state.view === 'city');
});

test('existing links keep working with the row on: #corridor, #street, ?years and ?pos', async ({ page }) => {
  await boot(page, '?nav=2&years=2024-2025&pos=14.5/43.65321/-79.38318', '#city');
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2024, 2025]);
  const c = await page.evaluate(() => window.__map.getCenter());
  expect(Math.abs(c.lat - 43.65321)).toBeLessThan(0.001);
  await boot(page, '?nav=2', '#street/yonge');
  await page.waitForFunction(() => window.__state.view === 'corridor');
  await expect(tab(page, 'streets')).toHaveAttribute('aria-current', 'page');
});

test('the About link leaves for about.html and Back returns to the map', async ({ page }) => {
  await boot(page);
  await tab(page, 'about').click();
  await page.waitForURL(/about\.html/);
  await page.goBack();
  await page.waitForFunction(() => document.body?.dataset.ready === '1');
  await expect(tab(page, 'map')).toHaveAttribute('aria-current', 'page');
});

test('desktop: the search + Route block stays at the top of the left panel while the panel scrolls under it', async ({ page }) => {
  test.skip(isPhone(page), 'desktop only');
  await boot(page);
  const side = page.locator('#side');
  const before = await page.evaluate(() => { const s = document.querySelector('#side').getBoundingClientRect(), b = document.querySelector('#nav2-search').getBoundingClientRect(); return { sideTop: s.top, blockTop: b.top }; });
  const scrollable = await page.evaluate(() => { const s = document.querySelector('#side'); s.scrollTop = 400; return s.scrollTop; });
  expect(scrollable).toBeGreaterThan(100);
  const after = await page.evaluate(() => { const s = document.querySelector('#side').getBoundingClientRect(), b = document.querySelector('#nav2-search').getBoundingClientRect(); return { sideTop: s.top, blockTop: b.top, blockBottom: b.bottom, h: b.height }; });
  expect(Math.abs(after.blockTop - after.sideTop)).toBeLessThanOrEqual(1);          // still flush with the panel's top edge
  expect(Math.abs(after.blockTop - before.blockTop)).toBeLessThanOrEqual(11);
  // content really is under it, and the block is what is hit at that spot (not the scrolled content)
  expect(await page.evaluate(() => { const b = document.querySelector('#nav2-search').getBoundingClientRect(); return document.elementFromPoint(b.left + 20, b.top + 20)?.closest('#nav2-search') !== null; })).toBe(true);
  await expect(page.locator('#corridor-search')).toBeVisible(); await expect(page.locator('#route-btn')).toBeVisible();
  void side;
});

test('Route (desktop and phone): the panel or sheet scrolls to the top and the first address field is focused; with a collapsed sheet it opens', async ({ page }) => {
  await boot(page);
  const phone = isPhone(page);
  if (phone) { await page.locator('#sheet-toggle').click(); await expect(page.locator('#sheet')).toHaveClass(/collapsed/); }
  else await page.evaluate(() => { document.querySelector('#side').scrollTop = 500; });
  await page.locator('#route-btn').click();
  await page.waitForFunction(() => window.__state.view === 'route');
  await expect(page.locator('#rp-from')).toBeFocused();
  if (phone) await expect(page.locator('#sheet')).not.toHaveClass(/collapsed/);
  expect(await page.evaluate((p) => (p ? document.querySelector('#sheet-body') : document.querySelector('#side')).scrollTop, phone)).toBe(0);
  const box = await page.locator('#rp-from').boundingBox(), vp = page.viewportSize();
  expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  // scrolled down inside route mode, clicking Route again brings the inputs back
  await page.evaluate((p) => { (p ? document.querySelector('#sheet-body') : document.querySelector('#side')).scrollTop = 300; document.activeElement?.blur(); }, phone);
  await page.locator('#route-btn').click();
  await expect(page.locator('#rp-from')).toBeFocused();
  expect(await page.evaluate((p) => (p ? document.querySelector('#sheet-body') : document.querySelector('#side')).scrollTop, phone)).toBe(0);
});

test('phone: the route inputs sit above the chart and its Segment control, so Route always lands on them; desktop keeps them right under the search', async ({ page }) => {
  await boot(page);
  if (isPhone(page)) {
    expect(await page.evaluate(() => { const r = document.querySelector('#route-panel'), c = document.querySelector('#chart-wrap'); return r.parentElement.id === 'sheet-body' && !!(r.compareDocumentPosition(c) & 4); })).toBe(true);
    await page.locator('#route-btn').click();
    await page.waitForFunction(() => window.__state.view === 'route');
    await page.evaluate(() => { document.body.dataset.route = 'ready'; document.querySelector('#sheet-body').scrollTop = 600; });   // as if a route had been drawn: the chart is showing
    await page.locator('#route-btn').click();
    await expect(page.locator('#rp-from')).toBeFocused();
    const f = await page.locator('#rp-from').boundingBox(), c = await page.locator('#chart-wrap').boundingBox();
    expect(f.y).toBeLessThan(c.y);
    expect(await page.evaluate(() => document.querySelector('#sheet-body').scrollTop)).toBe(0);
  } else {
    expect(await page.evaluate(() => document.querySelector('#nav2-search').nextElementSibling.id)).toBe('route-panel');
  }
});
