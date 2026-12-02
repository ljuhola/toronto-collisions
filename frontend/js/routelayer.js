// Map layers and markers for route mode: the route line (under the collision bubbles), the no-data stretches as a dashed grey line, and the A / B markers.
import { sliceLine } from './geo.js';
import { ACCENT } from './util.js';

export const ROUTE_LAYERS = ['route-line', 'route-gap'];
export const ROUTE_COLOR = ACCENT;   // interface accent (blue is for interface, warm colours for data)
const SRC = 'route-src', GAP = 'route-gap-src';
const empty = { type: 'FeatureCollection', features: [] };
let markers = { from: null, to: null };

export function addLayers(map) {
  map.addSource(SRC, { type: 'geojson', data: empty });
  map.addSource(GAP, { type: 'geojson', data: empty });
  const before = map.getLayer('bins2d') ? 'bins2d' : undefined;   // the bubbles draw on top of the line
  map.addLayer({ id: 'route-line', type: 'line', source: SRC, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ROUTE_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 5], 'line-opacity': 0.85 } }, before);
  map.addLayer({ id: 'route-gap', type: 'line', source: GAP, layout: { visibility: 'none', 'line-cap': 'butt' }, paint: { 'line-color': '#3a3a38', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 6], 'line-dasharray': [1.2, 1.2], 'line-opacity': 0.95 } }, before);
}

/** @param doc route doc or null; `line` is the route when there is no doc yet (the doc needs the year's data). */
export function setRoute(map, doc, line = null) {
  const coords = doc?.line ?? line;
  map.getSource(SRC).setData(coords ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : empty);
  const feats = (doc?.gaps ?? []).map((g) => ({ type: 'Feature', properties: { reason: g.reason }, geometry: { type: 'LineString', coordinates: sliceLine(doc, g.from, g.to) } }));
  map.getSource(GAP).setData({ type: 'FeatureCollection', features: feats });
}

export function setVisible(map, on) {
  for (const id of ROUTE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (!on) setMarkers(map, null, null);
}

function marker(map, which, pt) {
  markers[which]?.remove(); markers[which] = null;
  if (!pt) return;
  const el = document.createElement('div');
  el.className = `rmarker rmarker-${which}`; el.textContent = which === 'from' ? 'A' : 'B';
  el.setAttribute('role', 'img'); el.setAttribute('aria-label', which === 'from' ? 'Route start' : 'Route end');
  markers[which] = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([pt.lon, pt.lat]).addTo(map);
}
export function setMarkers(map, from, to) { marker(map, 'from', from); marker(map, 'to', to); }
