// 2D mode: circles sized by count, coloured by worst severity.
import { pointAt } from './geo.js';
import { SEV_COLOR } from './util.js';

export const LAYERS_2D = ['bins2d', 'bins2d-sel'];
const SRC = 'bins2d-src';
const colorExpr = ['match', ['get', 'worst'], 'fatal', SEV_COLOR.fatal, 'injury', SEV_COLOR.injury, 'ftr', SEV_COLOR.ftr, 'pd', SEV_COLOR.pd, '#888'];
// MapLibre requires ['zoom'] as input to a TOP-LEVEL interpolate, so count scaling lives inside each stop.
const radius = (k, add = 0) => ['interpolate', ['linear'], ['zoom'],
  ...[[10, 1.2], [13, 2.4], [16, 5]].flatMap(([z, f]) => [z, ['+', add, ['min', 46, ['*', f * k, ['sqrt', ['get', 'count']]]]]])];

/** The biggest bubble's radius in px at a zoom, for the camera fit (the same numbers as `radius` above: linear between the zoom stops, capped at 46, plus the selection ring and a margin). */
export function maxRadiusPx(maxCount, zoom) {
  const stops = [[10, 1.2], [13, 2.4], [16, 5]].map(([z, f]) => [z, Math.min(46, f * 1.4 * Math.sqrt(Math.max(1, maxCount)))]);
  let r;
  if (zoom <= stops[0][0]) r = stops[0][1]; else if (zoom >= stops[2][0]) r = stops[2][1];
  else { const k = zoom < stops[1][0] ? 0 : 1, [z0, r0] = stops[k], [z1, r1] = stops[k + 1]; r = r0 + ((zoom - z0) / (z1 - z0)) * (r1 - r0); }
  return r + 6;
}

export function addLayers(map) {
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'bins2d', type: 'circle', source: SRC, layout: { visibility: 'visible' },
    paint: { 'circle-color': colorExpr, 'circle-opacity': 0.85, 'circle-radius': radius(1.4), 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 },
  });
  map.addLayer({
    id: 'bins2d-sel', type: 'circle', source: SRC, filter: ['==', ['get', 'i'], -1], layout: { visibility: 'visible' },
    paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': radius(1.4, 4), 'circle-stroke-color': '#111', 'circle-stroke-width': 2.5 },
  });
}

/** Features keep the ORIGINAL bin index `i` (an index is captured before filtering, never taken from a filtered position): empty bins are skipped but never renumber. */
export function setData(map, doc, bins) {
  const features = bins.filter((b) => b.count > 0).map((b) => ({
    type: 'Feature',
    properties: { i: b.i, count: b.count, worst: b.worst },
    geometry: { type: 'Point', coordinates: pointAt(doc, (b.start + b.end) / 2) },
  }));
  map.getSource(SRC).setData({ type: 'FeatureCollection', features });
}

export function setSelected(map, i) { map.setFilter('bins2d-sel', ['==', ['get', 'i'], i ?? -1]); }
export function setVisible(map, on) { for (const id of LAYERS_2D) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
