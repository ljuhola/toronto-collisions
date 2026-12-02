#!/usr/bin/env python3
"""Build frontend/data/corridors/{slug}/geometry.json, {slug}/{year}.json and index.json.

  python3 scripts/build_corridors.py --corridors yonge,bloor,queen --year 2025
  python3 scripts/build_corridors.py --year 2024           # adds ONE year; never touches 2025 files

Layout (adding a year is incremental):
  corridors/{slug}/geometry.json   line, line_m, intersections: stored once, shared by every year
  corridors/{slug}/{year}.json     that year's collisions only
  corridors/index.json             corridors + city-wide per-year totals

Caching (nothing is re-fetched or re-stitched unless --force):
  scripts/data/raw/                downloaded TPS (per year), Centreline, intersections
  scripts/data/cache/geometry/     stitched UTM line per corridor, keyed by a hash of its registry entry
  an existing {year}.json is skipped when it was built from the same geometry hash
"""
import argparse
import hashlib
import json
import logging
import re
import sys
from pathlib import Path

import shapely
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).parent))
import centreline as C  # noqa: E402
import tps  # noqa: E402
from corridors import CORRIDORS  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "data" / "corridors"
GEOMETRY_SCHEMA = 2  # 2: intersections carry an `id`; an older geometry.json is re-stitched (spec hash and year files stay valid)
CACHE = Path(__file__).resolve().parent / "data" / "cache" / "geometry"
MAX_SNAP_M = 25.0  # fixed by project decision; measured to the corridor line, in metres (UTM 17N)
log = logging.getLogger("build")


def _short(token):
    """'Queen St E' -> 'Queen St' (drop trailing direction), for compact labels."""
    return re.sub(r"\s+[NSEW]$", "", token)


def intersection_labels(spec, nodes, ixs):
    own = set(spec["names"])
    short_own = _short(spec["names"][0]).rsplit(" ", 1)[0]  # 'Yonge St' -> 'Yonge'
    out, seen = [], set()
    for nid, m in nodes:
        cross = []
        for t in ixs[nid]["tokens"]:
            if t in own:
                continue
            s = _short(t)
            if s not in cross:
                cross.append(s)
        if not cross:
            continue
        lon, lat = C.TO_WGS.transform(ixs[nid]["pt"].x, ixs[nid]["pt"].y)
        label = f"{short_own} & {' / '.join(cross[:2])}"
        out.append({"name": label, "m": round(m, 1), "lat": round(lat, 6), "lon": round(lon, 6), "_id": nid})
        seen.add(nid)
    return out


def spec_hash(spec):
    """Identity of a corridor's geometry: exact names, extents and bridges (not the display name)."""
    key = {k: spec.get(k) for k in ("names", "from_cross", "to_cross", "bridges")}
    return hashlib.sha1(json.dumps(key, sort_keys=True).encode()).hexdigest()[:12]


def _write(path, doc):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, separators=(",", ":")))


def get_geometry(slug, force, loader):
    """Return {'hash', 'line' (UTM LineString)}; stitch + write geometry.json only when missing/stale/forced.

    `loader()` supplies (features, ixs) lazily so a fully cached run never parses the 93 MB Centreline."""
    spec = CORRIDORS[slug]
    h = spec_hash(spec)
    cache, geo_path = CACHE / f"{slug}.json", OUT / slug / "geometry.json"
    if not force and cache.exists() and geo_path.exists():
        c = json.loads(cache.read_text())
        if c["hash"] == h and json.loads(geo_path.read_text()).get("schema", 1) >= GEOMETRY_SCHEMA:
            return {"hash": h, "line": LineString(c["coords"]), "stitched": False}
    features, ixs = loader()
    line, nodes = C.build_line(spec, features, ixs)
    lon_l, lat_l = C.TO_WGS.transform(*zip(*line.coords))
    c = list(line.coords)
    line_m = [0.0]
    for a, b in zip(c, c[1:]):
        line_m.append(line_m[-1] + ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5)
    doc = {
        "slug": slug, "name": spec["name"], "extent": spec["extent"], "geometry_hash": h, "schema": GEOMETRY_SCHEMA,
        "total_m": round(line.length, 1),
        "line": [[round(a, 6), round(b, 6)] for a, b in zip(lon_l, lat_l)],
        "line_m": [round(v, 1) for v in line_m],
        "intersections": [{"id": i["_id"], **{k: v for k, v in i.items() if k != "_id"}} for i in intersection_labels(spec, nodes, ixs)],
    }
    _write(geo_path, doc)
    _write(cache, {"hash": h, "coords": [list(p) for p in line.coords]})
    log.info("%-14s stitched: %.0f m, %d vertices", slug, line.length, len(c))
    return {"hash": h, "line": line, "stitched": True}


