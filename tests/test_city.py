"""City collision file tests (format round trip) and PARITY with the golden values of the retired pipeline table (tests/fixtures/intersections_2025_golden.json)."""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import intersections as IX  # noqa: E402
import city_format as F  # noqa: E402

DATA = ROOT / "frontend" / "data"


def city():
    return F.decode((DATA / "city" / "2025.bin").read_bytes())


def gold():
    """Values the retired intersections/2025.json held (frozen before step 3e removed it): global totals plus 361 intersections in full."""
    return json.loads((ROOT / "tests" / "fixtures" / "intersections_2025_golden.json").read_text())


def competition_ranks(values):
    """Standard competition ranking ('1224'): rank = 1 + number of strictly larger values, ties share it; zeros are not ranked. Returns ([rank, tied] or None, ranked count)."""
    pos = sorted((v for v in values if v > 0), reverse=True)
    out = []
    for v in values:
        if v <= 0:
            out.append(None)
            continue
        first = sum(1 for x in pos if x > v)
        out.append([first + 1, sum(1 for x in pos if x == v)])
    return out, len(pos)


# ------------------------------------------------------------------ format
def test_flags_round_trip_including_unknown_users_and_missing_hour():
    sev = ["fatal", "injury", "ftr", "pd"]
    users = {"ped": [True, False, None, True], "bike": [False, None, None, False], "moto": [None, None, None, True], "auto": [True, True, None, False]}
    hour = [0, 17, None, 23]
    s, u, h = F.unpack_flags(F.pack_flags(sev, users, hour))
    assert list(s) == [0, 1, 2, 3]
    assert list(u["ped"]) == [1, 0, 2, 1] and list(u["bike"]) == [0, 2, 2, 0] and list(u["moto"]) == [2, 2, 2, 1] and list(u["auto"]) == [1, 1, 2, 0]   # 2 = not recorded, never False
    assert list(h) == [0, 17, F.HOUR_MISSING, 23]


def test_encode_decode_round_trip_and_alignment():
    ids = [13400000, 13400007, 13999999]
    blob = F.encode(2025, 25.0, ids, [-79.4, -79.3, -79.5], [43.6, 43.7, 43.8], [2, 0 + 1, 0], np.array([5, 6, 7], dtype=np.uint16), [-79.45], [43.65], [9])
    header, c = F.decode(blob)
    assert list(c["node_id"]) == ids and list(c["node_count"]) == [2, 1, 0]
    assert np.allclose(c["node_lon_deg"], [-79.4, -79.3, -79.5], atol=1e-5) and np.allclose(c["node_lat_deg"], [43.6, 43.7, 43.8], atol=1e-5)
    assert list(c["rec_flags"]) == [5, 6, 7] and list(c["un_flags"]) == [9]
    assert header["nodes"] == 3 and header["records"] == 3 and header["unassigned"] == 1
    assert all(col["offset"] % 4 == 0 for col in header["columns"]) and (12 + int.from_bytes(blob[8:12], "little")) % 4 == 0


def test_encode_rejects_bad_input_and_decode_rejects_foreign_files():
    with pytest.raises(ValueError):
        F.encode(2025, 25.0, [5, 5], [0, 0], [0, 0], [1, 1], [1, 1], [], [], [])                   # ids must be strictly ascending
    with pytest.raises(ValueError):
        F.encode(2025, 25.0, [1, 2], [0, 0], [0, 0], [1, 1], [1], [], [], [])                      # counts must add up to the records
    with pytest.raises(ValueError):
        F.decode(b"NOPE" + b"\0" * 20)
    good = F.encode(2025, 25.0, [1], [0], [0], [1], [1], [], [], [])
    assert good[:4] == b"CITY" and int.from_bytes(good[4:6], "little") == F.VERSION       # magic first, then the version at a fixed offset
    wrong = good[:4] + (F.VERSION + 1).to_bytes(2, "little") + good[6:]
    with pytest.raises(ValueError, match="version"):
        F.decode(wrong)                                                                   # a file written by a newer or older format
    with pytest.raises(ValueError, match="magic"):
        F.decode(b"XITY" + good[4:])
    with pytest.raises(ValueError, match="truncated"):
        F.decode(good[:-6])


# ------------------------------------------------------------------ the committed file
def per_node(c):
    """Per intersection: total, severity[4], users[5] (ped, bike, moto, auto, not recorded), hours[24], computed from the raw per-collision flags."""
    sev, users, hour = F.unpack_flags(c["rec_flags"])
    starts = np.concatenate([[0], np.cumsum(c["node_count"].astype(np.int64))])
    rows = []
    for i in range(len(c["node_id"])):
        sl = slice(starts[i], starts[i + 1])
        s = np.bincount(sev[sl], minlength=4).tolist()
        u = [int((users[k][sl] == 1).sum()) for k in F.USERS]
        u.append(int(np.all([users[k][sl] == 2 for k in F.USERS], axis=0).sum()))      # not recorded = all four flags unknown (as binning.js)
        h = np.bincount(hour[sl], minlength=32)[:24].tolist()
        assert int((hour[sl] == F.HOUR_MISSING).sum()) == 0                              # 2025 has no missing hour; the table would not add up otherwise
        rows.append((int(c["node_id"][i]), len(range(starts[i], starts[i + 1])), s, u, h))
    return rows


