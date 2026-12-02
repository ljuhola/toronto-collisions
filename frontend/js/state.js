// The ONE shared state object: no parallel per-mode copies. Modules read `state` and call update(); nobody keeps a copy.
import { SEVERITIES } from './binning.js';

export const BIN_SIZES = [50, 100, 200, 500];

export const state = {
  view: 'city',          // 'city' (the landing page) | 'corridor' | 'route'
  corridor: 'yonge',
  yearsSel: [],          // the SELECTED years the views show: sorted, distinct, e.g. [2014, 2015, 2016, 2019]; ?years=2014-2016,2019 (default: the newest year)
  yearsPending: null,    // a newer selection whose files are still loading (the chips show it at once; the views keep showing yearsSel until it is ready)
  yearsProgress: null,   // {done, total} while yearsPending loads
  yearsError: null,      // {message, years} when a selection could not be loaded (the views kept the previous one)
  yearUi: { mode: 'one', anchor: null }, // what a click on a year chip does: 'one' | 'range' (anchor = first click waiting for the end) | 'pick'
  top: { open: false, sevs: ['fatal', 'injury'], dir: 'desc', query: '', shown: 50, hideLots: false, hint: null, fromList: false, scroll: 0 }, // ranking view (the "Top intersections" tab): what is shown
  streets: { open: false }, // NAV_V2 Streets view (#streets): the list of the main streets in the side panel, on the city map
  welcomeClosed: false,  // NAV_V2: the welcome card was closed in this browser (read from localStorage at start, written when the visitor closes it; js/welcome.js)
  fsumOpen: false,       // NAV_V2: the one-line filter summary is expanded to the full years + filters (Top list and street views); collapsed each time such a view opens
  years: [],             // years offered by the selector (config.js), newest first
  mode: '2d',            // '2d' | '3d'
  binM: 200,             // the single bin size for the whole app (one bin size at a time)
  filters: { sev: [...SEVERITIES], users: [] }, // users: [] = no road-user filtering
  selectedIx: null,      // Centreline intersection id whose detail panel is open (independent of the selected bin)
  selected: null,        // bin index `i` (stable: bins are never dropped, only emptied)
  rates: false,          // "Relative to traffic" switched on (intersection panel); off until the visitor asks
  trafficStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'error': the traffic counts file (loaded when the switch is first turned on)
  index: null,           // index.json
  doc: null,             // current corridor JSON (in the route view: the route doc built from the route and the year's city file)
  route: null,           // route view: {from, to: {lon, lat, label}|null, profile, status: 'idle'|'loading'|'ready'|'error', error, result, armed: 'from'|'to'|null}
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function update(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(patch);
}
