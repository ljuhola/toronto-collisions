# Data validation report

Generated 2026-12-02 08:09 by `validation/validate.py` (seed 20261124); years 2014–2025. The validator shares no code with `scripts/` or `frontend/js/`: it reads the raw TPS and Centreline files and the app's generated files and re-derives everything.

## Summary

| # | Check | Result | What was tested |
|---|---|---|---|
| 1 | Every record accounted for, no duplicate event ids | **PASS** | raw rows = assigned + mapped-but-unassigned + no location, per year, with my own snap (nearest Centreline intersection, ≤ 25 m, EPSG:26917) giving the same split as the app's files. |
| 2 | Counts match per year: totals, severities, road-user flags | **PASS** | Totals, the four severities and every road-user flag (yes / no / not recorded), raw TPS data against the app's files. |
| 3 | Dates, years and hours | **PASS** | Time-zone conversion, year assignment around New Year, and hour-of-day artefacts. |
| 4 | Fatal collisions classified from FATALITIES, none lost or downgraded | **PASS** | Per year, fatal counts and per-node placement match between raw data and the app. |
| 5 | Locations: inside the City, distance to the assigned intersection | **PASS** | Mapped points against the City outline, node coordinates against the raw Centreline, and the snap-distance distribution. |
| 6 | Intersection names against Centreline segments | **PASS** | Random sample of 50 intersections (and the whole latest year) compared with the street names of the segments meeting there. |
| 7 | Corridor (street) files against raw data | **PASS** | Corridor files are checked record by record against raw, and street counts are recomputed independently from the street geometry. |
| 8 | Rankings recomputed independently | **PASS** | Top-50 intersections for 2025 and for the full span, by all collisions and by fatal + injury. |
| 9 | External cross-checks | **PASS** | Vision Zero (primary), people killed vs the dataset: 2022: PASS, 2023: PASS, 2024: EXPLAINED, 2025: OPEN_RECENT_YEAR; TPS dashboard: 2022: KNOWN_DIFFERENCE, 2023: KNOWN_DIFFERENCE, 2024: KNOWN_DIFFERENCE, 2025: KNOWN_DIFFERENCE. Only FAIL blocks. |


## Findings to know about (none changes a PASS)

- **Null flags in raw data.** Fatal rows with every injury / fail-to-remain / property-damage / road-user flag a JSON null exist (see check 2 for ids). The app shows them as 'not recorded' and takes severity from FATALITIES, which is correct (an unknown flag is never read as false, and severity never comes from the injury flag); the data notes originally mentioned only `N/R`, not null.
- **Intersection names.** The app's names are the City's own intersection-file names; for highways and a few arterials they differ from the Centreline segment names (check 6). Not an error.
- **The busiest intersections are partly artefacts of TPS placing many collisions on one point** (observations section; e.g. 256 collisions on a single coordinate in 2025). The app reproduces the data exactly; whether such points are true crash sites is a data-quality question, not a pipeline one.
- **Official fatality figures (check 9):** the dataset's people killed equal the City's Vision Zero dashboard in 2022 and 2023, 2024 differs by one in the way the City's cyclist/micromobility rule predicts, and 2025 is open (dataset 42, City 40). The TPS dashboard is lower in all four years (KNOWN_DIFFERENCE). Details and tables in check 9 and docs/DATA_NOTES.md.
- **Most repeated coordinates** (last section, from `validation/hotspots.py`): three of the top 15 are shopping-centre car parks (Yorkdale, Scarborough Town Centre, Fairview), no top-15 point looks like a police / reporting-centre placeholder, and the 274 m Highway 400 point holds only 34 collisions in 12 years and is no hot spot in the hexagon layer.


## 1. Every record accounted for, no duplicate event ids: **PASS**

raw rows = assigned + mapped-but-unassigned + no location, per year, with my own snap (nearest Centreline intersection, ≤ 25 m, EPSG:26917) giving the same split as the app's files.

| Year | Raw rows | Mine: assigned (≤25 m) | Mine: mapped, unassigned | Mine: no location | App: assigned | App: unassigned | App: no location (index.json) | App: total (index.json) |  |
|---|---|---|---|---|---|---|---|---|---|
| 2014 | 64,596 | 52,921 | 690 | 10,985 | 52,921 | 690 | 10,985 | 64,596 | PASS |
| 2015 | 67,265 | 57,931 | 922 | 8,412 | 57,931 | 922 | 8,412 | 67,265 | PASS |
| 2016 | 69,669 | 61,019 | 991 | 7,659 | 61,019 | 991 | 7,659 | 69,669 | PASS |
| 2017 | 74,209 | 63,394 | 1,007 | 9,808 | 63,394 | 1,007 | 9,808 | 74,209 | PASS |
| 2018 | 79,271 | 63,089 | 988 | 15,194 | 63,089 | 988 | 15,194 | 79,271 | PASS |
| 2019 | 82,832 | 64,052 | 936 | 17,844 | 64,052 | 936 | 17,844 | 82,832 | PASS |
| 2020 | 44,738 | 35,890 | 525 | 8,323 | 35,890 | 525 | 8,323 | 44,738 | PASS |
| 2021 | 43,745 | 35,148 | 551 | 8,046 | 35,148 | 551 | 8,046 | 43,745 | PASS |
| 2022 | 59,173 | 47,993 | 714 | 10,466 | 47,993 | 714 | 10,466 | 59,173 | PASS |
| 2023 | 67,544 | 56,258 | 892 | 10,394 | 56,258 | 892 | 10,394 | 67,544 | PASS |
| 2024 | 70,181 | 57,835 | 882 | 11,464 | 57,835 | 882 | 11,464 | 70,181 | PASS |
| 2025 | 67,551 | 56,155 | 814 | 10,582 | 56,155 | 814 | 10,582 | 67,551 | PASS |

Duplicates of EVENT_UNIQUE_ID: within a year 0 (per year: none); across all 12 years 0; null ids 0; duplicate OBJECTID 0; duplicates ignoring letter case 0 (ids written in lower case: go-20192465950, go-20252516331).
Information only: 5,896 mapped rows are identical to another mapped row in every field except the two ids (same day, hour, coordinates, flags; expected at busy intersections, so not treated as duplicates).

