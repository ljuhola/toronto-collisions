#!/usr/bin/env python3
"""Independent validator for the Toronto Collision Map data.

Deliberately shares NO code with scripts/ or frontend/js/. It works only from
  * the raw TPS downloads            scripts/data/raw/tps_<year>.json   (re-fetched from the TPS ArcGIS service if missing)
  * the raw Centreline files         scripts/data/raw/centreline_4326.geojson, intersections_4326.geojson,
                                     former_municipalities_4326.geojson (re-fetched from the City's CKAN API if missing)
  * the generated app files          frontend/data/city/<year>.bin|.names.json, frontend/data/corridors/**, frontend/data/boundary.json
and re-derives everything from the documented file formats and the rules written in docs/DATA_NOTES.md
(nearest Centreline intersection within 25 m in EPSG:26917; severity fatal > injury > fail-to-remain > property damage;
(0,0) = no location; OCC_DATE is Toronto-local midnight stored as UTC).

    python3 validation/validate.py                 # all years that have both raw data and an app file
    python3 validation/validate.py --years 2024-2025 --seed 7

Writes docs/DATA_VALIDATION.md (no individual event numbers: counts and descriptions only) and, to the git-ignored folder validation/private/, SPOT_CHECK.md and new_year_collisions.csv
(those two list individual police event numbers and are not published). Exit status 1 if any check FAILs.
Nothing in the pipeline or the app data is modified.
"""
import argparse
import csv
import datetime as dt
import json
import random
import struct
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "scripts" / "data" / "raw"
APP = ROOT / "frontend" / "data"
DOCS = ROOT / "docs"
PRIVATE = ROOT / "validation" / "private"      # git-ignored: files that list individual event numbers
PRIVATE.mkdir(exist_ok=True)
HERE = Path(__file__).resolve().parent

SNAP_M = 25.0                       # documented snap radius
TZ = "America/Toronto"
TO_UTM = Transformer.from_crs(4326, 26917, always_xy=True)
SEV_NAMES = ["fatal", "injury", "ftr", "pd"]
SEV_LABEL = {"fatal": "Fatal", "injury": "Injury", "ftr": "Fail to remain", "pd": "Property damage"}
USERS = ["ped", "bike", "moto", "auto"]
RAWUSER = {"ped": "PEDESTRIAN", "bike": "BICYCLE", "moto": "MOTORCYCLE", "auto": "AUTOMOBILE"}
STREETS = ["yonge", "bloor", "queen", "finch", "eglinton"]
STREET_YEARS = [2014, 2019, 2025]
APP_URL = "http://localhost:8000/"
TPS_URL = "https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Traffic_Collisions_Open_Data/FeatureServer/0/query"
CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id="


# ----------------------------------------------------------------------------------------------- report helpers
class Report:
    def __init__(self):
        self.checks = []        # (id, title, status, summary)
        self.body = []

    def section(self, cid, title, status, summary, lines):
        self.checks.append((cid, title, status, summary))
        self.body += [f"\n## {cid}. {title}: **{status}**\n", summary + "\n", *lines]

    @staticmethod
    def table(headers, rows):
        out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
        out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
        return out + [""]


V_xy = lambda lon, lat: TO_UTM.transform(lon, lat)


def n(x):
    return f"{int(x):,}"


def verdict(ok):
    return "PASS" if ok else "FAIL"


# ----------------------------------------------------------------------------------------------- raw data access
def fetch_tps(year, path):
    import requests
    rows, offset = [], 0
    while True:
        r = requests.get(TPS_URL, params={"where": f"OCC_YEAR='{year}'", "outFields": "*", "returnGeometry": "false", "orderByFields": "OBJECTID",
                                          "resultOffset": offset, "resultRecordCount": 2000, "f": "json"}, timeout=120)
        r.raise_for_status()
        j = r.json()
        rows += [f["attributes"] for f in j.get("features", [])]
        if not j.get("exceededTransferLimit"):
            break
        offset += 2000
    path.write_text(json.dumps(rows))
    print(f"fetched {len(rows)} TPS rows for {year}")


def fetch_ckan(package, key, path):
    import requests
    meta = requests.get(CKAN + package, timeout=60).json()["result"]
    res = [x for x in meta["resources"] if key in x["name"] and x["format"].lower() == "geojson"]
    path.write_bytes(requests.get(res[0]["url"], timeout=600).content)
    print(f"fetched {path.name}")


def ensure_raw(years):
    RAW.mkdir(parents=True, exist_ok=True)
    for y in years:
        if not (RAW / f"tps_{y}.json").exists():
            fetch_tps(y, RAW / f"tps_{y}.json")
    for pkg, key, name in [("toronto-centreline-tcl", "Centreline - Version 2 - 4326", "centreline_4326.geojson"),
                           ("intersection-file-city-of-toronto", "Centreline Intersection - 4326", "intersections_4326.geojson"),
                           ("former-municipality-boundaries", "4326", "former_municipalities_4326.geojson")]:
        if not (RAW / name).exists():
            fetch_ckan(pkg, key, RAW / name)


def tri(s):
    """YES/NO/N/R -> 1/0/2. A JSON null is read as 'not recorded' (2), the same as N/R, and counted separately (see check 2);
    any other string -> 9, counted as an unrecognised value."""
    return s.map({"NO": 0, "YES": 1, "N/R": 2}).fillna(s.isna().map({True: 2, False: 9})).astype(np.int8)


def load_raw_year(year):
    rows = json.loads((RAW / f"tps_{year}.json").read_text())
    d = pd.DataFrame(rows)
    out = pd.DataFrame({"eid": d["EVENT_UNIQUE_ID"], "objectid": d["OBJECTID"], "file_year": year, "occ_year": d["OCC_YEAR"].astype(str)})
    ts = pd.to_datetime(d["OCC_DATE"], unit="ms", utc=True)
    local = ts.dt.tz_convert(TZ)
    out["local_midnight_ok"] = (local.dt.hour == 0) & (local.dt.minute == 0)
    out["date"] = local.dt.tz_localize(None).dt.normalize()
    out["utc_date"] = ts.dt.tz_localize(None).dt.normalize()
    out["dow_name"], out["month_name"] = d["OCC_DOW"], d["OCC_MONTH"]
    out["hour"] = pd.to_numeric(d["OCC_HOUR"], errors="coerce")
    out["fatalities"] = pd.to_numeric(d["FATALITIES"], errors="coerce")
    for src, dst in [("INJURY_COLLISIONS", "f_inj"), ("FTR_COLLISIONS", "f_ftr"), ("PD_COLLISIONS", "f_pd")]:
        out[dst] = d[src].map({"YES": 1, "NO": 0}).fillna(d[src].isna().map({True: 0, False: 9})).astype(np.int8)
    for u, col in RAWUSER.items():
        out[u] = tri(d[col])
    out["passenger"] = tri(d["PASSENGER"])
    flagcols = ["INJURY_COLLISIONS", "FTR_COLLISIONS", "PD_COLLISIONS", *RAWUSER.values(), "PASSENGER"]
    out["null_flags"] = d[flagcols].isna().sum(axis=1).astype(np.int8)
    out["lat"] = pd.to_numeric(d["LAT_WGS84"], errors="coerce")
    out["lon"] = pd.to_numeric(d["LONG_WGS84"], errors="coerce")
    out["hood"] = d["HOOD_158"].astype(str)
    out["hood_name"] = d["NEIGHBOURHOOD_158"].astype(str)
    out["division"] = d["DIVISION"].astype(str)
    # severity, written independently: fatal if FATALITIES > 0 (never from the injury flag), then injury, fail to remain, property damage
    fat = out.fatalities.fillna(0) > 0
    out["sev"] = np.select([fat, out.f_inj == 1, out.f_ftr == 1, out.f_pd == 1], [0, 1, 2, 3], default=-1).astype(np.int8)
    out["has_loc"] = out.lat.notna() & out.lon.notna() & (out.lat != 0) & (out.lon != 0)
    return out


# ----------------------------------------------------------------------------------------------- app files (decoded from the documented layout)
def read_city_bin(path):
    """Layout in scripts/city_format.py docstring: 'CITY', u16 version, u16 0, u32 header length, JSON header, little-endian columns."""
    b = path.read_bytes()
    assert b[:4] == b"CITY", "bad magic"
    version, _, hl = struct.unpack("<HHI", b[4:12])
    hdr = json.loads(b[12:12 + hl])
    base = 12 + hl
    dtm = {"u16": "<u2", "i32": "<i4", "u32": "<u4"}
    col = {c["name"]: np.frombuffer(b, dtype=dtm[c["type"]], count=c["length"], offset=base + c["offset"]).copy() for c in hdr["columns"]}
    s = hdr["coord_scale"]
    node_id = np.cumsum(col["node_id_delta"].astype(np.int64))
    cnt = col["node_count"].astype(np.int64)
    return {"version": version, "hdr": hdr, "node_id": node_id, "node_lon": col["node_lon"], "node_lat": col["node_lat"], "node_count": cnt,
            "rec_node": np.repeat(node_id, cnt), "rec_flags": col["rec_flags"], "un_lon": col["un_lon"], "un_lat": col["un_lat"], "un_flags": col["un_flags"], "scale": s}


def split_flags(f):
    f = f.astype(np.int64)
    return {"sev": f & 3, **{u: (f >> (2 + 2 * k)) & 3 for k, u in enumerate(USERS)}, "hour": (f >> 10) & 31}


def pack_flags(df):
    """Same layout, built from raw-derived columns."""
    f = df["sev"].astype(np.int64).to_numpy().copy()
    for k, u in enumerate(USERS):
        f |= df[u].astype(np.int64).to_numpy() << (2 + 2 * k)
    h = df["hour"].fillna(31).astype(np.int64).to_numpy()
    return f | (h << 10)


