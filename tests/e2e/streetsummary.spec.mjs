// The street's totals in the side panel while nothing is selected (main streets and any-street pieces), on the four browser profiles.
import { test, expect, showFilters } from './fixtures.mjs';

test.use({ navLayout: 'default' });                                                          // the new navigation is the default

async function boot(page, url) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${url}`);
  await page.waitForFunction(() => document.body?.dataset.ready === '1' && window.__map?.isStyleLoaded());
  await page.waitForFunction(() => window.__state.doc && document.querySelector('#chart .hit'));
  return problems;
}
const num = (t) => Number(t.replace(/[^0-9]/g, ''));
const totalOf = async (page) => num(await page.locator('#detail [data-street-total] b').first().innerText());
const rowOf = (page, label) => page.locator('#detail .rows li', { hasText: label }).first();

for (const [name, url] of [['a main street', '?years=2025#street/yonge'], ['an any-street piece', '?years=2025#street/marlee-ave']]) {
  test(`${name}: with nothing selected the panel shows the street's totals in the intersection panel's format`, async ({ page }) => {
    const problems = await boot(page, url);
    await expect(page.locator('#detail h2')).toHaveText(await page.evaluate(() => window.__state.doc.name));
    const total = await totalOf(page);
    expect(total).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.querySelector('#summary').textContent)).toContain(total.toLocaleString('en-CA'));    // the same total as the chart header
    const labels = await page.locator('#detail .rows').first().locator('li span').allInnerTexts();
    expect(labels).toHaveLength(4);
    for (const l of labels) expect(l).toMatch(/collisions$/);                           // "collisions" wording, as in the intersection panel
    expect(labels[0]).toBe('Fatal collisions');
    let sum = 0; for (const li of await page.locator('#detail .rows').first().locator('li b').allInnerTexts()) sum += num(li);
    expect(sum).toBe(total);                                                           // no filter: the four severities add up to the total
    await expect(page.locator('#detail h3', { hasText: 'Road users involved' })).toBeVisible();
    await expect(page.locator('#detail')).not.toContainText(/deaths|killed/i);
    expect(problems).toEqual([]);
  });
}

test('filters change the totals: filtered-out severities are muted and the total says "of N on this street"', async ({ page }) => {
  await boot(page, '?years=2025#street/yonge');
  const all = await totalOf(page);
  await showFilters(page);
  await page.locator('#filters button[data-k="sev"][data-v="pd"]').click();                // drop property damage
  await page.waitForFunction((a) => document.querySelector('#detail [data-street-total] b') && Number(document.querySelector('#detail [data-street-total] b').textContent.replace(/\D/g, '')) < a, all);
  const less = await totalOf(page);
  expect(less).toBeLessThan(all);
  await expect(page.locator('#detail [data-street-total]')).toContainText(`of ${all.toLocaleString('en-CA')} on this street`);
  await expect(rowOf(page, 'Property-damage')).toHaveClass(/muted/);
  await expect(rowOf(page, 'Property-damage')).toContainText('(filtered out)');
  expect(num(await rowOf(page, 'Property-damage').locator('b').innerText())).toBe(0);
  await page.locator('#user-filter button[data-v="ped"]').click();                          // only collisions involving a pedestrian
  await page.waitForFunction((l) => Number(document.querySelector('#detail [data-street-total] b').textContent.replace(/\D/g, '')) < l, less);
  expect(await page.locator('#detail .rows').nth(1).locator('li', { hasText: 'Pedestrian' }).locator('b').innerText()).toBe(String(await totalOf(page)));
});

test('several years: the total comes with the per-year average', async ({ page }) => {
  await boot(page, '?years=2023-2025#street/yonge');
  test.skip((await page.evaluate(() => window.__state.yearsSel.length)) < 2, 'multi-year selection is switched off');
  await expect(page.locator('#detail [data-street-total]')).toContainText('2023–2025');
  await expect(page.locator('#detail [data-street-total]')).toContainText(/a year/);
});

test('selecting a segment or an intersection replaces the totals; deselecting brings them back', async ({ page }) => {
  await boot(page, '?years=2025#street/yonge');
  const name = await page.evaluate(() => window.__state.doc.name);
  const total = await totalOf(page);
  // a segment: click a bar; the panel is that segment's; "Whole street" and a second click on the same bar both go back
  const bar = page.locator('#chart .hit').nth(3);
  await bar.dispatchEvent('click');
  await page.waitForFunction(() => window.__state.selected === 3);
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(0);
  await expect(page.locator('#detail .range')).toContainText('from');
  await page.locator('#detail [data-act="whole"]').click();
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(1);
  expect(await totalOf(page)).toBe(total);
  await page.locator('#chart .hit').nth(3).dispatchEvent('click');
  await page.waitForFunction(() => window.__state.selected === 3);
  await page.locator('#chart .hit').nth(3).dispatchEvent('click');
  await page.waitForFunction(() => window.__state.selected === null);
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(1);
  // an intersection: it replaces the totals; Close brings them back
  const id = await page.evaluate(() => window.__state.doc.intersections.find((i) => i.name.includes('Bloor'))?.id);
  await page.evaluate((v) => window.__update({ selectedIx: v }), id);
  await expect(page.locator('#detail h3', { hasText: 'Rank among Toronto intersections' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(0);
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(1);
  await expect(page.locator('#detail h2')).toHaveText(name);
  expect(await totalOf(page)).toBe(total);
});

test('the city view and route mode are unchanged: no street totals there', async ({ page }) => {
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await expect(page.locator('#detail [data-street-total]')).toHaveCount(0);
});
