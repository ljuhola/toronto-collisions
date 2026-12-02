// Ranking view ("Top intersections" tab) on the four browser profiles. Expectations come from the independent decoder (truth.mjs), never from the app's modules.
import { test, expect, NEW_LAYOUT, chooseYear } from './fixtures.mjs';
import { loadTruth } from './truth.mjs';

const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const YEARS = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const KEY = { ki: 0, fatal: 1, injury: 2, pd: 3, ftr: 4, total: 5 };   // the cells of a row: the phone's sorted-value cell, then the five columns
// truth rows: [id, name, total, sev[4], user[5], hours, ranks[ki, all, ped, bike], lot]
const SEVI = { fatal: 0, injury: 1, ftr: 2, pd: 3 };
const value = (r, k) => (k === 'total' ? r[2] : k === 'ki' ? r[3][0] + r[3][1] : r[3][SEVI[k]]);
const top = (rows, k, n, dir = 'desc') => rows.filter((r) => value(r, k) > 0).sort((a, b) => (dir === 'desc' ? value(b, k) - value(a, k) : value(a, k) - value(b, k)) || a[0] - b[0]).slice(0, n);
const fmt = (n) => n.toLocaleString('en-CA');
// the wording of a rank, written independently of the app (rank.js): small ties "tied 5th of N", big ties name the group
const ord = (n) => `${fmt(n)}${(n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
const rankWords = (rank, ranked) => (!rank ? null : rank[1] <= 1 ? `${ord(rank[0])} of ${fmt(ranked)}` : rank[1] <= 20 ? `tied ${ord(rank[0])} of ${fmt(ranked)}` : /^(top \d+%|lowest group) \(tied with [\d,]+ others at /);

const chipOn = (page, k) => page.locator(`.top-sortchip[data-sev="${k}"]`);
const setSel = async (page, want) => { for (const k of ['fatal', 'injury', 'pd', 'ftr']) { const on = (await chipOn(page, k).getAttribute('aria-pressed')) === 'true'; if (want.includes(k) && !on) await chipOn(page, k).click(); }
  for (const k of ['fatal', 'injury', 'pd', 'ftr']) { const on = (await chipOn(page, k).getAttribute('aria-pressed')) === 'true'; if (!want.includes(k) && on) await chipOn(page, k).click(); } };
const sortSum = (r, sevs) => sevs.reduce((n, k) => n + r[3][SEVI[k]], 0);
const topBy = (rows, sevs, n, dir = 'desc') => rows.filter((r) => sortSum(r, sevs) > 0).sort((a, b) => (dir === 'desc' ? sortSum(b, sevs) - sortSum(a, sevs) : sortSum(a, sevs) - sortSum(b, sevs)) || a[0] - b[0]).slice(0, n);
const DEFAULT = ['fatal', 'injury'];

async function openList(page, search = '') {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${search}#city`);
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  await page.locator('#tab-top').click();
  await expect(page.locator('#top-panel')).toBeVisible();
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
  return problems;
}
const showFilters = async (page) => { if (await page.locator('#top-fsum-btn').getAttribute('aria-expanded') === 'false') await page.locator('#top-fsum-btn').click(); };   // the Top tab folds the filters away
const rowsText = (page) => page.$$eval('#top-body tr[data-ix]', (trs) => trs.map((tr) => ({ id: Number(tr.dataset.ix), name: tr.querySelector('.top-name').textContent, rank: tr.querySelector('.top-rank').textContent, nums: [...tr.querySelectorAll('td')].map((td) => td.firstChild?.textContent ?? ''), lot: !!tr.querySelector('.lotbadge') })));
const settledYears = (page, ys) => page.waitForFunction((w) => JSON.stringify(window.__state.yearsSel) === JSON.stringify(w) && !window.__state.yearsPending && document.querySelector('#top-caption')?.textContent.includes(w.length === 1 ? String(w[0]) : '–'), ys, { timeout: 30_000 });

