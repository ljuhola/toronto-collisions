// The map credit ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap"): visible where a visitor can see it, and its links open safely.
// On phones the bottom of the map is behind the sheet and the bottom navigation bar, so the credit sits top-left under the search bar (zoom buttons stay top-right);
// on large screens it stays bottom-right. The test basemap stub carries the tile server's real attribution text.
import { test, expect } from './fixtures.mjs';

const isPhone = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const open = async (page, hash = '#city') => {
  await page.goto(`/index.html${hash}`);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' && window.__map?.isStyleLoaded() && document.querySelector('.maplibregl-ctrl-attrib-button'), null, { timeout: 30000 });
};
const attribInfo = (page) => page.evaluate(() => {
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
  const a = document.querySelector('.maplibregl-ctrl-attrib'), btn = a.querySelector('.maplibregl-ctrl-attrib-button'), z = document.querySelector('.maplibregl-ctrl-top-right .maplibregl-ctrl-group');
  const b = btn.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
  const search = document.querySelector('#corridor-search');
  return { corner: a.parentElement.className, button: box(btn), attrib: box(a), zoom: box(z), search: box(search), buttonIsOnTop: !!hit && (hit === btn || a.contains(hit)), vw: innerWidth, vh: innerHeight };
});

test('phone: the credit is top-left under the search bar, clear of the zoom buttons, and nothing covers it (city, street, Top, Streets, route; sheet open or folded)', async ({ page }) => {
  test.skip(!isPhone(page), 'phone sizes only');
  for (const hash of ['#city', '#street/yonge', '#top', '#streets', '#route']) {
    await open(page, hash);
    const i = await attribInfo(page);
    expect(i.corner, hash).toContain('maplibregl-ctrl-top-left');
    expect(i.buttonIsOnTop, `${hash}: something covers the credit button`).toBe(true);
    expect(i.button.y, `${hash}: below the search bar`).toBeGreaterThanOrEqual(i.search.bottom);
    expect(i.attrib.x).toBeGreaterThanOrEqual(0); expect(i.attrib.right).toBeLessThanOrEqual(i.vw); expect(i.attrib.bottom).toBeLessThanOrEqual(i.vh);
    expect(i.attrib.right, `${hash}: stops before the zoom buttons`).toBeLessThanOrEqual(i.zoom.x);
    await expect(page.locator('.maplibregl-ctrl-attrib-button')).toBeVisible();
  }
  await open(page, '#city');
  for (const folded of [true, false]) {                                                   // the bottom sheet folded and open: the top-left corner is never under it
    const now = await page.evaluate(() => document.querySelector('#sheet').classList.contains('collapsed'));
    if (now !== folded) await page.locator('#sheet-toggle').click();
    await page.waitForTimeout(400);
    expect((await attribInfo(page)).buttonIsOnTop, `sheet ${folded ? 'folded' : 'open'}`).toBe(true);
  }
});

test('phone: tapping the "i" shows the three credit links', async ({ page }) => {
  test.skip(!isPhone(page), 'phone sizes only');
  await open(page);
  const attrib = page.locator('.maplibregl-ctrl-attrib');
  if (!(await attrib.evaluate((e) => e.classList.contains('maplibregl-compact-show')))) await page.locator('.maplibregl-ctrl-attrib-button').click();
  await expect(attrib.locator('a')).toHaveCount(3);
  for (const a of await attrib.locator('a').all()) await expect(a).toBeVisible();
  await expect(attrib).toContainText('OpenFreeMap');
  await expect(attrib).toContainText('OpenMapTiles');
  await expect(attrib).toContainText('OpenStreetMap');
});

test('large screens keep the credit bottom-right; it moves to the top-left when the window becomes phone-sized and back', async ({ page }) => {
  test.skip(isPhone(page), 'large screens only');
  await open(page);
  expect((await attribInfo(page)).corner).toContain('maplibregl-ctrl-bottom-right');
  await page.setViewportSize({ width: 420, height: 860 });
  await page.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib')?.parentElement.className.includes('top-left'));
  const small = await attribInfo(page);
  expect(small.buttonIsOnTop).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib')?.parentElement.className.includes('bottom-right'));
  expect((await attribInfo(page)).buttonIsOnTop).toBe(true);
  expect(await page.locator('.maplibregl-ctrl-attrib').count()).toBe(1);                // one control, not one per move
});

test('the credit links carry rel="noopener noreferrer", also after MapLibre redraws them', async ({ page }) => {
  await open(page);
  const rels = () => page.evaluate(() => [...document.querySelectorAll('.maplibregl-ctrl-attrib a')].map((a) => ({ href: a.href, target: a.target, rel: a.rel })));
  const first = await rels();
  expect(first.length).toBe(3);
  for (const l of first) { expect(l.target).toBe('_blank'); expect(l.rel).toBe('noopener noreferrer'); }
  await page.evaluate(() => {                                                          // what MapLibre does when the attribution changes: it replaces the text with fresh links
    const inner = document.querySelector('.maplibregl-ctrl-attrib-inner');
    const a = document.createElement('a'); a.href = 'https://example.org/credit'; a.target = '_blank'; a.textContent = 'Another credit';
    inner.replaceChildren(a);
  });
  await page.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib a')?.rel === 'noopener noreferrer');
  const after = await rels();
  expect(after).toEqual([{ href: 'https://example.org/credit', target: '_blank', rel: 'noopener noreferrer' }]);
});

test('phone: the credit starts expanded, shrinks to the "i" button at the first drag, zoom or tap on the map, and the "i" expands it again; our own camera moves do not shrink it', async ({ page }) => {
  test.skip(!isPhone(page), 'phone sizes only');
  const shown = () => page.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show'));
  const mapPoint = async () => { const sh = await page.evaluate(() => document.querySelector('#sheet').getBoundingClientRect().top); return { x: 150, y: Math.round(Math.min(sh - 40, 220)) }; };
  for (const how of ['drag', 'zoom button', 'tap']) {
    await open(page);
    await page.waitForTimeout(600);
    expect(await shown(), `${how}: expanded on load (the camera fits at start did not shrink it)`).toBe(true);
    await expect(page.locator('.maplibregl-ctrl-attrib a')).toHaveCount(3);
    const p = await mapPoint();
    if (how === 'drag') { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 30, p.y + 20, { steps: 6 }); await page.mouse.up(); }
    if (how === 'zoom button') await page.locator('.maplibregl-ctrl-zoom-in').click();
    if (how === 'tap') await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => !document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show'), null, { timeout: 5000 });
    await expect(page.locator('.maplibregl-ctrl-attrib-button')).toBeVisible();      // still there, and uncovered
    expect((await attribInfo(page)).buttonIsOnTop, how).toBe(true);
    await page.locator('.maplibregl-ctrl-attrib-button').click();                    // tap "i": expanded again, links reachable
    await page.waitForFunction(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show'));
    for (const a of await page.locator('.maplibregl-ctrl-attrib a').all()) await expect(a).toBeVisible();
    expect(await page.locator('.maplibregl-ctrl-attrib a[href="https://www.openstreetmap.org/copyright"]').count()).toBe(1);   // the licence link the OSMF guidelines ask for
  }
});

test('large screens: the credit starts expanded at the bottom-right, as before', async ({ page }) => {
  test.skip(isPhone(page), 'large screens only');
  await open(page);
  expect(await page.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib').classList.contains('maplibregl-compact-show'))).toBe(true);
  expect((await attribInfo(page)).corner).toContain('maplibregl-ctrl-bottom-right');
});
