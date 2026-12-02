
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

