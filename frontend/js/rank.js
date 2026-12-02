// Rank wording. Pure functions (no DOM, no imports) so node --test can check every case.
// Ranks come from the pipeline as competition ranks ("1224"): [rank, tied_count], rank = 1 + number of strictly larger values.

/** A tie group larger than this is described as a share of the ranked intersections instead of an exact position. */
export const BIG_TIE = 20;

const fmt = (n) => Number(n).toLocaleString('en-CA');

export function ordinal(n) {
  const r100 = n % 100;
  if (r100 >= 11 && r100 <= 13) return `${fmt(n)}th`;
  return `${fmt(n)}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
}

/**
 * @param rank   competition rank (1 = highest count)
 * @param tied   how many intersections share that rank (this one included)
 * @param ranked how many intersections have at least one of the thing being ranked
 * @param value  this intersection's count (shown when it is one of a huge tie group)
 * @param unit   what is being counted, {one, many}: "collision" / "collisions", "pedestrian collision" / ..., so "at 2" reads "at 2 collisions"
 * @returns e.g. "312th of 9,620", "tied 312th of 9,620", "top 62% (tied with 1,997 others at 1 collision)", "lowest group (tied with 1,997 others at 1 collision)"
 */
export function describeRank(rank, tied, ranked, value, unit = { one: 'collision', many: 'collisions' }) {
  if (tied <= 1) return `${ordinal(rank)} of ${fmt(ranked)}`;
  if (tied <= BIG_TIE) return `tied ${ordinal(rank)} of ${fmt(ranked)}`;
  const worst = rank + tied - 1;                       // every member of the group is within this position
  const pct = Math.min(100, Math.max(1, Math.ceil((100 * worst) / ranked)));
  const others = `tied with ${fmt(tied - 1)} others at ${fmt(value)} ${value === 1 ? unit.one : unit.many}`;
  return pct >= 100 ? `lowest group (${others})` : `top ${pct}% (${others})`;
}

/** The four ranked metrics, in display order; `ki` (fatal + injury) is the headline. */
export const RANK_METRICS = [
  { key: 'ki', label: 'Fatal + injury collisions', population: 'intersections with a fatal or injury collision', unit: { one: 'fatal or injury collision', many: 'fatal or injury collisions' }, value: (sev) => sev[0] + sev[1] },
  { key: 'all', label: 'All collisions', population: 'intersections with a collision', unit: { one: 'collision', many: 'collisions' }, value: (sev) => sev.reduce((a, b) => a + b, 0) },
  { key: 'ped', label: 'Pedestrian collisions', population: 'intersections with a pedestrian collision', unit: { one: 'pedestrian collision', many: 'pedestrian collisions' }, value: (sev, user) => user[0] },
  { key: 'bike', label: 'Cyclist collisions', population: 'intersections with a cyclist collision', unit: { one: 'cyclist collision', many: 'cyclist collisions' }, value: (sev, user) => user[1] },
];
