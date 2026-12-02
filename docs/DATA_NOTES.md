# Data notes

Produced by `python3 scripts/recon_tps.py --year 2025` on 2026-11-18. Raw downloads are in
`scripts/data/raw/` (gitignored). Re-run the script to refresh every number below.

## Data provenance (verified 2026-11-23: all official sources, no third-party mirrors)

| Data | Where it comes from | Publisher / licence |
|---|---|---|
| Centreline (street segments) | City of Toronto Open Data, CKAN package `toronto-centreline-tcl`, resource "Centreline - Version 2 - 4326.geojson". Public page: https://open.toronto.ca/dataset/toronto-centreline-tcl/ | City of Toronto, Information & Technology. Open Government Licence – Toronto. Refreshed daily |
| Centreline intersections | City of Toronto Open Data, CKAN package `intersection-file-city-of-toronto`, resource "Centreline Intersection - 4326.geojson". Public page: https://open.toronto.ca/dataset/intersection-file-city-of-toronto/ | City of Toronto, Information & Technology. Open Government Licence – Toronto. Refreshed daily |
| Traffic collisions | Toronto Police Service ArcGIS Feature Service "Traffic Collisions Open Data (ASR-T-TBL-001)" (`services.arcgis.com/S9th0jAJ7bqgIRjw/.../Traffic_Collisions_Open_Data/FeatureServer/0`); organisation "Toronto Police Service", item owner `TorontoPoliceService`, copyright text "Toronto Police Service" | Toronto Police Service. Ontario Open Government Licence |
| City outline | City of Toronto Open Data, CKAN package `former-municipality-boundaries`, resource "Former Municipality Boundaries Data - 4326.geojson" (the six former municipalities tile the City; `scripts/build_boundary.py` unions them in EPSG:26917 and simplifies to 15 m). Public page: https://open.toronto.ca/dataset/former-municipality-boundaries/ | City of Toronto. Open Government Licence – Toronto. Output: `frontend/data/boundary.json` (20 KB, 971 vertices, 641.6 km², bounds -79.639..-79.116, 43.581..43.856) |

- **How the Centreline files are fetched** (`scripts/centreline.py`): the package metadata is read from the City's CKAN API at `https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=<package>`
  (this host is the API behind open.toronto.ca) and the resource URL it returns is downloaded; that URL is on the same host. Nothing is taken from a mirror, a copy on another site or a third-party package.
