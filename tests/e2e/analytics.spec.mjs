// Vercel Web Analytics (plain HTML, same-origin): the script tags, the CSP, and what a page view carries. The e2e server stands in for Vercel's script
// (it exists only on Vercel): it applies the queued beforeSend and posts a page view to /_vercel/insights/view.
import { test, expect } from './fixtures.mjs';

for (const [url, name] of [['/index.html', 'the map'], ['/about.html', 'the About page']]) {
  test(`${name} loads the analytics queue file and then the deferred same-origin script`, async ({ page }) => {
    await page.goto(url);
    const tags = await page.evaluate(() => [...document.scripts].map((s) => ({ src: s.getAttribute('src'), defer: s.defer, inline: !s.src })));
    expect(tags.filter((t) => t.inline), 'the CSP blocks inline scripts: none may be added').toEqual([]);
    const q = tags.findIndex((t) => t.src === 'js/analytics.js'), v = tags.findIndex((t) => t.src === '/_vercel/insights/script.js');
    expect(q).toBeGreaterThanOrEqual(0); expect(v).toBeGreaterThan(q);
    expect(tags[v].defer).toBe(true);
  });
}

test('a page view goes only to this site (/_vercel/insights/view) and carries no query string and no #hash (no map position, years, street or route points)', async ({ page }) => {
  const hosts = new Set(), views = [];
  page.on('request', (r) => { const u = new URL(r.url()); hosts.add(u.host); if (u.pathname === '/_vercel/insights/view') views.push(r.postData()); });
  await page.goto('/index.html?pos=43.7,-79.4,12&years=2024,2025#route/43.65,-79.38/43.7,-79.4');
  await expect.poll(() => views.length).toBeGreaterThan(0);
  const url = JSON.parse(views[0]).url;
  expect(url).toMatch(/\/index\.html$/);
  expect(url).not.toMatch(/[?#]/);
  expect(views.join(' ')).not.toMatch(/43\.65|43\.7|years|pos=/);
  expect([...hosts].filter((h) => !/^127\.0\.0\.1:\d+$|^localhost:\d+$|openfreemap|komoot|osrm/.test(h)), 'no new host').toEqual([]);
});

test('the analytics script sets no cookie and stores nothing in the browser', async ({ page, context }) => {
  const loaded = page.waitForResponse((r) => r.url().endsWith('/_vercel/insights/script.js'));
  await page.goto('/about.html');
  expect((await loaded).status()).toBe(200);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => ({ ls: Object.keys(localStorage), ss: sessionStorage.length, cookie: document.cookie }))).toEqual({ ls: ['tcm-welcome-closed'], ss: 0, cookie: '' });   // the fixture presets the welcome flag: nothing else
});
