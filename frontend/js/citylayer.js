// City map layers: hexagons (levels by zoom) and, from CIRCLE_ZOOM, clickable intersection circles. Both follow the sidebar filters.
import { CIRCLE_ZOOM, hexFeatures, rampBreaks } from './hexbin.js';
import { COUNT_RAMP, SEV_COLOR, ACCENT } from './util.js';
import { SEVERITIES } from './binning.js';

export const CITY_LAYERS = ['hex-fill', 'hex-line', 'hex-hover', 'corr-line', 'corr-hover', 'corr-hit', 'city-nodes', 'city-nodes-sel'];
export const LINES_MIN_ZOOM = 12;
const HEX_SRC = 'hex-src', NODE_SRC = 'city-node-src', LINE_SRC = 'corr-src';
const EMPTY = { type: 'FeatureCollection', features: [] };

const rampExpr = (breaks) => {
  // ['step', n, c0, b1, c1, ...]; with fewer breaks than colours only the first colours are used.
  // A step with no stops is invalid (MapLibre would drop the whole layer), so no breaks = one plain colour.
  if (breaks.length === 0) return COUNT_RAMP[0];
  const e = ['step', ['get', 'n'], COUNT_RAMP[0]];
  breaks.forEach((b, i) => e.push(b, COUNT_RAMP[Math.min(i + 1, COUNT_RAMP.length - 1)]));
  return e;
};

export function addLayers(map) {
  map.addSource(HEX_SRC, { type: 'geojson', data: EMPTY });
  map.addSource(NODE_SRC, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'hex-fill', type: 'fill', source: HEX_SRC, maxzoom: CIRCLE_ZOOM, layout: { visibility: 'none' }, paint: { 'fill-color': rampExpr([]), 'fill-opacity': 0.78 } });
  map.addLayer({ id: 'hex-line', type: 'line', source: HEX_SRC, maxzoom: CIRCLE_ZOOM, layout: { visibility: 'none' }, paint: { 'line-color': '#ffffff', 'line-width': 0.8, 'line-opacity': 0.8 } });
  map.addLayer({ id: 'hex-hover', type: 'line', source: HEX_SRC, maxzoom: CIRCLE_ZOOM, filter: ['==', ['get', 'c'], -1], layout: { visibility: 'none' }, paint: { 'line-color': '#111111', 'line-width': 2.5 } });
  // corridor overview lines: click one to open its corridor view. A wide invisible layer makes the thin line easy to hit.
  map.addSource(LINE_SRC, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'corr-line', type: 'line', source: LINE_SRC, minzoom: LINES_MIN_ZOOM, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ACCENT, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.6, 16, 3.2], 'line-opacity': 0.9 } });
  map.addLayer({ id: 'corr-hover', type: 'line', source: LINE_SRC, minzoom: LINES_MIN_ZOOM, filter: ['==', ['get', 'slug'], ''], layout: { visibility: 'none', 'line-cap': 'round' }, paint: { 'line-color': '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 7], 'line-opacity': 0.55 } });
  map.addLayer({ id: 'corr-hit', type: 'line', source: LINE_SRC, minzoom: LINES_MIN_ZOOM, layout: { visibility: 'none' }, paint: { 'line-color': '#000000', 'line-width': 14, 'line-opacity': 0 } });
  const worst = ['match', ['get', 'worst'], ...SEVERITIES.flatMap((s) => [s, SEV_COLOR[s]]), '#888'];
  const radius = (base, k, max) => ['min', max, ['+', base, ['*', k, ['sqrt', ['get', 'n']]]]];
  map.addLayer({
    id: 'city-nodes', type: 'circle', source: NODE_SRC, minzoom: CIRCLE_ZOOM, layout: { visibility: 'none' },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], CIRCLE_ZOOM, radius(3, 1.1, 16), 18, radius(5, 2.2, 34)],
      'circle-color': worst, 'circle-opacity': 0.9, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2,
    },
  });
  map.addLayer({
    id: 'city-nodes-sel', type: 'circle', source: NODE_SRC, minzoom: CIRCLE_ZOOM, filter: ['==', ['get', 'id'], -1], layout: { visibility: 'none' },
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], CIRCLE_ZOOM, 12, 18, 40], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 3 },
  });
}

const BASE_FILTERS = new Map();   // the basemap's own filter of the label layers we narrow while the hexagons are shown
const NOT_TORONTO = ['!=', ['coalesce', ['get', 'name_en'], ['get', 'name']], 'Toronto'];
export function setVisible(map, on) {
  for (const id of CITY_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  // The basemap's "Toronto" label would show through the hexagons as unreadable ghost text: leave it out while they are drawn.
  for (const id of ['label_city', 'label_city_capital']) {
    if (!map.getLayer(id)) continue;
    if (!BASE_FILTERS.has(id)) BASE_FILTERS.set(id, map.getFilter(id) ?? null);
    const base = BASE_FILTERS.get(id);
    map.setFilter(id, on ? (base ? ['all', base, NOT_TORONTO] : NOT_TORONTO) : base);
  }
}

/** Hexagons for one level + colour breaks. Returns the breaks (for the legend). */
export function setHexData(map, grid, level, counts) {
  const breaks = rampBreaks(counts, COUNT_RAMP.length);
  map.getSource(HEX_SRC).setData(hexFeatures(grid, level, counts));
  map.setPaintProperty('hex-fill', 'fill-color', rampExpr(breaks));
  return breaks;
}

/** One circle per intersection that has at least one matching collision; colour = worst severity among them. */
export function setNodeData(map, city, agg) {
  const { counts, bySev } = agg, features = [], n = city.nodes.n;
  for (let i = 0; i < n; i++) {
    if (!counts[i]) continue;
    let w = 3; for (let s = 0; s < 4; s++) if (bySev[4 * i + s]) { w = s; break; }
    features.push({ type: 'Feature', properties: { id: city.nodes.id[i], n: counts[i], worst: SEVERITIES[w] }, geometry: { type: 'Point', coordinates: [city.nodes.lon[i], city.nodes.lat[i]] } });
  }
  map.getSource(NODE_SRC).setData({ type: 'FeatureCollection', features });
  return features.length;
}

export function setSelected(map, id) { map.setFilter('city-nodes-sel', ['==', ['get', 'id'], id ?? -1]); }

/** Outline the hexagon under the pointer (cell id `c`, or null). */
export function setHover(map, cell) { map.setFilter('hex-hover', ['==', ['get', 'c'], cell ?? -1]); }

export function setCorridorLines(map, geojson) { map.getSource(LINE_SRC).setData(geojson); }
/** Highlight the corridor line under the pointer (slug or null). */
export function setCorridorHover(map, slug) { map.setFilter('corr-hover', ['==', ['get', 'slug'], slug ?? '']); }
