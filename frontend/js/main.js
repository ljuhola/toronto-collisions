// Startup + wiring. All shared state lives in state.js.
import { state, update, subscribe, BIN_SIZES } from './state.js';
import { loadIndex, loadCorridorYears, loadNames, loadCorridorLines, loadAllIntersections } from './data.js';
import { binCollisions, SEVERITIES, USERS } from './binning.js';
import * as map2d from './map2d.js';
import * as map3d from './map3d.js';
import * as ixlayer from './ixlayer.js';
import * as citylayer from './citylayer.js';
import { ensureCity, cityBounds, updateCity, renderCitySummary, renderCityLegend, renderCityLoading, renderCityError, renderHexTip } from './cityview.js';
import { fitPitchedToCoords, mobilePanelOverlapPx, mobileHeaderOverlapPx, centreForVisibleArea } from './camera.js';
import { renderChart } from './chart.js';
import { renderDetail, renderStreetSummary, renderFooter } from './panel.js';
import { renderIntersection, renderIntersectionLoading } from './intersections.js';
import { escapeHtml, fmtInt, SEV_COLOR, SEV_LABEL, SEV_COUNT_LABEL, USER_LABEL, tapOrClick } from './util.js';
import { mountAttribution } from './attribution.js';
import { patchBasemapStyle } from './basemapfix.js';
import { mountWelcome, syncWelcome, readClosed, writeClosed, mappedTotal, extraSheetHeight } from './welcome.js';
import { availableYears, routeEnabled, multiYearEnabled, rankingEnabled, anyStreetEnabled, ratesEnabled, navV2Enabled } from './config.js';
import { mountNav, syncNav } from './nav.js';
import { loadTraffic } from './trafficdata.js';
import * as streetmode from './streetmode.js';
import { mountStreetSearch } from './streetsearch.js';
import { loadStreetIndex } from './streetsdata.js';
import { parseStreetHash, baseNorm, pieceLabel, fmtKm, areaName } from './streets.js';
import { parsePos, withPos, withoutPos } from './urlpos.js';
import { rankRows, parseSort, withSort, normSevs, SEV_ORDER, PAGE } from './ranking.js';
import { filterSummary } from './topfilters.js';
import { renderStreetsList } from './streetslist.js';
import { buildIxIndex } from './ixsearch.js';
import { mountTop, syncTop } from './rankingui.js';
import { severityTable, nodeIndex } from './nodestats.js';
import { parseSelection, formatSelection, labelSelection, applyClick, modeFor, sameSelection, avgSuffix, docPeriod } from './yearsel.js';
import { mountYearUi, syncYearUi } from './yearui.js';
import * as routelayer from './routelayer.js';
import * as routemode from './routemode.js';
import { mountRoutePanel, syncRoutePanel } from './routeui.js';

const $ = (id) => document.getElementById(id);
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
let map, bins = [];
let popup = null, savedCityCam = null, linesLoaded = false; // corridor popup on the city map; where the city camera was when a corridor was opened
let hoverCell = null; // hexagon under the pointer in the city view
let lastHover = null; // last pointer event over the map, to re-place the tooltip when its content grows
let tipNames = null, tipNamesStarted = false; // intersection names for the hexagon tooltip: fetched lazily on the first hover
let cityData = null, cityToken = 0, cityFitted = false, citySummary = null; // city view: decoded file + grid, render guard, first-fit flag, what is drawn
let navOn = false, routeOn = false, multiOn = false, rankingOn = false, anyOn = false, ratesOn = false, routePanel = null;
let trafficData = null, trafficError = null;   // the traffic counts file and why it failed (the switch and the status are in the shared state)
let topNames = null, topNamesKey = '', topNamesState = 'idle', topSig = ''; // ranking view: names for the selection (lazy), and what the list currently shows       // route mode switched on (config.js), and the panel's input handles
let corridorNames = new Map(); // slug -> corridor entry, for the search box (UI lookup, not app state)

function segmented(el, label, options, current, onPick) {
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);
  el.innerHTML = options.map((o) => `<button type="button" data-v="${escapeHtml(o.value)}" aria-pressed="${String(o.value) === String(current)}">${escapeHtml(o.label)}</button>`).join('');
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) onPick(b.dataset.v); };
}

// On phones the "Segment" length toggle lives next to the chart it controls (keeps the header to one row); on wider screens it stays in the header.
const narrowScreen = window.matchMedia('(max-width: 800px)');
function placeSegControl() {
  const wrap = document.querySelector('.seg-wrap'), target = narrowScreen.matches ? $('chart-tools') : document.querySelector('.controls');
  if (wrap && target && wrap.parentElement !== target) target.appendChild(wrap);
  if (navOn) { const mt = $('mode-toggle'), t2 = narrowScreen.matches ? $('chart-tools') : document.querySelector('.controls'); if (mt && t2 && mt.parentElement !== t2) t2.insertBefore(mt, t2.firstChild); }   // NAV_V2 phone: no header row, so 2D | 3D sits with the chart tools
}