Intersection nodes equidistant (within 1 µm) from a collision, ties broken by lowest id: 0 records (none).
Centreline intersection file: 46,296 rows, 44,154 distinct INTERSECTION_ID; 0 rows have an expiry date other than 2999 (all rows used, as the app's pipeline does not filter on it either; informational).


## 2. Counts match per year: totals, severities, road-user flags: **PASS**

Totals, the four severities and every road-user flag (yes / no / not recorded), raw TPS data against the app's files.

Severity counts, raw / app (app = bin file for mapped rows + `index.json` for rows without location). Severity rule applied to raw: fatal if FATALITIES > 0, else injury, else fail to remain, else property damage.

| Year | Fatal | Injury | Fail to remain | Property damage | Scope |  |
|---|---|---|---|---|---|---|
| 2014 | 51 / 51 | 8,757 / 8,757 | 11,394 / 11,394 | 44,394 / 44,394 | all rows | PASS |
|  | 48 / 48 | 7,620 / 7,620 | 9,427 / 9,427 | 36,516 / 36,516 | mapped only | PASS |
| 2015 | 65 / 65 | 10,243 / 10,243 | 11,677 / 11,677 | 45,280 / 45,280 | all rows | PASS |
|  | 62 / 62 | 9,127 / 9,127 | 10,204 / 10,204 | 39,460 / 39,460 | mapped only | PASS |
| 2016 | 76 / 76 | 11,329 / 11,329 | 12,317 / 12,317 | 45,947 / 45,947 | all rows | PASS |
|  | 74 / 74 | 10,297 / 10,297 | 10,951 / 10,951 | 40,688 / 40,688 | mapped only | PASS |
| 2017 | 62 / 62 | 11,475 / 11,475 | 12,500 / 12,500 | 50,172 / 50,172 | all rows | PASS |
|  | 58 / 58 | 10,284 / 10,284 | 11,023 / 11,023 | 43,036 / 43,036 | mapped only | PASS |
| 2018 | 66 / 66 | 10,512 / 10,512 | 12,931 / 12,931 | 55,762 / 55,762 | all rows | PASS |
|  | 65 / 65 | 9,031 / 9,031 | 11,103 / 11,103 | 43,878 / 43,878 | mapped only | PASS |
| 2019 | 63 / 63 | 9,228 / 9,228 | 12,675 / 12,675 | 60,866 / 60,866 | all rows | PASS |
|  | 59 / 59 | 7,865 / 7,865 | 10,413 / 10,413 | 46,651 / 46,651 | mapped only | PASS |
| 2020 | 40 / 40 | 5,234 / 5,234 | 5,410 / 5,410 | 34,054 / 34,054 | all rows | PASS |
|  | 38 / 38 | 4,542 / 4,542 | 4,535 / 4,535 | 27,300 / 27,300 | mapped only | PASS |
| 2021 | 58 / 58 | 5,413 / 5,413 | 6,217 / 6,217 | 32,057 / 32,057 | all rows | PASS |
|  | 57 / 57 | 4,666 / 4,666 | 5,287 / 5,287 | 25,689 / 25,689 | mapped only | PASS |
| 2022 | 48 / 48 | 6,053 / 6,053 | 5,150 / 5,150 | 47,922 / 47,922 | all rows | PASS |
|  | 43 / 43 | 5,361 / 5,361 | 4,528 / 4,528 | 38,775 / 38,775 | mapped only | PASS |
| 2023 | 45 / 45 | 8,599 / 8,599 | 13,111 / 13,111 | 45,789 / 45,789 | all rows | PASS |
|  | 44 / 44 | 7,544 / 7,544 | 11,522 / 11,522 | 38,040 / 38,040 | mapped only | PASS |
| 2024 | 45 / 45 | 10,645 / 10,645 | 14,526 / 14,526 | 44,965 / 44,965 | all rows | PASS |
|  | 43 / 43 | 9,093 / 9,093 | 12,499 / 12,499 | 37,082 / 37,082 | mapped only | PASS |
| 2025 | 39 / 39 | 10,010 / 10,010 | 13,913 / 13,913 | 43,589 / 43,589 | all rows | PASS |
|  | 39 / 39 | 8,616 / 8,616 | 12,033 / 12,033 | 36,281 / 36,281 | mapped only | PASS |

Road-user flags, YES / NO / N/R (not recorded). Raw is counted over all rows. For the app, YES and N/R come from the bin file (mapped) plus `index.json` (no-location rows hold only the YES count and one shared `unknown` count); the app's NO is the remainder. The mapped part (YES/NO/N/R) is also compared one-to-one with the bin, and the no-location YES/unknown against index.json (the PASS column covers both).

| Year | Flag | Raw yes / no / n/r | App yes / no / n/r |  |
|---|---|---|---|---|
| 2014 | ped | 1,928 / 62,351 / 317 | 1,928 / 62,351 / 317 | PASS |
| 2014 | bike | 1,152 / 63,127 / 317 | 1,152 / 63,127 / 317 | PASS |
| 2014 | moto | 485 / 63,794 / 317 | 485 / 63,794 / 317 | PASS |
| 2014 | auto | 64,103 / 176 / 317 | 64,103 / 176 / 317 | PASS |
| 2015 | ped | 1,949 / 65,031 / 285 | 1,949 / 65,031 / 285 | PASS |
| 2015 | bike | 1,198 / 65,782 / 285 | 1,198 / 65,782 / 285 | PASS |
| 2015 | moto | 535 / 66,445 / 285 | 535 / 66,445 / 285 | PASS |
| 2015 | auto | 66,824 / 156 / 285 | 66,824 / 156 / 285 | PASS |
| 2016 | ped | 1,974 / 67,321 / 374 | 1,974 / 67,321 / 374 | PASS |
| 2016 | bike | 1,175 / 68,120 / 374 | 1,175 / 68,120 / 374 | PASS |
| 2016 | moto | 505 / 68,790 / 374 | 505 / 68,790 / 374 | PASS |
| 2016 | auto | 69,110 / 185 / 374 | 69,110 / 185 / 374 | PASS |
| 2017 | ped | 2,010 / 71,311 / 888 | 2,010 / 71,311 / 888 | PASS |
| 2017 | bike | 1,012 / 72,309 / 888 | 1,012 / 72,309 / 888 | PASS |
| 2017 | moto | 490 / 72,831 / 888 | 490 / 72,831 / 888 | PASS |
| 2017 | auto | 72,995 / 326 / 888 | 72,995 / 326 / 888 | PASS |
| 2018 | ped | 1,883 / 75,217 / 2,171 | 1,883 / 75,217 / 2,171 | PASS |
| 2018 | bike | 803 / 76,297 / 2,171 | 803 / 76,297 / 2,171 | PASS |
| 2018 | moto | 483 / 76,617 / 2,171 | 483 / 76,617 / 2,171 | PASS |
| 2018 | auto | 76,674 / 426 / 2,171 | 76,674 / 426 / 2,171 | PASS |
| 2019 | ped | 1,734 / 79,740 / 1,358 | 1,734 / 79,740 / 1,358 | PASS |
| 2019 | bike | 768 / 80,706 / 1,358 | 768 / 80,706 / 1,358 | PASS |
| 2019 | moto | 408 / 81,066 / 1,358 | 408 / 81,066 / 1,358 | PASS |
| 2019 | auto | 81,077 / 397 / 1,358 | 81,077 / 397 / 1,358 | PASS |
| 2020 | ped | 1,156 / 43,395 / 187 | 1,156 / 43,395 / 187 | PASS |
| 2020 | bike | 866 / 43,685 / 187 | 866 / 43,685 / 187 | PASS |
| 2020 | moto | 262 / 44,289 / 187 | 262 / 44,289 / 187 | PASS |
| 2020 | auto | 44,288 / 263 / 187 | 44,288 / 263 / 187 | PASS |
| 2021 | ped | 1,061 / 42,587 / 97 | 1,061 / 42,587 / 97 | PASS |
| 2021 | bike | 893 / 42,755 / 97 | 893 / 42,755 / 97 | PASS |
| 2021 | moto | 232 / 43,416 / 97 | 232 / 43,416 / 97 | PASS |
| 2021 | auto | 43,474 / 174 / 97 | 43,474 / 174 / 97 | PASS |
| 2022 | ped | 1,271 / 57,726 / 176 | 1,271 / 57,726 / 176 | PASS |
| 2022 | bike | 973 / 58,024 / 176 | 973 / 58,024 / 176 | PASS |
| 2022 | moto | 246 / 58,751 / 176 | 246 / 58,751 / 176 | PASS |
| 2022 | auto | 58,603 / 394 / 176 | 58,603 / 394 / 176 | PASS |
| 2023 | ped | 1,522 / 65,811 / 211 | 1,522 / 65,811 / 211 | PASS |
| 2023 | bike | 1,261 / 66,072 / 211 | 1,261 / 66,072 / 211 | PASS |
| 2023 | moto | 317 / 67,016 / 211 | 317 / 67,016 / 211 | PASS |
| 2023 | auto | 66,881 / 452 / 211 | 66,881 / 452 / 211 | PASS |
| 2024 | ped | 1,632 / 68,310 / 239 | 1,632 / 68,310 / 239 | PASS |
| 2024 | bike | 1,342 / 68,600 / 239 | 1,342 / 68,600 / 239 | PASS |
| 2024 | moto | 367 / 69,575 / 239 | 367 / 69,575 / 239 | PASS |
| 2024 | auto | 69,444 / 498 / 239 | 69,444 / 498 / 239 | PASS |
| 2025 | ped | 1,595 / 65,731 / 225 | 1,595 / 65,731 / 225 | PASS |
| 2025 | bike | 1,271 / 66,055 / 225 | 1,271 / 66,055 / 225 | PASS |
| 2025 | moto | 275 / 67,051 / 225 | 275 / 67,051 / 225 | PASS |
| 2025 | auto | 66,751 / 575 / 225 | 66,751 / 575 / 225 | PASS |

Rows with a JSON **null** in one or more flag columns: 4: one row in 2016 (fatalities 1, 8 of 8 flags null); one row in 2017 (fatalities 1, 8 of 8 flags null); one row in 2021 (fatalities 1, 8 of 8 flags null); one row in 2022 (fatalities 1, 8 of 8 flags null). I read a null road-user flag as 'not recorded' (like N/R) and a null severity flag as 'not set'; the app does the same (unknown, not false), so these rows are counted as not recorded in both. Such a row is only classifiable by FATALITIES.

Unrecognised flag values (neither YES / NO / N/R nor null) or rows with none of injury / fail-to-remain / property-damage / fatal set: 0. Rows where some but not all of the five road-user flags are N/R (the app treats one shared 'unknown'): 0.


## 3. Dates, years and hours: **PASS**

Time-zone conversion, year assignment around New Year, and hour-of-day artefacts.

OCC_DATE is converted from epoch milliseconds (UTC) to America/Toronto. Per file year: rows whose local year ≠ the file's year; rows whose OCC_YEAR ≠ the file's year; rows whose converted timestamp is not local midnight; weekday and month names that disagree with the converted date; missing / out-of-range hours; and (for information) rows whose naive UTC date differs from the local date / differs in year (what a UTC read would have done).

| Year | Local year ≠ file | OCC_YEAR ≠ file | Not local midnight | Weekday ≠ | Month ≠ | Bad hour | UTC date differs / UTC year differs |  |
|---|---|---|---|---|---|---|---|---|
| 2014 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2015 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2016 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2017 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2018 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2019 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2020 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2021 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2022 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2023 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2024 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |
| 2025 | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 | PASS |

New Year windows: every record whose local date + hour lies within 6 hours of a New Year (Dec 31 18:00–23:59 and Jan 1 00:00–05:59). The full list (it names individual events) is not published (`validate.py` writes it to a git-ignored local folder). 'Wrong year' counts records whose local date year or OCC_YEAR differs from the file they sit in.

| Boundary | Dec 31, 18–23 h (rows) | Jan 1, 0–5 h (rows) | of which fatal | Wrong year |  |
|---|---|---|---|---|---|
| 2014→2015 | 30 | 21 | 0 | 0 | PASS |
| 2015→2016 | 42 | 23 | 0 | 0 | PASS |
| 2016→2017 | 35 | 29 | 0 | 0 | PASS |
| 2017→2018 | 75 | 48 | 1 | 0 | PASS |
| 2018→2019 | 69 | 34 | 0 | 0 | PASS |
| 2019→2020 | 43 | 33 | 0 | 0 | PASS |
| 2020→2021 | 29 | 11 | 0 | 0 | PASS |
| 2021→2022 | 31 | 34 | 0 | 0 | PASS |
| 2022→2023 | 47 | 23 | 0 | 0 | PASS |
| 2023→2024 | 64 | 89 | 0 | 0 | PASS |
| 2024→2025 | 58 | 41 | 0 | 0 | PASS |

Dataset edges: first file 2014: earliest local date 2014-01-01; last file 2025: latest local date 2025-12-31. The earliest / latest New Year (before the first and after the last file) has no neighbour file loaded and is not testable.

Hour-of-day distribution. 'Hour 0 ÷ neighbours' is the count at hour 0 divided by the mean of hours 23 and 1 (an artefact such as a default-to-midnight would push it far above 1). 'Max hour ÷ neighbours' is the same ratio for the most out-of-line hour. 'App hours = raw' compares the bin file's hour histogram (mapped rows) with the raw mapped rows.

| Year | Rows at hour 0 | Share | Hour 0 ÷ neighbours | Max hour ÷ neighbours (hour) | Busiest hour | App hours = raw |  |
|---|---|---|---|---|---|---|---|
| 2014 | 719 | 1.11% | 0.99 | 8 (1.43) | 17 | yes | ok |
| 2015 | 793 | 1.18% | 1.00 | 8 (1.47) | 17 | yes | ok |
| 2016 | 754 | 1.08% | 0.85 | 8 (1.35) | 17 | yes | ok |
| 2017 | 884 | 1.19% | 0.96 | 8 (1.40) | 17 | yes | ok |
| 2018 | 847 | 1.07% | 0.84 | 8 (1.38) | 17 | yes | ok |
| 2019 | 1,040 | 1.26% | 0.86 | 8 (1.36) | 15 | yes | ok |
| 2020 | 565 | 1.26% | 0.81 | 8 (1.20) | 15 | yes | ok |
| 2021 | 497 | 1.14% | 0.88 | 8 (1.20) | 15 | yes | ok |
| 2022 | 767 | 1.30% | 0.84 | 8 (1.25) | 15 | yes | ok |
| 2023 | 778 | 1.15% | 0.74 | 8 (1.29) | 15 | yes | ok |
| 2024 | 826 | 1.18% | 0.70 | 8 (1.32) | 17 | yes | ok |
| 2025 | 825 | 1.22% | 0.82 | 8 (1.36) | 15 | yes | ok |

All years, rows per hour 0–23: 0: 9,295, 1: 8,033, 2: 7,489, 3: 7,328, 4: 5,696, 5: 7,391, 6: 16,880, 7: 25,784, 8: 45,668, 9: 41,931, 10: 39,872, 11: 46,592, 12: 51,994, 13: 51,400, 14: 55,794, 15: 65,602, 16: 63,178, 17: 65,814, 18: 54,980, 19: 38,320, 20: 27,258, 21: 22,567, 22: 18,008, 23: 13,900

Share of rows at hour 0: with location 1.20%, without location 1.05%.


## 4. Fatal collisions classified from FATALITIES, none lost or downgraded: **PASS**

Per year, fatal counts and per-node placement match between raw data and the app.

Fatal = FATALITIES > 0. 'Persons' = sum of FATALITIES. 'Also injury flag' = fatal rows that also carry INJURY_COLLISIONS=YES (they would be mislabelled injury if severity were taken from the injury flag); 'fatal, no injury flag' = fatal rows that would be *lost* from fatal if it were. The location of every fatal row is checked: the bin file must hold a fatal record at exactly the node my snap gives (and fatal 'unassigned' records must match), so none is lost, moved or downgraded.

| Year | Fatal collisions (raw) | Persons killed | Fatal in app | Fatal rows also with injury flag | Fatal rows without injury flag | Injury-flag rows that are not fatal | Fatal with no location |  |
|---|---|---|---|---|---|---|---|---|
| 2014 | 51 | 51 | 51 | 0 | 51 | 8,757 | 3 | PASS |
| 2015 | 65 | 65 | 65 | 1 | 64 | 10,243 | 3 | PASS |
| 2016 | 76 | 78 | 76 | 0 | 76 | 11,329 | 2 | PASS |
| 2017 | 62 | 63 | 62 | 0 | 62 | 11,475 | 4 | PASS |
| 2018 | 66 | 66 | 66 | 0 | 66 | 10,512 | 1 | PASS |
| 2019 | 63 | 64 | 63 | 0 | 63 | 9,228 | 4 | PASS |
| 2020 | 40 | 40 | 40 | 0 | 40 | 5,234 | 2 | PASS |
| 2021 | 58 | 60 | 58 | 0 | 58 | 5,413 | 1 | PASS |
| 2022 | 48 | 50 | 48 | 1 | 47 | 6,053 | 5 | PASS |
| 2023 | 45 | 45 | 45 | 0 | 45 | 8,599 | 1 | PASS |
| 2024 | 45 | 49 | 45 | 0 | 45 | 10,645 | 2 | PASS |
| 2025 | 39 | 42 | 39 | 1 | 38 | 10,010 | 0 | PASS |


## 5. Locations: inside the City, distance to the assigned intersection: **PASS**

Mapped points against the City outline, node coordinates against the raw Centreline, and the snap-distance distribution.

Mapped rows tested: 661,597 (all years). Boundary = union of the six Former Municipality polygons (raw City file), projected to EPSG:26917.
- Mapped points inside the City boundary: 659,460; outside: 2,137; outside by more than 30 m: **0**; coordinates outside a loose Toronto bounding box (lon −80…−78.9, lat 43.4…44.0): 0.
- Intersection nodes in the app's city files whose stored coordinates do not equal the raw Centreline intersection (to 1e-5°): **0**.

Points outside the outline (nearest to the boundary first shown as the largest):

| Year | Coordinates | Metres outside | Snap to node (m) |
|---|---|---|---|
| 2020 | 43.69725, -79.60759 | 9 | 9.2 |
| 2015 | 43.69725, -79.60759 | 9 | 9.2 |
| 2017 | 43.69725, -79.60759 | 9 | 9.2 |
| 2015 | 43.69725, -79.60759 | 9 | 9.2 |
| 2024 | 43.69725, -79.60759 | 9 | 9.2 |
| 2014 | 43.69725, -79.60759 | 9 | 9.2 |
| 2014 | 43.69725, -79.60759 | 9 | 9.2 |
| 2014 | 43.69725, -79.60759 | 9 | 9.2 |
| 2014 | 43.69725, -79.60759 | 9 | 9.2 |
| 2015 | 43.69725, -79.60759 | 9 | 9.2 |

Distance from each mapped collision to its nearest intersection (my own nearest-neighbour search on the raw Centreline intersections, UTM metres):

| Distance | Collisions | Share |
|---|---|---|
| 0–1 m | 169,573 | 25.63% |
| 1–2 m | 236,578 | 35.76% |
| 2–5 m | 138,738 | 20.97% |
| 5–10 m | 86,327 | 13.05% |
| 10–25 m | 20,469 | 3.09% |
| 25–50 m | 6,653 | 1.01% |
| 50–100 m | 2,774 | 0.42% |
| 100–250 m | 451 | 0.07% |
| > 250 m | 34 | 0.01% |

Percentiles (all years): p50 = 1.4 m, p75 = 3.4 m, p90 = 7.8 m, p95 = 9.6 m, p99 = 36.9 m, p99.9 = 86.5 m; max 274 m.

| Year | Mapped | Median m | p90 m | p99 m | Max m | ≤ 5 m | ≤ 25 m (assigned) |
|---|---|---|---|---|---|---|---|
| 2014 | 53,611 | 1.4 | 7.6 | 35.5 | 274 | 83.1% | 98.7% |
| 2015 | 58,853 | 1.4 | 7.8 | 38.5 | 274 | 82.4% | 98.4% |
| 2016 | 62,010 | 1.4 | 7.8 | 37.8 | 274 | 81.9% | 98.4% |
| 2017 | 64,401 | 1.4 | 7.9 | 37.5 | 274 | 82.0% | 98.4% |
| 2018 | 64,077 | 1.4 | 7.9 | 37.8 | 274 | 82.1% | 98.5% |
| 2019 | 64,988 | 1.4 | 7.8 | 37.5 | 274 | 82.7% | 98.6% |
| 2020 | 36,415 | 1.4 | 7.8 | 37.8 | 274 | 82.5% | 98.6% |
| 2021 | 35,699 | 1.4 | 7.8 | 37.8 | 274 | 82.7% | 98.5% |
| 2022 | 48,707 | 1.4 | 7.8 | 36.9 | 274 | 82.3% | 98.5% |
| 2023 | 57,150 | 1.4 | 7.8 | 35.5 | 274 | 82.0% | 98.4% |
| 2024 | 58,717 | 1.4 | 7.8 | 35.5 | 274 | 82.3% | 98.5% |
| 2025 | 56,969 | 1.4 | 7.8 | 35.5 | 274 | 82.6% | 98.6% |

The 20 largest distances, collision by collision (all beyond the 25 m rule, so the app keeps them as 'unassigned' with their own coordinates). Many are the *same* point repeated, so the next table lists distinct points:

| Year | Severity | Coordinates | Nearest node | Node description | Metres | Inside City |
|---|---|---|---|---|---|---|
| 2016 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2024 | injury | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2018 | ftr | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2025 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2016 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2024 | ftr | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2014 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2018 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2019 | ftr | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2016 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2014 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2021 | injury | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2023 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2016 | injury | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2022 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2016 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2024 | injury | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2019 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2023 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |
| 2023 | pd | 43.76251, -79.53238 | 13449231 | Highway 400 / Finch 400 N Ramp | 274 | yes |

The 20 most distant *distinct points* (with how many collisions share the point):

| Coordinates | Collisions at this point | Years | Metres to nearest node | Nearest node |
|---|---|---|---|---|
| 43.76251, -79.53238 | 34 | 2014–2025 | 274 | 13449231: Highway 400 / Finch 400 N Ramp |
| 43.74643, -79.61949 | 19 | 2014–2024 | 202 | 13451309: Albion Rd / Humberline Dr |
| 43.75250, -79.51648 | 17 | 2015–2022 | 194 | 30102698: Yorkwoods Park Trl |
| 43.75242, -79.51690 | 15 | 2015–2025 | 163 | 13450318: Needle Firway |
| 43.69513, -79.60614 | 3 | 2017–2021 | 158 | 14308096: Highway 427 |
| 43.76599, -79.53357 | 1 | 2022–2022 | 151 | 13448137: Norelco Dr / Ormont Dr |
| 43.76632, -79.35585 | 1 | 2023–2023 | 149 | 13447830: Highway 401 / 401 C W Leslie Ramp |
| 43.78323, -79.24319 | 7 | 2015–2025 | 147 | 13445351: Highway 401 / 401 C E Markham Rd Ramp |
| 43.69881, -79.57592 | 53 | 2014–2025 | 134 | 13458696: Highway 409 / Martin Grove Rd / Martin Grove N 409 |
| 43.75189, -79.51633 | 32 | 2014–2025 | 133 | 13450486: Jane St / Firgrove Cres / Yorkwoods Gt |
| 43.77155, -79.30066 | 1 | 2014–2014 | 130 | 13447115: Highway 401 / Highway 401 |
| 43.76317, -79.38871 | 114 | 2014–2025 | 126 | 13448406: Highway 401 / Bayview Ave |
| 43.75182, -79.51689 | 1 | 2020–2020 | 123 | 13450488: Dune Grassway |
| 43.71554, -79.35547 | 3 | 2014–2023 | 121 | 14300485: Thursfield Cres / Rykert Cres |
| 43.77175, -79.29667 | 15 | 2014–2023 | 121 | 13447052: Highway 401 / Warden Av 401 C E Ramp |
| 43.73888, -79.42833 | 3 | 2017–2023 | 120 | 13452219: Wilson Ave / Clyde Ave |
| 43.76911, -79.31103 | 1 | 2024–2024 | 119 | 13447243: Lowcrest Blvd / Wishing Well Dr |
| 43.75768, -79.40233 | 27 | 2014–2025 | 117 | 13449239: Harrison Garden Blvd |
| 43.78309, -79.24698 | 26 | 2015–2025 | 117 | 13445477: Highway 401 / Highway 401 |
| 43.69160, -79.49188 | 24 | 2014–2025 | 113 | 13459761: Ray Ave / Industry St |

Distinct points beyond 25 m: 291 (holding 9,912 collisions).


## 6. Intersection names against Centreline segments: **PASS**

Random sample of 50 intersections (and the whole latest year) compared with the street names of the segments meeting there.

Names are the app's `city/2025.names.json` entries. Each is compared with the set of `LINEAR_NAME_FULL` of the raw Centreline segments whose FROM or TO node is that intersection. 'exact' = same set of street names; 'subset' = every name the app shows is a segment there, but the app shows fewer than the segments carry (documented rule: ramps, trails and lanes dropped, at most three names); 'MISMATCH' = the app shows a name that no segment at the node carries.

- Sample (seed 20261124, 50 of 9,620 intersections): exact 44, subset 6, mismatch 0.
- Whole population 2025 (9,620 intersections): 45 show a highway name without the Centreline's direction suffix (e.g. “Highway 401” where the segments are “Highway 401 C W”; counted as matching); 21 use an alias the City's own intersection file uses but the segments do not (e.g. “DVP” for “Don Valley Parkway N”, “Allen Rd” for “William R Allen Rd S”; counted as matching, examples below); **0** show a name that is neither on an adjacent segment nor in the City's INTERSECTION_DESC for that node; 0 have no Centreline segment attached.
- Names file ↔ city file fingerprint (count / first / last id / id sum) matches in every year: True.

| Node id | App name | Street names of the segments at the node | Not displayed | Shown but not on any segment | Result |
|---|---|---|---|---|---|
| 13441682 | Flatwoods Dr & Roxanne Cres | Flatwoods Dr; Roxanne Cres | – | – | exact |
| 13441850 | Littles Rd & Old Finch Ave | Littles Rd; Old Finch Ave; Wandering Trl | Wandering Trl | – | subset |
| 13443533 | Beverly Glen Blvd & Bridletowne Crcl | Beverly Glen Blvd; Bridletowne Crcl | – | – | exact |
| 13443803 | Willowdale Ave & Nipigon Ave | Nipigon Ave; Willowdale Ave | – | – | exact |
| 13444670 | Invergordon Ave & Massie St | Invergordon Ave; Massie St | – | – | exact |
| 13444687 | Ellesmere Rd & Conlins Rd | Conlins Rd; Ellesmere Rd | – | – | exact |
| 13445652 | Finch Ave E & Maxome Ave | Finch Ave E; Hayes Lane; Maxome Ave | Hayes Lane | – | subset |
| 13446551 | Sheppard Ave E & Victoria Park Ave | Sheppard Ave E; Victoria Park Ave | – | – | exact |
| 13446751 | Steeles Ave W & Murray Ross Pkwy | Murray Ross Pkwy; Steeles Ave W | – | – | exact |
| 13446760 | Horsham Ave & Hounslow Ave | Horsham Ave; Hounslow Ave | – | – | exact |
| 13450216 | Leading Rd & Guided Crt | Guided Crt; Leading Rd | – | – | exact |
| 13450346 | Steinway Blvd & Goodmark Pl | Goodmark Pl; Steinway Blvd | – | – | exact |
| 13450438 | Sheppard Ave W & Dufferin St | Dufferin St; Sheppard Ave W | – | – | exact |
| 13451051 | Wilson Heights Blvd & Joel Swirsky Blvd | Joel Swirsky Blvd; Wilson Heights Blvd | – | – | exact |
| 13451688 | Don Mills Rd & The Donway E & The Donway W | Don Mills Rd; The Donway E; The Donway W | – | – | exact |
| 13451737 | Stanley Rd & San Carmeloway | San Carmeloway; Stanley Rd | – | – | exact |
| 13452300 | Bertrand Ave & Rosemount Dr | Bertrand Ave; Rosemount Dr | – | – | exact |
| 13455358 | St Clair Ave E & North Bonnington Ave | North Bonnington Ave; St Clair Ave E | – | – | exact |
| 13456270 | O'Connor Dr & Dohme Ave | Dohme Ave; O'Connor Dr | – | – | exact |
| 13456468 | Lawrence Ave W & Caledonia Rd | Caledonia Rd; Lawrence Ave W | – | – | exact |
| 13456663 | Duval Dr & Quinan Dr | Duval Dr; Quinan Dr | – | – | exact |
| 13456916 | Weston Rd & Cardell Ave | Cardell Ave; Weston Rd | – | – | exact |
| 13457184 | Resources Rd & Lowe's Pl | Islington N Resources Ramp; Lowe's Pl; Resources Rd | Islington N Resources Ramp | – | subset |
| 13457410 | Hadley Rd & Manor Rd E | Hadley Rd; Manor Rd E | – | – | exact |
| 13458145 | City View Dr & Vulcan St | City View Dr; Vulcan St | – | – | exact |
| 13458460 | Cedarvale Ave & Cosburn Ave | Cedarvale Ave; Cosburn Ave | – | – | exact |
| 13458888 | Ramsden Rd & Shortt St | Ramsden Rd; Shortt St | – | – | exact |
| 13459913 | Yonge St & Heath St W | Heath St W; Yonge St | – | – | exact |
| 13460495 | Glen Rd & Edgewood Cres | Edgewood Cres; Glen Rd | – | – | exact |
| 13461282 | Winona Dr & Dundurn Cres | Dundurn Cres; Winona Dr | – | – | exact |
| 13461778 | Hillary Ave & Regent St | Hillary Ave; Regent St | – | – | exact |
| 13463426 | Cumberland St & Bellair St | Bellair St; Cumberland St | – | – | exact |
| 13463472 | Palmerston Ave & Palmerston Gdns | Palmerston Ave; Palmerston Gdns; Vermont Square Park Trl | Vermont Square Park Trl | – | subset |
| 13464377 | Maitland St & Church St | Church St; Maitland St | – | – | exact |
| 13464895 | Euclid Ave & Herrick St | Euclid Ave; Herrick St | – | – | exact |
| 13465370 | Bloor St W & Brock Ave | Bloor St W; Brock Ave | – | – | exact |
| 13465516 | Pine Crest Rd & Quebec Ave | Pine Crest Rd; Quebec Ave | – | – | exact |
| 13466064 | Dundas St W & McCaul St | Dundas St W; McCaul St | – | – | exact |
| 13466135 | Spadina Ave & D'Arcy St & Glen Baillie Pl | D'Arcy St; Glen Baillie Pl; Spadina Ave | – | – | exact |
| 13466630 | King St E & Jarvis St | Jarvis St; King St E | – | – | exact |
| 13467058 | Queen St W & Vanauley St | Queen St W; Vanauley St | – | – | exact |
| 13467649 | Yonge St | F G Gardiner Xy E; Yonge St | F G Gardiner Xy E | – | subset |
| 13468302 | Atlantic Ave & Snooker St | Atlantic Ave; Snooker St | – | – | exact |
| 13469120 | Kipling Ave & Advance Rd | Advance Rd; Kipling Ave | – | – | exact |
| 13470270 | Islington Ave & New Toronto St | Islington Ave; New Toronto St | – | – | exact |
| 13470595 | Emerald Cres & Eighth St | Eighth St; Emerald Cres | – | – | exact |
| 14249067 | Grapevine Crcl & Seasons Dr | Grapevine Crcl; Seasons Dr | – | – | exact |
| 20046140 | Albion Rd & Armel Crt | Albion Rd; Armel Crt; Humber River Recreational Trl | Humber River Recreational Trl | – | subset |
| 20235497 | Bloorview Pl & Buchan Crt | Bloorview Pl; Buchan Crt | – | – | exact |
| 30076787 | Kingston Rd & Leatherwood Gdns | Kingston Rd; Leatherwood Gdns | – | – | exact |

Examples of alias names (app name · segment names · City INTERSECTION_DESC):

- 13448466: “Highway 404 & DVP & Underpass Gt” · ['401 C E Dvp Ramp', 'Don Valley Parkway S', 'Highway 404 S', 'Underpass Gt'] · “Highway 404 / DVP / 401 C E Dvp Ramp / Underpass Gt”
- 13451786: “Allen Rd & Allen Rd & William R Allen Rd” · ['Transit Rd', 'William R Allen Rd', 'William R Allen Rd N', 'William R Allen Rd S', 'Wilson Hs S Allen Rd Ramp'] · “Allen Rd / Allen Rd / William R Allen Rd / Transit Rd / Wilson Hs S Allen Rd Ramp”
- 13452707: “Allen Rd” · ['Allen S 401 Ramp', 'William R Allen Rd S'] · “Allen Rd / Allen S 401 Ramp”
- 13452990: “Allen Rd & Wilson Ave” · ['401 W Yorkdale Allen Ramp', 'William R Allen Rd N', 'Wilson Ave'] · “Allen Rd / Wilson Ave / 401 W Yorkdale Allen Ramp”
- 13453002: “Allen Rd & Wilson Ave” · ['Allen S Yorkdale Rd Ramp', 'William R Allen Rd S', 'Wilson Ave'] · “Allen Rd / Wilson Ave / Allen S Yorkdale Rd Ramp”
- 13453556: “Highway 401 & Allen Rd” · ['401 C E Allen N Ramp', 'Highway 401 C W', 'William R Allen Rd N'] · “Highway 401 / Allen Rd / 401 C E Allen N Ramp”
- 13454367: “Allen Rd” · ['401 Allen S Ramp', 'William R Allen Rd S'] · “Allen Rd / 401 Allen S Ramp”
- 13454514: “Allen Rd & Ranee Ave” · ['Allen N Yorkdale Rd Ramp', 'Ranee Ave', 'William R Allen Rd N'] · “Allen Rd / Ranee Ave / Allen N Yorkdale Rd Ramp”


## 7. Corridor (street) files against raw data: **PASS**

Corridor files are checked record by record against raw, and street counts are recomputed independently from the street geometry.

**7a. Every collision record in every corridor file against the raw row with the same EVENT_UNIQUE_ID** (672 files, 536,058 records): not found in raw 0; duplicate within a file 0. Field mismatches:

| Field | Mismatching records |
|---|---|
| year file ≠ raw year | 0 |
| date | 0 |
| hour | 0 |
| severity | 0 |
| flag ped | 0 |
| flag bike | 0 |
| flag moto | 0 |
| flag auto | 0 |
| coordinates (> 1e-6°) | 0 |
| neighbourhood id | 0 |
| location 0,0 | 0 |

**7b. Five curated streets × three years recomputed from raw points and the street's geometry** (`geometry.json` line: collisions within 25 m of the line, EPSG:26917). Columns: my count, count in the app's year file, count in `corridors/index.json`, rows only I find, rows only the app has, how many of those are within 0.5 m of the 25 m limit, largest difference between the app's stored `snap_m` and my distance (m), severity split.

| Street | Year | Mine | App file | index.json | Only mine | Only app | Borderline (±0.5 m) | Max |snap_m diff| | Severity split |  |
|---|---|---|---|---|---|---|---|---|---|---|
| yonge | 2014 | 422 | 422 | 422 | 0 | 0 | 0 | 0.06 | same | PASS |
| yonge | 2019 | 674 | 674 | 674 | 0 | 0 | 0 | 0.06 | same | PASS |
| yonge | 2025 | 426 | 426 | 426 | 0 | 0 | 0 | 0.06 | same | PASS |
| bloor | 2014 | 1,047 | 1,047 | 1,047 | 0 | 0 | 0 | 0.09 | same | PASS |
| bloor | 2019 | 1,201 | 1,201 | 1,201 | 0 | 0 | 0 | 0.09 | same | PASS |
| bloor | 2025 | 910 | 910 | 910 | 0 | 0 | 0 | 0.09 | same | PASS |
| queen | 2014 | 805 | 805 | 805 | 0 | 0 | 0 | 0.08 | same | PASS |
| queen | 2019 | 1,004 | 1,004 | 1,004 | 0 | 0 | 0 | 0.08 | same | PASS |
| queen | 2025 | 750 | 750 | 750 | 0 | 0 | 0 | 0.08 | same | PASS |
| finch | 2014 | 2,540 | 2,540 | 2,540 | 0 | 0 | 0 | 0.09 | same | PASS |
| finch | 2019 | 3,005 | 3,005 | 3,005 | 0 | 0 | 0 | 0.09 | same | PASS |
| finch | 2025 | 2,244 | 2,244 | 2,244 | 0 | 0 | 0 | 0.09 | same | PASS |
| eglinton | 2014 | 2,604 | 2,604 | 2,604 | 0 | 0 | 0 | 0.11 | same | PASS |
| eglinton | 2019 | 2,678 | 2,678 | 2,678 | 0 | 0 | 0 | 0.11 | same | PASS |
| eglinton | 2025 | 2,564 | 2,564 | 2,564 | 0 | 0 | 0 | 0.11 | same | PASS |


**7c. All 672 corridor-year files** (every curated corridor, every year) recomputed the same way: **672 identical sets, 0 different**.


> New Year records that appear in corridor files: 648; of these, in a corridor file of the wrong year: **0** (check 3 above).


## 8. Rankings recomputed independently: **PASS**

Top-50 intersections for 2025 and for the full span, by all collisions and by fatal + injury.

Intersection counts are rebuilt from the raw rows with my own snapping (assigned rows only, as in the app) and compared with the counts summed from the app's city files. 'Competition ranks' (1 + number of strictly higher counts) are compared for **every** intersection, not just the top 50; 'Top 50' compares the ordered counts, the nodes above the cut-off count and the full group tied at the cut-off. 2014–2025 sums the per-year counts by intersection id (an intersection keeps its id across years).

| Period | Ranked by | Intersections (mine) | Intersections (app) | Counts identical | Ranks identical | Cut-off count at #50 | Top 50 identical |  |
|---|---|---|---|---|---|---|---|---|
| 2025 | all collisions | 9,620 | 9,620 | yes | yes | 77 (2 tied) | yes | PASS |
| 2025 | fatal + injury | 3,608 | 3,608 | yes | yes | 13 (13 tied) | yes | PASS |
| 2014–2025 | all collisions | 17,798 | 17,798 | yes | yes | 924 (1 tied) | yes | PASS |
| 2014–2025 | fatal + injury | 9,995 | 9,995 | yes | yes | 129 (1 tied) | yes | PASS |


#### Top 50 intersections, all collisions, 2025

| Rank (mine) | Node id | Name in app | Mine | App | Match |
|---|---|---|---|---|---|
| 1 | 13468970 | Lake Shore Blvd W & Jameson Ave | 256 | 256 | ✓ |
| 2 | 13454527 | Highland Hill & Alcester Crt | 212 | 212 | ✓ |
| 3 | 13446229 | Progress Ave | 199 | 199 | ✓ |
| 4 | 13447843 | Ellesmere Rd & Kennedy Rd | 190 | 190 | ✓ |
| 5 | 13458380 | Airley Cres & Four Oaks Gt | 185 | 185 | ✓ |
| 6 | 13496022 | Lawrence Ave E & Old Lawrence Ave | 177 | 177 | ✓ |
| 7 | 13446518 | Sheppard Ave E & Parkway Forest Dr | 173 | 173 | ✓ |
| 8 | 13449064 | York Mills Rd & Laurentide Dr | 147 | 147 | ✓ |
| 9= | 13446212 | Ellesmere Rd & Markham Rd | 137 | 137 | ✓ |
| 9= | 13450163 | Kennedy Rd & Lawrence Ave E | 137 | 137 | ✓ |
| 11= | 13447779 | Dufferin St & Finch Ave W | 134 | 134 | ✓ |
| 11= | 13468377 | Spadina Ave & Lake Shore Blvd W & Lower Spadina Ave | 134 | 134 | ✓ |
| 13 | 14074105 | Eglinton Ave E & Lebovic Ave & Hakimi Ave | 132 | 132 | ✓ |
| 14= | 13445476 | Kennedy Rd & Sheppard Ave E | 130 | 130 | ✓ |
| 14= | 13502718 | Warden Ave & Canadian Rd | 130 | 130 | ✓ |
| 16= | 13448519 | Ellesmere Rd & Warden Ave | 119 | 119 | ✓ |
| 16= | 14130025 | Seton Park Rd & Ferrand Dr | 119 | 119 | ✓ |
| 18 | 14673411 | Dufferin St & Gerry Fitzgerald Dr | 117 | 117 | ✓ |
| 19 | 13451412 | Lawrence Ave E & Victoria Park Ave | 103 | 103 | ✓ |
| 20 | 13447964 | Sheppard Ave E & Bayview Ave | 100 | 100 | ✓ |
| 21 | 13444062 | Markham Rd & Sheppard Ave E | 99 | 99 | ✓ |
| 22= | 13449830 | Lawrence Ave E & Midland Ave | 98 | 98 | ✓ |
| 22= | 13454197 | Wilson Ave & Keele St | 98 | 98 | ✓ |
| 24 | 13470006 | Kipling Ave & Evans Ave | 94 | 94 | ✓ |
| 25= | 13448547 | Markham Rd & Lawrence Ave E | 93 | 93 | ✓ |
| 25= | 13456668 | Rexdale Blvd & Kipling Ave | 93 | 93 | ✓ |
| 27= | 13463232 | Weston Rd & Keele St & St Clair Ave W | 91 | 91 | ✓ |
| 27= | 13467765 | Bay St | 91 | 91 | ✓ |
| 29= | 13445553 | Markham Rd & Progress Ave | 90 | 90 | ✓ |
| 29= | 13446827 | Ellesmere Rd & McCowan Rd | 90 | 90 | ✓ |
| 31= | 13459445 | Danforth Ave & Victoria Park Ave | 89 | 89 | ✓ |
| 31= | 13462724 | Avenue Rd & Davenport Rd | 89 | 89 | ✓ |
| 33= | 13449204 | McCowan Rd & Lawrence Ave E | 88 | 88 | ✓ |
| 33= | 13450818 | Lawrence Ave E & Warden Ave | 88 | 88 | ✓ |
| 33= | 13452869 | Kennedy Rd & Eglinton Ave E | 88 | 88 | ✓ |
| 36 | 13450342 | Weston Rd & Finch Ave W | 87 | 87 | ✓ |
| 37 | 13469154 | Lake Shore Blvd W & British Columbia Rd | 86 | 86 | ✓ |
| 38 | 13467447 | Lake Shore Blvd E & Lower Jarvis St | 85 | 85 | ✓ |
| 39= | 13443095 | Sheppard Ave E & Morningside Ave | 83 | 83 | ✓ |
| 39= | 13453096 | Wilson Ave & Transit Rd & Billy Bishop Way | 83 | 83 | ✓ |
| 39= | 13467856 | Spadina Ave & Front St W | 83 | 83 | ✓ |
| 42 | 13450142 | Finch Ave W & Arrow Rd & Signet Dr | 82 | 82 | ✓ |
| 43 | 13457600 | Black Creek Dr & Lawrence Ave W | 81 | 81 | ✓ |
| 44 | 13451819 | Kipling Ave & Finch Ave W | 79 | 79 | ✓ |
| 45= | 13443046 | Finch Ave E & Midland Ave | 78 | 78 | ✓ |
| 45= | 13446608 | Don Mills Rd & Sheppard Ave E | 78 | 78 | ✓ |
| 45= | 13449500 | Jane St & Finch Ave W | 78 | 78 | ✓ |
| 45= | 13459576 | Dixon Rd & Kipling Ave | 78 | 78 | ✓ |
| 45= | 13462422 | Bathurst St & Davenport Rd | 78 | 78 | ✓ |
| 50= | 13469672 | Islington Ave & The Queensway | 77 | 77 | ✓ |


#### Top 50 intersections, fatal + injury, 2025

| Rank (mine) | Node id | Name in app | Mine | App | Match |
|---|---|---|---|---|---|
| 1 | 13468970 | Lake Shore Blvd W & Jameson Ave | 48 | 48 | ✓ |
| 2 | 13496022 | Lawrence Ave E & Old Lawrence Ave | 44 | 44 | ✓ |
| 3= | 13449064 | York Mills Rd & Laurentide Dr | 31 | 31 | ✓ |
| 3= | 13458380 | Airley Cres & Four Oaks Gt | 31 | 31 | ✓ |
| 5 | 13447779 | Dufferin St & Finch Ave W | 29 | 29 | ✓ |
| 6 | 13447843 | Ellesmere Rd & Kennedy Rd | 28 | 28 | ✓ |
| 7 | 14673411 | Dufferin St & Gerry Fitzgerald Dr | 26 | 26 | ✓ |
| 8= | 13445476 | Kennedy Rd & Sheppard Ave E | 24 | 24 | ✓ |
| 8= | 13450458 | William R Allen Rd & Sheppard Ave W | 24 | 24 | ✓ |
| 10= | 13446212 | Ellesmere Rd & Markham Rd | 23 | 23 | ✓ |
| 10= | 13456668 | Rexdale Blvd & Kipling Ave | 23 | 23 | ✓ |
| 12= | 13448519 | Ellesmere Rd & Warden Ave | 20 | 20 | ✓ |
| 12= | 13450142 | Finch Ave W & Arrow Rd & Signet Dr | 20 | 20 | ✓ |
| 14= | 13443095 | Sheppard Ave E & Morningside Ave | 19 | 19 | ✓ |
| 14= | 13448547 | Markham Rd & Lawrence Ave E | 19 | 19 | ✓ |
| 16= | 13446608 | Don Mills Rd & Sheppard Ave E | 18 | 18 | ✓ |
| 16= | 13449294 | Kipling Ave & Steeles Ave W | 18 | 18 | ✓ |
| 16= | 13450163 | Kennedy Rd & Lawrence Ave E | 18 | 18 | ✓ |
| 16= | 13468377 | Spadina Ave & Lake Shore Blvd W & Lower Spadina Ave | 18 | 18 | ✓ |
| 20= | 13443046 | Finch Ave E & Midland Ave | 17 | 17 | ✓ |
| 20= | 13450342 | Weston Rd & Finch Ave W | 17 | 17 | ✓ |
| 20= | 13459576 | Dixon Rd & Kipling Ave | 17 | 17 | ✓ |
| 23= | 13446970 | Bathurst St & Finch Ave W | 16 | 16 | ✓ |
| 23= | 13448570 | Keele St & Finch Ave W | 16 | 16 | ✓ |
| 23= | 13453804 | Concorde Pl & Wynford Dr & Wynford Heights Cres | 16 | 16 | ✓ |
| 23= | 13460075 | Martin Grove Rd & Dixon Rd | 16 | 16 | ✓ |
| 23= | 13470006 | Kipling Ave & Evans Ave | 16 | 16 | ✓ |
| 23= | 14074105 | Eglinton Ave E & Lebovic Ave & Hakimi Ave | 16 | 16 | ✓ |
| 29= | 13442251 | Markham Rd & Finch Ave E | 15 | 15 | ✓ |
| 29= | 13447139 | Ellesmere Rd & Brimley Rd | 15 | 15 | ✓ |
| 29= | 13447964 | Sheppard Ave E & Bayview Ave | 15 | 15 | ✓ |
| 29= | 13449501 | Brimley Rd & Lawrence Ave E | 15 | 15 | ✓ |
| 29= | 13451305 | Islington Ave & Finch Ave W & Humber River E Branch | 15 | 15 | ✓ |
| 29= | 13460340 | Dixon Rd & City View Dr & Kelfield St | 15 | 15 | ✓ |
| 29= | 13463232 | Weston Rd & Keele St & St Clair Ave W | 15 | 15 | ✓ |
| 29= | 13469065 | Jameson Ave | 15 | 15 | ✓ |
| 29= | 14228400 | Kennedy Rd & William Kitchen Rd | 15 | 15 | ✓ |
| 38= | 13449830 | Lawrence Ave E & Midland Ave | 14 | 14 | ✓ |
| 38= | 13452733 | Albion Rd & Islington Ave | 14 | 14 | ✓ |
| 38= | 13452869 | Kennedy Rd & Eglinton Ave E | 14 | 14 | ✓ |
| 38= | 13455040 | Wilson Ave & Jane St | 14 | 14 | ✓ |
| 38= | 13455693 | Albion Rd & Weston Rd & Walsh Ave | 14 | 14 | ✓ |
| 38= | 13456327 | Martin Grove Rd & Rexdale Blvd | 14 | 14 | ✓ |
| 38= | 13469800 | Kipling Ave & The Queensway | 14 | 14 | ✓ |
| 45= | 13444062 | Markham Rd & Sheppard Ave E | 13 | 13 | ✓ |
| 45= | 13445553 | Markham Rd & Progress Ave | 13 | 13 | ✓ |
| 45= | 13446551 | Sheppard Ave E & Victoria Park Ave | 13 | 13 | ✓ |
| 45= | 13446827 | Ellesmere Rd & McCowan Rd | 13 | 13 | ✓ |
| 45= | 13447496 | Ellesmere Rd & Midland Ave | 13 | 13 | ✓ |
| 45= | 13448199 | Ellesmere Rd & Birchmount Rd | 13 | 13 | ✓ |


#### Top 50 intersections, all collisions, 2014–2025

| Rank (mine) | Node id | Name in app | Mine | App | Match |
|---|---|---|---|---|---|
| 1 | 13496022 | Lawrence Ave E & Old Lawrence Ave | 2779 | 2779 | ✓ |
| 2 | 13454527 | Highland Hill & Alcester Crt | 2330 | 2330 | ✓ |
| 3 | 13446229 | Progress Ave | 2053 | 2053 | ✓ |
| 4 | 13458380 | Airley Cres & Four Oaks Gt | 1996 | 1996 | ✓ |
| 5 | 13468377 | Spadina Ave & Lake Shore Blvd W & Lower Spadina Ave | 1874 | 1874 | ✓ |
| 6 | 13447843 | Ellesmere Rd & Kennedy Rd | 1719 | 1719 | ✓ |
| 7 | 13446518 | Sheppard Ave E & Parkway Forest Dr | 1713 | 1713 | ✓ |
| 8 | 13449064 | York Mills Rd & Laurentide Dr | 1699 | 1699 | ✓ |
| 9 | 13447779 | Dufferin St & Finch Ave W | 1646 | 1646 | ✓ |
| 10 | 13469065 | Jameson Ave | 1599 | 1599 | ✓ |
| 11 | 13468970 | Lake Shore Blvd W & Jameson Ave | 1570 | 1570 | ✓ |
| 12 | 14074105 | Eglinton Ave E & Lebovic Ave & Hakimi Ave | 1565 | 1565 | ✓ |
| 13 | 13446212 | Ellesmere Rd & Markham Rd | 1514 | 1514 | ✓ |
| 14 | 14130025 | Seton Park Rd & Ferrand Dr | 1423 | 1423 | ✓ |
| 15 | 13449500 | Jane St & Finch Ave W | 1419 | 1419 | ✓ |
| 16 | 13445476 | Kennedy Rd & Sheppard Ave E | 1377 | 1377 | ✓ |
| 17 | 13447964 | Sheppard Ave E & Bayview Ave | 1324 | 1324 | ✓ |
| 18 | 13450163 | Kennedy Rd & Lawrence Ave E | 1314 | 1314 | ✓ |
| 19 | 13502718 | Warden Ave & Canadian Rd | 1269 | 1269 | ✓ |
| 20 | 13456668 | Rexdale Blvd & Kipling Ave | 1238 | 1238 | ✓ |
| 21 | 13448519 | Ellesmere Rd & Warden Ave | 1230 | 1230 | ✓ |
| 22 | 13470006 | Kipling Ave & Evans Ave | 1206 | 1206 | ✓ |
| 23 | 13446142 | Finch Ave E & Yonge St & Finch Ave W | 1195 | 1195 | ✓ |
| 24 | 13445553 | Markham Rd & Progress Ave | 1185 | 1185 | ✓ |
| 25 | 13463232 | Weston Rd & Keele St & St Clair Ave W | 1165 | 1165 | ✓ |
| 26 | 13455040 | Wilson Ave & Jane St | 1156 | 1156 | ✓ |
| 27 | 13454197 | Wilson Ave & Keele St | 1152 | 1152 | ✓ |
| 28 | 13444619 | McCowan Rd & Sheppard Ave E | 1149 | 1149 | ✓ |
| 29 | 13450342 | Weston Rd & Finch Ave W | 1133 | 1133 | ✓ |
| 30 | 13452869 | Kennedy Rd & Eglinton Ave E | 1121 | 1121 | ✓ |
| 31 | 13467447 | Lake Shore Blvd E & Lower Jarvis St | 1082 | 1082 | ✓ |
| 32 | 13451412 | Lawrence Ave E & Victoria Park Ave | 1053 | 1053 | ✓ |
| 33 | 13446608 | Don Mills Rd & Sheppard Ave E | 1050 | 1050 | ✓ |
| 34 | 13444062 | Markham Rd & Sheppard Ave E | 1043 | 1043 | ✓ |
| 35 | 13446075 | Sheppard Ave E & Warden Ave | 1041 | 1041 | ✓ |
| 36 | 13448547 | Markham Rd & Lawrence Ave E | 1020 | 1020 | ✓ |
| 37 | 13449830 | Lawrence Ave E & Midland Ave | 1019 | 1019 | ✓ |
| 38 | 13450142 | Finch Ave W & Arrow Rd & Signet Dr | 996 | 996 | ✓ |
| 39 | 13448689 | Sheppard Ave E & Yonge St & Sheppard Ave W | 985 | 985 | ✓ |
| 40 | 13456952 | Keele St & Lawrence Ave W | 976 | 976 | ✓ |
| 41 | 13451819 | Kipling Ave & Finch Ave W | 967 | 967 | ✓ |
| 42 | 13450818 | Lawrence Ave E & Warden Ave | 961 | 961 | ✓ |
| 43 | 13446827 | Ellesmere Rd & McCowan Rd | 960 | 960 | ✓ |
| 44 | 13467765 | Bay St | 957 | 957 | ✓ |
| 45 | 13469683 | Park Lawn Rd & Lake Shore Blvd W & Marine Parade Dr | 951 | 951 | ✓ |
| 46 | 13443046 | Finch Ave E & Midland Ave | 947 | 947 | ✓ |
| 47 | 13449013 | Ellesmere Rd & Victoria Park Ave & Parkwoods Village Dr | 937 | 937 | ✓ |
| 48= | 13442251 | Markham Rd & Finch Ave E | 928 | 928 | ✓ |
| 48= | 13461271 | Bathurst St & St Clair Ave W | 928 | 928 | ✓ |
| 50 | 13459445 | Danforth Ave & Victoria Park Ave | 924 | 924 | ✓ |


#### Top 50 intersections, fatal + injury, 2014–2025

| Rank (mine) | Node id | Name in app | Mine | App | Match |
|---|---|---|---|---|---|
| 1 | 13496022 | Lawrence Ave E & Old Lawrence Ave | 459 | 459 | ✓ |
| 2 | 13449064 | York Mills Rd & Laurentide Dr | 318 | 318 | ✓ |
| 3 | 13458380 | Airley Cres & Four Oaks Gt | 298 | 298 | ✓ |
| 4 | 13447843 | Ellesmere Rd & Kennedy Rd | 278 | 278 | ✓ |
| 5 | 13447779 | Dufferin St & Finch Ave W | 257 | 257 | ✓ |
| 6 | 13446212 | Ellesmere Rd & Markham Rd | 244 | 244 | ✓ |
| 7 | 13450163 | Kennedy Rd & Lawrence Ave E | 226 | 226 | ✓ |
| 8 | 13468377 | Spadina Ave & Lake Shore Blvd W & Lower Spadina Ave | 224 | 224 | ✓ |
| 9 | 13445476 | Kennedy Rd & Sheppard Ave E | 219 | 219 | ✓ |
| 10 | 13470006 | Kipling Ave & Evans Ave | 216 | 216 | ✓ |
| 11 | 13468970 | Lake Shore Blvd W & Jameson Ave | 214 | 214 | ✓ |
| 12 | 13469065 | Jameson Ave | 208 | 208 | ✓ |
| 13 | 13456668 | Rexdale Blvd & Kipling Ave | 202 | 202 | ✓ |
| 14 | 13445553 | Markham Rd & Progress Ave | 200 | 200 | ✓ |
| 15 | 14130025 | Seton Park Rd & Ferrand Dr | 188 | 188 | ✓ |
| 16 | 13448519 | Ellesmere Rd & Warden Ave | 187 | 187 | ✓ |
| 17 | 13444619 | McCowan Rd & Sheppard Ave E | 181 | 181 | ✓ |
| 18 | 13448547 | Markham Rd & Lawrence Ave E | 180 | 180 | ✓ |
| 19= | 13449500 | Jane St & Finch Ave W | 177 | 177 | ✓ |
| 19= | 13449830 | Lawrence Ave E & Midland Ave | 177 | 177 | ✓ |
| 21 | 13442251 | Markham Rd & Finch Ave E | 173 | 173 | ✓ |
| 22= | 13446551 | Sheppard Ave E & Victoria Park Ave | 172 | 172 | ✓ |
| 22= | 13455040 | Wilson Ave & Jane St | 172 | 172 | ✓ |
| 24 | 13444062 | Markham Rd & Sheppard Ave E | 164 | 164 | ✓ |
| 25 | 13446608 | Don Mills Rd & Sheppard Ave E | 163 | 163 | ✓ |
| 26 | 13452869 | Kennedy Rd & Eglinton Ave E | 161 | 161 | ✓ |
| 27= | 13447964 | Sheppard Ave E & Bayview Ave | 155 | 155 | ✓ |
| 27= | 13449204 | McCowan Rd & Lawrence Ave E | 155 | 155 | ✓ |
| 29 | 13446827 | Ellesmere Rd & McCowan Rd | 154 | 154 | ✓ |
| 30 | 13452283 | Jane St & Sheppard Ave W | 152 | 152 | ✓ |
| 31 | 13454197 | Wilson Ave & Keele St | 151 | 151 | ✓ |
| 32= | 13451412 | Lawrence Ave E & Victoria Park Ave | 149 | 149 | ✓ |
| 32= | 13460075 | Martin Grove Rd & Dixon Rd | 149 | 149 | ✓ |
| 34 | 13459576 | Dixon Rd & Kipling Ave | 145 | 145 | ✓ |
| 35 | 13446075 | Sheppard Ave E & Warden Ave | 144 | 144 | ✓ |
| 36= | 13447139 | Ellesmere Rd & Brimley Rd | 140 | 140 | ✓ |
| 36= | 14228400 | Kennedy Rd & William Kitchen Rd | 140 | 140 | ✓ |
| 38= | 13450818 | Lawrence Ave E & Warden Ave | 139 | 139 | ✓ |
| 38= | 14074105 | Eglinton Ave E & Lebovic Ave & Hakimi Ave | 139 | 139 | ✓ |
| 40= | 13443095 | Sheppard Ave E & Morningside Ave | 137 | 137 | ✓ |
| 40= | 13447299 | Kennedy Rd & Glamorgan Ave & Progress Ave | 137 | 137 | ✓ |
| 40= | 13449501 | Brimley Rd & Lawrence Ave E | 137 | 137 | ✓ |
| 43 | 13450342 | Weston Rd & Finch Ave W | 136 | 136 | ✓ |
| 44 | 13453804 | Concorde Pl & Wynford Dr & Wynford Heights Cres | 135 | 135 | ✓ |
| 45= | 13454752 | Don Mills Rd & Eglinton Ave E | 133 | 133 | ✓ |
| 45= | 13456952 | Keele St & Lawrence Ave W | 133 | 133 | ✓ |
| 47 | 13444423 | Don Mills Rd & Finch Ave E | 131 | 131 | ✓ |
| 48= | 13446142 | Finch Ave E & Yonge St & Finch Ave W | 130 | 130 | ✓ |
| 48= | 13452119 | Brimley Rd & Eglinton Ave E | 130 | 130 | ✓ |
| 50 | 13443837 | Finch Ave E & Warden Ave | 129 | 129 | ✓ |


## Observations (not pass/fail)

Distinct exact coordinate pairs among mapped rows: 18,526; pairs holding 50 or more collisions (all years): 2803, together 501,674 collisions (75.8% of mapped).

The ten busiest intersections of 2025: how many distinct raw coordinates feed each (1–2 means TPS gives every collision there the same point), share fatal + injury, share fail to remain (the app's parking-lot flag uses ≥ 40%), median snap distance.

| Intersection | Collisions | Distinct raw points | Fatal + injury | Fail to remain | Median snap m |
|---|---|---|---|---|---|
| Lake Shore Blvd W & Jameson Ave | 256 | 1 | 19% | 14% | 1.3 |
| Highland Hill & Alcester Crt | 212 | 1 | 4% | 56% | 0.8 |
| Progress Ave | 199 | 2 | 3% | 53% | 2.5 |
| Ellesmere Rd & Kennedy Rd | 190 | 1 | 15% | 17% | 1.2 |
| Airley Cres & Four Oaks Gt | 185 | 1 | 17% | 12% | 1.0 |
| Lawrence Ave E & Old Lawrence Ave | 177 | 1 | 25% | 10% | 1.5 |
| Sheppard Ave E & Parkway Forest Dr | 173 | 2 | 5% | 42% | 5.6 |
| York Mills Rd & Laurentide Dr | 147 | 1 | 21% | 15% | 2.7 |
| Ellesmere Rd & Markham Rd | 137 | 1 | 17% | 15% | 1.1 |
| Kennedy Rd & Lawrence Ave E | 137 | 2 | 13% | 12% | 6.3 |


## 9. External cross-checks: **PASS**

Vision Zero (primary), people killed vs the dataset: 2022: PASS, 2023: PASS, 2024: EXPLAINED, 2025: OPEN_RECENT_YEAR; TPS dashboard: 2022: KNOWN_DIFFERENCE, 2023: KNOWN_DIFFERENCE, 2024: KNOWN_DIFFERENCE, 2025: KNOWN_DIFFERENCE. Only FAIL blocks.

**9a. City of Toronto Vision Zero dashboard (primary comparison)**: City of Toronto Vision Zero dashboard, fatalities (toronto.ca, Vision Zero dashboard), read manually by the maintainer 2026-11-24. Unit: people killed by road-user type. Compared with the sum of `FATALITIES` in the open dataset. PASS = equal; EXPLAINED = the difference fits the City's documented rule: From 1 Jan 2024 the dashboard includes fatalities from cyclist/micromobility collisions in which no motor vehicle was involved (City page, footnote on the fatalities dashboard). OPEN_RECENT_YEAR = the most recent year differs; non-blocking. The City reports a KSI data-transfer issue affecting its dashboard. Source: City of Toronto, Vision Zero "Safety measures and mapping" page (https://www.toronto.ca/services-payments/streets-parking-transportation/road-safety/vision-zero/safety-measures-and-mapping), read 2026-11-24. (The validator itself did not fetch the page.)

| Year | Dataset: people killed | City total | City − dataset | Result | Reason |
|---|---|---|---|---|---|
| 2022 | 50 | 50 | +0 | PASS | equal |
| 2023 | 45 | 45 | +0 | PASS | equal |
| 2024 | 49 | 50 | +1 | EXPLAINED | City has +1 more and +2 more cyclist/micromobility deaths than the dataset has cyclist-involved ones (City 7, dataset 5): fits the City's rule that cyclist/micromobility deaths with no motor vehicle are included from 2024 |
| 2025 | 42 | 40 | -2 | OPEN_RECENT_YEAR | dataset 42 vs City 40: the most recent year; not blocking |

2024: City − dataset by type (exclusive assignment): cyclist +2, micromobility +0, pedestrian +0, motorcycle +0, motorist -1, collisions with no road user flagged +0; City total without micromobility 50 against the dataset's 49.

2025: City − dataset by type (exclusive assignment): cyclist -1, micromobility +2, pedestrian -2, motorcycle -1, motorist +1, collisions with no road user flagged -1; City total without micromobility 38 against the dataset's 42.

**9b. By road-user type against the City.** The dataset flags who was *involved*, not who died, so this is approximate. 'Involved' = people killed in collisions where that road user is flagged (a pedestrian struck by a car is both a pedestrian and a motorist collision, so *motorist* is not given for 'involved'; use 'exclusive'). 'Exclusive' puts each fatal collision into one type, pedestrian first, then cyclist, motorcycle, motorist; collisions with no flag set (unknown road users) are in 'all' only.

| Year | Type | City | Dataset involved | Involved − City | Dataset exclusive | Exclusive − City |
|---|---|---|---|---|---|---|
| 2022 | pedestrian | 22 | 23 | +1 | 23 | +1 |
| 2022 | cyclist | 2 | 2 | +0 | 2 | +0 |
| 2022 | motorcycle | 10 | 9 | -1 | 9 | -1 |
| 2022 | motorist | 16 | n/a (involved by design) | – | 15 | -1 |
| 2022 | micromobility | 0 | – | – | – | – |
| 2022 | **all** | 50 | – | – | 50 | +0 |
| 2023 | pedestrian | 29 | 29 | +0 | 29 | +0 |
| 2023 | cyclist | 1 | 1 | +0 | 1 | +0 |
| 2023 | motorcycle | 5 | 5 | +0 | 5 | +0 |
| 2023 | motorist | 10 | n/a (involved by design) | – | 10 | +0 |
| 2023 | micromobility | 0 | – | – | – | – |
| 2023 | **all** | 45 | – | – | 45 | +0 |
| 2024 | pedestrian | 24 | 24 | +0 | 24 | +0 |
| 2024 | cyclist | 7 | 5 | -2 | 5 | -2 |
| 2024 | motorcycle | 4 | 4 | +0 | 4 | +0 |
| 2024 | motorist | 15 | n/a (involved by design) | – | 16 | +1 |
| 2024 | micromobility | 0 | – | – | – | – |
| 2024 | **all** | 50 | – | – | 49 | -1 |
| 2025 | pedestrian | 19 | 21 | +2 | 21 | +2 |
| 2025 | cyclist | 2 | 3 | +1 | 3 | +1 |
| 2025 | motorcycle | 5 | 7 | +2 | 6 | +1 |
| 2025 | motorist | 12 | n/a (involved by design) | – | 11 | -1 |
| 2025 | micromobility | 2 | – | – | – | – |
| 2025 | **all** | 40 | – | – | 42 | +2 |

Where the dataset (exclusive assignment) differs from the City by type: 2022 pedestrian +1; 2022 motorcycle -1; 2022 motorist -1; 2024 cyclist -2; 2024 motorist +1; 2025 pedestrian +2; 2025 cyclist +1; 2025 motorcycle +1; 2025 motorist -1. In 2022 and 2023 the *totals* agree exactly, and the type splits differ by at most 1 to 2 people in single cells: the dataset's involvement flags cannot reproduce a victim split exactly, so a move of one person between motorist and another type is expected and is not an error.


**9c. TPS Fatal Collisions dashboard**: Toronto Police Service, Fatal Collisions dashboard (tps.ca/data-maps/data-analytics/fatal-collisions/), read manually by the maintainer on 2026-11-24. Unit: fatalities (people killed) by victim road-user type, not fatal collisions. Result **KNOWN_DIFFERENCE (non-blocking)**: the dataset has more people killed than this dashboard in every year, and the dataset matches the *City's* figures (9a) rather than this dashboard (2022 and 2023 exactly). The cause is not in the data; the two TPS products are not reconciled here.

| Year | (a) Fatal collisions (dataset) | (b) People killed (dataset) | TPS dashboard total | (a) − TPS | (b) − TPS | City total | Result |
|---|---|---|---|---|---|---|---|
| 2022 | 48 | 50 | 47 | +1 | +3 | City 50 | KNOWN_DIFFERENCE |
| 2023 | 45 | 45 | 38 | +7 | +7 | City 45 | KNOWN_DIFFERENCE |
| 2024 | 45 | 49 | 46 | -1 | +3 | City 50 | KNOWN_DIFFERENCE |
| 2025 | 39 | 42 | 38 | +1 | +4 | City 40 | KNOWN_DIFFERENCE |

Explanations tested against the TPS dashboard (remaining difference after applying the rule to the dataset's fatal rows; 0 closes the gap):

| Rule | 2022 | 2023 | 2024 | 2025 | Closes the gap in all years? |
|---|---|---|---|---|---|
| H1 leaves out collisions without a location | -2 | +6 | +1 | +4 | no |
| H2 counts fatal collisions, not people | +1 | +7 | -1 | +1 | no |
| H3 leaves out collisions more than 25 m from any intersection | +1 | +7 | +2 | +3 | no |
| H4 leaves out expressway / ramp locations | -1 | +5 | +1 | +2 | no |
| H5 leaves out collisions whose road users are unknown | +2 | +7 | +3 | +3 | no |
| H6 H1 + H3 + H4 + H5 together | -8 | +4 | -2 | +0 | no |

Rows behind those rules: 2022: no location 5, >25 m from an intersection 2, expressway/ramp node 4, unknown road users 1, rows with 2+ deaths 1; 2023: no location 1, >25 m from an intersection 0, expressway/ramp node 2, unknown road users 0, rows with 2+ deaths 0; 2024: no location 2, >25 m from an intersection 1, expressway/ramp node 2, unknown road users 0, rows with 2+ deaths 2; 2025: no location 0, >25 m from an intersection 1, expressway/ramp node 2, unknown road users 1, rows with 2+ deaths 2.

No rule closes the gap in all years. H6 happens to give the TPS dashboard's 2025 figure exactly (residuals 2022: -8, 2023: +4, 2024: -2, 2025: +0) but misses the other years, so I treat that as a coincidence. No duplicate `EVENT_UNIQUE_ID` (also compared ignoring letter case; two ids in the dataset, 2019 and 2025, are lower-case `go-…`), and no two fatal rows share a date within 500 m. Private property cannot be tested (no property-type field; the dataset's own description says fatal collisions exclude it). One observation: the TPS dashboard's 2025 total (38) equals the City's 2025 total (40) minus its 2 micromobility deaths, and the TPS 2022–2024 totals sit 3, 7 and 4 below the City's; I do not draw a conclusion from that.

**9d. Toronto Star 2014–2021 total: not comparable, not quoted (non-blocking).** The article could not be read, so its scope, method and date are unknown and its figure is not used. For reference only, the open dataset holds 526,325 collision rows for 2014–2021 (see check 1 for each year).


## Follow-up: the most repeated raw coordinates

Read-only investigation, run by `validation/hotspots.py`. The 15 exact (lat, lon) pairs with most collisions over 2014–2025 (18,526 distinct pairs hold 661,597 mapped collisions; the top 15 hold 26,243, 4.0%). What is at each point comes from OpenStreetMap: Nominatim reverse geocoding (zoom 18) and an Overpass search for police stations, malls, car parks, supermarkets, schools, stations and motorway ramps within 150 m. City-wide mix of the 661,597 mapped collisions for comparison: fatal 0.10%, injury 14.2%, fail to remain 17.2%, property damage 68.5%; hour bands 0–5 h 5.7%, 6–9 h 16.1%, 10–15 h 39.6%, 16–19 h 28.0%, 20–23 h 10.6%.

| # | Raw point | Collisions 2014–25 | Per year | Nearest intersection (distance) | PD / FTR / injury % / fatal n | Hour bands 0–5 h / 6–9 h / 10–15 h / 16–19 h / 20–23 h | Hour-profile distance | Reading |
|---|---|---|---|---|---|---|---|---|
| 1 | 43.739961, -79.329640 | 2,779 | 232 | Lawrence Ave E / Old Lawrence Ave (1 m) | 77% / 6% / 16% / 1 | 4% / 17% / 39% / 27% / 13% | 0.07 | consistent with a busy junction |
| 2 | 43.723657, -79.451306 | 2,330 | 194 | Highland Hill / Alcester Crt (1 m) | 50% / 47% / 3% / 0 | 5% / 8% / 46% / 31% / 10% | 0.13 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 3 | 43.776636, -79.254241 | 2,017 | 168 | Progress Ave / McCowan Rd S Progress Ave Ramp (3 m) | 49% / 47% / 4% / 0 | 1% / 5% / 49% / 36% / 8% | 0.19 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 4 | 43.697606, -79.336364 | 1,996 | 166 | Airley Cres / Four Oaks Gt (1 m) | 77% / 8% / 15% / 2 | 8% / 18% / 31% / 29% / 14% | 0.12 | consistent with a busy junction |
| 5 | 43.765821, -79.281097 | 1,719 | 143 | Ellesmere Rd / Kennedy Rd (1 m) | 72% / 12% / 16% / 1 | 2% / 11% / 48% / 30% / 8% | 0.13 | consistent with a busy junction |
| 6 | 43.775882, -79.343746 | 1,703 | 142 | Sheppard Ave E / Parkway Forest Dr (6 m) | 57% / 38% / 5% / 0 | 2% / 7% / 48% / 35% / 8% | 0.16 | car-park pattern (collisions in a mall car park, placed at the adjacent intersection) |
| 7 | 43.757767, -79.337953 | 1,699 | 142 | York Mills Rd / Laurentide Dr (3 m) | 74% / 7% / 19% / 0 | 5% / 20% / 36% / 28% / 12% | 0.10 | consistent with a busy junction |
| 8 | 43.768847, -79.466916 | 1,646 | 137 | Dufferin St / Finch Ave W (1 m) | 76% / 9% / 16% / 0 | 5% / 14% / 44% / 29% / 8% | 0.08 | consistent with a busy junction |
| 9 | 43.632513, -79.434300 | 1,599 | 133 | Jameson Ave / Jameson Lakeshore E Ramp / Gardine (5 m) | 79% / 8% / 13% / 1 | 7% / 21% / 33% / 26% / 13% | 0.10 | consistent with a busy junction |
| 10 | 43.633383, -79.434565 | 1,570 | 131 | Lake Shore Blvd W / Jameson Ave / Jameson Av Gar (1 m) | 76% / 10% / 13% / 3 | 8% / 21% / 33% / 23% / 16% | 0.14 | consistent with a busy junction |
| 11 | 43.776431, -79.231745 | 1,514 | 126 | Ellesmere Rd / Markham Rd (1 m) | 72% / 12% / 16% / 0 | 3% / 14% / 42% / 31% / 10% | 0.09 | consistent with a busy junction |
| 12 | 43.638544, -79.392133 | 1,452 | 121 | Spadina Ave / Lake Shore Blvd W / Lower Spadina  (8 m) | 77% / 11% / 13% / 0 | 9% / 16% / 33% / 26% / 17% | 0.13 | consistent with a busy junction |
| 13 | 43.720781, -79.332582 | 1,423 | 119 | Seton Park Rd / Ferrand Dr (1 m) | 78% / 9% / 13% / 0 | 5% / 18% / 35% / 30% / 12% | 0.11 | consistent with a busy junction |
| 14 | 43.757230, -79.517721 | 1,419 | 118 | Jane St / Finch Ave W (4 m) | 69% / 19% / 12% / 0 | 7% / 15% / 40% / 28% / 10% | 0.06 | consistent with a busy junction |
| 15 | 43.783289, -79.288264 | 1,377 | 115 | Kennedy Rd / Sheppard Ave E (0 m) | 71% / 13% / 16% / 2 | 2% / 14% / 40% / 33% / 11% | 0.08 | consistent with a busy junction |

*Hour-profile distance* is the total-variation distance between the point's 24-hour profile and the city's (0 = same, 1 = no overlap). Typical busy junctions land at 0.05–0.10.

**Reading.** 3 of the 15 points have the numbers of a shopping-centre car park: fail-to-remain 38–47% against 17% city-wide, injury + fatal 3–5% against 14%, a mall mapped within 150 m, and collisions concentrated in shopping hours (at Scarborough Town Centre 85% fall between 10:00 and 19:59). That pattern fits real minor collisions in a car park that TPS locates at the street intersection next to it, not an invented location: they are spread over all twelve years with no step, and the hours follow opening times. The other twelve look like ordinary busy junctions: 69–79% property damage, 12–19% injury, normal fail-to-remain shares, and rush-hour profiles. **No police station (and so no collision reporting centre mapped as one) lies within 150 m of any of the 15 points**, and none shows the signature of a reporting location (such a point would hold mostly fail-to-remain reports, at office hours, with no injuries). The app already flags such intersections as parking-lot-like (`lot_rule`); this check supports that flag for the three malls and shows it does not need to be applied to the others. Those three stay in the rankings as the app documents.

Worth a look: point 10 (Lake Shore Blvd W / Jameson Ave) holds 34–147 collisions a year in 2014–2023 (lowest in 2020–2022) but 277 in 2024 and 256 in 2025, while point 9, about 100 m away on the Jameson ramp, fell from 225 (2015) to 59 (2025). Either a real change or TPS locating the same area's collisions differently from 2024; the data cannot tell which.

### What OpenStreetMap shows at each point

**1. 43.739961, -79.329640** (2,779 collisions; per year 14:228, 15:461, 16:350, 17:292, 18:219, 19:199, 20:98, 21:119, 22:206, 23:195, 24:235, 25:177)
- OSM address: Lawrence Avenue East, Victoria Village, Parkwoods-O'Connor Hills, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**2. 43.723657, -79.451306** (2,330 collisions; per year 14:276, 15:199, 16:185, 17:207, 18:215, 19:200, 20:80, 21:100, 22:199, 23:244, 24:213, 25:212)
- OSM address: Highland Hill, Yorkdale-Glen Park, Eglinton—Lawrence, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed; shop=mall: Yorkdale Shopping Centre
- Evidence: fail-to-remain share 47% (city 17%); fatal+injury only 3% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.13) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**3. 43.776636, -79.254241** (2,017 collisions; per year 14:155, 15:174, 16:162, 17:192, 18:230, 19:225, 20:79, 21:95, 22:157, 23:156, 24:197, 25:195)
- OSM address: Progress Avenue, Bendale-Glen Andrew, Scarborough Centre, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (surface): P1, P2; shop=mall: Scarborough Town Centre
- Evidence: fail-to-remain share 47% (city 17%); fatal+injury only 4% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.19) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**4. 43.697606, -79.336364** (1,996 collisions; per year 14:157, 15:261, 16:235, 17:211, 18:122, 19:151, 20:78, 21:74, 22:161, 23:180, 24:181, 25:185)
- OSM address: Airley Crescent, Old East York, Toronto—Danforth, Toronto, Ontario, Canada
- Within 150 m: nothing of the listed kinds within 150 m
- Evidence: none of the indicators → **consistent with a busy junction**

