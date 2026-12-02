// Route mode, on the four browser profiles. The two outside services are replaced by recorded answers (tests/fixtures/route), so the normal run never
// calls the public servers (fast, stable, and kind to services that ask for at most one request per second). The live check is in route.live.spec.mjs.
import { test, expect, NEW_LAYOUT, chooseYear } from './fixtures.mjs';
import { readFileSync } from 'node:fs';

const FX = (n) => JSON.parse(readFileSync(new URL(`../fixtures/route/${n}.json`, import.meta.url), 'utf8'));
const cfg = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
const csp = cfg.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const cspHosts = new Set([...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]));
const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;

const EVIL = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.3857, 43.6708] }, properties: { name: '<img src=x onerror="window.__pwned=1">', street: '"><script>window.__pwned=2</script>', city: 'Toronto' } }] };

/** Replace both services with recorded answers; returns counters and switches. */
async function mockServices(page, opt = {}) {
  const st = { routing: [], photon: [], hosts: new Set(), routeMode: opt.routeMode ?? 'ok', photonMode: opt.photonMode ?? 'ok', routeFixture: opt.routeFixture ?? null };
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1') st.hosts.add(u.hostname); });
  await page.route('https://router.project-osrm.org/**', async (route) => {
    const u = new URL(route.request().url());
    st.routing.push({ profile: /\/route\/v1\/driving\//.test(u.pathname) ? 'car' : 'other', path: u.pathname });
    if (st.routeMode === 'down') return route.fulfill({ status: 503, body: 'down' });
    if (st.routeMode === 'busy') return route.fulfill({ status: 429, body: 'slow down' });
    if (st.routeMode === 'noroute') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 'NoRoute', message: 'Impossible route' }) });
    const name = st.routeFixture ?? 'car_yonge';
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FX(name)) });
  });
  await page.route('https://photon.komoot.io/**', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    st.photon.push(q);
    if (st.photonMode === 'down') return route.fulfill({ status: 503, body: 'down' });
    const body = /evil/i.test(q) ? EVIL : /union/i.test(q) ? FX('photon_union') : FX('photon_yonge_bloor');
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  return st;
}
async function boot(page, hash = '#city', search = '') {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/planet\/stub\//.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`/index.html${search}${hash}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  return problems;
}
const openRoute = async (page) => { await (isMobile(page) && !NEW_LAYOUT ? page.locator('#route-link') : page.locator('#route-btn')).click(); await page.waitForFunction(() => document.body.dataset.view === 'route'); };
async function pickByTyping(page, w, text) {
  const box = page.locator(`#rp-${w}`);
  await box.click(); await box.pressSequentially(text, { delay: 30 });
  await expect(page.locator(`#rp-${w}-list li`).first()).toBeVisible();
  await box.press('ArrowDown'); await box.press('Enter');
}
const ready = (page) => page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.slug === 'route');
const pixel = (page, lon, lat) => page.evaluate(([lo, la]) => { const p = window.__map.project([lo, la]), r = window.__map.getContainer().getBoundingClientRect(); return { x: r.x + p.x, y: r.y + p.y }; }, [lon, lat]);
async function clickMap(page, lon, lat) {
  await page.waitForFunction(() => !window.__map.isMoving(), null, { timeout: 15000 });   // a click while the camera is still easing (the route view just opened) is lost or lands elsewhere: the flaky failure seen in full runs (PLAN.md "Before launch" item 7)
  const p = await pixel(page, lon, lat); await page.mouse.click(p.x, p.y);
}

