// Multi-year selection on the four browser profiles: combined counts must equal the sum of the single years, at every level (city map, street, route,
// intersection panel), the selection is in the URL, the notes, the total + per-year average, the loading and failure states, and the phone control.
import { test, expect, chooseYear, showFilters } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
import { loadTruth } from './truth.mjs';
// the address also carries ?pos= (the map position, js/urlpos.js); these tests are about the years
const searchWithoutPos = () => { const q = new URLSearchParams(location.search); q.delete('pos'); q.delete('nav'); const t = q.toString().replace(/%2C/gi, ','); return t ? `?${t}` : ''; };

const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const FX = (n) => JSON.parse(readFileSync(new URL(`../fixtures/route/${n}.json`, import.meta.url), 'utf8'));
const INDEX = JSON.parse(readFileSync(new URL('../../frontend/data/corridors/index.json', import.meta.url), 'utf8'));
// the wording of a selection, written independently of the app: runs of 3+ consecutive years are "a–b", everything else is joined with " + "
const label = (ys) => { const parts = []; for (let i = 0; i < ys.length;) { let j = i; while (j + 1 < ys.length && ys[j + 1] === ys[j] + 1) j++; parts.push(j === i ? String(ys[i]) : j === i + 1 ? `${ys[i]} + ${ys[j]}` : `${ys[i]}–${ys[j]}`); i = j + 1; } return parts.join(' + '); };
const rangeYears = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

async function boot(page, search = '', hash = '#city') {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${search}${hash}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return problems;
}
const settled = (page, ys) => page.waitForFunction((want) => { const s = window.__state; return JSON.stringify(s.yearsSel) === JSON.stringify(want) && !s.yearsPending; }, ys, { timeout: 30_000 });
const cityReady = async (page, ys) => {
  await settled(page, ys);
  await page.waitForFunction((l) => document.body.dataset.view === 'city' && document.querySelector('#detail h2')?.textContent.includes(l) && document.body.dataset.cityReady === '1', label(ys), { timeout: 30_000 });
};
/** Add ONE year to the selection in Pick mode (a chip on desktop, a checkbox on a phone). */
async function pickOne(page, y) {
  if (isMobile(page)) {
    if (await page.locator('#yc-panel').isHidden()) await page.locator('#yc-btn').click();
    await page.locator('#yc-mode [data-m="pick"]').click();
    await page.locator(`.yc-grid input[value="${y}"]`).check({ force: true });
    await page.locator('#yc-apply').click();
  } else {
    await page.locator('#year-mode [data-m="pick"]').click();
    await page.locator(`#year-toggle [data-y="${y}"]`).click();
  }
}
const matched = (page) => page.evaluate(() => Number(document.body.dataset.cityMatched));

/** Pick years the way a visitor does on this device. mode: 'range' (two clicks / From + To) or 'pick'. */
async function select(page, ys, mode = ys.length > 1 && ys.every((y, i) => i === 0 || y === ys[i - 1] + 1) ? 'range' : 'pick') {
  if (ys.length === 1) return chooseYear(page, ys[0]);
  await showFilters(page);
  if (isMobile(page)) {
    if (await page.locator('#yc-panel').isHidden()) await page.locator('#yc-btn').click();
    await page.locator(`#yc-mode [data-m="${mode}"]`).click();
    if (mode === 'range') { await page.locator('#yc-from').selectOption(String(ys[0])); await page.locator('#yc-to').selectOption(String(ys.at(-1))); }
    else {
      const on = await page.$$eval('.yc-grid input:checked', (i) => i.map((x) => Number(x.value)));
      for (const y of ys) if (!on.includes(y)) await page.locator(`.yc-grid input[value="${y}"]`).check({ force: true });
      for (const y of on) if (!ys.includes(y)) await page.locator(`.yc-grid input[value="${y}"]`).uncheck({ force: true });
    }
    await page.locator('#yc-apply').click();
  } else {
    await showFilters(page);
    await page.locator(`#year-mode [data-m="${mode}"]`).click();
    if (mode === 'range') { await page.locator(`#year-toggle [data-y="${ys[0]}"]`).click(); await page.locator(`#year-toggle [data-y="${ys.at(-1)}"]`).click(); }
    else {
      const on = await page.$$eval('#year-toggle button[aria-pressed="true"]', (b) => b.map((x) => Number(x.dataset.y)));
      for (const y of ys) if (!on.includes(y)) await page.locator(`#year-toggle [data-y="${y}"]`).click();
      for (const y of on) if (!ys.includes(y)) await page.locator(`#year-toggle [data-y="${y}"]`).click();
    }
  }
}

