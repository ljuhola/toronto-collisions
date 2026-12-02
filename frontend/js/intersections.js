// Intersection detail panel: counts by severity and road user, hour of day, and city-wide ranks, all following the sidebar filters.
import { escapeHtml, fmtInt, fmtPct, SEV_COLOR, SEV_COUNT_LABEL, USER_LABEL } from './util.js';
import { SEVERITIES, USERS } from './binning.js';
import { hourChart } from './panel.js';
import { describeRank, RANK_METRICS } from './rank.js';
import { labelSelection, avgSuffix } from './yearsel.js';
import { ratesHtml } from './trafficui.js';
import { nodeIndex, metricsFor, detail, lotFlag, describeFilter, isDefaultFilter, METRICS } from './nodestats.js';

let backLabel = null;   // set by renderIntersection: "Back to the list" while the ranking tab is open
const back = (hasBin) => `<button type="button" class="linkbtn back" data-act="back">← ${backLabel ?? (hasBin ? 'Back to segment' : 'Close')}</button>`;

export function renderIntersectionLoading(el) {
  el.innerHTML = '<h2>Intersection</h2><p class="muted">Loading intersection data…</p>';
}

const RANK_LABEL = {
  plain: { ki: 'Fatal + injury collisions', all: 'All collisions', ped: 'Pedestrian collisions', bike: 'Cyclist collisions' },
  filtered: { ki: 'Fatal + injury collisions among them', all: 'All matching collisions', ped: 'Involving a pedestrian', bike: 'Involving a cyclist' },
};

/**
 * @param city   decoded city file (all numbers come from it)
 * @param names  display names in the city file's node order (or null if the names file could not be loaded: a generic label is used)
 */
