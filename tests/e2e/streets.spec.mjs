// "Any street" on the four browser profiles: search any named street, open it as a street view built from its own Centreline line (no router, no outside service).
// Expectations come from the committed street files and the independent decoder (truth.mjs) with its own distance code, never from the app's modules.
import { test, expect, NEW_LAYOUT, chooseYear, showFilters } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
import { loadTruth } from './truth.mjs';

const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const J = (p) => JSON.parse(readFileSync(new URL(`../../frontend/data/${p}`, import.meta.url), 'utf8'));
const lines = (letter) => J(`streets/lines-${letter}.json`);
const fmt = (n) => n.toLocaleString('en-CA');

// own implementation of "collisions at intersections within 25 m of a line" (planar metres around the first point; collisions with their own coordinates count when within 25 m)
function countAlong(coords, year, tol = 25) {
  const t = loadTruth(year), lat0 = coords[0][1], kx = 111320.0 * Math.cos((lat0 * Math.PI) / 180), ky = 110574.0;
  const near = ([lo, la]) => { let best = Infinity; const px = (lo - coords[0][0]) * kx, py = (la - lat0) * ky;
    for (let i = 1; i < coords.length; i++) { const ax = (coords[i - 1][0] - coords[0][0]) * kx, ay = (coords[i - 1][1] - lat0) * ky, bx = (coords[i][0] - coords[0][0]) * kx, by = (coords[i][1] - lat0) * ky; const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let u = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); best = Math.min(best, Math.hypot(px - (ax + u * dx), py - (ay + u * dy))); } return best; };
  let n = 0; t.nodes.forEach((r, i) => { if (near(t.coords[i]) <= tol) n += r[2]; });
  t.unCoords.forEach((c) => { if (near(c) <= tol) n++; });
  return n;
}

async function boot(page, search = '', hash = '#city') {
  const problems = [], seen = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => seen.push(r.url()));
  await page.goto(`/index.html${search}${hash}`);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return { problems, seen };
}
const ready = (page) => page.waitForFunction(() => window.__state.view === 'street' && window.__state.street?.status === 'ready' && window.__state.doc?.slug === 'street', null, { timeout: 30_000 });
const search = async (page, q) => { const box = page.locator('#corridor-search'); await box.fill(q); await expect(page.locator('#street-list li').first()).toBeVisible(); return box; };

