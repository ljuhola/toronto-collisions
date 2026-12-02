// The route panel: start/end fields with address search (a combobox), "set on the map" pins, swap, clear, travel mode, status, coverage note
// and the attributions the two services ask for. Built once; syncRoutePanel() updates it from state without replacing the inputs (so typing is never interrupted).
// Everything that comes from outside (addresses, place names, error text) is escaped with escapeHtml() or set with textContent (escape all text before inserting it as HTML).
import { PROFILES, PROFILE_KEYS } from './routing.js';
import { MIN_CHARS } from './geocode.js';
import { escapeHtml, fmtInt, fmtM } from './util.js';
import { GAP_LABEL } from './coverage.js';
import { labelSelection, avgSuffix } from './yearsel.js';

const $ = (el, sel) => el.querySelector(sel);
const FIELD = { from: { label: 'Start', letter: 'A' }, to: { label: 'End', letter: 'B' } };
const ext = (href, text) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;

function fieldHtml(w) {
  const f = FIELD[w];
  return `<div class="rp-field" data-w="${w}">
    <label for="rp-${w}">${f.label}</label>
    <div class="rp-line">
      <button type="button" class="rp-pin" data-pick="${w}" aria-pressed="false" aria-label="${f.label}: set by clicking the map" title="Set ${f.label.toLowerCase()} by clicking the map">${f.letter}</button>
      <input id="rp-${w}" type="text" role="combobox" aria-expanded="false" aria-controls="rp-${w}-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Address or place, or click the map">
    </div>
    <ul id="rp-${w}-list" class="rp-list" role="listbox" aria-label="${f.label} suggestions" hidden></ul>
    <p class="rp-msg small" id="rp-${w}-msg" role="status"></p>
  </div>`;
}

/** @param h {onPick(w), onSearch(w, q) -> Promise<results|null>, onChoose(w, r), onSwap(), onClear(), onProfile(p), onRetry()} */
export function mountRoutePanel(el, h) {
  el.innerHTML = `<h2>Route</h2>
    <p class="muted small" id="rp-help">Car routes. Click the map or type an address to set the start (A) and the end (B). Only places inside the City of Toronto work.</p>
    ${fieldHtml('from')}${fieldHtml('to')}
    <div class="rp-tools"><button type="button" id="rp-swap" class="rp-btn">⇅ Swap start and end</button><button type="button" id="rp-clear" class="rp-btn">Clear route</button></div>
    <div id="rp-profile" class="seg" role="group" aria-label="Travel mode" ${PROFILE_KEYS.length < 2 ? 'hidden' : ''}>${PROFILE_KEYS.map((k) => `<button type="button" data-p="${k}" aria-pressed="false">${escapeHtml(PROFILES[k].label)}</button>`).join('')}</div>
    <div id="rp-status" role="status" aria-live="polite"></div>
    <p class="muted small rp-attr">Routes: ${ext('https://project-osrm.org', 'OSRM')} (demo server, car routes), © ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')} · ${ext('https://www.openstreetmap.org/fixthemap', 'Fix the map')}.
      Address search: ${ext('https://photon.komoot.io', 'Photon')} (komoot), © OpenStreetMap contributors. Typed addresses go to Photon and the two route points go to the OSRM demo server; this site stores no addresses or route points.</p>`;
  const lists = {};
  for (const w of ['from', 'to']) {
    const input = $(el, `#rp-${w}`), list = $(el, `#rp-${w}-list`), msg = $(el, `#rp-${w}-msg`);
    let items = [], active = -1;
    lists[w] = { input, msg };
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
    const paint = () => {
      list.innerHTML = items.map((r, i) => `<li id="rp-${w}-o${i}" role="option" data-i="${i}" aria-selected="${i === active}"><b>${escapeHtml(r.label)}</b>${r.detail ? ` <span class="muted">${escapeHtml(r.detail)}</span>` : ''}</li>`).join('');
      list.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
      if (active >= 0) input.setAttribute('aria-activedescendant', `rp-${w}-o${active}`); else input.removeAttribute('aria-activedescendant');
    };
    const choose = (i) => { const r = items[i]; if (!r) return; close(); input.value = r.detail ? `${r.label}, ${r.detail}` : r.label; msg.textContent = ''; h.onChoose(w, r); };
    input.addEventListener('input', async () => {
      msg.textContent = '';
      const q = input.value;
      if (q.trim().length < MIN_CHARS) { items = []; close(); h.onSearch(w, ''); return; }
      let res;
      try { res = await h.onSearch(w, q); } catch (e) {
        items = []; close();
        msg.textContent = `${e.message} You can still click the map to set the ${FIELD[w].label.toLowerCase()}.`;
        return;
      }
      if (res === null || input.value !== q) return;                      // superseded by a newer keystroke
      items = res; active = -1; paint();
      if (!items.length) msg.textContent = 'No match inside Toronto. Try a street name, an intersection like "Yonge and Bloor", or click the map.';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = (active + 1) % items.length; paint(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = (active - 1 + items.length) % items.length; paint(); }
      else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); choose(active >= 0 ? active : 0); }
      else if (e.key === 'Escape') { if (!list.hidden) { e.preventDefault(); close(); } }
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
    list.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(Number(li.dataset.i)); } });
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pick) h.onPick(b.dataset.pick);
    else if (b.dataset.p) h.onProfile(b.dataset.p);
    else if (b.id === 'rp-swap') h.onSwap();
    else if (b.id === 'rp-clear') h.onClear();
    else if (b.dataset.act === 'retry') h.onRetry();
  });
  return lists;
}

