import { test, expect, NEW_LAYOUT, chooseYear, showFilters } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
import { loadTruth } from './truth.mjs';

const cfg = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
const csp = cfg.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const allowedHosts = new Set([...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]));

async function open(page) {
  const hosts = new Set(), problems = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1') hosts.add(u.hostname); });
  page.on('console', (m) => { if (/Content Security Policy|Refused to|violates/i.test(m.text())) problems.push(m.text()); if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/index.html#street/yonge');          // the landing page is the city map; most tests exercise the corridor view directly
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 30_000 });
  return { hosts, problems };
}
const NAMES = { yonge: 'Yonge Street', bloor: 'Bloor Street', queen: 'Queen Street' };
async function pickCorridor(page, slug) {
  const box = page.locator('#corridor-search');
  await box.fill(NAMES[slug] ?? slug);   // type the name: the app switches on an exact match
}
// Screen point on the first glyphs of the n-th rotated cross-street label. Clicking the centre of the label's bounding box is wrong
// for 70-degree text (in WebKit it lands on the neighbouring label), and a real user clicks the glyphs.
const labelPoint = async (page, n) => { await page.locator('#chart g.xl').nth(n).scrollIntoViewIfNeeded(); return page.evaluate((i) => {
  const t = document.querySelectorAll('#chart g.xl text')[i];
  const a = t.getStartPositionOfChar(0), b = t.getEndPositionOfChar(Math.min(1, t.getNumberOfChars() - 1));
  const p = new DOMPoint((a.x + b.x) / 2, (a.y + b.y) / 2 - 3).matrixTransform(t.getScreenCTM());
  return { x: p.x, y: p.y, full: t.closest('g.xl').dataset.full, ix: Number(t.closest('g.xl').dataset.ix) };
}, n); };
const isMobile = (page) => (page.viewportSize()?.width ?? 1000) <= 800;
const binsOf = (page) => page.locator('#chart .hit');

// The one test that must see the REAL basemap network (a host is only added to the CSP after it is seen in real traffic). It retries once: a transient failure of the public
// tile server must not block a deploy, but two failures in a row will.
test.describe('real network', () => {
  test.use({ realBasemap: true });
  test.describe.configure({ retries: 1 });
test('loads, enforces CSP, and only talks to allow-listed hosts', async ({ page }) => {
  const { hosts, problems } = await open(page);
  await expect(page.locator('#title-extent')).toContainText('Yonge Street');
  await expect(page.locator('#footer')).toContainText('15.7%');
  await expect(page.locator('#footer')).toContainText('located at an intersection');
  await expect(page.locator('#footer')).toContainText('QEW');
  expect(problems, problems.join('\n')).toEqual([]);
  const unexpected = [...hosts].filter((h) => !allowedHosts.has(h));
  console.log('network hosts seen:', [...hosts].join(', '));
  expect(unexpected, `hosts outside CSP: ${unexpected}`).toEqual([]);
  for (const h of hosts) expect(allowedHosts.has(h)).toBe(true);
  // every CSP host must have been seen in real traffic (no unverified hosts). The two route-mode hosts are only used in the route view:
  // route.spec.mjs proves they are used (and nothing else is), and route.live.spec.mjs (LIVE_ROUTING=1) proves it against the real services.
  const ROUTE_ONLY = new Set(['router.project-osrm.org', 'photon.komoot.io']);
  const unused = [...allowedHosts].filter((h) => !hosts.has(h) && !ROUTE_ONLY.has(h));
  expect(unused, `CSP hosts never seen in traffic: ${unused}`).toEqual([]);
});
});

test('switches corridor and re-renders', async ({ page }) => {
  await open(page);
  const yonge = await binsOf(page).count();
  await pickCorridor(page, 'bloor');
  await expect(page.locator('#title-extent')).toContainText('Bloor Street');
  await expect.poll(() => binsOf(page).count()).toBeGreaterThan(yonge); // Bloor is longer
  await pickCorridor(page, 'queen');
  await expect(page.locator('#title-extent')).toContainText('Queen Street');
});

test('bin size toggle: re-renders without reload, fast, chart label spacing holds at 50 m', async ({ page }) => {
  await open(page);
  const total = await page.evaluate(async () => (await (await fetch('data/corridors/yonge/geometry.json')).json()).total_m);
  await page.evaluate(() => { window.__marker = 'same-page'; });
  for (const size of [50, 100, 200, 500]) {
    await page.locator(`#bin-toggle button[data-v="${size}"]`).click();
    await expect(binsOf(page)).toHaveCount(Math.ceil(total / size));
    const ms = Number(await page.evaluate(() => document.body.dataset.renderMs));
    expect(ms, `render at ${size} m`).toBeLessThan(200);
  }
  expect(await page.evaluate(() => window.__marker)).toBe('same-page');
  await page.locator('#bin-toggle button[data-v="50"]').click();
  const xs = await page.$$eval('#chart .xs', (els) => els.map((e) => e.parentElement.transform.baseVal[0].matrix.e));
  expect(xs.length).toBeGreaterThan(3);
  for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1], 'label origin spacing').toBeGreaterThanOrEqual(12);
  const ticks = await page.$$eval('#chart text.ax[text-anchor="middle"]', (els) => els.map((e) => +e.getAttribute('x')));
  for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1]).toBeGreaterThanOrEqual(50);
});

test('2D <-> 3D toggles layers and camera pitch', async ({ page }) => {
  await open(page);
  const vis = (id) => page.evaluate((i) => window.__map.getLayoutProperty(i, 'visibility'), id);
  expect(await vis('bins2d')).toBe('visible'); expect(await vis('bins3d')).toBe('none');
  await page.locator('#mode-toggle button[data-v="3d"]').click();
  expect(await vis('bins2d')).toBe('none'); expect(await vis('bins3d')).toBe('visible');
  await expect.poll(() => page.evaluate(() => window.__map.getPitch()), { timeout: 5000 }).toBeGreaterThan(40);
  // the whole corridor must still be inside the viewport after the pitched fit
  await page.waitForFunction(() => !window.__map.isMoving());
  const inside = await page.evaluate(async () => {
    const d = await (await fetch('data/corridors/yonge/geometry.json')).json(); const m = window.__map, c = m.getContainer();
    return d.line.every((p) => { const s = m.project(p); return s.x >= 0 && s.x <= c.clientWidth && s.y >= 0 && s.y <= c.clientHeight; });
  });
  expect(inside).toBe(true);
  await page.locator('#mode-toggle button[data-v="2d"]').click();
  await expect.poll(() => page.evaluate(() => window.__map.getPitch()), { timeout: 5000 }).toBeLessThan(1);
});

test('clicking a bar opens the correct bin, also after filters hide empty bins', async ({ page }) => {
  await open(page);
  // pick the busiest bar by reading aria-labels
  const pick = async () => page.$$eval('#chart .hit', (els) => {
    let best = null;
    for (const e of els) { const n = +/: (\d+) collision/.exec(e.getAttribute('aria-label'))[1]; if (!best || n > best.n) best = { n, i: +e.dataset.i, label: e.getAttribute('aria-label') }; }
    return best;
  });
  let best = await pick();
  await page.locator(`#chart .hit[data-i="${best.i}"]`).click({ force: true });
  await expect(page.locator('#detail .big b')).toHaveText(String(best.n));

  // hide property damage + fail-to-remain; the same bar index must still map to the same segment
  await showFilters(page);
  await page.locator('#sev-filter button[data-v="pd"]').click();
  await page.locator('#sev-filter button[data-v="ftr"]').click();
  best = await pick();
  expect(best.n).toBeGreaterThan(0);
  await page.locator(`#chart .hit[data-i="${best.i}"]`).click({ force: true });
  await expect(page.locator('#detail .big b')).toHaveText(String(best.n));
  const range = await page.locator('#detail .range').textContent();
  const [s] = best.label.split(':');
  const norm = (t) => t.replace(/\s/g, ' ');
  expect(norm(s)).toContain(norm(range.split(' from ')[0]).replace(' – ', ' to '));

  // map click opens the same bin the map feature carries
  await page.locator('#filters-reset').click();
  // choose a point that is reachable (not under header/sheet chrome), hits a bin, and is NOT within an intersection circle's click box
  // (intersection circles sit on top of the bins and win a click; this test is about the bins)
  const pt = await page.evaluate(() => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect();
    const box = (x, y, q = 10) => [[x - q, y - q], [x + q, y + q]];   // the app's hit boxes: 10 px for bins, 6 px for intersection circles
    for (const f of m.queryRenderedFeatures({ layers: ['bins2d'] })) {
      const c = m.project(f.geometry.coordinates);
      for (const [dx, dy] of [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14], [24, 0], [-24, 0], [0, 24], [0, -24], [20, 20], [-20, 20], [20, -20], [-20, -20]]) {
        const x = Math.round(c.x + dx), y = Math.round(c.y + dy);   // whole pixels: WebKit clicks on a whole pixel, and which bar is first in the hit box depends on it
        const el = document.elementFromPoint(r.x + x, r.y + y);
        if (!el || !el.classList.contains('maplibregl-canvas')) continue;
        if (m.queryRenderedFeatures(box(x, y, 6), { layers: ['ix'] }).length) continue;
        // overlapping circles: the app selects the first feature in its 10px hit box, so expect exactly that
        const hit = m.queryRenderedFeatures(box(x, y), { layers: ['bins2d'] })[0];
        if (hit) return { x, y, i: hit.properties.i };
      }
    }
    return null;
  });
  expect(pt, 'no bin reachable on the map canvas').not.toBeNull();

  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await expect(page.locator('#chart .hit.sel')).toHaveAttribute('data-i', String(pt.i));
});

test('a Yonge & Bloor collision appears on both corridors', async ({ page }) => {
  await open(page);
  const shared = await page.evaluate(async () => {
    const [y, b] = await Promise.all(['yonge', 'bloor'].map(async (s) => (await fetch(`data/corridors/${s}/2025.json`)).json()));
    const ids = new Set(y.collisions.map((c) => c.id));
    return b.collisions.filter((c) => ids.has(c.id)).length;
  });
  expect(shared).toBeGreaterThan(0);
});

test('road-user filter treats unknown separately and chips toggle', async ({ page }) => {
  await open(page);
  const total = async () => Number((await page.locator('#summary').textContent()).replace(/\D/g, '').slice(0, 6));
  const all = await total();
  await showFilters(page);
  await page.locator('#user-filter button[data-v="ped"]').click();
  const ped = await total();
  expect(ped).toBeGreaterThan(0); expect(ped).toBeLessThan(all);
  await page.locator('#filters-reset').click();
  expect(await total()).toBe(all);
});

