// Clickable intersections along the selected corridor: small circles + a ring around the selected one.
import { ACCENT } from './util.js';
export const IX_LAYERS = ['ix', 'ix-sel'];
const SRC = 'ix-src';

export function addLayers(map) {
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'ix', type: 'circle', source: SRC,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2, 13, 3.5, 16, 6],
      'circle-color': '#ffffff', 'circle-stroke-color': '#111111', 'circle-stroke-width': 1.2,
    },
  });
  map.addLayer({
    id: 'ix-sel', type: 'circle', source: SRC, filter: ['==', ['get', 'id'], -1],
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 6, 16, 11], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 3 },
  });
}

export function setData(map, doc) {
  const features = doc.intersections.map((it) => ({
    type: 'Feature', properties: { id: it.id, name: it.name }, geometry: { type: 'Point', coordinates: [it.lon, it.lat] },
  }));
  map.getSource(SRC).setData({ type: 'FeatureCollection', features });
}

export function setSelected(map, id) { map.setFilter('ix-sel', ['==', ['get', 'id'], id ?? -1]); }

export function setVisible(map, on) { for (const id of IX_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