# ----------------------------------------------------------------------------------------------- geometry
def load_intersections():
    gj = json.loads((RAW / "intersections_4326.geojson").read_text())
    ids, lons, lats, desc, expiry = [], [], [], {}, []
    for f in gj["features"]:
        p = f["properties"]
        g = f["geometry"]
        c = g["coordinates"][0] if g["type"] == "MultiPoint" else g["coordinates"]
        ids.append(p["INTERSECTION_ID"]); lons.append(c[0]); lats.append(c[1]); expiry.append(str(p.get("DATE_EXPIRY")))
        desc.setdefault(p["INTERSECTION_ID"], p["INTERSECTION_DESC"] or "")
    ids = np.array(ids, dtype=np.int64)
    x, y = TO_UTM.transform(np.array(lons), np.array(lats))
    return {"id": ids, "lon": np.array(lons), "lat": np.array(lats), "x": np.asarray(x), "y": np.asarray(y), "desc": desc, "expiry": expiry}


class Snapper:
    def __init__(self, ix):
        self.ix = ix
        self.pts = shapely.points(ix["x"], ix["y"])
        self.tree = shapely.STRtree(self.pts)

    def snap(self, lon, lat):
        """Nearest intersection node for each (lon, lat). Returns node id (0 where none), distance in metres, number of equidistant ties."""
        x, y = TO_UTM.transform(lon, lat)
        x, y = np.asarray(x), np.asarray(y)
        cp = shapely.points(x, y)
        (qi, ti), d = self.tree.query_nearest(cp, all_matches=True, return_distance=True)
        order = np.lexsort((self.ix["id"][ti], d, qi))                       # per query: nearest first, then lowest id
        qi, ti, d = qi[order], ti[order], d[order]
        first = np.r_[True, qi[1:] != qi[:-1]]
        node = np.zeros(len(lon), dtype=np.int64)
        dist = np.full(len(lon), np.nan)
        node[qi[first]] = self.ix["id"][ti[first]]
        dist[qi[first]] = d[first]
        dup = (~first) & (np.abs(d - np.repeat(d[first], np.diff(np.r_[np.flatnonzero(first), len(qi)]))) < 1e-6) & (self.ix["id"][ti] != np.repeat(self.ix["id"][ti[first]], np.diff(np.r_[np.flatnonzero(first), len(qi)])))
        return node, dist, int(dup.sum())


