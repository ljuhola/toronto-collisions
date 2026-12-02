// Shared helpers. escapeHtml() is mandatory for any data/OSM string going into innerHTML: escape all text before inserting it as HTML.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

export const fmtInt = (n) => Number(n).toLocaleString('en-CA');
export const fmtPct = (x, digits = 1) => (x * 100).toFixed(digits) + '%';
export const fmtM = (m) => (m >= 1000 ? (m / 1000).toFixed(m % 1000 === 0 ? 0 : 2).replace(/\.?0+$/, '') + ' km' : Math.round(m) + ' m');

// Severity and road-user vocabulary shared by every module.
export const SEV_LABEL = { fatal: 'Fatal', injury: 'Injury', ftr: 'Fail to remain', pd: 'Property damage' };
/** Wherever a COUNT is printed beside a severity: the unit is a collision, never a person ("Fatal collisions 3", not "Fatal 3"). */
export const SEV_COUNT_LABEL = { fatal: 'Fatal collisions', injury: 'Injury collisions', ftr: 'Fail-to-remain collisions', pd: 'Property-damage collisions' };
export const USER_LABEL = { ped: 'Pedestrian', bike: 'Cyclist', moto: 'Motorcycle', auto: 'Car' };
// Validated ordered severity palette (light surface).
// Project palette: no green anywhere. Checked with Machado CVD simulation.
// Interface accent (buttons, selected states, links, focus outlines, route line, street lines): Lake Ontario blue, chosen 2024-11-24 ("blue A"), NOT a City of Toronto brand colour.
// Contrast 6.5:1 on the page and 6.7:1 for white text on it; CIELAB distance to the nearest data colour (grey) 54 normal / 50 protan / 57 deutan / 31 tritan, so a selected
// state is never signalled by colour alone (filled + check mark). Warm colours stay reserved for data. Keep in step with --accent in app.css.
export const ACCENT = '#0b5cad';
export const SEV_COLOR = { fatal: '#6e0a12', injury: '#d9560b', ftr: '#f8d34a', pd: '#8d8d8d' };
// Count-based colouring: one yellow→red ramp, low→high.
export const COUNT_RAMP = ['#ffffb2', '#fecc5c', '#fd8d3c', '#f03b20', '#bd0026'];

/** Wording for the pointer in use: "Tap" on a touch screen (no hover), "Click" otherwise. Called when text is built, so it follows the device. */
export const hasHover = () => typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;
export const tapOrClick = () => (hasHover() ? 'Click' : 'Tap');

/** The note under the road-user rows of every panel (intersection, street, route): one wording. */
export const ROAD_USER_NOTE = 'Each row counts collisions where at least one road user of that type was involved, not the number of vehicles or people, so the rows can add up to more than the total.';
