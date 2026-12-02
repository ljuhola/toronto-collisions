// Corridor bar chart (SVG): x = metres along corridor, stacked by severity.
import { escapeHtml, fmtInt, fmtM, SEV_COLOR, SEV_COUNT_LABEL } from './util.js';
import { SEVERITIES } from './binning.js';
import { GAP_SHORT } from './coverage.js';

const ROT = 70;                               // cross-street label rotation, degrees
const M = { top: 10, right: 8, bottom: 118, left: 34 };
const PLOT_H = 126;                           // height of the bars area (unchanged by the taller bottom margin)
const H = M.top + PLOT_H + M.bottom;
const NOISE = /Ramp|XWY|Gardiner|Xy\b|C [NP] R\b|\bTrl\b|\bLn\b|Lane/i;
const niceMax = (v) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); for (const k of [1, 2, 5, 10]) if (k * p >= v) return k * p; return 10 * p; };

/** Choose x tick spacing (metres) so labels stay >= minPx apart regardless of bin size. */
function tickStep(pxPerM, binM, minPx = 54) {
  for (const s of [50, 100, 200, 250, 500, 1000, 2000, 5000]) if (s >= binM && s * pxPerM >= minPx) return s;
  return 5000;
}

export function renderChart(el, { doc, bins, binM, selected, onSelect, onSelectIx }) {
  const W = Math.max(280, el.clientWidth || 600);
  const iw = W - M.left - M.right, ih = H - M.top - M.bottom;
  const pxPerM = iw / doc.total_m;
  const yMax = niceMax(Math.max(1, ...bins.map((b) => b.count)));
  const y = (v) => M.top + ih - (v / yMax) * ih;
  const x = (m) => M.left + m * pxPerM;

  const yTicks = [0, yMax / 2, yMax].map((v) => `<g><line class="grid" x1="${M.left}" x2="${W - M.right}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${M.left - 5}" y="${y(v) + 3}" text-anchor="end">${fmtInt(Math.round(v))}</text></g>`).join('');

  const step = tickStep(pxPerM, binM);
  let xTicks = '';
  for (let m = 0; m <= doc.total_m; m += step) xTicks += `<text class="ax xt" x="${x(m)}" y="${M.top + ih + 13}" text-anchor="middle">${escapeHtml(fmtM(m))}</text>`;

  // Cross-street labels: greedy, non-overlapping at rotated 10px text; spacing is pixel-based so it scales with zoom/bin size.
  let lastX = -Infinity, labels = '';
  for (const it of doc.intersections) {
    if (NOISE.test(it.name)) continue;
    const px = x(it.m);
    if (px - lastX < 13) continue;
    lastX = px;
    const name = it.name.replace(/^[^&]+&\s*/, '');
    // full name always in the DOM (hover title, aria-label, tap tooltip); fitCrossLabels() trims the visible text to the space available
    labels += `<g class="xl" data-ix="${Number(it.id)}" data-px="${px + 3}" data-full="${escapeHtml(name)}" transform="translate(${px + 3},${M.top + ih + 24}) rotate(${ROT})"><title>${escapeHtml(name)}</title><text class="xs" aria-label="${escapeHtml(name)}">${escapeHtml(name)}</text></g>`;
  }

  const gap = pxPerM * binM > 7 ? 2 : 1;
  let bars = '', hits = '';
  for (const b of bins) {
    const bx = x(b.start), bw = Math.max(1, (b.end - b.start) * pxPerM - gap);
    if (b.count > 0) {
      let acc = 0;
      for (const s of [...SEVERITIES].reverse()) { // pd at the bottom, fatal on top
        const v = b.sev[s]; if (!v) continue;
        const y0 = y(acc), y1 = y(acc + v); acc += v;
        bars += `<rect x="${bx}" y="${y1}" width="${bw}" height="${Math.max(0.5, y0 - y1)}" fill="${SEV_COLOR[s]}"/>`;
      }
    }
    const label = `${fmtM(b.start)} to ${fmtM(b.end)}: ${b.count} collision${b.count === 1 ? '' : 's'}`;
    hits += `<rect class="hit${b.i === selected ? ' sel' : ''}" data-i="${b.i}" x="${bx - gap / 2}" y="${M.top}" width="${bw + gap}" height="${ih}" tabindex="0" role="button" aria-label="${escapeHtml(label)}"/>`;
  }

  // Stretches with no data (route mode: 400-series/QEW, outside the city): a hatched band, never an empty "0".
  const gaps = (doc.gaps ?? []).map((g) => `<rect class="gapband" x="${x(g.from)}" y="${M.top}" width="${Math.max(1, (g.to - g.from) * pxPerM)}" height="${ih}" fill="url(#gaphatch)"><title>${escapeHtml(`${fmtM(g.from)} – ${fmtM(g.to)}: no data (${GAP_SHORT[g.reason] ?? 'not in the data'})`)}</title></rect>`).join('');
  const defs = gaps ? '<defs><pattern id="gaphatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#efeeea"/><line x1="0" y1="0" x2="0" y2="6" stroke="#8d8d8d" stroke-width="2"/></pattern></defs>' : '';
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Collisions along ${escapeHtml(doc.name)}">${defs}${gaps}${yTicks}${bars}<line class="axis" x1="${M.left}" x2="${W - M.right}" y1="${y(0)}" y2="${y(0)}"/>${xTicks}${labels}${hits}</svg><div class="tip" hidden></div>`;

  fitTickLabels(el.querySelector('svg'), W);
  fitCrossLabels(el.querySelector('svg'), W);

  const tip = el.querySelector('.tip');
  const svg = el.querySelector('svg');
  const show = (i, ev) => {
    const b = bins[i];
    const rows = SEVERITIES.filter((s) => b.sev[s]).map((s) => `<span><i style="background:${SEV_COLOR[s]}"></i>${escapeHtml(SEV_COUNT_LABEL[s])} ${b.sev[s]}</span>`).join('');
    tip.innerHTML = `<b>${escapeHtml(fmtM(b.start))} – ${escapeHtml(fmtM(b.end))}</b><br>${b.count} collision${b.count === 1 ? '' : 's'}<div>${rows}</div>`;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    tip.style.left = Math.min(r.width - 170, Math.max(0, ev.clientX - r.left + 10)) + 'px';
    tip.style.top = '4px';
  };
  const showName = (g, ev) => {
    tip.textContent = g.dataset.full; // textContent: names from data never reach innerHTML (escape all text before inserting it as HTML)
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    tip.style.left = Math.min(r.width - 170, Math.max(0, ev.clientX - r.left + 10)) + 'px';
    tip.style.top = Math.max(4, ev.clientY - r.top - 34) + 'px';
  };
  svg.addEventListener('pointermove', (ev) => {
    const t = ev.target.closest('.hit'), g = ev.target.closest('.xl');
    if (t) show(+t.dataset.i, ev); else if (g) showName(g, ev); else tip.hidden = true;
  });
  svg.addEventListener('click', (ev) => { const g = ev.target.closest('.xl'); if (g) { showName(g, ev); onSelectIx?.(Number(g.dataset.ix)); } }); // tap: opens the intersection panel, which shows the full name
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  svg.addEventListener('click', (ev) => { const t = ev.target.closest('.hit'); if (t) onSelect(+t.dataset.i); });
  svg.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList?.contains('hit')) { ev.preventDefault(); onSelect(+ev.target.dataset.i); }
  });
}

