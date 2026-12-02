// Source-level guards for HTML built from page-address values (all text is escaped before it becomes HTML).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test("the brand link's href (the page's own path) goes through escapeHtml()", () => {
  const src = readFileSync(new URL('../frontend/js/nav.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ escapeHtml \} from '\.\/util\.js'/);
  assert.match(src, /href="\$\{escapeHtml\(location\.pathname\)\}"/);
  assert.doesNotMatch(src, /href="\$\{location\.pathname\}"/);
});
