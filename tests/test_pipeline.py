"""Pipeline tests. Run: pytest tests/  (uses committed frontend/data and offline synthetic rows)."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import tps  # noqa: E402

DATA = ROOT / "frontend" / "data" / "corridors"
# Known-length sanity bounds in metres (real-world distances, generous tolerance).
LENGTH_BOUNDS = {"yonge": (3000, 3700), "bloor": (8000, 9200), "queen": (7500, 8700)}


def raw(**kw):
    base = {"EVENT_UNIQUE_ID": "GO-1", "OCC_DATE": 1735707600000,  # 2025-01-01 00:00 Toronto (05:00 UTC)
            "OCC_HOUR": "17", "FATALITIES": 0, "INJURY_COLLISIONS": "NO", "FTR_COLLISIONS": "NO",
            "PD_COLLISIONS": "YES", "HOOD_158": "076", "LAT_WGS84": 43.65, "LONG_WGS84": -79.38,
            "AUTOMOBILE": "YES", "MOTORCYCLE": "NO", "PASSENGER": "NO", "BICYCLE": "NO", "PEDESTRIAN": "NO"}
    base.update(kw)
    return base


def test_normalize_dtypes_and_date():
    df = tps.normalize([raw()])
    r = df.iloc[0]
    assert r.date == "2025-01-01" and r.hour == 17 and r.dow == 3  # Wednesday, Sun=0
    assert r.hood == "076" and r.mapped
    assert r.auto is True and r.ped is False


def test_date_is_toronto_local_not_utc():
    # 2025-06-30 04:00 UTC == 2025-06-30 00:00 EDT. UTC-based code would also say 06-30,
    # but 2025-01-01 05:00 UTC must NOT roll back to 2024-12-31.
    assert tps.normalize([raw()]).iloc[0].date == "2025-01-01"


def test_unknown_flag_is_none_not_false():
    r = tps.normalize([raw(PEDESTRIAN="N/R", BICYCLE="N/R")]).iloc[0]
    assert r.ped is None and r.bike is None and r.auto is True


def test_unexpected_flag_value_raises():
    with pytest.raises(ValueError):
        tps.normalize([raw(PEDESTRIAN="MAYBE")])


def test_fatal_comes_from_fatalities_and_precedence():
    assert tps.normalize([raw(FATALITIES=1)]).iloc[0].sev == "fatal"  # injury flag is NO
    assert tps.normalize([raw(INJURY_COLLISIONS="YES", FTR_COLLISIONS="YES")]).iloc[0].sev == "injury"
    assert tps.normalize([raw(FTR_COLLISIONS="YES")]).iloc[0].sev == "ftr"
    assert tps.normalize([raw()]).iloc[0].sev == "pd"


def test_zero_coordinates_are_unmapped():
    df = tps.normalize([raw(LAT_WGS84=0.0, LONG_WGS84=0.0), raw(EVENT_UNIQUE_ID="GO-2")])
    assert list(df.mapped) == [False, True]
    s = tps.unmapped_summary(df)
    assert s["unmapped"] == 1 and s["total"] == 2 and s["unmapped_share"] == 0.5
    assert s["unmapped_by_sev"]["pd"] == 1 and s["unmapped_by_user"]["auto"] == 1


def corridor(slug, year=2025):
    """Geometry + one year, merged like frontend/js/data.js does."""
    base = DATA / slug
    geo = json.loads((base / "geometry.json").read_text())
    yr = json.loads((base / f"{year}.json").read_text())
    return {**geo, "year": yr["year"], "collisions": yr["collisions"], "stats": yr["stats"], "_year_doc": yr}


def all_slugs():
    return [c["slug"] for c in json.loads((DATA / "index.json").read_text())["corridors"]]


def built_years():
    """Every year that has been built (the keys of index.json years), e.g. [2024, 2025]."""
    return sorted(int(y) for y in json.loads((DATA / "index.json").read_text())["years"])


SLUG_YEARS = [(s, y) for s in all_slugs() for y in built_years()]


@pytest.mark.parametrize("slug,year", SLUG_YEARS)
def test_corridor_length_and_m_range(slug, year):
    d = corridor(slug, year)
    assert d["year"] == year
    if slug in LENGTH_BOUNDS:
        lo, hi = LENGTH_BOUNDS[slug]
        assert lo <= d["total_m"] <= hi
    assert d["total_m"] > 500
    assert d["line_m"][0] == 0 and abs(d["line_m"][-1] - d["total_m"]) < 1
    assert len(d["line"]) == len(d["line_m"])
    assert all(0 <= c["m"] <= d["total_m"] for c in d["collisions"])
    assert all(0 <= c["snap_m"] <= 25 for c in d["collisions"])
    assert d["stats"]["source_rows_matched"] == len(d["collisions"])
    assert len({c["id"] for c in d["collisions"]}) == len(d["collisions"])
    assert all(i["m"] >= 0 and i["m"] <= d["total_m"] for i in d["intersections"])


@pytest.mark.parametrize("slug,year", SLUG_YEARS)
def test_layout_geometry_once_and_year_files_slim(slug, year):
    geo = json.loads((DATA / slug / "geometry.json").read_text())
    yr = json.loads((DATA / slug / f"{year}.json").read_text())
    assert "collisions" not in geo and "line" not in yr and "intersections" not in yr
    assert yr["geometry_hash"] == geo["geometry_hash"]                   # every year was built on the same stored geometry
    assert (DATA / slug / f"{year}.json").stat().st_size < 2_000_000


def test_collision_types_in_output():
    for c in corridor("yonge")["collisions"]:
        assert c["sev"] in tps.SEVERITIES
        assert all(c[k] in (True, False, None) for k in tps.USERS)
        assert isinstance(c["hour"], int) and 0 <= c["hour"] <= 23


def test_yonge_bloor_collision_on_both_corridors():
    y = {c["id"] for c in corridor("yonge")["collisions"]}
    b = {c["id"] for c in corridor("bloor")["collisions"]}
    assert len(y & b) > 0


def test_every_registry_corridor_is_built_and_indexed():
    from corridors import CORRIDORS
    assert set(CORRIDORS) == set(all_slugs())
    for slug, spec in CORRIDORS.items():
        assert spec["names"] and len(spec["from_cross"]) >= 2 and len(spec["to_cross"]) >= 2   # corridors are exact street-name lists with from/to cross streets
        assert (DATA / slug / "geometry.json").exists() and (DATA / slug / "2025.json").exists()


def test_index_has_unmapped_breakdown_for_every_built_year():
    idx = json.loads((DATA / "index.json").read_text())
    assert {2020, 2021, 2022, 2023, 2024, 2025} <= set(built_years())        # the years built so far; later years are added one at a time
    assert built_years() == sorted(built_years())
    for year, y in idx["years"].items():
        assert y["unmapped"] == sum(y["unmapped_by_sev"].values()), year
        assert {"ped", "bike", "moto", "auto", "unknown"} == set(y["unmapped_by_user"]), year
        assert y["total"] > y["unmapped"] > 0
    assert set(LENGTH_BOUNDS) <= {c["slug"] for c in idx["corridors"]}
    assert all(c["years"] == built_years() for c in idx["corridors"])      # every corridor has a file for every built year
    assert idx["city"] == built_years()


def test_the_same_collisions_never_appear_in_two_years():
    """Adding 2024 must not have touched 2025 (and vice versa): event ids are unique per year file set."""
    seen = {}
    for slug in all_slugs()[:12]:
        for year in built_years():
            for c in corridor(slug, year)["collisions"]:
                assert seen.setdefault(c["id"], year) == year, (slug, c["id"])
                assert c["date"].startswith(str(year)), (slug, year, c["date"])


@pytest.fixture
def scratch(tmp_path, monkeypatch):
    """build_corridors pointed at a temp output + cache dir, with one real corridor's geometry in place."""
    import build_corridors as B
    import centreline as C
    from shapely.geometry import LineString
    monkeypatch.setattr(B, "OUT", tmp_path / "out")
    monkeypatch.setattr(B, "CACHE", tmp_path / "cache")
    geo = json.loads((DATA / "yonge" / "geometry.json").read_text())
    x, y = C.TO_UTM.transform(*zip(*geo["line"]))
    line = LineString(list(zip(x, y)))
    return B, C, {"hash": "h1", "line": line, "stitched": False}, geo