function buildControls() {
  placeSegControl();
  narrowScreen.addEventListener('change', () => { placeSegControl(); document.documentElement.style.setProperty('--topbar-h', `${mobileHeaderOverlapPx()}px`); });
  // 40+ corridors do not fit a button row: a native type-to-search input (<datalist>), alphabetical,
  // only corridors that have data for the shown year. Picking an option, or typing an exact name, switches corridor.
  const list = state.index.corridors.filter((c) => state.yearsSel.every((y) => c.years.includes(y))).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const bySlug = new Map(list.map((c) => [c.slug, c]));
  const byName = new Map(list.map((c) => [c.name.toLowerCase(), c.slug]));
  if (anyOn) {
    // one combobox for the main streets and every other named street (any street: streetsearch.js)
    mountStreetSearch($('corridor-picker'), {
      main: () => list, get listMainWhenEmpty() { return navOn && !streetsListOpen(); }, loadIndex: loadStreetIndex, pickMain: (slug) => { if (slug !== state.corridor || state.view !== 'corridor') openCorridor(slug); },
      pickStreet: (slug) => streetmode.openStreet(slug),
      intersections: { cached: ixCached, load: ixLoad, pick: (id) => openIntersection(id), period: () => labelSelection(state.yearsSel) }, current: () => (state.view === 'corridor' ? bySlug.get(state.corridor)?.name ?? '' : state.view === 'street' ? state.street?.name ?? '' : ''),
    });
    $('corridor-search').value = state.view === 'corridor' ? bySlug.get(state.corridor)?.name ?? '' : '';
  } else {
    $('corridor-picker').innerHTML = `<label class="lbl sr" for="corridor-search">Main street</label>
      <input id="corridor-search" type="search" list="corridor-list" autocomplete="off" spellcheck="false" placeholder="Search main streets…">
      <datalist id="corridor-list">${list.map((c) => `<option value="${escapeHtml(c.name)}" label="${escapeHtml(c.extent)}"></option>`).join('')}</datalist>`;
    const box = $('corridor-search');
    box.value = state.view === 'corridor' ? bySlug.get(state.corridor)?.name ?? '' : '';
    box.onfocus = () => box.select(); // typing replaces the current name, so the full list is searchable
    box.oninput = () => { const slug = byName.get(box.value.trim().toLowerCase()); if (slug && (slug !== state.corridor || state.view !== 'corridor')) openCorridor(slug); };
    // Enter / committing a partial query picks the best match: names starting with it first, then names containing it.
    const best = (q) => { q = q.trim().toLowerCase(); if (!q) return null; const l = [...list]; return (l.find((c) => c.name.toLowerCase().startsWith(q)) ?? l.find((c) => c.name.toLowerCase().includes(q)))?.slug ?? null; };
    const commit = () => { const slug = byName.get(box.value.trim().toLowerCase()) ?? best(box.value); if (slug && (slug !== state.corridor || state.view !== 'corridor')) openCorridor(slug); if (slug) box.value = bySlug.get(slug).name; };
    box.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); box.blur(); } };
    box.onchange = commit;
    box.onblur = () => { box.value = state.view === 'corridor' ? bySlug.get(state.corridor)?.name ?? '' : ''; }; // revert stray text

  }
  corridorNames = bySlug;
  $('back-to-city').onclick = () => goCity();
  $('route-btn').hidden = !routeOn; $('route-link').hidden = !routeOn;
  if (routeOn) {
    $('route-btn').onclick = $('route-link').onclick = () => {
      const go = state.view === 'route' ? null : state.route ? routemode.resumeRoute() : routemode.startRoute();
      if (navOn) Promise.resolve(go).then(showRouteInputs);                    // NAV_V2: the route inputs are always in view and ready to type in
    };
    routePanel = mountRoutePanel($('route-panel'), {
      onPick: (w) => routemode.armPoint(w), onSearch: (w, q) => (q ? routemode.searchAddress(q) : (routemode.cancelSearch(), Promise.resolve(null))),
      onChoose: (w, r) => routemode.setPoint(w, { lon: r.lon, lat: r.lat, label: r.label, text: r.detail ? `${r.label}, ${r.detail}` : r.label }),
      onSwap: () => routemode.swapPoints(), onClear: () => routemode.clearRoute(), onProfile: (p) => routemode.setProfile(p), onRetry: () => routemode.fetchRoute(),
    });
  }
  mountYearUi({
    onChip: (y) => {
      const r = applyClick(state.yearsPending ?? state.yearsSel, state.yearUi.mode, state.yearUi.anchor, y, state.years);
      if (r.anchor != null) update({ yearUi: { ...state.yearUi, anchor: r.anchor } });   // Range mode, first click: just marks the start
      else setYears(r.sel, null);
    },
    onMode: (m) => update({ yearUi: { mode: m, anchor: null } }),
    onSet: (sel) => setYears(sel, null),
    onResync: () => syncYearUi(state),
  }, { years: state.years, multi: multiOn });
  if (rankingOn) {
    mountTop($('top-panel'), { onSort: topSort, onToggleSev: topToggleSev, onDir: topDir, onHideLots: (v) => topLight({ hideLots: v, shown: PAGE }), onQuery: (q) => topLight({ query: q, shown: PAGE }), onMore: () => topLight({ shown: state.top.shown + PAGE }), onOpen: openFromList });
    $('tab-map').onclick = () => { if (state.top.open || state.selectedIx != null) update({ top: { ...state.top, open: false }, selectedIx: null }); };
    $('tab-top').onclick = () => { if (!state.top.open || state.selectedIx != null) update({ top: { ...state.top, open: true }, selectedIx: null }); };
  }
  if (navOn) {
    mountWelcome($('welcome'), { onSearch: welcomeSearch, onRoute: () => $('route-btn').click(), onTop: () => goTop(), onClose: closeWelcome }, { routeOn, topOn: rankingOn });
    new ResizeObserver(fitSheetToWelcome).observe($('welcome'));                 // the number line can wrap: the sheet follows the card's height
    narrowScreen.addEventListener('change', fitSheetToWelcome); window.addEventListener('resize', fitSheetToWelcome);
  }
  segmented($('mode-toggle'), 'View', [{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }], state.mode, (v) => update({ mode: v }));
  segmented($('bin-toggle'), 'Segment length', BIN_SIZES.map((b) => ({ value: b, label: b + ' m' })), state.binM, (v) => update({ binM: +v, selected: null }));

  $('sev-filter').innerHTML = SEVERITIES.map((s) => `<button type="button" class="chip" data-k="sev" data-v="${s}" aria-pressed="true" aria-label="${escapeHtml(SEV_COUNT_LABEL[s])}" title="${escapeHtml(SEV_COUNT_LABEL[s])}"><i class="sw" style="background:${SEV_COLOR[s]}"></i>${escapeHtml(SEV_LABEL[s])}</button>`).join('');
  $('user-filter').innerHTML = USERS.map((u) => `<button type="button" class="chip" data-k="users" data-v="${u}" aria-pressed="false">${escapeHtml(USER_LABEL[u])}</button>`).join('');
  $('filters').onclick = (e) => {
    const b = e.target.closest('button.chip'); if (!b) return;
    const list = state.filters[b.dataset.k], v = b.dataset.v;
    const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
    update({ filters: { ...state.filters, [b.dataset.k]: next }, selected: null });
  };
  $('top-fsum-btn').onclick = () => {
    const open = !state.fsumOpen; update({ fsumOpen: open });
    if (open) { const first = [...$('year-picker').querySelectorAll('button, select, input'), ...$('filters').querySelectorAll('button')].find((e) => e.offsetParent !== null); (first ?? $('filters')).focus(); }   // focus moves into the filters
    else $('top-fsum-btn').focus();
  };
  $('filters-reset').onclick = () => {                                              // "Reset filters": the filters and the years back to the defaults; the view (street, position, tab) stays
    update({ filters: { sev: [...SEVERITIES], users: [] }, selected: null, yearUi: { mode: 'one', anchor: null } });
    if (state.years.length) setYears([state.years[0]]);
  };
}

function syncControls() {
  syncYearUi(state);
  for (const [id, cur] of [['mode-toggle', state.mode], ['bin-toggle', state.binM]]) {
    for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === String(cur)));
  }
  const cb = $('corridor-search'); if (cb && document.activeElement !== cb) cb.value = state.view === 'corridor' ? corridorNames.get(state.corridor)?.name ?? '' : state.view === 'street' ? state.street?.name ?? '' : '';
  for (const b of $('filters').querySelectorAll('button.chip')) b.setAttribute('aria-pressed', String(state.filters[b.dataset.k].includes(b.dataset.v)));
}

// ---- routing: the city map is the landing page; #street/<slug> opens a street (a main street first, otherwise a street of the any-street index); browser Back/Forward work
// Old links keep working forever: #corridor/<slug> is rewritten to #street/<slug> (or to #city when the slug is not a main street).
const mainSlugs = (index) => new Set((index ?? state.index)?.corridors.map((c) => c.slug) ?? []);
function parseHash(index = state.index) {
  const old = /^#\/?corridor\/([a-z0-9-]+)$/.exec(location.hash);
  if (old) {
    const to = mainSlugs(index).has(old[1]) ? `#street/${old[1]}` : '#city';
    history.replaceState(history.state, '', `${location.pathname}${location.search}${to}`);   // no hashchange event: the caller carries on with the new form
  }
  const st = parseStreetHash(location.hash);
  if (st && mainSlugs(index).has(st.slug)) {                                                 // a main street wins over an any-street slug (the pipeline never emits a clash: build_streets.py)
    if (st.piece > 0) history.replaceState(history.state, '', `${location.pathname}${location.search}#street/${st.slug}`);   // a main street has no pieces
    return { view: 'corridor', slug: st.slug };
  }
  if (st && anyOn) return { view: 'street', slug: st.slug, piece: st.piece };
  const r = routeOn ? routemode.parseRouteHash(location.hash) : null;
  if (r) return { view: 'route', route: r };
  const ix = /^#\/?intersection\/(\d{1,9})$/.exec(location.hash);
  if (ix) return { view: 'city', intersection: Number(ix[1]) };
  return { view: 'city', top: navOn && rankingOn && location.hash === '#top', streets: navOn && location.hash === '#streets' };   // #top (NAV_V2): the ranking list
}
const hashFor = (view, slug) => (view === 'corridor' ? `#street/${slug}` : '#city');
const knownCorridor = (slug) => !!state.index?.corridors.some((c) => c.slug === slug && state.yearsSel.every((y) => c.years.includes(y)));
function saveCityCamera() { if (state.view === 'city' && cityFitted) savedCityCam = { center: map.getCenter().toArray(), zoom: map.getZoom() }; }

async function openCorridor(slug, push = true) {
  if (!knownCorridor(slug)) return;
  popup?.remove();
  saveCityCamera();
  const doc = state.doc?.slug === slug && sameSelection(docPeriod(state.doc).years, state.yearsSel) ? state.doc : await loadCorridorYears(slug, state.yearsSel);
  if (push && location.hash !== hashFor('corridor', slug)) history.pushState(null, '', hashFor('corridor', slug));
  update({ view: 'corridor', corridor: slug, doc, selected: null, selectedIx: null });   // filters (state.filters) are shared, so they carry over
}
const writeYearsUrl = (sel) => {
  const q = new URLSearchParams(location.search); q.delete('year'); q.set('years', formatSelection(sel));
  history.replaceState(null, '', `${location.pathname}?${q.toString().replace(/%2C/gi, ',')}${location.hash}`);   // commas stay readable: ?years=2014-2016,2019
};
let yearsToken = 0;
/** Change the selected years. The chips (and the URL) change at once; the views keep showing the old selection, dimmed, until every file has arrived
 *  and the data is combined, then switch together. A newer choice supersedes an older one still loading; a failure keeps the old selection and says which years failed. */