**5. 43.765821, -79.281097** (1,719 collisions; per year 14:116, 15:143, 16:127, 17:137, 18:151, 19:165, 20:101, 21:84, 22:128, 23:174, 24:203, 25:190)
- OSM address: Ellesmere Road, Dorset Park, Scarborough Centre, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.13) → **consistent with a busy junction**

**6. 43.775882, -79.343746** (1,703 collisions; per year 14:160, 15:160, 16:177, 17:162, 18:167, 19:156, 20:56, 21:59, 22:107, 23:171, 24:156, 25:172)
- OSM address: Sheppard Avenue East, Don Valley Village, Don Valley North, North York, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): Fairview Mall Parking; parking (surface): Fairview Mall Parking; shop=mall: CF Fairview Mall
- Evidence: fail-to-remain share 38% (city 17%); fatal+injury only 5% (city 14%); mall within 150 m; hour profile differs from the city's (distance 0.16) → **car-park pattern (collisions in a mall car park, placed at the adjacent intersection)**

**7. 43.757767, -79.337953** (1,699 collisions; per year 14:151, 15:246, 16:164, 17:194, 18:141, 19:121, 20:58, 21:89, 22:119, 23:130, 24:139, 25:147)
- OSM address: York Mills Road, Parkway West, Parkwoods-O'Connor Hills, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed
- Evidence: none of the indicators → **consistent with a busy junction**