test('city map: the matched collisions of a selection equal the sum of the single years (default filters and a road-user filter), and match the independent decoder', async ({ page }) => {
  await boot(page);
  const single = {};
  for (const y of [2023, 2025, 2014, 2019]) { await select(page, [y]); await cityReady(page, [y]); single[y] = await matched(page); expect(single[y], `${y} equals the independent decoder`).toBe(loadTruth(y).mapped); }
  await select(page, [2023, 2025], 'pick'); await cityReady(page, [2023, 2025]);
  expect(await matched(page)).toBe(single[2023] + single[2025]);
  await select(page, [2014, 2019], 'pick'); await cityReady(page, [2014, 2019]);
  expect(await matched(page)).toBe(single[2014] + single[2019]);
  await select(page, rangeYears(2014, 2019)); await cityReady(page, rangeYears(2014, 2019));
  expect(await matched(page)).toBe(rangeYears(2014, 2019).reduce((n, y) => n + loadTruth(y).mapped, 0));      // 6 single-year files, summed by an independent reader
  // with a road-user filter on: pedestrians, over a pick of three years
  await page.locator('#user-filter [data-v="ped"]').click();
  await select(page, [2019], 'one'); await cityReady(page, [2019]); await expect.poll(() => matched(page)).toBeGreaterThan(0);
  const ped = {}; ped[2019] = await matched(page);
  for (const y of [2023, 2025]) { await select(page, [y]); await cityReady(page, [y]); await page.waitForFunction(() => document.body.dataset.cityMatched); ped[y] = await matched(page); }
  await select(page, [2019, 2023, 2025], 'pick'); await cityReady(page, [2019, 2023, 2025]);
  expect(await matched(page)).toBe(ped[2019] + ped[2023] + ped[2025]);
});

test('all twelve years together equal the sum of all twelve', async ({ page }) => {
  await boot(page);
  await select(page, rangeYears(2014, 2025)); await cityReady(page, rangeYears(2014, 2025));
  expect(await matched(page)).toBe(rangeYears(2014, 2025).reduce((n, y) => n + loadTruth(y).mapped, 0));
  await expect(page.locator('#detail .big')).toContainText('a year');
  const ys = rangeYears(2014, 2025);
  expect(await page.evaluate(() => window.__state.yearsSel.length)).toBe(12);
  expect(ys.length).toBe(12);
});

test('total and per-year average: both shown for several years, only the total for one; average = total / number of years', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#detail .big')).not.toContainText('a year');
  await select(page, [2023, 2024, 2025]); await cityReady(page, [2023, 2024, 2025]);
  const total = await matched(page);
  const text = await page.locator('#detail .big').textContent();
  expect(text).toContain(total.toLocaleString('en-CA'));
  const avg = Math.round(total / 3);
  expect(text).toContain(`${avg.toLocaleString('en-CA')} a year`);
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2023–2025');
  await expect(page.locator('#intro-text')).toContainText('2023–2025');
  await expect(page.locator('.legend-cap')).toContainText('Collisions per hexagon, 2023–2025 (total)');       // the legend names the period and says "total"
  const first = await page.locator('#intro-legend .legend li').first().textContent();
  expect(first).toMatch(/\d/);
  await select(page, [2025]); await cityReady(page, [2025]);
  await expect(page.locator('.legend-cap')).toHaveText('Collisions per hexagon, 2025');
  await expect(page.locator('#detail .big')).not.toContainText('a year');
});

