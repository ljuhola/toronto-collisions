#!/usr/bin/env python3
"""Build frontend/data/traffic.json: the City's intersection traffic counts, as a weekday estimate of vehicles entering each intersection (for "Relative to traffic").

  python3 scripts/build_traffic.py            # downloads tmc_summary_data.csv once into scripts/data/raw/ (7.6 MB, not committed)
  python3 scripts/build_traffic.py --force    # download again

Source: City of Toronto Open Data, "Traffic Volumes at Intersections for All Modes" (turning movement counts), Open Government Licence - Toronto.
`centreline_id` of a type-2 count IS the Centreline INTERSECTION_ID that the city files use: a join on the id, no coordinate matching.
The estimate, measured on 3,740 fourteen-hour counts and checked against the City's continuous midblock counts:
  8 non-continuous hours (8R, 8S) carry 0.60 of the 14 hours 06:00-20:00;  06:00-20:00 carries 0.84 of a typical weekday (Tue-Thu).
  So weekday entering vehicles = 14-hour count / 0.84 = 8-hour count / 0.60 / 0.84. This is a typical weekday, NOT an annual average.
Counts from 2011 on are kept (a selection starting in 2014 accepts a count up to three years earlier).
Every count is accounted for (nothing is dropped silently): the log says how many were kept and why each of the others was not.
"""
import argparse
import json
import logging
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).parent))
import city_format as F  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "scripts" / "data" / "raw" / "tmc_summary_data.csv"
OUT = ROOT / "frontend" / "data" / "traffic.json"
CITY = ROOT / "frontend" / "data" / "city"
CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=traffic-volumes-at-intersections-for-all-modes"
FIRST_YEAR = 2011
EIGHT_OF_FOURTEEN = 0.60        # 8 hours of counting / the 14-hour window 06:00-20:00
FOURTEEN_OF_WEEKDAY = 0.84      # 06:00-20:00 / a whole weekday
KIND = {"8R": 0, "8S": 0, "14": 1}   # 0 = 8 hours, 1 = 14 hours
log = logging.getLogger("traffic")


def daily_weekday(total_vehicle, kind):
    """Typical-weekday vehicles entering the intersection, from one count."""
    share = FOURTEEN_OF_WEEKDAY if kind == 1 else EIGHT_OF_FOURTEEN * FOURTEEN_OF_WEEKDAY
    return total_vehicle / share


def download(force=False):
    if RAW.exists() and not force:
        return
    res = requests.get(CKAN, timeout=60).json()["result"]["resources"]
    url = next(r["url"] for r in res if r["name"] == "tmc_summary_data.csv")
    RAW.parent.mkdir(parents=True, exist_ok=True)
    RAW.write_bytes(requests.get(url, timeout=300).content)


def city_node_ids():
    """Every intersection that has a mapped collision in any built year (the only ones with a panel)."""
    ids = set()
    for p in sorted(CITY.glob("*.bin")):
        _, cols = F.decode(p.read_bytes())
        ids.update(int(x) for x in cols["node_id"])
    return ids


def build(df, node_ids):
    """summary dataframe -> (counts {intersection id: [[year, weekday 0=Sun, kind, daily]]}, tally of what happened to every row)."""
    tally = Counter()
    tally["rows in the City's file"] = len(df)
    counts = defaultdict(list)
    for r in df.itertuples(index=False):
        if r.centreline_type != 2:
            tally["not at an intersection (midblock counts)"] += 1; continue
        date = pd.to_datetime(r.count_date, errors="coerce")
        if pd.isna(date):
            tally["no usable date"] += 1; continue
        if date.year < FIRST_YEAR:
            tally[f"before {FIRST_YEAR}"] += 1; continue
        kind = KIND.get(str(r.count_duration))
        if kind is None:
            tally["count duration not 8 or 14 hours"] += 1; continue
        if not (r.total_vehicle and r.total_vehicle > 0):
            tally["no vehicles counted"] += 1; continue
        if int(r.centreline_id) not in node_ids:
            tally["intersection has no mapped collision in any year (no panel)"] += 1; continue
        counts[int(r.centreline_id)].append([int(date.year), int((date.dayofweek + 1) % 7), kind, int(round(daily_weekday(r.total_vehicle, kind)))])   # JS weekday: Sun = 0
        tally["kept"] += 1
    for v in counts.values():
        v.sort()
    return dict(sorted(counts.items())), tally


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ap = argparse.ArgumentParser(); ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    download(a.force)
    df = pd.read_csv(RAW, dtype={"count_duration": str})
    counts, tally = build(df, city_node_ids())
    doc = {"v": 1, "source": "City of Toronto Open Data, Traffic Volumes at Intersections for All Modes (turning movement counts)",
           "factors": {"eight_of_fourteen": EIGHT_OF_FOURTEEN, "fourteen_of_weekday": FOURTEEN_OF_WEEKDAY},
           "fields": ["year", "weekday (0 = Sunday)", "hours (0 = 8, 1 = 14)", "typical weekday vehicles entering"],
           "counts": {str(k): v for k, v in counts.items()}}
    OUT.write_text(json.dumps(doc, separators=(",", ":")))
    for k, v in tally.items():
        log.info("%-62s %7d", k, v)
    n = sum(len(v) for v in counts.values())
    assert n == tally["kept"]
    assert sum(v for k, v in tally.items() if k not in ("kept", "rows in the City's file")) + n == tally["rows in the City's file"], "every count is accounted for"
    log.info("%d counts at %d intersections written to %s (%.0f KB)", n, len(counts), OUT.relative_to(ROOT), OUT.stat().st_size / 1024)


if __name__ == "__main__":
    main()
