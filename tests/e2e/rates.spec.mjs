// "Relative to traffic" in the intersection panel, on the four browser profiles. Off by default; the counts file is fetched only when the switch is first turned on.
// Expectations are computed here from the committed traffic file with the rules written out again (not by the app's modules).
import { test, expect } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
import { loadTruth } from './truth.mjs';

const traffic = JSON.parse(readFileSync(new URL('../../frontend/data/traffic.json', import.meta.url), 'utf8'));
const ELLESMERE_KENNEDY = 13447843, BRIMWOOD = 13442428 /* parking-lot flag */, MCCOWAN_MCNICOLL = 13442036 /* 35 collisions */, JAMESON = 13468970;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** the count and rate the rules give: within 3 years, Tue-Thu first, then Mon/Fri, then nearest the middle, then later */
function expected(id, years, collisions) {
  const lo = years[0] - 3, hi = years.at(-1) + 3, mid = (years[0] + years.at(-1)) / 2;
  const tier = (d) => (d >= 2 && d <= 4 ? 0 : d === 1 || d === 5 ? 1 : 2);
  const c = (traffic.counts[String(id)] ?? []).filter((x) => x[0] >= lo && x[0] <= hi)
    .sort((a, b) => tier(a[1]) - tier(b[1]) || Math.abs(a[0] - mid) - Math.abs(b[0] - mid) || b[0] - a[0])[0];
  if (!c) return null;
  const rate = collisions / (c[3] * 365 * years.length / 1e6), n = Number(rate.toPrecision(2));
  return { year: c[0], day: DAYS[c[1]], hours: c[2] ? 14 : 8, text: n >= 10 ? String(Math.round(n)) : n.toFixed(1) };
}
const countAt = (year, id) => { const t = loadTruth(year), i = t.nodes.findIndex((r) => r[0] === id); return i < 0 ? 0 : t.nodes[i][2]; };

