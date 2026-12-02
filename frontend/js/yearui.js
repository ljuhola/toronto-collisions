// The year selector: chips (desktop look unchanged) plus a three-way toggle that says what a click does (One year | Range | Pick years), and, on phones,
// one compact control instead of 12 chips. It only draws and reports choices; main.js owns the state and the loading. Everything dynamic is escaped (escape all text before inserting it as HTML).
import { escapeHtml } from './util.js';
import { labelSelection, selectionNotes, rangeOf } from './yearsel.js';

const $ = (id) => document.getElementById(id);
const MODES = [{ v: 'one', label: 'One year' }, { v: 'range', label: 'Range' }, { v: 'pick', label: 'Pick years' }];
const HINT = { range: 'Click the first year, then the last year of the range.', pick: 'Click years to add or remove them.', one: '' };

/** @param h {onChip(year), onMode(mode), onSet(selection)}  @param opt {years (newest first), multi} */
export function mountYearUi(h, { years, multi }) {
  document.body.dataset.multi = multi ? '1' : '0';
  $('year-picker').hidden = years.length < 2;
  $('year-h').textContent = multi ? 'Years' : 'Year';
  $('year-toggle').innerHTML = years.map((y) => `<button type="button" class="chip" data-y="${y}" aria-pressed="false">${y}</button>`).join('');
  $('year-toggle').onclick = (e) => { const b = e.target.closest('button[data-y]'); if (b) h.onChip(Number(b.dataset.y)); };
  if (!multi) return;

  const asc = [...years].sort((a, b) => a - b);
  const modeButtons = (id) => `<div id="${id}" class="seg" role="group" aria-label="What a click on a year does">${MODES.map((m) => `<button type="button" data-m="${m.v}" aria-pressed="false">${escapeHtml(m.label)}</button>`).join('')}</div>`;
  $('year-mode').outerHTML = modeButtons('year-mode');
  $('year-compact').innerHTML = `
    <button type="button" id="yc-btn" class="yc-btn" aria-expanded="false" aria-controls="yc-panel"><span id="yc-label">Years</span><span aria-hidden="true">▾</span></button>
    <div id="yc-panel" class="yc-panel" hidden>
      ${modeButtons('yc-mode')}
      <div class="yc-one"><label for="yc-one">Year</label><select id="yc-one">${years.map((y) => `<option value="${y}">${y}</option>`).join('')}</select></div>
      <div class="yc-range"><div><label for="yc-from">From</label><select id="yc-from">${asc.map((y) => `<option value="${y}">${y}</option>`).join('')}</select></div>
        <div><label for="yc-to">To</label><select id="yc-to">${asc.map((y) => `<option value="${y}">${y}</option>`).join('')}</select></div></div>
      <fieldset class="yc-grid"><legend>Pick years</legend>${years.map((y) => `<label class="yc-cb"><input type="checkbox" value="${y}"><span>${y}</span></label>`).join('')}</fieldset>
      <button type="button" id="yc-apply" class="rp-btn rp-primary">Apply</button>
    </div>`;
  for (const id of ['year-mode', 'yc-mode']) $(id).onclick = (e) => { const b = e.target.closest('button[data-m]'); if (b) h.onMode(b.dataset.m); };
  $('yc-btn').onclick = () => { const open = $('yc-panel').hidden; $('yc-panel').hidden = !open; $('yc-btn').setAttribute('aria-expanded', String(open)); };
  // On a phone the choices are STAGED: changing From, To, the year or the boxes only edits the form; "Apply" loads once. (Desktop chips stay instant.)
  const close = () => { $('yc-panel').hidden = true; $('yc-btn').setAttribute('aria-expanded', 'false'); };
  $('yc-btn').onclick = () => {
    const open = $('yc-panel').hidden;
    if (open) lastKey = null;                                                    // reopening: the form starts from the applied selection, discarding unapplied edits
    $('yc-panel').hidden = !open; $('yc-btn').setAttribute('aria-expanded', String(open));
    if (open) h.onResync?.();
  };
  const staged = () => {
    const mode = $('yc-panel').dataset.mode;
    if (mode === 'one') return [Number($('yc-one').value)];
    if (mode === 'range') return rangeOf(Number($('yc-from').value), Number($('yc-to').value));
    return [...$('yc-panel').querySelectorAll('.yc-grid input:checked')].map((i) => Number(i.value)).sort((a, b) => a - b);
  };
  $('yc-apply').onclick = () => {
    const sel = staged();
    if (!sel.length) return;                                                     // at least one year stays selected
    close(); $('yc-btn').focus();
    h.onSet(sel);
  };
}
let lastKey = null;

function syncChecks(shown) { for (const i of document.querySelectorAll('#yc-panel .yc-grid input')) i.checked = shown.includes(Number(i.value)); }

/** Redraw from state: selection (pending while files load), mode, progress, errors, notes. */
export function syncYearUi(state) {
  const multi = document.body.dataset.multi === '1';
  const shown = state.yearsPending ?? state.yearsSel, mode = state.yearUi?.mode ?? 'one', anchor = state.yearUi?.anchor;
  const chipOn = (y) => (anchor != null && mode === 'range' ? y === anchor : shown.includes(y));
  for (const b of $('year-toggle').querySelectorAll('button')) b.setAttribute('aria-pressed', String(chipOn(Number(b.dataset.y))));
  const label = labelSelection(shown), n = shown.length;
  if (multi) {
    for (const id of ['year-mode', 'yc-mode']) for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === mode));
    $('year-summary').hidden = false;
    $('year-summary').textContent = anchor != null && mode === 'range' ? `${anchor} selected. ${HINT.range.replace('Click the first year, then the', 'Now click the')}`
      : `${label}${n > 1 ? ` · ${n} years` : ''}${HINT[mode] ? ` · ${HINT[mode]}` : ''}`;
    $('yc-label').textContent = `Years: ${label}`;
    const panel = $('yc-panel');
    panel.dataset.mode = mode;
    // the phone form follows the applied selection, but is not overwritten while it is open and being edited
    const key = shown.join(',');
    if (panel.hidden || lastKey !== key) {
      if (panel.hidden || lastKey === null) {
        $('yc-one').value = String(shown[shown.length - 1]);
        $('yc-from').value = String(shown[0]); $('yc-to').value = String(shown[shown.length - 1]);
        syncChecks(shown);
      }
      lastKey = key;
    }
  } else $('year-summary').hidden = true;

  // loading / error, politely announced
  const st = $('year-status');
  if (state.yearsPending) {
    const p = state.yearsProgress;
    st.hidden = false; st.className = 'small muted'; st.removeAttribute('role');
    st.textContent = `Loading ${labelSelection(state.yearsPending)}${p && p.total > 1 ? ` · ${p.done} of ${p.total} years` : ''}…`;
  } else if (state.yearsError) {
    st.hidden = false; st.className = 'small error'; st.setAttribute('role', 'alert');
    st.textContent = state.yearsError.message;
  } else { st.hidden = true; st.textContent = ''; st.removeAttribute('role'); }
  document.body.dataset.yearsLoading = state.yearsPending ? '1' : '0';

  const notes = selectionNotes(shown), box = $('year-note');
  box.hidden = !notes.length;
  box.innerHTML = notes.map((t) => `<p class="muted small">${escapeHtml(t)}</p>`).join('');
}