test('mobile/desktop layout: footer reachable, no horizontal scroll, screenshot', async ({ page }, info) => {
  await open(page);
  await page.locator('#bin-toggle button[data-v="100"]').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (isMobile(page)) {
    const sheet = await page.locator('#sheet').boundingBox(), vp = page.viewportSize();
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(vp.height + 1);
    // the map-fit math must keep the corridor above the bottom sheet
    await page.waitForFunction(() => !window.__map.isMoving());
    const clear = await page.evaluate(async () => {
      const d = await (await fetch('data/corridors/yonge/geometry.json')).json(); const sh = document.getElementById('sheet').getBoundingClientRect();
      return d.line.every((p) => window.__map.project(p).y <= sh.top + 2);
    });
    expect(clear, 'corridor hidden behind bottom sheet').toBe(true);
  }
  await page.locator('#footer').scrollIntoViewIfNeeded();   // reachable by scrolling the panel (the street's totals now fill the desktop panel, so the footer is below the fold)
  await expect(page.locator('#footer')).toBeInViewport();
  await expect(page.locator('#footer a[href^="https://www.openstreetmap.org"]')).toHaveAttribute('rel', 'noopener noreferrer');
  await page.screenshot({ path: `test-results/${info.project.name}.png` });
});

test('after fit, no bin and no corridor end sits under the header or the panel (mobile)', async ({ page }) => {
  test.skip(!isMobile(page), 'mobile layout only');
  await open(page);
  const check = async (label) => {
    await page.waitForFunction(() => !window.__map.isMoving());
    const r = await page.evaluate(() => {
      const m = window.__map, cv = m.getCanvas().getBoundingClientRect();
      const header = document.getElementById('topbar').getBoundingClientRect().bottom;
      const sheet = document.getElementById('sheet').getBoundingClientRect().top;
      const ids = m.getLayer('bins2d') && m.getLayoutProperty('bins2d', 'visibility') === 'visible' ? ['bins2d'] : ['bins3d'];
      const pts = m.queryRenderedFeatures({ layers: ids }).map((f) => {
        const c = f.geometry.type === 'Point' ? f.geometry.coordinates : f.geometry.coordinates[0][0];
        return m.project(c);
      });
      const line = window.__state?.doc?.line ?? [];
      for (const c of [line[0], line[line.length - 1]].filter(Boolean)) pts.push(m.project(c));
      const ys = pts.map((p) => cv.y + p.y), xs = pts.map((p) => cv.x + p.x);
      return { header, sheet, n: pts.length, minY: Math.min(...ys), maxY: Math.max(...ys), minX: Math.min(...xs), maxX: Math.max(...xs), w: innerWidth };
    });
    expect(r.n, `${label}: found bins`).toBeGreaterThan(0);
    expect(r.minY, `${label}: top of corridor vs header bottom ${r.header}`).toBeGreaterThanOrEqual(r.header);
    expect(r.maxY, `${label}: bottom of corridor vs panel top ${r.sheet}`).toBeLessThanOrEqual(r.sheet);
    expect(r.minX).toBeGreaterThanOrEqual(0); expect(r.maxX).toBeLessThanOrEqual(r.w);
  };
  for (const slug of ['yonge', 'bloor', 'queen']) {
    await pickCorridor(page, slug);
    await page.waitForTimeout(900);
    await check(`${slug} 2d`);
  }
  await page.locator('#mode-toggle button[data-v="3d"]').click();
  await page.waitForTimeout(900);
  await check('queen 3d');
});

test('loads one geometry file and one year file per corridor (per-year layout)', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => { if (r.url().includes('/data/')) urls.push(new URL(r.url()).pathname); });
  await open(page);
  await pickCorridor(page, 'bloor');
  await expect(page.locator('#title-extent')).toContainText('Bloor');
  for (const u of ['/data/corridors/index.json', '/data/corridors/yonge/geometry.json', '/data/corridors/yonge/2025.json',
                   '/data/corridors/bloor/geometry.json', '/data/corridors/bloor/2025.json']) expect(urls).toContain(u);
  expect(urls.filter((u) => /\/corridors\/[a-z-]+\.json$/.test(u) && !u.endsWith('index.json')), 'old flat files').toEqual([]);
  // switching back reuses the cached files: no second download of yonge
  await pickCorridor(page, 'yonge');
  await expect(page.locator('#title-extent')).toContainText('Yonge');
  expect(urls.filter((u) => u.endsWith('/yonge/geometry.json')).length).toBe(1);
});

test('street search: main streets are listed first when typing, an exact main-street name switches, a partial name + Enter picks the best match, stray text reverts', async ({ page }) => {
  await open(page);
  const box = page.locator('#corridor-search');
  await expect(box).toHaveValue('Yonge Street');
  await box.fill('bloo');                                // the list offers the main streets that match, first
  await expect(page.locator('#street-list li').first()).toContainText('Bloor Street');
  await expect(page.locator('#street-list li').first()).toContainText('Main street');
  await box.fill('bloor street');                        // case-insensitive exact match of a main street switches corridor
  await expect(page.locator('#title-extent')).toContainText('Bloor Street');
  await box.fill('lesl'); await box.press('Enter');      // partial text + Enter picks the best match (main streets first, prefix first)
  await expect(page.locator('#title-extent')).toContainText('Leslie Street ·');
  await expect(box).toHaveValue('Leslie Street');
  await box.fill('zzz'); await box.blur();              // stray text reverts to the current corridor
  await expect(box).toHaveValue('Leslie Street');
});

test('chart: the last x-axis tick label is fully inside the chart', async ({ page }) => {
  await open(page);
  for (const slug of ['yonge', 'bloor', 'queen']) {
    await pickCorridor(page, slug);
    await expect(page.locator('#title-extent')).toContainText(NAMES[slug]);
    for (const binM of [50, 200, 500]) {
      await page.locator(`#bin-toggle button[data-v="${binM}"]`).click();
      const r = await page.evaluate(() => {
        const svg = document.querySelector('#chart svg.chart'), sb = svg.getBoundingClientRect();
        const ticks = [...svg.querySelectorAll('text.xt')];
        const bb = ticks.map((t) => t.getBoundingClientRect());
        return { n: ticks.length, text: ticks.at(-1)?.textContent, left: Math.min(...bb.map((b) => b.left)) - sb.left, right: sb.right - Math.max(...bb.map((b) => b.right)),
                 top: Math.min(...bb.map((b) => b.top)) - sb.top, bottom: sb.bottom - Math.max(...bb.map((b) => b.bottom)),
                 overlap: bb.some((b, i) => i && b.left < bb[i - 1].right) };
      });
      const tag = `${slug} ${binM} m, last tick "${r.text}"`;
      expect(r.n, tag).toBeGreaterThan(1);
      expect(r.right, `${tag}: right gap`).toBeGreaterThanOrEqual(0);
      expect(r.left, `${tag}: left gap`).toBeGreaterThanOrEqual(0);
      expect(r.top, tag).toBeGreaterThanOrEqual(0); expect(r.bottom, tag).toBeGreaterThanOrEqual(0);
      expect(r.overlap, `${tag}: ticks overlap`).toBe(false);
    }
  }
});

test('chart: rotated cross-street labels are not clipped, are trimmed with an ellipsis, and keep the full name', async ({ page }) => {
  await open(page);
  let sawTrimmed = false;
  for (const slug of ['yonge', 'bloor', 'queen']) {
    await pickCorridor(page, slug);
    await expect(page.locator('#title-extent')).toContainText(NAMES[slug]);
    const r = await page.evaluate(() => {
      const svg = document.querySelector('#chart svg.chart'), sb = svg.getBoundingClientRect();
      return [...svg.querySelectorAll('g.xl')].map((g) => {
        const t = g.querySelector('text'), b = t.getBoundingClientRect();
        return { shown: t.textContent, full: g.dataset.full, title: g.querySelector('title')?.textContent,
                 left: b.left - sb.left, right: sb.right - b.right, top: b.top - sb.top, bottom: sb.bottom - b.bottom };
      });
    });
    expect(r.length, `${slug}: labels drawn`).toBeGreaterThan(5);
    for (const l of r) {
      const tag = `${slug}: "${l.full}" shown as "${l.shown}"`;
      expect(l.left, `${tag} left`).toBeGreaterThanOrEqual(-0.5); expect(l.right, `${tag} right`).toBeGreaterThanOrEqual(-0.5);
      expect(l.top, `${tag} top`).toBeGreaterThanOrEqual(-0.5); expect(l.bottom, `${tag} bottom`).toBeGreaterThanOrEqual(-0.5);
      expect(l.title, `${tag} hover title keeps the full name`).toBe(l.full);
      if (l.shown !== l.full) { sawTrimmed = true; expect(l.shown.endsWith('…'), `${tag} trimmed with ellipsis`).toBe(true); expect(l.full.startsWith(l.shown.slice(0, -1).trimEnd())).toBe(true); }
    }
    // a sensible length: most labels are readable (>= 8 characters) rather than chopped to a stub
    const readable = r.filter((l) => l.shown.replace('…', '').length >= 8 || l.shown === l.full).length;
    expect(readable / r.length, `${slug}: share of readable labels`).toBeGreaterThan(0.8);
  }
  expect(sawTrimmed, 'at least one long name exercised the ellipsis path').toBe(true);
  // hovering a label shows the full name in the tooltip
  const lp = await labelPoint(page, 2);
  await page.mouse.move(lp.x, lp.y);
  await expect(page.locator('#chart .tip')).toHaveText(lp.full);
});


// ---------------------------------------------------------------- intersection view
const getJson = async (page, url) => (await page.request.get(url)).json();   // test-side fetch: does not count as page traffic
// expected rank wording from the app's own pure function (its cases are covered by tests/test_rank.mjs)
const describeRank = (page, key, ...a) => page.evaluate(async ([k, args]) => { const m = await import('/js/rank.js'); return m.describeRank(...args, m.RANK_METRICS.find((x) => x.key === k).unit); }, [key, a]);
const num = (t) => Number(t.replace(/[^\d]/g, ''));

