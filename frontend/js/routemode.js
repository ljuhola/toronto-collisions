// Route mode controller: owns the two service clients and turns user actions into state changes. All state is in state.js (state.route, state.doc);
// this module keeps no copy. A visitor picks a start and an end (map click or address search), the route is requested ONCE when both are set
// (and again only when a point or the travel mode changes), and the route doc is built from that year's city file.
import { state, update } from './state.js';
import { loadCities, loadNames, loadBoundary } from './data.js';
import { createRouter, PROFILES, PROFILE_KEYS, DEFAULT_PROFILE } from './routing.js';
import { createGeocoder, TORONTO_BBOX } from './geocode.js';
import { buildRouteDoc } from './routedoc.js';
import { insideCity } from './boundary.js';

const router = createRouter(), geocoder = createGeocoder();
let token = 0;                                              // a newer request supersedes an older one (its answer is ignored)

const r5 = (v) => Math.round(v * 1e5) / 1e5;
export const pointLabel = (p) => `Map point ${r5(p.lat).toFixed(4)}, ${r5(p.lon).toFixed(4)}`;
export const emptyRoute = (profile = DEFAULT_PROFILE) => ({ from: null, to: null, profile, status: 'idle', error: null, result: null, armed: 'from' });
const patchRoute = (patch, extra = {}) => update({ route: { ...state.route, ...patch }, ...extra });
const nextArmed = (r) => (!r.from ? 'from' : !r.to ? 'to' : null);

/** Hash for the current route: #route, or #route/lon,lat;lon,lat/profile (5 decimals). Sharing the link shares these two points. */
export function routeHash(r) {
  if (!r?.from || !r?.to) return '#route';
  return `#route/${r5(r.from.lon)},${r5(r.from.lat)};${r5(r.to.lon)},${r5(r.to.lat)}/${r.profile}`;
}
export function parseRouteHash(hash) {
  const m = /^#\/?route(?:\/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:\/(car|bike|foot))?)?$/.exec(hash);
  if (!m) return null;
  if (m[1] === undefined) return { from: null, to: null, profile: DEFAULT_PROFILE };
  const [a, b, c, d] = [m[1], m[2], m[3], m[4]].map(Number);
  const ok = (lon, lat) => lon >= TORONTO_BBOX[0] && lon <= TORONTO_BBOX[2] && lat >= TORONTO_BBOX[1] && lat <= TORONTO_BBOX[3];
  if (!ok(a, b) || !ok(c, d)) return { from: null, to: null, profile: DEFAULT_PROFILE };
  return { from: { lon: a, lat: b, label: pointLabel({ lon: a, lat: b }) }, to: { lon: c, lat: d, label: pointLabel({ lon: c, lat: d }) }, profile: PROFILE_KEYS.includes(m[5]) ? m[5] : DEFAULT_PROFILE };
}
function writeHash(push) {
  const h = routeHash(state.route), url = `${location.pathname}${location.search}${h}`;
  if (location.hash === h) return;
  if (push) history.pushState(null, '', url); else history.replaceState(null, '', url);
}

/** Open the route view (fresh, or with points from a link). */
export async function startRoute(initial = null, { push = true } = {}) {
  const route = { ...emptyRoute(initial?.profile), ...(initial ?? {}) };
  route.armed = nextArmed(route);
  update({ view: 'route', route, doc: null, selected: null, selectedIx: null });
  writeHash(push);
  if (route.from && route.to) await fetchRoute();
}
/** Back to the route view from another view without losing the route. */
export async function resumeRoute() {
  if (state.route) { update({ view: 'route', selected: null, selectedIx: null }); writeHash(true); if (state.route.status === 'ready' && !state.doc) await rebuildDoc(); return; }
  await startRoute();
}

