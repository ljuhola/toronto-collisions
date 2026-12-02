"""Tests for scripts/build_streets.py: grouping, the OPP exclusion, stitching of pieces (straight street, crescent, T, two pieces), the 100 m rule, and the committed output."""
import json
import sys
from pathlib import Path

import pytest
from shapely.geometry import LineString

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_streets as S  # noqa: E402

OUT = ROOT / "frontend" / "data" / "streets"


def seg(u, v, *pts):
    return (u, v, LineString(pts))


def test_base_name_drops_only_a_trailing_direction():
    assert S.base_name("Bloor St E") == "Bloor St" and S.base_name("Bloor St W") == "Bloor St"
    assert S.base_name("Yonge St") == "Yonge St" and S.base_name("Avenue Rd") == "Avenue Rd"
    assert S.base_name("W") == "W" and S.base_name("The Queensway") == "The Queensway"
    assert S.base_name("Lake Shore Blvd W") == "Lake Shore Blvd"


def test_opp_names_are_left_out_but_city_expressways_stay():
    for n in ["Highway 401", "Highway 404", "401 C W 401 X W", "427 X N", "QEW", "Queen Elizabeth Way", "Hwy 409"]:
        assert S.is_opp(n), n
    for n in ["Gardiner Expressway", "Don Valley Pkwy", "Highway 27", "Yonge St", "Queen St W", "Queens Quay W", "4th Line", "Kingston Rd"]:
        assert not S.is_opp(n), n


def test_the_gardiner_and_the_dvp_are_not_offered_as_streets():
    for n in ["F G Gardiner Xy", "F G Gardiner C", "Bay St N Gardiner Xy Ramp", "Park Lawn Gardiner W Ramp", "Don Valley Parkway", "Gardiner Expressway"]:
        assert S.ELEVATED_NAME.search(n), n
    for n in ["Gardiner Rd", "Don Valley Dr", "Lake Shore Blvd W"]:
        assert not S.ELEVATED_NAME.search(n), n


def test_slug_and_chunk_key_rules_match_the_browser():
    assert S.slugify("St. Clair Ave") == "st-clair-ave" and S.slugify("O'Connor Dr") == "o-connor-dr"
    assert S.chunk_key("Bloor St") == "B" and S.chunk_key("bloor") == "B" and S.chunk_key("1st Ave") == "0" and S.chunk_key("Édouard") == "0"


def test_straight_street_is_one_piece_with_all_its_length_in_order_whatever_the_digitising_direction():
    # three segments in a row; the middle one is digitised backwards and the list is shuffled
    edges = [seg(2, 3, (200, 0), (100, 0)), seg(1, 2, (0, 0), (100, 0)), seg(3, 4, (200, 0), (300, 0))]
    pieces, dropped = S.build_pieces(edges)
    assert len(pieces) == 1 and not dropped
    xs = [c[0] for c in pieces[0]["coords"]]
    assert xs == sorted(xs) or xs == sorted(xs, reverse=True)          # one continuous line, no zig-zag
    assert pieces[0]["shown_m"] == pytest.approx(300) and pieces[0]["full_m"] == pytest.approx(300)
    assert LineString(pieces[0]["coords"]).length == pytest.approx(300)


def test_crescent_loop_is_cut_at_its_shortest_segment_so_most_of_it_is_shown():
    # a loop: A-B (100), B-C (100), C-D (100), D-A (20): the short segment is dropped, 300 of 320 m remain on the line
    edges = [seg(1, 2, (0, 0), (100, 0)), seg(2, 3, (100, 0), (100, 100)), seg(3, 4, (100, 100), (0, 100)), seg(4, 1, (0, 100), (0, 80))]
    pieces, _ = S.build_pieces(edges)
    assert len(pieces) == 1
    assert pieces[0]["full_m"] == pytest.approx(320) and pieces[0]["shown_m"] == pytest.approx(300)
    assert LineString(pieces[0]["coords"]).length == pytest.approx(300)


def test_t_shaped_street_uses_the_longest_path_and_counts_the_branch_as_not_shown():
    # main line 0..400 with a 150 m branch at the middle node 3
    edges = [seg(1, 2, (0, 0), (100, 0)), seg(2, 3, (100, 0), (200, 0)), seg(3, 4, (200, 0), (300, 0)), seg(4, 5, (300, 0), (400, 0)), seg(3, 6, (200, 0), (200, 150))]
    pieces, _ = S.build_pieces(edges)
    assert len(pieces) == 1 and pieces[0]["full_m"] == pytest.approx(550)
    assert pieces[0]["shown_m"] == pytest.approx(400)                  # 0..400 (or 150 + 200 = 350 via the branch: the longer one wins)
    assert pieces[0]["shown_m"] < pieces[0]["full_m"]


