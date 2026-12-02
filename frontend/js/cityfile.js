// Decoder for data/city/{year}.bin (format: scripts/city_format.py). Checks the magic marker and the format version first and fails with a
// readable CityFileError instead of decoding garbage. Every multi-byte value is read with an explicit little-endian DataView call, so the
// result does not depend on the platform's byte order.
export const CITY_MAGIC = 'CITY';
export const CITY_VERSION = 1;

export class CityFileError extends Error {
  constructor(message) { super(message); this.name = 'CityFileError'; }
}

const printable = (dv, n) => Array.from({ length: Math.min(n, dv.byteLength) }, (_, i) => { const c = dv.getUint8(i); return c >= 32 && c < 127 ? String.fromCharCode(c) : '?'; }).join('');

/** Per-column readers. */
const READ = {
  u16: (dv, off, n) => { const a = new Uint16Array(n); for (let i = 0; i < n; i++) a[i] = dv.getUint16(off + 2 * i, true); return a; },
  i32: (dv, off, n) => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = dv.getInt32(off + 4 * i, true); return a; },
  u32: (dv, off, n) => { const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = dv.getUint32(off + 4 * i, true); return a; },
};
const SIZE = { u16: 2, i32: 4, u32: 4 };

/** Severity (0 fatal, 1 injury, 2 fail to remain, 3 property damage), road-user mask (bit k set = flag k is `true`: ped, bike, moto, auto) and hour from the flags. */
export function unpack(flags) {
  const n = flags.length, sev = new Uint8Array(n), user = new Uint8Array(n), hour = new Uint8Array(n), unknown = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const f = flags[i];
    sev[i] = f & 3;
    let m = 0, nr = 0;
    for (let k = 0; k < 4; k++) { const c = (f >> (2 + 2 * k)) & 3; if (c === 1) m |= 1 << k; else if (c === 2) nr++; }
    user[i] = m; unknown[i] = nr === 4 ? 1 : 0;   // unknown = all four flags "not recorded" (as binning.js)
    hour[i] = (f >> 10) & 31;
  }
  return { sev, user, hour, unknown };
}

/** @param {ArrayBuffer} buf @returns decoded city data */
export function decodeCity(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 12) throw new CityFileError('The city data file is empty or truncated.');
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== CITY_MAGIC) {
    throw new CityFileError(`This is not a city data file (it starts with "${printable(dv, 4)}", not "${CITY_MAGIC}"). The server may have returned an error page; reload, or rebuild the data with scripts/build_city.py.`);
  }
  const version = dv.getUint16(4, true);
  if (version !== CITY_VERSION) {
    throw new CityFileError(`The city data file has format version ${version}, but this page reads version ${CITY_VERSION}. The data and the site are out of sync: reload the page, or rebuild the data with scripts/build_city.py.`);
  }
  const hlen = dv.getUint32(8, true);
  if (12 + hlen > buf.byteLength) throw new CityFileError('The city data file is truncated (header).');
  let header;
  try { header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, hlen))); } catch { throw new CityFileError('The city data file header is damaged.'); }
  const base = 12 + hlen, col = {};
  for (const c of header.columns) {
    if (!READ[c.type]) throw new CityFileError(`The city data file uses an unknown column type "${c.type}".`);
    if (base + c.offset + c.length * SIZE[c.type] > buf.byteLength) throw new CityFileError(`The city data file is truncated (column ${c.name}).`);
    col[c.name] = READ[c.type](dv, base + c.offset, c.length);
  }
  const n = header.nodes, scale = header.coord_scale;
  const id = new Uint32Array(n), lon = new Float64Array(n), lat = new Float64Array(n), start = new Uint32Array(n + 1);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += col.node_id_delta[i]; id[i] = acc;
    lon[i] = col.node_lon[i] / scale; lat[i] = col.node_lat[i] / scale;
    start[i + 1] = start[i] + col.node_count[i];
  }
  if (start[n] !== col.rec_flags.length) throw new CityFileError('The city data file is inconsistent (collision counts do not add up).');
  const recNode = new Uint16Array(col.rec_flags.length);
  for (let i = 0; i < n; i++) recNode.fill(i, start[i], start[i + 1]);
  const un = { lon: Float64Array.from(col.un_lon, (v) => v / scale), lat: Float64Array.from(col.un_lat, (v) => v / scale), flags: col.un_flags };
  return {
    year: header.year, snapM: header.snap_m, header,
    nodes: { n, id, lon, lat, count: col.node_count, start },
    rec: { flags: col.rec_flags, node: recNode, ...unpack(col.rec_flags) },
    un: { ...un, ...unpack(un.flags) },
  };
}