/** Keep every distance tick label fully inside the chart: right-align a label that would overflow the right edge
 *  (the last tick sits near it), then drop the previous tick if the two would touch. Measured, so it follows the font. */
function fitTickLabels(svg, W) {
  const ticks = [...svg.querySelectorAll('text.xt')];
  const box = (t) => t.getBBox();
  if (!ticks.length || box(ticks[0]).width === 0) return; // hidden container: nothing to measure
  const last = ticks[ticks.length - 1];
  if (box(last).x + box(last).width > W - 2) {
    last.setAttribute('text-anchor', 'end');
    last.setAttribute('x', String(W - 2));
  }
  if (ticks.length > 1) {
    const prev = ticks[ticks.length - 2];
    if (box(prev).x + box(prev).width + 6 > box(last).x) prev.remove();
  }
}

/** Rotated cross-street labels: trim each to the room it really has (down to the chart bottom, across to the right edge),
 *  with an ellipsis; a label with almost no room is dropped. The full name stays in the title / data-full. */
function fitCrossLabels(svg, W) {
  const sin = Math.sin((ROT * Math.PI) / 180), cos = Math.cos((ROT * Math.PI) / 180);
  for (const g of [...svg.querySelectorAll('g.xl')]) {
    const t = g.querySelector('text'), full = g.dataset.full, px = Number(g.dataset.px);
    if (t.getComputedTextLength() === 0) return; // hidden container: nothing to measure
    // text length that stays inside the svg: the rotated 10 px glyph height adds ~sin(ROT)*10 across and ~cos(ROT)*10 down
    const room = Math.min((H - (M.top + PLOT_H + 24) - 2 - 10 * cos) / sin, (W - 2 - px - 10 * sin) / cos);
    if (room < 18) { g.remove(); continue; }
    if (t.getComputedTextLength() <= room) continue;
    let n = full.length;
    while (n > 1) { t.textContent = full.slice(0, n).trimEnd() + '…'; if (t.getComputedTextLength() <= room) break; n--; }
  }
}
