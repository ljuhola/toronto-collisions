// The street search box: one combobox for the 56 main streets AND every other named street. Main streets match first (they open the curated view); the street index
// (about 93 KB gzipped) is loaded the first time the box is used. Everything shown comes from data and goes through escapeHtml() (escape all text before inserting it as HTML).
import { escapeHtml } from './util.js';
import { searchStreets, CLASS_LABEL, fmtKm, areaList } from './streets.js';
import { searchIx, wantsIntersections } from './ixsearch.js';
import { fmtInt } from './util.js';

const IX_ICON = '<svg class="ix-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="3.2" fill="var(--bg)"/></svg>';

/** @param h {main() -> [{slug, name, extent}], loadIndex() -> Promise<streets>, pickMain(slug), pickStreet(slug), current() -> the text to show when idle,
 *            intersections? {cached() -> the intersection index, null (not loaded yet) or false (could not be loaded), load() -> Promise<index|null>, pick(id), period} (the same box also finds intersections)} */
export function mountStreetSearch(host, h) {
  host.innerHTML = `<label class="lbl sr" for="corridor-search">Street</label>
    <input id="corridor-search" type="search" role="combobox" aria-expanded="false" aria-controls="street-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Search a street or intersection">
    <ul id="street-list" class="street-list" role="listbox" aria-label="Streets" hidden></ul>`;
  const box = host.querySelector('input'), list = host.querySelector('ul');
  let streets = null, loading = false, ixLoading = false, items = [], active = -1;
  const close = () => { list.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); active = -1; };
  const paint = () => {
    list.innerHTML = items.map((r, i) => {
      // A street that is both a main street and an any-street result is labelled so the two are not mistaken for each other.
      if (r.kind === 'ix') return `<li id="sl-${i}" role="option" data-i="${i}" class="ix" aria-selected="${i === active}">${IX_ICON}<b>${escapeHtml(r.name)}</b> <span class="muted">— Intersection · ${r.count ? `${fmtInt(r.count)} collision${r.count === 1 ? '' : 's'}` : 'No collisions'}${h.intersections?.period ? ` in ${escapeHtml(h.intersections.period())}` : ''}</span></li>`;
      const sub = r.kind === 'main' ? `<span class="muted">— Main street (${escapeHtml(r.extent)})</span>`
        : `<span class="muted">— Street · ${r.twin ? '— full street from City data · ' : ''}${r.areas ? `${escapeHtml(areaList(r.areas))} · ` : ''}${escapeHtml(CLASS_LABEL[r.cls] ?? 'street')} · ${escapeHtml(fmtKm(r.km))}${r.pieces > 1 ? ` · ${r.pieces} pieces` : ''}</span>`;
      return `<li id="sl-${i}" role="option" data-i="${i}" aria-selected="${i === active}"><b>${escapeHtml(r.name)}</b> ${sub}</li>`;
    }).join('') + (loading ? '<li class="muted" role="presentation">Loading all streets…</li>' : '') + (ixLoading ? '<li class="muted" role="presentation">Loading intersections…</li>' : '');
    list.hidden = !items.length && !loading && !ixLoading; box.setAttribute('aria-expanded', String(!list.hidden));
    if (active >= 0) box.setAttribute('aria-activedescendant', `sl-${active}`); else box.removeAttribute('aria-activedescendant');
  };
  const search = () => {
    const q = box.value.trim();
    items = q.length >= 2 ? searchStreets(streets, h.main(), box.value) : (!q && h.listMainWhenEmpty ? h.main().map((m) => ({ kind: 'main', slug: m.slug, name: m.name, extent: m.extent })) : []);   // NAV_V2: an empty field lists the main streets
    if (h.intersections && wantsIntersections(q)) {                           // two street names: intersections first (the most collisions in the selected years first), then the streets
      const idx = h.intersections.cached();
      if (idx) items = [...searchIx(idx, q).map((r) => ({ kind: 'ix', ...r })), ...items];   // idx === false: the names could not be loaded, streets only
      else if (idx === null && !ixLoading) {                                                  // the names are loaded the first time two street names are typed (about 70 KB, plus the city file)
        ixLoading = true;
        h.intersections.load().finally(() => { ixLoading = false; if (document.activeElement === box) search(); else paint(); });
      }
    }
    active = -1; paint();
  };
  const ensureIndex = () => {
    if (streets || loading) return;
    loading = true;
    h.loadIndex().then((s) => { streets = s; }).catch((e) => { console.warn('street index unavailable; only main streets are searched', e); streets = []; })
      .finally(() => { loading = false; if (document.activeElement === box) search(); });
  };
  const pick = (r) => { if (!r) return; close(); box.value = r.name; box.blur(); if (r.kind === 'ix') h.intersections.pick(r.id); else if (r.kind === 'main') h.pickMain(r.slug); else h.pickStreet(r.slug); };
  box.addEventListener('focus', () => { box.select(); ensureIndex(); if (h.listMainWhenEmpty && !box.value.trim()) search(); });
  box.addEventListener('input', () => {
    ensureIndex();
    if (!box.value.trim() && h.listMainWhenEmpty) { search(); return; }
    const exact = h.main().find((m) => m.name.toLowerCase() === box.value.trim().toLowerCase());
    if (exact) { close(); h.pickMain(exact.slug); return; }                  // typing a main street's exact name switches to it, as before
    search();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = (active + 1) % items.length; paint(); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = (active - 1 + items.length) % items.length; paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = items[active >= 0 ? active : 0] ?? searchStreets(streets, h.main(), box.value)[0]; pick(r); }
    else if (e.key === 'Escape') { close(); box.value = h.current(); box.blur(); }
  });
  box.addEventListener('blur', () => setTimeout(() => { close(); box.value = h.current(); }, 150));   // stray text reverts to the current street
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(items[Number(li.dataset.i)]); } });
  return { box };
}
