// Launch preparation: the About page (data, caveats, privacy), and the top UX fixes (touch targets, filter group headings, no duplicate label, touch wording).
import { test, expect, NEW_LAYOUT, showFilters } from './fixtures.mjs';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
const csp = cfg.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const cspHosts = [...new Set([...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]))];
const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
async function boot(page, hash = '#city') {
  await page.goto(`/index.html${hash}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
}

test('About page: sources and licences, caveats, privacy table, accessibility; external links open safely; no outside requests, one local script', async ({ page }) => {
  const external = [], errors = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1') external.push(u.hostname); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const res = await page.goto('/about.html');
  expect(res.status()).toBe(200);
  await expect(page).toHaveTitle(/About this map/);
  await expect(page.locator('h1')).toHaveText('About this map');
  for (const h of ['Data and licences', 'How to read the map', 'What the numbers are not', 'Privacy: what is sent where', 'Accessibility']) await expect(page.locator('h2', { hasText: h })).toBeVisible();
  await expect(page.locator('main')).toContainText('Ontario Open Government Licence');
  await expect(page.locator('#data ~ ul').first()).toContainText('Open Government Licence – Toronto');
  await expect(page.locator('.note').first()).toContainText('not affiliated with, or endorsed by, the City of Toronto');
  await expect(page.locator('.note').nth(1)).toContainText('errors are still possible, either in the police and City source data or in how this site processes it');   // the no-guarantee note, right under the "not official" note
  await expect(page.locator('.note').nth(1)).toContainText('provided as is, without any warranty');
  await expect(page.locator('.note').nth(1)).toContainText('For official figures, see the City of Toronto and Toronto Police Service');
  await expect(page.locator('#caveats ~ ul').first()).toContainText('Almost every collision in the police data is located at an intersection (about 97% in 2025), so a collision shown at an intersection may have happened nearby, for example mid-block.');
  await expect(page.locator('main')).toContainText('400-series highways and the QEW');
  await expect(page.locator('main')).toContainText('Elevated roads on a route');
  await expect(page.locator('h2', { hasText: 'Coming soon' })).toHaveCount(0);                                          // no roadmap on the page
  for (const a of await page.locator('a[target="_blank"]').all()) expect(await a.getAttribute('rel'), await a.getAttribute('href')).toBe('noopener noreferrer');
  expect(await page.locator('a[target="_blank"]').count()).toBeGreaterThan(6);
  expect(await page.locator('script').evaluateAll((a) => a.map((x) => x.getAttribute('src')))).toEqual(['js/analytics.js', '/_vercel/insights/script.js', 'js/about.js']);   // same-origin only: the analytics queue file, Vercel's script (served by our own host), the optional contact section
  await expect(page.locator('#contact-h')).toHaveText('Contact');                                                       // its own section, after Accessibility
  await expect(page.locator('#contact')).toHaveText('Questions or corrections? Write to torontocollisions(a)outlook.com.');   // the one contact line: the site address
  expect(await page.locator('main a[href^="mailto:"]').count()).toBe(0);                                              // plain text, no mailto link
  const rel = page.locator('main p', { hasText: 'Vision Zero Mapping Tool' });                                                          // the City's own map, neutral wording, safe link
  await expect(rel).toHaveText('The City of Toronto publishes its own map of fatal and serious-injury collisions, the Vision Zero Mapping Tool. This map is an independent project and is not affiliated with it.');
  const link = rel.locator('a');
  expect(await link.getAttribute('href')).toBe('https://www.toronto.ca/services-payments/streets-parking-transportation/road-safety/vision-zero/safety-measures-and-mapping/');
  expect(await link.getAttribute('rel')).toBe('noopener noreferrer');
  expect(await page.locator('main a[href*="github"], main a[href*="linkedin"]').count()).toBe(0);                      // no personal links
  expect(external, 'the About page loads nothing from other hosts').toEqual([]);
  expect(errors).toEqual([]);
});

test('About page privacy table names every host the site talks to (it cannot go stale: it is checked against the CSP) and what each receives', async ({ page }) => {
  await page.goto('/about.html');
  const table = page.locator('table.priv');
  const text = await table.textContent();
  for (const h of cspHosts) expect(text, `${h} must be listed in the privacy table`).toContain(h);
  await expect(table).toContainText('the text you type in a route address box');
  await expect(table).toContainText('the two route points');
  await expect(table).toContainText('run by komoot');
  await expect(table).toContainText('sponsored by FOSSGIS e.V.');
  for (const href of ['https://fossgis.de/datenschutzerkl%C3%A4rung/', 'https://www.komoot.com/privacy']) expect(await page.locator(`a[href="${href}"]`).count(), href).toBe(1);
  await expect(page.locator('main')).toContainText('no cookies');
  await expect(page.locator('main')).not.toContainText('no analytics');
  await expect(table).toContainText('Vercel Web Analytics');
  await expect(table).toContainText('without its ?… and #… parts');
  await expect(table).toContainText('not tied to any person or IP address');
  await expect(table).toContainText('discarded after 24 hours');
  await expect(page.locator('main')).toContainText('stores exactly one thing in your browser: whether you have closed the welcome card');
  await expect(page.locator('main')).toContainText('tcm-welcome-closed');
  await expect(page.locator('main')).toContainText('never sent anywhere');
  await expect(page.locator('main')).toContainText('leaves Canada');
});

test('the footer of the map links to the About page and the About page links back', async ({ page }) => {
  await boot(page, '#street/yonge');
  await page.locator('#footer a[href="about.html"]').click();
  await expect(page).toHaveURL(/about\.html$/);
  await page.locator('a.back').first().click();
  await expect(page).toHaveURL(/index\.html$/);
});

test.describe('browser storage', () => {
  test.use({ welcome: 'show' });                                                        // a first visit: nothing preset in this browser
  const stored = (page) => page.evaluate(async () => ({ ls: Object.keys(localStorage), ss: sessionStorage.length, db: (await indexedDB.databases?.())?.length ?? 0, cookie: document.cookie }));
  test('using the city map, a street and a route stores nothing in the browser (no cookies, no session storage, no databases, no local storage); closing the welcome card stores one flag and nothing else', async ({ page }) => {
    await boot(page, '#city');
    await page.goto('/index.html#street/yonge'); await page.waitForFunction(() => document.body.dataset.ready === '1');
    await page.goto('/index.html#streets'); await page.waitForFunction(() => document.body.dataset.ready === '1');
    expect(await stored(page)).toEqual({ ls: [], ss: 0, db: 0, cookie: '' });
    expect(await page.context().cookies()).toEqual([]);
    if (!NEW_LAYOUT) return;                                                            // the welcome card is part of the new layout
    await page.goto('/index.html#city'); await page.waitForFunction(() => document.body.dataset.cityReady === '1');
    await page.locator('#welcome .w-close').click();
    expect(await stored(page)).toEqual({ ls: ['tcm-welcome-closed'], ss: 0, db: 0, cookie: '' });
    expect(await page.evaluate(() => localStorage.getItem('tcm-welcome-closed'))).toBe('1');
    expect(await page.context().cookies()).toEqual([]);
  });
});

test('touch targets: chips, toggles, search box and zoom buttons are at least 40 px on touch screens; desktop keeps its compact size', async ({ page }) => {
  await boot(page, '#street/yonge');
  await showFilters(page);
  const sizes = await page.evaluate(() => {
    const h = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height));
    const w = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().width));
    return { chip: h('#filters .chip, #year-toggle .chip'), seg: h('#mode-toggle button, #bin-toggle button'), search: h('#corridor-search'), zoomH: h('.maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out'), zoomW: w('.maplibregl-ctrl-zoom-in') };
  });
  if (isMobile(page)) {
    for (const [k, v] of Object.entries(sizes)) expect(Math.min(...v), `${k}: ${v}`).toBeGreaterThanOrEqual(40);
  } else {
    expect(Math.min(...sizes.chip)).toBeLessThan(40);                   // unchanged on a mouse: compact
  }
});

test('touch targets in route mode: pins, swap/clear buttons and address boxes', async ({ page }) => {
  test.skip(!isMobile(page), 'touch layout');
  await boot(page, '#city');
  await page.locator(NEW_LAYOUT ? '#route-btn' : '#route-link').click();
  await page.waitForFunction(() => document.body.dataset.view === 'route');
  const sizes = await page.evaluate(() => ['.rp-pin', '#rp-swap', '#rp-clear', '#rp-from', '#rp-to'].map((s) => [s, Math.round(document.querySelector(s).getBoundingClientRect().height)]));
  for (const [s, h] of sizes) expect(h, s).toBeGreaterThanOrEqual(40);
});

test('filter groups have headings: "Severity" includes, "Involving" is "only these road users" (none selected = all)', async ({ page }) => {
  await boot(page, '#city');
  await expect(page.locator('#sev-grp')).toHaveText('Severity');
  await expect(page.locator('#user-grp')).toContainText('Involving');
  await expect(page.locator('#user-grp')).toContainText('none selected = all');
  await expect(page.locator('#sev-filter')).toHaveAttribute('aria-labelledby', 'sev-grp');
  await expect(page.locator('#user-filter')).toHaveAttribute('aria-labelledby', 'user-grp');
});

test('the header has no duplicate label: only the search box with its placeholder (the label stays for screen readers)', async ({ page }) => {
  await boot(page, '#street/yonge');
  await expect(page.locator('#corridor-search')).toHaveAttribute('placeholder', 'Search a street or intersection');
  const box = await page.locator('label[for="corridor-search"]').boundingBox();
  expect(box === null || box.x < -1000 || box.width < 2, 'label is visually hidden').toBe(true);
  expect(await page.locator('label[for="corridor-search"]').textContent()).toBe('Street');
  expect(await page.locator('#corridor-search').getAttribute('id')).toBe('corridor-search');
});

test('wording follows the device: "Tap" on touch screens, "Click" / "Hover" with a mouse', async ({ page }) => {
  await boot(page, '#city');
  const hover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
  if (hover) {
    await expect(page.locator('#intro-text')).toContainText('Click one to zoom in');
    await expect(page.locator('#detail')).toContainText('Hover a hexagon');
  } else {
    await expect(page.locator('#intro-text')).toContainText('Tap one to zoom in');
    await expect(page.locator('#detail')).toContainText('Tap a hexagon');
    await expect(page.locator('#detail')).not.toContainText('Hover');
    await expect(page.locator('#detail')).toContainText('tap one');
  }
  expect(hover).toBe(!isMobile(page));                                 // our four profiles: phones are touch, desktops have a mouse
});

test('the street chart says each bar covers a stretch of street drawn at its middle, so it may not line up with an intersection; the length follows the segment control', async ({ page }) => {
  await page.goto('/index.html#street/yonge');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  const note = page.locator('#bin-note');
  await expect(note).toBeVisible();
  const m = await page.evaluate(() => window.__state.binM);
  await expect(note).toHaveText(`Each bar covers a ${m} m stretch of the street and is drawn at the middle of that stretch, so it may not line up with an intersection.`);
  await page.evaluate(() => window.__update({ binM: 100 }));
  await expect(note).toContainText('a 100 m stretch');
});
