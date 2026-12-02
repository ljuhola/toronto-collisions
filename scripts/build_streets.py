#!/usr/bin/env python3
"""Build frontend/data/streets/: a searchable index of every named street in Toronto and each street's own Centreline line, for the "any street" view.

  python3 scripts/build_streets.py

Output (generated data, City of Toronto Open Government Licence; committed like the rest of frontend/data):
  streets/index.json          [slug, name, shown_km, pieces, class] per street (compact; loaded when the street search is first used)
  streets/lines-<K>.json      the stitched, simplified lines of every street whose name starts with letter K (digits and other characters: "0"); loaded per letter

What a street is: the Centreline's road segments (not trails, laneways, rivers, rail ...) grouped by name WITHOUT the trailing direction ("Bloor St E" + "Bloor St W" = "Bloor St").
400-series highways and the QEW are left out (OPP jurisdiction: not in the collision data). A street is one or more connected PIECES; each piece becomes ONE line:
cycles are broken by dropping the shortest segment, then the longest path through the piece is the line; anything off that path (side branches, the cut segment of a loop) is not on the line
and is counted in `full_km` vs `shown_km`. Pieces shorter than 100 m are dropped (logged). All metric work is in EPSG:26917 (metric geometry is never in degrees); output is WGS84, 5 decimals.
Nothing is dropped silently: every drop is counted in the log.
"""
import heapq
import json
import logging
import re
import sys
from collections import defaultdict
from pathlib import Path

from shapely.geometry import LineString, shape
from shapely.ops import linemerge

sys.path.insert(0, str(Path(__file__).parent))
import centreline as C  # noqa: E402
import pieces_gaps as G  # noqa: E402
from corridors import CORRIDORS  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "frontend" / "data" / "streets"
MIN_PIECE_M = 100.0       # pieces (and streets) shorter than this are not offered (decision 2026-11-25)
SIMPLIFY_M = 5.0          # Douglas-Peucker tolerance in metres (UTM 17N)
ROAD_CLASSES = {          # Centreline FEATURE_CODE_DESC kept, with a rank (lower = bigger road) used to order search results
    "Expressway": 0, "Expressway Ramp": 0, "Major Arterial": 1, "Major Arterial Ramp": 1, "Minor Arterial": 2, "Collector": 3, "Collector Ramp": 3,
    "Local": 4, "Access Road": 4, "Busway": 4, "Other Ramp": 4, "Other": 4,
    "Pending": 4,         # segments whose class is not assigned yet: they are real road segments (Morningside Ave, Front St E and Bayview Ave have some; found by the cross-check against the main streets)
}
# A "Walkway" segment named like a road (a pedestrian link that carries the road's name, e.g. on Bayview Ave) belongs to that street, but a walkway on its own is not a street.
ATTACH_ONLY = {"Walkway": 5}
DIRECTIONS = {"E", "W", "N", "S"}
# 400-series highways and the QEW are OPP roads: not in the TPS data. Centreline names look like "Highway 401", "401 C W 401 X W", "QEW ...", "Queen Elizabeth Way".
OPP_NAME = re.compile(r"^(highway|hwy)\s*4\d\d\b|^4\d\d\b|^q\.?e\.?w\b|queen elizabeth way", re.I)
# The Gardiner and the Don Valley Parkway are elevated / expressway roads: on a route they are no-data stretches (frontend/js/coverage.js), so a street view of them would be an empty chart: not offered.
# Centreline names: "F G Gardiner Xy", "F G Gardiner C" (collectors), "... Gardiner Xy Ramp", "Don Valley Parkway".
ELEVATED_NAME = re.compile(r"gardiner( [nsew])? (expressway|expy|xy|c|ramp)\b|don valley (parkway|pkwy)\b", re.I)
# Streets NOT offered as any-street results because the main street of the same name is the right view. Lake Shore Blvd: where Lake Shore Blvd W splits into two
# carriageways about 135 m apart between Net Dr and British Columbia Rd (the Gardiner interchange), the longest-path line follows the one that bypasses
# Lake Shore & Jameson Ave and Lake Shore & Dunn Ave, so it counts 15% fewer collisions than the main street (1,565 vs 1,838 in 2025). Searches find the main street.
SEND_TO_MAIN = {"Lake Shore Blvd"}
log = logging.getLogger("streets")