async function setYears(sel, anchor = null) {
  sel = [...new Set(sel)].filter((y) => state.years.includes(y)).sort((a, b) => a - b);
  if (!multiOn && sel.length > 1) sel = [sel[sel.length - 1]];
  if (!sel.length) return;
  if (sameSelection(sel, state.yearsPending ?? state.yearsSel)) { update({ yearUi: { ...state.yearUi, anchor } }); return; }
  if (sameSelection(sel, state.yearsSel)) { ++yearsToken; writeYearsUrl(sel); update({ yearsPending: null, yearsProgress: null, yearsError: null, yearUi: { ...state.yearUi, anchor } }); return; }
  const my = ++yearsToken;
  update({ yearsPending: sel, yearsProgress: { done: 0, total: sel.length }, yearsError: null, yearUi: { ...state.yearUi, anchor } });
  writeYearsUrl(sel);
  const onProgress = (done, total) => { if (my === yearsToken) { state.yearsProgress = { done, total }; syncYearUi(state); } };
  const patch = { yearsSel: sel, yearsPending: null, yearsProgress: null };
  try {
    if (state.view === 'corridor') patch.doc = await loadCorridorYears(state.corridor, sel, onProgress);
    else if (state.view === 'route') patch.doc = await routemode.docForYears(sel, onProgress);
    else if (state.view === 'street') patch.doc = await streetmode.docForYears(sel, onProgress);
    else await ensureCity(sel, state.index, onProgress);
  } catch (e) {
    if (my !== yearsToken) return;
    console.error(e);
    writeYearsUrl(state.yearsSel);
    update({ yearsPending: null, yearsProgress: null, yearsError: { years: sel, message: `Could not load ${labelSelection(sel)} (${e.message}). Showing ${labelSelection(state.yearsSel)} again.` } });
    return;
  }
  if (my !== yearsToken) return;
  popup?.remove(); hideHexTip();
  tipNames = null; tipNamesStarted = false;                               // names belong to a selection's city files
                                                                          // the open intersection stays through a year change: its panel is redrawn for the new years ("No collisions in …" when there are none)
  update(patch);
}

function goCity(push = true) {
  if (state.view === 'city') return;
  if (push) history.pushState(null, '', '#city');
  update({ view: 'city', selectedIx: null });
}
/** NAV_V2: after the Route button, open the sheet if it is collapsed (phone), scroll the panel or sheet to the top and focus the first address field. */
function showRouteInputs() {
  const sheet = $('sheet');
  if (narrowScreen.matches && sheet.classList.contains('collapsed')) { sheet.classList.remove('collapsed'); $('sheet-toggle').setAttribute('aria-expanded', 'true'); setTimeout(() => { map.resize(); fit(); }, 260); }
  requestAnimationFrame(() => {
    const sc = sideScroller(); if (sc) sc.scrollTop = 0;
    $('rp-from')?.focus({ preventScroll: true });
  });
}
// NAV_V2 view row: Map = the city map, Top = the ranking list (#top), Streets = the search field with the 56 main streets listed.
function goMap(push = true) {
  if (state.view === 'city' && !state.top.open && !state.streets.open && state.selectedIx == null) return;
  if (push) history.pushState(null, '', '#city');
  update({ view: 'city', selectedIx: null, top: { ...state.top, open: false }, streets: { open: false } });
}
/** The Streets view (#streets): the city map with the list of the main streets in the side panel; opening a street keeps Streets the active tab; Back returns to the list. */
const streetsListOpen = () => state.view === 'city' && state.streets.open && !state.top.open && state.selectedIx == null;
function goStreets(push = true) {
  if (streetsListOpen()) return;
  if (push) history.pushState(null, '', '#streets');
  update({ view: 'city', selectedIx: null, top: { ...state.top, open: false }, streets: { open: true } });
  if (narrowScreen.matches && $('sheet').classList.contains('collapsed')) { $('sheet').classList.remove('collapsed'); $('sheet-toggle').setAttribute('aria-expanded', 'true'); setTimeout(() => { map.resize(); fit(); }, 260); }
  requestAnimationFrame(() => { const sc = sideScroller(); if (sc) sc.scrollTop = 0; });
}
function goTop(push = true) {
  if (state.view === 'city' && state.top.open && state.selectedIx == null) return;
  if (push) history.pushState(null, '', '#top');
  update({ view: 'city', selectedIx: null, top: { ...state.top, open: true }, streets: { open: false } });
}
async function applyRoute() {
  const r = parseHash();
  if (r.view === 'street') { if (state.view !== 'street' || state.street?.slug !== r.slug || state.street?.piece !== r.piece) await streetmode.openStreet(r.slug, r.piece, { push: false }); }
  else if (r.view === 'route') { if (state.view !== 'route' || routemode.routeHash(state.route) !== routemode.routeHash(r.route)) await routemode.startRoute(r.route, { push: false }); }
  else if (r.intersection != null) await openIntersection(r.intersection, false);
  else if (r.view === 'corridor' && knownCorridor(r.slug)) { if (state.view !== 'corridor' || state.corridor !== r.slug) await openCorridor(r.slug, false); } else if (navOn && r.top) goTop(false);
  else if (navOn && r.streets) goStreets(false);
  else if (navOn) goMap(false);
  else goCity(false);
}

/** Show the layers of the active view only. */
function applyView() {
  const city = state.view === 'city';
  if (!city) { hideHexTip(); popup?.remove(); }
  document.body.dataset.view = state.view;
  document.documentElement.style.setProperty('--topbar-h', `${mobileHeaderOverlapPx()}px`); // the header differs per view; recomputed after the view's CSS applies
  citylayer.setVisible(map, city);
  $('city-tabs').hidden = !(rankingOn && city);
  $('tab-map').setAttribute('aria-pressed', String(!state.top.open)); $('tab-top').setAttribute('aria-pressed', String(state.top.open));
  if (routeOn || anyOn) routelayer.setVisible(map, (routeOn && state.view === 'route') || (anyOn && state.view === 'street'));
  if (city) { map2d.setVisible(map, false); map3d.setVisible(map, false); ixlayer.setVisible(map, false); } else ixlayer.setVisible(map, true);
  $('map').setAttribute('aria-label', city ? 'Map of collisions across Toronto' : 'Map of collisions along the selected street');
}

