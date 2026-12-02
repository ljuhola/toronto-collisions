// frontend/vercel.json: what Vercel will send. The CSP lists exactly the outside hosts the site uses; security headers on every page; caching per kind of file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../frontend/vercel.json', import.meta.url), 'utf8'));
const all = Object.fromEntries(cfg.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]));
const rule = (src) => Object.fromEntries((cfg.headers.find((h) => h.source === src)?.headers ?? []).map((h) => [h.key, h.value]));

test('the CSP allows only this site plus OpenFreeMap, Photon and OSRM (no CDN, no third-party analytics host: Web Analytics is same-origin), and nothing is framed or embedded', () => {
  const csp = all['Content-Security-Policy'];
  const hosts = [...csp.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(hosts, ['photon.komoot.io', 'router.project-osrm.org', 'tiles.openfreemap.org']);
  for (const d of ["default-src 'self'", "script-src 'self';", "object-src 'none'", "base-uri 'self'", "form-action 'none'", "frame-ancestors 'none'"]) assert.ok(csp.includes(d), d);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline|\*/);
  assert.match(csp, /connect-src 'self' https:\/\/tiles\.openfreemap\.org https:\/\/router\.project-osrm\.org https:\/\/photon\.komoot\.io;/);
});

test('every page carries the security headers', () => {
  assert.equal(all['X-Content-Type-Options'], 'nosniff');
  assert.equal(all['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(all['X-Frame-Options'], 'DENY');                         // old browsers; the CSP's frame-ancestors covers the rest
  assert.equal(all['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.match(all['Permissions-Policy'], /geolocation=\(\)/);
  assert.match(all['Permissions-Policy'], /camera=\(\)/);
  assert.match(all['Permissions-Policy'], /microphone=\(\)/);
});

test('caching: data an hour in the browser and a day on the CDN (a deploy clears the CDN), scripts and styles revalidate after 5 minutes, the vendored library a day', () => {
  assert.equal(rule('/data/(.*)')['Cache-Control'], 'public, max-age=3600, s-maxage=86400');
  assert.equal(rule('/(js|css)/(.*)')['Cache-Control'], 'public, max-age=300, must-revalidate');
  assert.equal(rule('/vendor/(.*)')['Cache-Control'], 'public, max-age=86400, must-revalidate');
});
