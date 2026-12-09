// App configuration in one place. Pure helpers (no DOM) so node --test can check them.

/** Years offered in the year selector. Data is built for 2014–2025; more years are enabled one at a time, here.
 */
export const ENABLED_YEARS = [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

/** Years whose figures are not directly comparable with the rest (see docs/DATA_NOTES.md, "Comparability across years"). Shown under the selector. */
export const YEAR_NOTES = [
  { from: 2020, to: 2022, text: 'Fail-to-remain and property-damage collisions were recorded far less in 2020–2022 (pandemic years), so these years are not directly comparable with the others. Fatal + injury collisions are the most reliable to compare.' },
  { from: 2014, to: 2019, text: 'Before 2020, with a different level of recording than 2020–2022. Compare with care across these periods.' },
];

/** 2020 and 2021 had much less traffic because of COVID-19, so counts of every kind are lower for that reason. Shown whenever either year is selected. */
export const COVID_YEARS = [2020, 2021];
export const COVID_NOTE = '2020 and 2021 had much less traffic because of COVID-19, so counts are lower for that reason.';

/** Multi-year selection (a range, or any combination of years). One switch: false = the single-year chips exactly as before.
 *  `?multi=1` turns it on for testing while it is off; `?multi=off` forces it off. */
export const MULTI_YEAR = true;
export function multiYearEnabled(search = '') {
  const v = new URLSearchParams(search).get('multi');
  return v === 'off' ? false : v === '1' ? true : MULTI_YEAR;
}

/** Built years that the selector offers, newest first. */
export function availableYears(builtYears) {
  const built = builtYears.map(Number).filter(Number.isInteger).sort((a, b) => b - a);
  return built.filter((y) => ENABLED_YEARS.includes(y));
}

/** The year to open: ?year=YYYY if it is offered, otherwise the newest offered year. */
export function pickYear(available, search = '') {
  const asked = Number(new URLSearchParams(search).get('year'));
  return available.includes(asked) ? asked : available[0];
}

export const yearNote = (year) => YEAR_NOTES.find((n) => year >= n.from && year <= n.to)?.text ?? null;

/** Route mode (Phase 4). One switch: false = the Route button and panel are absent and nothing talks to the routing / address services.
 *  `?route=1` turns it on for testing while it is off; `?route=off` forces it off (to test the off state). */
export const ROUTE_MODE = true;
export function routeEnabled(search = '') {
  const v = new URLSearchParams(search).get('route');
  return v === 'off' ? false : v === '1' ? true : ROUTE_MODE;
}

/** Ranking view ("Top intersections" tab in the city panel). One switch: false = no tab, the city panel exactly as before.
 *  `?ranking=1` turns it on for testing while it is off; `?ranking=off` forces it off. */
export const RANKING_VIEW = true;
export function rankingEnabled(search = '') {
  const v = new URLSearchParams(search).get('ranking');
  return v === 'off' ? false : v === '1' ? true : RANKING_VIEW;
}

/** "Any street": search any named street in Toronto (not only the 56 main streets); the street's own Centreline line goes through route mode's matching. One switch:
 *  false = the street search is the old main-streets box, nothing else changes. `?anystreet=1` turns it on for testing while it is off; `?anystreet=off` forces it off. */
export const ANY_STREET = true;
export function anyStreetEnabled(search = '') {
  const v = new URLSearchParams(search).get('anystreet');
  return v === 'off' ? false : v === '1' ? true : ANY_STREET;
}

/** "Relative to traffic": collisions per million entering vehicles in the intersection panel, off until the visitor switches it on. One switch: false = no toggle, nothing loaded.
 *  `?rates=on` (or `1`) turns it on for testing while it is off; `?rates=off` forces it off.
 *  While it is off the About page does not mention rates. Data credit for when it goes on: City of Toronto Open Data, "Traffic Volumes - Multimodal Intersection Turning Movement Counts"
 *  (https://open.toronto.ca/dataset/traffic-volumes-at-intersections-for-all-modes/, Open Government Licence – Toronto); put that line and the "Relative to traffic" bullet back into about.html. */
export const TRAFFIC_RATES = false;
export function ratesEnabled(search = '') {
  const v = new URLSearchParams(search).get('rates');
  return v === 'off' ? false : (v === '1' || v === 'on') ? true : TRAFFIC_RATES;
}

/** NAV_V2: a row of views (Map | Streets | Top intersections | About) and an always-visible search field with the Route button beside it. On phones the row is a bottom bar.
 *  false = the old layout (`?nav=off` shows it for testing; `?nav=2` turns the new one on while the flag is off). */
export const NAV_V2 = true;
export function navV2Enabled(search = '') {
  const v = new URLSearchParams(search).get('nav');
  return v === 'off' ? false : (v === '2' || v === 'on') ? true : NAV_V2;
}

/** Contact email for the About page. Written with "(a)" instead of "@" so spam harvesters that read the page or the source do not find a real address; the About page shows it as plain text, with no mailto link. Empty = no contact section at all. */
export const CONTACT_EMAIL = 'torontocollisions(a)outlook.com';
/** The address to show (as written, "(a)" or "@"), or null when none is set or it does not look like an email address. */
export function contactEmail(value = CONTACT_EMAIL) {
  const v = String(value ?? '').trim();
  return /^[^\s@<>"'()]+(\(a\)|@)[^\s@<>"'()]+\.[^\s@<>"'()]+$/.test(v) ? v : null;
}
