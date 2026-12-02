#!/usr/bin/env python3
"""Phase 0 data reconnaissance. Downloads raw data to scripts/data/raw/ and prints a report.

Usage: python3 scripts/recon_tps.py [--year 2025] [--refresh]

Not production code: Phase 1 puts normalization in scripts/tps.py (TPS dtypes and flag encodings are normalised in one place).
"""
import argparse
import json
import sys
import time
from pathlib import Path

import pandas as pd
import requests

RAW = Path(__file__).parent / "data" / "raw"
ARC = "https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services"
TPS = f"{ARC}/Traffic_Collisions_Open_Data/FeatureServer/0"
KSI = f"{ARC}/TOTAL_KSI/FeatureServer/0"
CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id="
UA = {"User-Agent": "collision-map-recon/0.1"}
POC_STREETS = ["Yonge", "Bloor", "Queen"]


def get(url, **params):
    for attempt in range(4):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=120)
            r.raise_for_status()
            j = r.json() if params.get("f") == "json" else r
            if isinstance(j, dict) and "error" in j:
                raise RuntimeError(j["error"])
            return j
        except Exception as e:  # noqa: BLE001
            if attempt == 3:
                raise
            print(f"  retry after {e}", file=sys.stderr)
            time.sleep(2 ** attempt)


def fetch_all(layer, where, out_fields="*", geometry=False):
    """Paginate with resultOffset; stop when exceededTransferLimit is false."""
    rows, offset = [], 0
    while True:
        j = get(f"{layer}/query", where=where, outFields=out_fields, returnGeometry=str(geometry).lower(),
                orderByFields="OBJECTID", resultOffset=offset, resultRecordCount=2000, f="json")
        feats = j.get("features", [])
        rows += [f["attributes"] for f in feats]
        offset += len(feats)
        if not feats or not j.get("exceededTransferLimit"):
            break
    return rows


def section(t):
    print(f"\n{'=' * 8} {t} {'=' * 8}")


