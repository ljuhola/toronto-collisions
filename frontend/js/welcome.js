// The welcome card at the top of the city-map panel (NAV_V2): a headline, the number of mapped collisions for the selected years, three ways in, and a close button.
// Closing it is remembered in this browser: the ONE thing the site stores (localStorage, key WELCOME_KEY, value "1"; never sent anywhere). Every storage call is in try/catch:
// when storage is unavailable the card simply shows on every visit. Pure helpers first (node-tested), then the DOM part.
import { fmtInt, escapeHtml } from './util.js';

export const WELCOME_KEY = 'tcm-welcome-closed';

/** window.localStorage, or null: merely reading the property can throw (blocked site data, some private modes). */
export function getStorage() { try { return window.localStorage; } catch { return null; } }
export function readClosed(storage = getStorage()) { try { return storage?.getItem(WELCOME_KEY) === '1'; } catch { return false; } }
export function writeClosed(storage = getStorage()) { try { storage.setItem(WELCOME_KEY, '1'); return true; } catch { return false; } }

/** Collisions that have a usable location in the selected years (all severities and road users: the filters do not change it). null when the index lacks a year. */
export function mappedTotal(index, years) {
  const rows = [].concat(years).map((y) => index?.years?.[String(y)]);
  if (!rows.length || !rows.every(Boolean)) return null;
  return rows.reduce((n, r) => n + (r.total - r.unmapped), 0);
}

/** How many more pixels the sheet needs so the card is fully visible without scrolling. All numbers are in the sheet body's own coordinates. */
export function extraSheetHeight({ cardBottom, bodyHeight, gap = 12 }) { return Math.max(0, Math.ceil(cardBottom + gap - bodyHeight)); }

const BUTTONS = [
  { key: 'search', label: 'Search your street', primary: true },
  { key: 'route', label: 'Check a route' },
  { key: 'top', label: 'Top intersections' },
];

/** Build the card once. h: {onSearch, onRoute, onTop, onClose}; routeOn / topOn leave out a button whose feature is switched off. */
export function mountWelcome(el, h, { routeOn = true, topOn = true } = {}) {
  const on = { search: true, route: routeOn, top: topOn };
  el.innerHTML = `
    <h2 id="welcome-h">Where do collisions happen in Toronto?</h2>
    <p class="w-line" id="welcome-line"></p>
    <div class="w-actions">${BUTTONS.filter((b) => on[b.key]).map((b) => `<button type="button" class="w-btn${b.primary ? ' primary' : ''}" data-w="${b.key}">${escapeHtml(b.label)} <span aria-hidden="true">→</span></button>`).join('')}</div>
    <button type="button" class="w-close" data-w="close" aria-label="Close the welcome card"><span aria-hidden="true">×</span></button>`;
  el.setAttribute('aria-labelledby', 'welcome-h');
  const calls = { search: h.onSearch, route: h.onRoute, top: h.onTop, close: h.onClose };
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-w]'); if (b) calls[b.dataset.w]?.(); });
}

/** The live line: "56,969 police-reported collisions mapped in 2025". */
export function syncWelcome(el, { mapped, label }) {
  el.querySelector('#welcome-line').innerHTML = mapped == null ? `Police-reported collisions mapped in ${escapeHtml(label)}` : `<b>${fmtInt(mapped)}</b> police-reported collisions mapped in ${escapeHtml(label)}`;
}
