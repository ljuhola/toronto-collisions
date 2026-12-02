// Ranking view logic: all intersections ranked by collisions under the active filters and years. Pure functions (no DOM): node-tested.
// Values and competition ranks come from nodestats.metricsFor (the same numbers the intersection panel shows); this module sorts, searches and pages them.
import { describeRank } from './rank.js';
import { lotFlag, lotFlags, rankTools } from './nodestats.js';
import { SEV_COUNT_LABEL } from './util.js';
import { fmtAvg } from './yearsel.js';

/** The columns, in display order: one per severity, then Total. `label` is the header, `long` the full wording for screen readers and sentences (the app counts collisions). */
export const COLUMNS = [
  { key: 'fatal', label: 'Fatal', long: SEV_COUNT_LABEL.fatal, sev: 'fatal' },
  { key: 'injury', label: 'Injury', long: SEV_COUNT_LABEL.injury, sev: 'injury' },
  { key: 'pd', label: 'Property damage', long: SEV_COUNT_LABEL.pd, sev: 'pd' },
  { key: 'ftr', label: 'Fail to remain', long: SEV_COUNT_LABEL.ftr, sev: 'ftr' },
  { key: 'total', label: 'Total', long: 'Total collisions' },
];
/** The severities, in column order. The sort is the SUM of any selection of them (at least one), largest first; the default is fatal + injury (the panel's headline rank). */
export const SEV_ORDER = ['fatal', 'injury', 'pd', 'ftr'];
export const DEFAULT_SORT = { sevs: ['fatal', 'injury'], dir: 'desc' };
const colOf = (k) => COLUMNS.find((c) => c.key === k);
/** A selection in canonical order, without repeats or unknown names; empty stays empty. */
export const normSevs = (sevs) => SEV_ORDER.filter((k) => (sevs ?? []).includes(k));
export const isAllSevs = (sevs) => normSevs(sevs).length === SEV_ORDER.length;
/** "Fatal + Injury", "Injury + Fail to remain", "All severities". */
export const sortLabel = (sevs) => (isAllSevs(sevs) ? 'All severities' : normSevs(sevs).map((k) => colOf(k).label).join(' + '));
/** For sentences: "fatal + injury collisions", "all collisions". */
export const sortLong = (sevs) => (isAllSevs(sevs) ? 'all collisions' : `${normSevs(sevs).map((k) => colOf(k).label.toLowerCase()).join(' + ')} collisions`);
const WORD = { fatal: 'fatal', injury: 'injury', pd: 'property-damage', ftr: 'fail-to-remain' };
/** The unit after a count in a rank sentence: "fatal or injury collision(s)", "collision(s)" when all four. */
export function unitFor(sevs) {
  const w = normSevs(sevs).map((k) => WORD[k]), all = isAllSevs(sevs);
  const lead = all ? '' : w.length === 1 ? `${w[0]} ` : `${w.slice(0, -1).join(', ')} or ${w.at(-1)} `;
  return { one: `${lead}collision`, many: `${lead}collisions` };
}
/** The address: ?sort=fatal,injury (&dir=asc). Anything else in the value is ignored; no valid severity = the default (null). */
export function parseSort(search) {
  const q = new URLSearchParams(search), raw = q.get('sort');
  if (raw == null) return null;
  const sevs = normSevs(raw.split(',').map((x) => x.trim().toLowerCase()));
  if (!sevs.length) return null;
  return { sevs, dir: q.get('dir') === 'asc' ? 'asc' : 'desc' };
}
/** Write the selection into a query string, leaving everything else alone; the default selection is not written. */
export function withSort(search, sevs, dir) {
  const q = new URLSearchParams(search), cur = normSevs(sevs);
  q.delete('sort'); q.delete('dir');
  if (cur.join(',') !== DEFAULT_SORT.sevs.join(',') || dir === 'asc') q.set('sort', cur.join(','));
  if (dir === 'asc') q.set('dir', 'asc');
  const out = q.toString().replace(/%2C/gi, ',');
  return out ? `?${out}` : '';
}
export const PAGE = 50;

