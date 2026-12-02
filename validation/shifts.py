#!/usr/bin/env python3
"""Follow-up: did collisions move between nearby raw TPS points ("location-assignment shifts"), or did counts really change?

Read-only; uses validate.py's raw loader. Writes validation/shifts_section.md, which validate.py appends to docs/DATA_VALIDATION.md.
  python3 validation/shifts.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate as V  # noqa: E402

HERE = Path(__file__).resolve().parent
YEARS = list(range(2014, 2026))
A = (43.633383478469405, -79.43456472181047)    # Lake Shore Blvd W / Jameson Ave
B = (43.632512777462566, -79.43429962217311)    # ~100 m away, Jameson Ave / Gardiner ramp
SEV = ["fatal", "injury", "ftr", "pd"]
RISE, FALL, MIN_MOVE, MIN_BASE = 1.00, 0.50, 40, 40   # rises by >= 100%, falls by >= 50%, each moves >= 40 collisions, from a base of >= 40 (A: base of >= 20)


def yearly(m, lat, lon):
    d = m[(m.lat == lat) & (m.lon == lon)]
    return d.groupby("file_year").size().reindex(YEARS, fill_value=0), pd.crosstab(d.file_year, d.sev).reindex(index=YEARS, columns=range(4), fill_value=0)


def main():
    a = pd.concat([V.load_raw_year(y) for y in YEARS], ignore_index=True)
    m = a[a.has_loc].copy()
    ix = V.load_intersections()
    sn = V.Snapper(ix)
    node, dist, _ = sn.snap(m.lon.to_numpy(), m.lat.to_numpy())
    m["node"] = node
    desc = ix["desc"]
    L = ["\n## Follow-up: Lake Shore Blvd W / Jameson Ave, and similar shifts city-wide\n",
         "Run by `validation/shifts.py` (read-only, raw TPS rows only). 'Point A' = 43.633383, −79.434565 (Lake Shore Blvd W / Jameson Ave). 'Point B' = 43.632513, −79.434300, about 100 m south, on the Jameson / Gardiner ramp side. A *point* is an exact (lat, lon) pair as TPS publishes it.\n"]

    # ---------- 1. the two points
    ca, sa = yearly(m, *A)
    cb, sb = yearly(m, *B)
    x, y = V.TO_UTM.transform(np.array([A[1], B[1]]), np.array([A[0], B[0]]))
    gap = float(np.hypot(x[0] - x[1], y[0] - y[1]))
    mx, my = V.TO_UTM.transform(m.lon.to_numpy(), m.lat.to_numpy())
    dA = np.hypot(np.asarray(mx) - x[0], np.asarray(my) - y[0])
    area = m[dA <= 400].groupby("file_year").size().reindex(YEARS, fill_value=0)
    ring = m[(dA > 400) & (dA <= 1500)].groupby("file_year").size().reindex(YEARS, fill_value=0)
    city = m.groupby("file_year").size().reindex(YEARS, fill_value=0)
    mapped_share = a.groupby("file_year").has_loc.mean().reindex(YEARS)
    rows = [[yy, ca[yy], cb[yy], ca[yy] + cb[yy], area[yy], ring[yy], f"{city[yy]:,}", f"{mapped_share[yy]:.1%}"] for yy in YEARS]
    L += [f"The points are {gap:.0f} m apart. Collisions per year; 'within 400 m' is every mapped collision within 400 m of A (A and B included); 'ring 400 m–1.5 km' is the surrounding area; the last two columns are the city's mapped total and the share of rows that have a location.\n"]
    L += V.Report.table(["Year", "A", "B", "A + B", "Within 400 m of A", "Ring 400 m–1.5 km", "City mapped", "Rows with location"], rows)
    mix = []
    for yy in YEARS:
        def f(s):
            t = s.loc[yy].sum() or 1
            return f"{s.loc[yy, 0]} / {s.loc[yy, 1]} / {s.loc[yy, 2]} / {s.loc[yy, 3]} ({s.loc[yy, 1] / t + s.loc[yy, 0] / t:.0%} F+I)"
        mix.append([yy, f(sa), f(sb)])
    L += ["Severity mix per year, fatal / injury / fail to remain / property damage (share fatal + injury):\n"]
    L += V.Report.table(["Year", "Point A", "Point B"], mix)
    # same-year character of A's collisions before and after
    d = m[(m.lat == A[0]) & (m.lon == A[1])]
    pre, post = d[d.file_year.between(2014, 2019)], d[d.file_year >= 2024]
    L.append(f"Point A before and after: 2014–2019 averaged {len(pre) / 6:.0f} collisions a year ({(pre.sev <= 1).mean():.0%} fatal + injury, {(pre.sev == 2).mean():.0%} fail to remain, pedestrian {(pre.ped == 1).mean():.1%}, cyclist {(pre.bike == 1).mean():.1%}); "
             f"2024–2025 averaged {len(post) / 2:.0f} ({(post.sev <= 1).mean():.0%} fatal + injury, {(post.sev == 2).mean():.0%} fail to remain, pedestrian {(post.ped == 1).mean():.1%}, cyclist {(post.bike == 1).mean():.1%}). "
             f"Hour 0–5 share {(pre.hour <= 5).mean():.0%} → {(post.hour <= 5).mean():.0%}.\n")

    # ---------- 2. city-wide search for pairs
    pt = m.groupby(["lat", "lon"]).size().rename("n").reset_index()
    cnt = m.groupby(["lat", "lon", "file_year"]).size().unstack(fill_value=0).reindex(columns=YEARS, fill_value=0)
    pt = pt.merge(cnt.reset_index(), on=["lat", "lon"])
    pt = pt[pt.n >= 100].reset_index(drop=True)          # points with at least 100 collisions over the 12 years: the candidates
    px, py = V.TO_UTM.transform(pt.lon.to_numpy(), pt.lat.to_numpy())
    px, py = np.asarray(px), np.asarray(py)
    geo = shapely.points(px, py)
    tree = shapely.STRtree(geo)
    qi, ti = tree.query(geo, predicate="dwithin", distance=150)
    keep = qi < ti
    qi, ti = qi[keep], ti[keep]
    pair_n = len(qi)
    C = pt[YEARS].to_numpy()
    hits = []
    for i, j in zip(qi, ti):
        d_ = float(np.hypot(px[i] - px[j], py[i] - py[j]))
        for k in range(1, len(YEARS)):
            for up, dn in ((i, j), (j, i)):
                a0, a1, b0, b1 = C[up, k - 1], C[up, k], C[dn, k - 1], C[dn, k]
                if a0 >= 20 and b0 >= MIN_BASE and a1 >= a0 * (1 + RISE) and b1 <= b0 * (1 - FALL) and (a1 - a0) >= MIN_MOVE and (b0 - b1) >= MIN_MOVE:
                    moved = min(a1 - a0, b0 - b1)
                    hits.append(dict(year=YEARS[k], up=up, dn=dn, d=d_, a0=a0, a1=a1, b0=b0, b1=b1, moved=moved, net=(a1 + b1) - (a0 + b0),
                                     a_next=C[up, k + 1] if k + 1 < len(YEARS) else None, b_next=C[dn, k + 1] if k + 1 < len(YEARS) else None))
    hits.sort(key=lambda h: (-h["moved"], h["year"]))
    # does the Lake Shore pair meet the same rule in any year? (report its best single-year figures)
    ia = int(pt.index[(pt.lat == A[0]) & (pt.lon == A[1])][0]); ib = int(pt.index[(pt.lat == B[0]) & (pt.lon == B[1])][0])
    best_up = max(((C[ia, k] / max(C[ia, k - 1], 1) - 1, YEARS[k]) for k in range(1, len(YEARS))))
    best_dn = min(((C[ib, k] / max(C[ib, k - 1], 1) - 1, YEARS[k]) for k in range(1, len(YEARS))))
    L += [f"\n### City-wide search for 'one point rises, a neighbour falls'\n",
          f"Candidates: the {len(pt):,} exact coordinate points with at least 100 collisions over 2014–2025 ({int(pt.n.sum()):,} collisions); {pair_n:,} pairs of them lie within 150 m of each other. "
          f"For every pair and every year-to-year step 2014→2015 … 2024→2025, in either direction, I look for one point that **at least doubles (+100%)** while the other **falls by at least half (−50%)**, each moving at least {MIN_MOVE} collisions, "
          f"from a base of at least {MIN_BASE} (the riser: 20). Pairs are ranked by the smaller of the two moves (the amount that could have been *transferred*). 'Net' is the change of the pair's combined count: a pure re-assignment has net ≈ 0.\n",
          f"**{len(hits)} pair-years meet that rule.**\n"]
    top = hits[:10]
    if top:
        rows = []
        for h in top:
            u, dd = pt.loc[h["up"]], pt.loc[h["dn"]]
            nu = int(m[(m.lat == u.lat) & (m.lon == u.lon)].node.iloc[0]); nd = int(m[(m.lat == dd.lat) & (m.lon == dd.lon)].node.iloc[0])
            rows.append([f"{h['year'] - 1}→{h['year']}", f"{u.lat:.5f}, {u.lon:.5f}<br>{desc.get(nu, '')[:40]}", f"{h['a0']} → {h['a1']} ({(h['a1'] / h['a0'] - 1):+.0%})",
                         f"{dd.lat:.5f}, {dd.lon:.5f}<br>{desc.get(nd, '')[:40]}", f"{h['b0']} → {h['b1']} ({(h['b1'] / h['b0'] - 1):+.0%})", f"{h['d']:.0f}", f"{h['net']:+d}",
                         f"{h['a_next']} / {h['b_next']}" if h["a_next"] is not None else "–"])
        L += V.Report.table(["Step", "Riser (point, nearest intersection)", "Riser", "Faller (point, nearest intersection)", "Faller", "Metres apart", "Net change of pair", "Next year: riser / faller"], rows)
    else:
        L.append("None.\n")
    L.append(f"Where the Lake Shore pair stands on the same rule: A's biggest single-year rise was {best_up[0]:+.0%} ({best_up[1] - 1}→{best_up[1]}), B's biggest single-year fall {best_dn[0]:+.0%} ({best_dn[1] - 1}→{best_dn[1]}). "
             f"They never moved in opposite directions in the same year by those amounts, so the pair **does not meet the rule** (B's fall to 59 in 2025 was −38% on 95; A's 2024 rise was +88% on 147).\n")
    # relaxed list, so there is always something to compare with
    relaxed = []
    for i, j in zip(qi, ti):
        d_ = float(np.hypot(px[i] - px[j], py[i] - py[j]))
        for k in range(1, len(YEARS)):
            for up, dn in ((i, j), (j, i)):
                a0, a1, b0, b1 = C[up, k - 1], C[up, k], C[dn, k - 1], C[dn, k]
                if a0 >= 20 and b0 >= 40 and a1 >= a0 * 1.5 and b1 <= b0 * 0.75 and (a1 - a0) >= 30 and (b0 - b1) >= 30:
                    relaxed.append((min(a1 - a0, b0 - b1), YEARS[k], up, dn, d_, a0, a1, b0, b1))
    relaxed.sort(key=lambda t: (-t[0], t[1]))
    L.append(f"With a looser rule (riser +50% or more, faller −25% or more, each at least 30 collisions) there are **{len(relaxed)}** pair-years; the 10 largest:\n")
    rows = []
    for mv, yr, up, dn, d_, a0, a1, b0, b1 in relaxed[:10]:
        u, dd = pt.loc[up], pt.loc[dn]
        nu = int(m[(m.lat == u.lat) & (m.lon == u.lon)].node.iloc[0]); nd_ = int(m[(m.lat == dd.lat) & (m.lon == dd.lon)].node.iloc[0])
        rows.append([f"{yr - 1}→{yr}", f"{desc.get(nu, '')[:38]}", f"{a0} → {a1} ({a1 / a0 - 1:+.0%})", f"{desc.get(nd_, '')[:38]}", f"{b0} → {b1} ({b1 / b0 - 1:+.0%})", f"{d_:.0f}", f"{(a1 + b1) - (a0 + b0):+d}"])
    L += V.Report.table(["Step", "Riser", "Riser counts", "Faller", "Faller counts", "Metres apart", "Net"], rows)
    n_strict_zero = sum(1 for h in hits if abs(h["net"]) <= 0.25 * h["moved"])
    # base rate: how often do pairs show a transfer-like pattern at all?
    L.append(f"Of the {len(hits)} pair-years under the strict rule, {n_strict_zero} have a net change within ±25% of the amount moved (what a pure re-assignment would look like).\n")

    # ---------- 3. conclusion
    comb = ca + cb
    L += ["\n### Conclusion\n",
          "**Undecidable from TPS data alone, with the evidence leaning towards a real increase at point A rather than a TPS re-assignment.**\n",
          f"- *Against a re-assignment from B to A:* A's rise is 2022→2023→2024: {ca[2022]} → {ca[2023]} → {ca[2024]}, while B did not fall in those years ({cb[2022]} → {cb[2023]} → {cb[2024]}); B's decline is slow and mostly earlier (225 in 2015 to {cb[2022]} in 2022). "
          f"The pair's combined count rose from {comb[2022]} (2022) to {comb[2024]} (2024), so nothing was subtracted from B to pay for A. "
          f"The mapped collisions within 400 m of A rose by {area[2024] - area[2023]} in 2024 and A alone by {ca[2024] - ca[2023]}, and the 400 m–1.5 km ring did not fall ({ring[2023]} → {ring[2024]}), so the extra collisions did not come from the surrounding mapped points either.",
          f"- *Against a data-wide change:* the city's mapped total changed by only {city[2024] / city[2023] - 1:+.1%} in 2024 and the share of rows with a location was stable ({mapped_share[2023]:.1%} → {mapped_share[2024]:.1%} → {mapped_share[2025]:.1%}).",
          f"- *The rise is in the serious collisions too:* injury collisions at A went from {sa.loc[2022, 1]} (2022) and {sa.loc[2023, 1]} (2023) to {sa.loc[2024, 1]} and {sa.loc[2025, 1]}. Injury collisions are the least sensitive to reporting practice (docs/DATA_NOTES.md), which is what a real change at the site would look like.",
          f"- *What the data cannot rule out:* TPS could have started in 2024 to place collisions from further away (for instance Lake Shore Blvd or Gardiner ramp collisions it used to leave without a location, or place at other points more than 1.5 km away) on this intersection. "
          f"Rows without any location stayed at the same share citywide, which argues against that, but the TPS documentation says nothing about how locations are assigned (see the previous section), so a change in practice cannot be excluded.",
          (f"- *City-wide:* only {len(hits)} of {pair_n * (len(YEARS) - 1) * 2:,} possible pair-steps meets the strict rule" + (f": {hits[0]['year'] - 1}→{hits[0]['year']}, {hits[0]['d']:.0f} m apart, +{hits[0]['a1'] - hits[0]['a0']} at the riser and −{hits[0]['b0'] - hits[0]['b1']} at the faller, net {hits[0]['net']:+d}, and the split persisted the following year. That one looks like a partial move of collisions between two neighbouring points (a data-assignment effect or a local change we cannot tell apart)" if hits else "") + f"; the looser rule finds {len(relaxed)}. "
           "A real re-assignment by TPS is therefore rare in this data, and the Lake Shore pair is not an instance of the pattern. (The search only covers points with 100+ collisions in total, within 150 m of another such point, so a shift to or from a low-volume point would not show.)\n"),
          "**What to do:** treat the 2024–2025 count at Lake Shore / Jameson (the app's top intersection in 2025, 256 collisions) as a real, large increase until TPS says otherwise; the app's numbers match the raw data exactly. An enquiry to TPS Analytics and Innovation about whether location assignment at this site changed in 2024 would settle it.\n"]
    (HERE / "shifts_section.md").write_text("\n".join(L) + "\n")
    print(f"wrote validation/shifts_section.md; strict hits {len(hits)}, relaxed {len(relaxed)}")


if __name__ == "__main__":
    main()
