// The "Relative to traffic" block of the intersection panel. Everything shown goes through escapeHtml() (escape all text before inserting it as HTML).
import { escapeHtml, fmtInt } from './util.js';
import { trafficRate, fmtRate, dayName, MIN_COLLISIONS, WINDOW_YEARS, UNCERTAINTY_PCT } from './traffic.js';

const DISCLAIMER = `<b>Relative to traffic is an estimate.</b> The City counts traffic at an intersection on one typical weekday, for 8 or 14 hours. We turn that count into a weekday
  total of vehicles entering and divide the collisions of the years you selected by the vehicles that would have entered in those years. The year of the count is shown beside each rate:
  it can be several years from the collisions, and traffic changes. Collisions are located at intersections in the police data, so car-park and mid-block collisions nearby can make a quiet
  intersection look dangerous. Treat differences of less than about a third as noise, and do not read a rate as a safety ranking.`;

/**
 * @param rates  {on, status: 'idle'|'loading'|'ready'|'error', error, data (traffic.json)}
 * @param ctx    {id, years (sorted selected years), yearLabel, collisions (all, whatever the filters), filtersActive, lotFlag}
 */
export function ratesHtml(rates, ctx) {
  const toggle = `<button type="button" class="chip" data-act="rates" aria-pressed="${rates.on}">Relative to traffic</button>`;
  if (!rates.on) return `<h3>Traffic</h3><p class="rates-toggle">${toggle}</p><p class="muted small">Off: shows collisions per million entering vehicles where the City has a recent count.</p>`;
  const head = `<h3>Traffic</h3><p class="rates-toggle">${toggle}</p>`;
  if (rates.status === 'loading' || rates.status === 'idle') return `${head}<p class="muted" role="status">Loading the traffic counts…</p>`;
  if (rates.status === 'error') return `${head}<p class="error" role="alert">${escapeHtml(rates.error?.message ?? 'The traffic counts could not be loaded.')} <button type="button" class="linkbtn" data-act="rates-retry">Try again</button></p>`;
  const res = trafficRate({ counts: rates.data?.counts?.[String(ctx.id)], years: ctx.years, collisions: ctx.collisions, lotFlag: ctx.lotFlag });
  let body;
  if (res.status === 'lot') body = '<p class="note rate-none" role="note" data-rate="lot">Rate not shown, many of these collisions may be in nearby parking lots.</p>';
  else if (res.status === 'nocount') {
    body = `<p class="rate-none" data-rate="nocount"><b>No recent traffic count</b></p><p class="muted small">${res.latest
      ? `The latest count here is from ${res.latest}; a count within ${WINDOW_YEARS} years of ${escapeHtml(ctx.yearLabel)} is needed.`
      : `The City has no count here since 2011; a count within ${WINDOW_YEARS} years of ${escapeHtml(ctx.yearLabel)} is needed.`}</p>`;
  } else if (res.status === 'few') {
    body = `<p class="rate-none" data-rate="few"><b>Rate not shown</b></p><p class="muted small">Only ${fmtInt(res.collisions)} collision${res.collisions === 1 ? '' : 's'} here in ${escapeHtml(ctx.yearLabel)}; at least ${MIN_COLLISIONS} are needed, or chance alone swings the rate too much.</p>`;
  } else {
    const c = res.count;
    body = `<p class="big" data-rate="rate"><b>≈ ${fmtRate(res.rate)}</b> collisions per million entering vehicles</p>
      <p class="muted small">${escapeHtml(String(c.year))} count (${c.hours ? '14' : '8'} hours, a ${escapeHtml(dayName(c.dow))}) · uncertainty about ±${UNCERTAINTY_PCT}% · all ${fmtInt(res.collisions)} collisions here in ${escapeHtml(ctx.yearLabel)}${ctx.filtersActive ? ', whatever the filters' : ''}.</p>`;
  }
  return `${head}${body}<p class="muted small rates-note">${DISCLAIMER}</p>`;
}
