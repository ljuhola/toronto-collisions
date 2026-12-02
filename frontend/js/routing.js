// The ONE module that talks to a routing service. Everything else asks for a route through createRouter().route(profile, from, to).
// Today: the OSRM demo server (router.project-osrm.org), driving only. To add cycling or walking later, point the `bike` / `foot` entries below at a
// service that offers them and set `enabled: true`; nothing else in the app changes (the panel shows the travel-mode choice as soon as two profiles are enabled).
// Policy of the OSRM demo server: at most one request per second, reasonable non-commercial use, no guarantees, attribution (OSRM + OpenStreetMap).
// One request when both points are set; at most one request per second; results cached for the session. Nothing is stored anywhere.
import { ServiceError, serviceError, createPacer, fetchJson } from './netutil.js';

export const ROUTING_HOST = 'https://router.project-osrm.org';
export const PROFILES = {
  car: { label: 'Drive', host: ROUTING_HOST, path: '/route/v1/driving', enabled: true },
  bike: { label: 'Cycle', host: null, path: null, enabled: false },   // after launch: needs a service that offers cycling
  foot: { label: 'Walk', host: null, path: null, enabled: false },    // after launch: needs a service that offers walking
};
export const PROFILE_KEYS = Object.keys(PROFILES).filter((k) => PROFILES[k].enabled);   // the profiles a visitor can choose
export const DEFAULT_PROFILE = PROFILE_KEYS[0];

const r5 = (v) => Math.round(v * 1e5) / 1e5;
export function routeUrl(profile, from, to) {
  const p = PROFILES[profile];
  if (!p) throw new RangeError(`Unknown route profile "${profile}".`);
  if (!p.enabled) throw new RangeError(`Route profile "${profile}" is not available yet.`);
  return `${p.host}${p.path}/${r5(from.lon)},${r5(from.lat)};${r5(to.lon)},${r5(to.lat)}?overview=full&geometries=geojson&steps=true`;
}

/** @returns {coords: [[lon,lat]], distance (m), duration (s), steps: [{name, ref, distance}]}; throws ServiceError otherwise */
export function parseRoute(res) {
  const { status, body } = res;
  if (body?.code === 'NoRoute') throw new ServiceError('noroute', 'No route was found between these two points for this travel mode. Try other points, or another mode (for example walking across a park).', 'routing');
  if (body?.code === 'NoSegment' || body?.code === 'InvalidQuery' || status === 400) {
    throw new ServiceError('nopoint', 'One of the points is too far from a road or path for this travel mode. Move it closer to a street.', 'routing');
  }
  const r = body?.code === 'Ok' ? body.routes?.[0] : null, g = r?.geometry?.coordinates;
  const ok = Array.isArray(g) && g.length >= 2 && g.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!ok) throw serviceError('badresponse', 'routing');
  const steps = (r.legs ?? []).flatMap((l) => l.steps ?? []).map((s) => ({ name: String(s.name ?? ''), ref: String(s.ref ?? ''), distance: Number(s.distance) || 0 }));
  return { coords: g.map((p) => [p[0], p[1]]), distance: Number(r.distance) || 0, duration: Number(r.duration) || 0, steps };
}

export function createRouter({ fetchFn = fetch, minGapMs = 1000, timeoutMs = 8000, now, sleep, offline } = {}) {
  const pace = createPacer({ minGapMs, now, sleep });
  const cache = new Map();
  let calls = 0;
  const route = (profile, from, to, { signal } = {}) => {
    const url = routeUrl(profile, from, to);
    if (cache.has(url)) return Promise.resolve(cache.get(url));
    return pace(async () => {
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      calls++;
      const out = parseRoute(await fetchJson(url, { service: 'routing', fetchFn, timeoutMs, signal, offline }));
      cache.set(url, out);
      return out;
    });
  };
  return { route, get calls() { return calls; } };
}