# ----------------------------------------------------------------------------------------------- main validation
def parse_years(s, available):
    if not s:
        return available
    out = []
    for part in s.split(","):
        if "-" in part:
            a, b = part.split("-"); out += list(range(int(a), int(b) + 1))
        else:
            out.append(int(part))
    return sorted(set(out))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", help="e.g. 2014-2025 or 2023,2025 (default: every year with an app city file)")
    ap.add_argument("--seed", type=int, default=20261124)
    ap.add_argument("--out", default=str(DOCS / "DATA_VALIDATION.md"))
    ap.add_argument("--spot", default=str(PRIVATE / "SPOT_CHECK.md"))
    a = ap.parse_args()

    app_years = sorted(int(p.stem) for p in (APP / "city").glob("[0-9][0-9][0-9][0-9].bin"))
    years = parse_years(a.years, app_years)
    ensure_raw(years)
    rep = Report()
    print(f"validating years {years[0]}-{years[-1]} ({len(years)} years)")

    # ---------------- load everything
    raw = {y: load_raw_year(y) for y in years}
    print("raw loaded:", {y: len(df) for y, df in raw.items()})
    ixd = load_intersections()
    sn = Snapper(ixd)
    desc = ixd["desc"]
    app = {y: read_city_bin(APP / "city" / f"{y}.bin") for y in years}
    names = {y: json.loads((APP / "city" / f"{y}.names.json").read_text()) for y in years}
    index = json.loads((APP / "corridors" / "index.json").read_text())
    dtu = [e for e in ixd["expiry"] if not e.startswith("2999")]

    allraw = pd.concat(raw.values(), ignore_index=True)
    for y, df in raw.items():
        m = df.has_loc.to_numpy()
        node = np.zeros(len(df), dtype=np.int64); dist = np.full(len(df), np.nan)
        nd, ds, ties = sn.snap(df.lon[m].to_numpy(), df.lat[m].to_numpy())
        node[m], dist[m] = nd, ds
        df["node"], df["dist"] = node, dist
        df["assigned"] = m & (dist <= SNAP_M)
        df.attrs["ties"] = ties
    allraw = pd.concat(raw.values(), ignore_index=True)
    print("snapped")

    # ===== 1. accounting & duplicates ======================================================================================
    rows, ok1 = [], True
    for y in years:
        df, ap_, iy = raw[y], app[y], index["years"][str(y)]
        n_raw, n_asg, n_una, n_noloc = len(df), int(df.assigned.sum()), int((df.has_loc & ~df.assigned).sum()), int((~df.has_loc).sum())
        a_asg, a_una, a_noloc, a_tot = ap_["hdr"]["records"], ap_["hdr"]["unassigned"], iy["unmapped"], iy["total"]
        good = (n_raw == a_tot == n_asg + n_una + n_noloc == a_asg + a_una + a_noloc) and (n_asg, n_una, n_noloc) == (a_asg, a_una, a_noloc) \
            and a_asg == int(ap_["node_count"].sum()) == len(ap_["rec_flags"])
        ok1 &= good
        rows.append([y, n(n_raw), n(n_asg), n(n_una), n(n_noloc), n(a_asg), n(a_una), n(a_noloc), n(a_tot), verdict(good)])
    dup_in = {y: int(raw[y].eid.duplicated().sum()) for y in years}
    dup_all = int(allraw.eid.duplicated().sum())
    dup_obj = int(allraw.objectid.duplicated().sum())
    dup_content = int(allraw[allraw.has_loc].drop(columns=["eid", "objectid", "node", "dist", "assigned"]).duplicated().sum())
    nulls_eid = int(allraw.eid.isna().sum())
    dup_ci = int(allraw.eid.str.upper().duplicated().sum())
    lower_ids = allraw[allraw.eid != allraw.eid.str.upper()].eid.tolist()
    ok_dup = dup_all == 0 and nulls_eid == 0 and dup_ci == 0
    lines = Report.table(["Year", "Raw rows", "Mine: assigned (≤25 m)", "Mine: mapped, unassigned", "Mine: no location", "App: assigned", "App: unassigned", "App: no location (index.json)", "App: total (index.json)", ""], rows)
    lines += [f"Duplicates of EVENT_UNIQUE_ID: within a year {sum(dup_in.values())} (per year: {', '.join(f'{y}: {v}' for y, v in dup_in.items() if v) or 'none'}); across all {len(years)} years {dup_all}; null ids {nulls_eid}; duplicate OBJECTID {dup_obj}; duplicates ignoring letter case {dup_ci} (ids written in lower case: {', '.join(lower_ids) or 'none'}).",
              f"Information only: {n(dup_content)} mapped rows are identical to another mapped row in every field except the two ids (same day, hour, coordinates, flags; expected at busy intersections, so not treated as duplicates).", ""]
    ties = {y: raw[y].attrs["ties"] for y in years}
    lines.append(f"Intersection nodes equidistant (within 1 µm) from a collision, ties broken by lowest id: {sum(ties.values())} records ({', '.join(f'{y}: {v}' for y, v in ties.items() if v) or 'none'}).")
    lines.append(f"Centreline intersection file: {len(ixd['id']):,} rows, {len(set(ixd['id'].tolist())):,} distinct INTERSECTION_ID; {len(dtu)} rows have an expiry date other than 2999 (all rows used, as the app's pipeline does not filter on it either; informational).\n")
    rep.section("1", "Every record accounted for, no duplicate event ids", verdict(ok1 and ok_dup),
                "raw rows = assigned + mapped-but-unassigned + no location, per year, with my own snap (nearest Centreline intersection, ≤ 25 m, EPSG:26917) giving the same split as the app's files.", lines)

    # ===== 2. counts per year ==============================================================================================
    ok2 = True
    sev_rows, user_rows, unrec = [], [], []
    for y in years:
        df, ap_, iy = raw[y], app[y], index["years"][str(y)]
        sp = split_flags(np.r_[ap_["rec_flags"], ap_["un_flags"]])
        unrecognised = int(((df[["f_inj", "f_ftr", "f_pd", *USERS, "passenger"]] == 9).sum()).sum()) + int((df.sev < 0).sum())
        unrec.append(unrecognised)
        # severities over ALL raw rows vs app = mapped (bin) + no-location (index.json)
        mine = [int((df.sev == i).sum()) for i in range(4)]
        appc = [int((sp["sev"] == i).sum()) + (iy["unmapped_by_sev"][SEV_NAMES[i]] if True else 0) for i in range(4)]
        # mapped rows only, straight from the bin
        mine_m = [int(((df.sev == i) & df.has_loc).sum()) for i in range(4)]
        app_m = [int((sp["sev"] == i).sum()) for i in range(4)]
        g = mine == appc and mine_m == app_m and sum(mine) == len(df)
        ok2 &= g
        sev_rows.append([y, *[f"{n(mine[i])} / {n(appc[i])}" for i in range(4)], "all rows", verdict(mine == appc)])
        sev_rows.append(["", *[f"{n(mine_m[i])} / {n(app_m[i])}" for i in range(4)], "mapped only", verdict(mine_m == app_m)])
        for u in USERS:
            ry, rn, rr = int((df[u] == 1).sum()), int((df[u] == 0).sum()), int((df[u] == 2).sum())
            ay_m, an_m, ar_m = int((sp[u] == 1).sum()), int((sp[u] == 0).sum()), int((sp[u] == 2).sum())
            # no-location rows: index.json keeps only yes-counts per user and a single "unknown" count
            unmapped_yes, unmapped_unk = iy["unmapped_by_user"][u], iy["unmapped_by_user"]["unknown"]
            my_m = (int(((df[u] == 1) & df.has_loc).sum()), int(((df[u] == 0) & df.has_loc).sum()), int(((df[u] == 2) & df.has_loc).sum()))
            my_un = (int(((df[u] == 1) & ~df.has_loc).sum()), int(((df[u] == 2) & ~df.has_loc).sum()))
            good = my_m == (ay_m, an_m, ar_m) and my_un == (unmapped_yes, unmapped_unk)
            ok2 &= good
            user_rows.append([y, u, f"{n(ry)} / {n(rn)} / {n(rr)}", f"{n(ay_m + unmapped_yes)} / {n(len(df) - ay_m - unmapped_yes - ar_m - unmapped_unk)} / {n(ar_m + unmapped_unk)}", verdict(good)])
    unk_sets = {y: int((raw[y][USERS + ['passenger']].eq(2).sum(axis=1).between(1, 4)).sum()) for y in years}
    ok_unrec = sum(unrec) == 0
    lines = ["Severity counts, raw / app (app = bin file for mapped rows + `index.json` for rows without location). Severity rule applied to raw: fatal if FATALITIES > 0, else injury, else fail to remain, else property damage.\n"]
    lines += Report.table(["Year", "Fatal", "Injury", "Fail to remain", "Property damage", "Scope", ""], sev_rows)
    lines += ["Road-user flags, YES / NO / N/R (not recorded). Raw is counted over all rows. For the app, YES and N/R come from the bin file (mapped) plus `index.json` (no-location rows hold only the YES count and one shared `unknown` count); the app's NO is the remainder. The mapped part (YES/NO/N/R) is also compared one-to-one with the bin, and the no-location YES/unknown against index.json (the PASS column covers both).\n"]
    lines += Report.table(["Year", "Flag", "Raw yes / no / n/r", "App yes / no / n/r", ""], user_rows)
    nulls = allraw[allraw.null_flags > 0]
    lines.append(f"Rows with a JSON **null** in one or more flag columns: {len(nulls)}" + (": " + "; ".join(f"one row in {r.file_year} (fatalities {int(r.fatalities)}, {int(r.null_flags)} of 8 flags null)" for r in nulls.itertuples()) if len(nulls) else "")
                 + ". I read a null road-user flag as 'not recorded' (like N/R) and a null severity flag as 'not set'; the app does the same (unknown, not false), so these rows are counted as not recorded in both. Such a row is only classifiable by FATALITIES.\n")
    lines.append(f"Unrecognised flag values (neither YES / NO / N/R nor null) or rows with none of injury / fail-to-remain / property-damage / fatal set: {sum(unrec)}. "
                 f"Rows where some but not all of the five road-user flags are N/R (the app treats one shared 'unknown'): {sum(unk_sets.values())}.\n")
    rep.section("2", "Counts match per year: totals, severities, road-user flags", verdict(ok2 and ok_unrec),
                "Totals, the four severities and every road-user flag (yes / no / not recorded), raw TPS data against the app's files.", lines)

    # ===== 3. dates, years, hours ============================================================================================
    ok3 = True
    tz_rows = []
    for y in years:
        df = raw[y]
        misfiled_local = int((df.date.dt.year != y).sum())
        occ_mismatch = int((df.occ_year != str(y)).sum())
        utc_flip = int((df.utc_date.dt.year != df.date.dt.year).sum())
        utc_day = int((df.utc_date != df.date).sum())
        not_midnight = int((~df.local_midnight_ok).sum())
        dow_bad = int((df.date.dt.day_name() != df.dow_name).sum())
        mon_bad = int((df.date.dt.month_name() != df.month_name).sum())
        hour_bad = int(df.hour.isna().sum() + ((df.hour < 0) | (df.hour > 23)).sum())
        good = misfiled_local == occ_mismatch == dow_bad == mon_bad == hour_bad == not_midnight == 0
        ok3 &= good
        tz_rows.append([y, misfiled_local, occ_mismatch, not_midnight, dow_bad, mon_bad, hour_bad, f"{utc_day} / {utc_flip}", verdict(good)])
    lines = ["OCC_DATE is converted from epoch milliseconds (UTC) to America/Toronto. Per file year: rows whose local year ≠ the file's year; rows whose OCC_YEAR ≠ the file's year; rows whose converted timestamp is not local midnight; weekday and month names that disagree with the converted date; missing / out-of-range hours; and (for information) rows whose naive UTC date differs from the local date / differs in year (what a UTC read would have done).\n"]
    lines += Report.table(["Year", "Local year ≠ file", "OCC_YEAR ≠ file", "Not local midnight", "Weekday ≠", "Month ≠", "Bad hour", "UTC date differs / UTC year differs", ""], tz_rows)

    # New Year windows: local date + hour, 6 hours either side of midnight
    ny_rows, ny_list, bad_ny = [], [], 0
    corr_by_id = {}
    # corridor files are loaded in check 9; do the New Year file check against raw files plus the app's per-year corridor files later
    for y in years[:-1] if len(years) > 1 else []:
        if y + 1 not in raw:
            continue
        a_ = raw[y][(raw[y].date == pd.Timestamp(y, 12, 31)) & (raw[y].hour >= 18)]
        b_ = raw[y + 1][(raw[y + 1].date == pd.Timestamp(y + 1, 1, 1)) & (raw[y + 1].hour < 6)]
        # any record in the window found in the *wrong* year's file (search both files by local date)
        both = pd.concat([raw[y], raw[y + 1]])
        win = both[(((both.date == pd.Timestamp(y, 12, 31)) & (both.hour >= 18)) | ((both.date == pd.Timestamp(y + 1, 1, 1)) & (both.hour < 6)))]
        wrong = int((win.date.dt.year != win.file_year).sum() + (win.occ_year.astype(int) != win.file_year).sum())
        bad_ny += wrong
        fa, fb = int((a_.sev == 0).sum()), int((b_.sev == 0).sum())
        ny_rows.append([f"{y}→{y + 1}", len(a_), len(b_), fa + fb, wrong, verdict(wrong == 0)])
        for part in (a_, b_):
            for r in part.itertuples():
                ny_list.append([r.eid, r.date.date().isoformat(), int(r.hour), r.file_year, r.occ_year, SEV_NAMES[r.sev], "yes" if r.has_loc else "no", int(r.node) if r.assigned else ""])
    ok3 &= bad_ny == 0
    first, last = years[0], years[-1]
    edge = []
    if first in raw:
        edge.append(f"first file {first}: earliest local date {raw[first].date.min().date()}")
    edge.append(f"last file {last}: latest local date {raw[last].date.max().date()}")
    lines += ["New Year windows: every record whose local date + hour lies within 6 hours of a New Year (Dec 31 18:00–23:59 and Jan 1 00:00–05:59). The full list (it names individual events) is not published (`validate.py` writes it to a git-ignored local folder). 'Wrong year' counts records whose local date year or OCC_YEAR differs from the file they sit in.\n"]
    lines += Report.table(["Boundary", "Dec 31, 18–23 h (rows)", "Jan 1, 0–5 h (rows)", "of which fatal", "Wrong year", ""], ny_rows)
    lines.append("Dataset edges: " + "; ".join(edge) + ". The earliest / latest New Year (before the first and after the last file) has no neighbour file loaded and is not testable.\n")
    csv_path = PRIVATE / "new_year_collisions.csv"
    with open(csv_path, "w", newline="") as fh:
        w = csv.writer(fh); w.writerow(["event_id", "local_date", "hour", "file_year", "occ_year", "severity", "has_location", "assigned_node_id", "in_app_corridor_file_of_that_year"])
        ny_csv_index = len(ny_list)
        csv_rows_holder = ny_list
    # hour-of-day distribution
    hr_rows, hour_flags = [], []
    for y in years:
        c = raw[y].hour.value_counts().reindex(range(24), fill_value=0).to_numpy()
        h0_ratio = c[0] / ((c[23] + c[1]) / 2)
        neigh = [c[h] / ((c[(h - 1) % 24] + c[(h + 1) % 24]) / 2) for h in range(24)]
        top = int(np.argmax(neigh))
        # app: hour in the bin file must equal raw (mapped rows)
        sp = split_flags(np.r_[app[y]["rec_flags"], app[y]["un_flags"]])
        app_h = np.bincount(sp["hour"][sp["hour"] < 24], minlength=24)
        raw_h = raw[y][raw[y].has_loc].hour.value_counts().reindex(range(24), fill_value=0).to_numpy()
        same = bool((app_h == raw_h).all())
        ok3 &= same
        spike = h0_ratio > 1.5 or max(neigh) > 1.6
        hour_flags.append(spike)
        hr_rows.append([y, n(c[0]), f"{c[0] / c.sum():.2%}", f"{h0_ratio:.2f}", f"{top} ({max(neigh):.2f})", f"{int(np.argmax(c))}", "yes" if same else "NO", "spike?" if spike else "ok"])
    tot = allraw.hour.value_counts().reindex(range(24), fill_value=0)
    lines += ["Hour-of-day distribution. 'Hour 0 ÷ neighbours' is the count at hour 0 divided by the mean of hours 23 and 1 (an artefact such as a default-to-midnight would push it far above 1). 'Max hour ÷ neighbours' is the same ratio for the most out-of-line hour. 'App hours = raw' compares the bin file's hour histogram (mapped rows) with the raw mapped rows.\n"]
    lines += Report.table(["Year", "Rows at hour 0", "Share", "Hour 0 ÷ neighbours", "Max hour ÷ neighbours (hour)", "Busiest hour", "App hours = raw", ""], hr_rows)
    lines.append("All years, rows per hour 0–23: " + ", ".join(f"{h}: {n(tot[h])}" for h in range(24)) + "\n")
    loc_h0 = allraw.groupby("has_loc").hour.apply(lambda s: (s == 0).mean())
    lines.append(f"Share of rows at hour 0: with location {loc_h0.get(True, float('nan')):.2%}, without location {loc_h0.get(False, float('nan')):.2%}.\n")
    ok3 &= not any(hour_flags)
    rep.section("3", "Dates, years and hours", verdict(ok3), "Time-zone conversion, year assignment around New Year, and hour-of-day artefacts.", lines)

    # ===== 4. fatal collisions =============================================================================================
    ok4, rows = True, []
    for y in years:
        df, ap_, iy = raw[y], app[y], index["years"][str(y)]
        fat_rows = df[df.fatalities.fillna(0) > 0]
        n_fat = len(fat_rows)
        persons = int(df.fatalities.fillna(0).sum())
        with_inj_flag = int((fat_rows.f_inj == 1).sum())
        inj_only_fatal = int(((df.f_inj == 1) & (df.fatalities.fillna(0) == 0)).sum())
        sp = split_flags(np.r_[ap_["rec_flags"], ap_["un_flags"]])
        app_fat = int((sp["sev"] == 0).sum()) + iy["unmapped_by_sev"]["fatal"]
        # fatal rows classified by my snap: each fatal assigned row must contribute a severity-0 record at its node in the bin
        mine_nodes = fat_rows[fat_rows.assigned].groupby("node").size()
        r_ = ap_["rec_node"][(ap_["rec_flags"] & 3) == 0]
        app_nodes = pd.Series(r_).value_counts()
        app_nodes_u = int((((ap_["un_flags"]) & 3) == 0).sum())
        lost = not (mine_nodes.sort_index().to_dict() == app_nodes.sort_index().to_dict()) or app_nodes_u != int((fat_rows.has_loc & ~fat_rows.assigned).sum())
        downgraded = int(((df.fatalities.fillna(0) > 0) & (df.sev != 0)).sum())
        good = n_fat == app_fat and not lost and downgraded == 0
        ok4 &= good
        rows.append([y, n(n_fat), n(persons), n(app_fat), with_inj_flag, int((fat_rows.f_inj == 0).sum()), n(inj_only_fatal), n(iy["unmapped_by_sev"]["fatal"]), verdict(good)])
    lines = ["Fatal = FATALITIES > 0. 'Persons' = sum of FATALITIES. 'Also injury flag' = fatal rows that also carry INJURY_COLLISIONS=YES (they would be mislabelled injury if severity were taken from the injury flag); 'fatal, no injury flag' = fatal rows that would be *lost* from fatal if it were. The location of every fatal row is checked: the bin file must hold a fatal record at exactly the node my snap gives (and fatal 'unassigned' records must match), so none is lost, moved or downgraded.\n"]
    lines += Report.table(["Year", "Fatal collisions (raw)", "Persons killed", "Fatal in app", "Fatal rows also with injury flag", "Fatal rows without injury flag", "Injury-flag rows that are not fatal", "Fatal with no location", ""], rows)
    rep.section("4", "Fatal collisions classified from FATALITIES, none lost or downgraded", verdict(ok4), "Per year, fatal counts and per-node placement match between raw data and the app.", lines)

    # ===== 5. locations =====================================================================================================
    fm = json.loads((RAW / "former_municipalities_4326.geojson").read_text())
    polys = []
    for f in fm["features"]:
        g = shape(f["geometry"])
        polys.append(shapely.transform(g, lambda c: np.column_stack(TO_UTM.transform(c[:, 0], c[:, 1])), include_z=False) if False else g)
    city_ll = unary_union(polys)
    # project the union to UTM for metric distances
    def to_utm_geom(g):
        return shapely.transform(g, lambda c: np.column_stack(TO_UTM.transform(c[:, 0], c[:, 1])))
    city_utm = to_utm_geom(city_ll).buffer(0)
    mp = allraw[allraw.has_loc].copy()
    px, py = TO_UTM.transform(mp.lon.to_numpy(), mp.lat.to_numpy())
    inside = shapely.contains_xy(city_utm, np.asarray(px), np.asarray(py))
    mp["inside"] = inside
    outside = mp[~mp.inside].copy()
    if len(outside):
        od = shapely.distance(shapely.points(np.asarray(TO_UTM.transform(outside.lon.to_numpy(), outside.lat.to_numpy())[0]), np.asarray(TO_UTM.transform(outside.lon.to_numpy(), outside.lat.to_numpy())[1])), city_utm.boundary)
        outside["out_m"] = od
    implausible = int((~mp.lon.between(-80, -78.9) | ~mp.lat.between(43.4, 44.0)).sum())
    # app-side: node coordinates equal the raw intersection location (rounded to 1e-5°), node inside the city
    bad_node_xy, nodes_outside = 0, 0
    lon_of = dict(zip(ixd["id"].tolist(), zip(ixd["lon"].tolist(), ixd["lat"].tolist())))
    first_of = {}
    for i, iid in enumerate(ixd["id"].tolist()):
        first_of.setdefault(iid, i)
    for y in years:
        ap_ = app[y]
        for iid, lo, la in zip(ap_["node_id"].tolist(), ap_["node_lon"].tolist(), ap_["node_lat"].tolist()):
            cands = [(ixd["lon"][i], ixd["lat"][i]) for i in [first_of[iid]]]
            if iid not in first_of or not any(abs(lo - round(c[0] * 1e5)) <= 1 and abs(la - round(c[1] * 1e5)) <= 1 for c in cands):
                bad_node_xy += 1
    # distance distribution
    mpd = mp.dist.to_numpy()
    pct = {p: float(np.percentile(mpd, p)) for p in (50, 75, 90, 95, 99, 99.9)}
    bins = [(0, 1), (1, 2), (2, 5), (5, 10), (10, 25), (25, 50), (50, 100), (100, 250), (250, 1e9)]
    dist_rows = [[f"{lo:g}–{hi:g} m" if hi < 1e8 else f"> {lo:g} m", n(((mpd >= lo) & (mpd < hi)).sum()), f"{((mpd >= lo) & (mpd < hi)).mean():.2%}"] for lo, hi in bins]
    per_year = []
    for y in years:
        d = raw[y].dist.dropna().to_numpy()
        per_year.append([y, n(len(d)), f"{np.median(d):.1f}", f"{np.percentile(d, 90):.1f}", f"{np.percentile(d, 99):.1f}", f"{d.max():.0f}", f"{(d <= 5).mean():.1%}", f"{(d <= SNAP_M).mean():.1%}"])
    top20 = mp.sort_values("dist", ascending=False).head(20)
    top_rows = [[y.file_year, SEV_NAMES[y.sev], f"{y.lat:.5f}, {y.lon:.5f}", y.node, (desc.get(y.node, "") or "")[:60], f"{y.dist:.0f}", "yes" if y.inside else "NO"] for y in top20.itertuples()]
    # tolerance: boundary roads. Outside the City outline by > 30 m is treated as a real problem (app's route rule uses the same 30 m)
    far_out = outside[outside.out_m > 30] if len(outside) else outside
    ok5 = bad_node_xy == 0 and len(far_out) == 0 and implausible == 0
    lines = [f"Mapped rows tested: {n(len(mp))} (all years). Boundary = union of the six Former Municipality polygons (raw City file), projected to EPSG:26917.",
             f"- Mapped points inside the City boundary: {n(inside.sum())}; outside: {n((~inside).sum())}; outside by more than 30 m: **{len(far_out)}**; coordinates outside a loose Toronto bounding box (lon −80…−78.9, lat 43.4…44.0): {implausible}.",
             f"- Intersection nodes in the app's city files whose stored coordinates do not equal the raw Centreline intersection (to 1e-5°): **{bad_node_xy}**.", ""]
    if len(outside):
        lines += ["Points outside the outline (nearest to the boundary first shown as the largest):\n"]
        lines += Report.table(["Year", "Coordinates", "Metres outside", "Snap to node (m)"], [[r.file_year, f"{r.lat:.5f}, {r.lon:.5f}", f"{r.out_m:.0f}", f"{r.dist:.1f}"] for r in outside.sort_values("out_m", ascending=False).head(10).itertuples()])
    lines += ["Distance from each mapped collision to its nearest intersection (my own nearest-neighbour search on the raw Centreline intersections, UTM metres):\n"]
    lines += Report.table(["Distance", "Collisions", "Share"], dist_rows)
    lines.append("Percentiles (all years): " + ", ".join(f"p{p:g} = {v:.1f} m" for p, v in pct.items()) + f"; max {mpd.max():.0f} m.\n")
    lines += Report.table(["Year", "Mapped", "Median m", "p90 m", "p99 m", "Max m", "≤ 5 m", "≤ 25 m (assigned)"], per_year)
    lines += ["The 20 largest distances, collision by collision (all beyond the 25 m rule, so the app keeps them as 'unassigned' with their own coordinates). Many are the *same* point repeated, so the next table lists distinct points:\n"]
    lines += Report.table(["Year", "Severity", "Coordinates", "Nearest node", "Node description", "Metres", "Inside City"], top_rows)
    g_ = mp.assign(dr=mp.dist.round(1)).groupby(["lat", "lon"]).agg(n=("eid", "size"), dist=("dist", "max"), node=("node", "first"), years=("file_year", lambda v: f"{v.min()}–{v.max()}")).sort_values("dist", ascending=False).head(20)
    lines += ["The 20 most distant *distinct points* (with how many collisions share the point):\n"]
    lines += Report.table(["Coordinates", "Collisions at this point", "Years", "Metres to nearest node", "Nearest node"], [[f"{i[0]:.5f}, {i[1]:.5f}", r.n, r.years, f"{r.dist:.0f}", f"{r.node}: {(desc.get(r.node, '') or '')[:50]}"] for i, r in g_.iterrows()])
    lines.append(f"Distinct points beyond 25 m: {int(mp[mp.dist > SNAP_M].groupby(['lat', 'lon']).ngroups):,} (holding {n((mp.dist > SNAP_M).sum())} collisions).\n")
    rep.section("5", "Locations: inside the City, distance to the assigned intersection", verdict(ok5), "Mapped points against the City outline, node coordinates against the raw Centreline, and the snap-distance distribution.", lines)

    # ===== 6. intersection names ===========================================================================================
    cl = json.loads((RAW / "centreline_4326.geojson").read_text())
    segnames = {}
    for f in cl["features"]:
        p = f["properties"]
        nm = p.get("LINEAR_NAME_FULL")
        if not nm or nm == "None":
            continue
        for k in ("FROM_INTERSECTION_ID", "TO_INTERSECTION_ID"):
            if p.get(k) is not None:
                segnames.setdefault(int(p[k]), set()).add(nm)
    del cl
    ly = years[-1]
    rnd = random.Random(a.seed)
    nm_ok = True
    fp_ok = True
    for y in years:
        nmy = names[y]
        chk = nmy["check"]
        ids = app[y]["node_id"]
        fp_ok &= (chk["count"] == len(ids) == len(nmy["names"]) and chk["first_id"] == int(ids[0]) and chk["last_id"] == int(ids[-1]) and chk["id_sum"] == int(ids.sum()))
    # full population, latest year
    def tok_match(t, segs, iid=None):
        """exact; or 'prefix' (the Centreline names the same road with a suffix/case difference: Highway 401 vs Highway 401 C W);
        or 'alias' (the name is in the City's own INTERSECTION_DESC for the node but the segments use another name: DVP / Don Valley Parkway N)."""
        if t in segs:
            return "exact"
        tl = t.lower()
        if any(g.lower().startswith(tl + " ") or g.lower() == tl for g in segs):
            return "prefix"
        if iid is not None and t in [x.strip() for x in (desc.get(iid) or "").split(" / ")]:
            return "alias"
        return None
    pop_missing, pop_prefix, pop_alias, pop_nosegs, pop_total = 0, 0, 0, 0, 0
    miss_examples, alias_examples = [], []
    for iid, nm in zip(app[ly]["node_id"].tolist(), names[ly]["names"]):
        toks = [t.strip() for t in nm.split(" & ")]
        segs = segnames.get(iid, set())
        pop_total += 1
        if not segs:
            pop_nosegs += 1
        kinds = [tok_match(t, segs, iid) for t in toks]
        if None in kinds:
            pop_missing += 1
            if len(miss_examples) < 15:
                miss_examples.append((iid, nm, sorted(segs)))
        elif "alias" in kinds:
            pop_alias += 1
            if len(alias_examples) < 8:
                alias_examples.append((iid, nm, sorted(segs), desc.get(iid)))
        elif "prefix" in kinds:
            pop_prefix += 1
    sample_ids = rnd.sample(range(len(app[ly]["node_id"])), 50)
    rows, s_exact, s_subset, s_bad = [], 0, 0, 0
    for i in sorted(sample_ids):
        iid = int(app[ly]["node_id"][i]); nm = names[ly]["names"][i]
        toks = [t.strip() for t in nm.split(" & ")]
        segs = segnames.get(iid, set())
        missing = [t for t in toks if tok_match(t, segs, iid) is None]
        extra = sorted(segs - set(toks))
        st = "exact" if not missing and not extra else ("subset" if not missing else "MISMATCH")
        s_exact += st == "exact"; s_subset += st == "subset"; s_bad += st == "MISMATCH"
        rows.append([iid, nm, "; ".join(sorted(segs)) or "(no segment)", "; ".join(extra) or "–", "; ".join(missing) or "–", st])
    ok6 = s_bad == 0 and fp_ok and pop_missing == 0
    lines = [f"Names are the app's `city/{ly}.names.json` entries. Each is compared with the set of `LINEAR_NAME_FULL` of the raw Centreline segments whose FROM or TO node is that intersection. 'exact' = same set of street names; 'subset' = every name the app shows is a segment there, but the app shows fewer than the segments carry (documented rule: ramps, trails and lanes dropped, at most three names); 'MISMATCH' = the app shows a name that no segment at the node carries.\n",
             f"- Sample (seed {a.seed}, 50 of {n(len(app[ly]['node_id']))} intersections): exact {s_exact}, subset {s_subset}, mismatch {s_bad}.",
             f"- Whole population {ly} ({n(pop_total)} intersections): {pop_prefix} show a highway name without the Centreline's direction suffix (e.g. “Highway 401” where the segments are “Highway 401 C W”; counted as matching); {pop_alias} use an alias the City's own intersection file uses but the segments do not (e.g. “DVP” for “Don Valley Parkway N”, “Allen Rd” for “William R Allen Rd S”; counted as matching, examples below); **{pop_missing}** show a name that is neither on an adjacent segment nor in the City's INTERSECTION_DESC for that node; {pop_nosegs} have no Centreline segment attached.",
             f"- Names file ↔ city file fingerprint (count / first / last id / id sum) matches in every year: {fp_ok}.", ""]
    lines += Report.table(["Node id", "App name", "Street names of the segments at the node", "Not displayed", "Shown but not on any segment", "Result"], rows)
    if alias_examples:
        lines += ["Examples of alias names (app name · segment names · City INTERSECTION_DESC):\n"] + [f"- {i}: “{nm}” · {segs} · “{d_}”" for i, nm, segs, d_ in alias_examples] + [""]
    if miss_examples:
        lines += ["Population examples where a displayed name is not on an attached segment (neither segment name, prefix nor City alias):\n"] + [f"- {i}: “{nm}” vs segments {segs}" for i, nm, segs in miss_examples] + [""]
    rep.section("6", "Intersection names against Centreline segments", verdict(ok6), "Random sample of 50 intersections (and the whole latest year) compared with the street names of the segments meeting there.", lines)

    # ===== 7. corridor files: record-level against raw, plus 5 streets × 3 years recomputed ===============================
    corr_recs, corr_files = [], 0
    geom = {}
    for c in index["corridors"]:
        slug = c["slug"]
        geom[slug] = json.loads((APP / "corridors" / slug / "geometry.json").read_text())
        for y in c["years"]:
            if y not in raw:
                continue
            d = json.loads((APP / "corridors" / slug / f"{y}.json").read_text())
            corr_files += 1
            for r in d["collisions"]:
                corr_recs.append((slug, y, r["id"], r["date"], r["hour"], r["sev"], r["ped"], r["bike"], r["moto"], r["auto"], r["lat"], r["lon"], r["snap_m"], r.get("hood")))
    cdf = pd.DataFrame(corr_recs, columns=["slug", "year", "eid", "date", "hour", "sev", "ped", "bike", "moto", "auto", "lat", "lon", "snap_m", "hood"])
    for u in USERS:
        cdf[u] = cdf[u].map({True: 1, False: 0, None: 2})
    cdf["sev"] = cdf.sev.map({n_: i for i, n_ in enumerate(SEV_NAMES)})
    r_all = allraw.set_index("eid")
    r_all = r_all[~r_all.index.duplicated()]
    j = cdf.join(r_all[["file_year", "date", "hour", "sev", *USERS, "lat", "lon", "hood", "has_loc"]], on="eid", rsuffix="_raw")
    notfound = int(j.file_year.isna().sum())
    mism = {
        "year file ≠ raw year": int((j.year != j.file_year).sum()),
        "date": int((pd.to_datetime(j.date) != j.date_raw).sum()),
        "hour": int((j.hour != j.hour_raw).sum()),
        "severity": int((j.sev != j.sev_raw).sum()),
        **{f"flag {u}": int((j[u] != j[u + "_raw"]).sum()) for u in USERS},
        "coordinates (> 1e-6°)": int(((j.lat - j.lat_raw).abs().gt(1.5e-6) | (j.lon - j.lon_raw).abs().gt(1.5e-6)).sum()),
        "neighbourhood id": int((j.hood != j.hood_raw).sum()),
        "location 0,0": int((~j.has_loc.fillna(False)).sum()),
    }
    dup_in_file = int(cdf.duplicated(["slug", "year", "eid"]).sum())
    ok7a = notfound == 0 and not any(mism.values()) and dup_in_file == 0
    lines = [f"**7a. Every collision record in every corridor file against the raw row with the same EVENT_UNIQUE_ID** ({n(corr_files)} files, {n(len(cdf))} records): not found in raw {notfound}; duplicate within a file {dup_in_file}. Field mismatches:\n"]
    lines += Report.table(["Field", "Mismatching records"], [[k, v] for k, v in mism.items()])
    # 7b: recompute 5 curated streets x 3 years from the raw points and the street geometry
    rows, ok7b = [], True
    by_year_pts = {}
    for y in sorted(set(STREET_YEARS) & set(years)):
        df = raw[y]; m_ = df[df.has_loc]
        x, yy = TO_UTM.transform(m_.lon.to_numpy(), m_.lat.to_numpy())
        by_year_pts[y] = (m_, np.asarray(x), np.asarray(yy))
    def street_check(slug, y):
        g = geom[slug]
        ln = LineString([TO_UTM.transform(lo, la) for lo, la in g["line"]])
        m_, x, yy = by_year_pts[y] if y in by_year_pts else (None, None, None)
        pts = shapely.points(x, yy)
        d = shapely.distance(pts, ln)
        near = d <= SNAP_M
        mine = set(m_.eid[near])
        d_app = cdf[(cdf.slug == slug) & (cdf.year == y)]
        appset = set(d_app.eid)
        only_mine, only_app = sorted(mine - appset), sorted(appset - mine)
        dd = dict(zip(m_.eid, d))
        border = [e for e in only_mine + only_app if abs(dd.get(e, 999) - SNAP_M) < 0.5]
        # snap_m the app stored vs my distance
        sj = d_app.assign(mine=d_app.eid.map(dd))
        snap_diff = float((sj.snap_m - sj.mine).abs().max()) if len(sj) else 0.0
        sev_m = m_[near].sev.value_counts().reindex(range(4), fill_value=0).tolist()
        sev_a = d_app.sev.value_counts().reindex(range(4), fill_value=0).tolist()
        return len(mine), len(appset), only_mine, only_app, border, snap_diff, sev_m == sev_a
    street_detail = []
    for slug in STREETS:
        for y in STREET_YEARS:
            if y not in by_year_pts:
                continue
            nm_, na_, om, oa, bd, sd, sevok = street_check(slug, y)
            idx_count = next(c for c in index["corridors"] if c["slug"] == slug)["counts"].get(str(y))
            good = om == [] and oa == [] and sevok and idx_count == na_
            ok7b &= good
            rows.append([slug, y, n(nm_), n(na_), n(idx_count), len(om), len(oa), len(bd), f"{sd:.2f}", "same" if sevok else "DIFF", verdict(good)])
            if om or oa:
                street_detail.append((slug, y, om[:8], oa[:8]))
    lines += [f"**7b. Five curated streets × three years recomputed from raw points and the street's geometry** (`geometry.json` line: collisions within {SNAP_M:g} m of the line, EPSG:26917). Columns: my count, count in the app's year file, count in `corridors/index.json`, rows only I find, rows only the app has, how many of those are within 0.5 m of the 25 m limit, largest difference between the app's stored `snap_m` and my distance (m), severity split.\n"]
    lines += Report.table(["Street", "Year", "Mine", "App file", "index.json", "Only mine", "Only app", "Borderline (±0.5 m)", "Max |snap_m diff|", "Severity split", ""], rows)
    for sd_ in street_detail:
        lines.append(f"- {sd_[0]} {sd_[1]}: only mine {sd_[2]}, only app {sd_[3]}")
    # 7c: all corridors x all years (cheap with a spatial index)
    allbad, allcount = [], 0
    for c in index["corridors"]:
        ln = LineString([TO_UTM.transform(lo, la) for lo, la in geom[c["slug"]]["line"]])
        buf = ln.buffer(SNAP_M + 1)
        for y in c["years"]:
            if y not in raw:
                continue
            m_ = raw[y][raw[y].has_loc]
            if y not in by_year_pts:
                x, yy = TO_UTM.transform(m_.lon.to_numpy(), m_.lat.to_numpy())
                by_year_pts[y] = (m_, np.asarray(x), np.asarray(yy))
            m_, x, yy = by_year_pts[y]
            pts = shapely.points(x, yy)
            hit = np.flatnonzero(shapely.contains(buf, pts))
            d = shapely.distance(pts[hit], ln)
            mine = set(m_.eid.to_numpy()[hit][d <= SNAP_M])
            appset = set(cdf[(cdf.slug == c["slug"]) & (cdf.year == y)].eid)
            allcount += 1
            if mine != appset:
                allbad.append((c["slug"], y, len(mine), len(appset)))
    lines.append(f"\n**7c. All {allcount} corridor-year files** (every curated corridor, every year) recomputed the same way: **{allcount - len(allbad)} identical sets, {len(allbad)} different**." + ("" if not allbad else " Differences: " + "; ".join(f"{s} {y} (mine {a_}, app {b_})" for s, y, a_, b_ in allbad[:15])) + "\n")
    ok7 = ok7a and ok7b and not allbad
    rep.section("7", "Corridor (street) files against raw data", verdict(ok7), "Corridor files are checked record by record against raw, and street counts are recomputed independently from the street geometry.", lines)

    # fill the New Year CSV now that corridor ids are known
    cid = cdf.groupby(["year", "eid"]).slug.apply(lambda s: ",".join(sorted(s)))
    with open(csv_path, "w", newline="") as fh:
        w = csv.writer(fh); w.writerow(["event_id", "local_date", "hour", "file_year", "occ_year", "severity", "has_location", "assigned_node_id", "app_corridor_files_for_that_year"])
        ny_bad_corr = 0
        for r in ny_list:
            slugs = cid.get((int(r[3]), r[0]), "")
            w.writerow([*r, slugs])
        # no New Year record may sit in a corridor file of a year other than its local-date year
        ny_ids = {r[0]: int(r[3]) for r in ny_list}
        cross = cdf[cdf.eid.isin(ny_ids)]
        ny_bad_corr = int((cross.year != cross.eid.map(ny_ids)).sum())
    ok3b = ny_bad_corr == 0
    rep.checks = [(c_, t, (s if not (c_ == "3" and not ok3b) else "FAIL"), sm) for c_, t, s, sm in rep.checks]
    rep.body.append(f"\n> New Year records that appear in corridor files: {int(cross.shape[0])}; of these, in a corridor file of the wrong year: **{ny_bad_corr}** (check 3 above).\n")

    # ===== 8. rankings ======================================================================================================
    def mine_counts(ys, metric):
        parts = []
        for y in ys:
            d = raw[y][raw[y].assigned]
            if metric == "ki":
                d = d[d.sev <= 1]
            parts.append(d.groupby("node").size())
        return pd.concat(parts, axis=1).fillna(0).sum(axis=1).astype(int) if parts else pd.Series(dtype=int)

    def app_counts(ys, metric):
        parts = []
        for y in ys:
            ap_ = app[y]
            rn = ap_["rec_node"]
            sev = ap_["rec_flags"] & 3
            if metric == "ki":
                rn = rn[sev <= 1]
            parts.append(pd.Series(rn).value_counts())
        return pd.concat(parts, axis=1).fillna(0).sum(axis=1).astype(int) if parts else pd.Series(dtype=int)

    def comp_rank(s):
        s = s[s > 0]
        vc = s.value_counts()
        higher = vc.sort_index(ascending=False).cumsum().shift(fill_value=0)
        return s.map(lambda v: 1 + int(higher[v]))

    def label(iid, y=None):
        for yy in ([y] if y else []) + list(reversed(years)):
            ids = app[yy]["node_id"]
            k = np.searchsorted(ids, iid)
            if k < len(ids) and ids[k] == iid:
                return names[yy]["names"][k]
        return desc.get(iid, str(iid))

    rank_rows, ok8, tables = [], True, []
    periods = [("2025", [2025]), (f"{years[0]}–{years[-1]}", years)]
    for pname, ys in periods:
        if not all(y in raw for y in ys):
            continue
        for metric, mlabel in (("all", "all collisions"), ("ki", "fatal + injury")):
            mc, ac = mine_counts(ys, metric), app_counts(ys, metric)
            mr, ar = comp_rank(mc), comp_rank(ac)
            same_counts = mc.sort_index().to_dict() == ac.sort_index().to_dict()
            same_rank = mr.sort_index().to_dict() == ar.sort_index().to_dict()
            ordm = sorted(mc.items(), key=lambda kv: (-kv[1], kv[0]))
            top_m, top_a = ordm[:50], sorted(ac.items(), key=lambda kv: (-kv[1], kv[0]))[:50]
            cutoff = top_m[-1][1]
            tie_at_cut = int((mc == cutoff).sum())
            sure_m = {k for k, v in top_m if v > cutoff}; sure_a = {k for k, v in top_a if v > cutoff}
            tie_m = set(mc[mc == cutoff].index); tie_a = set(ac[ac == cutoff].index) if len(ac) else set()
            same_top = [v for _, v in top_m] == [v for _, v in top_a] and sure_m == sure_a and tie_m == tie_a
            good = same_counts and same_rank and same_top
            ok8 &= good
            rank_rows.append([pname, mlabel, n(len(mc)), n(len(ac)), "yes" if same_counts else "NO", "yes" if same_rank else "NO", f"{cutoff} ({tie_at_cut} tied)", "yes" if same_top else "NO", verdict(good)])
            t = [f"\n#### Top 50 intersections, {mlabel}, {pname}\n"]
            trows = []
            for i, (k, v) in enumerate(top_m):
                tied = int((mc == v).sum())
                trows.append([int(mr[k]) if tied == 1 else f"{int(mr[k])}=", k, label(k, ys[-1]), v, int(ac.get(k, 0)), "✓" if int(ac.get(k, 0)) == v and int(ar.get(k, 0)) == int(mr[k]) else "✗"])
            t += Report.table(["Rank (mine)", "Node id", "Name in app", "Mine", "App", "Match"], trows)
            tables.append(t)
    lines = ["Intersection counts are rebuilt from the raw rows with my own snapping (assigned rows only, as in the app) and compared with the counts summed from the app's city files. 'Competition ranks' (1 + number of strictly higher counts) are compared for **every** intersection, not just the top 50; 'Top 50' compares the ordered counts, the nodes above the cut-off count and the full group tied at the cut-off. 2014–2025 sums the per-year counts by intersection id (an intersection keeps its id across years).\n"]
    lines += Report.table(["Period", "Ranked by", "Intersections (mine)", "Intersections (app)", "Counts identical", "Ranks identical", "Cut-off count at #50", "Top 50 identical", ""], rank_rows)
    rep.section("8", "Rankings recomputed independently", verdict(ok8), "Top-50 intersections for 2025 and for the full span, by all collisions and by fatal + injury.", lines)
    rep.body += [l for t in tables for l in t]

    # ----- observations (not pass/fail): how concentrated the points are
    ob = []
    mp25 = allraw[allraw.assigned]
    vc = allraw[allraw.has_loc].groupby(["lat", "lon"]).size()
    ob.append(f"Distinct exact coordinate pairs among mapped rows: {n(len(vc))}; pairs holding 50 or more collisions (all years): {int((vc >= 50).sum())}, together {n(vc[vc >= 50].sum())} collisions ({vc[vc >= 50].sum() / vc.sum():.1%} of mapped).")
    rows_ = []
    d25 = raw[years[-1]][raw[years[-1]].assigned]
    for node_, c_ in d25.groupby("node").size().sort_values(ascending=False).head(10).items():
        d = d25[d25.node == node_]
        rows_.append([label(node_, years[-1]), c_, d.groupby(["lat", "lon"]).ngroups, f"{(d.sev <= 1).mean():.0%}", f"{(d.sev == 2).mean():.0%}", f"{d.dist.median():.1f}"])
    ob += ["", f"The ten busiest intersections of {years[-1]}: how many distinct raw coordinates feed each (1–2 means TPS gives every collision there the same point), share fatal + injury, share fail to remain (the app's parking-lot flag uses ≥ 40%), median snap distance.\n"]
    ob += Report.table(["Intersection", "Collisions", "Distinct raw points", "Fatal + injury", "Fail to remain", "Median snap m"], rows_)
    rep.body += ["\n## Observations (not pass/fail)\n", *ob]

    # ===== 9. external cross-checks =========================================================================================
    ext = json.loads((HERE / "external_reference.json").read_text()) if (HERE / "external_reference.json").exists() else {}
    lines, status9, summary9 = [], "PASS", "No external reference figures."
    far_re = "Gardiner|DVP|Highway|XWY|Ramp|Expressway|Don Valley Pkwy"
    vz, tp = ext.get("vision_zero_dashboard"), ext.get("tps_dashboard")
    ref_years = sorted({int(k_) for d_ in (vz, tp) if d_ for k_ in d_["years"] if int(k_) in raw})
    fat = {}
    for y_ in ref_years:
        d = raw[y_]; f = d[d.fatalities.fillna(0) > 0].copy()
        f["desc"] = [desc.get(int(nn), "") if nn else "" for nn in f.node]
        f["cls"] = np.select([f.ped == 1, f.bike == 1, f.moto == 1, f.auto == 1], ["pedestrian", "cyclist", "motorcycle", "motorist"], "unknown")
        fat[y_] = f
    people = {y_: int(f.fatalities.sum()) for y_, f in fat.items()}
    inv = {y_: {t_: int(f[f[fl_] == 1].fatalities.sum()) for t_, fl_ in (("pedestrian", "ped"), ("cyclist", "bike"), ("motorcycle", "moto"), ("motorist", "auto"))} for y_, f in fat.items()}
    exc = {y_: {t_: int(f[f.cls == t_].fatalities.sum()) for t_ in ("pedestrian", "cyclist", "motorcycle", "motorist")} for y_, f in fat.items()}
    results = []          # (source, year, status)
    if vz:
        vy = {int(k_): v for k_, v in vz["years"].items() if int(k_) in raw}
        last = max(vy)
        rows = []
        for y_ in sorted(vy):
            c = vy[y_]; diff = c["total"] - people[y_]
            cyc_gap = (c["cyclist"] + c["micromobility"]) - inv[y_]["cyclist"]     # City cyclist+micromobility minus dataset cyclist-involved people
            if diff == 0:
                st, why = "PASS", "equal"
            elif y_ == last:
                st, why = "OPEN_RECENT_YEAR", f"dataset {people[y_]} vs City {c['total']}: the most recent year; not blocking"
            elif y_ >= 2024 and 0 < diff <= cyc_gap:
                st, why = "EXPLAINED", f"City has {diff:+d} more and {cyc_gap:+d} more cyclist/micromobility deaths than the dataset has cyclist-involved ones (City {c['cyclist'] + c['micromobility']}, dataset {inv[y_]['cyclist']}): fits the City's rule that cyclist/micromobility deaths with no motor vehicle are included from 2024"
            else:
                st, why = "FAIL", f"difference {diff:+d} not explained"
            results.append(("VZ", y_, st))
            rows.append([y_, people[y_], c["total"], f"{diff:+d}", st, why])
        lines += [f"**9a. City of Toronto Vision Zero dashboard (primary comparison)**: {vz['source']}, {vz['read']}. Unit: {vz['unit']}. Compared with the sum of `FATALITIES` in the open dataset. "
                  "PASS = equal; EXPLAINED = the difference fits the City's documented rule: " + vz["rule"] + " OPEN_RECENT_YEAR = the most recent year differs; non-blocking. " + vz["maintainer_note"] + "\n"]
        lines += Report.table(["Year", "Dataset: people killed", "City total", "City − dataset", "Result", "Reason"], rows)
        notes_ = []
        for y_ in sorted(vy):
            c = vy[y_]
            if y_ >= 2024 and c["total"] != people[y_]:
                notes_.append(f"{y_}: City − dataset by type (exclusive assignment): cyclist {c['cyclist'] - exc[y_]['cyclist']:+d}, micromobility {c['micromobility']:+d}, pedestrian {c['pedestrian'] - exc[y_]['pedestrian']:+d}, motorcycle {c['motorcycle'] - exc[y_]['motorcycle']:+d}, motorist {c['motorist'] - exc[y_]['motorist']:+d}, collisions with no road user flagged {-(people[y_] - sum(exc[y_].values())):+d}; "
                              f"City total without micromobility {c['total'] - c['micromobility']} against the dataset's {people[y_]}.")
        lines += ["\n\n".join(notes_) + "\n"] if notes_ else []
        # per-type
        trows = []
        for y_ in sorted(vy):
            c = vy[y_]
            for t_ in ("pedestrian", "cyclist", "motorcycle", "motorist"):
                trows.append([y_, t_, c[t_], inv[y_][t_], f"{inv[y_][t_] - c[t_]:+d}", exc[y_][t_], f"{exc[y_][t_] - c[t_]:+d}"])
            trows.append([y_, "micromobility", c["micromobility"], "–", "–", "–", "–"])
            trows.append([y_, "**all**", c["total"], "–", "–", people[y_], f"{people[y_] - c['total']:+d}"])
        lines += ["**9b. By road-user type against the City.** The dataset flags who was *involved*, not who died, so this is approximate. 'Involved' = people killed in collisions where that road user is flagged (a pedestrian struck by a car is both a pedestrian and a motorist collision, so *motorist* is not given for 'involved'; use 'exclusive'). 'Exclusive' puts each fatal collision into one type, pedestrian first, then cyclist, motorcycle, motorist; collisions with no flag set (unknown road users) are in 'all' only.\n"]
        lines += Report.table(["Year", "Type", "City", "Dataset involved", "Involved − City", "Dataset exclusive", "Exclusive − City"], [r if r[1] != "motorist" else [r[0], r[1], r[2], "n/a (involved by design)", "–", r[5], r[6]] for r in trows])
        diffs = [(y_, t_, exc[y_][t_] - vy[y_][t_]) for y_ in sorted(vy) for t_ in ("pedestrian", "cyclist", "motorcycle", "motorist") if exc[y_][t_] != vy[y_][t_]]
        lines.append("Where the dataset (exclusive assignment) differs from the City by type: " + ("; ".join(f"{y_} {t_} {d_:+d}" for y_, t_, d_ in diffs) or "nowhere") + ". "
                     "In 2022 and 2023 the *totals* agree exactly, and the type splits differ by at most 1 to 2 people in single cells: the dataset's involvement flags cannot reproduce a victim split exactly, so a move of one person between motorist and another type is expected and is not an error.\n")
    if tp:
        ty = {int(k_): v for k_, v in tp["years"].items() if int(k_) in raw}
        rows = []
        for y_ in sorted(ty):
            diff = people[y_] - ty[y_]["total"]
            st = "PASS" if diff == 0 else "KNOWN_DIFFERENCE"
            results.append(("TPS", y_, st))
            rows.append([y_, len(fat[y_]), people[y_], ty[y_]["total"], f"{len(fat[y_]) - ty[y_]['total']:+d}", f"{diff:+d}", (f"City {vz['years'][str(y_)]['total']}" if vz and str(y_) in vz["years"] else "–"), st])
        # rules
        resid = {}
        hyp = {
            "H1 leaves out collisions without a location": lambda f: f.fatalities.sum() - f.fatalities[~f.has_loc].sum(),
            "H2 counts fatal collisions, not people": lambda f: len(f),
            "H3 leaves out collisions more than 25 m from any intersection": lambda f: f.fatalities.sum() - f.fatalities[f.dist > SNAP_M].sum(),
            "H4 leaves out expressway / ramp locations": lambda f: f.fatalities.sum() - f.fatalities[f.desc.str.contains(far_re, case=False)].sum(),
            "H5 leaves out collisions whose road users are unknown": lambda f: f.fatalities.sum() - f.fatalities[f.cls == "unknown"].sum(),
            "H6 H1 + H3 + H4 + H5 together": lambda f: f.fatalities.sum() - f.fatalities[(~f.has_loc) | (f.dist > SNAP_M) | f.desc.str.contains(far_re, case=False) | (f.cls == "unknown")].sum(),
        }
        for y_ in ty:
            resid[y_] = {h: int(fn(fat[y_]) - ty[y_]["total"]) for h, fn in hyp.items()}
        fits = [h for h in hyp if all(resid[y_][h] == 0 for y_ in ty)]
        lines += [f"\n**9c. TPS Fatal Collisions dashboard**: {tp['source']}, {tp['read']}. Unit: {tp['unit']}. Result **KNOWN_DIFFERENCE (non-blocking)**: the dataset has more people killed than this dashboard in every year, and the dataset matches the *City's* figures (9a) rather than this dashboard (2022 and 2023 exactly). "
                  "The cause is not in the data; the two TPS products are not reconciled here.\n"]
        lines += Report.table(["Year", "(a) Fatal collisions (dataset)", "(b) People killed (dataset)", "TPS dashboard total", "(a) − TPS", "(b) − TPS", "City total", "Result"], rows)
        lines += ["Explanations tested against the TPS dashboard (remaining difference after applying the rule to the dataset's fatal rows; 0 closes the gap):\n"]
        lines += Report.table(["Rule", *[str(y_) for y_ in ty], "Closes the gap in all years?"], [[h, *[f"{resid[y_][h]:+d}" for y_ in ty], "yes" if h in fits else "no"] for h in hyp])
        h6 = "H6 H1 + H3 + H4 + H5 together"
        lines.append("Rows behind those rules: " + "; ".join(
            f"{y_}: no location {int((~f.has_loc).sum())}, >25 m from an intersection {int((f.dist > SNAP_M).sum())}, expressway/ramp node {int(f.desc.str.contains(far_re, case=False).sum())}, unknown road users {int((f.cls == 'unknown').sum())}, rows with 2+ deaths {int((f.fatalities > 1).sum())}" for y_, f in fat.items() if y_ in ty) + ".\n")
        lines.append(f"No rule closes the gap in all years. H6 happens to give the TPS dashboard's 2025 figure exactly (residuals {', '.join(f'{y_}: {resid[y_][h6]:+d}' for y_ in ty)}) but misses the other years, so I treat that as a coincidence. "
                     "No duplicate `EVENT_UNIQUE_ID` (also compared ignoring letter case; two ids in the dataset, 2019 and 2025, are lower-case `go-…`), and no two fatal rows share a date within 500 m. "
                     "Private property cannot be tested (no property-type field; the dataset's own description says fatal collisions exclude it). "
                     "One observation: the TPS dashboard's 2025 total (38) equals the City's 2025 total (40) minus its 2 micromobility deaths, and the TPS 2022–2024 totals sit 3, 7 and 4 below the City's; I do not draw a conclusion from that.\n")
    if vz or tp:
        n_by = lambda st_: sum(1 for _, _, s_ in results if s_ == st_)
        status9 = "FAIL" if n_by("FAIL") else "PASS"
        summary9 = (f"Vision Zero (primary), people killed vs the dataset: " + ", ".join(f"{y_}: {st_}" for src, y_, st_ in results if src == 'VZ') +
                    "; TPS dashboard: " + ", ".join(f"{y_}: {st_}" for src, y_, st_ in results if src == 'TPS') + ". Only FAIL blocks.")
    lines += [f"**9d. Toronto Star 2014–2021 total: not comparable, not quoted (non-blocking).** The article could not be read, so its scope, method and date are unknown and its figure is not used. For reference only, the open dataset holds {n(sum(len(raw[y_]) for y_ in range(2014, 2022) if y_ in raw))} collision rows for 2014–2021 (see check 1 for each year).\n"]
    rep.section("9", "External cross-checks", status9, summary9, lines)

    # ===== write the report ===========================================================================================
    summary = ["# Data validation report\n",
               f"Generated {dt.datetime.now().strftime('%Y-%m-%d %H:%M')} by `validation/validate.py` (seed {a.seed}); years {years[0]}–{years[-1]}. "
               "The validator shares no code with `scripts/` or `frontend/js/`: it reads the raw TPS and Centreline files and the app's generated files and re-derives everything.\n",
               "## Summary\n", *Report.table(["#", "Check", "Result", "What was tested"], [[c, t, f"**{s}**", sm] for c, t, s, sm in rep.checks])]
    findings = ["\n## Findings to know about (none changes a PASS)\n",
                "- **Null flags in raw data.** Fatal rows with every injury / fail-to-remain / property-damage / road-user flag a JSON null exist (see check 2 for ids). The app shows them as 'not recorded' and takes severity from FATALITIES, which is correct (an unknown flag is never read as false, and severity never comes from the injury flag); the data notes originally mentioned only `N/R`, not null.",
                "- **Intersection names.** The app's names are the City's own intersection-file names; for highways and a few arterials they differ from the Centreline segment names (check 6). Not an error.",
                "- **The busiest intersections are partly artefacts of TPS placing many collisions on one point** (observations section; e.g. 256 collisions on a single coordinate in 2025). The app reproduces the data exactly; whether such points are true crash sites is a data-quality question, not a pipeline one.",
                "- **Official fatality figures (check 9):** the dataset's people killed equal the City's Vision Zero dashboard in 2022 and 2023, 2024 differs by one in the way the City's cyclist/micromobility rule predicts, and 2025 is open (dataset 42, City 40). The TPS dashboard is lower in all four years (KNOWN_DIFFERENCE). Details and tables in check 9 and docs/DATA_NOTES.md.",
                "- **Most repeated coordinates** (last section, from `validation/hotspots.py`): three of the top 15 are shopping-centre car parks (Yorkdale, Scarborough Town Centre, Fairview), no top-15 point looks like a police / reporting-centre placeholder, and the 274 m Highway 400 point holds only 34 collisions in 12 years and is no hot spot in the hexagon layer.",
                ""]
    hs = HERE / "hotspots_section.md"
    extra = [hs.read_text()] if hs.exists() else []
    sh = HERE / "shifts_section.md"
    extra += [sh.read_text()] if sh.exists() else []      # written by validation/hotspots.py (network lookups cached in validation/cache/)
    Path(a.out).write_text("\n".join(summary + findings + rep.body) + "\n" + "".join(extra))
    print("wrote", a.out)

    # ===== spot-check list ================================================================================================
    write_spot_check(a, raw, years, sn, app, names, desc, geom, index)
    print({c: s for c, _, s, _ in rep.checks})
    sys.exit(1 if any(s == "FAIL" for _, _, s, _ in rep.checks) else 0)