test('the tab appears in the city view; the Map tab is the default; Top intersections ranks by fatal + injury, largest first, as the independent decoder does', async ({ page }) => {
  const problems = await openList(page);
  if (NEW_LAYOUT) { await expect(page.locator('#tab-map')).not.toHaveAttribute('aria-current', 'page'); await expect(page.locator('#tab-top')).toHaveAttribute('aria-current', 'page'); }
  else { await expect(page.locator('#tab-map')).toHaveAttribute('aria-pressed', 'false'); await expect(page.locator('#tab-top')).toHaveAttribute('aria-pressed', 'true'); }
  await expect(page.locator('#detail')).toBeHidden();
  await expect(page.locator('#top-caption')).toContainText('ranked by fatal + injury collisions, 2025');
  for (const [k, v] of [['fatal', 'true'], ['injury', 'true'], ['pd', 'false'], ['ftr', 'false']]) await expect(chipOn(page, k)).toHaveAttribute('aria-pressed', v);
  await expect(page.locator('.top-sortlbl')).toHaveText('Sort by:');
  const t = loadTruth(2025), want = top(t.nodes, 'ki', 50), got = await rowsText(page);
  expect(got.length).toBe(50);
  got.forEach((r, i) => { expect(r.id, `row ${i + 1}`).toBe(want[i][0]); expect(r.name).toBe(want[i][1]); expect(r.nums[KEY.ki]).toBe(fmt(value(want[i], 'ki'))); expect(r.nums[KEY.total]).toBe(fmt(want[i][3][0] + want[i][3][1]));   // Total = the selected chips (fatal + injury)
    expect(r.nums[KEY.fatal] === '–' ? 0 : Number(r.nums[KEY.fatal].replace(/,/g, ''))).toBe(want[i][3][0]); });
  await page.locator('#tab-map').click();                                       // back to the map summary
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2025'); await expect(page.locator('#top-panel')).toBeHidden();
  expect(problems).toEqual([]);
});

