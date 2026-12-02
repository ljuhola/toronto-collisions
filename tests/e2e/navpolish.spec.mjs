// nav-polish on the new layout: the brand is the Home link, "Reset filters", the Streets view (#streets) with "← All streets", and the filter summary in the street views. Four profiles.
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });
const isPhone = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const tab = (page, k) => page.locator(`#nav2 [data-tab="${k}"]`);
const brand = (page) => (isPhone(page) ? page.locator('#nav2-brand a.brand-link') : page.locator('.brand h1 a.brand-link'));
async function open(page, url) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' || document.body?.dataset.cityReady === '1');
  return problems;
}
const current = (page) => page.evaluate(() => [...document.querySelectorAll('#nav2 [aria-current="page"]')].map((e) => e.dataset.tab));

test('the brand is a link to the start: it clears ?years, ?sort, ?pos and the hash and everything is back to the defaults; it shows hover and focus', async ({ page }) => {
  await open(page, '/index.html?years=2024&sort=pd,ftr&dir=asc#top');
  await page.waitForFunction(() => window.__state.top.open && JSON.stringify(window.__state.yearsSel) === '[2024]');
  const a = brand(page);
  await expect(a).toBeVisible(); await expect(a).toHaveText('Toronto Collision Map');
  expect(await a.getAttribute('href')).toBe(await page.evaluate(() => location.pathname));
  await a.focus();
  expect(await a.evaluate((e) => getComputedStyle(e).outlineStyle !== 'none' && parseFloat(getComputedStyle(e).outlineWidth) >= 2), 'visible keyboard focus').toBe(true);
  await a.hover();
  expect(await a.evaluate((e) => getComputedStyle(e).textDecorationLine), 'hover underline').toContain('underline');
  await Promise.all([page.waitForNavigation(), a.click()]);
  await page.waitForFunction(() => document.body?.dataset.cityReady === '1');
  const st = await page.evaluate(() => ({ search: location.search.replace(/[?&]nav=[^&]*/, ''), hash: location.hash, years: window.__state.yearsSel, top: window.__state.top.open, sevs: window.__state.top.sevs, dir: window.__state.top.dir, view: window.__state.view, sev: window.__state.filters.sev.length, users: window.__state.filters.users.length }));
  expect(st).toMatchObject({ hash: '', years: [2025], top: false, sevs: ['fatal', 'injury'], dir: 'desc', view: 'city', sev: 4, users: 0 });
  expect(st.search).not.toMatch(/years|sort|dir|pos/);
  expect(await current(page)).toEqual(['map']);
});

test('"Reset filters" resets the filters and the years and keeps the view', async ({ page }) => {
  await open(page, '/index.html?years=2024#street/bloor');
  await page.waitForFunction(() => window.__state.view === 'corridor');
  await page.locator('#top-fsum-btn').click();
  await page.locator('#sev-filter [data-v="fatal"]').click(); await page.locator('#user-filter [data-v="ped"]').click();
  const reset = page.locator('#filters-reset');
  await expect(reset).toHaveText('Reset filters');
  await reset.click();
  await page.waitForFunction(() => JSON.stringify(window.__state.yearsSel) === '[2025]' && !window.__state.yearsPending);
  expect(await page.evaluate(() => [window.__state.filters.sev.length, window.__state.filters.users.length, window.__state.view, window.__state.corridor, location.hash])).toEqual([4, 0, 'corridor', 'bloor', '#street/bloor']);
  await expect(page.locator('#top-fsum-text')).toHaveText('2025 · all severities · all road users');
});

