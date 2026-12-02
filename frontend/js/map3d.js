// 3D mode: extruded ribbons along the corridor, height = count.
import { ribbon, sliceLine, pointAt } from './geo.js';
import { SEV_COLOR } from './util.js';

export const LAYERS_3D = ['bins3d', 'bins3d-sel'];
const SRC = 'bins3d-src';
const HALF_WIDTH_M = 14;
/** Bar heights are scaled to the street: the tallest bar is this share of the street's length (a short, busy street no longer fills the screen with 700 m bars, a long one is not flat).
 *  Heights are comparable within a street, not between streets (the chart says so). */
export const TALLEST_SHARE = 0.10;
export const tallestBarM = (doc) => TALLEST_SHARE * (doc.total_m || 1);

/** Where each bar stands and how tall it is (metres): both ends of its footprint, so the camera fit can keep the tops (and the far end of a long bar) in view as well as the line. */
export function barTops(doc, bins) {
  const max = Math.max(1, ...bins.map((b) => b.count)), H = tallestBarM(doc), out = [];
  for (const b of bins) {
    if (b.count === 0) continue;
    const pad = (b.end - b.start) * 0.08, h = (b.count / max) * H;          // the same slice the bar is drawn on (setData)
    out.push({ c: pointAt(doc, b.start + pad), h }, { c: pointAt(doc, b.end - pad), h });
  }
  return out;
}

const colorExpr = ['match', ['get', 'worst'], 'fatal', SEV_COLOR.fatal, 'injury', SEV_COLOR.injury, 'ftr', SEV_COLOR.ftr, 'pd', SEV_COLOR.pd, '#888'];

export function addLayers(map) {
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'bins3d', type: 'fill-extrusion', source: SRC, layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': colorExpr, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.9 },
  });
  map.addLayer({
    id: 'bins3d-sel', type: 'fill-extrusion', source: SRC, filter: ['==', ['get', 'i'], -1], layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': '#111', 'fill-extrusion-height': ['+', ['get', 'h'], 6], 'fill-extrusion-base': ['get', 'h'], 'fill-extrusion-opacity': 1 },
  });
}

export function setData(map, doc, bins) {
  const max = Math.max(1, ...bins.map((b) => b.count));
  const features = [];
  for (const b of bins) {                 // b.i is the original index: never recomputed from a filtered array
    if (b.count === 0) continue;
    const span = b.end - b.start, pad = span * 0.08;
    const coords = sliceLine(doc, b.start + pad, b.end - pad);
    if (coords.length < 2) continue;
    features.push({
      type: 'Feature',
      properties: { i: b.i, count: b.count, worst: b.worst, h: (b.count / max) * tallestBarM(doc) },
      geometry: { type: 'Polygon', coordinates: [ribbon(coords, HALF_WIDTH_M)] },
    });
  }
  map.getSource(SRC).setData({ type: 'FeatureCollection', features });
}

export function setSelected(map, i) { map.setFilter('bins3d-sel', ['==', ['get', 'i'], i ?? -1]); }
export function setVisible(map, on) { for (const id of LAYERS_3D) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
