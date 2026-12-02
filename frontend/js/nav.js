// NAV_V2: the view row (Map | Streets | Top intersections | About), the search field + Route button block, and the small brand line at the top of the phone sheet.
// Nothing here holds state: it reads the shared state and calls the handlers main.js gives it. All text is fixed; the one value from the address (the brand link's path) goes through escapeHtml().
import { labelSelection } from './yearsel.js';
import { escapeHtml } from './util.js';

const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  map: svg('<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  streets: svg('<path d="M8 3 5 21M16 3l3 18M12 4v3M12 10.5v3M12 17v3"/>'),
  top: svg('<path d="M9 6h12M9 12h12M9 18h12"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" stroke-width="3"/>'),
  about: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01" stroke-width="2.5"/>'),
};
const $ = (id) => document.getElementById(id);

/** @param h {rankingOn, onMap(), onStreets(), onTop()} */
export function mountNav(h) {
  const tabs = [
    ['map', 'Map', 'Map', h.onMap],
    ['streets', 'Streets', 'Streets', h.onStreets],
    ...(h.rankingOn ? [['top', 'Top intersections', 'Top', h.onTop]] : []),
  ];
  const nav = document.createElement('nav');
  nav.id = 'nav2'; nav.setAttribute('aria-label', 'Views');
  nav.innerHTML = tabs.map(([k, full, short]) => `<button type="button" class="nav-tab" data-tab="${k}" aria-label="${full}">${ICON[k]}<span class="nl-full" aria-hidden="true">${full}</span><span class="nl-short" aria-hidden="true">${short}</span></button>`).join('')
    + `<a class="nav-tab" data-tab="about" href="about.html" aria-label="About">${ICON.about}<span class="nl-full" aria-hidden="true">About</span><span class="nl-short" aria-hidden="true">About</span></a>`;
  nav.onclick = (e) => { const b = e.target.closest('button.nav-tab'); if (b) tabs.find((t) => t[0] === b.dataset.tab)[3](); };

  // the search field and the Route button, together: the first thing in the side panel on wide screens, floating over the top of the map on phones
  const block = document.createElement('div');
  block.id = 'nav2-search'; block.setAttribute('role', 'search'); block.setAttribute('aria-label', 'Search streets and intersections');
  block.append($('corridor-picker'), $('route-btn'));
  const phone = window.matchMedia('(max-width: 800px)');
  // "← All streets" in the street views: the top of the sheet on phones, the top of the side panel (under the search) on wide screens
  const back = document.createElement('button');
  back.type = 'button'; back.id = 'streets-back'; back.className = 'rp-btn'; back.hidden = true; back.textContent = '← All streets';
  back.onclick = () => h.onStreets();
  const place = () => {
    if (phone.matches) { $('app').append(block, nav); $('sheet-body').prepend($('route-panel')); $('nav2-brand').after(back); }   // phone: nav is the bottom bar, outside the (hidden) header; the route inputs sit above the chart and its Segment control
    else { $('side').prepend(block); block.after($('route-panel')); $('route-panel').after(back); $('topbar').querySelector('.brand').after(nav); }
  };

  const brand = document.createElement('p');
  brand.id = 'nav2-brand'; brand.className = 'muted small';
  // The brand is the Home link: the page's own address without ?years, ?sort, ?pos or the hash, so everything starts from the defaults (year, filters, sort, view, position).
  // Built once (a redraw would drop the keyboard focus); only the year after it changes.
  const link = (cls) => `<a class="brand-link${cls}" href="${escapeHtml(location.pathname)}" title="Back to the start: newest year, all filters, the whole city">Toronto Collision Map</a>`;
  brand.innerHTML = `${link(' brand-line')}<span id="nav2-year"></span>`;
  $('sheet-toggle').after(brand);
  place(); phone.addEventListener('change', place);
  const box = $('corridor-search'); if (box) box.placeholder = h.placeholder ?? 'Search a street';
  const h1 = document.querySelector('.brand h1'); if (h1) h1.innerHTML = link('');
}

/** The active view, from the shared state. Route has no tab: its button beside the search is highlighted instead. */
export function syncNav(state) {
  const active = state.view === 'city' ? (state.top.open ? 'top' : state.streets.open ? 'streets' : 'map') : state.view === 'corridor' || state.view === 'street' ? 'streets' : null;
  for (const b of document.querySelectorAll('#nav2 .nav-tab')) {
    if (b.dataset.tab === active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  const r = $('route-btn'); if (r) { r.setAttribute('aria-pressed', String(state.view === 'route')); r.classList.toggle('on', state.view === 'route'); }
  const y = $('nav2-year'); if (y) y.textContent = state.yearsSel.length ? ` · ${labelSelection(state.yearsSel)}` : '';
  const back = $('streets-back'); if (back) back.hidden = !(state.view === 'corridor' || state.view === 'street');
}