const tipEl = () => document.getElementById('maptip') ?? Object.assign(document.createElement('div'), { id: 'maptip', className: 'maptip', hidden: true, role: 'tooltip' });
function hideHexTip() {
  hoverCell = null;
  const t = document.getElementById('maptip'); if (t) t.hidden = true;
  if (map?.getLayer('hex-hover')) { citylayer.setHover(map, null); citylayer.setCorridorHover(map, null); }
}
const place = (t, e) => {
  const box = $('map').getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = `${Math.max(4, Math.min(e.point.x + 16, box.width - w - 4))}px`;
  t.style.top = `${Math.max(4, Math.min(e.point.y + 16, box.height - h - 4))}px`;
};
const lineAt = (e) => (map.getZoom() >= citylayer.LINES_MIN_ZOOM ? map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['corr-hit'] })[0] : null);
/** Load the names once, on the first hexagon hover (69 KB gzipped); a failure just leaves the tooltip without names. When they arrive the open tooltip is redrawn. */
function startTipNames() {
  if (tipNamesStarted || !cityData) return;
  tipNamesStarted = true;
  loadNames(state.yearsSel, cityData.city).then((names) => {
    tipNames = names;
    const t = document.getElementById('maptip');
    if (t && !t.hidden && hoverCell != null) { renderHexTip(t, cityData, state.filters, hoverCell, tipNames); if (lastHover) place(t, lastHover); }
  }).catch((e) => console.warn('intersection names unavailable for the tooltip', e));
}
/** Hover in the city view. Priority: intersection circle > corridor line > hexagon. A hexagon shows its details under the current filters; a corridor line shows its name. */
function hoverCity(e) {
  lastHover = e;
  const z = map.getZoom();
  const circle = z >= 14.5 && map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['city-nodes'] }).length > 0;
  const line = circle ? null : lineAt(e);
  const hex = circle || line || z >= 14.5 ? null : map.queryRenderedFeatures(e.point, { layers: ['hex-fill'] })[0];
  map.getCanvas().style.cursor = circle || line || hex ? 'pointer' : '';
  if (line) {
    const t = tipEl(); if (!t.isConnected) $('map').appendChild(t);
    hoverCell = null; citylayer.setHover(map, null); citylayer.setCorridorHover(map, line.properties.slug);
    t.replaceChildren();
    const b = document.createElement('b'); b.textContent = line.properties.name;
    const sub = document.createElement('div'); sub.className = 'mt-sub'; sub.textContent = line.properties.extent;
    const hint = document.createElement('div'); hint.className = 'mt-hint'; hint.textContent = `${tapOrClick()} to open the street view`;
    t.append(b, sub, hint); t.hidden = false; place(t, e);
    return;
  }
  citylayer.setCorridorHover(map, null);
  if (!hex) { hideHexTip(); return; }
  const cell = hex.properties.c, t = tipEl();
  if (!t.isConnected) $('map').appendChild(t);
  startTipNames();
  if (cell !== hoverCell) { hoverCell = cell; citylayer.setHover(map, cell); renderHexTip(t, cityData, state.filters, cell, tipNames); }
  t.hidden = false; place(t, e);
}
/** Click on a corridor line: a popup with its name, extent and total, and a button that opens the corridor view. */
function showCorridorPopup(lngLat, slug) {
  const c = state.index.corridors.find((x) => x.slug === slug);
  if (!c) return;
  popup?.remove();
  hideHexTip();
  const box = document.createElement('div'); box.className = 'corr-pop';
  const h = document.createElement('b'); h.textContent = c.name;
  const p = document.createElement('div'); p.className = 'muted small';
  const total = state.yearsSel.reduce((n, y) => n + (c.counts?.[y] ?? 0), 0);
  p.textContent = `${c.extent} · ${fmtInt(total)} collisions in ${labelSelection(state.yearsSel)}${avgSuffix(total, state.yearsSel.length)} (all severities)`;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'popbtn'; btn.textContent = 'Open street view';
  btn.onclick = () => { popup?.remove(); openCorridor(slug); };
  box.append(h, p, btn);
  popup = new maplibregl.Popup({ closeButton: true, maxWidth: '280px', offset: 8 }).setLngLat(lngLat).setDOMContent(box).addTo(map);
}
/** Click on a hexagon: fit the camera to it at street zoom (never below 14.8, so the circles are shown), clear of the header and the mobile sheet. */
function zoomToHex(hex) {
  hideHexTip();
  const ring = hex.geometry.coordinates[0], lons = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
  const header = mobileHeaderOverlapPx(), sheet = mobilePanelOverlapPx();
  const padding = { top: 40 + header, left: 40, right: 40, bottom: 40 + sheet };
  const bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  const zoom = Math.min(17, Math.max(14.8, map.cameraForBounds(bounds, { padding }).zoom));   // the zoom that fits the hexagon, floored so circles are shown
  const centre = centreForVisibleArea(map, [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2], zoom, padding); // cameraForBounds' own centre ignores the padding
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.easeTo({ center: centre, zoom, bearing: 0, pitch: 0, duration: reduce ? 0 : 700 });
}

// A shared link can carry the map position (?pos=zoom/lat/lon, js/urlpos.js). Until the visitor moves the map or chooses another view, every fit puts the map back there instead.
let sharedCam = null, startupDone = false, posTimer = null;
function applySharedCam() {
  if (!sharedCam || !map) return false;
  map.jumpTo({ center: sharedCam.center, zoom: sharedCam.zoom, bearing: 0, pitch: 0 });
  return true;
}
/** A fit the visitor caused (another view, street, route, 2D/3D): the shared position no longer applies. */
function userFit() { if (startupDone) sharedCam = null; fit(); }
/** Keep the address in step with the map, so the link in the address bar always opens here. */
/** ?pos= belongs to the city map view only (the plain city map, not the Streets list or the Top list, which have their own hash). */
const posWanted = () => state.view === 'city' && !state.top.open && !state.streets.open && !/^#\/?intersection\//.test(location.hash);
/** Every other view is defined by its hash: drop a leftover ?pos= (a link that carried one, or the position of the map we just left). */
function syncPosUrl() {
  if (!startupDone) return;
  if (posWanted()) { schedulePosUrl(); return; }
  clearTimeout(posTimer);
  if (new URLSearchParams(location.search).has('pos')) history.replaceState(history.state, '', `${location.pathname}${withoutPos(location.search)}${location.hash}`);
}
function schedulePosUrl() {
  clearTimeout(posTimer);
  posTimer = setTimeout(() => {
    if (!startupDone || !map || !posWanted()) return;
    const c = map.getCenter();
    history.replaceState(history.state, '', `${location.pathname}${withPos(location.search, map.getZoom(), c.lat, c.lng)}${location.hash}`);
  }, 250);
}

function fitCity(animate = true) {
  if (applySharedCam()) return;
  if (!cityData) return;
  const [sw, ne] = cityBounds(cityData.city), header = mobileHeaderOverlapPx();
  document.documentElement.style.setProperty('--topbar-h', `${header}px`); // keeps the map controls clear of the header (its height differs per view)
  fitPitchedToCoords(map, [sw, ne], { pitch: 0, bearing: 0, animate, padding: { top: 16 + header, left: 24, right: 24, bottom: 24 + mobilePanelOverlapPx() } });
}

/** Corridor overview lines for the city map. A failure only means no lines: the hexagons and circles still work. */
async function loadLines() {
  if (linesLoaded) return;
  try { citylayer.setCorridorLines(map, await loadCorridorLines()); linesLoaded = true; } catch (e) { console.warn('corridor lines unavailable', e); }
}

/** City view render: load the file on first use (readable error if it is bad), then redraw hexagons / circles for the current zoom and filters. */
async function renderCity() {
  const token = ++cityToken, el = $('detail');
  syncControls();
  renderFooter($('footer'), { index: state.index, years: state.yearsSel });
  $('title-extent').textContent = `All of Toronto · ${labelSelection(state.yearsSel)}`;
  if (!cityData || !sameSelection(cityData.years, state.yearsSel)) {   // first time, or the selection changed
    if (state.selectedIx == null) renderCityLoading(el);
    try { [cityData] = await Promise.all([ensureCity(state.yearsSel, state.index), loadLines()]); } catch (e) {
      console.error(e);
      if (token === cityToken && state.view === 'city') { renderCityError(el, e); $('title-extent').textContent = 'City map unavailable'; document.body.dataset.cityError = e.name || 'Error'; }
      return;
    }
  }
  if (token !== cityToken || state.view !== 'city') return; // superseded by a newer render or a switch back to the corridor view
  if (state.selectedIx != null && /^#\/?intersection\//.test(location.hash)) {   // an #intersection/<id> link: the id must be an intersection with a collision in some year (no collisions in the selected years is fine: the panel says so)
    const all = await loadAllIx().catch(() => null);
    if (token !== cityToken || state.view !== 'city') return;
    if (!all || !all.pos.has(state.selectedIx)) { history.replaceState(history.state, '', `${location.pathname}${location.search}#city`); state.selectedIx = null; pendingFly = null; }
  }
  if (!cityFitted) { cityFitted = true; fitCity(false); }
  citySummary = updateCity(map, cityData, state.filters, state.selectedIx, true);
  hideHexTip();                                           // filters or view changed: the old tooltip would show stale numbers
  renderSide();
  const b = document.body.dataset;
  b.cityReady = '1'; b.cityLevel = String(citySummary.level); b.cityCircles = String(citySummary.circles); b.cityMatched = String(citySummary.matched);
  b.ready = '1';
  if (pendingFly != null) { const id = pendingFly; pendingFly = null; flyToIntersection(id); revealDetail(); }   // after the first fit: an intersection link or a search result
}

