// Independent expectations for the e2e tests, computed in Node from the committed files with their own tiny decoder (not the app's modules),
// shaped like the retired intersections/2025.json rows: [id, name, total, sev[4], user[5], hours[24], ranks[ki, all, ped, bike], lot].
// Ranks are competition ranks ("1224"), zeros unranked, computed here by a plain sort (not the app's histogram code).
import { readFileSync } from 'node:fs';

const DIR = new URL('../../frontend/data/city/', import.meta.url);
const cache = new Map();

function readColumns(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const hlen = dv.getUint32(8, true), header = JSON.parse(Buffer.from(buf.subarray(12, 12 + hlen)).toString('utf8')), base = 12 + hlen, col = {};
  for (const c of header.columns) {
    const size = c.type === 'u16' ? 2 : 4, get = c.type === 'u16' ? 'getUint16' : c.type === 'i32' ? 'getInt32' : 'getUint32';
    col[c.name] = Array.from({ length: c.length }, (_, i) => dv[get](base + c.offset + size * i, true));
  }
  return { header, col };
}

const competition = (values) => {
  const sorted = values.filter((v) => v > 0).sort((a, b) => b - a), first = new Map(), count = new Map();
  sorted.forEach((v, i) => { if (!first.has(v)) first.set(v, i + 1); count.set(v, (count.get(v) ?? 0) + 1); });
  return { ranks: values.map((v) => (v > 0 ? [first.get(v), count.get(v)] : null)), ranked: sorted.length };
};

export function loadTruth(year = 2025) {
  if (cache.has(year)) return cache.get(year);
  const { header, col } = readColumns(readFileSync(new URL(`${year}.bin`, DIR)));
  const names = JSON.parse(readFileSync(new URL(`${year}.names.json`, DIR), 'utf8'));
  const ids = []; let acc = 0; for (const d of col.node_id_delta) { acc += d; ids.push(acc); }
  const codes = (f) => [0, 1, 2, 3].map((u) => (f >> (2 + 2 * u)) & 3);
  const rows = []; let p = 0;
  ids.forEach((id, i) => {
    const sev = [0, 0, 0, 0], user = [0, 0, 0, 0, 0], hours = Array(24).fill(0);
    for (let k = 0; k < col.node_count[i]; k++, p++) {
      const f = col.rec_flags[p], c = codes(f);
      sev[f & 3]++; c.forEach((x, u) => { if (x === 1) user[u]++; }); if (c.every((x) => x === 2)) user[4]++; hours[(f >> 10) & 31]++;
    }
    rows.push([id, names.names[i], col.node_count[i], sev, user, hours, null, 0]);
  });
  const metric = [(r) => r[3][0] + r[3][1], (r) => r[2], (r) => r[4][0], (r) => r[4][1]];
  const ranked = {}, perMetric = metric.map((m, j) => { const x = competition(rows.map(m)); ranked[['ki', 'all', 'ped', 'bike'][j]] = x.ranked; return x.ranks; });
  const rule = header.lot_rule;
  rows.forEach((r, i) => {
    r[6] = perMetric.map((m) => m[i]);
    r[7] = r[2] >= rule.min_total && r[3][2] / r[2] >= rule.min_ftr_share && (r[3][0] + r[3][1]) / r[2] <= rule.max_ki_share ? 1 : 0;
  });
  const un = { sev: [0, 0, 0, 0], ped: 0, unknown: 0 };
  for (const f of col.un_flags) { const c = codes(f); un.sev[f & 3]++; if (c[0] === 1) un.ped++; if (c.every((x) => x === 2)) un.unknown++; }
  const sc = header.coord_scale;
  const coords = ids.map((_, i) => [col.node_lon[i] / sc, col.node_lat[i] / sc]), unCoords = col.un_lon.map((v, i) => [v / sc, col.un_lat[i] / sc]);
  const out = { coords, unCoords, year: header.year, mapped: header.records + header.unassigned, nodes: rows, ranked, assigned: header.records, unassigned: header.unassigned, un, lotRule: rule, check: header.nodes_check };
  cache.set(year, out);
  return out;
}
