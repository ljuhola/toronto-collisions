// The one-line filter summary and its "Change filters" button (NAV_V2): on the Top intersections list and in the street views the years and filters are folded away.
// Pure text here (node-tested); the DOM wiring is in main.js. Our own labels only, no data goes in.
import { SEV_LABEL, USER_LABEL } from './util.js';
import { SEVERITIES, USERS } from './binning.js';
import { labelSelection } from './yearsel.js';

/** "2025 · all road users"; a partial selection lists the names: "2023–2025 · Pedestrian, Cyclist".
 *  On the Top tab the severities are left out (the sort chips are the only severity control there); the street views pass `severities: true`:
 *  "2025 · Fatal, injury · all road users". All four road users is listed, not "all": unknown (TPS N/R) is not counted under any of them. */
export function filterSummary(yearsSel, filters, { severities = false } = {}) {
  const parts = [yearsSel?.length ? labelSelection(yearsSel) : ''];
  if (severities) {
    const sev = SEVERITIES.filter((s) => filters.sev.includes(s));
    parts.push(sev.length === SEVERITIES.length ? 'all severities' : sev.length ? sev.map((s, i) => (i ? SEV_LABEL[s].toLowerCase() : SEV_LABEL[s])).join(', ') : 'no severity selected');
  }
  const users = USERS.filter((u) => filters.users.includes(u));
  parts.push(users.length === 0 ? 'all road users' : users.map((u) => USER_LABEL[u]).join(', '));
  return parts.filter(Boolean).join(' · ');
}
