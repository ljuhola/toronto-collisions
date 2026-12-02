// Small geometry helpers for corridor lines ({line: [[lon,lat]], line_m: [m]}).
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

/** Point at distance m along the corridor. */
export function pointAt(doc, m) {
  const { line, line_m: lm } = doc;
  if (m <= 0) return line[0];
  if (m >= lm[lm.length - 1]) return line[line.length - 1];
  let lo = 0, hi = lm.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lm[mid] <= m) lo = mid; else hi = mid; }
  const t = (m - lm[lo]) / ((lm[hi] - lm[lo]) || 1);
  return [line[lo][0] + t * (line[hi][0] - line[lo][0]), line[lo][1] + t * (line[hi][1] - line[lo][1])];
}

/** Sub-line between m0 and m1 (inclusive of interpolated ends). */
export function sliceLine(doc, m0, m1) {
  const out = [pointAt(doc, m0)];
  doc.line_m.forEach((m, k) => { if (m > m0 && m < m1) out.push(doc.line[k]); });
  out.push(pointAt(doc, m1));
  return out;
}

/** Closed polygon ring: the polyline buffered to a ribbon of half-width w metres (flat ends). */
export function ribbon(coords, w) {
  const lat0 = rad(coords[0][1]);
  const kx = R * Math.cos(lat0) * (Math.PI / 180), ky = R * (Math.PI / 180);
  const p = coords.map(([lo, la]) => [lo * kx, la * ky]);
  const normals = p.map((_, k) => {
    const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  });
  const side = (s) => p.map((q, k) => [(q[0] + s * w * normals[k][0]) / kx, (q[1] + s * w * normals[k][1]) / ky]);
  const left = side(1), right = side(-1).reverse();
  return [...left, ...right, left[0]];
}
