// City view: lazy-loads the city file, keeps the layers in step with zoom and filters, and renders the side summary + legend.
import { loadCities } from './data.js';
import { labelSelection, avgSuffix } from './yearsel.js';
import { buildGrid, aggregateCells, aggregateNodes, levelForZoom, cellDetail, CIRCLE_ZOOM, HEX_RADII } from './hexbin.js';
import * as layer from './citylayer.js';
import { escapeHtml, fmtInt, COUNT_RAMP, SEV_COLOR, SEV_LABEL, SEV_COUNT_LABEL, USER_LABEL, hasHover } from './util.js';
import { SEVERITIES, USERS } from './binning.js';

const loadedBySel = new Map(); // "2014,2015" -> { year, years, city, grid } (at most 4 kept): going back to a selection never re-downloads, re-merges or re-builds the grid
let last = null;          // what is currently drawn: { level, circles }
let lastSummary = null;

/** Load (and merge) the city files for a selection, and build the hexagon grid for the result. */
export async function ensureCity(years, index, onProgress) {
  const sel = [].concat(years), key = sel.join(',');
  if (loadedBySel.has(key)) { const e = loadedBySel.get(key); loadedBySel.delete(key); loadedBySel.set(key, e); onProgress?.(sel.length, sel.length, null); return e; }
  const missing = sel.filter((y) => !index?.city?.includes(y));
  if (missing.length) throw new Error(`There is no city data file for ${missing.join(', ')}.`);
  const city = await loadCities(sel, onProgress);
  const entry = { year: sel[sel.length - 1], years: sel, city, grid: buildGrid(city) };
  loadedBySel.set(key, entry);
  while (loadedBySel.size > 4) loadedBySel.delete(loadedBySel.keys().next().value);
  return entry;
}

export const cityBounds = (c) => {
  let a = Infinity, b = Infinity, x = -Infinity, y = -Infinity;
  for (let i = 0; i < c.nodes.n; i++) { a = Math.min(a, c.nodes.lon[i]); x = Math.max(x, c.nodes.lon[i]); b = Math.min(b, c.nodes.lat[i]); y = Math.max(y, c.nodes.lat[i]); }
  return [[a, b], [x, y]];
};

/** Redraw for the current zoom and filters. `force` redraws even if neither the level nor the circle/hex mode changed (filters changed). */
export function updateCity(map, data, filters, selectedIx, force) {
  const zoom = map.getZoom(), circles = zoom >= CIRCLE_ZOOM, level = levelForZoom(zoom);
  if (!force && last && last.level === level && last.circles === circles) return lastSummary;
  const { city, grid } = data, t0 = performance.now();
  const cells = aggregateCells(city, grid, level, filters);          // totals are the same at every level; the cells differ
  const breaks = layer.setHexData(map, grid, level, cells.counts);
  const agg = aggregateNodes(city, filters);
  const nodesShown = layer.setNodeData(map, city, agg);
  layer.setSelected(map, selectedIx);
  last = { level, circles };
  lastSummary = { level, radius: HEX_RADII[level], circles, breaks, matched: cells.matched, excludedUnknown: cells.excludedUnknown, nodesShown, ms: performance.now() - t0, year: city.year, years: city.years ?? [city.year], label: labelSelection(city.years ?? [city.year]) };
  return lastSummary;
}
export const resetLast = () => { last = null; };

const range = (breaks, i) => {
  const lo = i === 0 ? 1 : breaks[i - 1], hi = i < breaks.length ? breaks[i] - 1 : null;
  return hi === null ? `${fmtInt(lo)} or more` : lo === hi ? fmtInt(lo) : `${fmtInt(lo)} – ${fmtInt(hi)}`;
};

