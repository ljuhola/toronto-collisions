// Address search with Photon (photon.komoot.io), limited to Toronto. Debounced (a request only after the visitor stops typing), at least
// 3 characters, the previous request is cancelled when a new one starts, at most one request per second, results cached for the session.
// The map's current view is NOT sent (a fixed Toronto centre ranks the results), and nothing typed is stored anywhere.
import { serviceError, createPacer, fetchJson } from './netutil.js';

export const PHOTON_HOST = 'https://photon.komoot.io';
export const TORONTO_BBOX = [-79.65, 43.55, -79.10, 43.86];   // west, south, east, north: the City of Toronto and a little around it
export const TORONTO_CENTRE = { lon: -79.38, lat: 43.7 };
export const MIN_CHARS = 3;

export function searchUrl(q) {
  const p = new URLSearchParams({ q: q.trim(), limit: '6', lang: 'en', lat: String(TORONTO_CENTRE.lat), lon: String(TORONTO_CENTRE.lon), bbox: TORONTO_BBOX.join(',') });
  return `${PHOTON_HOST}/api/?${p}`;
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
/** Plain-text results [{label, detail, lon, lat}]. Every string here is untrusted: it reaches the page only through escapeHtml() (escape all text before inserting it as HTML). */
export function parseSearch(body) {
  if (!body || !Array.isArray(body.features)) throw serviceError('badresponse', 'search');
  const out = [], seen = new Set();
  for (const f of body.features) {
    const c = f?.geometry?.coordinates, p = f?.properties ?? {};
    if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const [lon, lat] = c;
    if (lon < TORONTO_BBOX[0] || lon > TORONTO_BBOX[2] || lat < TORONTO_BBOX[1] || lat > TORONTO_BBOX[3]) continue;
    const street = [clean(p.housenumber), clean(p.street)].filter(Boolean).join(' ');
    const name = clean(p.name) || street || clean(p.city) || 'Place';
    const detail = [street && street !== name ? street : '', clean(p.district) || clean(p.locality), clean(p.city)].filter(Boolean).join(', ');
    const key = `${name}|${detail}|${lon.toFixed(4)}|${lat.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: name, detail, lon, lat });
  }
  return out;
}

export function createGeocoder({ fetchFn = fetch, debounceMs = 350, timeoutMs = 8000, minGapMs = 1000, now, sleep, offline,
  setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t) } = {}) {
  const pace = createPacer({ minGapMs, now, sleep });
  const cache = new Map();
  let timer = null, ctl = null, settle = null, calls = 0;
  const cancel = () => { if (timer) { clearTimer(timer); timer = null; } ctl?.abort(); ctl = null; if (settle) { settle(null); settle = null; } };
  /** Resolves with results, or null when superseded by a newer search or too short (callers ignore null). Rejects with ServiceError on failure. */
  function search(q) {
    cancel();
    const text = String(q ?? '').trim();
    if (text.length < MIN_CHARS) return Promise.resolve([]);
    const key = text.toLowerCase();
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    return new Promise((resolve, reject) => {
      settle = resolve;
      timer = setTimer(() => {
        timer = null; settle = null;
        const mine = ctl = new AbortController();
        pace(async () => {
          if (mine.signal.aborted) return null;
          calls++;
          return parseSearch((await fetchJson(searchUrl(text), { service: 'search', fetchFn, timeoutMs, signal: mine.signal, offline })).body);
        }).then((res) => { if (res && !mine.signal.aborted) { cache.set(key, res); resolve(res); } else resolve(null); },
          (e) => (e?.name === 'AbortError' ? resolve(null) : reject(e)));
      }, debounceMs);
    });
  }
  return { search, cancel, get calls() { return calls; } };
}
