import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hardenLinks } from '../frontend/js/attribution.js';

// A tiny stand-in for the DOM: just enough for hardenLinks (querySelectorAll, getAttribute, setAttribute).
const link = (attrs) => { const a = { ...attrs }; return { getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = v; }, attrs: a }; };

test('hardenLinks gives every link rel="noopener noreferrer", keeps target, and leaves a correct link alone', () => {
  const links = [link({ href: 'https://a.example', target: '_blank' }), link({ href: 'https://b.example', target: '_blank', rel: 'nofollow' }), link({ href: 'https://c.example', target: '_blank', rel: 'noopener noreferrer' })];
  hardenLinks({ querySelectorAll: () => links });
  for (const l of links) assert.equal(l.attrs.rel, 'noopener noreferrer');
  assert.equal(links[0].attrs.target, '_blank');
  assert.equal(links.length, 3);
});