/** Any-street view: the street panel (pieces, shown share, main-street link) and the street's line. With no doc yet (loading, error) the bubbles and the chart are cleared. */
function renderStreet() {
  const st = state.street;
  document.body.dataset.route = state.doc ? 'ready' : 'idle';
  $('street-panel').innerHTML = streetPanelHtml(st, state.doc);
  routelayer.setRoute(map, state.doc, st?.pieces?.[st.piece]?.c ?? null);
  if (!state.doc) {
    bins = [];
    map2d.setData(map, { line: [[0, 0], [0, 0]], line_m: [0, 0] }, []); map3d.setData(map, { line: [[0, 0], [0, 0]], line_m: [0, 0], total_m: 1 }, []);
    ixlayer.setData(map, { intersections: [] });
    $('chart').innerHTML = ''; $('summary').textContent = '';
    $('title-extent').textContent = st?.name ? `${st.name} · loading…` : 'Street · loading…';
    renderSide(); renderFooter($('footer'), { index: state.index, years: state.yearsSel }); syncControls();
    document.body.dataset.ready = '1';
  }
}
function streetPanelHtml(st, doc) {
  if (!st) return '';
  if (st.status === 'error') return `<h2>Street</h2><p class="error" role="alert">${escapeHtml(st.error?.message ?? 'The street could not be loaded.')}</p>`;
  if (st.status !== 'ready') return '<h2>Street</h2><p class="muted">Loading the street…</p>';
  const p = st.pieces[st.piece], main = (state.index?.corridors ?? []).filter((c) => baseNorm(c.name) === baseNorm(st.name));
  const pieces = st.pieces.length > 1
    ? `<p class="muted small">${escapeHtml(st.name)} comes in ${st.pieces.length} pieces that do not connect${st.pieces.some((q) => q.a) ? ': some of them are different streets in different parts of the city that share the name' : ''}. Choose one:</p>
       <ul class="pieces">${st.pieces.map((q, i) => `<li><button type="button" class="piece" data-piece="${i}" aria-pressed="${i === st.piece}">${escapeHtml(`${i + 1}. ${pieceLabel(q)}`)}</button></li>`).join('')}</ul>` : '';
  const partial = p.f > p.k * 1.005 ? `<p class="note" role="note">Showing ${escapeHtml(fmtKm(p.k))} of this piece's ${escapeHtml(fmtKm(p.f))}: side branches (and the shortest segment of a loop) are not on the line.</p>` : '';
  const gap = doc?.gaps?.length ? `<p class="note" role="note">Collisions are not counted on ${escapeHtml(fmtKm(doc.gap_m / 1000))} of this street (an elevated road, or outside the City).</p>` : '';
  const link = main.length ? `<p class="small">Also a main street with a fixed extent: ${main.map((c) => `<button type="button" class="linkbtn" data-main="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>`).join(', ')}.</p>
    <p class="note" role="note">Counts differ slightly between the two views because they follow slightly different lines: the main street has a fixed extent, this view follows the whole street as the City draws it.</p>` : '';
  return `<h2>${escapeHtml(areaName(st.name, p.a))}</h2>
    <p class="range">${escapeHtml(p.e[0])} to ${escapeHtml(p.e[1])} · ${escapeHtml(fmtKm(p.k))}</p>
    ${pieces}${partial}${gap}${link}
    <p class="muted small">The chart counts collisions snapped to intersections within 25 m of this street's line, the same way a route is counted; collisions on a cross street within 25 m of a junction are included.</p>`;
}

/** Route view: the panel, the markers and the route line. With no route doc yet the bubbles and the chart are cleared. */
function renderRoute() {
  const r = state.route;
  document.body.dataset.route = state.doc ? 'ready' : 'idle';
  syncRoutePanel($('route-panel'), routePanel, r, state.doc, state.yearsSel);
  routelayer.setMarkers(map, r?.from ?? null, r?.to ?? null);
  routelayer.setRoute(map, state.doc, r?.result?.coords ?? null);
  map.getCanvas().style.cursor = r?.armed ? 'crosshair' : '';
  if (!state.doc) {
    bins = [];
    map2d.setData(map, { line: [[0, 0], [0, 0]], line_m: [0, 0] }, []); map3d.setData(map, { line: [[0, 0], [0, 0]], line_m: [0, 0], total_m: 1 }, []);
    ixlayer.setData(map, { intersections: [] });
    $('chart').innerHTML = ''; $('summary').textContent = '';
    $('title-extent').textContent = r?.from && r?.to ? 'Your route' : 'Route · choose a start and an end';
    renderSide(); renderFooter($('footer'), { index: state.index, years: state.yearsSel }); syncControls();
    document.body.dataset.ready = '1';
  }
}

function render() {
  if (!map?.getSource('bins2d-src') || !map.getSource('hex-src')) return;
  applyView();
  if (state.view === 'city') { renderCity(); return; }
  if (state.view === 'route') { renderRoute(); if (!state.doc) return; }
  if (state.view === 'street') { renderStreet(); if (!state.doc) return; }
  if (!state.doc) return;
  const t0 = performance.now();
  const { doc } = state;
  bins = binCollisions(doc.collisions, doc.total_m, state.binM, state.filters);
  map2d.setData(map, doc, bins); map3d.setData(map, doc, bins);
  map2d.setVisible(map, state.mode === '2d'); map3d.setVisible(map, state.mode === '3d');
  map2d.setSelected(map, state.selected); map3d.setSelected(map, state.selected);
  ixlayer.setData(map, doc); ixlayer.setSelected(map, state.selectedIx);
  renderChart($('chart'), { doc, bins, binM: state.binM, selected: state.selected, onSelect: (i) => update({ selected: state.selected === i ? null : i, selectedIx: null }), onSelectIx: (id) => update({ selectedIx: id }) });
  const tallest = Math.max(0, ...bins.map((b) => b.count)), note = $('bar-note');
  note.hidden = state.mode !== '3d' || tallest === 0;                       // 3D bar heights are scaled per street: say so
  note.textContent = `3D bar heights are scaled to this street: the tallest bar (${tallest.toLocaleString('en-CA')} collisions) is drawn ${Math.round(map3d.TALLEST_SHARE * 100)}% of the street’s length tall. Heights compare the segments of this street, not different streets.`;
  $('bin-note').textContent = `Each bar covers a ${state.binM} m stretch of the ${state.view === 'route' ? 'route' : 'street'} and is drawn at the middle of that stretch, so it may not line up with an intersection.`;
  renderSide();
  renderFooter($('footer'), { index: state.index, years: state.yearsSel });
  syncControls();
  $('title-extent').textContent = `${doc.name} · ${doc.extent} · ${docPeriod(doc).label}`;
  const shown = bins.reduce((n, b) => n + b.count, 0);
  $('summary').textContent = `${shown.toLocaleString('en-CA')} collisions on this ${state.view === 'route' ? 'route' : 'street'}${docPeriod(doc).n > 1 ? ` in ${docPeriod(doc).label}${avgSuffix(shown, docPeriod(doc).n)}` : ''}`;
  document.body.dataset.ready = '1';
  document.body.dataset.renderMs = String(Math.round((performance.now() - t0) * 10) / 10);
}

