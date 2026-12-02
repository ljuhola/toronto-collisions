// The "Top intersections" list: a real table (a column per severity and a Total, sortable headers, the intersection name as a button), a sort bar, a search box, the
// "Hide likely parking-lot locations" option and "Show 50 more". On phones the table shows the sorted column and Total; a row's "All severities" button shows the rest.
// Built once (so typing in the search box is never interrupted), updated by sync(). Everything from data goes through escapeHtml() (escape all text before inserting it as HTML).
import { escapeHtml, fmtInt } from './util.js';
import { COLUMNS, SEV_ORDER, PAGE, normSevs, isAllSevs, sortLabel, sortLong } from './ranking.js';

const LOT_TEXT = 'Many of these collisions may have happened in a nearby parking lot rather than on the street.';
const LOT_NOTE = 'Car-park: these intersections have many fail-to-remain collisions and few injuries, which is typical of parking lots. Many of their collisions may have happened in a nearby parking lot rather than on the street.';

export function mountTop(el, h) {
  el.innerHTML = `
    <h2 id="top-h">Top intersections</h2>
    <p class="muted small" id="top-cap"></p>
    <div class="top-search"><label for="top-q" class="sr">Search intersections by street name</label>
      <input id="top-q" type="search" placeholder="Search by street name…" autocomplete="off" spellcheck="false"></div>
    <div class="top-sortbar" role="group" aria-label="Sort by"><span class="top-sortlbl">Sort by:</span>
      ${SEV_ORDER.map((k) => { const c = COLUMNS.find((x) => x.key === k); return `<button type="button" class="chip top-sortchip" data-sev="${k}" aria-pressed="false" aria-label="${escapeHtml(c.long)}">${escapeHtml(c.label)}</button>`; }).join('')}
      <button type="button" class="rp-btn top-dir" id="top-dir" aria-label="Reverse the order"></button></div>
    <p id="top-sorthint" class="small muted" role="status" aria-live="polite" hidden></p>
    <p id="top-sortnote" class="note" role="note" hidden></p>
    <label class="top-lots"><input type="checkbox" id="top-hide-lots"> Hide likely parking-lot locations</label>
    <p id="top-lotnote" class="small muted" hidden></p>
    <p id="top-status" class="small muted" role="status" aria-live="polite"></p>
    <div class="top-wrap"><table class="top">
      <caption class="sr" id="top-caption"></caption>
      <thead><tr><th scope="col" class="top-namecol">Intersection</th><th scope="col" class="num pv" aria-sort="none"><span class="pvl"></span></th>${COLUMNS.map((c) => `<th scope="col" class="num c-${c.key}" data-k="${c.key}" aria-sort="none"><button type="button" class="top-sort" data-k="${c.key}" aria-label="${escapeHtml(c.long)}">${escapeHtml(c.label)}<span class="arrow" aria-hidden="true"></span></button></th>`).join('')}</tr></thead>
      <tbody id="top-body"></tbody></table></div>
    <button type="button" id="top-more" class="rp-btn" hidden></button>
    <p class="muted small" id="top-hidenote" hidden></p>
    <p class="muted small" id="top-note"></p>`;
  const input = el.querySelector('#top-q');
  input.addEventListener('input', () => h.onQuery(input.value));
  el.querySelector('#top-hide-lots').addEventListener('change', (e) => h.onHideLots(e.target.checked));
  el.addEventListener('click', (e) => {
    const chip = e.target.closest('button.top-sortchip'); if (chip) { h.onToggleSev(chip.dataset.sev); return; }
    if (e.target.closest('#top-dir')) { h.onDir(); return; }
    const sort = e.target.closest('button.top-sort'); if (sort) { h.onSort(sort.dataset.k); return; }
    if (e.target.closest('#top-more')) { h.onMore(); return; }
    const exp = e.target.closest('button.top-exp');
    if (exp) {                                                                        // phone: show or hide the other severities of this row
      const row = exp.closest('tr'), extra = row.nextElementSibling, open = exp.getAttribute('aria-expanded') !== 'true';
      exp.setAttribute('aria-expanded', String(open)); extra.hidden = !open; expanded[open ? 'add' : 'delete'](row.dataset.ix);
      return;
    }
    const open = e.target.closest('[data-ix]'); if (open) h.onOpen(Number(open.dataset.ix));
  });
  return { input };
}

