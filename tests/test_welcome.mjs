import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WELCOME_KEY, readClosed, writeClosed, mappedTotal, extraSheetHeight } from '../frontend/js/welcome.js';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const broken = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };

test('closing the card is remembered under one key; an empty or odd value means "show the card"', () => {
  const s = memory();
  assert.equal(readClosed(s), false);
  assert.equal(writeClosed(s), true);
  assert.equal(s.m.get(WELCOME_KEY), '1');
  assert.equal(readClosed(s), true);
  s.m.set(WELCOME_KEY, 'yes'); assert.equal(readClosed(s), false);
  assert.equal(WELCOME_KEY, 'tcm-welcome-closed');
});

test('blocked, full or missing storage never throws: the card just shows', () => {
  assert.equal(readClosed(broken), false);
  assert.equal(writeClosed(broken), false);
  assert.equal(readClosed(null), false);
  assert.equal(writeClosed(null), false);
});

test('the number is the collisions with a usable location in the selected years (all of them, whatever the filters)', () => {
  const index = { years: { 2024: { total: 100, unmapped: 20 }, 2025: { total: 67551, unmapped: 10582 } } };
  assert.equal(mappedTotal(index, [2025]), 56969);
  assert.equal(mappedTotal(index, [2024, 2025]), 56969 + 80);
  assert.equal(mappedTotal(index, [2023]), null);          // a year the index lacks: no number rather than a wrong one
  assert.equal(mappedTotal(null, [2025]), null);
  assert.equal(mappedTotal(index, []), null);
});

test('the sheet is raised only as much as the card needs', () => {
  assert.equal(extraSheetHeight({ cardBottom: 268, bodyHeight: 381 }), 0);            // fits with room to spare: no change
  assert.equal(extraSheetHeight({ cardBottom: 287, bodyHeight: 300 }), 0);            // 287 + 12 = 299 <= 300: still fits
  assert.equal(extraSheetHeight({ cardBottom: 287, bodyHeight: 295 }), 4);            // short by 4 px
  assert.equal(extraSheetHeight({ cardBottom: 287.2, bodyHeight: 295 }), 5);          // rounds up
  assert.equal(extraSheetHeight({ cardBottom: 300, bodyHeight: 200, gap: 0 }), 100);
});
