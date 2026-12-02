"""Load the City Centreline + intersections and build a corridor line from its segments.

All metric work is in EPSG:26917 (metric geometry is never in degrees). Output coordinates are converted back to WGS84.
"""
import heapq
import json
from pathlib import Path

import requests
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, shape
from shapely.ops import linemerge

RAW = Path(__file__).parent / "data" / "raw"
# The City of Toronto's official open-data API (the CKAN behind open.toronto.ca). Verified in docs/DATA_NOTES.md; no third-party mirrors.
CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id="
TO_UTM = Transformer.from_crs(4326, 26917, always_xy=True)
TO_WGS = Transformer.from_crs(26917, 4326, always_xy=True)


def _download(pkg, suffix, fname):
    path = RAW / fname
    if not path.exists():
        res = requests.get(CKAN + pkg, timeout=60).json()["result"]["resources"]
        url = next(r["url"] for r in res if r["name"].endswith(suffix))
        RAW.mkdir(parents=True, exist_ok=True)
        path.write_bytes(requests.get(url, timeout=300).content)
    return json.loads(path.read_text())


def utm(geom):
    return shapely.transform(geom, lambda a: _xy(TO_UTM, a))


def _xy(t, a):
    import numpy as np
    x, y = t.transform(a[:, 0], a[:, 1])
    return np.column_stack([x, y])


def load_centreline():
    return _download("toronto-centreline-tcl", "4326.geojson", "centreline_4326.geojson")["features"]


def load_intersections():
    """INTERSECTION_ID -> {desc, tokens, pt (UTM)}. Multi-elevation duplicates: first wins."""
    out = {}
    for f in _download("intersection-file-city-of-toronto", "4326.geojson", "intersections_4326.geojson")["features"]:
        p = f["properties"]
        iid = p["INTERSECTION_ID"]
        if iid in out:
            continue
        g = shape(f["geometry"])
        pt = g.geoms[0] if g.geom_type == "MultiPoint" else g
        desc = p["INTERSECTION_DESC"] or ""
        out[iid] = {"desc": desc, "tokens": [t.strip() for t in desc.split(" / ")], "pt": utm(pt)}
    return out


def find_intersection(ixs, streets):
    """The one intersection where all `streets` meet. If several nodes qualify (a minor street or ramp also
    meets there), prefer the node whose street set is EXACTLY `streets`; otherwise fail loudly."""
    hits = [i for i, v in ixs.items() if all(s in v["tokens"] for s in streets)]
    if len(hits) > 1:
        exact = [i for i in hits if set(ixs[i]["tokens"]) == set(streets)]
        if len(exact) == 1:
            return exact[0]
    if len(hits) != 1:
        raise ValueError(f"expected exactly 1 intersection for {streets}, got {[(i, ixs[i]['desc']) for i in hits]}")
    return hits[0]


def _edges(features, names):
    """Segments with an exact-name match -> list of (from_id, to_id, UTM LineString)."""
    names = set(names)
    edges = []
    for f in features:
        p = f["properties"]
        if p["LINEAR_NAME_FULL"] not in names:
            continue
        g = shape(f["geometry"])
        merged = linemerge(g) if g.geom_type == "MultiLineString" else g
        if merged.geom_type != "LineString":  # a single block split in pieces: keep all parts
            parts = list(merged.geoms)
        else:
            parts = [merged]
        for part in parts:
            edges.append((p["FROM_INTERSECTION_ID"], p["TO_INTERSECTION_ID"], utm(part)))
    return edges


def _shortest_path(edges, src, dst):
    adj = {}
    for k, (u, v, g) in enumerate(edges):
        adj.setdefault(u, []).append((v, g.length, k))
        adj.setdefault(v, []).append((u, g.length, k))
    dist, prev, heap = {src: 0.0}, {}, [(0.0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == dst:
            break
        if d > dist.get(u, float("inf")):
            continue
        for v, w, k in adj.get(u, []):
            if d + w < dist.get(v, float("inf")):
                dist[v], prev[v] = d + w, (u, k)
                heapq.heappush(heap, (d + w, v))
    if dst not in dist:
        raise ValueError(f"no path between nodes {src} and {dst}; graph has {len(adj)} nodes")
    path, node = [], dst
    while node != src:
        u, k = prev[node]
        path.append((u, node, k))
        node = u
    return path[::-1]


def _bridge_edges(features, ixs, bridge):
    """Extra edges for one declared gap bridge (same idea as the multiplex-gap bridging in the Finnish app).

    The Centreline sometimes names the physical continuation of a street differently for a short stretch
    (e.g. Dufferin St continues as William R Allen Rd between Sheppard and Kennard; Spadina Ave loops
    around Spadina Cres). A bridge lists those EXACT other names, and optionally exact from/to cross streets:
    with them only the shortest path between the two nodes is added, without them every edge of the names is.
    `{"link": [cross_a, cross_b]}` joins two exact intersections with a straight line when the Centreline has no segment between them.
    """
    if "link" in bridge:  # no Centreline segment at all (e.g. a road over a highway): straight link between two nodes
        a, b = (find_intersection(ixs, cross) for cross in bridge["link"])
        return [(a, b, LineString([(ixs[a]["pt"].x, ixs[a]["pt"].y), (ixs[b]["pt"].x, ixs[b]["pt"].y)]))]
    edges = _edges(features, bridge["names"])
    if "from_cross" not in bridge:
        return edges
    src, dst = find_intersection(ixs, bridge["from_cross"]), find_intersection(ixs, bridge["to_cross"])
    return [edges[k] for _, _, k in _shortest_path(edges, src, dst)]


def build_line(spec, features, ixs):
    """Return (UTM LineString, [(node_id, m)]) following the shortest path from -> to."""
    src, dst = find_intersection(ixs, spec["from_cross"]), find_intersection(ixs, spec["to_cross"])
    edges = _edges(features, spec["names"])
    for bridge in spec.get("bridges", []):
        edges += _bridge_edges(features, ixs, bridge)
    path = _shortest_path(edges, src, dst)
    coords, nodes, cum = [], [(src, 0.0)], 0.0
    for u, v, k in path:
        g = edges[k][2]
        c = list(g.coords)
        # Orient by the start node's position; digitization direction is not reliable.
        if u not in ixs:
            raise ValueError(f"node {u} missing from intersections dataset")
        start = ixs[u]["pt"]
        if start.distance(shapely.Point(c[0])) > start.distance(shapely.Point(c[-1])):
            c.reverse()
        coords.extend(c if not coords else c[1:])
        cum += g.length
        nodes.append((v, cum))
    return LineString(coords), nodes