def test_two_disconnected_pieces_are_two_lines_longest_first_and_short_ones_are_dropped_and_counted():
    edges = [seg(1, 2, (0, 0), (500, 0)), seg(10, 11, (0, 1000), (300, 1000)), seg(20, 21, (0, 2000), (60, 2000))]
    pieces, dropped = S.build_pieces(edges)
    assert [round(p["shown_m"]) for p in pieces] == [500, 300]
    assert [round(p["shown_m"]) for p in dropped] == [60]               # under 100 m: not offered, but counted for the log


def test_end_labels_name_the_cross_street_or_say_dead_end():
    ixs = {1: {"tokens": ["Marlee Ave", "Glencairn Ave"]}, 2: {"tokens": ["Marlee Ave"]}, 3: {"tokens": ["Bloor St W", "Yonge St", "Bloor St E"]}}
    assert S.end_label(1, ixs, "Marlee Ave") == "Glencairn Ave"
    assert S.end_label(2, ixs, "Marlee Ave") == "dead end"
    assert S.end_label(3, ixs, "Bloor St") == "Yonge St"
    assert S.end_label(99, ixs, "Marlee Ave") == "dead end"


# ---- the committed output (run build_streets.py to regenerate) ----
@pytest.fixture(scope="module")
def streets():
    return json.loads((OUT / "index.json").read_text())["streets"]


def test_index_is_compact_and_well_formed(streets):
    assert 7000 < len(streets) < 12000
    slugs = [s[0] for s in streets]
    assert len(slugs) == len(set(slugs)), "slugs are unique"
    assert all(len(s) in (5, 6) and s[2] >= 0.1 and s[3] >= 1 and s[4] in range(5) for s in streets), "name, km >= 0.1 (the 100 m rule), pieces, class"
    assert (OUT / "index.json").stat().st_size < 600_000


def test_every_street_has_its_lines_in_the_chunk_of_its_first_letter_and_nothing_is_orphaned(streets):
    seen = set()
    for f in OUT.glob("lines-*.json"):
        assert f.stat().st_size < 300_000, f.name
        chunk = json.loads(f.read_text())
        key = f.stem.split("-", 1)[1]
        for slug, pieces in chunk.items():
            seen.add(slug)
            assert pieces and all(p["k"] >= 0.1 and len(p["c"]) >= 2 and len(p["e"]) == 2 for p in pieces)
            assert [p["k"] for p in pieces] == sorted((p["k"] for p in pieces), reverse=True), "longest piece first"
            for p in pieces:
                assert all(-80 < lon < -78 and 43 < lat < 45 for lon, lat in p["c"]), "inside Toronto's box, as WGS84 lon/lat"
    by = {s[0]: s for s in streets}
    assert seen == set(by)
    for f in OUT.glob("lines-*.json"):
        for slug in json.loads(f.read_text()):
            assert S.chunk_key(by[slug][1]) == f.stem.split("-", 1)[1]
    assert all(by[s][3] == len(json.loads((OUT / f"lines-{S.chunk_key(by[s][1])}.json").read_text())[s]) for s in list(by)[:50])


def test_known_streets(streets):
    by = {s[1]: s for s in streets}
    assert 17 < by["Yonge St"][2] < 19 and by["Yonge St"][3] == 1            # one 17.8 km piece
    assert by["Bloor St"][3] == 1 and by["Bloor St"][2] > 17                   # E and W grouped into one street
    assert by["Dufferin St"][3] == 3                                           # three disconnected pieces
    assert "Highway 401" not in by and not any(S.is_opp(n) for n in by)       # OPP roads are not offered
    assert not any(S.ELEVATED_NAME.search(n) for n in by)                     # nor the Gardiner / DVP
    assert not any(n.endswith((" E", " W")) and S.base_name(n) != n for n in by)


# ---- gaps between pieces and area labels (scripts/pieces_gaps.py) ----
import pieces_gaps as G  # noqa: E402


class FakeCtx:
    """Just enough of pieces_gaps.Context: barriers, a road path between the end intersections, and the former municipality by x coordinate."""

    def __init__(self, barriers=(), road=None, muni=lambda pt: "Toronto", hood=lambda pt: "Somewhere"):
        self.barriers, self.road, self.muni, self.hood = set(barriers), road, muni, hood

    def barriers_between(self, a, b): return set(self.barriers)
    def road_path(self, u, v, cutoff, base_name): return self.road
    def municipality(self, pt): return self.muni(pt)
    def neighbourhood(self, pt): return self.hood(pt)


def piece(x0, x1, y=0.0, ends=(1, 2)):
    return {"coords": [(x0, y), ((x0 + x1) / 2, y), (x1, y)], "shown_m": abs(x1 - x0), "full_m": abs(x1 - x0), "ends": ends}