test('search any street: the index loads when the box is first used, the street\'s lines load on choosing it (one letter file), and the street view opens', async ({ page }) => {
  const { problems, seen } = await boot(page);
  expect(seen.filter((u) => /data\/streets\//.test(u)), 'nothing from the street data before the search is used').toEqual([]);
  await page.locator('#corridor-search').focus();
  await expect.poll(() => seen.filter((u) => /streets\/index\.json/.test(u)).length).toBe(1);
  const box = await search(page, 'marlee');
  await expect(page.locator('#street-list li').first()).toContainText('Marlee Ave');
  await expect(page.locator('#street-list li').first()).toContainText('secondary road');
  await expect(page.locator('#street-list li').first()).toContainText('2 km');
  await box.press('Enter');
  await ready(page);
  expect(seen.filter((u) => /streets\/lines-/.test(u)).map((u) => u.split('/').pop())).toEqual(['lines-M.json']);
  expect(await page.evaluate(() => location.hash)).toBe('#street/marlee-ave');
  await expect(page.locator('#title-extent')).toContainText('Marlee Ave');
  await expect(page.locator('#street-panel h2')).toHaveText('Marlee Ave');
  await expect(page.locator('#corridor-search')).toHaveValue('Marlee Ave');
  expect(await page.locator('#chart .hit').count()).toBeGreaterThan(5);
  await expect(page.locator('#intro-text')).toContainText('Each bar is a stretch of Marlee Ave');
  expect(problems).toEqual([]);
});

test('the street total equals an independent count of the collisions at intersections within 25 m of the street\'s line (2025), and a range of years equals the sum of the years', async ({ page }) => {
  await boot(page, '', '#street/marlee-ave');
  await ready(page);
  const piece = lines('M')['marlee-ave'][0];
  const want = countAlong(piece.c, 2025);
  expect(want).toBeGreaterThan(50);
  await expect(page.locator('#summary')).toHaveText(`${fmt(want)} collisions on this street`);
  expect(await page.evaluate(() => window.__state.doc.collisions.length)).toBe(want);
  // two other years, then both together
  const w = {}; for (const y of [2019, 2023]) { await chooseYear(page, y); await page.waitForFunction((yy) => window.__state.doc?.year === yy && !window.__state.yearsPending, y); w[y] = countAlong(piece.c, y); await expect(page.locator('#summary')).toHaveText(`${fmt(w[y])} collisions on this street`); }
  await page.goto('/index.html?years=2019,2023#street/marlee-ave');
  await page.waitForFunction(() => window.__state.doc?.slug === 'street' && window.__state.doc.years?.length === 2);
  await expect(page.locator('#summary')).toContainText(`${fmt(w[2019] + w[2023])} collisions on this street in 2019 + 2023`);
  await expect(page.locator('#summary')).toContainText('a year');
});

test('a street in several pieces: the panel lists them longest first with their ends, switching changes the line, the chart and the link', async ({ page }) => {
  await boot(page);
  const box = await search(page, 'dufferin');
  await expect(page.locator('#street-list li').filter({ hasText: '— Main street (' })).toHaveCount(2);              // Dufferin Street and Dufferin Street North
  const li = page.locator('#street-list li').filter({ hasText: '3 pieces' });
  await expect(li).toContainText('Dufferin St');
  await li.click();
  await ready(page);
  const pieces = lines('D')['dufferin-st'];
  expect(pieces.length).toBe(3);
  const btns = page.locator('#street-panel .piece');
  await expect(btns).toHaveCount(3);
  await expect(btns.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(btns.first()).toContainText(`${pieces[0].e[0]} to ${pieces[0].e[1]}`);
  const first = await page.evaluate(() => window.__state.doc.total_m);
  expect(Math.abs(first / 1000 - pieces[0].k)).toBeLessThan(0.3);
  await btns.nth(1).click();
  await page.waitForFunction(() => window.__state.street.piece === 1 && window.__state.doc?.street?.piece === 1);
  expect(await page.evaluate(() => location.hash)).toBe('#street/dufferin-st/2');
  expect(Math.abs((await page.evaluate(() => window.__state.doc.total_m)) / 1000 - pieces[1].k)).toBeLessThan(0.3);
  await expect(btns.nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__state.doc.collisions.length)).toBe(countAlong(pieces[1].c, 2025));
  void box;
});

test('a street that is also a main street links to the main-street view (fixed extent), which opens as before', async ({ page }) => {
  await boot(page, '', '#street/yonge-st');
  await ready(page);
  await expect(page.locator('#street-panel')).toContainText('Also a main street with a fixed extent');
  await expect(page.locator('#street-panel')).toContainText('Counts differ slightly between the two views');
  await page.locator('#street-panel [data-main="yonge"]').click();
  await page.waitForFunction(() => window.__state.view === 'corridor' && window.__state.corridor === 'yonge' && window.__state.doc?.slug === 'yonge');
  expect(await page.evaluate(() => location.hash)).toBe('#street/yonge');
  await expect(page.locator('#street-panel')).toBeHidden();
});

test('search results label a street that is both: main street (extent) versus full street from City data; Lake Shore finds only the main street', async ({ page }) => {
  await boot(page);
  await search(page, 'yonge');
  await expect(page.locator('#street-list li').first()).toContainText('Yonge Street — Main street (');
  await expect(page.locator('#street-list li').filter({ hasText: 'Yonge St' }).filter({ hasText: 'full street from City data' })).toHaveCount(1);
  await search(page, 'lake shore');
  await expect(page.locator('#street-list li').first()).toContainText('Main street');
  await expect(page.locator('#street-list li').filter({ hasText: 'full street from City data' })).toHaveCount(0);
});

test('streets that share a name in different parts of the city carry the area: in the search list, the heading and the piece buttons', async ({ page }) => {
  await boot(page);
  await search(page, 'morningside');
  const li = page.locator('#street-list li').filter({ hasText: 'Scarborough · Old Toronto' });
  await expect(li).toContainText('3 pieces');
  await li.click();
  await ready(page);
  await expect(page.locator('#street-panel h2')).toHaveText('Morningside Ave (Scarborough)');
  await expect(page.locator('#street-panel .piece')).toHaveCount(3);
  await expect(page.locator('#street-panel .piece').nth(1)).toContainText('Old Toronto:');
  await page.locator('#street-panel .piece').nth(1).click();
  await page.waitForFunction(() => window.__state.street?.piece === 1 && window.__state.doc?.routeKey === 'street:morningside-ave:1');
  await expect(page.locator('#street-panel h2')).toHaveText('Morningside Ave (Old Toronto)');
  await page.locator('#corridor-search').click();
  await search(page, 'marlee');
  await expect(page.locator('#street-list li').filter({ hasText: 'Marlee Ave' }).first()).not.toContainText('Scarborough');
});

test('filters, 3D, the segment panel, the intersection panel and the year selector all work on a street view', async ({ page }) => {
  await boot(page, '', '#street/marlee-ave');
  await ready(page);
  const all = await page.evaluate(() => window.__state.doc.collisions.length);
  const fatal = await page.evaluate(() => window.__state.doc.collisions.filter((c) => c.sev === 'fatal' || c.sev === 'injury').length);
  await showFilters(page);
  for (const k of ['ftr', 'pd']) await page.locator(`#sev-filter [data-v="${k}"]`).click();
  await expect(page.locator('#summary')).toHaveText(`${fmt(fatal)} collisions on this street`);
  await page.locator('#filters-reset').click();
  await expect(page.locator('#summary')).toHaveText(`${fmt(all)} collisions on this street`);
  await page.evaluate(() => window.__update({ selected: 0 }));
  await expect(page.locator('#detail h2')).toHaveText('Marlee Ave');
  await expect(page.locator('#detail .range')).toContainText('from');
  const ix = await page.evaluate(() => window.__state.doc.intersections[0].id);
  await page.evaluate((id) => window.__update({ selectedIx: id }), ix);
  await expect(page.locator('#detail ul.ranks')).toBeVisible();
  await page.evaluate(() => window.__update({ selectedIx: null, selected: null }));
  await page.locator('#mode-toggle button[data-v="3d"]').click();
  await page.waitForFunction(() => window.__map.getPitch() > 40);
});

test('the street fits in the visible map (header and phone sheet clear)', async ({ page }) => {
  await boot(page, '', '#street/marlee-ave');
  await ready(page);
  await page.waitForTimeout(900);
  const b = await page.evaluate(() => { const m = window.__map, p = window.__state.doc.line.map((c) => m.project(c)), el = m.getContainer(), sheet = document.getElementById('sheet').getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)), y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y)), w: el.clientWidth, h: el.clientHeight, sheetTop: sheet.top - r.top }; });
  expect(b.x0).toBeGreaterThanOrEqual(0); expect(b.y0).toBeGreaterThanOrEqual(0); expect(b.x1).toBeLessThanOrEqual(b.w);
  expect(b.y1).toBeLessThanOrEqual(isMobile(page) ? Math.min(b.h, b.sheetTop) : b.h);
});