test('intersection view: lazy table, counts, hour chart, ranks, parking-lot note, back', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await open(page);
  expect(urls.some((u) => u.includes('/data/city/')), 'neither the city file nor the names load at startup in the corridor view').toBe(false);
  const table = loadTruth();
  const N = table.nodes;
  const row = (pred) => N.find(pred);
  const pick = {
    busiest: [...N].sort((a, b) => b[2] - a[2])[0],
    smallTie: row((n) => n[6][1] && n[6][1][1] > 1 && n[6][1][1] <= 20),
    bigTieNotLowest: row((n) => n[6][0] && n[6][0][1] > 20 && n[6][0][0] + n[6][0][1] - 1 < table.ranked.ki),
    lowest: row((n) => n[6][0] && n[6][0][0] + n[6][0][1] - 1 >= table.ranked.ki && n[6][0][1] > 20),
    lot: row((n) => n[7] === 1),
    unknownUsers: row((n) => n[4][4] > 0),
    noPed: row((n) => n[4][0] === 0 && n[2] > 5),
  };
  for (const [k, v] of Object.entries(pick)) expect(v, `table has a "${k}" example`).toBeTruthy();

  const open_ = async (n) => { await page.evaluate((id) => window.__update({ selectedIx: id }), n[0]); await expect(page.locator('#detail h2')).toHaveText(n[1]); };
  await open_(pick.busiest);
  expect(urls.filter((u) => u.endsWith('/data/city/2025.names.json')).length, 'names loaded once, on first use').toBe(1);
  expect(urls.filter((u) => u.endsWith('/data/city/2025.bin')).length, 'city file loaded once, on first use').toBe(1);

  for (const [k, n] of Object.entries(pick)) {
    await open_(n);
    const [, , total, sev, user, hours, ranks, lot] = n;
    await expect(page.locator('#detail .big b')).toHaveText(total.toLocaleString('en-CA'));
    // severity rows add up to the total; four road-user rows plus "not recorded" only when there are some
    const sevNums = await page.$$eval('#detail h3:has-text("Severity") + ul.rows li b', (b) => b.map((x) => x.textContent));
    expect(sevNums.map(num), `${k}: severity rows`).toEqual(sev);
    const userNums = await page.$$eval('#detail h3:has-text("Road users") + ul.rows li b', (b) => b.map((x) => x.textContent));
    expect(userNums.map(num), `${k}: road-user rows (+ not recorded)`).toEqual(user[4] ? user : user.slice(0, 4));
    expect(await page.locator('#detail svg.hours rect').count(), `${k}: 24 hour bars`).toBe(24);
    // ranks: headline fatal+injury first, then all, pedestrian, cyclist, worded by describeRank
    const order = await page.$$eval('#detail ul.ranks li', (l) => l.flatMap((x) => x.dataset.rank.split(' ')));
    expect([...order].sort(), 'every metric appears in exactly one row (identical rows are merged)').toEqual(['all', 'bike', 'ki', 'ped']);
    expect(order[0], 'the fatal + injury headline stays first').toBe('ki');
    const vals = [sev[0] + sev[1], total, user[0], user[1]];
    const KEYS4 = ['ki', 'all', 'ped', 'bike'];
    const sigs = KEYS4.map((key, i) => (ranks[i] && vals[i] > 0 ? `${ranks[i][0]}|${ranks[i][1]}|${table.ranked[key]}|${vals[i]}` : 'none'));
    for (const [i, key] of KEYS4.entries()) {
      const text = await page.locator(`#detail [data-rank~="${key}"] > :last-child`).textContent();
      const merged = sigs[i] !== 'none' && sigs.filter((x) => x === sigs[i]).length > 1;   // identical rows are one row, worded with the generic unit
      expect(text, `${k}: ${key} rank text`).toBe(ranks[i] && vals[i] > 0 ? await describeRank(page, merged ? 'all' : key, ranks[i][0], ranks[i][1], table.ranked[key], vals[i]) : 'none here');
      if (merged) await expect(page.locator(`#detail [data-rank~="${key}"] .also`), `${k}: ${key} is a merged row`).toBeVisible();
    }
    // parking-lot note only on flagged nodes; flagged nodes keep their ranks
    const note = page.locator('#detail .note');
    if (lot) { await expect(note).toContainText('Many of these collisions may have happened in a nearby parking lot rather than on the street.'); expect(ranks[1]).not.toBeNull(); }
    else await expect(note).toHaveCount(0);
  }
  // wording spot checks on the categories the owner asked for
  await open_(pick.smallTie);   await expect(page.locator('#detail [data-rank~="all"] b')).toContainText(/^tied \d/);
  await open_(pick.bigTieNotLowest); await expect(page.locator('#detail [data-rank~="ki"] b')).toContainText(/^top \d+% \(tied with [\d,]+ others at [\d,]+ [a-z ]*collisions?\)$/);
  await open_(pick.lowest);     await expect(page.locator('#detail [data-rank~="ki"] b')).toContainText(/^lowest group \(tied with [\d,]+ others at [\d,]+ [a-z ]*collisions?\)$/);
  await open_(pick.noPed);      await expect(page.locator('#detail [data-rank~="ped"]')).toContainText('none here');
  // an intersection with no collisions assigned says so
  await page.evaluate(() => window.__update({ selectedIx: 999999999 }));
  await expect(page.locator('#detail .big')).toContainText('No collisions in 2025');
  // Close returns to the normal panel
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#detail h2')).toHaveText(await page.evaluate(() => window.__state.doc?.name ?? 'Details'));
  expect(await page.evaluate(() => window.__state.selectedIx)).toBeNull();
});

test('intersection view: map circle, chart label and segment list all open it; Back returns to the segment', async ({ page }) => {
  await open(page);
  const table = loadTruth();
  const byId = new Map(table.nodes.map((n) => [n[0], n]));

  // 1) a bar, then an intersection in its list, then Back returns to that segment
  const best = await page.$$eval('#chart .hit', (els) => els.map((e) => ({ i: +e.dataset.i, n: +/: (\d+) collision/.exec(e.getAttribute('aria-label'))[1] })).sort((a, b) => b.n - a.n)[0]);
  await page.locator(`#chart .hit[data-i="${best.i}"]`).click({ force: true });
  await expect(page.locator('#detail .big b')).toHaveText(String(best.n));
  const btn = page.locator('#detail button[data-ix]').first();
  await expect(btn).toBeVisible();
  const id1 = Number(await btn.getAttribute('data-ix'));
  await btn.click();
  await expect(page.locator('#detail h2')).toHaveText(byId.get(id1)?.[1] ?? /./);
  await expect(page.locator('#detail [data-act="back"]')).toHaveText('← Back to segment');
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#detail .big b')).toHaveText(String(best.n));          // same segment is still open
  expect(await page.evaluate(() => window.__state.selected)).toBe(best.i);

  // 2) a rotated cross-street label in the chart
  const lp = await labelPoint(page, 3);
  await page.mouse.click(lp.x, lp.y);
  expect(await page.evaluate(() => window.__state.selectedIx)).toBe(lp.ix);
  await expect(page.locator('#detail ul.ranks')).toBeVisible();

  // 3) an intersection circle on the map (one that is not under the header or the panel)
  await page.locator('#detail [data-act="back"]').click();
  await page.waitForFunction(() => !window.__map.isMoving());
  const pt = await page.evaluate(() => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect();
    for (const f of m.queryRenderedFeatures({ layers: ['ix'] })) {
      const p = m.project(f.geometry.coordinates), s = { x: Math.round(p.x), y: Math.round(p.y) }, el = document.elementFromPoint(r.x + s.x, r.y + s.y);   // whole pixels (see the bar test above)
      if (!el || !el.classList.contains('maplibregl-canvas')) continue;
      const hit = m.queryRenderedFeatures([[s.x - 6, s.y - 6], [s.x + 6, s.y + 6]], { layers: ['ix'] })[0];
      return { x: s.x, y: s.y, id: hit.properties.id };
    }
    return null;
  });
  expect(pt, 'an intersection circle is reachable on the map').not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).toBe(pt.id);
  await expect.poll(() => page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['ix-sel'] }).length), { message: 'selected ring is drawn' }).toBeGreaterThan(0);

  // switching corridor closes the panel
  await pickCorridor(page, 'bloor');
  await expect(page.locator('#title-extent')).toContainText('Bloor');
  expect(await page.evaluate(() => window.__state.selectedIx)).toBeNull();
});

// ---------------------------------------------------------------- start-up failures must be visible, not an endless "Loading…"
for (const [name, pattern, expected] of [
  ['the OpenFreeMap style cannot be reached', /tiles\.openfreemap\.org/, /map style could not be loaded[\s\S]*tiles\.openfreemap\.org/i],
  ['the MapLibre script (served by this site) cannot be loaded', /vendor\/maplibre\/maplibre-gl\.js/, /map library did not load[\s\S]*vendor\/maplibre/i],
]) {
  test(`start-up: when ${name}, the page says so`, async ({ page }) => {
    await page.route(pattern, (r) => r.abort());
    await page.goto('/index.html');
    const banner = page.locator('#boot-error');
    await expect(banner).toBeVisible({ timeout: 15000 });
    await expect(banner).toHaveText(expected);
    await expect(page.locator('#title-extent')).toHaveText('Could not load');
  });
}

// ---------------------------------------------------------------- city map (3b)
async function openCity(page, { direct = false } = {}) {
  if (direct) {
    await page.goto('/index.html');                         // the landing page
  } else {
    await open(page);                                       // corridor view first, then back to the city map
    await page.locator('#back-to-city').click();
  }
  await page.waitForFunction(() => document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
  await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 30_000 });
}
const rendered = (page, layer) => page.evaluate((l) => window.__map.queryRenderedFeatures({ layers: [l] }).length, layer);
const zoomTo = async (page, z, center) => {
  await page.evaluate(([zz, c]) => window.__map.jumpTo({ zoom: zz, ...(c ? { center: c } : {}) }), [z, center]);
  await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 30_000 });
};
const chip = (page, k, v) => page.locator(`#filters button.chip[data-k="${k}"][data-v="${v}"]`);
test('city map is the landing page: only the index, the city file and the lines load; hexagons at city zoom, finer with zoom, circles from 14.5', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await openCity(page, { direct: true });
  expect(urls.filter((u) => u.endsWith('/data/city/2025.bin')).length, 'city file loaded once').toBe(1);
  expect(urls).toContain('/data/corridors/index.json'); expect(urls).toContain('/data/corridors/lines.json');
  expect(urls.filter((u) => /\/data\/corridors\/[a-z-]+\/(geometry|\d{4})\.json$/.test(u)), 'no corridor data until a corridor is opened').toEqual([]);
  expect(urls.some((u) => u.endsWith('.names.json')), 'no intersection names until a panel opens').toBe(false);
  if (!NEW_LAYOUT) await expect(page.locator('#back-to-city')).toBeHidden();
  await expect(page.locator('#corridor-search')).toHaveValue('');
  expect(await page.evaluate(() => document.body.dataset.view)).toBe('city');
  expect(await page.evaluate(() => window.__map.getLayoutProperty('bins2d', 'visibility')), 'corridor layers hidden').toBe('none');
  expect(await page.evaluate(() => window.__map.getLayoutProperty('hex-fill', 'visibility'))).toBe('visible');
  await expect(page.locator('#title-extent')).toContainText('All of Toronto');
  await expect(page.locator('#detail .big b')).toHaveText('56,969');
  expect(await rendered(page, 'hex-fill'), 'hexagons drawn').toBeGreaterThan(100);
  expect(await rendered(page, 'city-nodes'), 'no circles at city zoom').toBe(0);
  const startZoom = await page.evaluate(() => window.__map.getZoom());
  expect(startZoom).toBeLessThan(11.5);
  expect(await page.evaluate(() => document.body.dataset.cityLevel)).toBe('0');
  await expect(page.locator('#detail')).toContainText('Hexagons of 500 m radius');

  // finer hexagons as we zoom in, in the documented steps
  for (const [z, level, radius] of [[11.6, '1', 354], [12.5, '2', 250], [13.0, '3', 177], [13.5, '4', 125], [14.0, '5', 88]]) {
    await zoomTo(page, z, [-79.3832, 43.6532]);
    expect(await page.evaluate(() => document.body.dataset.cityLevel), `level at zoom ${z}`).toBe(level);
    await expect(page.locator('#detail')).toContainText(`Hexagons of ${radius} m radius`);
    expect(await rendered(page, 'hex-fill'), `hexagons at zoom ${z}`).toBeGreaterThan(0);
  }
  // street zoom: circles replace the hexagons
  await zoomTo(page, 15.2, [-79.3832, 43.6532]);
  expect(await page.evaluate(() => document.body.dataset.cityCircles)).toBe('true');
  expect(await rendered(page, 'city-nodes'), 'intersection circles drawn').toBeGreaterThan(20);
  expect(await rendered(page, 'hex-fill'), 'hexagons hidden at street zoom').toBe(0);
  await expect(page.locator('#detail')).toContainText('Each circle is an intersection');
  // and back out again
  await zoomTo(page, 12.0);
  expect(await page.evaluate(() => document.body.dataset.cityCircles)).toBe('false');
  expect(await rendered(page, 'city-nodes')).toBe(0);
});

