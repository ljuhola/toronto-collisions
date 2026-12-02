// "Any street" controller: picks a street (and one of its pieces), then builds the same kind of doc route mode builds, from the street's OWN Centreline line:
// intersections within 25 m of the line, counted at their nearest point along it, through the existing chart, filters, years, bars and panels.
// No router and no outside service. All state is in state.street / state.doc (the one shared state object); this module keeps no copy.
import { state, update } from './state.js';
import { loadCities, loadNames, loadBoundary } from './data.js';
import { loadStreetIndex, loadStreetPieces } from './streetsdata.js';
import { buildRouteDoc } from './routedoc.js';
import { streetHash, areaName } from './streets.js';

let token = 0;                                              // a newer choice supersedes an older one still loading

function writeHash(push) {
  const s = state.street, h = streetHash(s.slug, s.piece), url = `${location.pathname}${location.search}${h}`;
  if (location.hash === h) return;
  if (push) history.pushState(null, '', url); else history.replaceState(null, '', url);
}

/** The street doc for a selection of years from the chosen piece in state (throws if a year's data cannot be loaded). */
export async function docForYears(years, onProgress) {
  const st = state.street, piece = st?.pieces?.[st.piece];
  if (!piece) return null;
  const city = await loadCities(years, onProgress);
  let names = null;
  try { names = await loadNames(years, city); } catch (e) { console.warn('intersection names unavailable', e); }
  const boundary = await loadBoundary();
  // `steps` names the street over its whole length, so the same no-data rules as on a route apply by name
  const route = { coords: piece.c, steps: [{ name: st.name, ref: '', distance: piece.k * 1000 }] };
  const doc = buildRouteDoc({ city, names, route, from: { label: piece.e[0] }, to: { label: piece.e[1] }, profile: undefined, boundary });
  doc.slug = 'street'; doc.name = areaName(st.name, piece.a); doc.profile = undefined;
  doc.boundary_ok = !!boundary; doc.names_ok = !!names;
  doc.routeKey = `street:${st.slug}:${st.piece}`;
  doc.street = { shown_km: piece.k, full_km: piece.f, piece: st.piece, pieces: st.pieces.length };
  return doc;
}

/** Open a street (piece 0 = the longest). The street panel shows "Loading…" until the lines and the year files are there. */
export async function openStreet(slug, piece = 0, { push = true } = {}) {
  const my = ++token;
  update({ view: 'street', street: { slug, name: null, pieces: [], piece, status: 'loading', error: null }, doc: null, selected: null, selectedIx: null });
  writeHash(push);
  try {
    const entry = (await loadStreetIndex()).find((s) => s.slug === slug);
    if (!entry) throw Object.assign(new Error('That street is not in the street index.'), { name: 'NotFound' });
    const pieces = await loadStreetPieces(entry);
    if (my !== token) return;
    const p = Math.min(Math.max(0, piece), pieces.length - 1);
    update({ street: { ...state.street, name: entry.name, cls: entry.cls, pieces, piece: p, status: 'ready' } });
    writeHash(false);
    const doc = await docForYears(state.yearsSel);
    if (my !== token || state.view !== 'street') return;
    update({ doc, selected: null, selectedIx: null });
  } catch (e) {
    if (my !== token) return;
    console.error(e);
    update({ street: { ...state.street, status: 'error', error: { message: e.name === 'NotFound' ? e.message : `The street could not be loaded (${e.message}). Check your connection and try again.` } } });
  }
}

/** Switch to another piece of the open street. */
export async function selectPiece(n) {
  const st = state.street;
  if (!st || st.status !== 'ready' || n === st.piece || !st.pieces[n]) return;
  const my = ++token;
  update({ street: { ...st, piece: n }, doc: null, selected: null, selectedIx: null });
  writeHash(false);
  try {
    const doc = await docForYears(state.yearsSel);
    if (my !== token || state.view !== 'street') return;
    update({ doc, selected: null, selectedIx: null });
  } catch (e) {
    if (my !== token) return;
    console.error(e);
    update({ street: { ...state.street, status: 'error', error: { message: `The collision data could not be loaded (${e.message}). Reload the page and try again.` } } });
  }
}