test('links: a cold load of #street/<slug> and of a second piece works; an unknown street says so; a lines file that fails is reported', async ({ page }) => {
  await boot(page, '', '#street/dufferin-st/2');
  await ready(page);
  expect(await page.evaluate(() => window.__state.street.piece)).toBe(1);
  await page.goto('/index.html#street/no-such-street-here');
  await page.waitForFunction(() => document.body?.dataset.ready === '1');
  await expect(page.locator('#street-panel [role="alert"]')).toContainText('not in the street index');
  await page.route('**/data/streets/lines-M.json', (r) => r.fulfill({ status: 500, body: 'boom' }));
  await page.goto('/index.html#street/marlee-ave');
  await page.waitForFunction(() => document.body?.dataset.ready === '1');
  await expect(page.locator('#street-panel [role="alert"]')).toContainText('could not be loaded');
});

test('if the street index cannot be loaded the main streets still work (and nothing breaks)', async ({ page }) => {
  await page.route('**/data/streets/index.json', (r) => r.fulfill({ status: 500, body: 'boom' }));
  const { problems } = await boot(page);
  await page.locator('#corridor-search').fill('bloor');
  await expect(page.locator('#street-list li').first()).toContainText('Bloor Street');
  await expect(page.locator('#street-list li').filter({ hasText: 'secondary road' })).toHaveCount(0);
  expect(problems.filter((p) => !/street index|500/.test(p))).toEqual([]);
});

