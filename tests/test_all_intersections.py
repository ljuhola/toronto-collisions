"""frontend/data/city/intersections.json: every intersection with a collision in any built year (scripts/build_all_intersections.py)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))
import build_all_intersections as B  # noqa: E402
import city_format as F  # noqa: E402

CITY = Path(__file__).parent.parent / "frontend" / "data" / "city"
DATA = json.loads((CITY / "intersections.json").read_text())


def test_committed_file_is_what_the_builder_makes():
    assert B.build() == DATA


def test_sorted_unique_and_aligned():
    assert DATA["ids"] == sorted(set(DATA["ids"]))
    assert len(DATA["ids"]) == len(DATA["names"]) == len(DATA["lon"]) == len(DATA["lat"]) == DATA["n"]
    assert all(isinstance(n, str) and n for n in DATA["names"])


def test_every_year_is_a_subset_with_the_same_positions():
    pos = {i: k for k, i in enumerate(DATA["ids"])}
    for y in range(DATA["years"][0], DATA["years"][1] + 1):
        _, cols = F.decode((CITY / f"{y}.bin").read_bytes())
        for nid in cols["node_id"]:
            assert int(nid) in pos, f"{y}: intersection {nid} is missing"
    # the union is larger than any single year (the point of the file)
    assert DATA["n"] > max(len(F.decode((CITY / f"{y}.bin").read_bytes())[1]["node_id"]) for y in range(DATA["years"][0], DATA["years"][1] + 1))
    assert 43.5 < DATA["lat"][0] / 1e5 < 44.0 and -80.0 < DATA["lon"][0] / 1e5 < -79.0
