// The map position in the page address: ?pos=<zoom>/<lat>/<lon>, e.g. ?pos=15.2/43.65321/-79.38318. Pure functions (no DOM): node-tested.
// It lives in the query string beside ?years=, and only in the city map view: the street, Streets list, route and Top views are defined by the hash (#street/… #streets #route/… #top), so they carry no position.
export const POS_PARAM = 'pos';
const BOUNDS = { lat: [43.3, 44.1], lon: [-80.1, -78.7], zoom: [3, 21] };   // Toronto and a margin: anything else is not one of ours

/** @returns {{center: [lon, lat], zoom}} or null when absent or not a position in Toronto */
export function parsePos(search) {
  const raw = new URLSearchParams(search).get(POS_PARAM);
  const m = /^(\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)$/.exec(raw ?? '');
  if (!m) return null;
  const [zoom, lat, lon] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ok = (v, [lo, hi]) => Number.isFinite(v) && v >= lo && v <= hi;
  return ok(zoom, BOUNDS.zoom) && ok(lat, BOUNDS.lat) && ok(lon, BOUNDS.lon) ? { center: [lon, lat], zoom } : null;
}

/** "15.2/43.6532/-79.3832": zoom to 1 decimal, coordinates to 4 (about 10 m). Longer old links still parse. */
export const formatPos = (zoom, lat, lon) => `${Math.round(zoom * 10) / 10}/${lat.toFixed(4)}/${lon.toFixed(4)}`;

/** The query string with pos set (other parameters kept, commas and slashes left readable). Returns the search part including the leading '?'. */
export function withPos(search, zoom, lat, lon) {
  const q = new URLSearchParams(search);
  q.set(POS_PARAM, formatPos(zoom, lat, lon));
  return `?${q.toString().replace(/%2C/gi, ',').replace(/%2F/gi, '/')}`;
}

/** The query string without pos (other parameters kept, commas and slashes left readable); '' when nothing else is left. */
export function withoutPos(search) {
  const q = new URLSearchParams(search); q.delete(POS_PARAM);
  const out = q.toString().replace(/%2C/gi, ',').replace(/%2F/gi, '/');
  return out ? `?${out}` : '';
}