test('city map follows the sidebar filters (severity and road user), with unrecorded road users reported separately', async ({ page }) => {
  await openCity(page);
  const matched = () => page.evaluate(() => Number(document.body.dataset.cityMatched));
  const text = () => page.locator('#detail .big b').textContent();
  expect(await matched()).toBe(56969);

  // severity: fatal + injury only. Expected from the independent decoding in truth.mjs (per-intersection counts plus the unassigned rows).
  const truth = loadTruth();
  const ki = truth.nodes.reduce((n, r) => n + r[3][0] + r[3][1], 0) + truth.un.sev[0] + truth.un.sev[1];
  const hexesAll = await rendered(page, 'hex-fill');
  await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click();
  await expect.poll(matched).toBe(ki);
  expect((await text()).replace(/,/g, '')).toBe(String(ki));
  await page.waitForFunction(() => window.__map.loaded());
  expect(await rendered(page, 'hex-fill'), 'fewer hexagons once most collisions are filtered out').toBeLessThan(hexesAll);

  // road user: pedestrian only (severity back to all). Expected from truth.mjs.
  await page.locator('#filters-reset').click();
  const ped = { n: truth.nodes.reduce((n, r) => n + r[4][0], 0) + truth.un.ped, unknown: truth.nodes.reduce((n, r) => n + r[4][4], 0) + truth.un.unknown };
  await chip(page, 'users', 'ped').click();
  await expect.poll(matched).toBe(ped.n);
  await expect(page.locator('#detail')).toContainText(`${ped.unknown.toLocaleString('en-CA')} collisions with unrecorded road users are not counted`);
  // the legend follows the data: with so few matches the ranges shrink
  const legend = await page.locator('#intro-legend .legend li').allTextContents();
  expect(legend.length).toBeGreaterThanOrEqual(2);

  // circles follow the filters too
  await zoomTo(page, 15.2, [-79.3832, 43.6532]);
  const circlesPed = await rendered(page, 'city-nodes');
  await page.locator('#filters-reset').click();
  await expect.poll(matched).toBe(56969);
  await page.waitForFunction(() => window.__map.loaded());
  expect(await rendered(page, 'city-nodes'), 'more intersections have collisions without the pedestrian filter').toBeGreaterThan(circlesPed);
  // nothing selected = nothing shown, and the page says so instead of failing
  for (const s of ['fatal', 'injury', 'ftr', 'pd']) await chip(page, 'sev', s).click();
  await expect.poll(matched).toBe(0);
  await expect(page.locator('#detail .big b')).toHaveText('0');
});

test('city map: an intersection circle opens the intersection panel; Close returns to the city summary; Corridor returns to the corridor view', async ({ page }) => {
  await openCity(page);
  await zoomTo(page, 15.2, [-79.3832, 43.6532]);
  await page.waitForFunction(() => !window.__map.isMoving());
  const pt = await page.evaluate(() => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect();
    for (const f of m.queryRenderedFeatures({ layers: ['city-nodes'] })) {
      const p = m.project(f.geometry.coordinates), s = { x: Math.round(p.x), y: Math.round(p.y) }, el = document.elementFromPoint(r.x + s.x, r.y + s.y);   // whole pixels (see the bar test above)
      if (!el || !el.classList.contains('maplibregl-canvas')) continue;
      const hit = m.queryRenderedFeatures([[s.x - 6, s.y - 6], [s.x + 6, s.y + 6]], { layers: ['city-nodes'] })[0];
      return { x: s.x, y: s.y, id: hit.properties.id };
    }
    return null;
  });
  expect(pt, 'a circle is reachable on the map').not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).toBe(pt.id);
  await expect(page.locator('#detail ul.ranks')).toBeVisible();
  await expect(page.locator('#detail .range')).toContainText('Toronto · 2025');
  const table = loadTruth();
  await expect(page.locator('#detail h2')).toHaveText(table.nodes.find((n) => n[0] === pt.id)[1]);
  expect(await page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['city-nodes-sel'] }).length), 'selection ring').toBeGreaterThan(0);
  await page.locator('#detail [data-act="back"]').click();
  await expect(page.locator('#detail h2')).toHaveText('Toronto · 2025');

  // open a corridor from the search box: its layers, chart and controls return, and the address says which
  await pickCorridor(page, 'yonge');
  await expect(page.locator('#title-extent')).toContainText('Yonge Street');
  expect(await page.evaluate(() => window.__map.getLayoutProperty('hex-fill', 'visibility'))).toBe('none');
  expect(await page.evaluate(() => window.__map.getLayoutProperty('bins2d', 'visibility'))).toBe('visible');
  await expect(page.locator('#chart svg.chart')).toBeVisible();
  await expect(page.locator('#corridor-search')).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('#street/yonge');
  await expect(page.locator('#back-to-city')).toBeVisible();
});

test('city map: #city and the bare address both open it; the header search box is not covered by the map controls', async ({ page }) => {
  await openCity(page, { direct: true });
  await expect(page.locator('#corridor-search')).toBeVisible();
  const r = await page.evaluate(() => {
    const a = document.getElementById('corridor-picker').getBoundingClientRect(), b = document.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect();
    return { overlap: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top) };
  });
  expect(r.overlap, 'map zoom buttons must not sit on top of the header search').toBe(false);
  await page.goto('/index.html#city');
  await page.waitForFunction(() => document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
  expect(await page.evaluate(() => document.body.dataset.view)).toBe('city');
});

test('city map (mobile): the whole city is fitted between the header and the bottom sheet', async ({ page }) => {
  test.skip(!isMobile(page), 'mobile layout only');
  await openCity(page, { direct: true });
  await page.waitForFunction(() => !window.__map.isMoving());
  const r = await page.evaluate(() => {
    const m = window.__map, cv = m.getCanvas().getBoundingClientRect();
    const header = document.getElementById('topbar').getBoundingClientRect().bottom, sheet = document.getElementById('sheet').getBoundingClientRect().top;
    const f = m.queryRenderedFeatures({ layers: ['hex-fill'] }), ys = [], xs = [];
    for (const x of f) for (const p of x.geometry.coordinates[0]) { const s = m.project(p); ys.push(cv.y + s.y); xs.push(cv.x + s.x); }
    return { n: f.length, header, sheet, minY: Math.min(...ys), maxY: Math.max(...ys), minX: Math.min(...xs), maxX: Math.max(...xs), w: innerWidth };
  });
  expect(r.n).toBeGreaterThan(100);
  expect(r.minY, 'top of the city vs header').toBeGreaterThanOrEqual(r.header - 1);
  expect(r.maxY, 'bottom of the city vs sheet').toBeLessThanOrEqual(r.sheet + 1);
  expect(r.minX).toBeGreaterThanOrEqual(-1); expect(r.maxX).toBeLessThanOrEqual(r.w + 1);
});

// ---------------------------------------------------------------- the city file is validated: a bad marker/version shows a readable error, never garbage
const cityFile = () => readFileSync(new URL('../../frontend/data/city/2025.bin', import.meta.url));
for (const [name, mutate, expected] of [
  ['an unknown format version', (b) => { b.writeUInt16LE(2, 4); return b; }, /format version 2[\s\S]*reads version 1/],
  ['a file from another format (wrong marker)', (b) => { b[0] = 0x58; return b; }, /not a city data file[\s\S]*XITY/],
  ['an HTML error page served with status 200', () => Buffer.from('<!doctype html><title>Oops</title>'), /not a city data file[\s\S]*<!do/],
  ['a truncated download', (b) => b.subarray(0, 5000), /truncated/],
]) {
  test(`city map: ${name} shows a clear error`, async ({ page }) => {
    await page.route('**/data/city/2025.bin', (r) => r.fulfill({ status: 200, contentType: 'application/octet-stream', body: mutate(Buffer.from(cityFile())) }));
    await page.goto('/index.html');                         // the city map is the landing page
    const err = page.locator('#detail .error');
    await expect(err).toBeVisible({ timeout: 15_000 });
    await expect(err).toHaveText(expected);
    await expect(page.locator('#title-extent')).toHaveText('City map unavailable');
    expect(await page.evaluate(() => document.body.dataset.cityError)).toBe('CityFileError');
    expect(await rendered(page, 'hex-fill'), 'no garbage drawn').toBe(0);
    // the rest of the app still works
    await pickCorridor(page, 'yonge');
    await expect(page.locator('#chart svg.chart')).toBeVisible();
  });
}

test('city map: a missing file reports the HTTP status', async ({ page }) => {
  await page.route('**/data/city/2025.bin', (r) => r.fulfill({ status: 404, body: 'nope' }));
  await page.goto('/index.html');
  await expect(page.locator('#detail .error')).toHaveText(/HTTP 404/, { timeout: 15_000 });
});

// ---------------------------------------------------------------- 3c: the intersection panel follows the filters
const rankOfValue = (values, v) => [1 + values.filter((x) => x > v).length, values.filter((x) => x === v).length];
const hourSum = (page) => page.$$eval('#detail svg.hours rect title', (t) => t.reduce((s, x) => s + Number(/ – (\d+) collision/.exec(x.textContent)[1]), 0));