async function boot(page, search = '', hash = '#city') {
  const seen = [], problems = [];
  page.on('request', (r) => seen.push(r.url()));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  const q = /rates=/.test(search) ? search : `${search}${search ? '&' : '?'}rates=on`;      // the flag is off for launch: the tests turn it on, except where they check it off
  await page.goto(`/index.html${q}${hash}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return { seen, problems };
}
const open = async (page, id) => { await page.evaluate((v) => window.__update({ selectedIx: v }), id); await expect(page.locator('#detail h3', { hasText: 'Traffic' })).toBeVisible({ timeout: 20_000 }); };
const chip = (page) => page.locator('#detail [data-act="rates"]');
const trafficRequests = (seen) => seen.filter((u) => /data\/traffic\.json/.test(u)).length;

test('off by default: the switch is there, nothing about traffic is loaded or shown', async ({ page }) => {
  const { seen } = await boot(page);
  await open(page, ELLESMERE_KENNEDY);
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#detail [data-rate]')).toHaveCount(0);
  await expect(page.locator('#detail')).not.toContainText('Relative to traffic is an estimate');
  expect(trafficRequests(seen)).toBe(0);
});

test('switching on loads the counts once and shows the rate with the count year, the day, the uncertainty and the always-visible disclaimer', async ({ page }) => {
  const { seen, problems } = await boot(page);
  await open(page, ELLESMERE_KENNEDY);
  await chip(page).click();
  const want = expected(ELLESMERE_KENNEDY, [2025], countAt(2025, ELLESMERE_KENNEDY));
  await expect(page.locator('#detail [data-rate="rate"]')).toContainText(`≈ ${want.text}`);
  await expect(page.locator('#detail [data-rate="rate"]')).toContainText('collisions per million entering vehicles');
  await expect(page.locator('#detail')).toContainText(`${want.year} count (${want.hours} hours, a ${want.day})`);
  await expect(page.locator('#detail')).toContainText('uncertainty about ±30%');
  await expect(page.locator('#detail .rates-note')).toBeVisible();
  await expect(page.locator('#detail .rates-note')).toContainText('do not read a rate as a safety ranking');
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'true');
  expect(trafficRequests(seen)).toBe(1);
  await open(page, MCCOWAN_MCNICOLL); await open(page, ELLESMERE_KENNEDY);               // other intersections, back: the switch stays on, no second request
  await expect(chip(page)).toHaveAttribute('aria-pressed', 'true');
  expect(trafficRequests(seen)).toBe(1);
  expect(problems).toEqual([]);
});

test('where the parking-lot flag fires no rate is shown: the message says why', async ({ page }) => {
  await boot(page); await open(page, BRIMWOOD); await chip(page).click();
  await expect(page.locator('#detail [data-rate="lot"]')).toContainText('Rate not shown, many of these collisions may be in nearby parking lots.');
  await expect(page.locator('#detail [data-rate="rate"]')).toHaveCount(0);
});

test('no recent count: Lake Shore & Jameson (latest count 2017) says so for 2025, and shows a rate with the 2017 Tuesday count for 2014-2019', async ({ page }) => {
  await boot(page); await open(page, JAMESON); await chip(page).click();
  await expect(page.locator('#detail [data-rate="nocount"]')).toContainText('No recent traffic count');
  await expect(page.locator('#detail')).toContainText('The latest count here is from 2017');
  await expect(page.locator('#detail [data-rate="rate"]')).toHaveCount(0);
});

test('a period around the count shows the rate: 2014-2019 at Lake Shore & Jameson uses the 2017 Tuesday count', async ({ page }) => {
  await boot(page, '?years=2014-2019'); await open(page, JAMESON); await chip(page).click();
  await page.waitForFunction(() => window.__state.trafficStatus === 'ready');
  const total = [2014, 2015, 2016, 2017, 2018, 2019].reduce((n, y) => n + countAt(y, JAMESON), 0);
  const want = expected(JAMESON, [2014, 2015, 2016, 2017, 2018, 2019], total);
  expect(want.year).toBe(2017); expect(want.day).toBe('Tuesday');
  await expect(page.locator('#detail [data-rate="rate"]')).toContainText(`≈ ${want.text}`);
  await expect(page.locator('#detail')).toContainText('2017 count (8 hours, a Tuesday)');
});

test('fewer than 50 collisions: no rate, and the message says how many and why', async ({ page }) => {
  await boot(page); await open(page, MCCOWAN_MCNICOLL); await chip(page).click();
  await expect(page.locator('#detail [data-rate="few"]')).toContainText('Rate not shown');
  await expect(page.locator('#detail')).toContainText('Only 35 collisions here in 2025; at least 50 are needed');
});

test('the rate counts all collisions, whatever the filters, and says so', async ({ page }) => {
  await boot(page); await open(page, ELLESMERE_KENNEDY); await chip(page).click();
  const want = expected(ELLESMERE_KENNEDY, [2025], countAt(2025, ELLESMERE_KENNEDY));
  await page.locator('#sev-filter [data-v="pd"]').click();
  await expect(page.locator('#detail [data-rate="rate"]')).toContainText(`≈ ${want.text}`);
  await expect(page.locator('#detail')).toContainText('whatever the filters');
});

test('the counts file cannot be loaded: a message and a retry; the retry loads it', async ({ page }) => {
  let fail = true;
  await page.route('**/data/traffic.json', (route) => (fail ? route.fulfill({ status: 500, body: 'no' }) : route.continue()));
  await boot(page); await open(page, ELLESMERE_KENNEDY); await chip(page).click();
  await expect(page.locator('#detail [role="alert"]')).toContainText('could not be loaded');
  fail = false;
  await page.locator('#detail [data-act="rates-retry"]').click();
  await expect(page.locator('#detail [data-rate="rate"]')).toBeVisible();
});

test('off for launch: with no parameter there is no switch, no section, nothing loaded, and About does not mention rates', async ({ page }) => {
  const seen = [];
  page.on('request', (r) => seen.push(r.url()));
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  await page.evaluate((v) => window.__update({ selectedIx: v }), ELLESMERE_KENNEDY);
  await expect(page.locator('#detail h2')).toBeVisible();
  await expect(page.locator('#detail [data-act="rates"]')).toHaveCount(0);
  expect(trafficRequests(seen)).toBe(0);
  await page.goto('/about.html');
  await expect(page.locator('body')).not.toContainText(/relative to traffic|turning movement|traffic volumes/i);
});

test('TRAFFIC_RATES switched off (?rates=off): no switch, no section, nothing loaded', async ({ page }) => {
  const { seen } = await boot(page, '?rates=off');
  await page.evaluate((v) => window.__update({ selectedIx: v }), ELLESMERE_KENNEDY);
  await expect(page.locator('#detail h2')).toBeVisible();
  await expect(page.locator('#detail [data-act="rates"]')).toHaveCount(0);
  await expect(page.locator('#detail h3', { hasText: 'Traffic' })).toHaveCount(0);
  expect(trafficRequests(seen)).toBe(0);
});

test('it works in a corridor view too, and the switch is big enough to tap on a phone', async ({ page }) => {
  await boot(page, '', '#street/yonge');
  await page.waitForFunction(() => window.__state.view === 'corridor' && window.__state.doc?.slug === 'yonge');
  const id = await page.evaluate(() => window.__state.doc.intersections.find((i) => i.name.includes('Bloor'))?.id);
  await open(page, id); await chip(page).click();
  await expect(page.locator('#detail [data-rate]')).toBeVisible();
  const box = await chip(page).boundingBox();
  if ((page.viewportSize()?.width ?? 1000) <= 800) expect(box.height).toBeGreaterThanOrEqual(40);
});