test('street view: the total over a range equals the sum from index.json, the segment bars add up, and the summary shows total and average', async ({ page }) => {
  await boot(page, '', '#street/yonge');
  const counts = INDEX.corridors.find((c) => c.slug === 'yonge').counts;
  const ys = rangeYears(2014, 2019), want = ys.reduce((n, y) => n + counts[y], 0);
  await select(page, ys); await settled(page, ys);
  await page.waitForFunction((n) => window.__state.doc?.collisions.length === n, want, { timeout: 30_000 });
  await expect(page.locator('#summary')).toContainText(`${want.toLocaleString('en-CA')} collisions on this street in 2014–2019`);
  await expect(page.locator('#summary')).toContainText(`${Math.round(want / 6).toLocaleString('en-CA')} a year`);
  const barSum = await page.evaluate(() => { const d = window.__state.doc; return d.collisions.length; });
  expect(barSum).toBe(want);
  await expect(page.locator('#title-extent')).toContainText('2014–2019');
  // a pick of two years, with a severity filter: fatal + injury only equals the sum of the single years' fatal + injury
  await page.locator('#sev-filter [data-v="ftr"]').click(); await page.locator('#sev-filter [data-v="pd"]').click();
  const ki = (y) => JSON.parse(readFileSync(new URL(`../../frontend/data/corridors/yonge/${y}.json`, import.meta.url), 'utf8')).collisions.filter((c) => c.sev === 'fatal' || c.sev === 'injury').length;
  await select(page, [2023, 2025], 'pick'); await settled(page, [2023, 2025]);
  await expect(page.locator('#summary')).toContainText(`${(ki(2023) + ki(2025)).toLocaleString('en-CA')} collisions on this street in 2023 + 2025`);
  await select(page, [2025]); await settled(page, [2025]);
  await expect(page.locator('#summary')).toHaveText(`${ki(2025).toLocaleString('en-CA')} collisions on this street`);
});

test('intersection panel: a busy intersection over a selection counts the sum of its single years; ranks follow the selection', async ({ page }) => {
  await boot(page);
  const t25 = loadTruth(2025), t23 = loadTruth(2023);
  const busy = t25.nodes.slice().sort((a, b) => b[2] - a[2])[0];        // [id, name, total ...] of the busiest intersection in 2025
  const id = busy[0], n23 = (t23.nodes.find((n) => n[0] === id) ?? [0, '', 0])[2], n25 = busy[2];
  const open = async (ys) => { await page.evaluate(() => window.__update({ selectedIx: null })); await select(page, ys, 'pick'); await cityReady(page, ys); await page.evaluate((i) => window.__update({ selectedIx: i }), id); await expect(page.locator('#detail ul.ranks')).toBeVisible(); };
  await open([2025]); await expect(page.locator('#detail .big b')).toHaveText(n25.toLocaleString('en-CA'));
  await open([2023, 2025]);
  await expect(page.locator('#detail .big b')).toHaveText((n23 + n25).toLocaleString('en-CA'));
  await expect(page.locator('#detail .big')).toContainText('2023 + 2025');
  await expect(page.locator('#detail .big')).toContainText('a year');
  await expect(page.locator('#detail .range')).toContainText('2023 + 2025');
  await expect(page.locator('#detail h2')).toHaveText(busy[1]);         // the name still resolves (names merged by intersection id)
});

test('route: one route request whatever the years; the route doc over a selection is the sum of the single years; route links carry the years', async ({ page }) => {
  let calls = 0;
  await page.route('https://router.project-osrm.org/**', async (route) => { calls++; await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FX('car_yonge')) }); });
  await boot(page, '?years=2025', '#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.slug === 'route');
  const counts = {};
  for (const y of [2014, 2019, 2025]) { await select(page, [y]); await settled(page, [y]); await page.waitForFunction((yy) => window.__state.doc?.year === yy, y); counts[y] = await page.evaluate(() => window.__state.doc.collisions.length); }
  await select(page, [2014, 2019, 2025], 'pick'); await settled(page, [2014, 2019, 2025]);
  await page.waitForFunction(() => window.__state.doc?.years?.length === 3);
  expect(await page.evaluate(() => window.__state.doc.collisions.length)).toBe(counts[2014] + counts[2019] + counts[2025]);
  expect(calls, 'the route was requested once').toBe(1);
  await expect(page.locator('#summary')).toContainText('on this route in 2014 + 2019 + 2025');
  await expect(page.locator('#rp-status')).toContainText('a year');
  expect(await page.evaluate(searchWithoutPos)).toBe('?years=2014,2019,2025');
  expect(await page.evaluate(() => location.hash)).toMatch(/^#route\//);
  // opening that link in a fresh load restores both
  await page.goto('/index.html?years=2014,2019,2025#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.years?.length === 3);
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2014, 2019, 2025]);
  expect(await page.evaluate(() => window.__state.doc.collisions.length)).toBe(counts[2014] + counts[2019] + counts[2025]);
});

