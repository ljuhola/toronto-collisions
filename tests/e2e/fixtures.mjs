// Shared test fixtures. Every test gets the basemap from a local stub instead of the live OpenFreeMap servers: the page's own data and layers are what
// the tests check, and a slow or flaky tile server must not be able to hang them. (A "keeps loading" run in the full suite once hung in open() waiting for
// the live style; that was the cause of the flaky "intersection circle opens the intersection panel" test.)
// Tests that must see REAL traffic (the CSP host check in app.spec.mjs, route.live.spec.mjs) opt out with `test.use({ realBasemap: true })`.
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const STYLE = readFileSync(new URL('../fixtures/basemap/positron-stub.json', import.meta.url));

// NAV_V2 is on by default (config.js). Most specs were written for the old layout, which stays available as ?nav=off: their page.goto() gets nav=off unless the URL names nav itself.
// A spec about the new layout opts out with `test.use({ navLayout: 'default' })`; the environment variable NAV_LAYOUT=default runs every spec on the page's own default.
const NAV_ENV = process.env.NAV_LAYOUT;
export const test = base.extend({
  realBasemap: [false, { option: true }],
  navLayout: ['off', { option: true }],
  // The welcome card (new layout, city map) is closed in every test by default (the closed flag is preset in this browser context), so the specs that were written before it
  // see the panel they always saw. The card's own spec and the "stores nothing" test opt in with `test.use({ welcome: 'show' })`.
  welcome: ['closed', { option: true }],
  page: async ({ page, realBasemap, navLayout, welcome }, use) => {
    if (welcome === 'closed') await page.context().addInitScript(() => { try { localStorage.setItem('tcm-welcome-closed', '1'); } catch { /* storage blocked */ } });
    const layout = NAV_ENV ?? navLayout;
    if (layout === 'off') {
      const patch = (pg) => {
        const goto = pg.goto.bind(pg);
        pg.goto = (url, opts) => {
          if (typeof url === 'string' && /^\/index\.html/.test(url) && !/[?&]nav=/.test(url)) url = url.includes('?') ? url.replace('?', '?nav=off&') : url.replace(/^\/index\.html/, '/index.html?nav=off');
          return goto(url, opts);
        };
      };
      patch(page); page.context().on('page', patch);                                 // pages a test opens itself too
    }
    if (layout !== 'off') {                                                          // the new layout has no #back-to-city / #tab-map / #tab-top: the nav tabs do the same job
      const ALIAS = { '#back-to-city': '#nav2 [data-tab="map"]', '#tab-map': '#nav2 [data-tab="map"]', '#tab-top': '#nav2 [data-tab="top"]' };
      const alias = (pg) => { const loc = pg.locator.bind(pg); pg.locator = (sel, o) => loc(typeof sel === 'string' && ALIAS[sel] ? ALIAS[sel] : sel, o); };
      alias(page); page.context().on('page', alias);
    }
    if (!realBasemap) {
      await page.route('https://tiles.openfreemap.org/**', (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === '/styles/positron') return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: STYLE });
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });   // an empty tile
      });
    }
    await use(page);
  },
});
export const NEW_LAYOUT = (NAV_ENV ?? 'off') !== 'off';   // the whole run is on the new layout (NAV_LAYOUT=default)
export { expect };

/** In the new layout the years and filters are folded into a one-line summary on the Top list and in street views; this opens them (a no-op everywhere else and in the old layout). */
export async function showFilters(page) {
  const btn = page.locator('#top-fsum-btn');
  if (await btn.isVisible() && (await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
}

/** Select ONE year the way a visitor does on this device: a chip on desktop, the compact control's year picker on a phone. */
export async function chooseYear(page, y) {
  await showFilters(page);
  if ((page.viewportSize()?.width ?? 1000) <= 800) {
    if (await page.locator('#yc-panel').isHidden()) await page.locator('#yc-btn').click();
    await page.locator('#yc-mode [data-m="one"]').click();
    await page.locator('#yc-one').selectOption(String(y));
    await page.locator('#yc-apply').click();
  } else {
    await page.locator('#year-mode [data-m="one"]').click();
    await page.locator(`#year-toggle button[data-y="${y}"]`).click();
  }
}