const minutes = (s) => (s < 90 ? 'about 1 min' : s < 5400 ? `about ${Math.round(s / 60)} min` : `about ${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

/** Summary under the fields. doc may be null (loading / error / waiting for the second point). */
function statusHtml(route, doc, years) {
  const year = labelSelection([].concat(years)), nYears = [].concat(years).length;
  if (route.pointError) return `<p class="error" role="alert">${escapeHtml(route.pointError.message)}</p>`;
  if (route.status === 'loading') return '<p class="muted">Finding the route…</p>';
  if (route.status === 'error') return `<p class="error" role="alert">${escapeHtml(route.error?.message ?? 'Something went wrong.')}</p><button type="button" class="linkbtn" data-act="retry">Try again</button>`;
  if (route.status !== 'ready' || !route.result) {
    return `<p class="muted">${route.from || route.to ? `Now set the ${route.from ? 'end (B)' : 'start (A)'}.` : 'Nothing set yet.'}</p>`;
  }
  const r = route.result, mode = PROFILE_KEYS.length > 1 ? PROFILES[route.profile].label.toLowerCase() : 'by car';
  let html = `<p class="big"><b>${escapeHtml(fmtM(doc?.total_m ?? r.distance))}</b> <span class="muted">${escapeHtml(mode)}, ${escapeHtml(minutes(r.duration))}</span></p>`;
  if (doc) {
    html += `<p class="muted small">${fmtInt(doc.collisions.length)} collisions in ${escapeHtml(year)}${avgSuffix(doc.collisions.length, nYears)} at the ${fmtInt(doc.intersections.length)} intersections within ${doc.stats.tolerance_m} m of the route (before filters; the chart follows them). A collision is counted at its nearest intersection; one shown at an intersection may have happened nearby, for example mid-block.</p>`;
    if (doc.gaps.length) {
      const rows = doc.gaps.map((g) => `<li>${escapeHtml(fmtM(g.from))} – ${escapeHtml(fmtM(g.to))} (${escapeHtml(fmtM(g.to - g.from))}): ${escapeHtml(GAP_LABEL[g.reason] ?? 'no data')}</li>`).join('');
      html += `<div class="note rp-gap" role="note"><b>Collisions are not counted on ${escapeHtml(fmtM(doc.gap_m))} of this route (${Math.round(100 * doc.gap_share)}%).</b> These stretches are dashed on the map and hatched under the chart. “No bars” there means “not counted”, not “no collisions”.<ul class="plain">${rows}</ul></div>`;
    }
    if (!doc.boundary_ok) html += '<p class="note" role="note">The city outline could not be loaded, so stretches outside the City of Toronto were not checked.</p>';
    if (!doc.names_ok) html += '<p class="note" role="note">Intersection names could not be loaded, so the chart labels are generic.</p>';
  }
  return html;
}

export function syncRoutePanel(el, lists, route, doc, year) {
  if (!route) return;
  for (const w of ['from', 'to']) {
    const { input, msg } = lists[w], pt = route[w];
    if (document.activeElement !== input) input.value = pt?.text ?? pt?.label ?? '';
    else if (!pt && input.value === '') msg.textContent = '';
    const pin = $(el, `[data-pick="${w}"]`);
    pin.setAttribute('aria-pressed', String(route.armed === w));
    pin.classList.toggle('set', !!pt);
  }
  for (const b of el.querySelectorAll('#rp-profile button')) b.setAttribute('aria-pressed', String(b.dataset.p === route.profile));
  $(el, '#rp-swap').disabled = !route.from && !route.to;
  $(el, '#rp-clear').disabled = !route.from && !route.to;
  const help = $(el, '#rp-help');
  help.hidden = route.status === 'ready';
  $(el, '#rp-status').innerHTML = statusHtml(route, doc, year);
}
