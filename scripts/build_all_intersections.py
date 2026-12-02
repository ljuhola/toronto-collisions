#!/usr/bin/env python3
"""Build frontend/data/city/intersections.json: every intersection with at least one collision in ANY built year (2014-2025), for the search box.

  python3 scripts/build_all_intersections.py

Reads the committed city files (city/{year}.bin + city/{year}.names.json, node order), so it needs no raw download. The per-year files only hold the
intersections with a collision that year; this one is their union, so the search can find (and open) an intersection that has no collisions in the
selected years. Columns, sorted by Centreline INTERSECTION_ID: ids, names, lon/lat (degrees * 1e5 as integers, straight from the city files, about 1.1 m, like the city files).
Logs how many intersections each year contributes and how many are new (nothing is dropped silently); a name that differs between years keeps the newest year's.
"""
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import city_format as F  # noqa: E402

CITY = Path(__file__).resolve().parent.parent / "frontend" / "data" / "city"
log = logging.getLogger("all-intersections")


def build(city_dir=CITY):
    years = sorted(int(p.stem) for p in city_dir.glob("[0-9][0-9][0-9][0-9].bin"))
    if not years:
        raise SystemExit("no city files found")
    best = {}                                                   # id -> (year, name, lon_i, lat_i): the newest year's name and position
    for y in years:                                             # oldest first, so a later year overwrites
        header, cols = F.decode((city_dir / f"{y}.bin").read_bytes())
        names = json.loads((city_dir / f"{y}.names.json").read_text())["names"]
        ids = cols["node_id"]
        if len(names) != len(ids):
            raise AssertionError(f"{y}: {len(names)} names for {len(ids)} intersections")
        new = 0
        for i, nid in enumerate(ids):
            nid = int(nid)
            new += nid not in best
            best[nid] = (y, names[i], int(cols["node_lon"][i]), int(cols["node_lat"][i]))
        log.info("%d: %d intersections, %d new", y, len(ids), new)
    order = sorted(best)
    out = {"v": 1, "years": [years[0], years[-1]], "n": len(order), "ids": order,
           "names": [best[i][1] for i in order], "lon": [best[i][2] for i in order], "lat": [best[i][3] for i in order]}
    return out


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    data = build()
    path = CITY / "intersections.json"
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    log.info("wrote %s: %d intersections, %d bytes", path, data["n"], path.stat().st_size)