/** Is a point usable as a start/end? Inside the city outline when it loaded; otherwise inside the Toronto box. */
async function acceptable(pt) {
  const b = await loadBoundary();
  if (b) return insideCity(b, pt.lon, pt.lat) || { reason: 'outside' };
  return (pt.lon >= TORONTO_BBOX[0] && pt.lon <= TORONTO_BBOX[2] && pt.lat >= TORONTO_BBOX[1] && pt.lat <= TORONTO_BBOX[3]) || { reason: 'outside' };
}
export async function setPoint(which, pt) {
  if (state.view !== 'route' || !state.route) return;
  const ok = await acceptable(pt);
  if (ok !== true) {
    patchRoute({ pointError: { which, message: 'That point is outside the City of Toronto, where this map has no collision data. Choose a point inside the city.' } });
    return;
  }
  const route = { ...state.route, [which]: { lon: pt.lon, lat: pt.lat, label: pt.label || pointLabel(pt), text: pt.text || pt.label || pointLabel(pt) }, pointError: null, error: null };
  route.armed = nextArmed(route);
  route.status = route.from && route.to ? 'loading' : 'idle';
  route.result = null;
  update({ route, doc: null, selected: null, selectedIx: null });
  writeHash(false);
  if (route.from && route.to) await fetchRoute();
}
export function armPoint(which) { if (state.route) patchRoute({ armed: state.route.armed === which ? null : which }); }
export async function swapPoints() {
  const r = state.route; if (!r) return;
  const route = { ...r, from: r.to, to: r.from, pointError: null, error: null };
  route.armed = nextArmed(route);
  update({ route, doc: null, selected: null, selectedIx: null }); writeHash(false);
  if (route.from && route.to) await fetchRoute();
}
export function clearRoute() {
  token++; geocoder.cancel();
  update({ route: emptyRoute(state.route?.profile), doc: null, selected: null, selectedIx: null }); writeHash(false);
}
export async function setProfile(profile) {
  if (!PROFILES[profile]?.enabled || !state.route || state.route.profile === profile) return;
  update({ route: { ...state.route, profile, error: null }, doc: null, selected: null, selectedIx: null }); writeHash(false);
  if (state.route.from && state.route.to) await fetchRoute();
}

/** Ask the routing service, then build the doc for the current year. Errors are kept in state.route.error and shown in the panel (never silent). */
export async function fetchRoute() {
  const my = ++token, { from, to, profile } = state.route;
  patchRoute({ status: 'loading', error: null, result: null }, { doc: null });
  let result;
  try { result = await router.route(profile, from, to); } catch (e) {
    if (my !== token || e?.name === 'AbortError') return;
    console.warn('routing failed', e);
    patchRoute({ status: 'error', error: { kind: e.kind ?? 'unavailable', message: e.kind ? e.message : 'The route could not be found. Please try again.' } });
    return;
  }
  if (my !== token) return;
  update({ route: { ...state.route, status: 'ready', result, error: null } });
  await rebuildDoc(my);
}

/** The route doc for a selection of years from the route in state: the years' city files combined (throws if one cannot be loaded), names when available, the city outline when available. */
export async function docForYears(years, onProgress) {
  const r = state.route;
  if (!r?.result) return null;
  const city = await loadCities(years, onProgress);
  let names = null;
  try { names = await loadNames(years, city); } catch (e) { console.warn('intersection names unavailable', e); }
  const boundary = await loadBoundary();
  const doc = buildRouteDoc({ city, names, route: r.result, from: r.from, to: r.to, profile: r.profile, boundary });
  doc.boundary_ok = !!boundary; doc.names_ok = !!names;
  doc.routeKey = `${r.from.lon},${r.from.lat};${r.to.lon},${r.to.lat};${r.profile}`;
  return doc;
}

/** Build the doc for the current selection after the route arrived, or when coming back to the route view. */
export async function rebuildDoc(my = token) {
  const r = state.route, years = state.yearsSel;
  if (!r?.result) return null;
  let doc;
  try { doc = await docForYears(years); } catch (e) {
    console.error(e);
    if (my === token) patchRoute({ status: 'error', error: { kind: 'data', message: `The collision data for ${years.join(', ')} could not be loaded (${e.message}). Reload the page and try again.` } });
    return null;
  }
  if (my !== token || state.view !== 'route' || state.route.result !== r.result || !sameYears(years, state.yearsSel)) return doc;   // superseded: do not show stale data
  update({ doc, selected: null, selectedIx: null });
  return doc;
}
const sameYears = (a, b) => a.length === b.length && a.every((y, i) => y === b[i]);

export const searchAddress = (q) => geocoder.search(q);
export const cancelSearch = () => geocoder.cancel();
