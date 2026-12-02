import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickCount, trafficRate, fmtRate, dayName, MIN_COLLISIONS } from '../frontend/js/traffic.js';

const traffic = JSON.parse(readFileSync(new URL('../frontend/data/traffic.json', import.meta.url), 'utf8'));
const jameson = traffic.counts['13468970'];                       // Lake Shore Blvd W & Jameson Ave: 2013, 2017 (Tue), 2017 (Sat)

test('recent = within three years of the selected period; Lake Shore & Jameson (latest count 2017) has none for 2025 or 2023-2025', () => {
  assert.equal(pickCount(jameson, [2025]), null);
  assert.equal(pickCount(jameson, [2023, 2024, 2025]), null);
  assert.equal(pickCount(jameson, [2020, 2021]).year, 2017, '2020 - 3 = 2017: the edge is inside');
  assert.equal(pickCount(jameson, [2021, 2022]), null);
});

test('the window is [first - 3, last + 3]: edges are inside, one more year is outside', () => {
  const one = [[2017, 3, 1, 10000]];
  assert.ok(pickCount(one, [2020]), '2017 is 3 before 2020');
  assert.equal(pickCount(one, [2021]), null);
  assert.ok(pickCount(one, [2014]), '2017 is 3 after 2014');
  assert.equal(pickCount(one, [2013]), null);
  assert.ok(pickCount(one, [2014, 2025]), 'a 12-year selection reaches back and forward');
});

test('2014-2019 and 2014-2025 use the Tuesday 2017 count at Jameson (nearest the middle, a typical weekday), not the Saturday one', () => {
  for (const years of [[2014, 2015, 2016, 2017, 2018, 2019], Array.from({ length: 12 }, (_, i) => 2014 + i)]) {
    const c = pickCount(jameson, years);
    assert.equal(c.year, 2017); assert.equal(dayName(c.dow), 'Tuesday'); assert.equal(c.daily, 20813);
  }
});

test('choice among counts: Tue-Thu before Mon/Fri before weekend; then nearest the middle of the years; then the later year', () => {
  const l = [[2023, 6, 1, 9], [2022, 1, 0, 8], [2021, 3, 0, 7], [2024, 3, 0, 6]];
  assert.equal(pickCount(l, [2023]).daily, 6, 'Tue-Thu 2024 (1 away) beats Tue-Thu 2021 (2 away)');
  assert.equal(pickCount([[2022, 1, 0, 8], [2023, 6, 1, 9]], [2023]).daily, 8, 'a Monday beats a Saturday even if the Saturday is nearer');
  assert.equal(pickCount([[2022, 3, 0, 5], [2024, 3, 0, 4]], [2023]).daily, 4, 'equally near: the later');
  assert.equal(pickCount([[2023, 6, 1, 9]], [2023]).daily, 9, 'a weekend count is the last resort, still used (the panel names the day)');
  assert.equal(pickCount([], [2025]), null); assert.equal(pickCount(undefined, [2025]), null);
});

test('the rate: collisions / (weekday volume x 365 x years selected) per million; ellesmere & kennedy 2025 is about 6', () => {
  const r = trafficRate({ counts: [[2025, 3, 1, 86363]], years: [2025], collisions: 190, lotFlag: false });
  assert.equal(r.status, 'rate'); assert.ok(Math.abs(r.rate - 190 / (86363 * 365 / 1e6)) < 1e-9); assert.equal(fmtRate(r.rate), '6.0');
  const two = trafficRate({ counts: [[2025, 3, 1, 86363]], years: [2024, 2025], collisions: 380, lotFlag: false });
  assert.ok(Math.abs(two.rate - r.rate) < 1e-9, 'twice the collisions over twice the years is the same rate');
});

test('what is shown, in order: parking-lot flag, no recent count, too few collisions, then the rate', () => {
  const counts = [[2025, 3, 1, 50000]];
  assert.equal(trafficRate({ counts, years: [2025], collisions: 200, lotFlag: true }).status, 'lot');
  assert.equal(trafficRate({ counts: undefined, years: [2025], collisions: 200, lotFlag: true }).status, 'lot', 'the flag speaks about the collisions: it wins even with no count');
  assert.equal(trafficRate({ counts: undefined, years: [2025], collisions: 200, lotFlag: false }).status, 'nocount');
  const old = trafficRate({ counts: [[2017, 3, 0, 20000]], years: [2025], collisions: 256, lotFlag: false });
  assert.equal(old.status, 'nocount'); assert.equal(old.latest, 2017);
  assert.equal(trafficRate({ counts, years: [2025], collisions: MIN_COLLISIONS - 1, lotFlag: false }).status, 'few');
  assert.equal(trafficRate({ counts, years: [2025], collisions: MIN_COLLISIONS, lotFlag: false }).status, 'rate');
});

test('rounding: two significant figures', () => {
  for (const [x, want] of [[6.04, '6.0'], [5.96, '6.0'], [9.96, '10'], [24.3, '24'], [33.7, '34'], [118, '120'], [0.84, '0.8']]) assert.equal(fmtRate(x), want, String(x));
});

test('the committed traffic file: counts only at intersections, plausible volumes, weekday and hours codes in range, sorted by year', () => {
  assert.equal(traffic.v, 1); assert.deepEqual(traffic.factors, { eight_of_fourteen: 0.6, fourteen_of_weekday: 0.84 });
  let n = 0;
  for (const [id, list] of Object.entries(traffic.counts)) {
    assert.match(id, /^\d+$/);
    let prev = 0;
    for (const [year, dow, hours, daily] of list) { n++; assert.ok(year >= 2011 && year <= 2027 && year >= prev); prev = year; assert.ok(dow >= 0 && dow <= 6 && (hours === 0 || hours === 1)); assert.ok(daily > 0 && daily < 400000, `${id}: ${daily}`); }
  }
  assert.ok(n > 13000 && n < 15000, String(n));
});