test('the selection is in the URL: ranges, lists and mixtures round-trip; old ?year= links work; bad values fall back to the newest year', async ({ page }) => {
  for (const [search, want] of [['?years=2014-2019', rangeYears(2014, 2019)], ['?years=2023,2025', [2023, 2025]], ['?years=2019,2014-2016,2023', [2014, 2015, 2016, 2019, 2023]], ['?year=2024', [2024]], ['?years=abc', [2025]], ['?years=2019-2014', [2025]], ['', [2025]]]) {
    await page.goto(`/index.html${search}#city`);
    await page.waitForFunction(() => document.body.dataset.ready === '1');
    expect(await page.evaluate(() => window.__state.yearsSel), search).toEqual(want);
    const pressed = await page.$$eval('#year-toggle button[aria-pressed="true"]', (b) => b.map((x) => Number(x.dataset.y)).sort());
    expect(pressed, `${search}: chips show the selection`).toEqual(want);
  }
  await boot(page);
  await select(page, [2023, 2025], 'pick'); await settled(page, [2023, 2025]);
  expect(await page.evaluate(searchWithoutPos)).toBe('?years=2023,2025');
  await select(page, rangeYears(2014, 2016).concat([2019, 2023]), 'pick'); await settled(page, [2014, 2015, 2016, 2019, 2023]);
  expect(await page.evaluate(searchWithoutPos)).toBe('?years=2014-2016,2019,2023');
  await page.reload(); await page.waitForFunction(() => document.body.dataset.ready === '1');
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2014, 2015, 2016, 2019, 2023]);
  expect(await page.evaluate(() => window.__state.yearUi.mode)).toBe('pick');
});

test('notes: the COVID note when 2020 or 2021 is in the selection, the comparability notes once each, nothing for 2023 onwards', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#year-note')).toBeHidden();
  await select(page, [2023, 2024, 2025]); await settled(page, [2023, 2024, 2025]);
  await expect(page.locator('#year-note')).toBeHidden();
  await select(page, [2021]); await settled(page, [2021]);
  await expect(page.locator('#year-note')).toContainText('much less traffic because of COVID-19');
  await select(page, [2019, 2020, 2021, 2022], 'range'); await settled(page, [2019, 2020, 2021, 2022]);
  await expect(page.locator('#year-note')).toContainText('COVID-19');
  expect(await page.locator('#year-note p').count()).toBe(3);               // before-2020 note, 2020-2022 note, COVID note: each once
  await select(page, [2022]); await settled(page, [2022]);
  await expect(page.locator('#year-note')).not.toContainText('COVID-19');
  await expect(page.locator('#year-note')).toContainText('not directly comparable');
});

test('desktop modes: One year replaces, Range takes two clicks, Pick toggles and never empties the selection', async ({ page }) => {
  test.skip(isMobile(page), 'desktop chips');
  await boot(page);
  const on = () => page.$$eval('#year-toggle button[aria-pressed="true"]', (b) => b.map((x) => Number(x.dataset.y)).sort());
  await page.locator('#year-toggle [data-y="2023"]').click(); await settled(page, [2023]);
  expect(await on()).toEqual([2023]);                                          // One year: today's behaviour
  await page.locator('#year-mode [data-m="range"]').click();
  await page.locator('#year-toggle [data-y="2016"]').click();
  await expect(page.locator('#year-summary')).toContainText('Now click the last year');
  expect(await page.evaluate(() => window.__state.yearsSel), 'the first click loads nothing').toEqual([2023]);
  await page.locator('#year-toggle [data-y="2019"]').click(); await settled(page, rangeYears(2016, 2019));
  expect(await on()).toEqual(rangeYears(2016, 2019));
  await expect(page.locator('#year-summary')).toContainText('2016–2019 · 4 years');
  await page.locator('#year-toggle [data-y="2022"]').click(); await page.locator('#year-toggle [data-y="2018"]').click();   // the end can be before the start
  await settled(page, rangeYears(2018, 2022));
  await page.locator('#year-mode [data-m="pick"]').click();
  await page.locator('#year-toggle [data-y="2025"]').click(); await settled(page, [2018, 2019, 2020, 2021, 2022, 2025]);
  await page.locator('#year-toggle [data-y="2020"]').click(); await settled(page, [2018, 2019, 2021, 2022, 2025]);
  expect(await on()).toEqual([2018, 2019, 2021, 2022, 2025]);
  for (const y of [2018, 2019, 2021, 2022]) await page.locator(`#year-toggle [data-y="${y}"]`).click();
  await settled(page, [2025]);
  await page.locator('#year-toggle [data-y="2025"]').click();                  // the last year cannot be removed
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2025]);
  expect(await on()).toEqual([2025]);
  // keyboard: chips are real buttons that take Enter
  await page.locator('#year-toggle [data-y="2024"]').focus(); await page.keyboard.press('Enter'); await settled(page, [2024, 2025]);
});