/** Colour legend for the intro block at the top of the side panel (always visible, also on phones). */
export function renderCityLegend(el, s) {
  const cap = s.circles ? `Worst severity at each intersection, ${escapeHtml(s.label)}` : `Collisions per hexagon, ${escapeHtml(s.label)}${s.years.length > 1 ? ' (total)' : ''}`;
  el.innerHTML = `<p class="legend-cap">${cap}</p>` + (s.circles
    ? `<ul class="legend" aria-label="Circle colour: worst severity at the intersection">${SEVERITIES.map((k) => `<li><i class="sw" style="background:${SEV_COLOR[k]}"></i>${escapeHtml(SEV_LABEL[k])}</li>`).join('')}</ul>`
    : `<ul class="legend" aria-label="Hexagon colour: collisions per hexagon">${COUNT_RAMP.slice(0, s.breaks.length + 1).map((c, i) => `<li><i class="sw" style="background:${c}"></i>${escapeHtml(range(s.breaks, i))}</li>`).join('')}</ul>`);
}

export function renderCitySummary(el, s, filters) {
  const how = s.circles
    ? `<p class="muted small">Each circle is an intersection. Size = number of collisions, colour = worst severity among them (with the current filters).</p>`
    : `<p class="muted small">Hexagons of ${s.radius} m radius (centre to corner). ${hasHover() ? 'Hover a hexagon for details; click it' : 'Tap a hexagon'} to zoom in to street level, where each intersection is a circle.</p>`;
  const unknown = filters.users.length && s.excludedUnknown
    ? `<p class="muted small"><b>${fmtInt(s.excludedUnknown)}</b> collisions with unrecorded road users are not counted while a road-user filter is on.</p>` : '';
  el.innerHTML = `<h2>Toronto · ${escapeHtml(s.label)}</h2>
    <p class="big"><b>${fmtInt(s.matched)}</b> collisions <span class="muted">match the filters${avgSuffix(s.matched, s.years.length)}</span></p>
    ${how}${unknown}
    <p class="note limits" role="note"><b>Data ends at the city limits.</b> This map only has collisions inside the City of Toronto, so the empty land beyond the boundary (Mississauga, Vaughan, Markham, Pickering and others) does not mean “no collisions”.</p>
    <p class="muted small"><i class="swline"></i> From zoom 12 the blue lines are the main streets that have a detailed view: ${hasHover() ? 'hover one, click it' : 'tap one'} to open it. The 2D / 3D choice and the segment chart are in the street view.</p>`;
}

export function renderCityLoading(el) { el.innerHTML = '<h2>Toronto</h2><p class="muted">Loading the city data…</p>'; }
export function renderCityError(el, e) { el.innerHTML = `<h2>Toronto</h2><p class="error" role="alert">${escapeHtml(e.message)}</p>`; }

/** Tooltip for one hexagon under the current filters. */
export function renderHexTip(el, data, filters, cell, names = null) {
  const d = cellDetail(data.city, data.grid, last?.level ?? 0, cell, filters);
  const sev = SEVERITIES.map((k, i) => `<li><i class="sw" style="background:${SEV_COLOR[k]}"></i><span>${escapeHtml(SEV_COUNT_LABEL[k])}</span><b>${fmtInt(d.sev[i])}</b></li>`).join('');
  const users = USERS.map((u, i) => `${escapeHtml(USER_LABEL[u])} ${fmtInt(d.user[i])}`).join(' · ');
  el.innerHTML = `<b>${fmtInt(d.matched)} collision${d.matched === 1 ? '' : 's'}</b> <span class="mt-sub">match the filters${avgSuffix(d.matched, data.years?.length ?? 1)}</span>
    <ul>${sev}</ul>
    <div class="mt-users">Road users: ${users}</div>
    <div class="mt-sub">${fmtInt(d.intersections)} intersection${d.intersections === 1 ? '' : 's'}${names ? '' : ` · the busiest has ${fmtInt(d.busiest)}`}${d.unassigned ? ` · ${fmtInt(d.unassigned)} not at an intersection` : ''}</div>
    ${names && d.top.length ? `<ul class="mt-top" aria-label="Busiest intersections">${d.top.map((t) => `<li><span>${escapeHtml(names[t.i] ?? 'Intersection')}</span><b>${fmtInt(t.n)}</b></li>`).join('')}</ul>` : ''}
    <div class="mt-hint">Click to zoom in to street level</div>`;
}
