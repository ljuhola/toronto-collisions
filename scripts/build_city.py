#!/usr/bin/env python3
"""Build frontend/data/city/{year}.bin: the compact city-wide collision file (format: scripts/city_format.py).

  python3 scripts/build_city.py --year 2025          # skipped if both files exist
  python3 scripts/build_city.py --year 2025 --force  # re-fetch TPS and rebuild

Writes city/{year}.bin (every mapped collision) and city/{year}.names.json (display name of each intersection, in the city file's node order).
Collisions further than MAX_SNAP_M from any intersection are kept with their own coordinates (never dropped: no record is lost silently).
The browser computes counts and ranks from the city file; tests/fixtures/intersections_2025_golden.json freezes the values the retired pipeline
table had, and tests/test_city.py / tests/test_nodestats.mjs check against it.
"""
import argparse
import gzip
import json
import logging
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import intersections as IX  # noqa: E402
import centreline as C  # noqa: E402
import city_format as F  # noqa: E402
import tps  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "data" / "city"
log = logging.getLogger("city")


def build(df, ixs, year):
    mapped = df[df["mapped"]]
    near, unassigned_n = IX.assign(df, ixs)
    un = mapped[~mapped.index.isin(near.index)]
    if len(un) != unassigned_n:
        raise AssertionError("unassigned count mismatch")

    def flags(d):
        return F.pack_flags(d.sev, {u: d[u] for u in F.USERS}, d.hour)

    node_ids = np.array(sorted(near["node"].unique()), dtype=np.int64)
    pos = {n: i for i, n in enumerate(node_ids)}
    order = near.assign(ni=near["node"].map(pos)).sort_values("ni", kind="stable")   # records grouped by intersection, input order inside
    counts = np.bincount(order["ni"].to_numpy(), minlength=len(node_ids))
    lonlat = [C.TO_WGS.transform(ixs[n]["pt"].x, ixs[n]["pt"].y) for n in node_ids]
    blob = F.encode(year, IX.MAX_SNAP_M, node_ids, [p[0] for p in lonlat], [p[1] for p in lonlat], counts, flags(order),
                    un["lon"].to_numpy(), un["lat"].to_numpy(), flags(un), extra_header={"lot_rule": IX.LOT_RULE, "nodes_check": IX.nodes_check(node_ids)})
    log.info("%d: %d intersections | %d assigned collisions | %d unassigned (> %.0f m from an intersection, kept with own coordinates)",
             year, len(node_ids), len(order), len(un), IX.MAX_SNAP_M)
    names = {"year": year, "check": IX.nodes_check(node_ids), "names": [IX.display_name(ixs[n]["desc"]) for n in node_ids]}
    return blob, names


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, default=2025)
    ap.add_argument("--force", action="store_true", help="re-fetch this year's TPS data and rebuild the file")
    a = ap.parse_args()
    path, names_path = OUT / f"{a.year}.bin", OUT / f"{a.year}.names.json"
    if path.exists() and names_path.exists() and not a.force:
        log.info("%d up to date, skipped (use --force to rebuild)", a.year)
    else:
        blob, names = build(tps.load(a.year, a.force), C.load_intersections(), a.year)
        OUT.mkdir(parents=True, exist_ok=True)
        path.write_bytes(blob)
        raw = json.dumps(names, separators=(",", ":"), ensure_ascii=False).encode()
        names_path.write_bytes(raw)
        log.info("wrote %s: %.0f KB raw, %.0f KB gzipped", path.relative_to(OUT.parent.parent.parent), len(blob) / 1024, len(gzip.compress(blob, 9)) / 1024)
        log.info("wrote %s: %.0f KB raw, %.0f KB gzipped", names_path.relative_to(OUT.parent.parent.parent), len(raw) / 1024, len(gzip.compress(raw, 9)) / 1024)
    idx_path = OUT.parent / "corridors" / "index.json"
    if idx_path.exists():
        idx = json.loads(idx_path.read_text())
        idx["city"] = sorted(int(p.stem) for p in OUT.glob("[0-9][0-9][0-9][0-9].bin"))
        idx_path.write_text(json.dumps(idx, indent=1))


if __name__ == "__main__":
    main()