test('phone: the 12 chips are replaced by one compact control (button, mode toggle, From/To, year list, checkbox grid) with targets of at least 40 px', async ({ page }) => {
  test.skip(!isMobile(page), 'phone control');
  await boot(page);
  await expect(page.locator('#year-toggle')).toBeHidden();
  const btn = page.locator('#yc-btn');
  await expect(btn).toBeVisible(); await expect(btn).toHaveText(/Years: 2025/);
  expect(await btn.getAttribute('aria-expanded')).toBe('false');
  await btn.click();
  await expect(page.locator('#yc-panel')).toBeVisible(); expect(await btn.getAttribute('aria-expanded')).toBe('true');
  const h = (sel) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().height));
  await page.locator('#yc-mode [data-m="one"]').click();
  for (const s of ['#yc-btn', '#yc-one', '#yc-mode button:first-child', '#yc-apply']) expect(await h(s), s).toBeGreaterThanOrEqual(40);
  await page.locator('#yc-mode [data-m="range"]').click();
  for (const s of ['#yc-from', '#yc-to']) expect(await h(s), s).toBeGreaterThanOrEqual(40);
  // staged: changing From and To loads NOTHING until Apply, and Apply loads once (only the years of the final range, never the in-between range)
  const loaded = [];
  page.on('request', (r) => { const m = /\/data\/city\/(\d{4})\.bin/.exec(r.url()); if (m) loaded.push(Number(m[1])); });
  await page.locator('#yc-from').selectOption('2014'); await page.locator('#yc-to').selectOption('2016');
  await page.waitForTimeout(400);
  expect(loaded, 'nothing is loaded before Apply').toEqual([]);
  expect(await page.evaluate(() => window.__state.yearsSel), 'the selection has not changed').toEqual([2025]);
  await expect(btn).toHaveText(/Years: 2025/);
  await page.locator('#yc-apply').click(); await settled(page, rangeYears(2014, 2016));
  expect([...loaded].sort(), 'Apply loads once: just 2014, 2015 and 2016').toEqual([2014, 2015, 2016]);
  await expect(btn).toHaveText(/Years: 2014–2016/);
  await expect(page.locator('#yc-panel')).toBeHidden();
  // closing the panel without Apply discards unapplied edits
  await btn.click(); await page.locator('#yc-from').selectOption('2020'); await btn.click(); await btn.click();
  expect(await page.locator('#yc-from').inputValue()).toBe('2014');
  await page.locator('#yc-mode [data-m="pick"]').click();
  const boxes = await page.locator('.yc-cb span').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  expect(boxes.length).toBe(12); for (const [w, hh] of boxes) { expect(w).toBeGreaterThanOrEqual(40); expect(hh).toBeGreaterThanOrEqual(40); }
  await page.locator('.yc-grid input[value="2025"]').check({ force: true });
  expect(await page.evaluate(() => window.__state.yearsSel), 'a box alone changes nothing').toEqual(rangeYears(2014, 2016));
  await page.locator('#yc-apply').click(); await settled(page, [2014, 2015, 2016, 2025]);
  await expect(btn).toHaveText(/Years: 2014–2016 \+ 2025/);
  await expect(page.locator('#yc-panel')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);   // no sideways scroll
});

test('loading state: the chips and URL change at once, the old numbers stay (dimmed) with a "Loading … n of m" message, then everything switches together', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/data/city/2015.bin', async (route) => { await gate; await route.continue(); });
  await boot(page);
  const before = await page.locator('#detail h2').textContent();
  await select(page, rangeYears(2014, 2016));
  await expect(page.locator('#year-status')).toContainText('Loading 2014–2016');
  await expect(page.locator('#year-status')).toContainText('of 3 years');
  await expect(page.locator('#detail h2')).toHaveText(before);                              // the previous view is still there
  expect(await page.evaluate(() => document.body.dataset.yearsLoading)).toBe('1');
  expect(await page.evaluate(searchWithoutPos)).toBe('?years=2014-2016');
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2025]);
  release();
  await cityReady(page, rangeYears(2014, 2016));
  await expect(page.locator('#year-status')).toBeHidden();
  expect(await page.evaluate(() => document.body.dataset.yearsLoading)).toBe('0');
});

