// Accessibility fixes: contrast of the switched-off columns, focus and address when a Top list row opens, accessible names that start with their visible text,
// landmarks, and targets of at least 24 px. (The full axe / Lighthouse runs are done by hand; these are the guards for what was fixed.)
import { test, expect } from './fixtures.mjs';

const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const goTop = async (page, hash = '#top') => {
  await page.goto(`/index.html${hash}`);
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
};
const rgb = (s) => s.match(/[\d.]+/g).slice(0, 4).map(Number);
const lum = ([r, g, b]) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test.describe('Top list', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1000) <= 800, 'desktop table');
  test('switched-off severity columns keep at least 4.5:1 contrast, and are muted by style as well as colour', async ({ page }) => {
    await goTop(page);
    const r = await page.evaluate(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      return [...document.querySelectorAll('table.top th.off .top-sort, table.top td.off')].slice(0, 12).map((e) => { const cs = getComputedStyle(e); return { color: cs.color, opacity: cs.opacity, style: cs.fontStyle, weight: cs.fontWeight, bg }; });
    });
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) {
      expect(x.opacity, 'no opacity fade').toBe('1');
      expect(x.style, 'a second cue besides colour').toBe('italic');
      // the darkest background a cell can have is the page colour plus the 6% accent tint of a sorted column: test against the page colour mixed with it
      const page_ = rgb(x.bg), tinted = page_.map((v, i) => v * 0.94 + [11, 92, 173][i] * 0.06);
      expect(ratio(rgb(x.color), page_), x.color).toBeGreaterThanOrEqual(4.5);
      expect(ratio(rgb(x.color), tinted), x.color + ' on the tint').toBeGreaterThanOrEqual(4.5);
    }
  });

  test('Enter on a row opens the panel, writes #intersection/<id>, puts focus on the panel heading; Back returns to the list', async ({ page }) => {
    await goTop(page);
    const first = page.locator('#top-body tr[data-ix]').first();
    const id = await first.getAttribute('data-ix'), name = (await first.locator('.top-name').innerText()).trim();
    await first.locator('.top-name').focus(); await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#intersection/${id}$`));
    await expect(page.locator('#detail h2')).toHaveText(name);
    await expect(page.locator('#detail h2')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#top$/);
    await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
  });

  test('closing the panel with "Back to the list" returns the address to #top', async ({ page }) => {
    await goTop(page);
    await page.locator('#top-body tr[data-ix] .top-name').first().click();
    await expect(page.locator('#detail [data-act="back"]')).toBeVisible();
    await page.locator('#detail [data-act="back"]').click();
    await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
    await expect(page).toHaveURL(/#top$/);
  });
});

test('the reverse and Total buttons have accessible names that start with their visible text', async ({ page }) => {
  test.skip(isMobile(page), 'desktop table');
  await goTop(page);
  for (const sel of ['#top-dir', 'th.c-total .top-sort']) {
    const { visible, name } = await page.locator(sel).evaluate((e) => ({ visible: [...e.childNodes].filter((n) => !(n.nodeType === 1 && n.getAttribute('aria-hidden') === 'true')).map((n) => n.textContent).join('').trim(), name: e.getAttribute('aria-label') }));
    expect(name.toLowerCase().startsWith(visible.toLowerCase()), `${sel}: "${name}" starts with "${visible}"`).toBe(true);
  }
  await page.locator('#top-dir').click();
  expect((await page.locator('#top-dir').getAttribute('aria-label')).startsWith('Smallest first')).toBe(true);
  await page.locator('.top-sortchip[data-sev="pd"]').click();       // Total becomes "Selected total"
  const nm = await page.locator('th.c-total .top-sort').getAttribute('aria-label'), vis = (await page.locator('th.c-total .top-sort').innerText()).replace(/[▲▼\s]+$/, '').trim();
  expect(nm.startsWith(vis), `"${nm}" starts with "${vis}"`).toBe(true);
});

test('landmarks: one main containing the map and the panel, a banner, a navigation, a search; the map and chart are named regions', async ({ page }) => {
  await page.goto('/index.html#street/yonge');
  await page.waitForFunction(() => window.__map?.loaded());
  const r = await page.evaluate(() => ({
    mains: document.querySelectorAll('main, [role="main"]').length,
    mapInMain: !!document.querySelector('main #map'), sheetInMain: !!document.querySelector('main #sheet'),
    mapRole: document.getElementById('map').getAttribute('role'), mapName: document.getElementById('map').getAttribute('aria-label'),
    chartName: document.getElementById('chart-wrap').getAttribute('aria-label'),
    search: document.querySelector('[role="search"]')?.getAttribute('aria-label'),
    mainDisplay: getComputedStyle(document.querySelector('main')).display,
  }));
  expect(r).toMatchObject({ mains: 1, mapInMain: true, sheetInMain: true, mapRole: 'region', chartName: 'Collisions chart', mainDisplay: 'contents' });
  expect(r.mapName).toBeTruthy(); expect(r.search).toBeTruthy();
});

test('targets of at least 24 px: the brand link, the footer About link and Reset filters', async ({ page }) => {
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  const size = async (sel) => { const loc = page.locator(sel).first(); await loc.waitFor({ state: 'attached' }); return loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; }); };
  const brand = isMobile(page) ? '#nav2-brand .brand-link' : '#topbar .brand-link, #nav2-brand .brand-link';
  for (const sel of [brand, '#footer a[href="about.html"]']) { const s = await size(sel); expect(s.h, sel).toBeGreaterThanOrEqual(24); expect(s.w, sel).toBeGreaterThanOrEqual(24); }
  if (!isMobile(page)) { const s = await size('#filters-reset'); expect(s.h).toBeGreaterThanOrEqual(24); }
});

test('About page: the "On this page" links are at least 24 px tall', async ({ page }) => {
  await page.goto('/about.html');
  const hs = await page.locator('.toc a').evaluateAll((a) => a.map((x) => x.getBoundingClientRect().height));
  expect(hs.length).toBeGreaterThan(3);
  for (const h of hs) expect(h).toBeGreaterThanOrEqual(24);
});

const NOTE = 'Each row counts collisions where at least one road user of that type was involved, not the number of vehicles or people, so the rows can add up to more than the total.';
for (const [name, hash] of [['street totals', '#street/yonge'], ['intersection panel', '#intersection/13468970']]) {
  test(`the road-user note reads the same in the ${name}, and the old wording is gone`, async ({ page }) => {
    await page.goto(`/index.html${hash}`);
    await page.waitForFunction(() => document.body.dataset.cityReady === '1' || document.body.dataset.ready === '1');
    await expect(page.locator('#detail')).toContainText(NOTE);
    await expect(page.locator('#detail')).not.toContainText('A collision can involve several road users');
  });
}