test('nothing leaves the site for a street: no routing or address-search request', async ({ page }) => {
  const { seen } = await boot(page);
  const box = await search(page, 'marlee'); await box.press('Enter'); await ready(page);
  expect(seen.filter((u) => /osrm|photon|openstreetmap\.de/.test(u))).toEqual([]);
});

test('the search box is a combobox: arrow keys and Enter, Escape reverts, ARIA state follows', async ({ page }) => {
  await boot(page);
  const box = await search(page, 'park');
  await expect(box).toHaveAttribute('aria-expanded', 'true');
  expect(await page.locator('#street-list li').count()).toBeGreaterThan(2);
  await box.press('ArrowDown'); await expect(box).toHaveAttribute('aria-activedescendant', 'sl-0');
  await box.press('ArrowDown'); await expect(box).toHaveAttribute('aria-activedescendant', 'sl-1');
  await box.press('ArrowUp'); await expect(box).toHaveAttribute('aria-activedescendant', 'sl-0');
  await box.press('Escape');
  await expect(box).toHaveAttribute('aria-expanded', 'false'); await expect(page.locator('#street-list')).toBeHidden(); await expect(box).toHaveValue('');
  await search(page, 'marlee'); await box.press('ArrowDown'); await box.press('Enter');      // a street (not a main street): opens the any-street view
  await ready(page);
});

test('phone: the result list is large enough to tap (44 px rows) and the piece buttons are at least 40 px', async ({ page }) => {
  test.skip(!isMobile(page), 'phone layout');
  await boot(page);
  await search(page, 'dufferin');
  const rows = await page.locator('#street-list li').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.min(...rows)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.locator('#street-list li').filter({ hasText: '3 pieces' }).click();
  await ready(page);
  const hs = await page.locator('#street-panel .piece').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.min(...hs)).toBeGreaterThanOrEqual(40);
});

test('ANY_STREET switched off (?anystreet=off): the old main-streets box with its list, no street results, and a street link is ignored', async ({ page }) => {
  await boot(page, '?anystreet=off');
  await expect(page.locator('#corridor-search')).toHaveAttribute('placeholder', NEW_LAYOUT ? 'Search a street' : 'Search main streets…');
  expect(await page.$$eval('#corridor-list option', (o) => o.length)).toBeGreaterThan(40);
  await expect(page.locator('#street-list')).toHaveCount(0);
  await page.goto('/index.html?anystreet=off#street/marlee-ave');
  await page.waitForFunction(() => document.body?.dataset.ready === '1');
  expect(await page.evaluate(() => document.body.dataset.view)).toBe('city');
});

test('the main streets are unchanged: Yonge Street opens with its fixed extent and its own geometry', async ({ page }) => {
  await boot(page, '', '#street/yonge');
  await page.waitForFunction(() => window.__state.doc?.slug === 'yonge');
  await expect(page.locator('#title-extent')).toContainText('Queens Quay – Bloor');
  await expect(page.locator('#street-panel')).toBeHidden();
});