def is_opp(name):
    return bool(OPP_NAME.search(name or ""))


def base_name(name):
    """'Bloor St E' -> 'Bloor St' (the trailing direction is dropped; one-word names are kept)."""
    t = name.strip().split()
    if len(t) > 1 and t[-1].upper() in DIRECTIONS:
        t = t[:-1]
    return " ".join(t)


def take_slug(base, taken):
    """A unique slug: `base`, else base-2, base-3 ... `taken` starts with the main streets' slugs (#street/<slug> opens a main street first, so an any-street slug
    equal to one would be unreachable: it gets the suffix instead). Today no slug clashes; this keeps it that way after a data refresh."""
    slug, k = base, 2
    while slug in taken:
        slug = f"{base}-{k}"; k += 1
    taken.add(slug)
    return slug


def slugify(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "street"


def chunk_key(name):
    """Which lines file a street is in: its first letter A-Z, everything else "0". The browser (streetsdata.js) uses the same rule."""
    c = name.strip()[:1].upper()
    return c if "A" <= c <= "Z" else "0"


class DSU:
    def __init__(self):
        self.p = {}

    def find(self, x):
        while self.p.setdefault(x, x) != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        self.p[self.find(a)] = self.find(b)


def components(edges):
    """edges: [(u, v, LineString)] -> list of edge-index lists, one per connected piece."""
    d = DSU()
    for u, v, _ in edges:
        d.union(u, v)
    groups = defaultdict(list)
    for k, (u, _, _) in enumerate(edges):
        groups[d.find(u)].append(k)
    return list(groups.values())


def max_spanning_edges(edges, idx):
    """Kruskal on LONG edges first: the edges left out are the shortest ones of each cycle (a crescent or loop becomes a path)."""
    d, keep = DSU(), []
    for k in sorted(idx, key=lambda k: -edges[k][2].length):
        u, v, _ = edges[k]
        if d.find(u) != d.find(v):
            d.union(u, v)
            keep.append(k)
    return keep


def _far(adj, src):
    """Dijkstra on a tree: (node farthest from src, {node: (dist, prev_node, edge_index)})."""
    dist, prev, heap = {src: 0.0}, {}, [(0.0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        for v, w, k in adj[u]:
            if d + w < dist.get(v, float("inf")):
                dist[v], prev[v] = d + w, (u, k)
                heapq.heappush(heap, (d + w, v))
    far = max(dist, key=dist.get)
    return far, dist, prev


def longest_path(edges, tree):
    """The longest path through a tree (two sweeps): [(u, v, edge_index)] from one end to the other."""
    adj = defaultdict(list)
    for k in tree:
        u, v, g = edges[k]
        adj[u].append((v, g.length, k)); adj[v].append((u, g.length, k))
    a, _, _ = _far(adj, edges[tree[0]][0])
    b, dist, prev = _far(adj, a)
    path, node = [], b
    while node != a:
        u, k = prev[node]
        path.append((u, node, k)); node = u
    return path[::-1]


def stitch(edges, path):
    """One UTM coordinate list along the path. Digitisation direction of a segment is not reliable: orient each segment by which of its ends is nearer the next one."""
    parts = [list(edges[k][2].coords) for _, _, k in path]
    if len(parts) == 1:
        return parts[0]
    def d(a, b):
        return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
    for i, c in enumerate(parts):
        if i + 1 < len(parts):
            nxt = parts[i + 1]
            if min(d(c[0], nxt[0]), d(c[0], nxt[-1])) < min(d(c[-1], nxt[0]), d(c[-1], nxt[-1])):
                c.reverse()                                           # its START was the end nearer the next segment: flip so the END joins it
        else:
            prev = parts[i - 1]
            if d(c[-1], prev[-1]) < d(c[0], prev[-1]):
                c.reverse()                                           # the last segment must START at the previous one's end
    coords = list(parts[0])
    for c in parts[1:]:
        coords.extend(c[1:] if d(coords[-1], c[0]) < 1e-6 else c)
    return coords


def build_pieces(edges):
    """One street's edges -> pieces [{coords (UTM), shown_m, full_m, ends (node ids)}], longest first, with pieces under MIN_PIECE_M counted in `dropped`."""
    pieces, dropped = [], []
    for idx in components(edges):
        full = sum(edges[k][2].length for k in idx)
        tree = max_spanning_edges(edges, idx)
        path = longest_path(edges, tree) if len(tree) else []
        if not path:
            continue
        coords = stitch(edges, path)
        shown = sum(edges[k][2].length for _, _, k in path)
        piece = {"coords": coords, "shown_m": shown, "full_m": full, "ends": (path[0][0], path[-1][1])}
        (pieces if shown >= MIN_PIECE_M else dropped).append(piece)
    pieces.sort(key=lambda p: -p["shown_m"])
    return pieces, dropped


def end_label(node, ixs, base):
    """What a piece's end touches: the cross street(s) of the intersection, or "dead end"."""
    own = re.sub(r"\s+[NSEW]$", "", base).lower()
    toks = [t for t in ixs.get(node, {}).get("tokens", []) if re.sub(r"\s+[NSEW]$", "", t).lower() != own]
    return " / ".join(re.sub(r"\s+[NSEW]$", "", t) for t in toks[:2]) if toks else "dead end"


def collect(features):
    """Centreline features -> ({base name: [(from node, to node, UTM LineString)]}, {base name: best road class}, stats). One place, used by main() and scripts/analyse_pieces.py."""
    by, stats = defaultdict(list), defaultdict(int)
    best_class, walkways = {}, []
    for f in features:
        p = f["properties"]
        cls = p["FEATURE_CODE_DESC"]
        if cls not in ROAD_CLASSES and cls not in ATTACH_ONLY:
            stats["segments not a road class (trail, laneway, river, rail, ...)"] += 1
            continue
        name = (p["LINEAR_NAME_FULL"] or "").strip()
        if not name:
            stats["road segments without a name"] += 1
            continue
        if is_opp(name):
            stats["road segments of 400-series / QEW names (OPP)"] += 1
            continue
        if ELEVATED_NAME.search(name):
            stats["road segments of the Gardiner / Don Valley Parkway (no-data stretches)"] += 1
            continue
        if cls in ATTACH_ONLY:
            walkways.append((f, name))                      # decided after all roads are known
            continue
        g = shape(f["geometry"])
        parts = list(linemerge(g).geoms) if g.geom_type == "MultiLineString" and linemerge(g).geom_type != "LineString" else [linemerge(g) if g.geom_type == "MultiLineString" else g]
        b = base_name(name)
        for part in parts:
            by[b].append((p["FROM_INTERSECTION_ID"], p["TO_INTERSECTION_ID"], C.utm(part)))
        best_class[b] = min(best_class.get(b, 9), ROAD_CLASSES[cls])
        stats["road segments kept"] += 1
    for f, name in walkways:                                # attach walkways that carry the name of a street that has real road segments
        b = base_name(name)
        if b not in by:
            stats["walkway segments on their own (not a street)"] += 1
            continue
        g = shape(f["geometry"]); p = f["properties"]
        parts = list(linemerge(g).geoms) if g.geom_type == "MultiLineString" and linemerge(g).geom_type != "LineString" else [linemerge(g) if g.geom_type == "MultiLineString" else g]
        for part in parts:
            by[b].append((p["FROM_INTERSECTION_ID"], p["TO_INTERSECTION_ID"], C.utm(part)))
        stats["walkway segments attached to a street of the same name"] += 1
    return by, best_class, stats


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    features, ixs = C.load_centreline(), C.load_intersections()
    by, best_class, stats = collect(features)
    hoods = C._download("neighbourhoods", "- 4326.geojson", "neighbourhoods_4326.geojson")["features"]      # City of Toronto Open Data, Neighbourhoods (158), for the area label of streets that share a name
    ctx = G.Context(features, hoods)
    gap_classes = defaultdict(int)
    labelled_streets = labelled_pieces = 0
    index, chunks, slugs = [], defaultdict(dict), set(CORRIDORS)
    n_pieces = n_dropped = n_streets_dropped = 0
    dropped_m = shown_total = full_total = 0.0
    partial = 0
    for b in sorted(by):
        if b in SEND_TO_MAIN:
            stats["street groups not offered (the main street of that name is the view)"] += 1
            continue
        pieces, dropped = build_pieces(by[b])
        n_dropped += len(dropped); dropped_m += sum(p["shown_m"] for p in dropped)
        if not pieces:
            n_streets_dropped += 1
            continue
        slug = take_slug(slugify(b), slugs)
        areas = None
        if len(pieces) > 1:
            links = G.classify(pieces, ctx, base_name)
            for l in links:
                gap_classes[l["cls"]] += 1
            areas = G.area_labels(pieces, links, ctx)
            if areas:
                labelled_streets += 1; labelled_pieces += len(areas)
        out = []
        for k, p in enumerate(pieces):
            line = LineString(p["coords"]).simplify(SIMPLIFY_M, preserve_topology=False)
            lonlat = [[round(x, 5), round(y, 5)] for x, y in (C.TO_WGS.transform(cx, cy) for cx, cy in line.coords)]
            out.append({"k": round(p["shown_m"] / 1000, 2), "f": round(p["full_m"] / 1000, 2),
                        "e": [end_label(p["ends"][0], ixs, b), end_label(p["ends"][1], ixs, b)], "c": lonlat, **({"a": areas[k]} if areas else {})})
            shown_total += p["shown_m"]; full_total += p["full_m"]; partial += p["shown_m"] < 0.995 * p["full_m"]
        n_pieces += len(pieces)
        index.append([slug, b, round(sum(p["shown_m"] for p in pieces) / 1000, 2), len(pieces), best_class[b]] + ([areas] if areas else []))
        chunks[chunk_key(b)][slug] = out
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("lines-*.json"):
        old.unlink()
    (OUT / "index.json").write_text(json.dumps({"v": 1, "streets": index}, separators=(",", ":"), ensure_ascii=False))
    for k, v in chunks.items():
        (OUT / f"lines-{k}.json").write_text(json.dumps(v, separators=(",", ":"), ensure_ascii=False))
    for k, v in sorted(stats.items()):
        log.info("%-62s %7d", k, v)
    log.info("named street groups: %d | streets offered: %d | dropped as shorter than %.0f m: %d | pieces offered: %d (multi-piece streets: %d) | short pieces dropped: %d (%.1f km)",
             len(by), len(index), MIN_PIECE_M, n_streets_dropped, n_pieces, sum(1 for s in index if s[3] > 1), n_dropped, dropped_m / 1000)
    log.info("gaps between pieces by class (a real break, b jog / name change, c different streets, d data quirk): %s | streets with area labels: %d (%d pieces)",
             ", ".join(f"{k} {v}" for k, v in sorted(gap_classes.items())), labelled_streets, labelled_pieces)
    log.info("shown %.1f km of %.1f km of piece length (%.2f%%); pieces with side branches / cut loops not on the line: %d",
             shown_total / 1000, full_total / 1000, 100 * shown_total / full_total, partial)
    sizes = {p.name: p.stat().st_size for p in OUT.glob("*.json")}
    log.info("files: %d, total %.2f MB, index %.0f KB, largest lines file %s %.0f KB", len(sizes), sum(sizes.values()) / 1e6, sizes["index.json"] / 1024,
             max((n for n in sizes if n != "index.json"), key=sizes.get), max(v for n, v in sizes.items() if n != "index.json") / 1024)


if __name__ == "__main__":
    main()
