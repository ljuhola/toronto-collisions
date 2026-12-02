// The camera fit of a street (2D and 3D) on the four browser profiles: the whole street, and in 3D the bars too, is inside the part of the map the panel and the sheet do not cover.
// Measured on the real page: the street's points projected to the screen, and the screenshot's border ring (no bar-coloured pixel touches the edge of the visible map).
import { test, expect } from './fixtures.mjs';

test.use({ navLayout: 'default' });                                                          // the new navigation is the default: the fit is measured with it (on phones the search block floats over the top of the map and a bottom bar carries the sheet)

const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const STREETS = [['University Ave (main street, short and busy)', '#street/university'], ['Yonge (main street)', '#street/yonge'], ['Albion Rd (any street, long)', '#street/albion-rd'], ['Steeles Ave (any street, very long)', '#street/steeles-ave'], ['Marlee Ave (any-street piece)', '#street/marlee-ave']];

async function fromCity(page, hash, mode = '2d') {
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  if (mode === '3d') await page.evaluate(() => window.__update({ mode: '3d' }));
  await page.evaluate((h) => { location.hash = h; }, hash);                                // a visitor opening the street from the city map: the chart row appears and the map shrinks
  await page.waitForFunction(() => window.__state.view !== 'city' && window.__state.doc && document.body.dataset.ready === '1');
  await settle(page);
}
async function settle(page) {
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => !window.__map.isMoving(), null, { timeout: 15_000 });
  await page.waitForTimeout(500);
}
/** line points outside the visible area (px), and bar-coloured pixels on the border ring of it */
async function measure(page) {
  const geo = await page.evaluate(() => {
    const m = window.__map, r = m.getContainer().getBoundingClientRect(), narrow = innerWidth <= 800;
    const top = narrow ? (document.body.dataset.nav === '2' ? document.getElementById('nav2-search') : document.getElementById('topbar')).getBoundingClientRect().bottom : r.top, bottom = narrow ? document.getElementById('sheet').getBoundingClientRect().top : r.bottom;
    let over = 0;
    for (const pt of window.__state.doc.line) { const q = m.project(pt), x = q.x + r.left, y = q.y + r.top; over = Math.max(over, r.left - x, x - r.right, top - y, y - bottom); }
    return { rect: { l: r.left, r: r.right, t: top, b: bottom }, over: Math.round(over), pitch: Math.round(m.getPitch()) };
  });
  const shot = (await page.screenshot()).toString('base64');
  const edge = await page.evaluate(async ({ shot, rect }) => {
    const img = new Image(); img.src = `data:image/png;base64,${shot}`; await img.decode();
    const dpr = img.width / innerWidth, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const hot = (R, G, B) => (R > 180 && G < 130 && B < 60) || (R > 90 && R < 140 && G < 35 && B < 40) || (R > 235 && G > 190 && G < 225 && B < 110);   // injury orange, fatal dark red, fail-to-remain amber
    const n = { top: 0, bottom: 0, left: 0, right: 0 }, W = 4;
    const scan = (x0, y0, x1, y1, k) => { const d = g.getImageData(Math.round(x0 * dpr), Math.round(y0 * dpr), Math.max(1, Math.round((x1 - x0) * dpr)), Math.max(1, Math.round((y1 - y0) * dpr))).data; for (let i = 0; i < d.length; i += 4) if (hot(d[i], d[i + 1], d[i + 2])) n[k]++; };
    scan(rect.l, rect.t + 2, rect.r - 60, rect.t + 2 + W, 'top');            // the map's own zoom buttons sit at the top right
    scan(rect.l, rect.b - 2 - W, rect.r, rect.b - 2, 'bottom'); scan(rect.l + 1, rect.t, rect.l + 1 + W, rect.b, 'left'); scan(rect.r - 1 - W, rect.t + 60, rect.r - 1, rect.b, 'right');
    return n;
  }, { shot, rect: geo.rect });
  return { ...geo, edge };
}
const clean = (m) => { expect(m.over, 'a point of the street is outside the visible map').toBeLessThanOrEqual(0); expect(Object.values(m.edge).reduce((a, b) => a + b, 0), `bars or bubbles touch the edge ${JSON.stringify(m.edge)}`).toBe(0); };

for (const [name, hash] of STREETS) {
  test(`2D: ${name} opened from the city map fits entirely in the visible map`, async ({ page }) => {
    await fromCity(page, hash, '2d');
    const m = await measure(page); expect(m.pitch).toBe(0); clean(m);
  });
  test(`3D: ${name} fits with the bars: opened in 3D, switched 2D to 3D and back`, async ({ page }) => {
    await fromCity(page, hash, '3d');
    let m = await measure(page); expect(m.pitch).toBeGreaterThan(40); clean(m);                 // opened in 3D
    await page.evaluate(() => window.__update({ mode: '2d' })); await settle(page);
    m = await measure(page); expect(m.pitch).toBe(0); clean(m);                                  // back in 2D
    await page.evaluate(() => window.__update({ mode: '3d' })); await settle(page);
    m = await measure(page); expect(m.pitch).toBeGreaterThan(40); clean(m);                      // 2D to 3D: refitted with the pitch
  });
}

test('3D bar heights are scaled to the street: the tallest bar is 10% of its length, heights stay proportional to the counts, and the chart says so', async ({ page }) => {
  const tallest = {};
  for (const hash of ['#street/university', '#street/albion-rd']) {
    await fromCity(page, hash, '3d');
    const r = await page.evaluate(() => {
      const fs = window.__map.querySourceFeatures('bins3d-src'), seen = new Map(); for (const f of fs) seen.set(f.properties.i, f.properties);
      const bars = [...seen.values()], maxCount = Math.max(...bars.map((b) => b.count)), maxH = Math.max(...bars.map((b) => b.h));
      const ratios = bars.map((b) => b.h / b.count);
      return { total: window.__state.doc.total_m, maxH, maxCount, spread: Math.max(...ratios) / Math.min(...ratios), n: bars.length, note: document.getElementById('bar-note').textContent, noteHidden: document.getElementById('bar-note').hidden };
    });
    tallest[hash] = r.maxH;
    expect(r.n).toBeGreaterThan(3);
    expect(r.maxH).toBeCloseTo(0.1 * r.total, 0);                                               // the tallest bar = 10% of the street's length
    expect(r.spread).toBeLessThan(1.001);                                                        // heights are proportional to counts within the street
    expect(r.noteHidden).toBe(false);
    expect(r.note).toContain(`the tallest bar (${r.maxCount.toLocaleString('en-CA')} collisions) is drawn 10% of the street’s length tall`);
    expect(r.note).toContain('not different streets');
  }
  expect(tallest['#street/university']).toBeLessThan(250); expect(tallest['#street/albion-rd']).toBeGreaterThan(600);   // a short street no longer gets 700 m bars, a long one is not flat
  await page.evaluate(() => window.__update({ mode: '2d' }));
  await expect(page.locator('#bar-note')).toBeHidden();
});
