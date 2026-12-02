// Small planar geometry for route mode, in local metres around a latitude (an equirectangular projection). Over the City of Toronto
// (about 40 km across) its error is far below 1 m, so it is fine for a 25 m tolerance. Pure functions, no DOM (node-tested).
const R = 6371008.8, RAD = Math.PI / 180;

/** Metres per degree of longitude / latitude at `lat0`. */
export function scales(lat0) { return { kx: R * Math.cos(lat0 * RAD) * RAD, ky: R * RAD }; }

/** A polyline ([[lon, lat], ...]) in local metres, with cumulative distance: {x, y, m, total, kx, ky, lon0, lat0}. */
export function localLine(coords) {
  const lat0 = coords[0][1], lon0 = coords[0][0], { kx, ky } = scales(lat0);
  const x = new Float64Array(coords.length), y = new Float64Array(coords.length), m = new Float64Array(coords.length);
  for (let i = 0; i < coords.length; i++) {
    x[i] = (coords[i][0] - lon0) * kx; y[i] = (coords[i][1] - lat0) * ky;
    if (i) m[i] = m[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  }
  return { x, y, m, total: m[coords.length - 1], kx, ky, lon0, lat0 };
}

/** Nearest point of the line to (lon, lat): {dist, m} = distance in metres and distance along the line. */
export function nearestOnLine(L, lon, lat) {
  const px = (lon - L.lon0) * L.kx, py = (lat - L.lat0) * L.ky;
  let best = Infinity, bm = 0;
  for (let i = 1; i < L.x.length; i++) {
    const ax = L.x[i - 1], ay = L.y[i - 1], dx = L.x[i] - ax, dy = L.y[i] - ay, len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) { best = d; bm = L.m[i - 1] + t * Math.sqrt(len2); }
  }
  return { dist: best, m: bm };
}

/** Points along the line every `stepM` metres (and its vertices): [{lon, lat, m}], for sampling. */
export function sampleLine(coords, L, stepM) {
  const out = [];
  for (let i = 0; i < coords.length; i++) {
    out.push({ lon: coords[i][0], lat: coords[i][1], m: L.m[i] });
    if (i + 1 < coords.length) {
      const seg = L.m[i + 1] - L.m[i], n = Math.floor(seg / stepM);
      for (let k = 1; k <= n; k++) {
        const t = (k * stepM) / seg;
        out.push({ lon: coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), lat: coords[i][1] + t * (coords[i + 1][1] - coords[i][1]), m: L.m[i] + k * stepM });
      }
    }
  }
  return out;
}

/** Point at distance m along the line (clamped). */
export function pointAtM(coords, L, m) {
  if (m <= 0) return coords[0];
  if (m >= L.total) return coords[coords.length - 1];
  let lo = 0, hi = L.m.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (L.m[mid] <= m) lo = mid; else hi = mid; }
  const t = (m - L.m[lo]) / ((L.m[hi] - L.m[lo]) || 1);
  return [coords[lo][0] + t * (coords[hi][0] - coords[lo][0]), coords[lo][1] + t * (coords[hi][1] - coords[lo][1])];
}
