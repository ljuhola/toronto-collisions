// The Streets view (#streets): the main streets with a detailed view, A to Z under letter headings. Names and extents come from data: escapeHtml() (escape all text before inserting it as HTML).
import { escapeHtml } from './util.js';

/** Letter groups of the main streets, sorted by name. @param streets [{slug, name, extent}] @returns [[letter, [street]]] */
export function groupAZ(streets) {
  const sorted = [...streets].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const out = [];
  for (const s of sorted) { const L = s.name.trim()[0]?.toUpperCase() ?? '#'; if (out.at(-1)?.[0] === L) out.at(-1)[1].push(s); else out.push([L, [s]]); }
  return out;
}

export function renderStreetsList(el, streets) {
  const groups = groupAZ(streets);
  el.innerHTML = `<h2 id="streets-h">Streets</h2>
    <p class="muted small" id="streets-hint">${streets.length} main streets, A to Z. <b>Any other Toronto street</b> can be searched too: type its name in the box above.</p>
    <nav aria-labelledby="streets-h">${groups.map(([L, a]) => `<h3 id="sl-${escapeHtml(L)}">${escapeHtml(L)}</h3><ul class="streets-az">${a.map((s) => `<li><button type="button" class="streets-item" data-slug="${escapeHtml(s.slug)}"><b>${escapeHtml(s.name)}</b><span class="muted">${escapeHtml(s.extent)}</span></button></li>`).join('')}</ul>`).join('')}</nav>`;
}
