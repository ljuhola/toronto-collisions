// OPT-IN live check of route mode against the real services: LIVE_ROUTING=1 npx playwright test route.live.spec.mjs --project=desktop
// Proves in REAL network traffic that the hosts in the CSP are the hosts used (no unverified hosts in the CSP) and that the services still answer the way the code expects.
// Not part of the normal run: it calls routing.openstreetmap.de and photon.komoot.io (public services that ask for at most one request per second).
import { test, expect } from './fixtures.mjs';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
const csp = cfg.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const cspHosts = [...new Set([...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]))].sort();

test.use({ realBasemap: true });
test('live: search, route, swapped route; the hosts seen are exactly the CSP hosts and nothing was blocked', async ({ page }) => {
  test.skip(!process.env.LIVE_ROUTING, 'set LIVE_ROUTING=1 to call the real services');
  test.setTimeout(120_000);
  const hosts = new Set(), blocked = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1') hosts.add(u.hostname); });
  page.on('console', (m) => { if (/Content Security Policy|violates|Refused to/i.test(m.text())) blocked.push(m.text()); });
  await page.goto('/index.html#route');
  await page.waitForFunction(() => document.body.dataset.ready === '1' && window.__map?.isStyleLoaded());
  for (const [w, text] of [['from', 'Yonge and Bloor'], ['to', 'Union Station']]) {
    const box = page.locator(`#rp-${w}`);
    await box.pressSequentially(text, { delay: 40 });
    await expect(page.locator(`#rp-${w}-list li`).first()).toBeVisible({ timeout: 20_000 });
    await box.press('ArrowDown'); await box.press('Enter');
  }
  await page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.slug === 'route', null, { timeout: 30_000 });
  // swapping start and end is a second real request
  await page.locator('#rp-swap').click();
  await page.waitForFunction(() => window.__state.route?.status === 'ready' && window.__state.doc?.slug === 'route', null, { timeout: 30_000 });
  console.log('live hosts seen:', [...hosts].sort().join(', '));
  expect([...hosts].sort()).toEqual(cspHosts);
  expect(blocked).toEqual([]);
});
