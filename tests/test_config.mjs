import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_EMAIL, contactEmail, ENABLED_YEARS, YEAR_NOTES, availableYears, pickYear, yearNote } from '../frontend/js/config.js';

const BUILT = ['2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'];

const ALL = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014];

test('every built year 2014-2025 is offered, newest first', () => {
  assert.deepEqual([...ENABLED_YEARS].sort(), [...ALL].sort());
  assert.deepEqual(availableYears(BUILT), ALL);
  assert.deepEqual(availableYears(['2025', '2024']), [2025, 2024]);           // only what is built is offered
  assert.deepEqual(availableYears(['2026']), []);                              // a built year that is not enabled (2026 is incomplete) is not offered
  assert.deepEqual(availableYears([...BUILT, '2026']), ALL);
});

test('?year= opens that year when it is offered; anything else falls back to the newest', () => {
  const a = availableYears(BUILT);
  assert.equal(pickYear(a, ''), 2025);
  assert.equal(pickYear(a, '?year=2024'), 2024);
  assert.equal(pickYear(a, '?year=2016'), 2016);
  assert.equal(pickYear(a, '?year=1999'), 2025);
  assert.equal(pickYear(a, '?year=2026'), 2025);
  assert.equal(pickYear(a, '?year=abc'), 2025);
});

test('the not-comparable years carry a note; 2023 onwards does not', () => {
  for (const y of [2020, 2021, 2022]) assert.match(yearNote(y), /not directly comparable/);
  for (const y of [2014, 2019]) assert.match(yearNote(y), /Compare with care/);
  for (const y of [2023, 2024, 2025]) assert.equal(yearNote(y), null);
  assert.ok(YEAR_NOTES.every((n) => n.from <= n.to));
});

test('the contact email is the site address; only something that looks like an address is shown', () => {
  assert.match(CONTACT_EMAIL, /^torontocollisions\(a\)outlook\.com$/);                  // written with (a): no real address in the source
  assert.equal(contactEmail(), CONTACT_EMAIL);
  assert.equal(contactEmail('hello(a)example.org'), 'hello(a)example.org');
  for (const bad of ['', '  ', null, 'someone', 'a@b', 'a b@c.d', '<a@b.c>', 'a@b.c"onmouseover=x', 'a(b)c@d.e', 'a(a)b']) assert.equal(contactEmail(bad), null, String(bad));
  assert.equal(contactEmail(' hello@example.org '), 'hello@example.org');
});
