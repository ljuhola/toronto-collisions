// "Relative to traffic": collisions per million vehicles entering an intersection, from the City's turning-movement counts. Pure functions (no DOM, no fetching): node-tested.
// Counts come from scripts/build_traffic.py as [year, weekday (0 = Sunday), hours (0 = 8, 1 = 14), typical weekday vehicles entering].

export const MIN_COLLISIONS = 50;        // fewer collisions than this in the selected period and the chance noise alone is too big to show a rate
export const WINDOW_YEARS = 3;           // a count is "recent" within this many years of the selected period
export const UNCERTAINTY_PCT = 30;       // stated next to every rate: the volume estimate is about +-25 to 35%
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (dow) => DAYS[dow] ?? '';

/** Tue-Thu counts are the typical weekday the estimate is built for; Monday and Friday are close; a weekend count is the last resort. */
const tier = (dow) => (dow >= 2 && dow <= 4 ? 0 : dow === 1 || dow === 5 ? 1 : 2);

/** The recent count to use for a selection of years, or null.
 *  Recent = the count's year lies between (first selected year - 3) and (last selected year + 3). Among those: best weekday tier first, then nearest in time
 *  to the middle of the selected years, then the later one. @param list [[year, dow, hours, daily]] @param years sorted selected years */
export function pickCount(list, years) {
  if (!list?.length || !years?.length) return null;
  const lo = years[0] - WINDOW_YEARS, hi = years[years.length - 1] + WINDOW_YEARS, mid = (years[0] + years[years.length - 1]) / 2;
  let best = null;
  for (const [year, dow, hours, daily] of list) {
    if (year < lo || year > hi) continue;
    const c = { year, dow, hours, daily, tier: tier(dow), dist: Math.abs(year - mid) };
    if (!best || c.tier < best.tier || (c.tier === best.tier && (c.dist < best.dist || (c.dist === best.dist && c.year > best.year)))) best = c;
  }
  return best;
}

/** Two significant figures: 6.04 -> "6.0", 24.3 -> "24", 118 -> "120". */
export function fmtRate(x) {
  const n = Number(x.toPrecision(2));
  return n >= 10 ? String(Math.round(n)) : n.toFixed(1);
}

/**
 * What the panel says for one intersection. Order of the rules: the parking-lot flag first (the collisions themselves are in doubt), then "no recent count", then too few collisions.
 * @param counts  the intersection's counts (or undefined)   @param years  sorted selected years   @param collisions  ALL collisions here in the selected period (filters do not apply)
 * @param lotFlag the intersection's parking-lot flag
 * @returns {status: 'lot'|'nocount'|'few'|'rate', ...}
 */
export function trafficRate({ counts, years, collisions, lotFlag }) {
  if (lotFlag) return { status: 'lot' };
  const count = pickCount(counts, years);
  if (!count) return { status: 'nocount', latest: counts?.length ? Math.max(...counts.map((c) => c[0])) : null };
  if (collisions < MIN_COLLISIONS) return { status: 'few', collisions, count };
  const vehicles = count.daily * 365 * years.length;                        // weekday volume x 365 days x the years selected (a typical-weekday estimate, not an annual average)
  return { status: 'rate', rate: collisions / (vehicles / 1e6), collisions, count, years: years.length };
}
