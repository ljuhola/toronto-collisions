"""Binary layout of frontend/data/city/{year}.bin: every mapped collision of one year, compact, for the city-wide map.

All numbers little-endian. Layout:
  bytes 0-3     magic "CITY"
  bytes 4-5     u16 format version (VERSION below); a reader must refuse any other value with a clear message
  bytes 6-7     u16 reserved, 0
  bytes 8-11    u32 H = length of the JSON header in bytes (the header is padded with spaces to a multiple of 4)
  bytes 12..12+H JSON header: {"year", "snap_m", "coord_scale", "flags", "nodes", "records", "unassigned", "lot_rule", "columns": [{"name","type","length","offset"}]}
                (lot_rule = {"min_total", "min_ftr_share", "max_ki_share"}: the parking-lot note thresholds, defined once in the pipeline)
  then          the column data; `offset` is in bytes from the end of the header (always a multiple of 4)
Readers (frontend/js/cityfile.js) read every multi-byte value with explicit little-endian DataView calls, never through the platform's typed-array byte order.

Columns (type -> numpy dtype):
  node_id_delta  u32  [nodes]       Centreline INTERSECTION_ID of each intersection with a collision, ascending, delta-coded: id[i] = id[i-1] + delta[i], id[-1] = 0
  node_lon       i32  [nodes]       longitude  * 1e5  (about 1.1 m)
  node_lat       i32  [nodes]       latitude   * 1e5
  node_count     u16  [nodes]       number of collisions assigned to the intersection
  rec_flags      u16  [records]     one per assigned collision, grouped by intersection in node order (first node_count[0] records belong to node 0, ...)
  un_lon         i32  [unassigned]  collisions more than snap_m from any intersection keep their own coordinates
  un_lat         i32  [unassigned]
  un_flags       u16  [unassigned]

Collision flags (u16):
  bits 0-1    severity: 0 fatal, 1 injury, 2 fail to remain, 3 property damage
  bits 2-9    four road-user flags, 2 bits each in the order pedestrian, cyclist, motorcycle, car: 0 false, 1 true, 2 not recorded (tri-state: unknown is never coerced to false)
  bits 10-14  hour of day 0-23; 31 = missing
  bit 15      reserved, 0
"""
import json
import struct

import numpy as np

MAGIC = b"CITY"
VERSION = 1
COORD_SCALE = 1e5
HOUR_MISSING = 31
SEVERITIES = ("fatal", "injury", "ftr", "pd")
USERS = ("ped", "bike", "moto", "auto")
DTYPES = {"u16": "<u2", "i32": "<i4", "u32": "<u4"}
COLUMNS = [("node_id_delta", "u32"), ("node_lon", "i32"), ("node_lat", "i32"), ("node_count", "u16"), ("rec_flags", "u16"),
           ("un_lon", "i32"), ("un_lat", "i32"), ("un_flags", "u16")]


def pack_flags(sev, users, hour):
    """sev: iterable of severity names; users: dict user -> list of True/False/None; hour: iterable of int or None/NaN."""
    sev_i = np.array([SEVERITIES.index(s) for s in sev], dtype=np.uint16)
    out = sev_i.copy()
    for k, u in enumerate(USERS):
        code = np.array([2 if v is None or v != v else (1 if v else 0) for v in users[u]], dtype=np.uint16)
        out |= code << (2 + 2 * k)
    h = np.array([HOUR_MISSING if (x is None or x != x) else int(x) for x in hour], dtype=np.uint16)
    return out | (h << 10)


def unpack_flags(flags):
    """-> (severity index array, {user: code array (0/1/2)}, hour array (31 = missing))."""
    f = np.asarray(flags).astype(np.uint16)
    return f & 3, {u: (f >> (2 + 2 * k)) & 3 for k, u in enumerate(USERS)}, (f >> 10) & 31


def quantize(deg):
    return np.round(np.asarray(deg, dtype=np.float64) * COORD_SCALE).astype(np.int32)


def encode(year, snap_m, node_ids, node_lon, node_lat, node_count, rec_flags, un_lon, un_lat, un_flags, extra_header=None):
    ids = np.asarray(node_ids, dtype=np.int64)
    if len(ids) and (np.diff(ids) <= 0).any():
        raise ValueError("node ids must be strictly ascending")
    arrays = {
        "node_id_delta": np.diff(ids, prepend=0).astype(np.uint32),
        "node_lon": quantize(node_lon), "node_lat": quantize(node_lat),
        "node_count": np.asarray(node_count).astype(np.uint16), "rec_flags": np.asarray(rec_flags).astype(np.uint16),
        "un_lon": quantize(un_lon), "un_lat": quantize(un_lat), "un_flags": np.asarray(un_flags).astype(np.uint16),
    }
    if int(arrays["node_count"].astype(np.int64).sum()) != len(arrays["rec_flags"]):
        raise ValueError("node_count must add up to the number of records")
    cols, body, offset = [], bytearray(), 0
    for name, typ in COLUMNS:
        raw = arrays[name].astype(DTYPES[typ]).tobytes()
        pad = (-len(raw)) % 4
        cols.append({"name": name, "type": typ, "length": int(len(arrays[name])), "offset": offset})
        body += raw + b"\0" * pad
        offset += len(raw) + pad
    header = {"year": int(year), "snap_m": snap_m, "coord_scale": COORD_SCALE,
              "flags": "bits0-1 severity(fatal,injury,ftr,pd); bits2-9 users ped,bike,moto,auto 2 bits each (0 false,1 true,2 not recorded); bits10-14 hour (31 missing)",
              "nodes": int(len(ids)), "records": int(len(arrays["rec_flags"])), "unassigned": int(len(arrays["un_flags"])), "columns": cols}
    header.update(extra_header or {})   # e.g. "lot_rule": the parking-lot flag thresholds, so readers never keep their own copy
    hb = json.dumps(header, separators=(",", ":")).encode()
    hb += b" " * ((-len(hb)) % 4)
    return MAGIC + struct.pack("<HHI", VERSION, 0, len(hb)) + hb + bytes(body)


def decode(buf):
    """-> (header dict, {column name: numpy array}) with node ids restored and coordinates in degrees."""
    if len(buf) < 12 or buf[:4] != MAGIC:
        raise ValueError("not a city file (bad magic marker)")
    version, _reserved, hlen = struct.unpack("<HHI", buf[4:12])
    if version != VERSION:
        raise ValueError(f"unsupported city file format version {version} (this code reads version {VERSION})")
    header = json.loads(buf[12:12 + hlen])
    base = 12 + hlen
    out = {}
    for c in header["columns"]:
        dt = np.dtype(DTYPES[c["type"]])
        if base + c["offset"] + c["length"] * dt.itemsize > len(buf):
            raise ValueError(f"city file is truncated (column {c['name']})")
        out[c["name"]] = np.frombuffer(buf, dtype=dt, count=c["length"], offset=base + c["offset"])
    out["node_id"] = np.cumsum(out["node_id_delta"].astype(np.int64))
    s = header["coord_scale"]
    for k in ("node_lon", "node_lat", "un_lon", "un_lat"):
        out[k + "_deg"] = out[k] / s
    return header, out