const expanded = new Set();                                                           // intersection ids whose phone details are open (kept across redraws)
const num = (v) => (v > 0 ? fmtInt(v) : '<span class="muted" aria-label="none">–</span>');
const ARROW = (dir) => (dir === 'asc' ? ' ▲' : ' ▼');
const andList = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

/** @param ctx {top {sevs, dir, query, hideLots, hint}, res (rankRows result), filters, period, namesState, selectedId} */
export function syncTop(el, ctx) {
  const { top, res, period, namesState, selectedId, filters } = ctx;
  const sevs = normSevs(top.sevs), all = isAllSevs(sevs), sl = sortLong(sevs), label = sortLabel(sevs);
  const on = (c) => !c.sev || sevs.includes(c.sev);                                  // an unselected severity is not in Total (the chips are the only severity control here)
  const picked = (k) => k === 'total' || sevs.includes(k);                           // a column belongs to the sort; Total IS the sum of the selected chips
  const exact = sevs.length === 1 ? sevs[0] : 'total';                               // the one header whose arrow shows
  const input = el.querySelector('#top-q');
  if (document.activeElement !== input && input.value !== top.query) input.value = top.query;
  const box = el.querySelector('#top-hide-lots'); if (box.checked !== !!top.hideLots) box.checked = !!top.hideLots;
  el.querySelector('#top-cap').textContent = `Intersections ranked by ${sl}, ${period}, with the current year and road-user filters. The severity buttons choose what is counted: Total is the sum of the selected severities and the list is sorted by it. Every number is a count of collisions. More collisions is not the same as more danger: busier places have more collisions.`;
  el.querySelector('#top-caption').textContent = `Collisions by severity at intersections, ranked by ${sl}, ${period}`;
  for (const b of el.querySelectorAll('.top-sortchip')) b.setAttribute('aria-pressed', String(sevs.includes(b.dataset.sev)));
  const dirBtn = el.querySelector('#top-dir'); dirBtn.innerHTML = top.dir === 'asc' ? 'Smallest first <span aria-hidden="true">▲</span>' : 'Largest first <span aria-hidden="true">▼</span>';   // static text; the arrow is decoration
  dirBtn.setAttribute('aria-label', `${top.dir === 'asc' ? 'Smallest' : 'Largest'} first: reverse the order`);   // starts with the visible text
  const hint = el.querySelector('#top-sorthint'); hint.hidden = !top.hint; hint.textContent = top.hint ?? '';
  el.querySelector('#top-sortnote').hidden = true;
  const tableEl = el.querySelector('table.top');
  tableEl.dataset.pv = 'off';                                                         // phone: the sorted value IS Total, so one column
  for (const th of el.querySelectorAll('thead th[data-k]')) {
    const c = COLUMNS.find((x) => x.key === th.dataset.k);
    th.setAttribute('aria-sort', c.key === exact ? (top.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.querySelector('.arrow').textContent = c.key === exact ? ARROW(top.dir) : '';
    th.classList.toggle('off', !on(c)); th.classList.toggle('sorted', picked(c.key));
    th.querySelector('button').title = on(c) ? '' : `${c.long}: not in Total (not selected)`;
  }
  const totalBtn = el.querySelector('th.c-total button'); totalBtn.firstChild.textContent = all ? 'Total' : 'Selected total';
  totalBtn.setAttribute('aria-label', all ? 'Total collisions' : 'Selected total: the sum of the selected severities');   // starts with the visible text
  const pvh = el.querySelector('thead th.pv'); pvh.setAttribute('aria-sort', top.dir === 'asc' ? 'ascending' : 'descending');
  pvh.querySelector('.pvl').textContent = `${label}${ARROW(top.dir)}`;
  const status = el.querySelector('#top-status'), body = el.querySelector('#top-body'), lotNote = el.querySelector('#top-lotnote');
  lotNote.hidden = !((sevs.includes('pd') || sevs.includes('ftr')) && !top.hideLots);
  lotNote.textContent = `Sorted by ${sl}: parking lots often rank high for property damage and fail to remain. Likely parking-lot locations are marked “car-park”; you can hide them with the option above.`;
  const hideNote = el.querySelector('#top-hidenote');
  hideNote.hidden = !top.hideLots;
  hideNote.textContent = `Ranks are city-wide; ${fmtInt(res.hidden)} parking-lot location${res.hidden === 1 ? '' : 's'} hidden.`;
  if (res.needsNames) {
    status.textContent = namesState === 'failed' ? 'Intersection names could not be loaded, so the search is not available. The ranking itself is unaffected.' : 'Loading intersection names for the search…';
    body.innerHTML = ''; el.querySelector('#top-more').hidden = true; el.querySelector('#top-note').textContent = '';
    return;
  }
  status.textContent = top.query.trim()
    ? (res.total ? `${fmtInt(res.total)} intersection${res.total === 1 ? '' : 's'} match “${top.query.trim()}”.` : `No intersection matches “${top.query.trim()}”.`)
    : !res.rows.length ? `No intersection has any ${sl} with the current road-user filter.`
    : (namesState === 'loading' ? 'Loading intersection names…' : namesState === 'failed' ? 'Intersection names could not be loaded: rows show the intersection number.' : '');
  let anyLot = false;
  body.innerHTML = res.rows.map((r) => {
    anyLot = anyLot || r.lot.flag;
    const rowLabel = r.name ?? `Intersection ${r.id}`;
    const badge = r.lot.flag ? ` <span class="lotbadge" title="${escapeHtml(LOT_TEXT)}">car-park</span>` : '';
    const cells = COLUMNS.map((c) => `<td class="num c-${c.key}${picked(c.key) ? ' sorted' : ''}${on(c) ? '' : ' off'}">${num(r.values[c.key])}${c.key === 'total' && r.avg != null ? `<span class="avg">${escapeHtml(r.avg)} a year</span>` : ''}</td>`).join('');
    const open = expanded.has(String(r.id));
    const details = COLUMNS.map((c) => `<div${on(c) ? '' : ' class="off"'}><dt>${escapeHtml(c.long)}</dt><dd>${fmtInt(r.values[c.key])}</dd></div>`).join('');
    return `<tr data-ix="${r.id}"${r.id === selectedId ? ' class="sel"' : ''}><th scope="row"><button type="button" class="linkbtn top-name" data-ix="${r.id}">${escapeHtml(rowLabel)}</button>${badge}
      <span class="top-rank muted small">${r.rankText ? escapeHtml(r.rankText) : 'none of this kind'}</span>
      <button type="button" class="top-exp" aria-expanded="${open}" aria-label="Show every severity for ${escapeHtml(rowLabel)}">All severities</button></th>
      <td class="num pv sorted">${num(r.values.sort)}</td>${cells}</tr>
      <tr class="top-extra"${open ? '' : ' hidden'}><td colspan="${COLUMNS.length + 2}"><dl>${details}</dl></td></tr>`;
  }).join('');
  const more = el.querySelector('#top-more');
  more.hidden = !res.more;
  if (res.more) more.textContent = `Show ${Math.min(PAGE, res.more)} more (${fmtInt(res.more)} not shown)`;
  el.querySelector('#top-note').textContent = anyLot ? LOT_NOTE : '';
}
