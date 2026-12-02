// "Any street": the street index (about 8,700 named streets), searching it, and the #street/<slug>/<piece> link. Pure functions (no DOM, no fetching): node-tested.
// The index is built by scripts/build_streets.py: [slug, name, shown_km, pieces, class, areas?] per street (areas: one label per piece, only for a street whose pieces are different streets sharing the name) (names WITHOUT a trailing direction: "Bloor St" is Bloor St E + Bloor St W).
import { normText } from './ranking.js';

export const CLASS_LABEL = ['expressway', 'major road', 'secondary road', 'collector', 'local street'];

/** Which lines file holds a street: its first letter A-Z, everything else "0". The same rule as chunk_key() in scripts/build_streets.py (tested on both sides). */
export function chunkKey(name) {
  const c = String(name ?? '').trim().slice(0, 1).toUpperCase();
  return c >= 'A' && c <= 'Z' && c.length === 1 ? c : '0';
}

export function indexStreets(rows) {
  return rows.map(([slug, name, km, pieces, cls, areas]) => ({ slug, name, km, pieces, cls, areas: areas ?? null, words: normText(name).split(' ') }));
}

/** "bloor st w" and "bloor street" are the same query: normalised, and a trailing direction letter is dropped (street names have none). */
export function queryTokens(q) {
  const t = normText(q).split(' ').filter(Boolean);
  const noDir = t.filter((x) => !['e', 'w', 'n', 's'].includes(x));
  return noDir.length ? noDir : t;
}
const matches = (words, toks) => toks.every((t) => (t.length === 1 ? words.includes(t) : words.some((w) => w.startsWith(t))));

/** The comparison key of a street name for "is this a main street too": normalised, trailing direction dropped. */
export const baseNorm = (name) => normText(name).replace(/ [ewns]$/, '');

/**
 * @param streets  indexStreets() rows (may be null while the index loads: only the main streets are searched)
 * @param main     the curated main streets [{slug, name, extent}]
 * @returns [{kind: 'main'|'street', slug, name, extent?|km, pieces, cls}] at most `limit`: main streets first (at most 4), then the best of the other streets
 */
export function searchStreets(streets, main, query, limit = 8) {
  const toks = queryTokens(query);
  if (!toks.length) return [];
  const q = normText(query);
  const starts = (s) => (normText(s).startsWith(q) ? 0 : 1);
  const mains = main.filter((m) => matches(normText(m.name).split(' '), toks))
    .sort((a, b) => starts(a.name) - starts(b.name) || a.name.localeCompare(b.name, 'en')).slice(0, 4)
    .map((m) => ({ kind: 'main', slug: m.slug, name: m.name, extent: m.extent, twin: (streets ?? []).some((s) => baseNorm(s.name) === baseNorm(m.name)) }));
  const rest = [];
  for (const s of streets ?? []) if (matches(s.words, toks)) rest.push(s);
  const clutter = (x) => (x.words.length - toks.length >= 4 ? 1 : 0);                                  // "Morningside Ave S 401 C W Ramp" after "Morningside Ave"
  rest.sort((a, b) => starts(a.name) - starts(b.name) || clutter(a) - clutter(b) || a.cls - b.cls || b.km - a.km || a.name.localeCompare(b.name, 'en'));
  return [...mains, ...rest.slice(0, limit).map((s) => ({ kind: 'street', slug: s.slug, name: s.name, km: s.km, pieces: s.pieces, cls: s.cls, areas: s.areas, twin: main.some((m) => baseNorm(m.name) === baseNorm(s.name)) }))].slice(0, limit);
}

/** #street/marlee-ave or #street/dufferin-st/2 (the second piece). Returns {slug, piece (0-based)} or null. */
export function parseStreetHash(hash) {
  const m = /^#\/?street\/([a-z0-9-]+)(?:\/(\d{1,3}))?$/.exec(hash);
  return m ? { slug: m[1], piece: m[2] ? Math.max(0, Number(m[2]) - 1) : 0 } : null;
}
export const streetHash = (slug, piece = 0) => `#street/${slug}${piece > 0 ? `/${piece + 1}` : ''}`;

const km = (v) => `${(Math.round(v * 10) / 10).toLocaleString('en-CA')} km`;
export const fmtKm = km;
/** "Beffort Rd to British Columbia Rd, 11.7 km" */
export const pieceLabel = (p) => `${p.a ? `${p.a}: ` : ''}${p.e[0]} to ${p.e[1]}, ${km(p.k)}`;
/** "Morningside Ave (Scarborough)": the name with the area of a piece that is a different street sharing the name. */
export const areaName = (name, area) => (area ? `${name} (${area})` : name);
/** The distinct areas of a street's pieces, in order: "Scarborough · Old Toronto". */
export const areaList = (areas) => [...new Set(areas ?? [])].join(' · ');