def test_parity_with_the_golden_table_for_361_intersections_and_all_global_totals():
    header, c = city()
    g = gold()
    rows = {r[0]: r for r in per_node(c)}
    assert len(c["node_id"]) == g["node_count"] == header["nodes"]
    assert header["records"] == g["assigned"] and header["unassigned"] == g["unassigned"]
    all_rows = per_node(c)
    assert sum(r[1] for r in all_rows) == g["total_collisions"]
    assert [sum(r[2][k] for r in all_rows) for k in range(4)] == g["severity_totals"]
    assert [sum(r[3][k] for r in all_rows) for k in range(5)] == g["user_totals"]
    assert (int(c["node_id"][0]), int(c["node_id"][-1]), int(c["node_id"].sum())) == (g["first_id"], g["last_id"], g["id_sum"])
    assert len(g["nodes"]) > 300
    for row in g["nodes"]:
        nid, total, sev, users, hours = rows[row[0]]
        assert (total, sev, users, hours) == (row[2], row[3], row[4], row[5]), nid


def test_parity_ranks_and_parking_lot_flag_recomputed_from_the_city_file():
    _, c = city()
    g = gold()
    rows = per_node(c)
    metrics = {"ki": [r[2][0] + r[2][1] for r in rows], "all": [r[1] for r in rows], "ped": [r[3][0] for r in rows], "bike": [r[3][1] for r in rows]}
    index = {r[0]: i for i, r in enumerate(rows)}
    for k, key in enumerate(g["rank_by"]):
        ranks, ranked = competition_ranks(metrics[key])
        assert ranked == g["ranked"][key]
        for row in g["nodes"]:
            assert ranks[index[row[0]]] == row[6][k], (row[0], key)
    rule = IX.LOT_RULE
    assert rule == g["lot_rule"]
    flagged = 0
    for nid, total, sev, users, hours in rows:
        flagged += int(total >= rule["min_total"] and sev[2] / total >= rule["min_ftr_share"] and (sev[0] + sev[1]) / total <= rule["max_ki_share"])
    assert flagged == g["lot_flagged"] == 33
    for row in g["nodes"]:
        nid, total, sev, users, hours = rows[index[row[0]]]
        assert int(total >= rule["min_total"] and sev[2] / total >= rule["min_ftr_share"] and (sev[0] + sev[1]) / total <= rule["max_ki_share"]) == row[7]


def test_parity_totals_assigned_plus_unassigned_equals_every_mapped_collision():
    header, c = city()
    g = gold()
    idx = json.loads((DATA / "corridors" / "index.json").read_text())
    y = idx["years"]["2025"]
    assert header["year"] == 2025 and header["snap_m"] == IX.MAX_SNAP_M == g["max_snap_m"]
    assert header["records"] == g["assigned"] and header["unassigned"] == g["unassigned"]
    assert header["records"] + header["unassigned"] == y["total"] - y["unmapped"]         # nothing dropped
    assert 2025 in idx["city"]


def test_coordinates_are_in_toronto_and_match_the_corridor_geometry_files():
    _, c = city()
    for lon, lat in ((c["node_lon_deg"], c["node_lat_deg"]), (c["un_lon_deg"], c["un_lat_deg"])):
        assert lon.min() > -79.7 and lon.max() < -79.0 and lat.min() > 43.5 and lat.max() < 44.0
    where = {int(i): k for k, i in enumerate(c["node_id"])}
    checked = 0
    for p in (DATA / "corridors").glob("*/geometry.json"):
        for it in json.loads(p.read_text())["intersections"]:
            k = where.get(it["id"])
            if k is None:
                continue                                                                  # an intersection without collisions is not in the file
            assert abs(c["node_lon_deg"][k] - it["lon"]) < 3e-5 and abs(c["node_lat_deg"][k] - it["lat"]) < 3e-5
            checked += 1
    assert checked > 500


def test_size_budget():
    raw = (DATA / "city" / "2025.bin").read_bytes()
    assert len(raw) < 300_000 and len(gzip.compress(raw, 9)) < 140_000                  # proposal: about 115 KB gzipped


def test_header_carries_the_parking_lot_rule_from_the_pipeline_definition():
    header, _ = city()
    assert header["lot_rule"] == IX.LOT_RULE == gold()["lot_rule"]


def index():
    return json.loads((DATA / "corridors" / "index.json").read_text())


@pytest.mark.parametrize("year", sorted(index()["city"]))
def test_every_built_year_city_file_is_complete_consistent_and_has_matching_names(year):
    idx = index()
    header, c = F.decode((DATA / "city" / f"{year}.bin").read_bytes())
    names = json.loads((DATA / "city" / f"{year}.names.json").read_text())
    y = idx["years"][str(year)]
    assert header["year"] == names["year"] == year
    assert header["records"] + header["unassigned"] == y["total"] - y["unmapped"]          # nothing dropped, per year
    assert header["snap_m"] == IX.MAX_SNAP_M and header["lot_rule"] == IX.LOT_RULE
    assert header["nodes_check"] == names["check"] == IX.nodes_check(c["node_id"])
    assert len(names["names"]) == header["nodes"] == len(c["node_id"]) and all(names["names"])
    assert int(c["node_count"].astype("int64").sum()) == header["records"]
    for lon, lat in ((c["node_lon_deg"], c["node_lat_deg"]), (c["un_lon_deg"], c["un_lat_deg"])):
        assert lon.min() > -79.7 and lon.max() < -79.0 and lat.min() > 43.5 and lat.max() < 44.0
    assert (DATA / "city" / f"{year}.bin").stat().st_size < 300_000
    # severity totals of the city file add up to every mapped collision
    sev, users, hour = F.unpack_flags(c["rec_flags"])
    usev, _, _ = F.unpack_flags(c["un_flags"])
    assert len(sev) + len(usev) == y["total"] - y["unmapped"]