**8. 43.768847, -79.466916** (1,646 collisions; per year 14:150, 15:169, 16:202, 17:170, 18:127, 19:135, 20:82, 21:67, 22:111, 23:140, 24:159, 25:134)
- OSM address: Finch Avenue West, Bathurst Manor, York Centre, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**9. 43.632513, -79.434300** (1,599 collisions; per year 14:114, 15:225, 16:205, 17:215, 18:174, 19:135, 20:90, 21:76, 22:120, 23:91, 24:95, 25:59)
- OSM address: Jameson Avenue, South Parkdale, Parkdale—High Park, Toronto, Ontario, Canada
- Within 150 m: highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed
- Evidence: none of the indicators → **consistent with a busy junction**

**10. 43.633383, -79.434565** (1,570 collisions; per year 14:93, 15:127, 16:124, 17:108, 18:116, 19:139, 20:34, 21:61, 22:88, 23:147, 24:277, 25:256)
- OSM address: Lake Shore Boulevard West, South Parkdale, Parkdale—High Park, Toronto, Ontario, Canada
- Within 150 m: amenity=hospital: E.W. Bickle Centre for Complex Continuing Care; highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed; parking (surface): unnamed; parking (underground): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.14) → **consistent with a busy junction**

**11. 43.776431, -79.231745** (1,514 collisions; per year 14:106, 15:97, 16:138, 17:160, 18:191, 19:149, 20:83, 21:77, 22:117, 23:132, 24:127, 25:137)
- OSM address: Ellesmere Road, Golfdale-Cedarbrae-Woburn, Scarborough—Guildwood, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): unnamed; parking (surface): unnamed; shop=supermarket: Panchvati Supermarket
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**12. 43.638544, -79.392133** (1,452 collisions; per year 14:58, 15:141, 16:132, 17:163, 18:137, 19:111, 20:69, 21:67, 22:102, 23:142, 24:198, 25:132)
- OSM address: Spadina Avenue, Harbourfront-CityPlace, Downtown, Spadina—Fort York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway: Gardiner Expressway; highway=motorway_link: unnamed; parking (multi-storey): unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one); hour profile differs from the city's (distance 0.13) → **consistent with a busy junction**