test('route flow: search two places, one route request, the street view machinery works on the route (chart, summary, link, attributions)', async ({ page }) => {
  const st = await mockServices(page); const problems = await boot(page);
  await openRoute(page);
  await expect(page.locator('#route-panel')).toBeVisible();
  await expect(page.locator('#intro-text')).toContainText('Choose a start and an end');
  await pickByTyping(page, 'from', 'Yonge and Bloor');
  expect(st.photon.length).toBe(1);                                       // debounced: one request for the whole word, not one per letter
  expect(st.routing.length).toBe(0);                                      // nothing is requested until both points are set
  await expect(page.locator('#rp-from')).toHaveValue(/Bloor-Yonge/);
  await pickByTyping(page, 'to', 'Union Station');
  await ready(page);
  expect(st.routing.length).toBe(1);
  expect(st.routing[0].profile).toBe('car');
  const d = await page.evaluate(() => ({ n: window.__state.doc.collisions.length, ix: window.__state.doc.intersections.length, hash: location.hash, view: document.body.dataset.view }));
  expect(d.n).toBeGreaterThan(100); expect(d.ix).toBeGreaterThan(10);
  expect(d.hash).toMatch(/^#route\/-?79\.\d+,43\.\d+;-?79\.\d+,43\.\d+\/car$/);
  await expect(page.locator('#summary')).toContainText(`${d.n.toLocaleString('en-CA')} collisions on this route`);
  expect(await page.locator('#chart .hit').count()).toBeGreaterThan(10);
  await expect(page.locator('#rp-status')).toContainText('km');
  await expect(page.locator('.rmarker-from')).toBeVisible(); await expect(page.locator('.rmarker-to')).toBeVisible();
  // attribution of both services, as links that open safely
  const attr = page.locator('.rp-attr a');
  await expect(attr.first()).toBeVisible();
  for (const a of await attr.all()) expect(await a.getAttribute('rel')).toBe('noopener noreferrer');
  await expect(page.locator('.rp-attr')).toContainText('OSRM');
  await expect(page.locator('.rp-attr')).toContainText('Photon');
  await expect(page.locator('.rp-attr')).toContainText('this site stores no addresses or route points');
  expect(problems).toEqual([]);
});

test('route view reuses the filters, the year selector and the 2D/3D bars; none of them asks the routing service again', async ({ page }) => {
  const st = await mockServices(page); await boot(page, '#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await ready(page);
  expect(st.routing.length).toBe(1);
  const all = await page.evaluate(() => window.__state.doc.collisions.length);
  const fatal = await page.evaluate(() => window.__state.doc.collisions.filter((c) => c.sev === 'fatal').length);
  await page.locator('#sev-filter button[data-v="injury"]').click(); await page.locator('#sev-filter button[data-v="ftr"]').click(); await page.locator('#sev-filter button[data-v="pd"]').click();
  await expect(page.locator('#summary')).toContainText(`${fatal.toLocaleString('en-CA')} collisions on this route`);
  await page.locator('#filters-reset').click();
  await expect(page.locator('#summary')).toContainText(`${all.toLocaleString('en-CA')} collisions`);
  await chooseYear(page, 2024);
  await page.waitForFunction(() => window.__state.doc?.year === 2024);
  expect(await page.evaluate(() => window.__state.doc.collisions.length)).not.toBe(all);
  expect(st.routing.length).toBe(1);                                      // same route, other year: no new request
  await chooseYear(page, 2025);
  await page.waitForFunction(() => window.__state.doc?.year === 2025);
  await page.locator('#mode-toggle button[data-v="3d"]').click();
  await page.waitForFunction(() => window.__map.getPitch() > 40);
  await page.locator('#mode-toggle button[data-v="2d"]').click();
  // a bar can be selected and its panel shows the route's name and distances from the start
  await page.evaluate(() => window.__update({ selected: 1 }));
  await expect(page.locator('#detail h2')).toHaveText('Your route');
  await expect(page.locator('#detail .range')).toContainText('from');
  expect(st.routing.length).toBe(1);
});

test('click on the map to set the start and the end; swap and clear', async ({ page }) => {
  const st = await mockServices(page); await boot(page);
  await openRoute(page);
  await expect(page.locator('[data-pick="from"]')).toHaveAttribute('aria-pressed', 'true');     // the first point is expected first
  await clickMap(page, -79.3857, 43.6708);
  await expect(page.locator('#rp-from')).toHaveValue(/Map point 43\.67/);
  await expect(page.locator('[data-pick="to"]')).toHaveAttribute('aria-pressed', 'true');
  expect(st.routing.length).toBe(0);
  await clickMap(page, -79.3765, 43.6447);
  await ready(page);
  expect(st.routing.length).toBe(1);
  const before = await page.evaluate(() => ({ f: window.__state.route.from.lat, t: window.__state.route.to.lat }));
  await page.locator('#rp-swap').click(); await ready(page);
  const after = await page.evaluate(() => ({ f: window.__state.route.from.lat, t: window.__state.route.to.lat }));
  expect(after).toEqual({ f: before.t, t: before.f });
  expect(st.routing.length).toBe(2);                                      // a swapped route is a different request
  await page.locator('#rp-clear').click();
  await expect(page.locator('#rp-from')).toHaveValue(''); await expect(page.locator('#rp-to')).toHaveValue('');
  await expect(page.locator('.rmarker')).toHaveCount(0);
  expect(await page.evaluate(() => window.__state.doc)).toBeNull();
  expect(await page.evaluate(() => location.hash)).toBe('#route');
  await expect(page.locator('#chart .hit')).toHaveCount(0);
});

test('driving only for now: no travel-mode choice is shown, the panel says "car routes", and a link asking for another mode opens as a car route', async ({ page }) => {
  const st = await mockServices(page); await boot(page, '#route/-79.38565,43.67078;-79.3765,43.6447/foot');
  await ready(page);
  await expect(page.locator('#rp-profile')).toBeHidden();
  await expect(page.locator('#rp-help')).toHaveCount(1);
  await expect(page.locator('#route-panel')).toContainText('Car routes');
  await expect(page.locator('#rp-status')).toContainText('by car');
  expect(await page.evaluate(() => window.__state.route.profile)).toBe('car');
  expect(st.routing.map((r) => r.profile)).toEqual(['car']);
  expect(await page.evaluate(() => location.hash)).toMatch(/\/car$/);
  await expect(page.locator('.rp-attr')).toContainText('OSRM');
});

test('a point outside the City of Toronto is refused with a clear message and no request', async ({ page }) => {
  const st = await mockServices(page); await boot(page);
  await openRoute(page);
  await page.evaluate(() => { window.__map.jumpTo({ center: [-79.78, 43.62], zoom: 9.5 }); window.__map.panBy([0, 150], { animate: false }); });   // the point sits above the centre: clear of the phone sheet
  await clickMap(page, -79.78, 43.62);                                    // Mississauga / Oakville side, outside the outline
  await expect(page.locator('#rp-status')).toContainText('outside the City of Toronto');
  expect(await page.evaluate(() => window.__state.route.from)).toBeNull();
  expect(st.routing.length).toBe(0);
});

test('routing failures say what happened and can be retried; the points are kept', async ({ page }) => {
  const st = await mockServices(page, { routeMode: 'down' }); await boot(page, '#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await expect(page.locator('#rp-status [role="alert"], #rp-status .error')).toContainText('not responding');
  await expect(page.locator('#rp-status .linkbtn')).toHaveText('Try again');
  expect(await page.evaluate(() => window.__state.route.from.lat)).toBeCloseTo(43.67078, 4);
  st.routeMode = 'busy'; await page.locator('#rp-status .linkbtn').click();
  await expect(page.locator('#rp-status .error')).toContainText('slow down');
  st.routeMode = 'noroute'; await page.locator('#rp-status .linkbtn').click();
  await expect(page.locator('#rp-status .error')).toContainText('No route was found');
  st.routeMode = 'ok'; await page.locator('#rp-status .linkbtn').click();
  await ready(page);
  await expect(page.locator('#rp-status .error')).toHaveCount(0);
});

test('address search failure: a message under the box, and clicking the map still works', async ({ page }) => {
  const st = await mockServices(page, { photonMode: 'down' }); await boot(page);
  await openRoute(page);
  await page.locator('#rp-from').pressSequentially('Union', { delay: 20 });
  await expect(page.locator('#rp-from-msg')).toContainText('address search');
  await expect(page.locator('#rp-from-msg')).toContainText('click the map');
  await expect(page.locator('[data-pick="from"]')).toHaveAttribute('aria-pressed', 'true');    // still waiting for the start: the map click sets it
  await clickMap(page, -79.3857, 43.6708);
  await expect(page.locator('#rp-from')).toHaveValue(/Map point/);
  expect(st.photon.length).toBeGreaterThan(0);
});

test('hostile place names from the search are shown as text and never run (all text is escaped before it becomes HTML)', async ({ page }) => {
  await mockServices(page); const problems = await boot(page);
  await openRoute(page);
  await page.locator('#rp-from').pressSequentially('evil', { delay: 20 });
  await expect(page.locator('#rp-from-list li').first()).toBeVisible();
  await expect(page.locator('#rp-from-list li').first()).toContainText('<img src=x onerror="window.__pwned=1">');
  await expect(page.locator('#rp-from-list img, #rp-from-list script')).toHaveCount(0);
  await page.locator('#rp-from').press('ArrowDown'); await page.locator('#rp-from').press('Enter');
  await expect(page.locator('#rp-from')).toHaveValue(/onerror/);
  await expect(page.locator('#route-panel img, #route-panel script')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(problems).toEqual([]);
});

test('combobox: keyboard selection, Escape closes the list, ARIA state follows', async ({ page }) => {
  await mockServices(page); await boot(page);
  await openRoute(page);
  const box = page.locator('#rp-from');
  await box.pressSequentially('Yonge', { delay: 20 });
  await expect(box).toHaveAttribute('aria-expanded', 'true');
  await box.press('ArrowDown');
  await expect(box).toHaveAttribute('aria-activedescendant', 'rp-from-o0');
  await expect(page.locator('#rp-from-o0')).toHaveAttribute('aria-selected', 'true');
  await box.press('Escape');
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#rp-from-list')).toBeHidden();
});

test('a route over a 400-series highway: the stretch is dashed on the map, hatched under the chart, listed in the panel, and not counted', async ({ page }) => {
  await mockServices(page, { routeFixture: 'car_401' }); await boot(page, '#route/-79.226,43.777;-79.523,43.727/car');
  await ready(page);
  await expect(page.locator('#rp-status .rp-gap')).toContainText('Collisions are not counted on');
  await expect(page.locator('#rp-status .rp-gap')).toContainText('400-series highway or QEW');
  await expect(page.locator('#rp-status .rp-gap')).toContainText('not “no collisions”');
  expect(await page.locator('#chart rect.gapband').count()).toBe(1);
  const g = await page.evaluate(() => { const s = window.__map.getSource('route-gap-src'); return { n: window.__state.doc.gaps.length, share: window.__state.doc.gap_share, counted: window.__state.doc.collisions.filter((c) => window.__state.doc.gaps.some((x) => c.m >= x.from && c.m <= x.to)).length, layer: window.__map.getLayoutProperty('route-gap', 'visibility'), feats: s?._data?.features?.length }; });
  expect(g.n).toBe(1); expect(g.share).toBeGreaterThan(0.6); expect(g.counted).toBe(0); expect(g.layer).toBe('visible');
  // selecting a bar that overlaps the highway says the count is a lower bound
  const bin = await page.evaluate(() => { const d = window.__state.doc, gp = d.gaps[0]; return Math.floor((gp.from + 500) / window.__state.binM); });
  await page.evaluate((i) => window.__update({ selected: i }), bin);
  await expect(page.locator('#detail .note')).toContainText('has no data');
});

test('a route along the Gardiner Expressway: the elevated stretch is dashed, hatched, listed with its reason, and surface intersections under it are not counted', async ({ page }) => {
  await mockServices(page, { routeFixture: 'car_gardiner' }); await boot(page, '#route/-79.469,43.637;-79.378,43.645/car');
  await ready(page);
  const gap = page.locator('#rp-status .rp-gap');
  await expect(gap).toContainText('elevated road — collisions on streets below not counted');
  await expect(gap).not.toContainText('400-series');
  expect(await page.locator('#chart rect.gapband').count()).toBe(1);
  await expect(page.locator('#chart rect.gapband title')).toContainText('elevated road');
  const g = await page.evaluate(() => { const d = window.__state.doc, el = d.gaps.filter((x) => x.reason === 'elevated'), src = window.__map.getSource('route-gap-src');
    return { n: el.length, len: el[0].to - el[0].from, inside: d.collisions.filter((c) => d.gaps.some((x) => c.m >= x.from && c.m <= x.to)).length, ixInside: d.intersections.filter((i) => d.gaps.some((x) => i.m >= x.from && i.m <= x.to)).length, vis: window.__map.getLayoutProperty('route-gap', 'visibility') }; });
  expect(g.n).toBe(1); expect(g.len).toBeGreaterThan(3400); expect(g.len).toBeLessThan(3800);
  expect(g.inside).toBe(0); expect(g.ixInside).toBe(0); expect(g.vis).toBe('visible');
  const bin = await page.evaluate(() => { const gp = window.__state.doc.gaps[0]; return Math.floor((gp.from + 300) / window.__state.binM); });
  await page.evaluate((i) => window.__update({ selected: i }), bin);
  await expect(page.locator('#detail .note')).toContainText('has no data');
});

test('the route panel carries the same road-user note as the intersection and street panels', async ({ page }) => {
  await mockServices(page); await boot(page, '#city');
  await page.goto('/index.html#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await ready(page);
  await page.locator('#chart-wrap svg [aria-label*="collision"]').first().click({ force: true });      // select a segment: its breakdown (with the road-user rows) fills the panel
  await expect(page.locator('#detail')).toContainText('Each row counts collisions where at least one road user of that type was involved, not the number of vehicles or people, so the rows can add up to more than the total.');
});

test('a shared route link opens the route; points outside Toronto in a link are ignored', async ({ page }) => {
  const st = await mockServices(page); await boot(page, '#city');
  await page.goto('/index.html#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await ready(page);
  expect(st.routing.length).toBeGreaterThan(0);
  await page.goto('/index.html#route/0,0;1,1/car');                    // points outside Toronto in a link: ignored, an empty route view opens
  await page.reload(); await page.waitForFunction(() => document.body.dataset.ready === '1');
  expect(await page.evaluate(() => window.__state.route.from)).toBeNull();
});

test('the route fits in the visible map (header and phone sheet clear)', async ({ page }) => {
  await mockServices(page); await boot(page, '#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await ready(page);
  await page.waitForTimeout(900);                                         // the camera animation
  const b = await page.evaluate(() => { const m = window.__map, p = window.__state.doc.line.map((c) => m.project(c)), el = m.getContainer(); const sheet = document.getElementById('sheet').getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)), y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y)), w: el.clientWidth, h: el.clientHeight, sheetTop: sheet.top - r.top }; });
  expect(b.x0).toBeGreaterThanOrEqual(0); expect(b.y0).toBeGreaterThanOrEqual(0); expect(b.x1).toBeLessThanOrEqual(b.w);
  expect(b.y1).toBeLessThanOrEqual(isMobile(page) ? Math.min(b.h, b.sheetTop) : b.h);
});

test('only the allow-listed hosts are used by route mode, and every host in the CSP is actually used', async ({ page }) => {
  const st = await mockServices(page); await boot(page);
  await openRoute(page);
  await pickByTyping(page, 'from', 'Yonge and Bloor'); await pickByTyping(page, 'to', 'Union Station'); await ready(page);
  const used = [...st.hosts];
  for (const h of used) expect(cspHosts.has(h), `${h} is used but not in the CSP`).toBe(true);
  for (const h of ['router.project-osrm.org', 'photon.komoot.io']) expect(used, `${h} should be in use`).toContain(h);
  expect([...cspHosts].sort()).toEqual([...new Set([...used])].sort());
});

test('route mode switched off (?route=off): no button, no panel, no calls to either service', async ({ page }) => {
  const st = await mockServices(page); await boot(page, '#city', '?route=off');
  await expect(page.locator('#route-btn')).toBeHidden(); await expect(page.locator('#route-link')).toBeHidden();
  await expect(page.locator('#route-panel')).toBeHidden();
  await page.goto('/index.html?route=off#route/-79.38565,43.67078;-79.3765,43.6447/car');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  expect(await page.evaluate(() => document.body.dataset.view)).toBe('city');
  expect(st.routing.length + st.photon.length).toBe(0);
});

test('phone header stays one compact row in the route view; desktop keeps the Route button in the header', async ({ page }) => {
  test.skip(NEW_LAYOUT, 'old header only; nav2.spec.mjs covers the new layout');
  await mockServices(page); await boot(page, '#city');
  if (isMobile(page)) {
    await expect(page.locator('#route-btn')).toBeHidden();
    await expect(page.locator('#route-link')).toBeVisible();
    await openRoute(page);
    const h = await page.locator('#topbar').evaluate((e) => e.getBoundingClientRect().height);
    expect(h).toBeLessThan(70);
    await expect(page.locator('.brand')).toBeHidden(); await expect(page.locator('#corridor-picker')).toBeHidden();
  } else {
    await expect(page.locator('#route-btn')).toBeVisible();
    await expect(page.locator('#route-link')).toBeHidden();
  }
});