for (const view of ['corridor', 'city']) {
  test(`intersection panel (${view} view) follows the filters, recomputes ranks and states which filter they refer to`, async ({ page }) => {
    if (view === 'city') await openCity(page); else await open(page);
    const table = loadTruth();
    const N = table.nodes, node = [...N].sort((a, b) => b[2] - a[2])[0];             // the busiest intersection
    const sel = async () => { await page.evaluate((id) => window.__update({ selectedIx: id }), node[0]); await expect(page.locator('#detail h2')).toHaveText(node[1]); };
    const rowText = (key) => page.locator(`#detail [data-rank~="${key}"] > :last-child`).textContent();
    const total = () => page.locator('#detail .big b').textContent().then((t) => Number(t.replace(/,/g, '')));
    await sel();

    // default filter: says so, and the numbers are the pipeline table's
    await expect(page.locator('#detail .rankfilter')).toContainText('all collisions (no filter active)');
    expect(await total()).toBe(node[2]);
    expect(await rowText('all')).toBe(await describeRank(page, 'all', node[6][1][0], node[6][1][1], table.ranked.all, node[2]));
    await expect(page.locator('#detail [data-rank~="all"] .rl-name')).toHaveText('All collisions');

    // severity filter: fatal + injury only. Expected from the table's independent fatal+injury ranking.
    await showFilters(page);
    await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click();
    const ki = node[3][0] + node[3][1];
    await expect.poll(total).toBe(ki);                                               // updates live, no re-selection
    await expect(page.locator('#detail .rankfilter')).toContainText('fatal or injury collisions');
    await expect(page.locator('#detail .rankfilter')).toHaveAttribute('data-filter', 'active');
    await expect(page.locator('#detail [data-rank~="all"] .rl-name')).toHaveText('All matching collisions');
    const kiRank = node[6][0];
    const kiText = await describeRank(page, 'ki', kiRank[0], kiRank[1], table.ranked.ki, ki);
    const kiTextAll = await describeRank(page, 'all', kiRank[0], kiRank[1], table.ranked.ki, ki);   // same rank and count, worded with the row's own unit
    expect(await rowText('all'), 'matching-collisions rank = the table\'s fatal+injury rank').toBe(kiTextAll);
    expect(await rowText('ki'), 'fatal+injury among matching is the same row (merged)').toBe(kiTextAll);
    await expect(page.locator('#detail [data-rank~="all"] .also')).toContainText('fatal + injury');
    await expect(page.locator('#detail h3:has-text("Severity") + ul.rows li').nth(2)).toContainText('(filtered out)');
    await expect(page.locator('#detail h3:has-text("Severity") + ul.rows li b').nth(3)).toHaveText('0');
    expect(await hourSum(page), 'hour chart counts only matching collisions').toBe(ki);
    await expect(page.locator('#detail .big')).toContainText(`of ${node[2].toLocaleString('en-CA')} here`);

    // property damage only: no fatal or injury can match, so that row says so instead of showing a rank
    await chip(page, 'sev', 'fatal').click(); await chip(page, 'sev', 'injury').click(); await chip(page, 'sev', 'pd').click();   // now only property damage is on
    await expect.poll(total).toBe(node[3][3]);
    await expect(page.locator('#detail [data-rank~="ki"] > :last-child')).toHaveText('none match this filter');

    // road-user filter: pedestrian. Expected from the table's per-intersection pedestrian counts.
    await page.locator('#filters-reset').click();
    await expect.poll(total).toBe(node[2]);
    await chip(page, 'users', 'ped').click();
    await expect.poll(total).toBe(node[4][0]);
    await expect(page.locator('#detail .rankfilter')).toContainText('collisions involving a pedestrian');
    const pedValues = N.map((n) => n[4][0]), pedRanked = pedValues.filter((x) => x > 0).length, [pr, pt] = rankOfValue(pedValues, node[4][0]);
    const pedText = node[4][0] > 0 ? await describeRank(page, 'ped', pr, pt, pedRanked, node[4][0]) : 'none here';
    const pedTextAll = node[4][0] > 0 ? await describeRank(page, 'all', pr, pt, pedRanked, node[4][0]) : 'none here';
    expect(await rowText('all')).toBe(pedTextAll);
    expect(await rowText('ped')).toBe(pedTextAll);                                               // merged with 'all matching': one row, generic unit
    await expect(page.locator('#detail')).toContainText('collisions with unrecorded road users do not match');
    expect(await hourSum(page)).toBe(node[4][0]);

    // back to the default: identical to the table again
    await page.locator('#filters-reset').click();
    await expect.poll(total).toBe(node[2]);
    await expect(page.locator('#detail .rankfilter')).toContainText('no filter active');
    expect(await rowText('ki')).toBe(await describeRank(page, 'ki', node[6][0][0], node[6][0][1], table.ranked.ki, node[3][0] + node[3][1]));
  });
}

test('intersection panel: a filter that hides every collision there says so; the parking-lot note stays and is based on all collisions', async ({ page }) => {
  await open(page);
  const table = loadTruth();
  const lot = table.nodes.filter((n) => n[7] === 1).sort((a, b) => b[2] - a[2])[0];
  await page.evaluate((id) => window.__update({ selectedIx: id }), lot[0]);
  await expect(page.locator('#detail h2')).toHaveText(lot[1]);
  await expect(page.locator('#detail .note')).toContainText('Many of these collisions may have happened in a nearby parking lot rather than on the street.');
  await showFilters(page);
  await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click();     // the fail-to-remain collisions are now filtered out
  await expect.poll(() => page.locator('#detail .big b').textContent()).toBe(String(lot[3][0] + lot[3][1]));
  await expect(page.locator('#detail .note')).toContainText(`of all ${lot[2].toLocaleString('en-CA')} collisions here are fail to remain`);
  for (const s of ['fatal', 'injury']) await chip(page, 'sev', s).click();           // nothing selected
  await expect(page.locator('#detail')).toContainText('No collision at this intersection matches the filters.');
  await expect(page.locator('#detail [data-rank~="all"] > :last-child')).toHaveText('none match this filter');
});

test('intersection panel: the city file is only fetched when an intersection is opened, and a bad file gives a readable error in the panel', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await open(page);
  expect(urls.some((u) => u.includes('/data/city/'))).toBe(false);
  await page.evaluate(() => window.__update({ selectedIx: 13454250 }));
  await expect(page.locator('#detail ul.ranks, #detail .error')).toBeVisible();
  expect(urls.filter((u) => u.endsWith('/data/city/2025.bin')).length).toBe(1);
  expect(urls.filter((u) => u.endsWith('/data/city/2025.names.json')).length, 'names are fetched with the first panel').toBe(1);

  // now a bad file in a fresh page: the panel explains instead of showing nonsense
  const page2 = await page.context().newPage();
  await page2.route('**/data/city/2025.bin', (r) => { const b = Buffer.from(cityFile()); b.writeUInt16LE(7, 4); r.fulfill({ status: 200, contentType: 'application/octet-stream', body: b }); });
  await open(page2);
  await page2.evaluate(() => window.__update({ selectedIx: 13454250 }));
  await expect(page2.locator('#detail .error')).toHaveText(/format version 7[\s\S]*reads version 1/);
  await expect(page2.locator('#detail ul.ranks')).toHaveCount(0);
  await page2.locator('#detail [data-act="back"]').click();
  await expect(page2.locator('#detail h2')).toHaveText(await page2.evaluate(() => window.__state.doc?.name ?? 'Details'));
});

// ---------------------------------------------------------------- desktop windows that are short or narrow (e.g. DevTools docked)
for (const [name, w, h] of [['DevTools docked at the bottom', 1440, 480], ['small laptop with DevTools docked at the bottom', 1280, 360], ['DevTools docked at the right', 960, 800]]) {
  test(`desktop layout: ${name} (${w}x${h}) keeps a usable map and no page scroll`, async ({ page }) => {
    test.skip(isMobile(page), 'desktop layout only');
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const wrap = document.getElementById('chart-wrap');
      return { mapH: r('#map').height, mapW: r('#map').width, chartH: r('#chart-wrap').height, sideW: r('#side').width, pageScroll: document.documentElement.scrollHeight > innerHeight + 1,
               hScroll: document.documentElement.scrollWidth > innerWidth, chartScrolls: wrap.scrollHeight > wrap.clientHeight, mapBelowHeader: r('#map').top >= r('#topbar').bottom - 1 };
    });
    expect(m.mapH, 'map height').toBeGreaterThanOrEqual(140);
    expect(m.mapW, 'map width').toBeGreaterThanOrEqual(400);
    expect(m.pageScroll, 'the page itself must not scroll').toBe(false);
    expect(m.hScroll, 'no horizontal scroll').toBe(false);
    expect(m.mapBelowHeader).toBe(true);
    // the chart stays reachable: if its row is shorter than the chart, it scrolls inside its own box
    if (m.chartScrolls) expect(m.chartH).toBeGreaterThanOrEqual(100);
    // a bar is still clickable and the panel opens
    await page.locator('#chart-wrap').evaluate((e) => e.scrollTo(0, 0));
    await page.locator('#chart .hit').nth(3).click({ force: true });
    await expect(page.locator('#detail .big b')).toBeVisible();
    // the city view too
    await page.locator('#back-to-city').click();
    await page.waitForFunction(() => document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
    expect(await page.evaluate(() => document.getElementById('map').getBoundingClientRect().height)).toBeGreaterThanOrEqual(200);
  });
}

// ---------------------------------------------------------------- hexagon hover details and click-to-zoom
// a visible hexagon whose centre is reachable on the canvas (not under the header or the sheet); returns its screen point and feature properties
const hexPoint = (page) => page.evaluate(() => {
  const m = window.__map, r = m.getCanvas().getBoundingClientRect();
  const feats = m.queryRenderedFeatures({ layers: ['hex-fill'] }).filter((f) => f.properties.n >= 3).sort((a, b) => b.properties.n - a.properties.n);
  for (const f of feats) {
    const ring = f.geometry.coordinates[0], cx = ring.slice(0, 6).reduce((s, p) => s + p[0], 0) / 6, cy = ring.slice(0, 6).reduce((s, p) => s + p[1], 0) / 6;
    const s = m.project([cx, cy]), el = document.elementFromPoint(r.x + s.x, r.y + s.y);
    if (!el || !el.classList.contains('maplibregl-canvas')) continue;
    const hit = m.queryRenderedFeatures(s, { layers: ['hex-fill'] })[0];
    if (hit && hit.properties.c === f.properties.c) return { x: s.x, y: s.y, n: f.properties.n, c: f.properties.c, lon: cx, lat: cy };
  }
  return null;
});

test('city map: hovering a hexagon shows its details under the current filters; leaving hides them', async ({ page }) => {
  test.skip(isMobile(page), 'hover needs a mouse; touch devices tap to zoom (next test)');
  await openCity(page);
  const hp = await hexPoint(page);
  expect(hp, 'a hexagon is reachable').not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  const tip = page.locator('#maptip');
  await expect(tip).toBeHidden();
  await page.mouse.move(box.x + hp.x, box.y + hp.y);
  await expect(tip).toBeVisible();
  await expect(tip.locator('b').first()).toHaveText(`${hp.n.toLocaleString('en-CA')} collisions`);
  const nums = await tip.locator('ul:not(.mt-top) li b').allTextContents();
  expect(nums.length).toBe(4);
  expect(nums.map((x) => Number(x.replace(/,/g, ''))).reduce((a, b) => a + b, 0), 'severity rows add up to the hexagon count').toBe(hp.n);
  await expect(tip).toContainText('Road users:'); await expect(tip).toContainText('intersection'); await expect(tip).toContainText('Click to zoom in to street level');
  // the busiest intersections are named once the names file has arrived (fetched lazily by this first hover)
  const names = new Set(JSON.parse(readFileSync(new URL('../../frontend/data/city/2025.names.json', import.meta.url), 'utf8')).names);
  await expect(tip.locator('.mt-top li').first()).toBeVisible({ timeout: 15_000 });
  const tops = await tip.locator('.mt-top li').evaluateAll((l) => l.map((x) => ({ name: x.querySelector('span').textContent, n: Number(x.querySelector('b').textContent.replace(/,/g, '')) })));
  expect(tops.length).toBeGreaterThanOrEqual(1); expect(tops.length).toBeLessThanOrEqual(3);
  for (const t of tops) expect(names.has(t.name), `"${t.name}" is a real intersection name`).toBe(true);
  expect(tops.every((t, i) => i === 0 || t.n <= tops[i - 1].n), 'busiest first').toBe(true);
  expect(tops.reduce((a, t) => a + t.n, 0), 'listed counts never exceed the hexagon total').toBeLessThanOrEqual(hp.n);
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('2025.names.json')).length), 'names fetched once').toBe(1);
  expect(await page.evaluate(() => window.__map.getCanvas().style.cursor)).toBe('pointer');
  expect(await page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['hex-hover'] }).length), 'hovered hexagon is outlined').toBeGreaterThan(0);
  // the tooltip stays inside the map
  const inside = await page.evaluate(() => { const t = document.getElementById('maptip').getBoundingClientRect(), m = document.getElementById('map').getBoundingClientRect(); return t.left >= m.left && t.right <= m.right && t.top >= m.top && t.bottom <= m.bottom; });
  expect(inside).toBe(true);
  // a filter change refreshes it: move away and back to see the new numbers
  await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click();
  await page.waitForFunction(() => window.__map.loaded());
  await expect(tip).toBeHidden();                               // stale numbers are never left on screen
  const hp2 = await hexPoint(page);
  await page.mouse.move(box.x + hp2.x, box.y + hp2.y);
  await expect(tip).toBeVisible();
  await expect(tip.locator('b').first()).toHaveText(`${hp2.n.toLocaleString('en-CA')} collision${hp2.n === 1 ? '' : 's'}`);
  const kiNums = (await tip.locator('ul:not(.mt-top) li b').allTextContents()).map((x) => Number(x.replace(/,/g, '')));
  expect(kiNums[2] + kiNums[3], 'fail to remain and property damage are filtered out').toBe(0);
  // leaving the map hides it
  await page.mouse.move(box.x + box.width + 100, box.y + box.height / 2);
  await expect(tip).toBeHidden();
});