**13. 43.720781, -79.332582** (1,423 collisions; per year 14:108, 15:214, 16:192, 17:151, 18:110, 19:130, 20:49, 21:55, 22:76, 23:112, 24:107, 25:119)
- OSM address: Ferrand Drive, Flemingdon Park, Don Valley East, North York, Toronto, Ontario, Canada
- Within 150 m: highway=motorway_link: unnamed; parking (multi-storey): unnamed; parking (surface): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**

**14. 43.757230, -79.517721** (1,419 collisions; per year 14:144, 15:182, 16:165, 17:163, 18:184, 19:144, 20:76, 21:58, 22:65, 23:82, 24:78, 25:78)
- OSM address: Jane and Finch, Jane Street, Black Creek, Humber River—Black Creek, North York, Toronto, Ontario, Canada
- Within 150 m: parking (surface): Jane-Finch Mall Parking Lot; railway=station: Jane and Finch; shop=mall: Yorkgate Mall
- Evidence: mall within 150 m → **consistent with a busy junction**

**15. 43.783289, -79.288264** (1,377 collisions; per year 14:119, 15:149, 16:139, 17:142, 18:135, 19:126, 20:82, 21:74, 22:92, 23:97, 24:92, 25:130)
- OSM address: Sheppard Avenue East, Agincourt South-Malvern West, Scarborough—Agincourt, Scarborough, Toronto, Ontario, Canada
- Within 150 m: parking (multi-storey): unnamed; parking (surface): unnamed; parking (underground): unnamed
- Evidence: a car park is mapped within 150 m (most junctions have one) → **consistent with a busy junction**