test('Streets is a view: #streets, the tab is active, the 56 main streets A to Z in the panel under the search, with the hint about any street; opening one keeps Streets active, "← All streets" and Back return to the list', async ({ page }) => {
  const problems = await open(page, '/index.html');
  expect(await current(page)).toEqual(['map']);
  await tab(page, 'streets').click();
  await page.waitForFunction(() => location.hash === '#streets');
  expect(await current(page)).toEqual(['streets']);
  const panel = page.locator('#streets-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText('Streets');
  await expect(panel.locator('#streets-hint')).toContainText('Any other Toronto street');
  await expect(panel.locator('.streets-item')).toHaveCount(56);
  const letters = await panel.locator('h3').allTextContents();
  expect(letters).toEqual([...letters].sort()); expect(letters[0]).toBe('A');
  const names = await panel.locator('.streets-item b').allTextContents();
  expect(names.length).toBe(56); expect(names[0].toLowerCase() <= names[55].toLowerCase()).toBe(true);
  await expect(page.locator('#filters')).toBeHidden(); await expect(page.locator('#year-picker')).toBeHidden();
  if (isPhone(page)) {                                                                 // inside the sheet, not behind the floating search
    expect(await page.evaluate(() => document.getElementById('sheet').contains(document.getElementById('streets-panel')))).toBe(true);
    const r = await page.evaluate(() => { const p = document.getElementById('streets-panel').getBoundingClientRect(), s = document.getElementById('sheet').getBoundingClientRect(), h = document.querySelector('#streets-panel h2').getBoundingClientRect(); return { panelTop: p.top, sheetTop: s.top, h2: h.top, bottom: window.innerHeight }; });
    expect(r.panelTop).toBeGreaterThanOrEqual(r.sheetTop); expect(r.h2).toBeLessThan(r.bottom - 60);
  }
  await panel.locator('.streets-item', { hasText: 'Bloor Street' }).first().click();
  await page.waitForFunction(() => window.__state.view === 'corridor' && document.body.dataset.ready === '1');
  expect(await current(page)).toEqual(['streets']);
  await expect(page.locator('#streets-back')).toBeVisible(); await expect(page.locator('#streets-back')).toBeInViewport();
  expect(await page.evaluate(() => (matchMedia('(max-width: 800px)').matches ? document.getElementById('sheet-body').scrollTop : document.getElementById('side').scrollTop))).toBe(0);
  await page.locator('#streets-back').click();
  await page.waitForFunction(() => location.hash === '#streets' && window.__state.view === 'city');
  await expect(panel).toBeVisible(); expect(await current(page)).toEqual(['streets']);
  await panel.locator('.streets-item').nth(3).click();                                 // and the browser's Back does the same
  await page.waitForFunction(() => window.__state.view === 'corridor');
  await page.goBack();
  await page.waitForFunction(() => location.hash === '#streets' && window.__state.view === 'city');
  await expect(panel).toBeVisible();
  await tab(page, 'map').click(); await page.waitForFunction(() => location.hash === '#city');
  await expect(panel).toBeHidden(); await expect(page.locator('#filters')).toBeVisible(); expect(await current(page)).toEqual(['map']);
  await tab(page, 'top').click(); expect(await current(page)).toEqual(['top']);
  expect(problems).toEqual([]);
});

test('a link to #streets opens the list; typing in the search still finds any street', async ({ page }) => {
  await open(page, '/index.html#streets');
  await page.waitForFunction(() => window.__state.streets.open === true);
  await expect(page.locator('#streets-panel')).toBeVisible(); expect(await current(page)).toEqual(['streets']);
  await page.locator('#corridor-search').fill('Wilson');
  await expect(page.locator('#street-list li[data-i]').first()).toBeVisible();
});

test('route mode has no tab: the Route button is pressed; the street view does not touch it', async ({ page }) => {
  await open(page, '/index.html#city');
  await page.locator('#route-btn').click();
  await page.waitForFunction(() => window.__state.view === 'route');
  expect(await current(page)).toEqual([]); await expect(page.locator('#route-btn')).toHaveAttribute('aria-pressed', 'true');
});

test('street views: the years and filters fold into the one-line summary with "Change filters"; the totals come first; the map view keeps the full filters', async ({ page }) => {
  await open(page, '/index.html#street/bloor');
  await page.waitForFunction(() => window.__state.view === 'corridor');
  const btn = page.locator('#top-fsum-btn'), sum = page.locator('#top-fsum-text');
  await expect(sum).toHaveText('2025 · all severities · all road users');
  await expect(btn).toHaveText('Change filters'); await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#filters')).toBeHidden(); await expect(page.locator('#year-picker')).toBeHidden();
  const order = await page.evaluate(() => { const y = (id) => document.getElementById(id).getBoundingClientRect().top; return y('detail') > y('top-fsum'); });
  expect(order).toBe(true);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true'); await expect(page.locator('#filters')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('#year-picker, #filters'))).toBe(true);
  await page.locator('#sev-filter [data-v="pd"]').click(); await page.locator('#user-filter [data-v="bike"]').click();
  await expect(sum).toHaveText('2025 · Fatal, injury, fail to remain · Cyclist');
  await btn.click(); await expect(page.locator('#filters')).toBeHidden(); await expect(btn).toBeFocused();
  await expect(sum).toHaveText('2025 · Fatal, injury, fail to remain · Cyclist');
  await tab(page, 'map').click(); await page.waitForFunction(() => window.__state.view === 'city');
  await expect(page.locator('#top-fsum')).toBeHidden(); await expect(page.locator('#filters')).toBeVisible();
  await page.goto('/index.html#street/yonge'); await page.waitForFunction(() => window.__state.view === 'corridor' && document.body.dataset.ready === '1');   // a new street view opens folded again
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
});

test('phone: the brand line in the sheet has a solid background and stays above the scrolling content', async ({ page }) => {
  test.skip(!isPhone(page), 'phone layout');
  await open(page, '/index.html#city');
  const r = await page.locator('#nav2-brand').evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, z: c.zIndex, pos: c.position }; });
  expect(r.bg).not.toBe('rgba(0, 0, 0, 0)'); expect(r.bg).not.toBe('transparent'); expect(r.pos).toBe('relative'); expect(Number(r.z)).toBeGreaterThanOrEqual(1);
  const sheetBody = await page.evaluate(() => { const b = document.getElementById('nav2-brand').getBoundingClientRect(), s = document.getElementById('sheet-body').getBoundingClientRect(); return b.bottom <= s.top + 1; });
  expect(sheetBody, 'the scrolling area starts below the brand line').toBe(true);
});