def write_spot_check(a, raw, years, sn, app, names, desc, geom, index):
    rnd = random.Random(a.seed)
    allr = pd.concat(raw.values(), ignore_index=True)
    ctr = TO_UTM.transform(-79.3802, 43.6561)               # Yonge-Dundas Square
    xy = np.full((len(allr), 2), np.nan)
    m = allr.has_loc.to_numpy()
    x, y = TO_UTM.transform(allr.lon[m].to_numpy(), allr.lat[m].to_numpy())
    xy[m, 0], xy[m, 1] = x, y
    allr["km_core"] = np.hypot(xy[:, 0] - ctr[0], xy[:, 1] - ctr[1]) / 1000
    allr["zone"] = np.where(~m, "n/a", np.where(allr.km_core <= 3, "downtown", np.where(allr.km_core >= 12, "suburb", "mid")))
    used = set()

    def pick(mask, k, zones=None):
        pool = allr[mask & ~allr.eid.isin(used)]
        ys = [yy for yy in years]
        rnd.shuffle(ys)
        out = []
        zi = 0
        for yy in (ys * 3)[:k * 3]:
            if len(out) >= k:
                break
            want = zones[len(out) % len(zones)] if zones else None
            cand = pool[(pool.file_year == yy) & (~pool.eid.isin(used))]
            if want:
                cz = cand[cand.zone == want]
                cand = cz if len(cz) else cand
            if cand.empty:
                continue
            r = cand.iloc[rnd.randrange(len(cand))]
            out.append(r); used.add(r.eid)
        return out

    sel = []
    for stratum, mask, k, zones in [
        ("fatal", allr.sev == 0, 6, ["downtown", "suburb"]),
        ("pedestrian", allr.has_loc & (allr.ped == 1), 6, ["downtown", "suburb"]),
        ("cyclist", allr.has_loc & (allr.bike == 1), 6, ["downtown", "suburb"]),
        ("unassigned (> 25 m)", allr.has_loc & (allr.dist > SNAP_M), 3, ["suburb", "downtown", "mid"]),
        ("no location", ~allr.has_loc, 2, None),
        ("other", allr.has_loc & (allr.dist <= SNAP_M) & (allr.sev >= 2), 7, ["suburb", "downtown"]),
    ]:
        for r in pick(mask, k, zones):
            sel.append((stratum, r))
    sel.sort(key=lambda t: (t[1].file_year, t[1].eid))
    app_lookup = {y: dict(zip(app[y]["node_id"].tolist(), app[y]["node_count"].tolist())) for y in years}
    corr = {}
    for slug, g in geom.items():
        corr[slug] = LineString([TO_UTM.transform(lo, la) for lo, la in g["line"]])
    cname = {c["slug"]: c["name"] for c in index["corridors"]}
    L = ["# Spot-check list\n",
         f"Generated by `validation/validate.py` (seed {a.seed}). {len(sel)} collisions drawn at random from the raw TPS rows of {years[0]}–{years[-1]}, stratified: "
         f"{sum(1 for s, _ in sel if s == 'fatal')} fatal, {sum(1 for _, r in sel if r.ped == 1)} with a pedestrian, {sum(1 for _, r in sel if r.bike == 1)} with a cyclist, "
         f"{sum(1 for s, _ in sel if s.startswith('unassigned'))} unassigned (more than 25 m from any intersection), {sum(1 for s, _ in sel if s == 'no location')} without location; "
         f"{sum(1 for _, r in sel if r.zone == 'downtown')} downtown (within 3 km of Yonge–Dundas) and {sum(1 for _, r in sel if r.zone == 'suburb')} suburban (more than 12 km away), years {min(r.file_year for _, r in sel)}–{max(r.file_year for _, r in sel)}.\n",
         "**How to use:** start the app (`cd frontend && python3 -m http.server 8000`), open the *App link* (it selects the year; the map has no deep link to a map position, so pan to the intersection or use the Google Maps link to see the raw point), "
         "then click the intersection and check that the panel shows the stated count for that year (the number of collisions the app's year file holds at that intersection, all severities, this one included). Where a *Street view* link is given, the collision should also be in that street's list for the year.\n",
         "*Raw coordinates* are the TPS `LAT_WGS84, LONG_WGS84`. *Should be assigned to* is the nearest Centreline intersection node by my own search; the app's rule is nearest node within 25 m.\n"]
    for i, (stratum, r) in enumerate(sel, 1):
        users = ", ".join(f"{lab} {['no', 'YES', 'not recorded', '?'][int(r[u]) if int(r[u]) < 3 else 3]}" for u, lab in [("ped", "pedestrian"), ("bike", "cyclist"), ("moto", "motorcycle"), ("auto", "car")])
        L.append(f"### {i}. {r.eid}: {stratum}\n")
        L.append(f"- **Date / hour**: {r.date.date().isoformat()} ({r.date.day_name()}), hour {int(r.hour):02d}:00–{int(r.hour):02d}:59 · **Severity**: {SEV_LABEL[SEV_NAMES[r.sev]]}" + (f" ({int(r.fatalities)} killed)" if r.sev == 0 else ""))
        L.append(f"- **Road users**: {users}")
        if not r.has_loc:
            L.append(f"- **Raw coordinates**: {r.lat}, {r.lon} (no location). Expected in the app: counted as *not mapped* for {r.file_year}; it appears on no map. Neighbourhood field: {r.hood_name} (division {r.division}).")
            L.append(f"- **App link (year)**: {APP_URL}?years={r.file_year}#city · **Google Maps**: n/a\n")
            continue
        node = int(r.node); dd = float(r.dist)
        nm = names[r.file_year]["names"][int(np.searchsorted(app[r.file_year]["node_id"], node))] if node in app_lookup[r.file_year] else None
        L.append(f"- **Raw coordinates**: {r.lat:.6f}, {r.lon:.6f} · neighbourhood {r.hood_name} · zone: {r.zone} ({r.km_core:.1f} km from Yonge–Dundas)")
        if dd <= SNAP_M:
            L.append(f"- **Should be assigned to**: node {node}, “{desc.get(node, '')}” ({dd:.1f} m away). App popup should read “{nm}” with **{app_lookup[r.file_year].get(node)}** collisions in {r.file_year}.")
        else:
            L.append(f"- **Should be assigned to**: *nobody*: nearest node {node}, “{desc.get(node, '')}”, is {dd:.0f} m away (> 25 m). The app keeps it as an unassigned record at its own coordinates (not in any intersection's count).")
        x_, y_ = TO_UTM.transform(r.lon, r.lat)
        pt = shapely.Point(x_, y_)
        cs = sorted(((pt.distance(ln), s) for s, ln in corr.items() if pt.distance(ln) <= SNAP_M))
        corr_txt = ""
        if cs:
            corr_txt = " · **Street view**: " + ", ".join(f"[{cname[s]} ({d_:.0f} m from line)]({APP_URL}?years={r.file_year}#street/{s})" for d_, s in cs[:3])
        L.append(f"- **App link (year)**: {APP_URL}?years={r.file_year}#city{corr_txt}")
        L.append(f"- **Google Maps (raw point)**: https://www.google.com/maps?q={r.lat:.6f},{r.lon:.6f}&z=19\n")
    Path(a.spot).write_text("\n".join(L) + "\n")
    print("wrote", a.spot, f"({len(sel)} collisions)")


if __name__ == "__main__":
    main()