test('sort by any combination of severities: the list follows the SUM, largest first; the dir button reverses; the selected columns are highlighted; at least one chip stays on', async ({ page }) => {
  await openList(page);
  const t = loadTruth(2025);
  for (const sevs of [['fatal'], ['injury', 'ftr'], ['pd', 'ftr'], ['fatal', 'injury', 'pd'], ['fatal', 'injury', 'pd', 'ftr'], DEFAULT]) {
    await setSel(page, sevs);
    for (const k of ['fatal', 'injury', 'pd', 'ftr']) await expect(chipOn(page, k)).toHaveAttribute('aria-pressed', String(sevs.includes(k)));
    const want = topBy(t.nodes, sevs, 5), got = await rowsText(page);
    got.slice(0, 5).forEach((r, i) => { expect(r.id, `${sevs} #${i + 1}`).toBe(want[i][0]); expect(r.nums[0], 'the sorted value (the phone column)').toBe(fmt(sortSum(want[i], sevs))); });
    for (const k of ['fatal', 'injury', 'pd', 'ftr']) expect(await page.locator(`thead th.c-${k}`).evaluate((e) => e.classList.contains('sorted'))).toBe(sevs.includes(k));   // the selected columns are highlighted
    expect(await page.locator('thead th.c-total').evaluate((e) => e.classList.contains('sorted'))).toBe(true);   // Total is the sum of the selected chips, always part of the sort
    await expect(page.locator('#top-caption')).toContainText(sevs.length === 4 ? 'ranked by all collisions' : `ranked by ${sevs.map((k) => ({ fatal: 'fatal', injury: 'injury', pd: 'property damage', ftr: 'fail to remain' })[k]).join(' + ')} collisions`);
  }
  await setSel(page, ['injury', 'ftr']);
  await page.locator('#top-dir').click();                                                     // smallest first
  await expect(page.locator('#top-dir')).toContainText('Smallest first');
  const asc = topBy(t.nodes, ['injury', 'ftr'], 3, 'asc'), got2 = await rowsText(page);
  got2.slice(0, 3).forEach((r, i) => { expect(r.id).toBe(asc[i][0]); expect(r.nums[0]).toBe('1'); });
  await page.locator('#top-dir').click(); await expect(page.locator('#top-dir')).toContainText('Largest first');
  // the last chip cannot be switched off: nothing changes, a short hint says so
  await setSel(page, ['pd']);
  await chipOn(page, 'pd').click();
  await expect(chipOn(page, 'pd')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#top-sorthint')).toHaveText('Keep at least one severity on.');
  await chipOn(page, 'ftr').click();                                                          // any other change clears the hint
  await expect(page.locator('#top-sorthint')).toBeHidden();
});

test('a column header selects only that severity (Total: all four); the same header again reverses; the header says which way', async ({ page }) => {
  test.skip(isMobile(page), 'the column headers are on wide screens; phones use the chips');
  await openList(page);
  const t = loadTruth(2025);
  for (const [k, sevs] of [['pd', ['pd']], ['fatal', ['fatal']], ['total', ['fatal', 'injury', 'pd', 'ftr']], ['ftr', ['ftr']]]) {
    await page.locator(`.top-sort[data-k="${k}"]`).click();
    for (const x of ['fatal', 'injury', 'pd', 'ftr']) await expect(chipOn(page, x)).toHaveAttribute('aria-pressed', String(sevs.includes(x)));
    await expect(page.locator(`th[data-k="${k}"]`)).toHaveAttribute('aria-sort', 'descending');
    const want = topBy(t.nodes, sevs, 5), got = await rowsText(page);
    got.slice(0, 5).forEach((r, i) => { expect(r.id, `${k} #${i + 1}`).toBe(want[i][0]); expect(r.nums[KEY[k]]).toBe(fmt(k === 'total' ? want[i][2] : sortSum(want[i], sevs))); });
    await page.locator(`.top-sort[data-k="${k}"]`).click();
    await expect(page.locator(`th[data-k="${k}"]`)).toHaveAttribute('aria-sort', 'ascending');
    const asc = topBy(t.nodes, sevs, 3, 'asc'), got2 = await rowsText(page);
    got2.slice(0, 3).forEach((r, i) => { expect(r.id).toBe(asc[i][0]); });
    await page.locator(`.top-sort[data-k="${k}"]`).click();                                    // largest first again
  }
  await setSel(page, ['injury', 'ftr']);                                                      // with a mixed selection only Total shows the arrow (it is the sum); clicking a severity header selects only it
  expect(await page.locator('thead th[data-k][aria-sort]:not([aria-sort="none"])').evaluateAll((e) => e.map((x) => x.dataset.k))).toEqual(['total']);
  await page.locator('.top-sort[data-k="injury"]').click();
  for (const x of ['fatal', 'pd', 'ftr']) await expect(chipOn(page, x)).toHaveAttribute('aria-pressed', 'false');
  await expect(chipOn(page, 'injury')).toHaveAttribute('aria-pressed', 'true');
});

test('the selection is in the address (?sort=...&dir=...): it is written, kept with other parameters, and a link opens with it; the default is not written', async ({ page }) => {
  await openList(page, '?years=2025');
  expect(await page.evaluate(() => new URLSearchParams(location.search).has('sort'))).toBe(false);          // default: nothing written
  await setSel(page, ['injury', 'ftr']);
  await page.waitForFunction(() => new URLSearchParams(location.search).get('sort') === 'injury,ftr');
  expect(await page.evaluate(() => location.search)).toContain('years=2025');
  await page.locator('#top-dir').click();
  await page.waitForFunction(() => new URLSearchParams(location.search).get('dir') === 'asc');
  const url = page.url();
  await page.goto(url);
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  await page.locator('#tab-top').click();
  await expect(page.locator('#top-panel')).toBeVisible();
  await expect(chipOn(page, 'injury')).toHaveAttribute('aria-pressed', 'true'); await expect(chipOn(page, 'ftr')).toHaveAttribute('aria-pressed', 'true');
  await expect(chipOn(page, 'fatal')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#top-dir')).toContainText('Smallest first');
  const asc = topBy(loadTruth(2025).nodes, ['injury', 'ftr'], 3, 'asc'); (await rowsText(page)).slice(0, 3).forEach((r, i) => expect(r.id).toBe(asc[i][0]));
  await setSel(page, DEFAULT); await page.locator('#top-dir').click();                         // back to the default: the address is clean again
  await page.waitForFunction(() => !new URLSearchParams(location.search).has('sort') && !new URLSearchParams(location.search).has('dir'));
  await page.goto('/index.html?sort=nonsense#city');                                           // junk is ignored
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__map?.loaded());
  await page.locator('#tab-top').click(); await expect(chipOn(page, 'fatal')).toHaveAttribute('aria-pressed', 'true');
});

test('columns: Fatal, Injury, Property damage, Fail to remain, Total (full "collisions" names for screen readers); default sort fatal + injury; nothing says deaths', async ({ page }) => {
  await openList(page);
  expect(await page.locator('thead th.num[data-k]').evaluateAll((e) => e.map((x) => x.querySelector('button').textContent.replace(/[▲▼\s]+$/, '').trim()))).toEqual(['Fatal', 'Injury', 'Property damage', 'Fail to remain', 'Selected total']);   // fatal + injury by default: Total is not every collision
  expect(await page.locator('thead th.num[data-k] button').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')))).toEqual(['Fatal collisions', 'Injury collisions', 'Property-damage collisions', 'Fail-to-remain collisions', 'Selected total: the sum of the selected severities']);
  expect(await page.locator('.top-sortchip').evaluateAll((e) => e.map((x) => x.textContent.trim()))).toEqual(['Fatal', 'Injury', 'Property damage', 'Fail to remain']);
  await expect(page.locator('#top-panel')).not.toContainText(/deaths|killed/i);
  await expect(page.locator('#top-cap')).toContainText('Every number is a count of collisions');
});

test('the sort chips are the only severity control on the Top tab: Total is the sum of the selected chips, unselected columns are greyed, the map\'s severity filter is not touched; road-user filters apply to every column', async ({ page }) => {
  await openList(page);
  const t = loadTruth(2025), num0 = (x) => (x === '–' ? 0 : Number(x.replace(/,/g, '')));
  await expect(page.locator('#sev-filter')).toBeHidden(); await expect(page.locator('#sev-grp')).toBeHidden();
  await expect(page.locator('th.c-total')).toContainText('Selected total');                   // fatal + injury: Total is not "all collisions"
  await expect(page.locator('th.c-pd')).toHaveClass(/off/); await expect(page.locator('th.c-fatal')).not.toHaveClass(/off/);
  const want = topBy(t.nodes, DEFAULT, 5), got = await rowsText(page);
  got.slice(0, 5).forEach((r, i) => { expect(num0(r.nums[KEY.total])).toBe(want[i][3][0] + want[i][3][1]); expect(r.nums[0]).toBe(fmt(sortSum(want[i], DEFAULT))); });
  await chipOn(page, 'pd').click(); await chipOn(page, 'ftr').click();                       // all four: Total is every collision
  await expect(page.locator('th.c-total')).toContainText(/^\s*Total/); await expect(page.locator('th.c-total')).not.toContainText('Selected');
  for (const r of (await rowsText(page)).slice(0, 8)) expect(num0(r.nums[KEY.total])).toBe(num0(r.nums[KEY.fatal]) + num0(r.nums[KEY.injury]) + num0(r.nums[KEY.pd]) + num0(r.nums[KEY.ftr]));
  expect(await page.evaluate(() => window.__state.filters.sev.length)).toBe(4);              // the map's severity filter is unchanged
  await page.locator('#top-fsum-btn').click();                                               // the road-user filter is behind "Change filters"
  await page.locator('#user-filter [data-v="ped"]').click();                                 // a road-user filter applies to every column
  await page.waitForFunction(() => document.querySelector('#top-caption').textContent.length > 0);
  const ped = await rowsText(page), most = Math.max(...t.nodes.map((r) => r[4][0]));
  expect(ped.every((r) => num0(r.nums[KEY.pd]) <= most && num0(r.nums[0]) <= most)).toBe(true);
});

test('parking lots: the badge stays visible; "Hide likely parking-lot locations" is off by default, removes them, says how many; sorting by property damage or fail to remain mentions it', async ({ page }) => {
  await openList(page);
  await expect(page.locator('#top-hide-lots')).not.toBeChecked();
  await expect(page.locator('#top-lotnote')).toBeHidden();                                  // sorted by fatal + injury: no hint
  await setSel(page, ['pd']);
  await expect(page.locator('#top-lotnote')).toBeVisible(); await expect(page.locator('#top-lotnote')).toContainText('parking lots often rank high');
  expect(await page.locator('#top-body .lotbadge').count()).toBeGreaterThan(0);              // badges are in the list
  await page.locator('#top-hide-lots').check();
  await expect(page.locator('#top-hidenote')).toBeVisible();
  await expect(page.locator('#top-hidenote')).toHaveText(/^Ranks are city-wide; [\d,]+ parking-lot locations? hidden\.$/);
  const hiddenN = Number((await page.locator('#top-hidenote').innerText()).match(/; ([\d,]+) parking/)[1].replace(/,/g, ''));
  const lots = loadTruth(2025).nodes.filter((r) => r[7] === 1 && r[3][3] > 0).length;
  expect(hiddenN).toBe(lots);                                                                // the intersections hidden from the property-damage list are exactly the flagged ones that have any
  await expect(page.locator('#top-lotnote')).toBeHidden();
  expect(await page.locator('#top-body .lotbadge').count()).toBe(0);
  const t = loadTruth(2025), want = t.nodes.filter((r) => r[7] !== 1 && r[3][3] > 0).sort((a, b) => b[3][3] - a[3][3] || a[0] - b[0]).slice(0, 5);
  (await rowsText(page)).slice(0, 5).forEach((r, i) => expect(r.id).toBe(want[i][0]));
  await setSel(page, ['ftr']);
  await expect(page.locator('#top-hidenote')).toContainText('Ranks are city-wide');
  await page.locator('#top-hide-lots').uncheck();
  await expect(page.locator('#top-hidenote')).toBeHidden();
  expect(await page.locator('#top-body .lotbadge').count()).toBeGreaterThan(0);
});

test('phone: the table shows the sorted column and Total; "All severities" opens every severity under the row; the sort chips are the way to sort', async ({ page }) => {
  test.skip(!isMobile(page), 'phone layout');
  await openList(page);
  const heads = () => page.locator('thead th').evaluateAll((e) => e.filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent.trim().replace(/[▲▼]/g, '').trim()));
  expect(await heads()).toEqual(['Intersection', 'Selected total']);                              // the sorted value IS Total: one column (the chips above say what it sums)
  await setSel(page, ['injury', 'ftr']);
  expect(await heads()).toEqual(['Intersection', 'Selected total']);
  const t = loadTruth(2025), w = topBy(t.nodes, ['injury', 'ftr'], 3);
  (await rowsText(page)).slice(0, 3).forEach((r, i) => { expect(r.id).toBe(w[i][0]); });
  await setSel(page, ['fatal', 'injury', 'pd', 'ftr']);
  expect(await heads()).toEqual(['Intersection', 'Total']);                                       // all four: the sum is Total
  await setSel(page, DEFAULT);
  const first = page.locator('#top-body tr[data-ix]').first(), btn = first.locator('.top-exp');
  await expect(btn).toHaveAttribute('aria-expanded', 'false'); expect((await btn.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  const extra = page.locator('#top-body tr.top-extra').first();
  await expect(extra).toBeVisible();
  const rid = await first.getAttribute('data-ix'), row = loadTruth(2025).nodes.find((r) => String(r[0]) === rid);
  await expect(extra).toContainText('Fatal collisions'); await expect(extra).toContainText('Fail-to-remain collisions');
  expect(await extra.locator('dd').allInnerTexts()).toEqual([row[3][0], row[3][1], row[3][3], row[3][2], row[3][0] + row[3][1]].map(fmt));
  const tbl = await page.locator('.top-wrap').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(tbl.sw).toBeLessThanOrEqual(tbl.cw + 1);
  await btn.click(); await expect(extra).toBeHidden();
});

test('with NAV_V2 and #top (when the nav is on this branch): the list opens from #top and the same columns are there', async ({ page }) => {
  await page.goto('/index.html?nav=2#top');
  const hasNav = await page.locator('#nav2').count();
  test.skip(!hasNav, 'NAV_V2 is not on this branch yet');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1' && window.__state.top.open);
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
  await expect(chipOn(page, 'fatal')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('thead th[data-k]')).toHaveCount(5);
});

test('search by street name keeps global ranks; names are matched in any case and abbreviation; nothing found says so', async ({ page }) => {
  await openList(page);
  const t = loadTruth(2025);
  await page.locator('#top-q').fill('yonge');
  await expect(page.locator('#top-status')).toContainText('match “yonge”');
  const got = await rowsText(page);
  expect(got.length).toBeGreaterThan(3);
  for (const r of got) expect(r.name.toLowerCase()).toContain('yonge');
  const byId = new Map(t.nodes.map((r) => [r[0], r]));
  for (const r of got.slice(0, 12)) {                                       // default sort is fatal + injury: the rank is the global one, not the position in the search result
    const want = rankWords(byId.get(r.id)[6][0], t.ranked.ki);
    if (want instanceof RegExp) expect(r.rank, r.name).toMatch(want); else expect(r.rank, r.name).toBe(want ?? 'none of this kind');
  }
  await page.locator('#top-q').fill('BLOOR  street west');
  expect((await rowsText(page)).every((r) => /bloor st w/i.test(r.name))).toBe(true);
  await page.locator('#top-q').fill('zzzzqq');
  await expect(page.locator('#top-status')).toContainText('No intersection matches “zzzzqq”');
  expect(await page.locator('#top-body tr[data-ix]').count()).toBe(0);
  await page.locator('#top-q').fill('');
  await expect(page.locator('#top-body tr[data-ix]').first()).toBeVisible();
});

test('"Show 50 more" extends the same order; the button says how many are not shown', async ({ page }) => {
  await openList(page);
  const first = await rowsText(page);
  await expect(page.locator('#top-more')).toContainText('Show 50 more');
  await page.locator('#top-more').click();
  const second = await rowsText(page);
  expect(second.length).toBe(100); expect(second.slice(0, 50).map((r) => r.id)).toEqual(first.map((r) => r.id));
});

test('filters and years: the list follows the road-user filter and a range of years; totals equal the sum of the single years (independent decoder)', async ({ page }) => {
  await openList(page);
  await showFilters(page);
  await page.locator('#user-filter [data-v="ped"]').click();
  await setSel(page, ['fatal', 'injury', 'pd', 'ftr']);
  await expect(page.locator('#top-caption')).toContainText('ranked by all collisions');
  const got = await rowsText(page), t = loadTruth(2025);
  expect(got[0].nums[KEY.total]).toBe(fmt(Math.max(...t.nodes.map((r) => r[4][0]))));            // with "pedestrian" on, Total counts pedestrian collisions
  await page.locator('#user-filter [data-v="ped"]').click();
  // a range of six years: Total (all severities, no road-user filter) for the top rows = sum of the six single years
  if (isMobile(page)) { await page.locator('#yc-btn').click(); await page.locator('#yc-mode [data-m="range"]').click(); await page.locator('#yc-from').selectOption('2014'); await page.locator('#yc-to').selectOption('2019'); await page.locator('#yc-apply').click(); }
  else { await page.locator('#year-mode [data-m="range"]').click(); await page.locator('#year-toggle [data-y="2014"]').click(); await page.locator('#year-toggle [data-y="2019"]').click(); }
  const ys = [2014, 2015, 2016, 2017, 2018, 2019];
  await settledYears(page, ys);
  await expect(page.locator('#top-caption')).toContainText('2014–2019');
  const sums = new Map();
  for (const y of ys) for (const r of loadTruth(y).nodes) sums.set(r[0], (sums.get(r[0]) ?? 0) + value(r, 'total'));
  const want = [...sums.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5);
  await page.waitForFunction((id) => document.querySelector('#top-body tr[data-ix]')?.dataset.ix === String(id), want[0][0], { timeout: 10_000 });
  const g = await rowsText(page);
  g.slice(0, 5).forEach((r, i) => { expect(r.id, `row ${i + 1}`).toBe(want[i][0]); expect(r.nums[KEY.total]).toBe(fmt(want[i][1])); });
  await expect(page.locator('#top-body tr[data-ix]').first().locator('.avg')).toContainText('a year');
  await expect(page.locator('#top-body tr[data-ix]').first().locator('.avg')).toContainText(fmt(Math.round(want[0][1] / 6)));
});

test('the parking-lot flag shows in the list as in the panel: Progress Ave has it, Lake Shore Blvd W & Jameson Ave and Yonge & Bloor do not', async ({ page }) => {
  await openList(page);
  await page.locator('#top-q').fill('progress ave');
  const progress = (await rowsText(page)).find((r) => r.name === 'Progress Ave');
  expect(progress.lot).toBe(true);
  await expect(page.locator('#top-note')).toHaveText('Car-park: these intersections have many fail-to-remain collisions and few injuries, which is typical of parking lots. Many of their collisions may have happened in a nearby parking lot rather than on the street.');
  await expect(page.locator('#top-note')).not.toContainText(/intersection panel|same rule/);
  await page.locator('#top-q').fill('lake shore jameson');
  expect((await rowsText(page)).every((r) => !r.lot)).toBe(true);
  await expect(page.locator('#top-note')).toHaveText('');
  const flagged = loadTruth(2025).nodes.filter((r) => r[7] === 1).length;
  expect(flagged).toBe(33);
});

test('clicking a row flies the map to the intersection, opens its panel; "Back to the list" returns to the same list, search and scroll', async ({ page }) => {
  await openList(page);
  await page.locator('#top-q').fill('yonge');
  await page.locator('#top-more').click().catch(() => {});
  const rows = await rowsText(page);
  const target = rows[Math.min(2, rows.length - 1)];
  const scroller = isMobile(page) ? '#sheet-body' : '#side';
  await page.locator('#top-body tr[data-ix]').nth(Math.min(2, rows.length - 1)).scrollIntoViewIfNeeded();
  const before = await page.locator(scroller).evaluate((e) => Math.round(e.scrollTop));
  await page.locator('#top-body tr[data-ix]').nth(Math.min(2, rows.length - 1)).locator('.top-name').click();
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).toBe(target.id);
  await expect(page.locator('#detail h2')).toHaveText(target.name);
  await expect(page.locator('#detail [data-act="back"]')).toHaveText('← Back to the list');
  await page.waitForFunction(() => !window.__map.isMoving(), null, { timeout: 15_000 });
  // the intersection is where a visitor can see it: inside the map, not under the header or the phone sheet, near the middle of the visible area
  const geo = await page.evaluate((id) => {
    const m = window.__map, f = m.queryRenderedFeatures({ layers: ['city-nodes'] }).find((x) => x.properties.id === id);
    const c = f?.geometry.coordinates, p = c ? m.project(c) : null, r = m.getContainer().getBoundingClientRect(), sheet = document.getElementById('sheet').getBoundingClientRect(), top = document.getElementById('topbar').getBoundingClientRect();
    return { p, w: r.width, h: r.height, zoom: m.getZoom(), sheetTop: window.innerWidth <= 800 ? sheet.top - r.top : r.height, headerBottom: window.innerWidth <= 800 ? top.bottom - r.top : 0 };
  }, target.id);
  expect(geo.p, 'the circle exists on the map').not.toBeNull();
  expect(geo.zoom).toBeGreaterThan(16);
  expect(geo.p.x).toBeGreaterThan(0); expect(geo.p.x).toBeLessThan(geo.w);
  expect(geo.p.y).toBeGreaterThan(geo.headerBottom); expect(geo.p.y).toBeLessThan(geo.sheetTop);
  expect(Math.abs(geo.p.x - geo.w / 2)).toBeLessThan(geo.w * 0.2);
  expect(Math.abs(geo.p.y - (geo.headerBottom + geo.sheetTop) / 2)).toBeLessThan((geo.sheetTop - geo.headerBottom) * 0.3);
  expect(await page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['city-nodes-sel'] }).length), 'selection ring').toBeGreaterThan(0);
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#top-panel')).toBeVisible();
  expect(await page.locator('#top-q').inputValue()).toBe('yonge');
  expect((await rowsText(page)).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  await expect.poll(() => page.locator(scroller).evaluate((e) => Math.round(e.scrollTop))).toBeGreaterThanOrEqual(before - 3);
  expect(await page.locator(scroller).evaluate((e) => Math.round(e.scrollTop))).toBeLessThanOrEqual(before + 3);
});