def kinds(pieces, ctx):
    return [l["cls"] for l in G.classify(pieces, ctx, lambda n: n)]


def test_gap_classes_break_jog_data_quirk_and_different_streets():
    from collections import Counter
    # two collinear pieces 300 m apart with a railway between: a real break
    assert kinds([piece(0, 1000), piece(1300, 1800, ends=(3, 4))], FakeCtx(barriers=["Major Railway"])) == ["a"]
    # facing ends, nothing mapped between: still a break
    assert kinds([piece(0, 1000), piece(1300, 1800, ends=(3, 4))], FakeCtx()) == ["a"]
    # 40 m apart and facing each other: a jog / name change
    assert kinds([piece(0, 1000), piece(1040, 1500, ends=(3, 4))], FakeCtx()) == ["b"]
    # 300 m apart, a road of another name continues in a straight line: the longer name change
    assert kinds([piece(0, 1000), piece(1300, 1800, ends=(3, 4))], FakeCtx(road=(310.0, Counter({"Other Rd": 310.0})))) == ["b2"]
    # touching within 10 m but not connected: a data quirk
    assert kinds([piece(0, 1000), piece(1005, 1500, y=5, ends=(3, 4))], FakeCtx()) == ["d"]
    # 12 km apart in another municipality, nothing joins them: a different street with the same name
    far = FakeCtx(muni=lambda pt: "Scarborough" if pt.x > 5000 else "Toronto")
    assert kinds([piece(0, 1000), piece(12000, 12600, y=3000, ends=(3, 4))], far) == ["c"]


def test_area_labels_only_when_the_pieces_are_different_streets():
    far = FakeCtx(muni=lambda pt: "Scarborough" if pt.x > 5000 else "Toronto")
    ps = [piece(0, 1000), piece(12000, 12600, y=3000, ends=(3, 4))]
    labels = G.area_labels(ps, G.classify(ps, far, lambda n: n), far)
    assert labels == ["Old Toronto", "Scarborough"]                                  # the former City of Toronto reads "Old Toronto"
    # a street broken by a railway is still one street: no labels
    ps = [piece(0, 1000), piece(1300, 1800, ends=(3, 4))]
    assert G.area_labels(ps, G.classify(ps, FakeCtx(barriers=["Major Railway"]), lambda n: n), FakeCtx()) is None


def test_area_labels_use_the_neighbourhood_when_two_streets_share_a_municipality():
    ctx = FakeCtx(muni=lambda pt: "North York", hood=lambda pt: "Alpha" if pt.x < 5000 else "Beta")
    ps = [piece(0, 1000), piece(12000, 12600, y=3000, ends=(3, 4))]
    assert G.area_labels(ps, G.classify(ps, ctx, lambda n: n), ctx) == ["Alpha, North York", "Beta, North York"]
    same = FakeCtx(muni=lambda pt: "North York", hood=lambda pt: "Alpha")
    assert G.area_labels(ps, G.classify(ps, same, lambda n: n), same) == ["Alpha, North York (1)", "Alpha, North York (2)"]


def test_committed_streets_labels_agree_between_the_index_and_the_lines_files():
    rows = json.loads((OUT / "index.json").read_text())["streets"]
    labelled = [r for r in rows if len(r) > 5]
    assert 60 <= len(labelled) <= 140
    for r in labelled:
        assert len(r[5]) == r[3] and all(isinstance(x, str) and x for x in r[5]), r[1]
        pieces = json.loads((OUT / f"lines-{S.chunk_key(r[1])}.json").read_text())[r[0]]
        assert [p["a"] for p in pieces] == r[5], r[1]
    by = {r[1]: r for r in rows}
    assert by["Morningside Ave"][5] == ["Scarborough", "Old Toronto", "Scarborough"]
    assert len(by["Yonge St"]) == 5 and "Marlee Ave" in by and len(by["Marlee Ave"]) == 5                        # a street of one area carries no labels


def test_take_slug_never_reuses_a_main_street_slug():
    from corridors import CORRIDORS
    taken = set(CORRIDORS)
    assert S.take_slug("yonge", taken) == "yonge-2"               # a clash with a main street slug gets the suffix: the main street keeps #street/yonge
    assert S.take_slug("yonge", taken) == "yonge-3"
    assert S.take_slug("yonge-st", taken) == "yonge-st"
    assert S.take_slug("yonge-st", taken) == "yonge-st-2"


def test_built_street_index_has_no_slug_equal_to_a_main_street():
    import json
    from pathlib import Path
    from corridors import CORRIDORS
    idx = json.loads((Path(__file__).parent.parent / "frontend" / "data" / "streets" / "index.json").read_text())["streets"]
    assert not {row[0] for row in idx} & set(CORRIDORS)