- **Checked on 2026-11-23:** the API and both public dataset pages answer with HTTP 200; the publisher and licence above are what the API reports.
- **Refreshed on 2026-11-23** (the copy of 2026-11-18 was older than the City's daily refresh of 2026-11-20). Diff old → new, by `CENTRELINE_ID` / `INTERSECTION_ID`:
  Centreline 64,382 → 64,384 segments (3 added, 1 removed: all `Martin Goodman Trl` / `Balmy Beach Park Trl` trail segments around one new trail intersection; no attribute changes on existing segments; 1 changed geometry);
  intersections 44,153 → 44,154 ids (new id 60090439 `Balmy Beach Park Trl / Martin Goodman Trl`; the description of `Fir Ave` (30043301) gained ` / Balmy Beach Park Trl`).
  **Effect on our outputs: none.** All 56 corridors were re-stitched and the 2025 year files, geometry, `lines.json` and both 2025 city files came out byte-identical (no street named in a corridor changed; no 2025 collision moved to the new node).
  Fetched files: Centreline 93,293,029 bytes, intersections 33,885,251 bytes.
- The pipeline never re-downloads a file that exists, so the Centreline only changes when the raw files are deleted and the pipeline re-run. A refresh can move corridor lines and intersection ids slightly, so do it deliberately
  (delete the two raw files and `scripts/data/cache/geometry/`, rebuild corridors and the city files for every built year, diff the outputs, run the tests).
- **The Centreline is a current snapshot.** Collisions of earlier years are snapped to today's street network. For arterials this is negligible; a street built or renamed after a collision year would not match that year's collisions exactly.

## Open-data snapshots used (checked 2026-11-25)

Titles are the portal titles on open.toronto.ca (CKAN `title`); all five are licensed Open Government Licence – Toronto. "Downloaded" is the date of our local raw file (`scripts/data/raw/`); the portal refreshes some of these daily, so the portal date can be newer than ours.

| Portal title | CKAN package | Downloaded (local file) | Portal last refreshed | Used for |
|---|---|---|---|---|
| Toronto Centreline (TCL) | `toronto-centreline-tcl` | 2026-11-22 (`centreline_4326.geojson`) | 2026-11-24 | streets, corridors, any street, snapping |
| Intersection File - City of Toronto | `intersection-file-city-of-toronto` | 2026-11-22 (`intersections_4326.geojson`) | 2026-11-25 | intersection ids and names (resource "Centreline Intersection") |
| Former Municipality Boundaries | `former-municipality-boundaries` | 2026-11-23 (`former_municipalities_4326.geojson`) | 2026-11-24 | city outline, area labels |
| Neighbourhoods | `neighbourhoods` | 2026-11-24 (`neighbourhoods_4326.geojson`, 158 areas) | 2026-11-24 | area labels |
| Traffic Volumes - Multimodal Intersection Turning Movement Counts (URL slug `traffic-volumes-at-intersections-for-all-modes`) | same | 2026-11-24 (`tmc_summary_data.csv`) | 2026-11-24 | `frontend/data/traffic.json`; not visible while `TRAFFIC_RATES` is off |

"Centreline intersections" in the code is the portal's "Intersection File - City of Toronto" (confirmed by the package id `intersection-file-city-of-toronto`; its geojson resource is named "Centreline Intersection"). The collision years are a separate source (TPS; see the table below). Both City files were newer on the portal than our copies when checked: rebuild with `--force` and compare counts before launch if the owner wants the latest.

## Years fetched from TPS (raw, `scripts/data/raw/tps_<year>.json`, gitignored)

All twelve years (2014–2025) normalise with `scripts/tps.py` without any unexpected flag value (the encodings did not change between 2014 and 2025), have all dates inside their year and no missing hours.

| Year | Records | Mapped | Unmapped | Built in the repo |
|---|--:|--:|--:|---|
| 2014 | 64,596 | 53,611 | 10,985 (17.0%) | corridors + city file (2026-11-23) |
| 2015 | 67,265 | 58,853 | 8,412 (12.5%) | corridors + city file (2026-11-23) |
| 2016 | 69,669 | 62,010 | 7,659 (11.0%) | corridors + city file (2026-11-23) |
| 2017 | 74,209 | 64,401 | 9,808 (13.2%) | corridors + city file (2026-11-23) |
| 2018 | 79,271 | 64,077 | 15,194 (19.2%) | corridors + city file (2026-11-23) |
| 2019 | 82,832 | 64,988 | 17,844 (21.5%) | corridors + city file (2026-11-23) |
| 2020 | 44,738 | 36,415 | 8,323 (18.6%) | corridors + city file (2026-11-23) |
| 2021 | 43,745 | 35,699 | 8,046 (18.4%) | corridors + city file |
| 2022 | 59,173 | 48,707 | 10,466 (17.7%) | corridors + city file |
| 2023 | 67,544 | 57,150 | 10,394 (15.4%) | corridors + city file |
| 2024 | 70,181 | 58,717 | 11,464 (16.3%) | corridors + city file |
| 2025 | 67,551 | 56,969 | 10,582 (15.7%) | corridors + city file |

The TPS layer holds 2014–2026; **2014–2025 are all built** (2026 is an incomplete year and is not built). Corridor coverage (share of mapped collisions within 25 m of a corridor) is 61.6–63.5% in every year, so the 56 corridors chosen on 2025 data represent the whole history equally well. Severity split of the **mapped** rows (fatal / injury / fail to remain / property damage): 2014 48 / 7,620 / 9,427 / 36,516 · 2015 62 / 9,127 / 10,204 / 39,460 · 2016 74 / 10,297 / 10,951 / 40,688 ·
2017 58 / 10,284 / 11,023 / 43,036 · 2018 65 / 9,031 / 11,103 / 43,878 · 2019 59 / 7,865 / 10,413 / 46,651 · 2020 38 / 4,542 / 4,535 / 27,300 · 2021 57 / 4,666 / 5,287 / 25,689 · 2022 43 / 5,361 / 4,528 / 38,775 ·
2023 44 / 7,544 / 11,522 / 38,040 · 2024 43 / 9,093 / 12,499 / 37,082 · 2025 39 / 8,616 / 12,033 / 36,281.

## Comparability across years: the fail-to-remain "jump" of 2023 is a recovery (investigated 2026-11-23)

**What the data shows** (all records, severity rule fatal > injury > fail to remain > property damage):

| Year | Fail to remain | share of all | Injury | Property damage | Total |
|---|--:|--:|--:|--:|--:|
| 2014 | 11,394 | 17.6% | 8,757 | 44,394 | 64,596 |
| 2015 | 11,677 | 17.4% | 10,243 | 45,280 | 67,265 |
| 2016 | 12,317 | 17.7% | 11,329 | 45,947 | 69,669 |
| 2017 | 12,500 | 16.8% | 11,475 | 50,172 | 74,209 |
| 2018 | 12,931 | 16.3% | 10,512 | 55,762 | 79,271 |
| 2019 | 12,675 | 15.3% | 9,228 | 60,866 | 82,832 |
| 2020 | **5,410** | 12.1% | 5,234 | 34,054 | 44,738 |
| 2021 | **6,217** | 14.2% | 5,413 | 32,057 | 43,745 |
| 2022 | **5,150** | 8.7% | 6,053 | 47,922 | 59,173 |
| 2023 | 13,111 | 19.4% | 8,599 | 45,789 | 67,544 |
| 2024 | 14,526 | 20.7% | 10,645 | 44,965 | 70,181 |
| 2025 | 13,913 | 20.6% | 10,010 | 43,589 | 67,551 |

- **2020–2022 is the anomaly, not 2023.** Fail-to-remain was 11–13k a year from 2014 to 2019, fell by more than half in March 2020 (monthly: Feb 935 → Mar 523 → Apr 245, while property damage fell from 4,416 to 1,017 in the same months)
  and stayed there for almost three years. It recovered gradually from December 2022 (586) through spring 2023 (898 in March, 1,074 in April, 1,258 in June) and has been flat at about 1,200–1,300 a month since,
  the same level as 2018–2019 (about 1,050 a month). Injury collisions follow the same shape more weakly (a low 2020–2022, back to the 2015–2019 level by 2024).
- **Not a local or one-off effect:** every one of the 17 divisions has 1.9–4.1 times more fail-to-remain records in 2023 than in 2022 (the record count as a whole grew 14%); hour-of-day and day-of-week profiles are unchanged; the share with coordinates is the same (88%); the event-id format is identical;
  no column was added or removed between years. So it is not a change in how the flags are encoded. (One related shift: records flagged both fail-to-remain and property damage fall from about 1,600–1,800 a year in 2020–2022 to 189 in 2025, so how the two flags are combined did change, but that is far too small to explain the 8,000 extra fail-to-remain records.)
- **The cause is not documented.** The TPS dataset description, the TPS procedures and the searches run found no notice of a methodology change. What the evidence fits best is a change in how fail-to-remain occurrences were *reported or recorded* from March 2020 and its reversal during 2023, not a change in driving:
  a "fail to remain" occurrence is typically a parked or damaged vehicle whose owner reports it afterwards, and TPS directs those reports to a Collision Reporting Centre in person (TPS procedure on fail-to-remain; its COVID-19 service page lists Collision Reporting Centre hours), which the pandemic restrictions would have reduced.
  **This is a hypothesis, not a finding**: confirm it with the Toronto Police Service open-data / analytics contact before stating a cause anywhere visitors can read it.
- A precedent exists: the City's Vision Zero pages note that TPS tightened its reportable-collision criteria in 2014 and that years before and after are not directly comparable.
- Property damage also steps down after 2019 (60,866 → 44,000–48,000 from 2022 on) and 2020–2021 are COVID years with far less travel, so the other categories are not fully comparable across these periods either.

**What this means for the app:**
- Treat **three regimes** as not directly comparable: 2014–2019, 2020–2022 (pandemic, fail-to-remain and property damage under-recorded) and 2023 onward. 2023 vs 2022 is not a "increase in hit-and-runs".
- A trend chart should not default to fail-to-remain or to "all collisions". Default to **fatal + injury** (most robust, least affected by reporting practice), show fail-to-remain and property damage separately, and mark 2020–2022 with a visible note.
- Year-over-year comparisons of the parking-lot flag (which uses the fail-to-remain share) have the same limitation: a 2020–2022 intersection looks less "car park-like".

## Year used for the figures below: **2025**

2025 is the latest complete year (rows through 2025-12-31; 2026 ends 2026-09-30). Confirmed.

## 1. TPS Traffic Collisions

- Endpoint: `https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Traffic_Collisions_Open_Data/FeatureServer/0`
- `maxRecordCount` = 2000 → paginate with `resultOffset` + `orderByFields=OBJECTID`;
  `exceededTransferLimit` signals more. 2025 = 34 pages.
- Server-side filter `OCC_YEAR='2025'` works (`OCC_YEAR` is a **string**).
- Layer geometry is Web Mercator, but `LAT_WGS84` / `LONG_WGS84` attributes are WGS84. Use the attributes.
  (Query with `returnGeometry=false`.)

### Fields and dtypes (all 21 verified; no nulls in 2025)

| Field | Type | Notes |
|---|---|---|
| `OBJECTID` | OID | pagination key |
| `EVENT_UNIQUE_ID` | string | unique per row (67,551 / 67,551); a `GO-` prefix followed by digits |
| `OCC_DATE` | date (epoch ms) | **Toronto-local midnight stored as UTC** (04:00/05:00 UTC). Convert with `tz_convert('America/Toronto')`, never read the UTC date. |
| `OCC_YEAR`, `OCC_MONTH`, `OCC_DOW`, `OCC_HOUR` | string | `OCC_HOUR` is `'0'`–`'23'`, no zero padding. DOW/month are English names; DOW agrees 100% with the local date. |
| `DIVISION` | string | `D11`…`D55`, plus `NSA` (9,094) |
| `FATALITIES` | int | 0/1/2/3 → 67,512 / 37 / 1 / 1 (42 deaths across 39 rows) |
| `INJURY_COLLISIONS`, `FTR_COLLISIONS`, `PD_COLLISIONS` | string | `YES` / `NO` |
| `AUTOMOBILE`, `MOTORCYCLE`, `PASSENGER`, `BICYCLE`, `PEDESTRIAN` | string | `YES` / `NO` / **`N/R`** (225 rows, "not recorded"; identical set of rows for all five) |
| `HOOD_158`, `NEIGHBOURHOOD_158` | string | zero-padded `'001'`; `'NSA'` for 10,582 rows (= the no-coordinate rows) |
| `LAT_WGS84`, `LONG_WGS84` | double | see §Coordinates |

Not in this dataset: no street names, no road class, no injury severity per person. The cyclist flag is `BICYCLE`.

### Years available and record counts

| 2014 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | **2025** | 2026 (partial) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 64,596 | 67,265 | 69,669 | 74,209 | 79,271 | 82,832 | 44,738 | 43,745 | 59,173 | 67,544 | 70,181 | **67,551** | 50,318 (to 30 Sep) |

2025 per month: 4,902 (Mar) – 6,201 (Feb), no gaps.

### Coordinates (2025)

- Null: **0**. Outside Toronto bbox: **0**.
- **(0, 0) placeholder: 10,582 rows = 15.67%.** Always exactly `(0.0, 0.0)` in both fields. These are the "not mapped" records. Share by year: 2014 10,985 · 2018 15,194 · 2019 17,844 · 2022 10,466 · 2023 10,394 · 2024 11,464 · 2025 10,582 · 2026 7,553 (stable at ~15–17% of rows in recent years).
- Usable rows: 56,969 at **9,990 distinct coordinate pairs** (≈ number of intersections with a collision). Busiest single point: 256 collisions.
- Snapping confirmed: distance to nearest Centreline intersection node (EPSG:26917) median 1.4 m, p90 7.8 m, p99 35.5 m, max 274 m. Within 5 m: 82.6%; within 25 m: 98.6%; within 50 m: 99.6%.
  So most points sit on a node, but ~1.4% are >25 m from any node (mid-block / private-road snapping). `MAX_SNAP_M = 25` is measured to the **corridor line**, not to nodes, so this is a hint only; the pipeline logs every drop.
- **Where the collision points sit (2025, `scripts/analyse_node_types.py`, 2026-11-27).** Of the 56,969 mapped points, measured to the nearest City intersection node: 97.0% are within 25 m of a node where 3 or more Centreline segments meet (93.6% counting only street segments, not laneways, walkways or trails), 0.8% at a node with only 2 segments, 0.8% at laneway/walkway/trail/access-road-only nodes, 1.4% further than 25 m from any node, 0.0% at dead ends. 82.6% are within 5 m of a node. This is the basis of the About page sentence "Almost every collision in the police data is located at an intersection (about 97% in 2025), so a collision shown at an intersection may have happened nearby, for example mid-block." We have no police statement on how locations are produced, so the site never says TPS moves, offsets or snaps them; "snapped" only describes our own counting rule (nearest node within 25 m).
- **Unmapped breakdown (2025, 10,582 rows):** by severity: fatal 0 · injury 1,394 · ftr 1,880 · pd 7,308 (all 39 fatal collisions are mapped); by road user (`YES`): pedestrian 106 · bicycle 41 · motorcycle 30 · automobile 10,465 · unknown (`N/R`) 55.
- Caveat to show in UI: "unmapped" is ~16% of all collisions, so every corridor total is a lower bound.

### Severity encoding

There is no single severity field. Flags are not mutually exclusive but nearly are. 2025 combinations:
`pd` 43,589 · `ftr` 13,724 · `injury` 9,966 · `ftr+pd` 189 · `fatal` 38 · `injury+ftr` 28 · `injury+pd` 15 · `injury+ftr+pd` 1 · `fatal+injury` 1.
Every row has at least one. **Worst-severity precedence used:** fatal (`FATALITIES>0`) > injury > fail-to-remain > property damage.
Note: `FATALITIES>0` rows mostly do **not** have `INJURY_COLLISIONS=YES`, so derive fatal from `FATALITIES`, not from the injury flag.

### Road-user flags

`YES` / `NO` / `N/R`. **Decision: `N/R` = unknown, kept distinct from false** (tri-state `true`/`false`/`null`); filters match `true` only; 225 rows are unknown. 242 rows have none of auto/motorcycle/bike/pedestrian = `YES`.

**JSON null in all flags (found by the independent data validation, 2026-11-24).** Four raw rows have a JSON `null`, not `"N/R"`, in every flag column (`INJURY_COLLISIONS`, `FTR_COLLISIONS`, `PD_COLLISIONS` and the road-user flags), all with `FATALITIES = 1`: one row each in 2016, 2017, 2021 and 2022 (individual event numbers are not listed in the public documents). The validation report counted these four; an earlier note said three (2016, 2017, 2021), the 2022 row is the fourth. `scripts/tps.py` treats null like `N/R` (road-user flags unknown, `null`, never false) and takes the severity from `FATALITIES` (fatal, never taken from the injury flag). They are counted in the "not recorded" total of their year. Test: `tests/test_pipeline.py::test_all_null_flags_are_not_recorded_and_severity_comes_from_fatalities` (and the same four real rows when the raw downloads are present).
2025 `YES` counts: automobile 66,751 · passenger 12,556 · pedestrian 1,595 · bicycle 1,271 · motorcycle 275.

## 2. Centreline (TCL) – main streets

- Resource: CKAN package `toronto-centreline-tcl`, "Centreline - Version 2 - 4326.geojson" (64,382 features, all `MultiLineString`, ~one segment per block). 2952 (MTM) variants also exist; we reproject to 26917 ourselves.
- Name field: **`LINEAR_NAME_FULL`** (also `LINEAR_NAME`, `LINEAR_NAME_TYPE`, `LINEAR_NAME_DIR`). Class field: **`FEATURE_CODE_DESC`** (Major Arterial 5,834 · Minor Arterial 3,546 · Collector 6,356 · Local 24,832 · Expressway 1,189 · …). Also `JURISDICTION`, `ONEWAY_DIR_CODE`, `FROM_INTERSECTION_ID`, `TO_INTERSECTION_ID` (usable for graph stitching).
- Names are exact-match friendly but have E/W suffixes and many look-alikes. Use **exact** names, never prefix match:
  - Yonge: `Yonge St` (214 segments; 211 Major Arterial + 3 Minor). Beware `Yonge-University Subway`, `Yonge Blvd`, and 401 ramps.
  - Bloor: `Bloor St W` (195), `Bloor St E` (17). Beware `Bloor-Danforth Subway`, `Bloor Ramp`.
  - Queen: `Queen St W` (74), `Queen St E` (132), class is a **mix** of Major (112), Minor (91), Collector (3). Beware `Queen's Park*`, `Queens Quay W/E`, `Queensway`.
  - So: filter by name **and** accept Major/Minor Arterial/Collector, not Major only.
- Streets ARE split into many segments (≈200 each over their whole length), and the whole-city street does **not** merge into one line: `linemerge` of all exact-name arterial segments gives Yonge **9** parts, Bloor **13**, Queen **8** (before applying from/to extents; includes branches, jogs and duplicated dual segments). Total length 17.8 / 18.4 / 14.3 km. → the pipeline needs the extent clip plus graph shortest-path stitching, as PLAN.md says.
- 2025 collisions within 25 m of those full-length lines: Yonge 1,841 · Bloor 1,276 · Queen 1,060 (upper bound before extent clipping; overlap at crossings is expected).

## 3. Centreline intersections

- Resource: CKAN package `intersection-file-city-of-toronto`, "Centreline Intersection - 4326.geojson", 46,295 features, `MultiPoint` geometry.
- Name field: **`INTERSECTION_DESC`**, slash-separated list of all streets meeting there, e.g. `Bloor St E / Yonge St / Bloor St W`. Non-street nodes carry just one name (e.g. `Grand Avenue Park Trl`). Id field `INTERSECTION_ID` matches `FROM/TO_INTERSECTION_ID` on the centreline.
- Label generation needs to pick the cross-street(s) other than the corridor's own street(s).

## 4. KSI ↔ main dataset join

- KSI service: `.../TOTAL_KSI/FeatureServer/0` (person-level rows; 52 fields incl. `ACCNUM`, `INDEX_`, `ACCLASS`, `INJURY`, `LIGHT`, `RDSFCOND`, `INVAGE`, `INVTYPE`, `DRIVACT`, `SPEEDING`, `ALCOHOL`, …).
- **Does not join on event ID.** KSI has no `EVENT_UNIQUE_ID`; `ACCNUM` is a ten-digit number, TPS IDs are `GO-` followed by digits. No other shared key.
- **KSI ends 2023-12-29**, so it has zero rows for 2025. Not usable for 2025 at all.
- Fallback test on 2023 (695 KSI person rows → 298 events → sample of 100): matching on local date + hour + coordinates rounded to 3 dp found a unique candidate for **67%**, ambiguous for 0%, unmatched 33%. Likely causes: KSI coordinates are not snapped the same way, and TPS (0,0) rows. A fuzzy join is possible but is not reliable enough to rely on.
- Verdict: KSI deep-dive charts would need either a fuzzy join with a visible match rate, or a standalone KSI view. Nothing in the app depends on KSI.

## 5. Implications for the pipeline

1. Use `--year 2025`.
2. `scripts/tps.py` normalises: epoch-ms → Toronto-local date, `OCC_HOUR` str→int, `YES/NO/N/R` → true/false/null, severity precedence, `(0,0)` → unmapped, `HOOD_158` kept as string.
3. ~16% of rows are unmapped. Report the city-wide total in the log, `index.json` and the footer (not per corridor: they have no location).
4. Corridor build: exact street names + Major/Minor/Collector, extent clip, then graph stitching.

## 6. Decisions (2026-11-18)

- Figures here use 2025. Unmapped counted once city-wide in `index.json` (with severity and road-user breakdown); footer shows the not-mapped share.
- `N/R` is unknown, not false. Corridors defined by exact street-name lists. `MAX_SNAP_M` stays 25 m and each collision stores `snap_m`.
- KSI is not used.

## City outline and route coverage (2026-11-23)

- **Used for:** the route coverage note (a stretch of route outside the City has no collision data), limiting route start/end points to the City, and (later) the "data ends at the city limits" note on the map.
- **Check against the collision data (2025 city file):** of 9,620 intersections with collisions, 9,601 are inside the simplified outline and 19 (113 of 56,155 collisions) fall just outside it: they sit on the boundary itself (boundary roads) and are within 30 m of the outline. A route counts as "outside" only when it is more than 30 m beyond the outline, so boundary roads are not wrongly flagged (`outsideCity()` in `frontend/js/boundary.js`; tested).
- **400-series highways and the QEW** are found from the routing service's step `ref` (e.g. "401") or name ("Highway 401 Collector", "Queen Elizabeth Way"). The Gardiner Expressway and the Don Valley Parkway are City roads and are covered.
- **A route over or under a highway:** surface intersections under an overpass are within 25 m of the route's line, but are not on the route. Nothing is counted inside a no-data stretch (`buildRouteDoc` drops it), so those are not mixed in.
- **Route counting rule:** intersections of the city file within 25 m of the route line, each once, at the distance along the route of its nearest point; collisions located more than the snap distance from any intersection are included when within 25 m of the line. A route drawn exactly along the Yonge street line reproduces the street view's 2025 count (426) and its severity split exactly (tested). Same snapping caveat as the street view: a collision is counted at the nearest intersection.

## Comparison with official fatality figures (checked 2026-11-24; `validation/validate.py`, check 9)

Both dashboards were read manually by the maintainer on 2026-11-24 (2022–2025 only). The dataset figure is the **sum of `FATALITIES`** (people killed); the number of fatal *collisions* is lower (2025: 39 collisions, 42 people).

**City of Toronto Vision Zero dashboard (primary comparison), people killed:**

| Year | Dataset | City | City − dataset | Result |
|--:|--:|--:|--:|---|
| 2022 | 50 | 50 | 0 | PASS |
| 2023 | 45 | 45 | 0 | PASS |
| 2024 | 49 | 50 | +1 | EXPLAINED |
| 2025 | 42 | 40 | −2 | OPEN_RECENT_YEAR (non-blocking) |

- **2024 is explained** by the City's documented rule that since 1 Jan 2024 its dashboard includes cyclist and micromobility deaths with no motor vehicle involved, which the police motor-vehicle collision dataset does not hold: the City shows 7 cyclist deaths, the dataset 5 cyclist collisions, a +2 cyclist excess that covers the +1 total (the other types differ by a net of −1 motorist).
- **2025 is open.** Dataset 42, City 40 (38 without its 2 micromobility deaths). The City reports a KSI data-transfer issue affecting its dashboard (source: City of Toronto, Vision Zero "Safety measures and mapping" page (https://www.toronto.ca/services-payments/streets-parking-transportation/road-safety/vision-zero/safety-measures-and-mapping), read 2026-11-24), so the recent year may be revised; recheck when the notice is gone.
- **By road-user type** the dataset (flags show who was *involved*, not who died) agrees with the City exactly in 2023 and within one or two people per type in the other years; the differences are listed in check 9b of `docs/DATA_VALIDATION.md`.

**TPS Fatal Collisions dashboard, people killed (KNOWN_DIFFERENCE, non-blocking):**

| Year | Dataset collisions | Dataset people | TPS dashboard | People − dashboard |
|--:|--:|--:|--:|--:|
| 2022 | 48 | 50 | 47 | +3 |
| 2023 | 45 | 45 | 38 | +7 |
| 2024 | 45 | 49 | 46 | +3 |
| 2025 | 39 | 42 | 38 | +4 |

Six explanations were tested against it (rows without a location, counting collisions instead of people, rows more than 25 m from an intersection, expressway/ramp locations, unknown road users, all together); none closes the gap in every year. There are no duplicate event ids, and no two fatal rows share a date within 500 m. **The dataset matches the City's figures (exactly in 2022 and 2023), not the TPS dashboard**, so the app's fatal counts agree with the City's official series. The cause of the TPS dashboard's lower figures is not in the data.

**Toronto Star 2014–2021 total:** not comparable and not quoted (the article could not be read, so its scope and date are unknown).