let sideToken = 0;
/** The one-sentence "what am I looking at" and (city) the colour legend, above Year and Filters so a phone visitor sees them first. */
function renderIntro() {
  const city = state.view === 'city', route = state.view === 'route';
  $('intro-text').textContent = city
    ? `Police-reported collisions in Toronto, ${labelSelection(state.yearsSel)}. Darker hexagons mean more collisions. ${tapOrClick()} one to zoom in.`
    : route
      ? (state.doc ? `Each bar is a stretch of your route, measured from the start, ${labelSelection(state.yearsSel)}; colours show how serious the collisions were. Select a bar or a circle for details.`
        : `Police-reported collisions along a route in Toronto, ${labelSelection(state.yearsSel)}. Choose a start and an end below.`)
      : `Each bar is a stretch of ${state.doc?.name ?? 'the street'}, ${labelSelection(state.yearsSel)}; colours show how serious the collisions were. Select a bar or a circle for details.`;
  const lg = $('intro-legend');
  if (city && citySummary) renderCityLegend(lg, citySummary); else lg.innerHTML = '';
}
/** Side panel: the open intersection if there is one (its table loads lazily on first use), otherwise the selected segment. */
const sideScroller = () => (narrowScreen.matches ? $('sheet-body') : $('side'));
/** Ranking view helpers: changes that only affect the list (sort, search, "show more") do not redraw the map. */
function topLight(patch) { Object.assign(state.top, patch); renderSide(); }
/** The ranking list's sort: the sum of the selected severities (?sort=fatal,injury in the address, so a link keeps it). */
const writeSortUrl = () => history.replaceState(history.state, '', `${location.pathname}${withSort(location.search, state.top.sevs, state.top.dir)}${location.hash}`);
const sameSevs = (a, b) => normSevs(a).join() === normSevs(b).join();
function topSort(k) {                                                    // a column header: only that severity (Total: all four); the same header again reverses
  const target = k === 'total' ? [...SEV_ORDER] : [k];
  topLight(sameSevs(state.top.sevs, target) ? { dir: state.top.dir === 'desc' ? 'asc' : 'desc', shown: PAGE, hint: null } : { sevs: target, dir: 'desc', shown: PAGE, hint: null });
  writeSortUrl();
}
function topToggleSev(k) {                                               // a chip: add or remove one severity; the last one cannot be removed
  const cur = normSevs(state.top.sevs), next = cur.includes(k) ? cur.filter((x) => x !== k) : normSevs([...cur, k]);
  if (!next.length) { topLight({ hint: 'Keep at least one severity on.' }); return; }
  topLight({ sevs: next, shown: PAGE, hint: null }); writeSortUrl();
}
function topDir() { topLight({ dir: state.top.dir === 'desc' ? 'asc' : 'desc', shown: PAGE, hint: null }); writeSortUrl(); }
function ensureTopNames() {
  const key = `${state.yearsSel.join(',')}|${cityData?.years?.join(',') ?? ''}`;
  if (topNamesKey === key || !cityData) return;
  topNamesKey = key; topNames = null; topNamesState = 'loading';
  loadNames(state.yearsSel, cityData.city).then((names) => { if (topNamesKey === key) { topNames = names; topNamesState = 'ready'; renderSide(); } })
    .catch((e) => { console.warn('intersection names unavailable for the list', e); if (topNamesKey === key) { topNamesState = 'failed'; renderSide(); } });
}
function renderTop() {
  if (!cityData) return;
  ensureTopNames();
  const city = cityData.city, t = state.top;
  const eff = { sev: normSevs(t.sevs), users: state.filters.users };         // the Top tab's chips are its only severity control: the map's severity filter does not apply here
  const table = severityTable(city, eff);
  const sig = `${city.years?.join(',') ?? city.year}|${JSON.stringify(eff)}|${t.sevs.join(',')}|${t.dir}|${t.query}|${t.shown}|${t.hideLots}|${t.hint ?? ''}|${topNamesState}`;
  if (sig === topSig) return;                                              // e.g. the zoom handler asking again: nothing changed, keep the DOM (and the scroll position)
  topSig = sig;
  const res = rankRows(city, table, topNames, t);
  syncTop($('top-panel'), { top: t, res, filters: eff, period: labelSelection(state.yearsSel), namesState: topNamesState });
}
/** A row was chosen: the map flies to the intersection (clear of the header and the phone sheet) and its panel opens, as when its circle is clicked. */
/** The panel (under the legend, years and filters on the city map) scrolls to the top of the side panel or the sheet, clear of the sticky search block. */
function revealDetail() {
  requestAnimationFrame(() => {
    const sc = sideScroller(), d = $('detail'); if (!sc || !d) return;
    const pad = narrowScreen.matches ? 0 : ($('nav2-search')?.offsetHeight ?? 0);
    sc.scrollTop = Math.max(0, d.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - pad - 4);
  });
}
/** The map flies to an intersection, clear of the header and the phone sheet. */
function flyToIntersection(id) {
  const i = nodeIndex(cityData.city, id), p = allIx?.pos.get(id);
  const at = i >= 0 ? [cityData.city.nodes.lon[i], cityData.city.nodes.lat[i]] : p != null ? [allIx.lon[p] / 1e5, allIx.lat[p] / 1e5] : null;   // no collisions in the selected years: the position comes from the all-intersections file
  if (!at) return;
  const header = mobileHeaderOverlapPx(), sheet = mobilePanelOverlapPx(), zoom = 16.5;
  const padding = { top: 40 + header, left: 40, right: 40, bottom: 40 + sheet };
  const centre = centreForVisibleArea(map, at, zoom, padding);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.easeTo({ center: centre, zoom, bearing: 0, pitch: 0, duration: reduce ? 0 : 700 });
}
function openFromList(id) {
  if (nodeIndex(cityData.city, id) < 0) return;
  flyToIntersection(id);
  if (location.hash !== `#intersection/${id}`) history.pushState(null, '', `${location.pathname}${location.search}#intersection/${id}`);   // the shareable address, as for a search result; Back returns to #top
  focusPanelHeading = true;                                                     // the keyboard follows the visitor into the panel
  update({ selectedIx: id, top: { ...state.top, fromList: true, scroll: sideScroller().scrollTop } });
}
let focusPanelHeading = false;

