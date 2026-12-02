"""Intersection names (city/{year}.names.json) and the shared definitions in scripts/intersections.py."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import city_format as F  # noqa: E402
import intersections as IX  # noqa: E402

DATA = ROOT / "frontend" / "data"


def test_display_name_drops_ramps_trails_and_caps_at_three():
    assert IX.display_name("Yonge St / Bloor St E / Bloor St W / Yonge Ramp / Park Trl") == "Yonge St & Bloor St E & Bloor St W"
    assert IX.display_name("Lake Shore Blvd W / Gardiner XWY") == "Lake Shore Blvd W"
    assert IX.display_name("Waterfront Trl") == "Waterfront Trl"           # never empty


def test_nodes_check_fingerprints_the_ordered_ids():
    assert IX.nodes_check([5, 9, 20]) == {"count": 3, "first_id": 5, "last_id": 20, "id_sum": 34}
    assert IX.nodes_check([]) == {"count": 0, "first_id": 0, "last_id": 0, "id_sum": 0}


def test_names_file_belongs_to_the_city_file_and_is_complete():
    header, c = F.decode((DATA / "city" / "2025.bin").read_bytes())
    names = json.loads((DATA / "city" / "2025.names.json").read_text())
    assert names["year"] == 2025 == header["year"]
    assert names["check"] == header["nodes_check"] == IX.nodes_check(c["node_id"])      # same intersections, same order
    assert len(names["names"]) == header["nodes"] == len(c["node_id"])
    assert all(isinstance(n, str) and n for n in names["names"])
    assert not any(" / " in n for n in names["names"])
    assert (DATA / "city" / "2025.names.json").stat().st_size < 400_000


def test_names_for_corridor_cross_streets_agree_in_substance():
    """A corridor label such as 'Yonge & Bloor St E' and the city name 'Bloor St E & Yonge St & Bloor St W' name the same intersection id."""
    header, c = F.decode((DATA / "city" / "2025.bin").read_bytes())
    names = json.loads((DATA / "city" / "2025.names.json").read_text())["names"]
    where = {int(i): k for k, i in enumerate(c["node_id"])}
    g = json.loads((DATA / "yonge" / "geometry.json").read_text()) if (DATA / "yonge").exists() else json.loads((DATA / "corridors" / "yonge" / "geometry.json").read_text())
    checked = 0
    for it in g["intersections"]:
        k = where.get(it["id"])
        if k is None:
            continue
        cross = it["name"].split(" & ", 1)[1].split(" / ")[0]          # first cross street of the corridor label
        if IX.NOISE.search(cross):
            continue                                                    # ramps, trails, expressways are dropped from the city names by rule
        assert cross.split()[0] in names[k], (it["name"], names[k])     # its first word appears in the city name
        checked += 1
    assert checked >= 20


def test_shared_constants_are_the_documented_ones():
    assert IX.MAX_SNAP_M == 25.0
    assert IX.LOT_RULE == {"min_total": 20, "min_ftr_share": 0.40, "max_ki_share": 0.10}
