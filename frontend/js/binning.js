// Pure binning. The ONLY place collisions are binned along a street (one bin size per view).
export const SEVERITIES = ['fatal', 'injury', 'ftr', 'pd']; // worst first
export const USERS = ['ped', 'bike', 'moto', 'auto'];

/** Does one collision pass the filters? Unknown (null) road-user flags never match a user filter. */
export function passes(c, filters) {
  if (!filters.sev.includes(c.sev)) return false;
  if (filters.users.length === 0) return true;
  return filters.users.some((u) => c[u] === true);
}

/**
 * Bin collisions along a corridor.
 * Returns EVERY bin (including empty ones) so bin index `i` is a stable identity
 * (never `.filter().map((x, i) => …)` with `i` as an identity: capture the original index first). Each bin keeps `items`: indices into the ORIGINAL `collisions` array,
 * captured before any filtering.
 * m === totalM falls in the last bin; the last bin may be partial.
 */
export function binCollisions(collisions, totalM, binM, filters) {
  if (!(binM > 0) || !(totalM > 0)) throw new RangeError('binM and totalM must be positive');
  const n = Math.max(1, Math.ceil(totalM / binM));
  const bins = [];
  for (let i = 0; i < n; i++) {
    bins.push({
      i, start: i * binM, end: Math.min((i + 1) * binM, totalM), count: 0,
      sev: { fatal: 0, injury: 0, ftr: 0, pd: 0 },
      user: { ped: 0, bike: 0, moto: 0, auto: 0 }, unknown: 0, // unknown = all four flags null
      worst: null, items: [],
    });
  }
  collisions.forEach((c, idx) => {          // idx captured from the original array
    if (!passes(c, filters)) return;
    const i = Math.min(Math.floor(c.m / binM), n - 1);
    const b = bins[Math.max(0, i)];
    b.count++;
    b.sev[c.sev]++;
    for (const u of USERS) if (c[u] === true) b.user[u]++;
    if (USERS.every((u) => c[u] === null)) b.unknown++;
    b.items.push(idx);
  });
  for (const b of bins) b.worst = SEVERITIES.find((s) => b.sev[s] > 0) ?? null;
  return bins;
}