### The point 274 m from the Highway 400 ramp node

Raw point **43.762510, -79.532380** (Highway 400 / Finch 400 N Ramp, 274 m away): **34 collisions** in 2014–2025 (per year: 2014: 2, 2015: 1, 2016: 6, 2017: 1, 2018: 2, 2019: 2, 2020: 1, 2021: 2, 2022: 4, 2023: 4, 2024: 5, 2025: 4).
- Severity: fatal 0, injury 4, fail to remain 10, property damage 20 (shares 59% PD / 29% FTR / 12% injury). Hour profile distance to the city: 0.35.
- OSM: Highway 400, Black Creek, Humber River—Black Creek, North York, Toronto, Ontario, Canada. Within 150 m: highway=motorway: Highway 400.
- Other raw points within 25 m of it: 0 collisions.

Hexagon layer (the app's pointy-top grid, rebuilt from the app's city files exactly as the app places collisions: assigned ones at their intersection, unassigned ones at their own coordinates). The cell containing this point:

| Period | Hex radius | Collisions in the cell | …of which at this point | Rank among non-empty cells | p99 cell | Busiest cell |
|---|---|---|---|---|---|---|
| 2025 | 500 m | 13 | 4 | 750 of 966 | 337 | 475 |
| 2025 | 354 m | 4 | 4 | 1464 of 1,776 | 203 | 340 |
| 2025 | 250 m | 4 | 4 | 2047 of 3,076 | 133 | 273 |
| 2025 | 177 m | 4 | 4 | 2446 of 4,693 | 95 | 332 |
| 2025 | 125 m | 4 | 4 | 2688 of 6,400 | 76 | 273 |
| 2025 | 88 m | 4 | 4 | 2785 of 7,884 | 67 | 315 |
| 2014–2025 | 500 m | 105 | 34 | 813 of 984 | 3676 | 6,361 |
| 2014–2025 | 354 m | 35 | 34 | 1614 of 1,853 | 2339 | 3,728 |
| 2014–2025 | 250 m | 34 | 34 | 2363 of 3,394 | 1544 | 2,779 |
| 2014–2025 | 177 m | 34 | 34 | 2898 of 5,825 | 1048 | 3,353 |
| 2014–2025 | 125 m | 34 | 34 | 3263 of 9,133 | 797 | 2,779 |
| 2014–2025 | 88 m | 34 | 34 | 3460 of 12,637 | 644 | 3,169 |