const ABBR = { street: 'st', avenue: 'ave', road: 'rd', boulevard: 'blvd', drive: 'dr', crescent: 'cres', court: 'crt', lane: 'ln', place: 'pl', parkway: 'pkwy', terrace: 'terr', trail: 'trl', square: 'sq', circle: 'cir', east: 'e', west: 'w', north: 'n', south: 's' };
/** Lower-case, no punctuation, "street" = "st", "avenue" = "ave", "east" = "e" ...: "Bloor Street West" and "bloor st w" compare equal. */
export const normText = (s) => String(s ?? '').toLowerCase().replace(/[.,'’]/g, '').replace(/[&/\-]/g, ' ').split(/\s+/).filter(Boolean).map((w) => ABBR[w] ?? w).join(' ');

/** Indices of intersections whose name matches every word of the query: a word of the query matches a name word that STARTS with it ("mar" finds "Marlee"),
 *  and a one-letter word is a direction and must be a whole word ("bloor st w" finds "Bloor St W", not "Bloor St E & Walmer Rd"). Null query = no filtering. */
export function matchNames(names, query) {
  const toks = normText(query).split(' ').filter(Boolean);
  if (!toks.length) return null;
  const out = [];
  for (let i = 0; i < names.length; i++) {
    const words = normText(names[i]).split(' ');
    if (toks.every((t) => (t.length === 1 ? words.includes(t) : words.some((w) => w.startsWith(t))))) out.push(i);
  }
  return out;
}

/** Sort intersection indices by one column. Zero rows (nothing of that kind) always come last; ties keep intersection-id order (the city file is id-ascending), so the order is stable. */
export function orderBy(values, candidates, dir) {
  const hit = [], zero = [];
  for (const i of candidates) (values[i] > 0 ? hit : zero).push(i);
  hit.sort((a, b) => (dir === 'asc' ? values[a] - values[b] : values[b] - values[a]) || a - b);
  return { ordered: hit.concat(zero), ranked: hit.length };
}

/**
 * @param city     the (merged) city object of the selection
 * @param table    severityTable(city, filters)
 * @param names    display names in node order, or null while they load
 * @param opts     {sevs (the selected severities, summed), dir, query, shown, hideLots}
 * @returns {rows, total (rows that match the search), more (rows not shown yet), hidden (likely parking-lot locations left out), needsNames}
 */
export function rankRows(city, table, names, { sevs = DEFAULT_SORT.sevs, dir = DEFAULT_SORT.dir, query = '', shown = PAGE, hideLots = false } = {}) {
  const n = city.nodes.n, years = (city.years ?? [city.year]).length, chosen = normSevs(sevs);
  const sum = new Uint32Array(n);                                                   // the sort value: the sum of the selected severities (road-user filters and years apply; the severity filter does not)
  for (const k of chosen) { const v = table.values[k]; for (let i = 0; i < n; i++) sum[i] += v[i]; }
  const tools = rankTools(sum), unit = unitFor(chosen);
  let candidates = null;
  if (query.trim()) {
    if (!names) return { rows: [], total: 0, more: 0, hidden: 0, needsNames: true };
    candidates = matchNames(names, query);
  }
  if (!candidates) {                                                               // no search: only intersections that have something in the selected severities
    candidates = [];
    for (let i = 0; i < n; i++) if (sum[i] > 0) candidates.push(i);
  }
  let hidden = 0;
  if (hideLots) { const lots = lotFlags(city); const keep = candidates.filter((i) => !lots[i]); hidden = candidates.length - keep.length; candidates = keep; }
  const { ordered } = orderBy(sum, candidates, dir);
  const rows = ordered.slice(0, shown).map((i) => {
    const values = Object.fromEntries(Object.keys(table.values).map((k) => [k, table.values[k][i]]));
    values.sort = sum[i];
    const r = tools.rankOf(i);
    return {
      i, id: city.nodes.id[i], name: names?.[i] ?? null, values,
      avg: years > 1 ? fmtAvg(values.total, years) : null,
      rank: r, rankText: r ? describeRank(r[0], r[1], tools.ranked, sum[i], unit) : null,
      lot: lotFlag(city, i),
    };
  });
  return { rows, total: ordered.length, more: Math.max(0, ordered.length - rows.length), hidden, needsNames: false };
}
