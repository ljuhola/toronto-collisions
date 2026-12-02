"""Fetch and normalize TPS collision records. ALL TPS dtype/flag handling lives here (one place for normalisation).

Conventions (see docs/DATA_NOTES.md):
- OCC_DATE is Toronto-local midnight stored as UTC epoch-ms -> convert via America/Toronto.
- Severity: fatal (FATALITIES>0) > injury > ftr > pd.
- Road-user flags are tri-state: True / False / None (TPS 'N/R' = unknown).
- (0,0) coordinates mean "no location" -> mapped=False.
"""
import json
import time
from pathlib import Path

import pandas as pd
import requests

RAW = Path(__file__).parent / "data" / "raw"
LAYER = ("https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/"
         "Traffic_Collisions_Open_Data/FeatureServer/0")
PAGE = 2000  # service maxRecordCount
USERS = ("ped", "bike", "moto", "auto")
SEVERITIES = ("fatal", "injury", "ftr", "pd")
_FLAG = {"YES": True, "NO": False, "N/R": None}
_USER_COL = {"ped": "PEDESTRIAN", "bike": "BICYCLE", "moto": "MOTORCYCLE", "auto": "AUTOMOBILE"}


def _get(params):
    for attempt in range(4):
        try:
            r = requests.get(f"{LAYER}/query", params=params, timeout=120,
                             headers={"User-Agent": "collision-map-pipeline/0.1"})
            r.raise_for_status()
            j = r.json()
            if "error" in j:
                raise RuntimeError(j["error"])
            return j
        except Exception:  # noqa: BLE001
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def fetch_raw(year, refresh=False):
    """Paginated download of one OCC_YEAR; cached in scripts/data/raw/tps_<year>.json."""
    path = RAW / f"tps_{year}.json"
    if path.exists() and not refresh:
        return json.loads(path.read_text())
    rows, offset = [], 0
    while True:
        j = _get({"where": f"OCC_YEAR='{year}'", "outFields": "*", "returnGeometry": "false",
                  "orderByFields": "OBJECTID", "resultOffset": offset, "resultRecordCount": PAGE, "f": "json"})
        feats = j.get("features", [])
        rows += [f["attributes"] for f in feats]
        offset += len(feats)
        if not feats or not j.get("exceededTransferLimit"):
            break
    RAW.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(rows))
    return rows


def _severity(row):
    if (row["FATALITIES"] or 0) > 0:
        return "fatal"
    if row["INJURY_COLLISIONS"] == "YES":
        return "injury"
    if row["FTR_COLLISIONS"] == "YES":
        return "ftr"
    return "pd"


def normalize(rows):
    """Raw ArcGIS attribute dicts -> tidy DataFrame with proper dtypes."""
    df = pd.DataFrame(rows)
    local = pd.to_datetime(df["OCC_DATE"], unit="ms", utc=True).dt.tz_convert("America/Toronto")
    out = pd.DataFrame({
        "id": df["EVENT_UNIQUE_ID"].astype(str),
        "date": local.dt.strftime("%Y-%m-%d"),
        "hour": pd.to_numeric(df["OCC_HOUR"], errors="coerce").astype("Int64"),
        "dow": ((local.dt.dayofweek + 1) % 7).astype(int),  # JS convention: Sun=0 .. Sat=6
        "sev": df.apply(_severity, axis=1),
        "lat": pd.to_numeric(df["LAT_WGS84"], errors="coerce"),
        "lon": pd.to_numeric(df["LONG_WGS84"], errors="coerce"),
        "hood": df["HOOD_158"].astype(str),
    })
    for key, col in _USER_COL.items():
        unknown = set(df[col].dropna().unique()) - set(_FLAG)
        if unknown:
            raise ValueError(f"unexpected {col} values: {unknown}")
        out[key] = df[col].map(_FLAG).astype(object)
        out.loc[df[col].isna(), key] = None
    out["mapped"] = (out.lat.notna() & out.lon.notna() & (out.lat != 0) & (out.lon != 0))
    return out


def load(year, refresh=False):
    return normalize(fetch_raw(year, refresh))


def unmapped_summary(df):
    """City-wide totals for index.json / footer."""
    un = df[~df["mapped"]]
    by_user = {k: int((un[k] == True).sum()) for k in USERS}  # noqa: E712
    by_user["unknown"] = int(un[list(USERS)].isna().all(axis=1).sum())
    return {
        "total": int(len(df)),
        "unmapped": int(len(un)),
        "unmapped_share": round(len(un) / len(df), 4) if len(df) else 0.0,
        "unmapped_by_sev": {s: int((un.sev == s).sum()) for s in SEVERITIES},
        "unmapped_by_user": by_user,
    }