// ---- intersection search (the main search box) and #intersection/<id>
// Every intersection with a collision in ANY built year (city/intersections.json: id, name, position) is searchable; the results sort by the collisions of the SELECTED
// years (the city file of the selection), zero last. An intersection with none in the selected years still opens: the map flies there and the panel says "No collisions in <years>".
// The data loads the first time the visitor types two street names. #intersection/<id> (the Centreline intersection id) is the shareable address.
let ixCache = null, pendingFly = null, allIx = null;                    // {key, index|false}; an intersection the map should fly to once the city view has drawn; the all-intersections file
const ixCached = () => (ixCache?.key === state.yearsSel.join(',') ? ixCache.index : null);
async function loadAllIx() {
  if (!allIx) {
    const d = await loadAllIntersections();
    allIx = { ...d, pos: new Map(d.ids.map((id, i) => [id, i])) };
  }
  return allIx;
}
async function ixLoad() {
  const key = state.yearsSel.join(',');
  if (ixCache?.key === key) return ixCache.index || null;
  let index = false;
  try {
    const [{ city }, all] = await Promise.all([ensureCity(state.yearsSel, state.index), loadAllIx()]);
    const counts = new Uint32Array(all.n), nodes = city.nodes;
    for (let i = 0; i < nodes.n; i++) { const p = all.pos.get(nodes.id[i]); if (p != null) counts[p] = nodes.start[i + 1] - nodes.start[i]; }
    index = buildIxIndex(all.names, counts, all.ids);
  } catch (e) { console.warn('intersection search unavailable (streets only)', e); }
  if (key === state.yearsSel.join(',')) ixCache = { key, index };
  return index || null;
}
async function openIntersection(id, push = true) {
  let all; try { [all] = await Promise.all([loadAllIx(), ensureCity(state.yearsSel, state.index)]); } catch (e) { console.error(e); return; }
  if (!all.pos.has(id)) { if (!push) history.replaceState(history.state, '', `${location.pathname}${location.search}#city`); goMap(false); return; }   // not an intersection with a collision in any year: the city map
  popup?.remove(); saveCityCamera();
  if (push && location.hash !== `#intersection/${id}`) history.pushState(null, '', `${location.pathname}${location.search}#intersection/${id}`);
  pendingFly = id;
  update({ ...(state.view === 'city' ? {} : { view: 'city' }), selectedIx: id, selected: null, top: { ...state.top, open: false }, streets: { open: false } });   // no 'view' in the patch when already on the city map: that would put the camera back to the saved one
}
/** "Relative to traffic" was switched on: fetch the counts once (about 80 KB gzipped); the panel shows the status. */
async function loadRates() {
  update({ trafficStatus: 'loading' });
  try { trafficData = await loadTraffic(); trafficError = null; update({ trafficStatus: 'ready' }); }
  catch (e) { console.error(e); trafficError = e; update({ trafficStatus: 'error' }); }
}
let cameraTouched = false;                                                       // the visitor moved the map: do not refit it under them
/** Welcome card buttons. "Search your street": on a phone fold the sheet first, so the keyboard does not cover the map; then focus the search box. */
function welcomeSearch() {
  if (narrowScreen.matches && !$('sheet').classList.contains('collapsed')) $('sheet-toggle').click();
  $('corridor-search')?.focus();
}
function closeWelcome() {
  writeClosed();                                                                 // may fail (blocked storage): then the card is only closed for this visit
  update({ welcomeClosed: true });
  const t = $('intro-text'); t.tabIndex = -1; t.focus({ preventScroll: true });   // focus must not be lost with the card
}
/** Phone: keep the default sheet height (52%) when the card fits in it; raise the sheet only as much as the card needs (capped at 72% of the screen). */
function fitSheetToWelcome() {
  const root = document.documentElement, card = $('welcome'), sheet = $('sheet'), body = $('sheet-body');
  root.style.removeProperty('--sheet-h');                                        // measure at the default height
  if (!navOn || !narrowScreen.matches || card.hidden || sheet.classList.contains('collapsed')) return;
  const cardBottom = card.getBoundingClientRect().bottom - body.getBoundingClientRect().top + body.scrollTop;
  const extra = extraSheetHeight({ cardBottom, bodyHeight: body.clientHeight });
  if (!extra) return;
  const h = Math.min(sheet.getBoundingClientRect().height + extra, Math.floor(innerHeight * 0.72));
  root.style.setProperty('--sheet-h', `${h}px`);
  if (!cameraTouched && map) setTimeout(() => { map.resize(); fit(false); }, 0);   // the map's visible part got smaller: refit it, unless the visitor already moved it
}
let fsumKind = null;
const mainStreets = () => state.index.corridors.filter((c) => state.yearsSel.every((y) => c.years.includes(y)));
async function renderSide() {
  renderIntro();
  const el = $('detail');
  const city = state.view === 'city';
  const listing = rankingOn && city && state.top.open && state.selectedIx == null;
  $('top-panel').hidden = !listing; el.hidden = listing;
  // The filter summary: on the Top list (severities left out: the sort chips are the only severity control) and, in NAV_V2, in the street views (severities included); collapsed each time such a view opens
  const kind = rankingOn && city && state.top.open ? 'top' : navOn && (state.view === 'corridor' || state.view === 'street') ? 'street' : null;
  if (kind !== fsumKind) { if (kind) state.fsumOpen = false; fsumKind = kind; }
  const sumOn = kind === 'street' || (kind === 'top' && listing), fold = sumOn && !state.fsumOpen;
  const streetsList = navOn && streetsListOpen();
  document.body.dataset.fsumCollapsed = fold ? '1' : '0'; document.body.dataset.topList = listing ? '1' : '0'; document.body.dataset.streetsList = streetsList ? '1' : '0';
  $('top-fsum').hidden = !sumOn;
  $('top-fsum-text').textContent = filterSummary(state.yearsSel, state.filters, { severities: kind === 'street' });
  $('top-fsum-btn').setAttribute('aria-expanded', String(!fold)); $('top-fsum-btn').textContent = fold ? 'Change filters' : 'Hide filters';
  $('streets-panel').hidden = !streetsList;
  const welcomeOn = navOn && city && !state.top.open && !streetsList && state.selectedIx == null && !state.welcomeClosed;   // the city map's own panel only
  if (welcomeOn) syncWelcome($('welcome'), { mapped: mappedTotal(state.index, state.yearsSel), label: labelSelection(state.yearsSel) });
  if ($('welcome').hidden === welcomeOn) { $('welcome').hidden = !welcomeOn; fitSheetToWelcome(); }
  if (streetsList) { sideToken++; const mains = mainStreets(), key = mains.map((c) => c.slug).join(',');
    if ($('streets-panel').dataset.key !== key) { renderStreetsList($('streets-panel'), mains); $('streets-panel').dataset.key = key; }
    el.hidden = true; return;                                                    // the main streets that have every selected year
  }
  if (listing) { sideToken++; renderTop(); return; }
  if (state.selectedIx == null) {
    sideToken++;
    if (city) { if (citySummary) renderCitySummary(el, citySummary, state.filters); }
    else if (!state.doc) el.innerHTML = '';
    else if (state.selected == null && (state.view === 'corridor' || state.view === 'street')) renderStreetSummary(el, { doc: state.doc, bins, filters: state.filters });   // nothing selected: the street's totals
    else renderDetail(el, { doc: state.doc, bin: state.selected == null ? null : bins[state.selected], wholeStreet: state.view === 'corridor' || state.view === 'street' });
    return;
  }
  const token = ++sideToken, id = state.selectedIx, hasBin = !city && state.selected != null;
  renderIntersectionLoading(el);
  let names = null, cityFile = null, error = null;
  try {
    const loaded = await ensureCity(state.yearsSel, state.index);
    cityFile = loaded.city;
    try { names = await loadNames(state.yearsSel, cityFile); } catch (e) { if (e.name === 'NamesMismatchError') throw e; console.warn('intersection names unavailable', e); }   // a names file that does not belong to its city file is an error, never a silent mix-up
  } catch (e) { error = e; console.error(e); }
  if (token !== sideToken) return; // a newer selection or render superseded this one
  renderIntersection(el, { city: cityFile, names, id, doc: city ? null : state.doc, hasBin, filters: state.filters, error, toList: rankingOn && city && state.top.open,
    fallbackName: allIx?.pos.has(id) ? allIx.names[allIx.pos.get(id)] : null,
    rates: ratesOn ? { on: state.rates, status: state.trafficStatus, error: trafficError, data: trafficData } : null });
  if (focusPanelHeading) {                                                       // opened from the Top list by keyboard or mouse: move focus to the panel's heading (the list row it came from is gone)
    focusPanelHeading = false;
    const h = el.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
}

function fit(animate = true) {
  if (applySharedCam()) return;
  if (map) map.resize();   // the chart row appears or goes when the view changes: the container already has its new size, but MapLibre's own transform (map.project) keeps the old one until resize(), so a fit measured before it is off by half the change (a street opened from the city map was cut off at the bottom)
  if (state.view === 'city') { fitCity(animate); return; }
  if (state.view === 'route' && !state.doc && map) {                      // no route yet: the whole city, flat and north-up, clear of the header and the phone sheet
    const header = mobileHeaderOverlapPx();
    fitPitchedToCoords(map, [[-79.639, 43.581], [-79.1155, 43.8555]], { pitch: 0, bearing: 0, animate, padding: { top: 16 + header, left: 24, right: 24, bottom: 24 + mobilePanelOverlapPx() } });
    return;
  }
  if (!state.doc || !map) return;
  const is3d = state.mode === '3d';
  const overlap = mobilePanelOverlapPx(), header = mobileHeaderOverlapPx();
  document.documentElement.style.setProperty('--topbar-h', `${header}px`); // keeps map controls clear of the header
  fitPitchedToCoords(map, state.doc.line, {
    pitch: is3d ? 55 : 0, bearing: 0, animate, bars: is3d ? map3d.barTops(state.doc, bins) : null,
    extra: is3d ? null : (z) => map2d.maxRadiusPx(Math.max(0, ...bins.map((b) => b.count)), z),   // 2D: the biggest bubble must not be cut off either
       padding: { top: 16 + header, left: is3d ? 40 : 24, right: is3d ? 40 : 24, bottom: 24 + overlap },   // 3D: a little more at the sides, a tall bar near an end leans out of its footprint
  });
}

/** Say what is wrong instead of sitting on "Loading…" forever (blocked CDN, blocked tile host, no WebGL, missing data). */
function bootError(message, hint) {
  const el = $('boot-error');
  el.innerHTML = `<b>${escapeHtml(message)}</b> ${escapeHtml(hint)}`;
  el.hidden = false;
  $('title-extent').textContent = 'Could not load';
}

const MAP_WAIT_MS = 20000;

async function main() {
  routeOn = routeEnabled(location.search);
  rankingOn = rankingEnabled(location.search);
  anyOn = anyStreetEnabled(location.search);
  ratesOn = ratesEnabled(location.search);
  navOn = navV2Enabled(location.search);
  if (navOn) document.body.dataset.nav = '2';
  if (typeof maplibregl === 'undefined') {
    throw Object.assign(new Error('The map library did not load.'), { hint: 'The page loads the MapLibre map library from this site (vendor/maplibre/maplibre-gl.js): reload the page; if it keeps failing, a content blocker or an incomplete copy of the site may be the cause.' });
  }
  try {
    sharedCam = /^#\/?(street|corridor|route|top|streets|intersection)\b/.test(location.hash) ? null : parsePos(location.search);   // a link to a street, the Streets list, a route or the Top list has no position of its own
    map = new maplibregl.Map({ container: 'map', style: STYLE, center: sharedCam?.center ?? [-79.39, 43.66], zoom: sharedCam?.zoom ?? 11, attributionControl: false });
    map.setStyle(STYLE, { transformStyle: (prev, next) => patchBasemapStyle(next) });   // the basemap's own style has three filters that log a console warning (js/basemapfix.js)   // the credit is added by attribution.js (its corner depends on the screen)
  } catch (e) {
    throw Object.assign(new Error('The map could not start.'), { hint: 'WebGL appears to be unavailable or disabled in this browser (see chrome://gpu or about:support). ' + String(e.message).slice(0, 80) });
  }
  window.__map = map; window.__state = state; window.__update = update; // for e2e tests
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  mountAttribution(map, narrowScreen);
  const mapReady = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('The map is taking too long to load.'),
      { hint: 'Check that tiles.openfreemap.org is reachable (network, VPN, content blocker) and reload.' })), MAP_WAIT_MS);
    map.on('load', () => { clearTimeout(timer); resolve(); });
    map.on('error', (e) => { // a failure of the style itself (not a single tile) before the first load is fatal
      if (!map.loaded() && !e.sourceId && !e.tile) {
        clearTimeout(timer);
        reject(Object.assign(new Error('The map style could not be loaded.'), { hint: 'Check that tiles.openfreemap.org is reachable (network, VPN, content blocker) and reload.' }));
      }
    });
  });
  const [index] = await Promise.all([loadIndex(), mapReady]);
  const years = availableYears(Object.keys(index.years));
  multiOn = multiYearEnabled(location.search);
  let sel = parseSelection(location.search, years) ?? [years[0]];            // ?years=2014-2016,2019 (or the old ?year=2024); default: the newest year
  if (!multiOn && sel.length > 1) sel = [sel[sel.length - 1]];               // the single-year selector (flag off) shows one year
  const route = parseHash(index);
  if (route.intersection != null) pendingFly = route.intersection;
  const ps = parseSort(location.search); if (ps) { state.top.sevs = ps.sevs; state.top.dir = ps.dir; }   // ?sort=fatal,injury[&dir=asc]
  const startSlug = route.view === 'corridor' && index.corridors.some((c) => c.slug === route.slug && sel.every((y) => c.years.includes(y))) ? route.slug : null;
  update({ index, welcomeClosed: readClosed(), yearsSel: sel, yearUi: { mode: modeFor(sel), anchor: null }, years, view: startSlug ? 'corridor' : 'city', ...(route.top ? { top: { ...state.top, open: true } } : {}), ...(route.streets && !route.top ? { streets: { open: true } } : {}), ...(route.intersection != null ? { selectedIx: route.intersection } : {}), ...(startSlug ? { corridor: startSlug, doc: await loadCorridorYears(startSlug, sel) } : {}) });
  map2d.addLayers(map); map3d.addLayers(map); ixlayer.addLayers(map); citylayer.addLayers(map); routelayer.addLayers(map);
  buildControls();
  if (navOn) {
    mountNav({ placeholder: anyOn ? 'Search a street or intersection' : 'Search a street', rankingOn, onMap: () => goMap(), onTop: () => goTop(), onStreets: () => goStreets() });
    subscribe(() => syncNav(state)); syncNav(state);
    placeSegControl();
  }
  $('streets-panel').onclick = async (e) => {
    const b = e.target.closest('button.streets-item'); if (!b) return;
    await openCorridor(b.dataset.slug);
    $('side').scrollTop = 0; $('sheet-body').scrollTop = 0;                      // the list was scrolled to this street: the street view starts at its top (summary and totals first)
  };
  $('street-panel').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.piece != null) streetmode.selectPiece(Number(b.dataset.piece));
    else if (b.dataset.main) openCorridor(b.dataset.main);
  };
  $('detail').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ix) update({ selectedIx: Number(b.dataset.ix) });
    else if (b.dataset.act === 'rates') { const on = !state.rates; update({ rates: on }); if (on && state.trafficStatus !== 'ready') loadRates(); }
    else if (b.dataset.act === 'rates-retry') loadRates();
    else if (b.dataset.act === 'whole') update({ selected: null, selectedIx: null });   // back to the street's totals
    else if (b.dataset.act === 'back') {
      const back = rankingOn && state.top.open ? state.top.scroll : null;
      update({ selectedIx: null });
      if (back != null) requestAnimationFrame(() => { sideScroller().scrollTop = back; });   // the list is where the visitor left it
    }
  };

  let prevMode = state.mode, prevCorridor = null, prevOverlap = -1, prevRouteKey = null;
  subscribe((patch) => {
    render();
    if ('selectedIx' in patch && /^#\/?intersection\//.test(location.hash) && state.view === 'city') {   // the shareable address follows the panel: another intersection, or closed
      history.replaceState(history.state, '', `${location.pathname}${location.search}${state.selectedIx != null ? `#intersection/${state.selectedIx}` : state.top.open ? '#top' : '#city'}`);   // closed: back to the list's address when the list is open
    }
    if ('view' in patch || 'top' in patch || 'streets' in patch || 'selectedIx' in patch) syncPosUrl();
    // the city map is always flat and north-up, even after a 3D corridor view
    // the city map is always flat and north-up, even after a 3D corridor view
    if ('view' in patch) { if (startupDone) sharedCam = null; if (state.view === 'city' && savedCityCam) map.jumpTo({ ...savedCityCam, pitch: 0, bearing: 0 }); else fit(); }
    else if ('doc' in patch && (state.view === 'route' || state.view === 'street')) { if (state.doc && state.doc.routeKey !== prevRouteKey) { prevRouteKey = state.doc.routeKey; userFit(); } }
    else if ('doc' in patch && state.corridor !== prevCorridor) { prevCorridor = state.corridor; userFit(); }
    else if ('mode' in patch && state.mode !== prevMode) userFit();
    prevMode = state.mode;
  });

  const pick = (e) => {
    if (state.view === 'city') {
      const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['city-nodes'] });
      if (f.length) { update({ selectedIx: f[0].properties.id }); return; }
      const line = lineAt(e);                                               // a corridor line wins over the hexagon under it
      if (line) { showCorridorPopup(e.lngLat, line.properties.slug); return; }
      const hex = map.getZoom() < 14.5 ? map.queryRenderedFeatures(e.point, { layers: ['hex-fill'] })[0] : null;
      if (hex) zoomToHex(hex);                                               // a hexagon: zoom in to street level, where the circles are
      return;
    }
    if (state.view === 'route' && state.route?.armed) { routemode.setPoint(state.route.armed, { lon: e.lngLat.lng, lat: e.lngLat.lat }); return; }   // "set on the map": the next click places the point
    const r = 10, box = [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]];
    const q = 6;                                                            // intersection circles are small: a tighter click box leaves the bins beside them easy to hit
    const ix = map.queryRenderedFeatures([[e.point.x - q, e.point.y - q], [e.point.x + q, e.point.y + q]], { layers: ['ix'] }); // and they win over the bins under them
    if (ix.length) { update({ selectedIx: ix[0].properties.id }); return; }
    const f = map.queryRenderedFeatures(box, { layers: state.mode === '3d' ? map3d.LAYERS_3D.slice(0, 1) : map2d.LAYERS_2D.slice(0, 1) });
    if (f.length) update({ selected: state.selected === f[0].properties.i ? null : f[0].properties.i, selectedIx: null });   // the same bar again deselects
  };
  map.on('movestart', (e) => { if (e.originalEvent && startupDone) sharedCam = null; if (e.originalEvent) cameraTouched = true; });   // a drag, wheel, key or control button of the visitor takes over from the link's position (a resize or our own fit has no originalEvent)
  map.on('moveend', schedulePosUrl);
  map.on('click', pick);
  map.on('mouseout', () => hideHexTip());
  map.on('zoom', () => { // hexagon level / circles follow the zoom
    if (state.view !== 'city' || !cityData) return;
    hideHexTip();
    const s = updateCity(map, cityData, state.filters, state.selectedIx, false);
    if (s !== citySummary) { citySummary = s; document.body.dataset.cityLevel = String(s.level); document.body.dataset.cityCircles = String(s.circles); if (state.selectedIx == null) renderSide(); else renderIntro(); }
  });
  map.on('mousemove', (e) => {
    if (state.view === 'city' && cityData) { hoverCity(e); return; }
    const r = 6, f = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['bins2d', 'bins3d', 'ix', 'city-nodes'] });
    map.getCanvas().style.cursor = state.view === 'route' && state.route?.armed ? 'crosshair' : f.length ? 'pointer' : '';
  });

  // Mobile bottom sheet
  $('sheet-toggle').onclick = () => {
    const c = $('sheet').classList.toggle('collapsed');
    $('sheet-toggle').setAttribute('aria-expanded', String(!c));
    setTimeout(() => { map.resize(); fit(); }, 260);
  };
  new ResizeObserver(() => { if (state.doc) renderChart($('chart'), { doc: state.doc, bins, binM: state.binM, selected: state.selected, onSelect: (i) => update({ selected: state.selected === i ? null : i }) }); }).observe($('chart'));
  window.addEventListener('popstate', applyRoute); window.addEventListener('hashchange', applyRoute);
  window.addEventListener('resize', () => { const o = mobilePanelOverlapPx() + mobileHeaderOverlapPx(); if (o !== prevOverlap) { prevOverlap = o; fit(false); } });

  render();
  prevCorridor = state.corridor;
  fit(false);
  if (route.view === 'route') await routemode.startRoute(route.route, { push: false });   // a shared route link
  if (route.view === 'street') await streetmode.openStreet(route.slug, route.piece, { push: false });   // a shared street link
  startupDone = true; syncPosUrl();
}

main().catch((e) => {
  console.error(e);
  bootError(e.message || 'Something went wrong while starting.', e.hint || 'Open the browser console for details.');
});