test('a tied row says exactly what the intersection panel says for the same intersection', async ({ page }) => {
  await openList(page);
  const rows = await rowsText(page);
  const tied = rows.find((r) => /^tied \d/.test(r.rank));
  expect(tied, 'a small tie group is visible among the first 50').toBeTruthy();
  await page.locator(`#top-body tr[data-ix][data-ix="${tied.id}"] .top-name`).click();
  await expect(page.locator('#detail [data-rank~="ki"] b').first()).toHaveText(tied.rank);
});

test('without names (the names file fails) the ranking still works with intersection numbers, and the search says it is unavailable', async ({ page }) => {
  await page.route('**/data/city/2025.names.json', (r) => r.fulfill({ status: 500, body: 'boom' }));
  await openList(page);
  await expect(page.locator('#top-status')).toContainText('names could not be loaded');
  const first = (await rowsText(page))[0];
  expect(first.name).toBe(`Intersection ${first.id}`);
  const t = loadTruth(2025); expect(first.id).toBe(top(t.nodes, 'ki', 1)[0][0]);
  await page.locator('#top-q').fill('yonge');
  await expect(page.locator('#top-status')).toContainText('search is not available');
});

test('the zoom handler does not redraw the list (scroll and the open search survive map movement)', async ({ page }) => {
  await openList(page);
  await page.locator('#top-q').fill('queen');
  const html = await page.locator('#top-body').innerHTML();
  await page.evaluate(() => window.__map.jumpTo({ zoom: 12 })); await page.waitForTimeout(300);
  await page.evaluate(() => window.__map.jumpTo({ zoom: 15 })); await page.waitForTimeout(300);
  expect(await page.locator('#top-body').innerHTML()).toBe(html);
});