test('city map: clicking a hexagon zooms in to street level (circles shown, centred on it); the intersection panel then works', async ({ page }) => {
  await openCity(page);
  const hp = await hexPoint(page);
  expect(hp).not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + hp.x, box.y + hp.y);
  await page.waitForFunction(() => window.__map.getZoom() >= 14.8, null, { timeout: 15_000 });
  await page.waitForFunction(() => !window.__map.isMoving(), null, { timeout: 15_000 });
  await page.waitForFunction(() => window.__map.loaded());
  expect(await page.evaluate(() => document.body.dataset.cityCircles)).toBe('true');
  const z = await page.evaluate(() => window.__map.getZoom());
  expect(z).toBeGreaterThanOrEqual(14.8); expect(z).toBeLessThanOrEqual(17.01);
  // the hexagon is in view, clear of the header and of the mobile sheet, near the middle of the VISIBLE map (the camera centres it above the sheet on phones)
  const v = await page.evaluate(([lon, lat]) => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect(), s = m.project([lon, lat]);
    const top = Math.max(r.top, document.getElementById('topbar').getBoundingClientRect().bottom), sheet = document.getElementById('sheet').getBoundingClientRect();
    const bottom = window.matchMedia('(max-width: 800px)').matches ? sheet.top : r.bottom;
    const y = r.y + s.y, x = r.x + s.x;
    return { x, y, top, bottom, left: r.left, right: r.right, midY: (top + bottom) / 2 };
  }, [hp.lon, hp.lat]);
  expect(v.y, 'below the header').toBeGreaterThan(v.top); expect(v.y, 'above the sheet').toBeLessThan(v.bottom);
  expect(v.x).toBeGreaterThan(v.left); expect(v.x).toBeLessThan(v.right);
  expect(Math.abs(v.y - v.midY), 'near the middle of the visible map').toBeLessThan((v.bottom - v.top) * 0.2);
  expect(await rendered(page, 'city-nodes'), 'intersection circles are drawn there').toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__map.getBearing() === 0 && window.__map.getPitch() === 0)).toBe(true);
  await expect(page.locator('#maptip')).toBeHidden();
  // and a circle in that view opens the panel
  const pt = await page.evaluate(() => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect();
    for (const f of m.queryRenderedFeatures({ layers: ['city-nodes'] })) {
      const p = m.project(f.geometry.coordinates), s = { x: Math.round(p.x), y: Math.round(p.y) }, el = document.elementFromPoint(r.x + s.x, r.y + s.y);   // whole pixels (see the bar test above)
      if (el && el.classList.contains('maplibregl-canvas')) return { x: s.x, y: s.y, id: f.properties.id };
    }
    return null;
  });
  expect(pt).not.toBeNull();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).toBe(pt.id);
});

test('city map: clicking empty space (no hexagon) does nothing', async ({ page }) => {
  await openCity(page);
  const box = await page.locator('#map').boundingBox();
  const z0 = await page.evaluate(() => window.__map.getZoom());
  await page.mouse.click(box.x + 6, box.y + box.height - 6);       // bottom-left corner: lake / outside the city
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__map.getZoom())).toBeCloseTo(z0, 1);
  expect(await page.evaluate(() => window.__state.selectedIx)).toBeNull();
});

// ---------------------------------------------------------------- 3d: city map as landing page, corridor lines, back, filters carry over
// a point on a corridor line that is on screen, on the canvas (not under the header/sheet), and not within a circle's click box
const linePoint = (page, { avoidCircles = true, slug = null } = {}) => page.evaluate(([avoid, only]) => {
  const m = window.__map, r = m.getCanvas().getBoundingClientRect(), box = (s, q) => [[s.x - q, s.y - q], [s.x + q, s.y + q]];
  for (const g of m.queryRenderedFeatures({ layers: ['corr-line'] })) {
    if (only && g.properties.slug !== only) continue;
    const co = g.geometry.coordinates;
    for (let i = 1; i < co.length; i++) {
      for (const t of [0.5, 0.25, 0.75]) {
        const s = m.project([co[i - 1][0] + (co[i][0] - co[i - 1][0]) * t, co[i - 1][1] + (co[i][1] - co[i - 1][1]) * t]);
        if (s.x < 30 || s.y < 30 || s.x > r.width - 30 || s.y > r.height - 30) continue;
        const el = document.elementFromPoint(r.x + s.x, r.y + s.y);
        if (!el || !el.classList.contains('maplibregl-canvas')) continue;
        if (avoid && m.queryRenderedFeatures(box(s, 8), { layers: ['city-nodes'] }).length) continue;
        const hit = m.queryRenderedFeatures(box(s, 8), { layers: ['corr-hit'] })[0];
        if (hit && hit.properties.slug === g.properties.slug) return { x: s.x, y: s.y, slug: g.properties.slug, name: g.properties.name };
      }
    }
  }
  return null;
}, [avoidCircles, slug]);
const camera = (page) => page.evaluate(() => ({ z: window.__map.getZoom(), c: window.__map.getCenter().toArray() }));

test('city map: a corridor line shows its name on hover, a popup with the total on click, and opens the corridor view; ← City map restores the camera', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await openCity(page, { direct: true });
  await zoomTo(page, 12.8, [-79.3832, 43.6532]);
  expect(await rendered(page, 'corr-line'), 'corridor lines drawn from zoom 12').toBeGreaterThan(5);
  await zoomTo(page, 10.5);
  expect(await rendered(page, 'corr-line'), 'not at city zoom (the hexagons are clickable there)').toBe(0);
  await zoomTo(page, 12.8, [-79.3832, 43.6532]);
  const before = await camera(page);
  const lp = await linePoint(page);
  expect(lp, 'a line is reachable').not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  if (!isMobile(page)) {
    await page.mouse.move(box.x + lp.x, box.y + lp.y);
    await expect(page.locator('#maptip')).toBeVisible();
    await expect(page.locator('#maptip')).toContainText(lp.name);
    await expect(page.locator('#maptip')).toContainText('Click to open the street view');
    expect(await page.evaluate(() => window.__map.getCanvas().style.cursor)).toBe('pointer');
    expect(await page.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['corr-hover'] }).length), 'line highlighted').toBeGreaterThan(0);
  }
  await page.mouse.click(box.x + lp.x, box.y + lp.y);
  const pop = page.locator('.corr-pop');
  await expect(pop).toBeVisible();
  const idx = await getJson(page, '/data/corridors/index.json');
  const c = idx.corridors.find((x) => x.slug === lp.slug);
  await expect(pop).toContainText(lp.name); await expect(pop).toContainText(c.extent);
  await expect(pop).toContainText(`${c.counts['2025'].toLocaleString('en-CA')} collisions in 2025`);
  expect(await page.evaluate(() => window.__state.view), 'the popup alone does not change the view').toBe('city');
  await pop.locator('.popbtn').click();
  await expect(page.locator('#title-extent')).toContainText(lp.name, { timeout: 15_000 });
  expect(await page.evaluate(() => document.body.dataset.view)).toBe('corridor');
  expect(await page.evaluate(() => location.hash)).toBe(`#street/${lp.slug}`);
  expect(urls).toContain(`/data/corridors/${lp.slug}/geometry.json`); expect(urls).toContain(`/data/corridors/${lp.slug}/2025.json`);
  await expect(page.locator('#chart svg.chart')).toBeVisible(); await expect(page.locator('#back-to-city')).toBeVisible();
  await expect(page.locator('.corr-pop')).toHaveCount(0);

  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.view === 'city' && document.body.dataset.cityReady === '1');
  await page.waitForFunction(() => !window.__map.isMoving());
  expect(await page.evaluate(() => location.hash)).toBe('#city');
  const after = await camera(page);
  expect(Math.abs(after.z - before.z), 'zoom restored').toBeLessThan(0.05);
  expect(Math.abs(after.c[0] - before.c[0]) + Math.abs(after.c[1] - before.c[1]), 'centre restored').toBeLessThan(0.002);
  await expect.poll(() => rendered(page, 'hex-fill'), { timeout: 10_000, message: 'hexagons are drawn again after coming back' }).toBeGreaterThan(0);
  if (!NEW_LAYOUT) await expect(page.locator('#back-to-city')).toBeHidden();
});

test('filters carry over: set in the city map they apply in the corridor view, and the other way round', async ({ page }) => {
  await openCity(page, { direct: true });
  await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click(); await chip(page, 'users', 'ped').click();
  const cityMatched = () => page.evaluate(() => Number(document.body.dataset.cityMatched));
  await page.waitForFunction(() => Number(document.body.dataset.cityMatched) < 56969);
  const m1 = await cityMatched();
  // independent expectation for Yonge: fatal or injury collisions involving a pedestrian, from the year file
  const yonge = await getJson(page, '/data/corridors/yonge/2025.json');
  const want = yonge.collisions.filter((c) => (c.sev === 'fatal' || c.sev === 'injury') && c.ped === true).length;
  await pickCorridor(page, 'yonge');
  await expect(page.locator('#title-extent')).toContainText('Yonge Street');
  await expect(page.locator('#summary')).toHaveText(`${want.toLocaleString('en-CA')} collisions on this street`);
  for (const [k, v, on] of [['sev', 'fatal', true], ['sev', 'injury', true], ['sev', 'ftr', false], ['sev', 'pd', false], ['users', 'ped', true], ['users', 'bike', false]])
    await expect(chip(page, k, v)).toHaveAttribute('aria-pressed', String(on));
  // change the filter in the corridor view (reset), go back: the city map follows
  await showFilters(page);
  await page.locator('#filters-reset').click();
  await expect(page.locator('#summary')).toHaveText(`${yonge.collisions.length.toLocaleString('en-CA')} collisions on this street`);
  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.view === 'city');
  await expect.poll(cityMatched).toBe(56969);
  await expect(chip(page, 'sev', 'ftr')).toHaveAttribute('aria-pressed', 'true');
  // and the first filter again, city -> corridor -> city, gives the same city number
  await chip(page, 'sev', 'ftr').click(); await chip(page, 'sev', 'pd').click(); await chip(page, 'users', 'ped').click();
  await expect.poll(cityMatched).toBe(m1);
  await pickCorridor(page, 'queen'); await expect(page.locator('#title-extent')).toContainText('Queen Street');
  await page.locator('#back-to-city').click();
  await expect.poll(cityMatched).toBe(m1);
});

