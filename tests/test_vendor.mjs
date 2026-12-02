// The self-hosted MapLibre copy: pinned, unmodified, its licence travelling with it, and nothing in the page or the CSP pointing at a CDN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const F = (p) => new URL(`../frontend/${p}`, import.meta.url);
const sha384 = (p) => createHash('sha384').update(readFileSync(F(p))).digest('base64');

test('vendor/maplibre holds the pinned 5.24.1 build with its BSD-3-Clause licence beside it', () => {
  for (const f of ['maplibre-gl.js', 'maplibre-gl.css', 'LICENSE.txt']) assert.ok(existsSync(F(`vendor/maplibre/${f}`)), f);
  const lic = readFileSync(F('vendor/maplibre/LICENSE.txt'), 'utf8');
  assert.match(lic, /Copyright \(c\) 2023, MapLibre contributors/);
  assert.match(lic, /Redistributions of source code must retain the above copyright notice/);
  assert.match(lic, /Redistributions in binary form must reproduce the above copyright notice/);
  assert.equal(sha384('vendor/maplibre/maplibre-gl.js'), 'nXMl9YiLoSG5KBPTFgvxVuIqQQcqIvo0bFrvoEaGJC6r7IibIzF1S36Zbf/sKBtL');   // the unmodified 5.24.1 dist file
  assert.equal(sha384('vendor/maplibre/maplibre-gl.css'), 'uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK');
  assert.match(readFileSync(F('vendor/maplibre/maplibre-gl.js'), 'utf8').slice(0, 400), /MapLibre GL JS/);
  assert.match(readFileSync(F('vendor/maplibre/maplibre-gl.js'), 'utf8').slice(0, 400), /v5\.24\.1\/LICENSE\.txt/);   // the version in the file's own header
});

test('the page loads MapLibre from this site; the CSP has no CDN host and the About page credits the library and its licence', () => {
  const html = readFileSync(F('index.html'), 'utf8');
  assert.match(html, /<script src="vendor\/maplibre\/maplibre-gl\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="vendor\/maplibre\/maplibre-gl\.css">/);
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\/(?!www\.)/);
  const csp = JSON.parse(readFileSync(F('vercel.json'), 'utf8')).headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /style-src 'self' 'unsafe-inline';/);
  assert.doesNotMatch(csp, /unpkg/);
  const about = readFileSync(F('about.html'), 'utf8');
  assert.doesNotMatch(about, /unpkg/);
  assert.match(about, /MapLibre GL JS<\/a> 5\.24\.1 \(BSD-3-Clause/);
});
