#!/usr/bin/env python3
"""Build frontend/data/boundary.json: the outline of the City of Toronto, for the "data ends at the city limits" note
and the route coverage note (a stretch of route outside this outline has no collision data).

  python3 scripts/build_boundary.py

Source: City of Toronto open data, "Former Municipality Boundaries" (Open Government Licence - Toronto). The six former
municipalities tile the City, so their union is the City outline. Union and simplification are done in EPSG:26917 (metric geometry is never in degrees);
the output is WGS84 with 5 decimals (about 1 m).
"""
import json
import logging
import sys
from pathlib import Path

import shapely
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).parent))
import centreline as C  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "data" / "boundary.json"
SIMPLIFY_M = 15.0  # a route this close to the line is not told "outside the city" wrongly more than ~15 m; far below the 25 m snap
log = logging.getLogger("boundary")


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    feats = C._download("former-municipality-boundaries", "4326.geojson", "former_municipalities_4326.geojson")["features"]
    names = sorted(f["properties"].get("AREA_NAME") or f["properties"].get("AREA_DESC") or "?" for f in feats)
    parts = [C.utm(shape(f["geometry"])) for f in feats]
    union = unary_union([p.buffer(0.5) for p in parts]).buffer(-0.5)  # close hairline gaps between neighbours (0.5 m), then undo
    simple = union.simplify(SIMPLIFY_M, preserve_topology=True)
    polys = [simple] if simple.geom_type == "Polygon" else list(simple.geoms)
    polys = [p for p in polys if p.area > 10_000]  # drop slivers under 1 ha
    log.info("former municipalities: %d (%s)", len(feats), ", ".join(names))
    log.info("union area %.1f km2 -> simplified %.1f km2 (%.3f%% change), %d polygon(s), %d vertices",
             union.area / 1e6, sum(p.area for p in polys) / 1e6, 100 * abs(union.area - sum(p.area for p in polys)) / union.area,
             len(polys), sum(len(p.exterior.coords) + sum(len(i.coords) for i in p.interiors) for p in polys))
    wgs = [shapely.transform(p, lambda a: __import__("numpy").column_stack(C.TO_WGS.transform(a[:, 0], a[:, 1]))) for p in polys]
    doc = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": "City of Toronto"},
           "geometry": {"type": "MultiPolygon", "coordinates": [[[[round(x, 5), round(y, 5)] for x, y in ring.coords] for ring in [p.exterior, *p.interiors]] for p in wgs]}}]}
    OUT.write_text(json.dumps(doc, separators=(",", ":")))
    log.info("wrote %s (%d bytes); bounds %s", OUT, OUT.stat().st_size, [round(v, 4) for v in shapely.union_all(wgs).bounds])


if __name__ == "__main__":
    main()