export function renderIntersection(el, { city, names, id, doc, hasBin, filters, error, toList = false, rates = null, fallbackName = null }) {
  backLabel = toList ? 'Back to the list' : null;
  const where = doc?.name ?? 'Toronto';
  if (error || !city) {
    const label = doc?.intersections.find((i) => i.id === id)?.name ?? 'Intersection';
    el.innerHTML = `${back(hasBin)}<h2>${escapeHtml(label)}</h2><p class="error" role="alert">${escapeHtml(error?.message ?? 'Intersection data could not be loaded.')}</p>`;
    return;
  }
  const idx = nodeIndex(city, id);
  const label = (idx >= 0 ? names?.[idx] : null) ?? fallbackName ?? doc?.intersections.find((i) => i.id === id)?.name ?? 'Intersection';
  const yrs = city.years ?? [city.year], year = labelSelection(yrs), nY = yrs.length, snap = city.snapM, plain = isDefaultFilter(filters), filterText = describeFilter(filters);
  const caveat = `<p class="muted small">Almost every collision in the police data is located at an intersection, so a collision shown here may have happened nearby, for example mid-block. We count every ${year} collision
    snapped to this intersection, that is located within ${snap} m of it. Counts and ranks cover all of Toronto, are for ${year} only and follow the filters.</p>`;
  if (idx < 0) {
    el.innerHTML = `${back(hasBin)}<h2>${escapeHtml(label)}</h2><p class="range">${escapeHtml(where)} · ${year}</p>
      <p class="big" data-none><b>No collisions</b> in ${year}</p>
      <p class="muted small">This intersection has collisions in other years: choose them in the Years control.</p>`;
    return;
  }
  const d = detail(city, idx, filters), mx = metricsFor(city, filters), lot = lotFlag(city, idx);

  const sevRows = SEVERITIES.map((s, k) => `<li class="${filters.sev.includes(s) ? '' : 'muted'}"><i class="sw" style="background:${SEV_COLOR[s]}"></i><span>${escapeHtml(SEV_COUNT_LABEL[s])}${filters.sev.includes(s) ? '' : ' (filtered out)'}</span><b>${fmtInt(d.sev[k])}</b></li>`).join('');
  const userRows = USERS.map((u, k) => `<li><span>${escapeHtml(USER_LABEL[u])}</span><b>${fmtInt(d.user[k])}</b></li>`).join('');
  const unknown = d.user[4] ? `<li class="muted"><span>Road users not recorded</span><b>${fmtInt(d.user[4])}</b></li>` : '';

  const labels = plain ? RANK_LABEL.plain : RANK_LABEL.filtered;
  // Rows that say exactly the same (same rank, tie size, population and count) are merged into one, so a filter does not
  // repeat one line three times: "All matching collisions · also: fatal + injury, involving a pedestrian". A merged row counts "collisions".
  const unitOf = (key) => RANK_METRICS.find((x) => x.key === key).unit;
  const entries = METRICS.map((m) => {
    const r = mx.rankOf(m.key, idx), v = mx.values[m.key][idx], n = mx.ranked[m.key];
    return { key: m.key, r, v, n, sig: r ? `${r[0]}|${r[1]}|${n}|${v}` : n === 0 ? 'none-filter' : 'none-here' };
  });
  const groups = [];
  for (const e of entries) {
    const g = groups.find((x) => x.sig === e.sig);
    if (g) g.keys.push(e); else groups.push({ sig: e.sig, keys: [e] });
  }
  const rankRows = groups.map((g) => {
    const first = g.keys[0], merged = g.keys.length > 1;
    const lead = g.keys.find((e) => e.key === 'all') ?? first;                 // a merged row leads with the most general label
    const text = first.r
      ? `<b>${escapeHtml(describeRank(first.r[0], first.r[1], first.n, first.v, merged ? unitOf('all') : unitOf(first.key)))}</b>`
      : `<span class="muted">${first.n === 0 ? 'none match this filter' : 'none here'}</span>`;
    const also = merged ? `<span class="also muted">also: ${g.keys.filter((e) => e !== lead).map((e) => escapeHtml(labels[e.key].toLowerCase())).join(', ')}</span>` : '';
    return `<li class="${g.keys.some((e) => e.key === 'ki') ? 'headline' : ''}" data-rank="${g.keys.map((e) => e.key).join(' ')}"><span class="rl"><span class="rl-name">${escapeHtml(labels[lead.key])}</span>${also}</span>${text}</li>`;
  }).join('');

  const context = d.matched === d.unfiltered ? `<span class="muted">in ${year}${avgSuffix(d.matched, nY)}</span>` : `<span class="muted">match the filters, of ${fmtInt(d.unfiltered)} here in ${year}${avgSuffix(d.matched, nY)}</span>`;
  const none = d.matched === 0 && d.unfiltered > 0 ? '<p class="muted">No collision at this intersection matches the filters.</p>' : '';
  const lotNote = lot.flag
    ? `<p class="note" role="note">Many of these collisions may have happened in a nearby parking lot rather than on the street. <span class="muted">${escapeHtml(fmtPct(lot.ftrShare, 0))} of all ${fmtInt(lot.total)} collisions here are fail to remain, with few injuries, which is typical of parking lots.</span></p>`
    : '';
  const userFilterNote = filters.users.length ? '<p class="muted small">A road-user filter counts a collision only when that road user is recorded as involved; collisions with unrecorded road users do not match.</p>' : '';

  el.innerHTML = `
    ${back(hasBin)}
    <h2>${escapeHtml(label)}</h2>
    <p class="range">${escapeHtml(where)} · ${year}</p>
    <p class="big"><b>${fmtInt(d.matched)}</b> collision${d.matched === 1 ? '' : 's'} ${context}</p>
    ${none}${lotNote}
    ${rates ? ratesHtml(rates, { id, years: yrs, yearLabel: year, collisions: d.unfiltered, filtersActive: !plain, lotFlag: lot.flag }) : ''}
    <h3>Rank among Toronto intersections</h3>
    <p class="rankfilter" data-filter="${plain ? 'none' : 'active'}">Counting only: <b>${escapeHtml(filterText)}</b>.</p>
    <ul class="rows ranks">${rankRows}</ul>
    <p class="muted small">Ranks compare each intersection with every other in the city under the same filter. Ties share the best position; 1st is the highest count.</p>${userFilterNote}
    <h3>Severity</h3><ul class="rows">${sevRows}</ul>
    <h3>Road users involved</h3><ul class="rows">${userRows}${unknown}</ul>
    <p class="muted small">A collision can involve several road users, so these rows can add up to more than the total.</p>
    <h3>Hour of day</h3>${hourChart(d.hours)}
    ${caveat}`;
}
