// Year selection: the pure helpers behind "one year, a range, or any combination of years". No DOM, no fetching (node-tested).
// A selection is a sorted array of distinct years, e.g. [2014, 2015, 2016, 2019]. The URL form is `?years=2014-2016,2019` (runs of two or more
// consecutive years are written as a range); the old `?year=2024` still works. Everything else in the app is told the selection through these helpers.
import { YEAR_NOTES, COVID_YEARS, COVID_NOTE } from './config.js';

const sortUnique = (a) => [...new Set(a)].sort((x, y) => x - y);

/** Parse `?years=` (or the old `?year=`). Returns the selection restricted to `available`, or null when there is nothing usable (callers use the default). */
export function parseSelection(search, available) {
  const q = new URLSearchParams(search), raw = q.get('years') ?? q.get('year');
  if (raw == null || raw.trim() === '') return null;
  const years = [];
  for (const tok of raw.split(',')) {
    const m = /^\s*(\d{4})(?:\s*-\s*(\d{4}))?\s*$/.exec(tok);
    if (!m) return null;                                           // anything unreadable: ignore the whole parameter rather than guess
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a > 200) return null;
    for (let y = a; y <= b; y++) years.push(y);
  }
  const sel = sortUnique(years).filter((y) => available.includes(y));
  return sel.length ? sel : null;
}

/** Canonical URL form: "2014-2016,2019,2023". */
export function formatSelection(sel) {
  const s = sortUnique(sel), out = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i]}-${s[j]}` : String(s[i]));
    i = j + 1;
  }
  return out.join(',');
}

/** Wording for headings: "2025", "2014–2019", "2023 + 2025", "2014–2016 + 2019". */
export function labelSelection(sel) {
  const s = sortUnique(sel), parts = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    parts.push(j === i ? String(s[i]) : j === i + 1 ? `${s[i]} + ${s[j]}` : `${s[i]}–${s[j]}`);
    i = j + 1;
  }
  return parts.join(' + ');
}

export const sameSelection = (a, b) => !!a && !!b && a.length === b.length && a.every((y, i) => y === b[i]);
export const isContiguous = (sel) => sel.every((y, i) => i === 0 || y === sel[i - 1] + 1);
export const rangeOf = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), out = []; for (let y = lo; y <= hi; y++) out.push(y); return out; };

/** Click semantics of the three modes. `available` = the years offered. Never returns an empty selection. */
export function applyClick(sel, mode, anchor, year, available) {
  if (mode === 'pick') {
    const next = sel.includes(year) ? sel.filter((y) => y !== year) : sortUnique([...sel, year]);
    return { sel: next.length ? next : sel, anchor: null };
  }
  if (mode === 'range') {
    if (anchor == null) return { sel, anchor: year };                                  // first click: only marks the start (nothing loads yet); the second click completes the range
    return { sel: rangeOf(anchor, year).filter((y) => available.includes(y)), anchor: null };
  }
  return { sel: [year], anchor: null };                                                // one year
}

/** The mode that matches a selection (used when the page opens from a link). */
export const modeFor = (sel) => (sel.length === 1 ? 'one' : isContiguous(sel) ? 'range' : 'pick');

/** Per-year average = total / number of selected years (a year with few collisions still counts as a year). */
export const perYear = (total, nYears) => (nYears > 0 ? total / nYears : 0);
export function fmtAvg(total, nYears) {
  const v = perYear(total, nYears);
  return (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('en-CA');
}

/** Notes for a selection, each once: the comparability notes of the years in it, and the COVID note when 2020 or 2021 is in it. */
export function selectionNotes(sel) {
  const out = [];
  for (const n of YEAR_NOTES) if (sel.some((y) => y >= n.from && y <= n.to) && !out.includes(n.text)) out.push(n.text);
  if (sel.some((y) => COVID_YEARS.includes(y))) out.push(COVID_NOTE);
  return out;
}

/** " · 373 a year" when more than one year is selected, otherwise "" (so a one-year view reads exactly as before). */
export const avgSuffix = (total, nYears) => (nYears > 1 ? ` · ${fmtAvg(total, nYears)} a year` : '');
/** Label and year count of a doc (street or route) that may cover one year (doc.year) or several (doc.years). */
export const docPeriod = (doc) => { const ys = doc?.years ?? (doc?.year != null ? [doc.year] : []); return { years: ys, n: ys.length || 1, label: labelSelection(ys) }; };