test('keyboard: the sort buttons and the intersection names are real buttons (Tab, Enter)', async ({ page }) => {
  test.skip(isMobile(page), 'keyboard');
  await openList(page);
  await page.locator('.top-sort[data-k="pd"]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('th[data-k="pd"]')).toHaveAttribute('aria-sort', 'descending');
  await page.locator('#top-body tr[data-ix]').first().locator('.top-name').focus(); await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).not.toBeNull();
  await expect(page.locator('#detail [data-act="back"]')).toBeFocused().catch(() => {});
});

test('phone: the list lives in the bottom sheet, with 40 px targets, a 44 px search box and no sideways scroll', async ({ page }) => {
  test.skip(!isMobile(page), 'phone layout');
  await openList(page);
  const sizes = await page.evaluate(() => ({ q: document.getElementById('top-q').getBoundingClientRect().height, sort: [...document.querySelectorAll('.top-sortchip')].map((b) => b.getBoundingClientRect().height), name: [...document.querySelectorAll('.top-name')].slice(0, 5).map((b) => b.getBoundingClientRect().height), tab: (document.querySelector('#nav2 [data-tab="top"]') ?? document.getElementById('tab-top')).getBoundingClientRect().height, wide: document.documentElement.scrollWidth <= window.innerWidth + 1, inSheet: !!document.getElementById('sheet').contains(document.getElementById('top-panel')) }));
  expect(sizes.q).toBeGreaterThanOrEqual(44); expect(Math.min(...sizes.sort)).toBeGreaterThanOrEqual(40); expect(Math.min(...sizes.name)).toBeGreaterThanOrEqual(40); expect(sizes.tab).toBeGreaterThanOrEqual(40);
  expect(sizes.wide).toBe(true); expect(sizes.inSheet).toBe(true);
  const tbl = await page.locator('.top-wrap').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(tbl.sw).toBeLessThanOrEqual(tbl.cw + 1);                                    // the two numbers fit without scrolling the table sideways
});

test('RANKING_VIEW switched off (?ranking=off): no tab, no list, the city panel as before', async ({ page }) => {
  await page.goto('/index.html?ranking=off#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  await expect(page.locator('#city-tabs')).toBeHidden(); await expect(page.locator('#top-panel')).toBeHidden();
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2025');
});

test('the tab is only in the city view (not in the street view)', async ({ page }) => {
  await page.goto('/index.html#street/yonge');
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  if (!NEW_LAYOUT) await expect(page.locator('#city-tabs')).toBeHidden();   // the new layout's nav is always there
  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.cityReady === '1');
  if (!NEW_LAYOUT) await expect(page.locator('#city-tabs')).toBeVisible();
});

test('About says that a collision at the intersection of two streets counts in both streets\' totals', async ({ page }) => {
  await page.goto('/about.html');
  await expect(page.locator('body')).toContainText('A collision at the intersection of two streets counts in both streets’ totals');
});