def build_year(slug, geo, df, year):
    line, total_m = geo["line"], geo["line"].length
    mapped = df[df["mapped"]].copy()
    x, y = C.TO_UTM.transform(mapped.lon.values, mapped.lat.values)
    pts = shapely.points(x, y)
    snap = shapely.distance(pts, line)
    near = snap <= MAX_SNAP_M
    m_all = shapely.line_locate_point(line, pts)
    keep = mapped[near].copy()
    keep["m"] = m_all[near].round(1)
    keep["snap_m"] = snap[near].round(1)
    dropped_far = int((~near).sum())
    # Neither count is silent (nothing is dropped silently). Unmapped rows are city-wide (index.json).
    log.info("%-14s %d | length %.0f m | mapped input %d | matched %d | not on corridor %d | max snap %.1f m",
             slug, year, total_m, len(mapped), len(keep), dropped_far, keep.snap_m.max() if len(keep) else 0)
    assert keep.m.between(0, round(total_m, 1)).all()  # m and total_m are both stored rounded to 0.1 m

    def tri(v):
        return None if v is None or v != v else bool(v)

    collisions = [
        {"id": r.id, "date": r.date, "hour": None if r.hour is None or r.hour != r.hour else int(r.hour),
         "dow": int(r.dow), "sev": r.sev, "ped": tri(r.ped), "bike": tri(r.bike), "moto": tri(r.moto),
         "auto": tri(r.auto), "m": float(r.m), "snap_m": float(r.snap_m),
         "lat": round(float(r.lat), 6), "lon": round(float(r.lon), 6), "hood": r.hood}
        for r in keep.sort_values("m").itertuples()
    ]
    doc = {"slug": slug, "year": year, "geometry_hash": geo["hash"], "collisions": collisions,
           "stats": {"source_rows_matched": len(keep), "dropped_far": dropped_far}}
    _write(OUT / slug / f"{year}.json", doc)
    return doc


LINES_TOLERANCE_M = 5.0  # Douglas-Peucker tolerance for the overview lines, in metres (UTM 17N: metric geometry is never in degrees)


def write_lines(slugs):
    """corridors/lines.json: every corridor as one simplified line, for the city map (click a line to open its corridor view).
    Simplified in EPSG:26917 and written in WGS84; the full-resolution geometry stays in {slug}/geometry.json."""
    feats = []
    for s in slugs:
        g = json.loads((OUT / s / "geometry.json").read_text())
        line = LineString([C.TO_UTM.transform(lon, lat) for lon, lat in g["line"]]).simplify(LINES_TOLERANCE_M)
        coords = [[round(v, 5) for v in C.TO_WGS.transform(x, y)] for x, y in line.coords]
        feats.append({"type": "Feature", "properties": {"slug": s, "name": g["name"], "extent": g["extent"]},
                      "geometry": {"type": "LineString", "coordinates": coords}})
    _write(OUT / "lines.json", {"type": "FeatureCollection", "features": feats})
    log.info("lines.json: %d corridors, %d vertices", len(feats), sum(len(f["geometry"]["coordinates"]) for f in feats))


def year_is_current(slug, year, h):
    p = OUT / slug / f"{year}.json"
    if not p.exists():
        return False
    with p.open() as f:
        head = f.read(300)  # geometry_hash sits before the collisions array; avoid parsing the whole file
    return f'"geometry_hash":"{h}"' in head


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--corridors", default=",".join(CORRIDORS))
    ap.add_argument("--year", type=int, default=2025)
    ap.add_argument("--force", action="store_true",
                    help="re-fetch this year's TPS data, re-stitch the selected corridors and rebuild their year files")
    a = ap.parse_args()
    slugs = a.corridors.split(",")
    unknown = [s for s in slugs if s not in CORRIDORS]
    if unknown:
        sys.exit(f"unknown corridors: {unknown}")

    loaded = {}

    def loader():
        if not loaded:
            loaded["v"] = (C.load_centreline(), C.load_intersections())
        return loaded["v"]

    geos = {s: get_geometry(s, a.force, loader) for s in slugs}
    todo = [s for s in slugs if a.force or geos[s]["stitched"] or not year_is_current(s, a.year, geos[s]["hash"])]
    for s in slugs:
        if s not in todo:
            log.info("%-14s %d up to date, skipped (use --force to rebuild)", s, a.year)

    idx_path = OUT / "index.json"
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {"years": {}, "corridors": []}
    if todo or str(a.year) not in idx["years"]:
        df = tps.load(a.year, a.force)
        summ = tps.unmapped_summary(df)
        log.info("TPS %d: %d rows | mapped %d | unmapped %d (%.1f%%) | by sev %s | by user %s",
                 a.year, summ["total"], summ["total"] - summ["unmapped"], summ["unmapped"],
                 100 * summ["unmapped_share"], summ["unmapped_by_sev"], summ["unmapped_by_user"])
        idx["years"][str(a.year)] = summ
        for s in todo:
            build_year(s, geos[s], df, a.year)

    # index lists every corridor that has files on disk, in registry order, with the years available for it
    out = []
    for s, spec in CORRIDORS.items():
        gp = OUT / s / "geometry.json"
        if not gp.exists():
            continue
        years = sorted(int(p.stem) for p in (OUT / s).glob("[0-9][0-9][0-9][0-9].json"))
        counts = {str(y): json.loads((OUT / s / f"{y}.json").read_text())["stats"]["source_rows_matched"] for y in years}  # unfiltered, for the city map's popup
        out.append({"slug": s, "name": spec["name"], "extent": spec["extent"],
                    "total_m": json.loads(gp.read_text())["total_m"], "years": years, "counts": counts})
    idx["corridors"] = out
    idx["years"] = dict(sorted(idx["years"].items()))
    idx_path.write_text(json.dumps(idx, indent=1))
    write_lines([c["slug"] for c in out])


if __name__ == "__main__":
    main()
