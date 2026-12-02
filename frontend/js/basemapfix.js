// OpenFreeMap's "positron" style is not ours. Three of its road-shield layers (highway-shield-non-us, highway-shield-us-interstate, road_shield_us) filter on
// ["<=", ["get", "ref_length"], 6], and a road with no `ref_length` makes MapLibre log "Expected value to be of type number, but found null instead." (once per thread, on every load).
// patchBasemapStyle() runs as the style loads (map.setStyle(url, { transformStyle })) and gives that property a default that fails the comparison the same way the null did
// (a missing ref_length is not <= 6, so the feature is left out exactly as before), without the warning. Pure functions: node-tested.

const BIG = 1e9;                                                                   // "not <= 6" and "not < 6": a missing number counts as huge
const LOW = -1e9;                                                                  // for > and >=: a missing number counts as tiny
const NUMERIC_PROPS = new Set(['ref_length']);                                     // only the properties known to be missing on some features

const isGet = (e) => Array.isArray(e) && e[0] === 'get' && e.length === 2 && typeof e[1] === 'string';
const guard = (e, op) => (isGet(e) && NUMERIC_PROPS.has(e[1]) ? ['coalesce', e, op === '<' || op === '<=' ? BIG : LOW] : e);

/** Rewrite a filter or expression: inside a numeric comparison a bare ["get", "<known property>"] becomes ["coalesce", ["get", ...], default]. Returns a new value. */
export function guardExpression(expr) {
  if (!Array.isArray(expr)) return expr;
  const op = expr[0];
  if (['<', '<=', '>', '>='].includes(op) && expr.length === 3) return [op, guard(expr[1], op), guard(expr[2], op)];
  return expr.map((x) => guardExpression(x));
}

/** @param style a style document (as MapLibre fetched it)  @returns the same document with those filters guarded; every other layer is untouched */
export function patchBasemapStyle(style) {
  if (!style || !Array.isArray(style.layers)) return style;
  return { ...style, layers: style.layers.map((l) => (l.filter ? { ...l, filter: guardExpression(l.filter) } : l)) };
}
