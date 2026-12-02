"""Shared definitions for assigning collisions to Centreline intersections and naming them. Used by build_city.py.

An intersection is a Centreline intersection node (INTERSECTION_ID). Each mapped collision is assigned to its nearest node within MAX_SNAP_M;
the rest are kept with their own coordinates in the city file (never dropped: no record is lost silently).
"""
import re

import numpy as np
import shapely

import centreline as C

MAX_SNAP_M = 25.0  # same radius as the corridor snap (metres, UTM 17N)

# Parking-lot flag, chosen from the 2025 distribution: at least 20 collisions, fail-to-remain share >= 40% (the city rate is 21%; the 95th percentile
# of busy intersections is 41%) and fatal+injury share <= 10% (city rate 15%). That flags 33 intersections (1,709 collisions), e.g. mall car parks
# snapped to the nearest intersection. They stay in the rankings. The thresholds travel in the city file header (`lot_rule`); readers keep no copy.
LOT_RULE = {"min_total": 20, "min_ftr_share": 0.40, "max_ki_share": 0.10}

NOISE = re.compile(r"Ramp|XWY|Gardiner|Xy\b|C [NP] R\b|\bTrl\b|\bLn\b|Lane|Hepc|^Ww |^Ln ", re.I)


def display_name(desc):
    """'Yonge St / Bloor St E / Bloor St W / Yonge Ramp' -> 'Yonge St & Bloor St E & Bloor St W' (ramps, trails, lanes dropped, max 3)."""
    toks = [t.strip() for t in desc.split(" / ")]
    keep = [t for t in toks if not NOISE.search(t)] or toks
    return " & ".join(keep[:3])


def assign(df, ixs):
    """Nearest intersection node for each mapped collision. Returns (assigned rows with columns node and nd, number unassigned)."""
    m = df[df["mapped"]].copy()
    ids = list(ixs)
    pts = shapely.points([ixs[i]["pt"].x for i in ids], [ixs[i]["pt"].y for i in ids])
    tree = shapely.STRtree(pts)
    x, y = C.TO_UTM.transform(m.lon.values, m.lat.values)
    cp = shapely.points(x, y)
    q, i = tree.query_nearest(cp, all_matches=False)
    dist = np.full(len(m), np.inf)
    node = np.full(len(m), None, dtype=object)
    dist[q] = shapely.distance(cp[q], pts[i])
    node[q] = [ids[k] for k in i]
    m["node"], m["nd"] = node, dist
    near = m[m["nd"] <= MAX_SNAP_M]
    return near, len(m) - len(near)


def nodes_check(node_ids):
    """Fingerprint of the ordered intersection ids. The city file and the names file both carry it so a names file that does not belong to the city file is refused."""
    ids = [int(i) for i in node_ids]
    return {"count": len(ids), "first_id": ids[0] if ids else 0, "last_id": ids[-1] if ids else 0, "id_sum": sum(ids)}