def tps_report(year, refresh):
    path = RAW / f"tps_{year}.json"
    if refresh or not path.exists():
        rows = fetch_all(TPS, f"OCC_YEAR='{year}'")
        path.write_text(json.dumps(rows))
    df = pd.DataFrame(json.loads(path.read_text()))
    df["_date"] = pd.to_datetime(df["OCC_DATE"], unit="ms", utc=True)

    section("TPS: fields / dtypes")
    layer = get(TPS, f="json")
    print("service maxRecordCount:", layer["maxRecordCount"])
    for f in layer["fields"]:
        print(f"  {f['name']:20s} {f['type'][13:]:8s} nulls={df[f['name']].isna().sum() if f['name'] in df else '?'}")

    section("TPS: years available (server-side counts)")
    stats = get(f"{TPS}/query", where="1=1", groupByFieldsForStatistics="OCC_YEAR", orderByFields="OCC_YEAR", f="json",
                outStatistics=json.dumps([{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"},
                                          {"statisticType": "max", "onStatisticField": "OCC_DATE", "outStatisticFieldName": "mx"}]))
    for f in stats["features"]:
        a = f["attributes"]
        print(f"  {a['OCC_YEAR']}: {a['n']:>6}  last date {pd.to_datetime(a['mx'], unit='ms').date()}")

    section(f"TPS {year}: counts")
    print("rows:", len(df), " unique EVENT_UNIQUE_ID:", df.EVENT_UNIQUE_ID.nunique())
    print("date range:", df._date.min().date(), "->", df._date.max().date())
    print("rows per month:", df.groupby(df._date.dt.month).size().to_dict())

    section(f"TPS {year}: coordinates")
    lat, lon = df.LAT_WGS84, df.LONG_WGS84
    null = lat.isna() | lon.isna()
    zero = (lat == 0) | (lon == 0)
    outside = ~null & ~zero & ~(lat.between(43.5, 43.95) & lon.between(-79.7, -79.1))
    print(f"null: {null.sum()}  zero: {zero.sum()}  outside Toronto bbox: {outside.sum()}")
    bad = null | zero | outside
    print(f"unusable share: {bad.mean():.2%} ({bad.sum()} rows)")
    print("lat/lon min/max of usable:", lat[~bad].min(), lat[~bad].max(), lon[~bad].min(), lon[~bad].max())
    good = df[~bad]
    coords = good[["LAT_WGS84", "LONG_WGS84"]].round(6).drop_duplicates()
    print("distinct coordinate pairs (usable):", len(coords))
    vc = good.groupby(["LAT_WGS84", "LONG_WGS84"]).size().sort_values(ascending=False)
    print("top-5 busiest points:", vc.head(5).to_dict())
    print("most common unusable-looking values:",
          df[bad][["LAT_WGS84", "LONG_WGS84"]].value_counts(dropna=False).head(5).to_dict())

    section(f"TPS {year}: value encodings")
    for c in ["DIVISION", "INJURY_COLLISIONS", "FTR_COLLISIONS", "PD_COLLISIONS", "AUTOMOBILE", "MOTORCYCLE",
              "PASSENGER", "BICYCLE", "PEDESTRIAN", "FATALITIES", "OCC_DOW", "OCC_MONTH"]:
        print(f"  {c}: {df[c].value_counts(dropna=False).to_dict()}")
    print("  OCC_HOUR:", sorted(df.OCC_HOUR.dropna().unique(), key=lambda x: (len(str(x)), str(x))))
    print("  OCC_YEAR:", df.OCC_YEAR.unique())
    print("  HOOD_158 sample:", df.HOOD_158.value_counts(dropna=False).head(5).to_dict(), "| distinct:", df.HOOD_158.nunique())

    section(f"TPS {year}: severity flags")
    flags = df[["FATALITIES", "INJURY_COLLISIONS", "FTR_COLLISIONS", "PD_COLLISIONS"]].copy()
    flags["FATALITIES"] = (flags.FATALITIES.fillna(0) > 0).map({True: "fatal", False: ""})
    for c in ["INJURY_COLLISIONS", "FTR_COLLISIONS", "PD_COLLISIONS"]:
        flags[c] = (df[c] == "YES").map({True: c.split("_")[0].lower(), False: ""})
    combo = flags.apply(lambda r: "+".join(x for x in r if x) or "(none)", axis=1)
    print("combinations:", combo.value_counts().to_dict())
    print("rows with fatalities>0 but sum of fatalities:", df.FATALITIES.fillna(0).sum())
    print("road-user flags all NO:",
          int((df[["AUTOMOBILE", "MOTORCYCLE", "BICYCLE", "PEDESTRIAN"]] != "YES").all(axis=1).sum()))
    return df


def centreline_report():
    section("Centreline (TCL)")
    pkg = get(CKAN + "toronto-centreline-tcl", f="x")  # f!=json -> response object
    res = next(r for r in pkg.json()["result"]["resources"] if r["name"].endswith("4326.geojson"))
    path = RAW / "centreline_4326.geojson"
    if not path.exists():
        print("downloading", res["url"])
        path.write_bytes(get(res["url"], f="x").content)
    gj = json.loads(path.read_text())
    props = pd.DataFrame([f["properties"] for f in gj["features"]])
    print("features:", len(props), "geom types:", pd.Series([f["geometry"]["type"] for f in gj["features"]]).value_counts().to_dict())
    print("columns:", list(props.columns))
    name_col = next((c for c in props if c.upper() in ("LINEAR_NAME_FULL", "LINEAR_NAME")), None)
    class_col = next((c for c in props if c.upper() == "FEATURE_CODE_DESC"), None)
    print("name col:", name_col, "| class col:", class_col)
    if class_col:
        print("feature classes:", props[class_col].value_counts().to_dict())
    for c in props.columns:
        if c.upper().startswith(("FEATURE_CODE", "JURISDICTION", "ONEWAY", "CENTRELINE_STATUS")):
            print(f"  {c}:", props[c].value_counts(dropna=False).head(15).to_dict())
    for s in POC_STREETS:
        m = props[props[name_col].fillna("").str.upper().str.startswith(s.upper())]
        print(f"\n-- '{s}*' name variants:", m[name_col].value_counts().to_dict())
        main = m[m[name_col].str.upper().str.contains(rf"^{s.upper()} (?:ST|STREET)")]
        print(f"   segments for {s} St*: {len(main)}",
              "| classes:", main[class_col].value_counts().to_dict() if class_col else "")
    return props, name_col, class_col, gj


def intersections_report():
    section("Centreline intersections")
    pkg = get(CKAN + "intersection-file-city-of-toronto", f="x").json()["result"]
    res = next(r for r in pkg["resources"] if r["name"].endswith("4326.geojson"))
    path = RAW / "intersections_4326.geojson"
    if not path.exists():
        path.write_bytes(get(res["url"], f="x").content)
    gj = json.loads(path.read_text())
    props = pd.DataFrame([f["properties"] for f in gj["features"]])
    print("features:", len(props), "columns:", list(props.columns))
    nm = next((c for c in props if "INTERSECTION_DESC" in c.upper()), None)
    print("name col:", nm, "| samples:", props[nm].head(5).tolist() if nm else None)
    if nm:
        print("Yonge/Bloor rows:", props[props[nm].fillna("").str.contains("Yonge") & props[nm].fillna("").str.contains("Bloor")][nm].tolist())
    return gj


def ksi_report(df, year):
    section("KSI join check")
    ksi = pd.DataFrame(fetch_all(KSI, f"DATE >= DATE '{year}-01-01' AND DATE < DATE '{year + 1}-01-01'"))
    print(f"KSI rows (person-level) for {year}:", len(ksi))
    if ksi.empty:
        yrs = get(f"{KSI}/query", where="1=1", outStatistics=json.dumps([{"statisticType": "max", "onStatisticField": "DATE", "outStatisticFieldName": "mx"}]), f="json")
        print("KSI max date:", pd.to_datetime(yrs["features"][0]["attributes"]["mx"], unit="ms"))
        return
    print("KSI has EVENT_UNIQUE_ID column:", "EVENT_UNIQUE_ID" in ksi.columns, "| id-like columns:", [c for c in ksi.columns if "ID" in c.upper() or "NUM" in c.upper() or c == "INDEX_"])
    print("distinct ACCNUM:", ksi.ACCNUM.nunique(), "| ACCNUM sample:", ksi.ACCNUM.head(3).tolist(),
          "| main EVENT_UNIQUE_ID sample:", df.EVENT_UNIQUE_ID.head(3).tolist())
    # Fallback join: local date + hour + rounded coords
    k = ksi.drop_duplicates("ACCNUM").sample(min(100, ksi.ACCNUM.nunique()), random_state=1).copy()

    def key(date_ms, hour, lat, lon):
        d = pd.to_datetime(date_ms, unit="ms", utc=True).dt.tz_convert("America/Toronto").dt.date
        return d.astype(str) + "|" + hour.astype(int).astype(str) + "|" + lat.round(3).astype(str) + "|" + lon.round(3).astype(str)

    k["hour"] = pd.to_numeric(k.TIME, errors="coerce").floordiv(100)
    k = k.dropna(subset=["hour", "LATITUDE", "LONGITUDE"])
    m = df.copy()
    m["hour"] = pd.to_numeric(m.OCC_HOUR, errors="coerce")
    m = m.dropna(subset=["hour", "LAT_WGS84", "LONG_WGS84"])
    k["key"] = key(k.DATE, k.hour, k.LATITUDE, k.LONGITUDE)
    m["key"] = key(m.OCC_DATE, m.hour, m.LAT_WGS84, m.LONG_WGS84)
    mk = m.groupby("key").size()
    hit = k.key.map(mk)
    print(f"sample of {len(k)} KSI events -> matched to main dataset on date+hour+coords(3dp): "
          f"{hit.notna().sum()} ({hit.notna().mean():.0%}); unambiguous (exactly 1 candidate): {(hit == 1).sum()}")
    # date-only diagnostics
    d_only = pd.to_datetime(k.DATE, unit="ms", utc=True).dt.tz_convert("America/Toronto").dt.date
    print("KSI sample dates inside main dataset's date range:", d_only.between(df._date.dt.date.min(), df._date.dt.date.max()).mean())
    print("main fatal/ksi: main rows with FATALITIES>0:", int((df.FATALITIES.fillna(0) > 0).sum()),
          "| KSI ACCLASS counts:", ksi.drop_duplicates("ACCNUM").ACCLASS.value_counts().to_dict())


def tps_report_quiet(year):
    path = RAW / f"tps_{year}.json"
    if not path.exists():
        path.write_text(json.dumps(fetch_all(TPS, f"OCC_YEAR='{year}'")))
    df = pd.DataFrame(json.loads(path.read_text()))
    df["_date"] = pd.to_datetime(df["OCC_DATE"], unit="ms", utc=True)
    return df


def unmapped_by_year():
    section("TPS: (0,0) coordinate share by year")
    s = get(f"{TPS}/query", where="LAT_WGS84=0 OR LONG_WGS84=0", groupByFieldsForStatistics="OCC_YEAR",
            orderByFields="OCC_YEAR", f="json",
            outStatistics=json.dumps([{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"}]))
    for f in s["features"]:
        print(f"  {f['attributes']['OCC_YEAR']}: {f['attributes']['n']}")


def snap_report(df, ix_gj):
    section("TPS: are points on intersection nodes? (EPSG:26917 distances)")
    import numpy as np
    from pyproj import Transformer
    import shapely
    from shapely.strtree import STRtree
    t = Transformer.from_crs(4326, 26917, always_xy=True)
    pts = []
    for f in ix_gj["features"]:
        g = f["geometry"]
        if g["type"] == "Point":
            pts.append(g["coordinates"][:2])
        elif g["type"] == "MultiPoint":
            pts += [c[:2] for c in g["coordinates"]]
    print("intersection points:", len(pts), "geom type:", ix_gj["features"][0]["geometry"]["type"])
    ixy = np.array(t.transform(*zip(*pts))).T
    good = df[(df.LAT_WGS84 != 0) & (df.LONG_WGS84 != 0)]
    cxy = np.array(t.transform(good.LONG_WGS84.values, good.LAT_WGS84.values)).T
    tree = STRtree(shapely.points(ixy))
    qi = tree.query_nearest(shapely.points(cxy), return_distance=True, all_matches=False)
    d = np.empty(len(cxy))
    d[qi[0][0]] = qi[1]
    print("distance to nearest intersection node (m) percentiles 50/90/99/max:",
          [round(float(np.percentile(d, p)), 1) for p in (50, 90, 99, 100)])
    print("share within 5 m / 25 m / 50 m:", [f"{(d <= x).mean():.1%}" for x in (5, 25, 50)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, default=2025)
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args()
    RAW.mkdir(parents=True, exist_ok=True)
    df = tps_report(a.year, a.refresh)
    centreline_report()
    ix = intersections_report()
    snap_report(df, ix)
    unmapped_by_year()
    # KSI ends before the PoC year, so test the join on KSI's latest full year.
    mx = get(f"{KSI}/query", where="1=1", f="json",
             outStatistics=json.dumps([{"statisticType": "max", "onStatisticField": "DATE", "outStatisticFieldName": "mx"}]))
    ky = pd.to_datetime(mx["features"][0]["attributes"]["mx"], unit="ms").year
    print(f"\nKSI latest year: {ky}")
    kdf = df if ky == a.year else tps_report_quiet(ky)
    ksi_report(kdf, ky)


if __name__ == "__main__":
    main()
