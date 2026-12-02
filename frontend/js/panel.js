// Detail panel + footer.
import { escapeHtml, fmtInt, fmtM, fmtPct, SEV_COLOR, SEV_COUNT_LABEL, USER_LABEL } from './util.js';
import { SEVERITIES, USERS } from './binning.js';
import { docPeriod, avgSuffix, labelSelection } from './yearsel.js';

export function hourChart(hours) {
  const max = Math.max(1, ...hours);
  const bars = hours.map((v, h) => {
    const bh = (v / max) * 44;
    return `<rect x="${h * 12 + 1}" y="${50 - bh}" width="10" height="${Math.max(v ? 1 : 0, bh)}" fill="${SEV_COLOR.pd}"><title>${h}:00 – ${v} collision${v === 1 ? '' : 's'}</title></rect>`;
  }).join('');
  const ticks = [0, 6, 12, 18].map((h) => `<text class="ax" x="${h * 12 + 6}" y="62" text-anchor="middle">${h}h</text>`).join('');
  return `<svg viewBox="0 0 288 66" class="hours" role="img" aria-label="Collisions by hour of day, peak ${max}">${bars}<line class="axis" x1="0" x2="288" y1="50" y2="50"/>${ticks}</svg>`;
}

export function renderDetail(el, { doc, bin, wholeStreet = false }) {
  if (!bin) {
    el.innerHTML = '<h2>Details</h2><p class="muted">Select a bar in the chart or a circle on the map to see a segment’s breakdown.</p>';
    return;
  }
  const items = bin.items.map((idx) => doc.collisions[idx]);
  const hours = Array(24).fill(0);
  for (const c of items) if (c.hour != null) hours[c.hour]++;

  const sevRows = SEVERITIES.map((s) => `<li><i class="sw" style="background:${SEV_COLOR[s]}"></i><span>${escapeHtml(SEV_COUNT_LABEL[s])}</span><b>${fmtInt(bin.sev[s])}</b></li>`).join('');
  const userRows = USERS.map((u) => `<li><span>${escapeHtml(USER_LABEL[u])}</span><b>${fmtInt(bin.user[u])}</b></li>`).join('');
  const unknown = bin.unknown ? `<li class="muted"><span>Road users not recorded</span><b>${fmtInt(bin.unknown)}</b></li>` : '';

  const inBin = doc.intersections.filter((it) => it.m >= bin.start && (it.m < bin.end || (bin.end >= doc.total_m && it.m <= bin.end)));
  const ixList = inBin.length
    ? `<ul class="plain">${inBin.map((it) => `<li><button type="button" class="linkbtn" data-ix="${Number(it.id)}">${escapeHtml(it.name)}</button> <span class="muted">${escapeHtml(fmtM(it.m))}</span></li>`).join('')}</ul>`
    : '<p class="muted">No intersection falls inside this segment.</p>';

  const gapNote = (doc.gaps ?? []).some((g) => g.from < bin.end && g.to > bin.start)
    ? '<p class="note" role="note">Part of this segment has no data (a 400-series highway or QEW, an elevated road such as the Gardiner or the Don Valley Parkway, or outside the City of Toronto), so the count is a lower bound.</p>' : '';
  el.innerHTML = `
    ${wholeStreet ? '<button type="button" class="linkbtn back" data-act="whole">← Whole street</button>' : ''}
    <h2>${escapeHtml(doc.name)}</h2>
    <p class="range">${escapeHtml(fmtM(bin.start))} – ${escapeHtml(fmtM(bin.end))} from ${escapeHtml(doc.extent.split(' – ')[0])}</p>
    ${gapNote}
    <p class="big"><b>${fmtInt(bin.count)}</b> collision${bin.count === 1 ? '' : 's'} <span class="muted">in ${escapeHtml(docPeriod(doc).label)}, with current filters${avgSuffix(bin.count, docPeriod(doc).n)}</span></p>
    <h3>Severity</h3><ul class="rows">${sevRows}</ul>
    <h3>Road users involved</h3><ul class="rows">${userRows}${unknown}</ul>
    <p class="muted small">A collision can involve several road users, so these rows can add up to more than the total.</p>
    <h3>Hour of day</h3>${hourChart(hours)}
    <h3>Intersections in this segment</h3>${ixList}`;
}

/** The street's totals, shown while no segment or intersection is selected (corridor and street views). Same format as the intersection panel: severity rows (filtered-out ones muted), road users,
 *  the per-year average for several years. Sums the bins that are already drawn (no second binning: one bin size per view), so it always agrees with the chart. */
