// The City of Toronto outline (data/boundary.json, built by scripts/build_boundary.py): is a point inside, and how far outside.
// Used by route mode (a stretch of route outside the city has no collision data) and for limiting the start and end to the city.
import { scales } from './routegeo.js';

/** @param geojson FeatureCollection with one MultiPolygon. @returns {polys: [{rings: [[lon,lat][]], bbox}]} */
export function prepareBoundary(geojson) {
  const polys = [];
  for (const f of geojson?.features ?? []) {
    const g = f.geometry, list = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const rings of list) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of rings[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      polys.push({ rings, bbox: [x0, y0, x1, y1] });
    }
  }
  if (!polys.length) throw new Error('The city boundary file has no polygon.');
  return { polys };
}

function inRing(ring, x, y) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Strictly inside (holes respected). */
export function insideCity(b, lon, lat) {
  for (const p of b.polys) {
    const [x0, y0, x1, y1] = p.bbox;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (inRing(p.rings[0], lon, lat) && !p.rings.slice(1).some((h) => inRing(h, lon, lat))) return true;
  }
  return false;
}

/** Distance in metres from a point to the nearest boundary edge (0 if exactly on it). */
export function distanceToEdgeM(b, lon, lat) {
  const { kx, ky } = scales(lat);
  let best = Infinity;
  for (const p of b.polys) {
    for (const ring of p.rings) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * ky, bx = (ring[i][0] - lon) * kx, by = (ring[i][1] - lat) * ky;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        let t = len2 ? -(ax * dx + ay * dy) / len2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
  }
  return best;
}

/** Outside the city by more than `toleranceM` (boundary roads are on the line itself, and the outline is simplified by up to 15 m). */
export const outsideCity = (b, lon, lat, toleranceM = 30) => !insideCity(b, lon, lat) && distanceToEdgeM(b, lon, lat) > toleranceM;