### What the TPS documentation says about coordinates

Read from the TPS ArcGIS feature service (https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Traffic_Collisions_Open_Data/FeatureServer/0, layer description and field aliases, fetched when this was run). The TPS data-portal pages and downloadable documentation (tps.ca, open data portal) answered HTTP 403 to automated fetches here and could not be read.

Layer description, verbatim:

> This dataset includes all Motor Vehicle Collision (MVC) occurrences by their occurrence date and related offences. The MVC categories include property damage (PD) collisions, Fail to Remain (FTR) collisions, injury collisions and fatalities. This data is provided at the occurrence level, therefore multiple offences and/or victims can be associated with each record. Traffic Collisions DashboardDownload DocumentationIn this dataset, a collision is defined as the contact resulting from the motion of a motor vehicle or streetcar or its load, which produces property damage, injury or death. The term collision indicates that the initial point of contact involved at least one motor vehicle or streetcar.Definitions:Fatal Collisions occur when an individual’s injuries from a MVC result in a fatality within 30 days. Please note this category excludes:(i)   Occurrences on private property(ii)  Occurrences related to sudden death prior to collision (suicide or medical episode)(iii) Occurrences where the individual has died more than 30 days after the collisionPersonal Injury Collisions occur when an individual involved in a MVC suffers personal injuries. Fail to Remain Collisions occur when an individual involved in a MVC fails to stop and provide their information at the scene of a collision.Property Damage Collisions occur when an individual’s property has been damaged in a MVC or the value of damages is less than $2,000 for all involved parties.This data does not include occurrences that have been deemed unfounded. The definition of unfounded according to Statistics Canada is: “It has been determined through police investigation that the offence reported did not occur, nor was it attempted” (Statistics Canada, 2020).**** Statistics Canada. 2020. Uniform Crime Reporting Manual. Surveys and Statistical Programs. Canadian Centre for Justice Statistics.