export function renderStreetSummary(el, { doc, bins, filters }) {
  const per = docPeriod(doc), year = per.label, nY = per.n;
  const total = bins.reduce((n, b) => n + b.count, 0), unfiltered = doc.collisions.length;
  const sev = SEVERITIES.map((s) => bins.reduce((n, b) => n + b.sev[s], 0));
  const user = USERS.map((u) => bins.reduce((n, b) => n + b.user[u], 0));
  const unknownUsers = bins.reduce((n, b) => n + b.unknown, 0);
  const hours = Array(24).fill(0);
  for (const b of bins) for (const idx of b.items) { const h = doc.collisions[idx].hour; if (h != null) hours[h]++; }
  const plain = filters.sev.length === SEVERITIES.length && filters.users.length === 0;
  const sevRows = SEVERITIES.map((s, k) => `<li class="${filters.sev.includes(s) ? '' : 'muted'}"><i class="sw" style="background:${SEV_COLOR[s]}"></i><span>${escapeHtml(SEV_COUNT_LABEL[s])}${filters.sev.includes(s) ? '' : ' (filtered out)'}</span><b>${fmtInt(sev[k])}</b></li>`).join('');
  const userRows = USERS.map((u, k) => `<li><span>${escapeHtml(USER_LABEL[u])}</span><b>${fmtInt(user[k])}</b></li>`).join('');
  const unknown = unknownUsers ? `<li class="muted"><span>Road users not recorded</span><b>${fmtInt(unknownUsers)}</b></li>` : '';
  const context = plain ? `<span class="muted">in ${escapeHtml(year)}${avgSuffix(total, nY)}</span>` : `<span class="muted">match the filters, of ${fmtInt(unfiltered)} on this street in ${escapeHtml(year)}${avgSuffix(total, nY)}</span>`;
  const none = total === 0 && unfiltered > 0 ? '<p class="muted">No collision on this street matches the filters.</p>' : '';
  const gapNote = (doc.gaps ?? []).length
    ? '<p class="note" role="note">Part of this street has no data (a 400-series highway or QEW, an elevated road such as the Gardiner or the Don Valley Parkway, or outside the City of Toronto), so the counts are a lower bound.</p>' : '';
  const userFilterNote = filters.users.length ? '<p class="muted small">A road-user filter counts a collision only when that road user is recorded as involved; collisions with unrecorded road users do not match.</p>' : '';
  el.innerHTML = `
    <h2>${escapeHtml(doc.name)}</h2>
    <p class="range">${escapeHtml(doc.extent)} · ${escapeHtml(year)}</p>
    ${gapNote}
    <p class="big" data-street-total><b>${fmtInt(total)}</b> collision${total === 1 ? '' : 's'} ${context}</p>
    ${none}${userFilterNote}
    <h3>Severity</h3><ul class="rows">${sevRows}</ul>
    <h3>Road users involved</h3><ul class="rows">${userRows}${unknown}</ul>
    <p class="muted small">A collision can involve several road users, so these rows can add up to more than the total.</p>
    <h3>Hour of day</h3>${hourChart(hours)}
    <p class="muted small">Whole street, ${escapeHtml(year)}: every collision located within 25 m of the street’s line, following the filters. Select a bar in the chart or a circle on the map to see one segment or intersection.</p>`;
}

/** `years` = the selected years: the unmapped share is over all of them together. */
export function renderFooter(el, { index, years }) {
  const sel = [].concat(years), label = labelSelection(sel);
  const rows = sel.map((v) => index?.years?.[String(v)]);
  const y = rows.length && rows.every(Boolean) ? { unmapped: rows.reduce((n, r) => n + r.unmapped, 0), total: rows.reduce((n, r) => n + r.total, 0) } : null;
  if (y) y.unmapped_share = y.total ? y.unmapped / y.total : 0;
  const unmapped = y
    ? `<b>${fmtPct(y.unmapped_share)}</b> of ${label} collisions (${fmtInt(y.unmapped)} of ${fmtInt(y.total)}) have no usable location and are not shown on the map, so every count here is a lower bound.`
    : 'Some collisions have no usable location and are not shown on the map.';
  const link = (href, text) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
  el.innerHTML = `
    <p>${unmapped}</p>
    <ul class="caveats">
      <li>Almost every collision in the police data is located at an intersection, so a collision shown at an intersection may have happened nearby, for example mid-block. A segment’s counts include collisions within 25 m of the street’s line.</li>
      <li>400-series highways and the QEW are not included (OPP jurisdiction).</li>
    </ul>
    <p class="muted small">Data: ${link('https://data.tps.ca/', 'Toronto Police Service Open Data')} (Ontario Open Government Licence), ${link('https://open.toronto.ca/', 'City of Toronto Open Data')} (Open Government Licence – Toronto). Map: ${link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors')}, ${link('https://openfreemap.org/', 'OpenFreeMap')}, ${link('https://maplibre.org/', 'MapLibre')}.</p>
    <p class="small"><a href="about.html">About this map: data, caveats and privacy</a></p>`;
}
