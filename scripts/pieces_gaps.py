"""Gaps between the pieces of a street that comes in several pieces: what kind of gap is it?

Classes (every gap is between two pieces joined by a minimum spanning tree over the pieces):
  d  data quirk: the pieces touch or run alongside each other (<= 10 m) without being connected, or a short gap nothing explains
  b  jog / name change: gap under 150 m, the ends point at each other, or a road under another name joins them
  b2 the road continues under other name(s) over a longer stretch (150 m and more; at most 3 names; a road path <= 1.4 x the straight gap + 100 m)
  a  real break: a mapped river / rail / expressway / hydro line / trail between the ends, or the ends face each other with nothing between (< 6 km)
  c  different streets sharing a name: everything else (in practice 5 to 26 km apart, in different former municipalities)
Heuristics, not truth: ravines and private land are not mapped, so some (a) only show as "nothing between". All metric geometry is EPSG:26917 (metric geometry is never in degrees).
"""
import heapq
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import pyproj
from shapely.geometry import LineString, shape
from shapely.ops import linemerge, transform
from shapely.strtree import STRtree

import centreline as C

RAW = Path(__file__).parent / "data" / "raw"
BARRIERS = {"River", "Creek/Tributary", "Major Railway", "Minor Railway", "Expressway", "Major Shoreline", "Hydro Line", "Trail"}
GRAPH_CLASSES = {"Major Arterial", "Minor Arterial", "Collector", "Local", "Pending", "Laneway", "Other", "Access Road", "Busway", "Expressway",
                 "Expressway Ramp", "Major Arterial Ramp", "Collector Ramp", "Other Ramp", "Minor Arterial Ramp"}
JOG_M = 150          # a gap shorter than this is a jog or a name change when the ends point at each other or a road joins them
TOUCH_M = 10         # pieces this close without being connected are a data quirk
ALIGN_DEG = 50       # "pointing at each other"
FAR_M = 6000         # beyond this a gap is never a break in the same street
_T = pyproj.Transformer.from_crs(4326, 26917, always_xy=True)


def _line(geom):
    g = shape(geom)
    return C.utm(linemerge(g) if g.geom_type == "MultiLineString" else g)


class Context:
    """Everything the classifier looks up: the road network of all names (for "does the road continue under another name"), the mapped barriers, the former municipalities and the neighbourhoods."""

    def __init__(self, features, hoods=None):
        self.graph = defaultdict(list)
        others, self.kinds = [], []
        for f in features:
            p = f["properties"]; cls = p["FEATURE_CODE_DESC"]
            if cls in BARRIERS:
                others.append(_line(f["geometry"])); self.kinds.append(cls)
            if cls in GRAPH_CLASSES:
                L = _line(f["geometry"]).length; nm = (p["LINEAR_NAME_FULL"] or "").strip()
                u, v = p["FROM_INTERSECTION_ID"], p["TO_INTERSECTION_ID"]
                self.graph[u].append((v, L, nm)); self.graph[v].append((u, L, nm))
        self.barrier_geoms = others
        self.tree = STRtree(others)
        muni = json.loads((RAW / "former_municipalities_4326.geojson").read_text())["features"]
        self.munis = [(f["properties"]["AREA_NAME"].title(), transform(_T.transform, shape(f["geometry"]))) for f in muni]
        self.hoods = [(f["properties"]["AREA_NAME"], transform(_T.transform, shape(f["geometry"]))) for f in (hoods or [])]

    def barriers_between(self, a, b):
        seg = LineString([a, b])
        return {self.kinds[i] for i in self.tree.query(seg) if self.barrier_geoms[i].intersects(seg)}

    def road_path(self, u, v, cutoff, base_name):
        """Shortest road path between two intersections over roads of ANY name: (length, Counter of base names by length) or None."""
        dist, prev, h = {u: 0.0}, {}, [(0.0, u)]
        while h:
            d, x = heapq.heappop(h)
            if x == v:
                names, y = Counter(), v
                while y != u:
                    px, w, nm = prev[y]
                    names[base_name(nm) if nm else "(unnamed)"] += w; y = px
                return d, names
            if d > dist[x] or d > cutoff:
                continue
            for y, w, nm in self.graph[x]:
                if d + w < dist.get(y, 1e18):
                    dist[y] = d + w; prev[y] = (x, w, nm); heapq.heappush(h, (d + w, y))
        return None

    def _where(self, polys, pt):
        for name, g in polys:
            if g.contains(pt):
                return name
        return min(polys, key=lambda m: m[1].distance(pt))[0] if polys else None

    def municipality(self, pt):
        return self._where(self.munis, pt)

    def neighbourhood(self, pt):
        return self._where(self.hoods, pt)


def _tangent(coords, end):
    """Unit vector pointing OUT of the piece at one end, measured over about 40 m."""
    c = coords if end == 0 else coords[::-1]
    p0, q = c[0], c[1]
    for i in range(1, len(c)):
        q = c[i]
        if math.dist(p0, q) >= 40:
            break
    dx, dy = p0[0] - q[0], p0[1] - q[1]
    n = math.hypot(dx, dy) or 1
    return dx / n, dy / n


def _angle(v, w):
    return math.degrees(math.acos(max(-1, min(1, v[0] * w[0] + v[1] * w[1]))))


def midpoints(pieces):
    return [LineString(p["coords"]).interpolate(0.5, normalized=True) for p in pieces]