The layer's field list gives the location fields (`LAT_WGS84`, `LONG_WGS84`, `HOOD_158`, `NEIGHBOURHOOD_158`, `DIVISION`) no description at all, only their names.

Location-related words in the description (the only text I could read): private property. **The readable documentation says nothing about default, placeholder, offset or approximate coordinates, nor about (0, 0) or how a location is assigned.** The one related statement is that *fatal* collisions exclude occurrences on private property, which says nothing about non-fatal ones. It does not say how a location is chosen, so whether TPS assigns private-property or reporting-centre collisions to a nominal point is unknown from this source; the evidence above is the only guide.


## Follow-up: Lake Shore Blvd W / Jameson Ave, and similar shifts city-wide

Run by `validation/shifts.py` (read-only, raw TPS rows only). 'Point A' = 43.633383, −79.434565 (Lake Shore Blvd W / Jameson Ave). 'Point B' = 43.632513, −79.434300, about 100 m south, on the Jameson / Gardiner ramp side. A *point* is an exact (lat, lon) pair as TPS publishes it.

The points are 99 m apart. Collisions per year; 'within 400 m' is every mapped collision within 400 m of A (A and B included); 'ring 400 m–1.5 km' is the surrounding area; the last two columns are the city's mapped total and the share of rows that have a location.

| Year | A | B | A + B | Within 400 m of A | Ring 400 m–1.5 km | City mapped | Rows with location |
|---|---|---|---|---|---|---|---|
| 2014 | 93 | 114 | 207 | 250 | 623 | 53,611 | 83.0% |
| 2015 | 127 | 225 | 352 | 401 | 766 | 58,853 | 87.5% |
| 2016 | 124 | 205 | 329 | 369 | 776 | 62,010 | 89.0% |
| 2017 | 108 | 215 | 323 | 381 | 818 | 64,401 | 86.8% |
| 2018 | 116 | 174 | 290 | 367 | 833 | 64,077 | 80.8% |
| 2019 | 139 | 135 | 274 | 346 | 754 | 64,988 | 78.5% |
| 2020 | 34 | 90 | 124 | 168 | 461 | 36,415 | 81.4% |
| 2021 | 61 | 76 | 137 | 198 | 447 | 35,699 | 81.6% |
| 2022 | 88 | 120 | 208 | 270 | 606 | 48,707 | 82.3% |
| 2023 | 147 | 91 | 238 | 317 | 761 | 57,150 | 84.6% |
| 2024 | 277 | 95 | 372 | 451 | 786 | 58,717 | 83.7% |
| 2025 | 256 | 59 | 315 | 387 | 724 | 56,969 | 84.3% |

Severity mix per year, fatal / injury / fail to remain / property damage (share fatal + injury):

| Year | Point A | Point B |
|---|---|---|
| 2014 | 0 / 7 / 12 / 74 (8% F+I) | 0 / 5 / 13 / 96 (4% F+I) |
| 2015 | 1 / 14 / 11 / 101 (12% F+I) | 0 / 25 / 18 / 182 (11% F+I) |
| 2016 | 0 / 16 / 11 / 97 (13% F+I) | 1 / 27 / 19 / 158 (14% F+I) |
| 2017 | 1 / 15 / 9 / 83 (15% F+I) | 0 / 32 / 16 / 167 (15% F+I) |
| 2018 | 0 / 18 / 12 / 86 (16% F+I) | 0 / 20 / 14 / 140 (11% F+I) |
| 2019 | 0 / 15 / 13 / 111 (11% F+I) | 0 / 12 / 7 / 116 (9% F+I) |
| 2020 | 0 / 3 / 3 / 28 (9% F+I) | 0 / 7 / 6 / 77 (8% F+I) |
| 2021 | 0 / 6 / 3 / 52 (10% F+I) | 0 / 10 / 5 / 61 (13% F+I) |
| 2022 | 1 / 4 / 4 / 79 (6% F+I) | 0 / 10 / 8 / 102 (8% F+I) |
| 2023 | 0 / 22 / 23 / 102 (15% F+I) | 0 / 17 / 10 / 64 (19% F+I) |
| 2024 | 0 / 43 / 25 / 209 (16% F+I) | 0 / 27 / 10 / 58 (28% F+I) |
| 2025 | 0 / 48 / 35 / 173 (19% F+I) | 0 / 15 / 8 / 36 (25% F+I) |

Point A before and after: 2014–2019 averaged 118 collisions a year (12% fatal + injury, 10% fail to remain, pedestrian 0.4%, cyclist 0.1%); 2024–2025 averaged 266 (17% fatal + injury, 11% fail to remain, pedestrian 0.4%, cyclist 0.0%). Hour 0–5 share 7% → 8%.


### City-wide search for 'one point rises, a neighbour falls'

Candidates: the 1,467 exact coordinate points with at least 100 collisions over 2014–2025 (408,098 collisions); 327 pairs of them lie within 150 m of each other. For every pair and every year-to-year step 2014→2015 … 2024→2025, in either direction, I look for one point that **at least doubles (+100%)** while the other **falls by at least half (−50%)**, each moving at least 40 collisions, from a base of at least 40 (the riser: 20). Pairs are ranked by the smaller of the two moves (the amount that could have been *transferred*). 'Net' is the change of the pair's combined count: a pure re-assignment has net ≈ 0.

**1 pair-years meet that rule.**

| Step | Riser (point, nearest intersection) | Riser | Faller (point, nearest intersection) | Faller | Metres apart | Net change of pair | Next year: riser / faller |
|---|---|---|---|---|---|---|---|
| 2016→2017 | 43.79632, -79.41962<br>Yonge St / Abitibi Ave | 22 → 81 (+268%) | 43.79548, -79.41942<br>Yonge St / Athabaska Ave | 70 → 24 (-66%) | 95 | +13 | 59 / 21 |

Where the Lake Shore pair stands on the same rule: A's biggest single-year rise was +88% (2023→2024), B's biggest single-year fall -38% (2024→2025). They never moved in opposite directions in the same year by those amounts, so the pair **does not meet the rule** (B's fall to 59 in 2025 was −38% on 95; A's 2024 rise was +88% on 147).

With a looser rule (riser +50% or more, faller −25% or more, each at least 30 collisions) there are **1** pair-years; the 10 largest:

| Step | Riser | Riser counts | Faller | Faller counts | Metres apart | Net |
|---|---|---|---|---|---|---|
| 2016→2017 | Yonge St / Abitibi Ave | 22 → 81 (+268%) | Yonge St / Athabaska Ave | 70 → 24 (-66%) | 95 | +13 |

Of the 1 pair-years under the strict rule, 0 have a net change within ±25% of the amount moved (what a pure re-assignment would look like).


### Conclusion

**Undecidable from TPS data alone, with the evidence leaning towards a real increase at point A rather than a TPS re-assignment.**

- *Against a re-assignment from B to A:* A's rise is 2022→2023→2024: 88 → 147 → 277, while B did not fall in those years (120 → 91 → 95); B's decline is slow and mostly earlier (225 in 2015 to 120 in 2022). The pair's combined count rose from 208 (2022) to 372 (2024), so nothing was subtracted from B to pay for A. The mapped collisions within 400 m of A rose by 134 in 2024 and A alone by 130, and the 400 m–1.5 km ring did not fall (761 → 786), so the extra collisions did not come from the surrounding mapped points either.
- *Against a data-wide change:* the city's mapped total changed by only +2.7% in 2024 and the share of rows with a location was stable (84.6% → 83.7% → 84.3%).
- *The rise is in the serious collisions too:* injury collisions at A went from 4 (2022) and 22 (2023) to 43 and 48. Injury collisions are the least sensitive to reporting practice (docs/DATA_NOTES.md), which is what a real change at the site would look like.
- *What the data cannot rule out:* TPS could have started in 2024 to place collisions from further away (for instance Lake Shore Blvd or Gardiner ramp collisions it used to leave without a location, or place at other points more than 1.5 km away) on this intersection. Rows without any location stayed at the same share citywide, which argues against that, but the TPS documentation says nothing about how locations are assigned (see the previous section), so a change in practice cannot be excluded.
- *City-wide:* only 1 of 7,194 possible pair-steps meets the strict rule: 2016→2017, 95 m apart, +59 at the riser and −46 at the faller, net +13, and the split persisted the following year. That one looks like a partial move of collisions between two neighbouring points (a data-assignment effect or a local change we cannot tell apart); the looser rule finds 1. A real re-assignment by TPS is therefore rare in this data, and the Lake Shore pair is not an instance of the pattern. (The search only covers points with 100+ collisions in total, within 150 m of another such point, so a shift to or from a low-volume point would not show.)

**What to do:** treat the 2024–2025 count at Lake Shore / Jameson (the app's top intersection in 2025, 256 collisions) as a real, large increase until TPS says otherwise; the app's numbers match the raw data exactly. An enquiry to TPS Analytics and Innovation about whether location assignment at this site changed in 2024 would settle it.

