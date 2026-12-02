#!/usr/bin/env python3
"""Where do the mapped collision points of a year sit relative to the City's intersection nodes? (read-only analysis; writes nothing)

  python3 scripts/analyse_node_types.py --year 2025

For each mapped collision: the nearest Intersection File node (EPSG:26917: metric geometry is never in degrees) and how many Centreline segments meet there. Reports the share at nodes where
3+ segments meet, at nodes with 2, at laneway/walkway/trail/access-road-only nodes, at dead ends, and further than MAX_SNAP_M from any node.
The About page's "about 97% in 2025" comes from this (docs/DATA_NOTES.md, "Where the collision points sit").
"""
import argparse
import sys
from collections import Counter, defaultdict
from pathlib import Path

import shapely

sys.path.insert(0, str(Path(__file__).parent))
import centreline as C  # noqa: E402
import intersections as IX  # noqa: E402
import tps  # noqa: E402

NON_STREET = {"Laneway", "Walkway", "Trail", "Access Road", "Busway", "Other", "Pending"}
STREET = {"Major Arterial", "Minor Arterial", "Collector", "Local", "Expressway", "Major Arterial Ramp", "Collector Ramp", "Expressway Ramp", "Other Ramp", "Minor Arterial Ramp"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, default=2025)
    year = ap.parse_args().year
    seg = defaultdict(list)
    for f in C.load_centreline():
        p = f["properties"]
        for n in (p["FROM_INTERSECTION_ID"], p["TO_INTERSECTION_ID"]):
            seg[n].append(p["FEATURE_CODE_DESC"])
    ixs = C.load_intersections()
    m = tps.load(year)
    m = m[m["mapped"]]
    ids = list(ixs)
    pts = shapely.points([ixs[i]["pt"].x for i in ids], [ixs[i]["pt"].y for i in ids])
    x, y = C.TO_UTM.transform(m.lon.values, m.lat.values)
    cp = shapely.points(x, y)
    q, i = shapely.STRtree(pts).query_nearest(cp, all_matches=False)
    d = shapely.distance(cp[q], pts[i])
    by_all, by_street = Counter(), Counter()
    for dist, k in zip(d, i):
        s = seg.get(ids[k], [])
        if dist > IX.MAX_SNAP_M:
            by_all[f"> {IX.MAX_SNAP_M:.0f} m from any node"] += 1; by_street[f"> {IX.MAX_SNAP_M:.0f} m from any node"] += 1
            continue
        if not s:
            by_all["node with no segments"] += 1
        elif all(c in NON_STREET for c in s):
            by_all["laneway/walkway/trail/access-road only"] += 1
        else:
            by_all["3+ segments" if len(s) >= 3 else "2 segments" if len(s) == 2 else "1 segment (dead end)"] += 1
        r = sum(1 for c in s if c in STREET)
        by_street["3+ street segments" if r >= 3 else "2 street segments" if r == 2 else "0-1 street segments"] += 1
    n = len(q)
    print(f"{year}: {n} mapped collisions")
    for title, c in (("by all segments", by_all), ("by street segments only (laneways, walkways, trails not counted)", by_street)):
        print(f"-- {title}")
        for k, v in c.most_common():
            print(f"{v:7d} {100 * v / n:5.1f}%  {k}")
    for r in (5, 10, 25):
        print(f"within {r} m of a node: {100 * (d <= r).sum() / n:.1f}%")


if __name__ == "__main__":
    main()