test('browser Back and Forward, deep links and manual address changes all work', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await openCity(page, { direct: true });
  await pickCorridor(page, 'bloor');
  await expect(page.locator('#title-extent')).toContainText('Bloor Street');
  expect(await page.evaluate(() => location.hash)).toBe('#street/bloor');
  await page.goBack();
  await page.waitForFunction(() => document.body.dataset.view === 'city');
  await expect(page.locator('#title-extent')).toContainText('All of Toronto');
  await page.goForward();
  await expect(page.locator('#title-extent')).toContainText('Bloor Street');
  // typing a corridor address by hand
  await page.evaluate(() => { location.hash = '#street/queen'; });
  await expect(page.locator('#title-extent')).toContainText('Queen Street');
  // an unknown old-form address falls back to the city map instead of failing (an unknown #street/ slug is the any-street lookup's business)
  await page.evaluate(() => { location.hash = '#corridor/nope'; });
  await page.waitForFunction(() => document.body.dataset.view === 'city');

  // a deep link opens the corridor straight away, without the city file or the lines
  const page2 = await page.context().newPage(); const urls2 = [];
  page2.on('request', (r) => urls2.push(new URL(r.url()).pathname));
  await page2.goto('/index.html#street/bloor');
  await page2.waitForFunction(() => document.body.dataset.ready === '1' && document.body.dataset.view === 'corridor');
  await expect(page2.locator('#title-extent')).toContainText('Bloor Street');
  expect(urls2.some((u) => u.includes('/data/city/') || u.endsWith('lines.json')), 'city data is not loaded for a corridor deep link').toBe(false);
  // ... and ← City map then loads it
  await page2.locator('#back-to-city').click();
  await page2.waitForFunction(() => document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
  expect(urls2.filter((u) => u.endsWith('/data/city/2025.bin')).length).toBe(1);
  // an unknown deep link lands on the city map
  const page3 = await page.context().newPage();
  await page3.goto('/index.html#corridor/does-not-exist');
  await page3.waitForFunction(() => document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
  expect(await page3.evaluate(() => document.body.dataset.view)).toBe('city');
});

test('city map: at street zoom an intersection circle wins over the corridor line under it', async ({ page }) => {
  await openCity(page, { direct: true });
  await zoomTo(page, 15.3, [-79.3806, 43.6561]);                    // Yonge & Dundas
  await page.waitForFunction(() => !window.__map.isMoving());
  const pt = await page.evaluate(() => {
    const m = window.__map, r = m.getCanvas().getBoundingClientRect(), q = (s, n, l) => m.queryRenderedFeatures([[s.x - n, s.y - n], [s.x + n, s.y + n]], { layers: [l] });
    for (const f of m.queryRenderedFeatures({ layers: ['city-nodes'] })) {
      const p = m.project(f.geometry.coordinates), s = { x: Math.round(p.x), y: Math.round(p.y) }, el = document.elementFromPoint(r.x + s.x, r.y + s.y);   // whole pixels (see the bar test above)
      if (el && el.classList.contains('maplibregl-canvas') && q(s, 8, 'corr-hit').length) return { x: s.x, y: s.y, id: f.properties.id };
    }
    return null;
  });
  expect(pt, 'a circle that sits on a corridor line').not.toBeNull();
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await expect.poll(() => page.evaluate(() => window.__state.selectedIx)).toBe(pt.id);
  await expect(page.locator('.corr-pop')).toHaveCount(0);
});

test('city map stays flat and north-up after a 3D corridor view, and the 2D / 3D choice is there every time a corridor is opened', async ({ page }) => {
  await openCity(page, { direct: true });                            // start on the city map so its camera is saved when a corridor opens
  await zoomTo(page, 12.8, [-79.3832, 43.6532]);
  await pickCorridor(page, 'yonge');
  await page.waitForFunction(() => document.body.dataset.view === 'corridor' && document.body.dataset.ready === '1');
  await expect(page.locator('#mode-toggle')).toBeVisible();
  await page.locator('#mode-toggle button[data-v="3d"]').click();
  await expect.poll(() => page.evaluate(() => window.__map.getPitch()), { timeout: 8000 }).toBeGreaterThan(40);
  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.view === 'city' && document.body.dataset.cityReady === '1', null, { timeout: 30_000 });
  await page.waitForFunction(() => !window.__map.isMoving());
  expect(Math.abs(await page.evaluate(() => window.__map.getPitch())), 'city map is flat').toBeLessThan(0.01);
  expect(Math.abs(await page.evaluate(() => window.__map.getBearing())), 'north-up').toBeLessThan(0.01);
  await expect(page.locator('#mode-toggle')).toBeHidden();           // by design: 2D / 3D belongs to the corridor view
  await expect(page.locator('#detail')).toContainText('The 2D / 3D choice and the segment chart are in the street view');
  // open a corridor again (from the search box and from a line): the toggle is back and works
  for (const how of ['search', 'line']) {
    if (how === 'search') await pickCorridor(page, 'bloor');
    else {
      await page.locator('#back-to-city').click();
      await page.waitForFunction(() => document.body.dataset.view === 'city');
      await zoomTo(page, 12.8, [-79.3832, 43.6532]);
      const lp = await linePoint(page);
      const box = await page.locator('#map').boundingBox();
      await page.mouse.click(box.x + lp.x, box.y + lp.y);
      await page.locator('.corr-pop .popbtn').click();
    }
    await page.waitForFunction(() => document.body.dataset.view === 'corridor');
    await expect(page.locator('#mode-toggle')).toBeVisible();
    await page.locator('#mode-toggle button[data-v="2d"]').click();
    expect(await page.evaluate(() => window.__map.getLayoutProperty('bins2d', 'visibility'))).toBe('visible');
    await page.locator('#mode-toggle button[data-v="3d"]').click();
    expect(await page.evaluate(() => window.__map.getLayoutProperty('bins3d', 'visibility'))).toBe('visible');
  }
});


// ---------------------------------------------------------------- 3e: names come from city/2025.names.json and must belong to the city file
const namesFile = () => JSON.parse(readFileSync(new URL('../../frontend/data/city/2025.names.json', import.meta.url), 'utf8'));
const NODE = () => [...loadTruth().nodes].sort((a, b) => b[2] - a[2])[0];

test('intersection names: the panel title is the name from the names file; the old table is gone', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await open(page);
  const node = NODE();
  await page.evaluate((id) => window.__update({ selectedIx: id }), node[0]);
  await expect(page.locator('#detail h2')).toHaveText(node[1]);
  expect(urls.some((u) => u.includes('/data/intersections/')), 'the retired per-intersection table is never requested').toBe(false);
  expect((await page.request.get('/data/intersections/2025.json')).status(), 'and it no longer exists').toBe(404);
});