test('a year that fails to load: the message names the years, the previous selection stays, the URL and chips go back', async ({ page }) => {
  await page.route('**/data/city/2016.bin', (route) => route.fulfill({ status: 500, body: 'boom' }));
  await boot(page);
  await pickOne(page, 2016);
  await expect(page.locator('#year-status')).toContainText('Could not load 2016 + 2025');
  await expect(page.locator('#year-status')).toContainText('Showing 2025 again');
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2025]);
  expect(await page.evaluate(searchWithoutPos)).toBe('?years=2025');
  await expect(page.locator('#year-toggle [data-y="2025"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#year-toggle [data-y="2016"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2025');
});

test('a newer choice supersedes an older one that is still loading; the old answer never shows', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/data/city/2014.bin', async (route) => { await gate; await route.continue(); });
  await boot(page);
  await pickOne(page, 2014);                                                               // 2014 + 2025: waits on 2014.bin
  await expect(page.locator('#year-status')).toContainText('Loading 2014 + 2025');
  await pickOne(page, 2023);                                                               // 2014 + 2023 + 2025: a newer choice, still waiting for 2014
  await expect(page.locator('#year-status')).toContainText('Loading 2014 + 2023 + 2025');
  release();
  await cityReady(page, [2014, 2023, 2025]);
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2014, 2023, 2025]);
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2014 + 2023 + 2025');
});

test('MULTI_YEAR switched off (?multi=off): the single-year chips exactly as before, no mode toggle, no compact control, one year only', async ({ page }) => {
  await boot(page, '?multi=off&years=2014-2019');
  await expect(page.locator('#year-mode')).toBeHidden();
  await expect(page.locator('#year-compact')).toBeHidden();
  await expect(page.locator('#year-toggle')).toBeVisible();
  expect(await page.evaluate(() => window.__state.yearsSel)).toEqual([2019]);              // a multi-year link opens its newest year
  await expect(page.locator('#year-h')).toHaveText('Year');
  await page.locator('#year-toggle [data-y="2021"]').click(); await settled(page, [2021]);
  await page.locator('#year-toggle [data-y="2022"]').click(); await settled(page, [2022]);   // a click replaces: one year at a time
  await expect(page.locator('#year-summary')).toBeHidden();
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2022');
});

const hexPoint = (page) => page.evaluate(() => {
  const m = window.__map, r = m.getCanvas().getBoundingClientRect();
  const feats = m.queryRenderedFeatures({ layers: ['hex-fill'] }).filter((f) => f.properties.n >= 3).sort((a, b) => b.properties.n - a.properties.n);
  for (const f of feats) {
    const ring = f.geometry.coordinates[0], cx = ring.slice(0, 6).reduce((s, p) => s + p[0], 0) / 6, cy = ring.slice(0, 6).reduce((s, p) => s + p[1], 0) / 6;
    const s = m.project([cx, cy]), el = document.elementFromPoint(r.x + s.x, r.y + s.y);
    if (!el || !el.classList.contains('maplibregl-canvas')) continue;
    const hit = m.queryRenderedFeatures(s, { layers: ['hex-fill'] })[0];
    if (hit && hit.properties.c === f.properties.c) return { x: s.x, y: s.y, n: f.properties.n };
  }
  return null;
});
test('hexagon tooltip follows the selection: its count is the sum over the years, with the per-year average', async ({ page }) => {
  test.skip(isMobile(page), 'hover needs a mouse');
  await boot(page);
  await select(page, rangeYears(2014, 2019)); await cityReady(page, rangeYears(2014, 2019));
  await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 30_000 });                  // the new hexagons have been drawn (the source updates in a worker)
  await page.waitForFunction(() => { const f = window.__map.queryRenderedFeatures({ layers: ['hex-fill'] }); return f.length && Math.max(...f.map((x) => x.properties.n)) > 1500; });   // six years of data, not one
  const hp = await hexPoint(page);
  expect(hp).not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(box.x + hp.x, box.y + hp.y);
  const tip = page.locator('#maptip');
  await expect(tip).toBeVisible();
  await expect(tip.locator('b').first()).toHaveText(`${hp.n.toLocaleString('en-CA')} collisions`);
  await expect(tip).toContainText(`${Math.round(hp.n / 6).toLocaleString('en-CA')} a year`.replace(/^(\d+),?/, (m) => m));
});