def classify(pieces, ctx, base_name):
    """pieces: build_streets.build_pieces() output (>= 2, longest first). Returns [{i, j, cls, why, gap_m, bar, ...}], one per link of the minimum spanning tree."""
    lines = [LineString(p["coords"]) for p in pieces]
    mids = midpoints(pieces)
    muni = [ctx.municipality(m) for m in mids]
    n = len(lines)
    D = [[lines[i].distance(lines[j]) for j in range(n)] for i in range(n)]
    in_tree, links = {0}, []
    while len(in_tree) < n:
        i, j = min(((i, j) for i in in_tree for j in range(n) if j not in in_tree), key=lambda t: D[t[0]][t[1]])
        in_tree.add(j); links.append((i, j))
    out = []
    for i, j in links:
        ci, cj = pieces[i]["coords"], pieces[j]["coords"]
        gap, ei, ej = min((math.dist(ci[a], cj[b]), a, b) for a in (0, -1) for b in (0, -1))
        a, b = ci[ei], cj[ej]
        vec = (b[0] - a[0], b[1] - a[1]); nv = math.hypot(*vec) or 1; vec = (vec[0] / nv, vec[1] / nv)
        aligned = gap < 5 or (_angle(_tangent(ci, ei), vec) < ALIGN_DEG and _angle(_tangent(cj, ej), (-vec[0], -vec[1])) < ALIGN_DEG)
        short, long_ = (lines[i], lines[j]) if lines[i].length < lines[j].length else (lines[j], lines[i])
        along = short.intersection(long_.buffer(40)).length / short.length          # share of the shorter piece within 40 m of the other: a parallel / duplicate carriageway
        ni, nj = pieces[i]["ends"][0 if ei == 0 else 1], pieces[j]["ends"][0 if ej == 0 else 1]
        rp = ctx.road_path(ni, nj, max(400, 2.5 * gap + 300), base_name) if gap < FAR_M else None
        road = rp[0] if rp else None
        names = [f"{k} {v:.0f} m" for k, v in rp[1].most_common(4)] if rp else []
        bar = sorted(ctx.barriers_between(a, b)) if gap < FAR_M else []
        if D[i][j] <= TOUCH_M or along > 0.5:
            cls, why = "d", ("pieces run alongside each other, not connected" if along > 0.5 else f"pieces touch ({D[i][j]:.0f} m) but are not connected (different nodes)")
        elif gap < JOG_M and (aligned or (road is not None and road <= 3 * gap + 150)):
            cls, why = "b", (f"road continues under another name or around a jog ({road:.0f} m by road: {', '.join(names)})" if road is not None else f"ends point at each other, {gap:.0f} m gap, no road found")
        elif road is not None and gap >= JOG_M and road <= 1.4 * gap + 100 and len(rp[1]) <= 3:
            cls, why = "b2", f"road continues under other name(s): {gap:.0f} m straight, {road:.0f} m by road: {', '.join(names)}"
        elif gap < JOG_M:
            cls, why = "d", f"short gap ({gap:.0f} m), ends not pointing at each other and no road joins them"
        elif bar and gap < FAR_M:
            cls, why = "a", f"ends {gap:.0f} m apart, {'/'.join(bar)} between"
        elif aligned and gap < FAR_M:
            cls, why = "a", f"ends point at each other, {gap:.0f} m apart, nothing mapped between (park, private land or an unbuilt link)"
        else:
            cls, why = "c", f"{muni[i]} / {muni[j]}, {gap / 1000:.1f} km apart, not pointing at each other"
        out.append({"i": i, "j": j, "cls": cls, "why": why, "gap_m": gap, "bar": bar, "km": (pieces[i]["shown_m"] / 1000, pieces[j]["shown_m"] / 1000), "areas": (muni[i], muni[j])})
    return out


def area_labels(pieces, links, ctx):
    """Labels for a street whose pieces are different streets, or None when every piece belongs to the same street (no class-c gap).
    Pieces joined by any gap that is not class c (a break, a jog, a name change, a quirk) are one street and share a label.
    A street's label is the former municipality of its longest piece ("Old Toronto" for the former City of Toronto); where two streets share a
    municipality it is the neighbourhood instead ("Rosedale-Moore Park, Old Toronto"), and "(1)", "(2)" only if even that is the same."""
    if not any(l["cls"] == "c" for l in links):
        return None
    parent = list(range(len(pieces)))
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for l in links:
        if l["cls"] != "c":
            parent[find(l["i"])] = find(l["j"])
    groups = {}
    for k in range(len(pieces)):                                                        # pieces are longest first: the first piece of a group is its longest
        groups.setdefault(find(k), k)
    mid = {g: midpoints([pieces[k]])[0] for g, k in groups.items()}
    muni = {g: ("Old Toronto" if ctx.municipality(m) == "Toronto" else ctx.municipality(m)) for g, m in mid.items()}
    label = {}
    for g in groups:
        label[g] = muni[g]
        if sum(1 for x in muni.values() if x == muni[g]) > 1:
            h = ctx.neighbourhood(mid[g])
            label[g] = f"{h}, {muni[g]}" if h else muni[g]
    seen, count = Counter(label.values()), Counter()
    for g in groups:
        if seen[label[g]] > 1:
            count[label[g]] += 1; label[g] = f"{label[g]} ({count[label[g]]})"
    return [label[find(k)] for k in range(len(pieces))]