test('intersection names: a names file from a different build is refused with a readable error, never wrong names', async ({ page }) => {
  const bad = namesFile(); bad.check.id_sum += 1;
  await page.route('**/data/city/2025.names.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bad) }));
  await open(page);
  await page.evaluate((id) => window.__update({ selectedIx: id }), NODE()[0]);
  const err = page.locator('#detail .error');
  await expect(err).toBeVisible({ timeout: 15_000 });
  await expect(err).toHaveText(/names file does not match the city data file[\s\S]*build_city/);
  await expect(page.locator('#detail ul.ranks')).toHaveCount(0);
});

test('intersection names: if the names file cannot be loaded the numbers and ranks still show, with a generic title', async ({ page }) => {
  await page.route('**/data/city/2025.names.json', (r) => r.fulfill({ status: 404, body: 'nope' }));
  await open(page);
  const node = NODE();
  await page.evaluate((id) => window.__update({ selectedIx: id }), node[0]);
  await expect(page.locator('#detail ul.ranks')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#detail .big b')).toHaveText(node[2].toLocaleString('en-CA'));
  await expect(page.locator('#detail h2')).not.toHaveText(node[1]);        // no wrong name is invented
});

// ---------------------------------------------------------------- polish: visitor-facing wording says "street" / "main streets", never "corridor"
const visibleWords = (page) => page.evaluate(() => {
  const out = [document.body.innerText];
  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title],option[label]')) out.push(el.getAttribute('aria-label') ?? '', el.getAttribute('placeholder') ?? '', el.getAttribute('title') ?? '', el.getAttribute('label') ?? '');
  const tip = document.getElementById('maptip'); if (tip && !tip.hidden) out.push(tip.innerText);
  return out.join('\n');
});

test('wording: no visitor-facing text, label or tooltip says "corridor" (city view, popup, tooltip, street view, panels)', async ({ page }) => {
  await openCity(page, { direct: true });
  expect(await visibleWords(page), 'city view').not.toMatch(/corridor/i);
  await expect(page.locator('#corridor-search')).toHaveAttribute('placeholder', 'Search a street or intersection');
  await expect(page.locator('#corridor-picker label')).toHaveText('Street');
  await zoomTo(page, 12.8, [-79.3832, 43.6532]);
  expect(await visibleWords(page), 'city view with lines').not.toMatch(/corridor/i);
  const lp = await linePoint(page);
  const box = await page.locator('#map').boundingBox();
  if (!isMobile(page)) { await page.mouse.move(box.x + lp.x, box.y + lp.y); await expect(page.locator('#maptip')).toContainText('Click to open the street view'); expect(await visibleWords(page), 'line tooltip').not.toMatch(/corridor/i); }
  await page.mouse.click(box.x + lp.x, box.y + lp.y);
  await expect(page.locator('.corr-pop .popbtn')).toHaveText('Open street view');
  expect(await visibleWords(page), 'popup').not.toMatch(/corridor/i);
  await page.locator('.corr-pop .popbtn').click();
  await page.waitForFunction(() => document.body.dataset.view === 'corridor' && document.body.dataset.ready === '1');
  await expect(page.locator('#summary')).toContainText('collisions on this street');
  expect(await visibleWords(page), 'street view').not.toMatch(/corridor/i);
  await page.evaluate(() => window.__update({ selectedIx: 13454250 }));
  await expect(page.locator('#detail ul.ranks')).toBeVisible({ timeout: 15_000 });
  expect(await visibleWords(page), 'intersection panel in the street view').not.toMatch(/corridor/i);
  expect(await page.evaluate(() => document.getElementById('map').getAttribute('aria-label'))).toBe('Map of collisions along the selected street');
});

// ---------------------------------------------------------------- polish: one compact header row on phones
const headerInfo = (page) => page.evaluate(() => {
  const h = document.getElementById('topbar').getBoundingClientRect();
  const vis = [...document.querySelectorAll('#topbar button, #topbar input, #topbar h1')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const rects = vis.map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.tagName, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
  return { h: h.height, bottom: h.bottom, rects, scrollW: document.documentElement.scrollWidth, innerW: innerWidth, segParent: document.getElementById('bin-toggle').closest('#chart-tools') ? 'chart' : 'header' };
});

test('phone header is one compact row in the city view and the street view; the segment toggle sits above the chart and works', async ({ page }) => {
  test.skip(!isMobile(page) || NEW_LAYOUT, 'old phone header only; nav2.spec.mjs covers the new layout');
  await openCity(page, { direct: true });
  let hi = await headerInfo(page);
  expect(hi.h, 'city view header height').toBeLessThan(64);
  for (const r of hi.rects) { expect(r.top, `${r.id} inside the header`).toBeGreaterThanOrEqual(-0.5); expect(r.bottom).toBeLessThanOrEqual(hi.bottom + 0.5); }
  expect(hi.scrollW, 'no horizontal scroll').toBeLessThanOrEqual(hi.innerW);
  await expect(page.getByRole('combobox', { name: 'Street' })).toBeVisible();          // the visually hidden label is still the input's name

  await pickCorridor(page, 'bloor');
  await page.waitForFunction(() => document.body.dataset.view === 'corridor' && document.body.dataset.ready === '1');
  hi = await headerInfo(page);
  expect(hi.h, 'street view header height').toBeLessThan(64);
  const rowTops = hi.rects.map((r) => Math.round(r.top / 4)); expect(new Set(rowTops).size, 'all header controls are on one row').toBe(1);
  expect(hi.segParent).toBe('chart');
  for (const id of ['back-to-city', 'corridor-search', 'mode-toggle'].map((x) => x)) expect(hi.rects.some((r) => r.id === id || (id === 'mode-toggle' && r.id === 'BUTTON')), `${id} is visible in the header`).toBe(true);
  // the map controls clear the header and the segment toggle is usable
  const nav = await page.evaluate(() => document.querySelector('.maplibregl-ctrl-top-right').getBoundingClientRect().top);
  expect(nav).toBeGreaterThanOrEqual(hi.bottom - 1);
  const before = await binsOf(page).count();
  await page.locator('#chart-tools #bin-toggle button[data-v="500"]').scrollIntoViewIfNeeded();
  await page.locator('#chart-tools #bin-toggle button[data-v="500"]').click();
  await expect.poll(() => binsOf(page).count()).toBeLessThan(before);
  await page.locator('#chart-tools #bin-toggle button[data-v="50"]').click();
  await expect.poll(() => binsOf(page).count()).toBeGreaterThan(before);
});

test('desktop header keeps the segment toggle in the header (the phone move does not leak)', async ({ page }) => {
  test.skip(isMobile(page), 'desktop layout only');
  await open(page);
  const hi = await headerInfo(page);
  expect(hi.segParent).toBe('header');
  expect(hi.h).toBeLessThan(90);
  await expect(page.locator('#chart-tools')).toBeHidden();
  // resizing across the breakpoint moves it and moves it back
  await page.setViewportSize({ width: 600, height: 800 });
  await expect.poll(() => headerInfo(page).then((x) => x.segParent)).toBe('chart');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => headerInfo(page).then((x) => x.segParent)).toBe('header');
});


test('city map says that the data ends at the city limits (and the words never say corridor)', async ({ page }) => {
  await openCity(page, { direct: true });
  const note = page.locator('#detail .note.limits');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Data ends at the city limits');
  await expect(note).toContainText('Mississauga');
  await expect(note).toContainText('does not mean “no collisions”');
  // it stays while the filters change and while zoomed in to the circles
  await chip(page, 'sev', 'pd').click();
  await expect(note).toBeVisible();
  await zoomTo(page, 15.2, [-79.3832, 43.6532]);
  await expect(page.locator('#detail .note.limits')).toBeVisible();
  // the street view does not carry it (the streets are all inside the city)
  await pickCorridor(page, 'yonge');
  await page.waitForFunction(() => document.body.dataset.view === 'corridor');
  await expect(page.locator('#detail .note.limits')).toHaveCount(0);
});

test('year selector: 2025 by default, 2024 on request; the street view and the city map follow the year (deep link and switching)', async ({ page }) => {
  const idx = JSON.parse(readFileSync(new URL('../../frontend/data/corridors/index.json', import.meta.url), 'utf8'));
  const y = idx.corridors.find((c) => c.slug === 'yonge').counts;
  expect(y['2024']).not.toBe(y['2025']);                                   // Yonge differs between the years (Bloor happens to be 910 in both)
  await open(page);                                                        // street view, default year
  const chips = page.locator('#year-toggle button');
  await expect(chips).toHaveText(['2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016', '2015', '2014']);   // every built year, newest first
  await expect(chips.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#summary')).toContainText(y['2025'].toLocaleString('en-CA'));
  await chooseYear(page, 2024);
  await page.waitForFunction(() => new URLSearchParams(location.search).get('years') === '2024');
  await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#summary')).toContainText(y['2024'].toLocaleString('en-CA'));
  expect(await page.evaluate(() => location.hash)).toBe('#street/yonge');  // the street stays
  // city map: the unmapped share in the footer is that year's
  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.view === 'city');
  const un = (yr) => (100 * idx.years[yr].unmapped_share).toFixed(1) + '%';
  await expect(page.locator('#footer')).toContainText(un('2024'));
  await chooseYear(page, 2025);
  await expect(page.locator('#footer')).toContainText(un('2025'));
});

test('year selector: ?year=2024 deep link; an unoffered year (2026) falls back to the newest; 2020-2022 and 2014-2019 carry a note', async ({ page }) => {
  await page.goto('/index.html?year=2024#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await expect(page.locator('#year-toggle button[aria-pressed="true"]')).toHaveText('2024');
  await expect(page.locator('#year-note')).toBeHidden();
  await page.goto('/index.html?year=2026#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await expect(page.locator('#year-toggle button[aria-pressed="true"]')).toHaveText('2025');
  await page.goto('/index.html?year=2021#city');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  await expect(page.locator('#year-toggle button[aria-pressed="true"]')).toHaveText('2021');
  await expect(page.locator('#year-note')).toContainText('not directly comparable');
});

test('year selector: the selected segment stays selected when the year changes, and shows that year\'s count', async ({ page }) => {
  await open(page);
  const count = (yr, bin) => JSON.parse(readFileSync(new URL(`../../frontend/data/corridors/yonge/${yr}.json`, import.meta.url), 'utf8')).collisions
    .filter((c) => Math.floor(c.m / 200) === bin).length;
  const bin = 2;                                                           // 400–600 m from the south end, a busy 200 m segment
  await page.evaluate((i) => window.__update({ selected: i }), bin);
  await expect(page.locator('#detail .big b')).toHaveText(String(count(2025, bin)));
  await chooseYear(page, 2024);
  await page.waitForFunction(() => new URLSearchParams(location.search).get('years') === '2024');
  await expect(page.locator('#detail .big b')).toHaveText(String(count(2024, bin)));
  expect(await page.evaluate(() => window.__state?.selected ?? null)).toBe(bin);
});

test('first screen: one sentence says what the map shows, the legend sits above Year and Filters, and the Toronto label is not drawn under the hexagons', async ({ page }) => {
  await openCity(page, { direct: true });
  const intro = page.locator('#intro-text');
  await expect(intro).toContainText('Police-reported collisions in Toronto, 2025');
  await expect(intro).toContainText('Darker hexagons mean more collisions');
  await expect(page.locator('#intro-legend .legend li')).not.toHaveCount(0);
  const y = (sel) => page.locator(sel).evaluate((e) => e.getBoundingClientRect().top);
  expect(await y('#intro-legend .legend')).toBeLessThan(await y('#year-picker'));
  expect(await y('#year-picker')).toBeLessThan(await y('#filters'));
  // the basemap's own "Toronto" city label is filtered out while the hexagons are shown, and back in the street view
  const hasFilter = () => page.evaluate(() => JSON.stringify(window.__map.getFilter('label_city')).includes('Toronto'));
  expect(await hasFilter()).toBe(true);
  await pickCorridor(page, 'yonge');
  await page.waitForFunction(() => document.body.dataset.view === 'corridor');
  expect(await hasFilter()).toBe(false);
  await expect(page.locator('#intro-text')).toContainText('Each bar is a stretch of Yonge Street');
  await expect(page.locator('#intro-legend .legend')).toHaveCount(0);
});

test('desktop layout: control panel on the left, map on the right, and the whole street is inside the visible map', async ({ page }) => {
  test.skip(isMobile(page), 'desktop layout');
  await open(page);
  const side = await page.locator('#side').boundingBox(), map = await page.locator('#map').boundingBox();
  expect(side.x + side.width).toBeLessThanOrEqual(map.x + 1);
  expect(map.x + map.width).toBeGreaterThan(page.viewportSize().width - 2);   // the map reaches the right edge
  const box = await page.evaluate(() => { const m = window.__map, p = window.__state.doc.line.map((c) => m.project(c)), el = m.getContainer();
    return { x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)), y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y)), w: el.clientWidth, h: el.clientHeight }; });
  expect(box.x0).toBeGreaterThanOrEqual(0); expect(box.y0).toBeGreaterThanOrEqual(0);
  expect(box.x1).toBeLessThanOrEqual(box.w); expect(box.y1).toBeLessThanOrEqual(box.h);
});

test('year selector: every year opens in the city map and in the street view without errors, with that year\'s totals', async ({ page }) => {
  const idx = JSON.parse(readFileSync(new URL('../../frontend/data/corridors/index.json', import.meta.url), 'utf8'));
  const { problems } = await open(page);
  for (const yr of Object.keys(idx.years).sort().reverse()) {
    await chooseYear(page, Number(yr));
    await expect(page.locator(`#year-toggle button[data-y="${yr}"]`)).toHaveAttribute('aria-pressed', 'true');
    const want = idx.corridors.find((c) => c.slug === 'yonge').counts[yr];
    await expect(page.locator('#summary'), `street ${yr}`).toContainText(want.toLocaleString('en-CA'));
    await expect(page.locator('#title-extent')).toContainText(yr);
  }
  await page.locator('#back-to-city').click();
  await page.waitForFunction(() => document.body.dataset.view === 'city');
  for (const yr of ['2014', '2019', '2022', '2025']) {
    await chooseYear(page, Number(yr));
    await page.waitForFunction((y) => document.body.dataset.cityReady === '1' && document.querySelector('#detail h2')?.textContent.includes(y), yr, { timeout: 20000 });
    await expect(page.locator('#footer')).toContainText((100 * idx.years[yr].unmapped_share).toFixed(1) + '%');
  }
  expect(problems).toEqual([]);
});