def synthetic_df(geo, year, n=3):
    lon, lat = geo["line"][len(geo["line"]) // 2]
    return tps.normalize([raw(EVENT_UNIQUE_ID=f"GO-{year}-{i}", LAT_WGS84=lat, LONG_WGS84=lon) for i in range(n)])


def test_adding_a_year_never_touches_existing_year_files(scratch):
    B, C, g, geo = scratch
    B.build_year("yonge", g, synthetic_df(geo, 2025, 3), 2025)
    f25 = B.OUT / "yonge" / "2025.json"
    before = (f25.read_bytes(), f25.stat().st_mtime_ns)
    B.build_year("yonge", g, synthetic_df(geo, 2024, 5), 2024)
    assert (B.OUT / "yonge" / "2024.json").exists()
    assert (f25.read_bytes(), f25.stat().st_mtime_ns) == before
    assert len(json.loads(f25.read_text())["collisions"]) == 3
    assert len(json.loads((B.OUT / "yonge" / "2024.json").read_text())["collisions"]) == 5


def test_year_file_current_only_for_same_geometry_hash(scratch):
    B, C, g, geo = scratch
    assert not B.year_is_current("yonge", 2025, "h1")                      # nothing built yet
    B.build_year("yonge", g, synthetic_df(geo, 2025), 2025)
    assert B.year_is_current("yonge", 2025, "h1")                          # skipped on re-run
    assert not B.year_is_current("yonge", 2025, "other")                   # geometry changed -> rebuild
    assert not B.year_is_current("yonge", 2024, "h1")                      # other year absent


def test_stitched_geometry_is_cached_until_forced(scratch, monkeypatch):
    B, C, g, geo = scratch
    spec = B.CORRIDORS["yonge"]
    h = B.spec_hash(spec)
    (B.OUT / "yonge").mkdir(parents=True)
    (B.OUT / "yonge" / "geometry.json").write_text(json.dumps({"schema": B.GEOMETRY_SCHEMA}))
    B.CACHE.mkdir(parents=True)
    (B.CACHE / "yonge.json").write_text(json.dumps({"hash": h, "coords": [list(p) for p in g["line"].coords]}))

    def no_loader():
        raise AssertionError("cache hit must not load the Centreline")

    hit = B.get_geometry("yonge", False, no_loader)
    assert hit["hash"] == h and not hit["stitched"]
    with pytest.raises(AssertionError):                                    # --force goes back to the source
        B.get_geometry("yonge", True, no_loader)
    (B.OUT / "yonge" / "geometry.json").write_text(json.dumps({"schema": B.GEOMETRY_SCHEMA - 1}))
    with pytest.raises(AssertionError):                                    # older geometry schema -> re-stitch, hash unchanged
        B.get_geometry("yonge", False, no_loader)
    (B.OUT / "yonge" / "geometry.json").write_text(json.dumps({"schema": B.GEOMETRY_SCHEMA}))
    stale = json.loads((B.CACHE / "yonge.json").read_text()); stale["hash"] = "old"
    (B.CACHE / "yonge.json").write_text(json.dumps(stale))
    with pytest.raises(AssertionError):                                    # registry entry changed -> re-stitch
        B.get_geometry("yonge", False, no_loader)


def test_spec_hash_ignores_display_name_but_not_extent():
    import build_corridors as B
    a = {"name": "A", "extent": "x", "names": ["N"], "from_cross": ["N", "F"], "to_cross": ["N", "T"]}
    assert B.spec_hash(a) == B.spec_hash({**a, "name": "B", "extent": "y"})
    assert B.spec_hash(a) != B.spec_hash({**a, "to_cross": ["N", "U"]})
    assert B.spec_hash(a) != B.spec_hash({**a, "bridges": [{"names": ["X"]}]})


def test_find_intersection_prefers_exact_street_set():
    import centreline as C
    from shapely.geometry import Point
    ixs = {1: {"desc": "A / B", "tokens": ["A", "B"], "pt": Point(0, 0)},
           2: {"desc": "A / B / Ramp", "tokens": ["A", "B", "Ramp"], "pt": Point(1, 1)},
           3: {"desc": "A / C", "tokens": ["A", "C"], "pt": Point(2, 2)},
           4: {"desc": "A / C", "tokens": ["A", "C"], "pt": Point(3, 3)}}
    assert C.find_intersection(ixs, ["A", "B"]) == 1            # exact set wins over the ramp node
    assert C.find_intersection(ixs, ["A", "B", "Ramp"]) == 2
    with pytest.raises(ValueError):                              # two identical nodes: still ambiguous, fail loudly
        C.find_intersection(ixs, ["A", "C"])
    with pytest.raises(ValueError):
        C.find_intersection(ixs, ["A", "Z"])


def test_lines_file_has_every_corridor_simplified_and_keeps_the_endpoints():
    import math
    idx = json.loads((DATA / "index.json").read_text())
    lines = json.loads((DATA / "lines.json").read_text())
    feats = {f["properties"]["slug"]: f for f in lines["features"]}
    assert set(feats) == {c["slug"] for c in idx["corridors"]}
    assert (DATA / "lines.json").stat().st_size < 60_000
    for slug, f in feats.items():
        co = f["geometry"]["coordinates"]
        full = json.loads((DATA / slug / "geometry.json").read_text())["line"]
        assert len(co) >= 2 and len(co) <= len(full)
        assert f["properties"]["name"] and f["properties"]["extent"]
        for a, b in ((co[0], full[0]), (co[-1], full[-1])):                   # simplification never moves the ends (they are where a corridor starts and stops)
            assert math.hypot((a[0] - b[0]) * 80000, (a[1] - b[1]) * 111000) < 2.0, slug
        assert all(-79.7 < x < -79.0 and 43.5 < y < 44.0 for x, y in co)


def test_index_carries_unfiltered_collision_counts_per_corridor_and_year():
    idx = json.loads((DATA / "index.json").read_text())
    for c in idx["corridors"]:
        for y in c["years"]:
            yr = json.loads((DATA / c["slug"] / f"{y}.json").read_text())
            assert c["counts"][str(y)] == len(yr["collisions"]) == yr["stats"]["source_rows_matched"]


NULL_FLAGS = dict(INJURY_COLLISIONS=None, FTR_COLLISIONS=None, PD_COLLISIONS=None, AUTOMOBILE=None, MOTORCYCLE=None, PASSENGER=None, BICYCLE=None, PEDESTRIAN=None)


def test_all_null_flags_are_not_recorded_and_severity_comes_from_fatalities():
    """Four raw rows (one each in 2016, 2017, 2021 and 2022) have JSON null, not 'N/R', in every flag column and FATALITIES = 1.
    Road-user flags are unknown (None, never False) and the severity is fatal from FATALITIES alone (never from the injury flag)."""
    r = tps.normalize([raw(FATALITIES=1, **NULL_FLAGS)]).iloc[0]
    assert r.sev == "fatal"
    assert r.ped is None and r.bike is None and r.moto is None and r.auto is None
    # the same flags on a row without fatalities: nothing says it was an injury, a hit-and-run or only damage, so it falls to the lowest severity
    assert tps.normalize([raw(FATALITIES=0, **NULL_FLAGS)]).iloc[0].sev == "pd"
    # null and 'N/R' mean the same thing, in one frame
    df = tps.normalize([raw(EVENT_UNIQUE_ID="a", FATALITIES=1, **NULL_FLAGS), raw(EVENT_UNIQUE_ID="b", FATALITIES=1, **{**NULL_FLAGS, "PEDESTRIAN": "N/R"})])
    assert df.ped.tolist() == [None, None] and df.sev.tolist() == ["fatal", "fatal"]


def test_the_real_null_flag_rows_are_fatal_and_unknown_in_the_committed_city_files():
    """When the raw downloads are present: the four known rows are fatal and have no road-user flag set in the city file's mask for their year."""
    for year in (2016, 2017, 2021, 2022):                                           # found by their flags, not by event number: exactly one such row in each of these years
        path = ROOT / "scripts" / "data" / "raw" / f"tps_{year}.json"
        if not path.exists():
            pytest.skip("raw TPS downloads are not in the repository")
        rows = [x for x in json.loads(path.read_text()) if x["INJURY_COLLISIONS"] is None and x["PEDESTRIAN"] is None]
        assert len(rows) == 1, year
        row = rows[0]
        assert row["INJURY_COLLISIONS"] is None and row["PEDESTRIAN"] is None and (row["FATALITIES"] or 0) > 0
        out = tps.normalize([row]).iloc[0]
        assert out.sev == "fatal" and out.ped is None and out.bike is None and out.moto is None and out.auto is None
# ---- traffic counts (scripts/build_traffic.py) ----
import pandas as pd  # noqa: E402
import build_traffic as BT  # noqa: E402


def tmc(**kw):
    base = {"centreline_type": 2, "count_date": "2024-10-15", "count_duration": "14", "total_vehicle": 8400, "centreline_id": 111}
    base.update(kw)
    return base


def test_weekday_estimate_uses_the_measured_shares():
    assert BT.daily_weekday(8400, 1) == pytest.approx(8400 / 0.84)                 # 14 hours: 06:00-20:00 is 0.84 of a weekday
    assert BT.daily_weekday(6048, 0) == pytest.approx(6048 / 0.60 / 0.84)          # 8 hours are 0.60 of the 14


def test_every_count_is_kept_or_logged_with_a_reason():
    df = pd.DataFrame([
        tmc(),                                                           # kept: Tuesday, 14 hours
        tmc(count_date="2013-05-08", count_duration="8R", total_vehicle=6000, centreline_id=222),      # kept (2013 is inside the window kept from 2011), Wednesday
        tmc(centreline_type=1),                                          # midblock
        tmc(count_date="2009-05-05"),                                    # before 2011
        tmc(count_duration="4"),                                         # not 8 or 14 hours
        tmc(total_vehicle=0),                                            # nothing counted
        tmc(centreline_id=999),                                          # no mapped collision there: no panel
        tmc(count_date="not a date"),
    ])
    counts, tally = BT.build(df, {111, 222})
    assert tally["rows in the City's file"] == 8 and tally["kept"] == 2
    assert sum(v for k, v in tally.items() if k not in ("kept", "rows in the City's file")) + tally["kept"] == 8
    assert counts[111] == [[2024, 2, 1, 10000]]                         # JS weekday: Tuesday = 2
    assert counts[222] == [[2013, 3, 0, round(6000 / 0.6 / 0.84)]]


def test_committed_traffic_file_has_the_known_lake_shore_jameson_counts():
    doc = json.loads((ROOT / "frontend" / "data" / "traffic.json").read_text())
    assert doc["v"] == 1 and doc["factors"] == {"eight_of_fourteen": 0.6, "fourteen_of_weekday": 0.84}
    assert [c[0] for c in doc["counts"]["13468970"]] == [2013, 2017, 2017]                # latest count 2017
    assert doc["counts"]["13468970"][1] == [2017, 2, 0, 20813]                            # Tuesday 3 Oct 2017, 8 hours, 20,813 weekday vehicles
