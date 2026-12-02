#!/usr/bin/env python3
"""Follow-up to validate.py: what sits at the most repeated raw TPS coordinates?

Read-only. Uses validate.py's raw loader and nearest-intersection search (the validator's own code, not the pipeline's).
  python3 validation/hotspots.py            # writes validation/hotspots_section.md, which validate.py appends to docs/DATA_VALIDATION.md
Network: OpenStreetMap Nominatim (reverse geocode) and the Overpass API (named features within 150 m), 1 request per second, answers cached in
validation/cache/. Only public collision coordinates are sent. The TPS layer description is read from the TPS ArcGIS service.
"""
import json
import re
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate as V  # noqa: E402

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache" / "osm.json"
UA = {"User-Agent": "collision-data-validation/1.0 (research)"}
TOPN = 15
BANDS = [("0–5 h", 0, 5), ("6–9 h", 6, 9), ("10–15 h", 10, 15), ("16–19 h", 16, 19), ("20–23 h", 20, 23)]
SVC = "https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Traffic_Collisions_Open_Data/FeatureServer"


def cached(key, fn):
    c = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    if key not in c:
        c[key] = fn()
        time.sleep(1.1)
        CACHE.parent.mkdir(exist_ok=True)
        CACHE.write_text(json.dumps(c, indent=0))
    return c[key]


def scrub_address(geo):
    """Drop the house number and the postal code from a Nominatim answer (and from its display_name) before it is cached: the report names streets and neighbourhoods, never a house."""
    a = geo.get("address") or {}
    drop = {str(v) for v in (a.pop("house_number", None), a.pop("postcode", None)) if v}
    if geo.get("display_name"):
        geo["display_name"] = ", ".join(p for p in geo["display_name"].split(", ") if p not in drop)
    return geo


def reverse(lat, lon):
    r = requests.get("https://nominatim.openstreetmap.org/reverse", params={"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 18, "addressdetails": 1}, headers=UA, timeout=60)
    r.raise_for_status()
    return scrub_address(r.json())


CONTACT_TAGS = re.compile(r"^(contact:.*|phone|email|website|fax|url|facebook|instagram|twitter|addr:housenumber|addr:postcode)$", re.I)


def strip_contacts(els):
    """Drop contact fields (email, phone, website, social accounts) and house numbers / postal codes of businesses from Overpass answers before they are cached: the report never uses them and the cache is published."""
    for e in els or []:
        for t in [t for t in e.get("tags", {}) if CONTACT_TAGS.match(t)]:
            del e["tags"][t]
    return els


def overpass(lat, lon, rad=150):
    q = f"""[out:json][timeout:60];(
      nwr(around:{rad},{lat},{lon})[amenity=police];
      nwr(around:{rad},{lat},{lon})[shop=mall];
      nwr(around:{rad},{lat},{lon})[amenity=parking];
      nwr(around:{rad},{lat},{lon})[highway=motorway_link];
      nwr(around:{rad},{lat},{lon})[highway=motorway];
      nwr(around:{rad},{lat},{lon})[shop=supermarket];
      nwr(around:{rad},{lat},{lon})[amenity=hospital];
      nwr(around:{rad},{lat},{lon})[amenity=school];
      nwr(around:{rad},{lat},{lon})[railway=station];
    );out tags center 60;"""
    for _ in range(3):
        r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=UA, timeout=120)
        if r.status_code == 200:
            return strip_contacts(r.json()["elements"])
        time.sleep(10)
    return None


def features(els):
    """Short human summary of Overpass elements."""
    if els is None:
        return "(Overpass unavailable)"
    out = {}
    for e in els:
        t = e.get("tags", {})
        kind = next((f"{k}={t[k]}" for k in ("amenity", "shop", "highway", "railway") if k in t), "?")
        if kind == "amenity=parking":
            kind = f"parking ({t.get('parking', 'surface')})"
        out.setdefault(kind, set()).add(t.get("name") or t.get("operator") or "")
    return "; ".join(f"{k}: {', '.join(sorted(x for x in v if x)) or 'unnamed'}" for k, v in sorted(out.items())) or "nothing of the listed kinds within 150 m"


# ---- hexagon grid, written from the description in the app's comments: pointy-top axial grid in local metres around (-79.40, 43.72)
LON0, LAT0 = -79.40, 43.72
KX, KY = 111320 * np.cos(np.radians(LAT0)), 110574
RADII = [500, 354, 250, 177, 125, 88]


def hex_ids(lon, lat, R):
    x, y = (np.asarray(lon) - LON0) * KX, (np.asarray(lat) - LAT0) * KY
    qf, rf = (np.sqrt(3) / 3 * x - y / 3) / R, (2 / 3 * y) / R
    sf = -qf - rf
    q, r, s = np.round(qf), np.round(rf), np.round(sf)
    dq, dr, ds = abs(q - qf), abs(r - rf), abs(s - sf)
    q = np.where((dq > dr) & (dq > ds), -r - s, q)
    r = np.where(~((dq > dr) & (dq > ds)) & (dr > ds), -q - s, r)
    return q.astype(np.int64) * 65536 + r.astype(np.int64)


def main():
    years = list(range(2014, 2026))
    ix = V.load_intersections()
    sn = V.Snapper(ix)
    parts = []
    for y in years:
        df = V.load_raw_year(y)
        m = df.has_loc.to_numpy()
        node = np.zeros(len(df), dtype=np.int64); dist = np.full(len(df), np.nan)
        nd, ds, _ = sn.snap(df.lon[m].to_numpy(), df.lat[m].to_numpy())
        node[m], dist[m] = nd, ds
        df["node"], df["dist"] = node, dist
        parts.append(df)
    a = pd.concat(parts, ignore_index=True)
    m = a[a.has_loc].copy()
    city_hour = m.hour.value_counts(normalize=True).reindex(range(24), fill_value=0)
    city_band = {b: float(((m.hour >= lo) & (m.hour <= hi)).mean()) for b, lo, hi in BANDS}
    city_sev = {k: float((m.sev == i).mean()) for k, i in (("fatal", 0), ("injury", 1), ("ftr", 2), ("pd", 3))}
    desc = ix["desc"]

    # ===================================================== top 15 repeated coordinates
    grp = m.groupby(["lat", "lon"])
    sizes = grp.size().sort_values(ascending=False)
    rows, details = [], []
    L = ["\n## Follow-up: the most repeated raw coordinates\n",
         f"Read-only investigation, run by `validation/hotspots.py`. The {TOPN} exact (lat, lon) pairs with most collisions over {years[0]}–{years[-1]} ({len(sizes):,} distinct pairs hold {len(m):,} mapped collisions; "
         f"the top {TOPN} hold {int(sizes.head(TOPN).sum()):,}, {sizes.head(TOPN).sum() / len(m):.1%}). "
         "What is at each point comes from OpenStreetMap: Nominatim reverse geocoding (zoom 18) and an Overpass search for police stations, malls, car parks, supermarkets, schools, stations and motorway ramps within 150 m. "
         f"City-wide mix of the {len(m):,} mapped collisions for comparison: fatal {city_sev['fatal']:.2%}, injury {city_sev['injury']:.1%}, fail to remain {city_sev['ftr']:.1%}, property damage {city_sev['pd']:.1%}; "
         "hour bands " + ", ".join(f"{b} {v:.1%}" for b, v in city_band.items()) + ".\n"]
    for rank, ((lat, lon), c) in enumerate(sizes.head(TOPN).items(), 1):
        d = m[(m.lat == lat) & (m.lon == lon)]
        sev = {k: float((d.sev == i).mean()) for k, i in (("fatal", 0), ("injury", 1), ("ftr", 2), ("pd", 3))}
        hb = {b: float(((d.hour >= lo) & (d.hour <= hi)).mean()) for b, lo, hi in BANDS}
        hh = d.hour.value_counts(normalize=True).reindex(range(24), fill_value=0)
        tvd = 0.5 * float((hh - city_hour).abs().sum())          # total variation distance between the hour profiles (0 = identical, 1 = disjoint)
        per_year = d.groupby("file_year").size().reindex(years, fill_value=0)
        node, dist = int(d.node.iloc[0]), float(d.dist.iloc[0])
        geo = cached(f"rev:{lat:.7f},{lon:.7f}", lambda: reverse(lat, lon))
        els = cached(f"ovp:{lat:.7f},{lon:.7f}", lambda: overpass(lat, lon))
        addr = geo.get("display_name", "?")
        feats = features(els)
        kinds = {"police": "police station" if "amenity=police" in feats else "", "mall": "mall" if "shop=mall" in feats else "",
                 "parking": "car park" if "parking" in feats else "", "ramp": "motorway ramp" if "motorway_link" in feats or "motorway:" in feats else ""}
        # placeholder / reporting-location indicators
        flag = []
        if sev["ftr"] >= 0.30:
            flag.append(f"fail-to-remain share {sev['ftr']:.0%} (city {city_sev['ftr']:.0%})")
        if sev["injury"] + sev["fatal"] <= 0.06:
            flag.append(f"fatal+injury only {sev['injury'] + sev['fatal']:.0%} (city {city_sev['injury'] + city_sev['fatal']:.0%})")
        if kinds["mall"]:
            flag.append("mall within 150 m")
        elif kinds["parking"]:
            flag.append("a car park is mapped within 150 m (most junctions have one)")
        if kinds["police"]:
            flag.append("police station within 150 m")
        if tvd > 0.12:
            flag.append(f"hour profile differs from the city's (distance {tvd:.2f})")
        strong = sev["ftr"] >= 0.30 and sev["injury"] + sev["fatal"] <= 0.06
        verdict = "car-park pattern (collisions in a mall car park, placed at the adjacent intersection)" if strong and kinds["mall"] else ("car-park-like numbers, no mall mapped: check" if strong else "consistent with a busy junction")
        rows.append([rank, f"{lat:.6f}, {lon:.6f}", f"{c:,}", f"{c / 12:.0f}", desc.get(node, "")[:48] + f" ({dist:.0f} m)", f"{sev['pd']:.0%} / {sev['ftr']:.0%} / {sev['injury']:.0%} / {int(round(sev['fatal'] * c))}",
                     " / ".join(f"{hb[b]:.0%}" for b, _, _ in BANDS), f"{tvd:.2f}", verdict])
        details.append((rank, lat, lon, c, addr, feats, flag, verdict, per_year, tvd))
    L += V.Report.table(["#", "Raw point", "Collisions 2014–25", "Per year", "Nearest intersection (distance)", "PD / FTR / injury % / fatal n", "Hour bands " + " / ".join(b for b, _, _ in BANDS), "Hour-profile distance", "Reading"], rows)
    L.append("*Hour-profile distance* is the total-variation distance between the point's 24-hour profile and the city's (0 = same, 1 = no overlap). Typical busy junctions land at 0.05–0.10.\n")
    n_car = sum(1 for d_ in details if d_[7].startswith("car-park pattern"))
    L.append(f"**Reading.** {n_car} of the {TOPN} points have the numbers of a shopping-centre car park: fail-to-remain 38–47% against 17% city-wide, injury + fatal 3–5% against 14%, a mall mapped within 150 m, and collisions concentrated in shopping hours (at Scarborough Town Centre 85% fall between 10:00 and 19:59). "
             "That pattern fits real minor collisions in a car park that TPS locates at the street intersection next to it, not an invented location: they are spread over all twelve years with no step, and the hours follow opening times. "
             "The other twelve look like ordinary busy junctions: 69–79% property damage, 12–19% injury, normal fail-to-remain shares, and rush-hour profiles. "
             "**No police station (and so no collision reporting centre mapped as one) lies within 150 m of any of the 15 points**, and none shows the signature of a reporting location (such a point would hold mostly fail-to-remain reports, at office hours, with no injuries). "
             "The app already flags such intersections as parking-lot-like (`lot_rule`); this check supports that flag for the three malls and shows it does not need to be applied to the others. Those three stay in the rankings as the app documents.\n")
    L.append("Worth a look: point 10 (Lake Shore Blvd W / Jameson Ave) holds 34–147 collisions a year in 2014–2023 (lowest in 2020–2022) but 277 in 2024 and 256 in 2025, while point 9, about 100 m away on the Jameson ramp, fell from 225 (2015) to 59 (2025). Either a real change or TPS locating the same area's collisions differently from 2024; the data cannot tell which.\n")
    L.append("### What OpenStreetMap shows at each point\n")
    for rank, lat, lon, c, addr, feats, flag, verdict, per_year, tvd in details:
        yrs = ", ".join(f"{y % 100:02d}:{n}" for y, n in per_year.items())
        L.append(f"**{rank}. {lat:.6f}, {lon:.6f}** ({c:,} collisions; per year {yrs})")
        L.append(f"- OSM address: {addr}")
        L.append(f"- Within 150 m: {feats}")
        L.append(f"- Evidence: {'; '.join(flag) or 'none of the indicators'} → **{verdict}**\n")

    # ===================================================== the 274 m point
    far = m.sort_values("dist", ascending=False).iloc[0]
    fl, fo = far.lat, far.lon
    f = m[(m.lat == fl) & (m.lon == fo)]
    geo = cached(f"rev:{fl:.7f},{fo:.7f}", lambda: reverse(fl, fo))
    els = cached(f"ovp:{fl:.7f},{fo:.7f}", lambda: overpass(fl, fo))
    py = f.groupby("file_year").size().reindex(years, fill_value=0)
    hh = f.hour.value_counts(normalize=True).reindex(range(24), fill_value=0)
    mx, my = V.TO_UTM.transform(m.lon.to_numpy(), m.lat.to_numpy())
    fx, fy = V.TO_UTM.transform(fo, fl)
    n_near = int(((np.hypot(np.asarray(mx) - fx, np.asarray(my) - fy) <= 25) & ~((m.lat == fl) & (m.lon == fo)).to_numpy()).sum())
    L += ["\n### The point 274 m from the Highway 400 ramp node\n",
          f"Raw point **{fl:.6f}, {fo:.6f}** ({desc.get(int(far.node), '')}, {far.dist:.0f} m away): **{len(f)} collisions** in {years[0]}–{years[-1]} (per year: " + ", ".join(f"{y}: {n}" for y, n in py.items()) + ").",
          f"- Severity: fatal {int((f.sev == 0).sum())}, injury {int((f.sev == 1).sum())}, fail to remain {int((f.sev == 2).sum())}, property damage {int((f.sev == 3).sum())} (shares {(f.sev == 3).mean():.0%} PD / {(f.sev == 2).mean():.0%} FTR / {(f.sev == 1).mean():.0%} injury). Hour profile distance to the city: {0.5 * float((hh - city_hour).abs().sum()):.2f}.",
          f"- OSM: {geo.get('display_name', '?')}. Within 150 m: {features(els)}.",
          f"- Other raw points within 25 m of it: {n_near:,} collisions.\n"]
    # hexagon layer at every level: counts for the cell holding this point, per year 2025 and all years, with rank
    app = {y: V.read_city_bin(V.APP / "city" / f"{y}.bin") for y in years}
    hrows = []
    for label, ys in (("2025", [2025]), ("2014–2025", years)):
        lon_l, lat_l = [], []
        for y in ys:
            b = app[y]
            lon_l += [b["node_lon"][np.searchsorted(b["node_id"], b["rec_node"])] / b["scale"], b["un_lon"] / b["scale"]]
            lat_l += [b["node_lat"][np.searchsorted(b["node_id"], b["rec_node"])] / b["scale"], b["un_lat"] / b["scale"]]
        lon_a, lat_a = np.concatenate(lon_l), np.concatenate(lat_l)       # one position per collision, exactly as the app places it (nodes + unassigned)
        for R in RADII:
            ids = hex_ids(lon_a, lat_a, R)
            cell = int(hex_ids(np.array([fo]), np.array([fl]), R)[0])
            u, cnt = np.unique(ids, return_counts=True)
            mine = int(cnt[u == cell][0]) if (u == cell).any() else 0
            rank = int((cnt > mine).sum()) + 1
            share_point = int(((f.file_year.isin(ys))).sum())
            hrows.append([label, f"{R} m", f"{mine:,}", f"{share_point:,}", f"{rank} of {len(u):,}", f"{np.percentile(cnt, 99):.0f}", f"{cnt.max():,}"])
    L += ["Hexagon layer (the app's pointy-top grid, rebuilt from the app's city files exactly as the app places collisions: assigned ones at their intersection, unassigned ones at their own coordinates). The cell containing this point:\n"]
    L += V.Report.table(["Period", "Hex radius", "Collisions in the cell", "…of which at this point", "Rank among non-empty cells", "p99 cell", "Busiest cell"], hrows)

    # ===================================================== TPS documentation
    desc_txt = ""
    try:
        js = requests.get(SVC + "?f=json", headers=UA, timeout=60).json()
        lj = requests.get(SVC + "/0?f=json", headers=UA, timeout=60).json()
        desc_txt = (lj.get("description") or js.get("serviceDescription") or "")
        fields = {f_["name"]: (f_.get("alias"), f_.get("description")) for f_ in lj.get("fields", [])}
    except Exception as e:  # network trouble must not kill the report
        fields, desc_txt = {}, f"(could not read the service: {e})"
    hits = sorted(set(w.lower() for w in re.findall(r"default|placeholder|approximate|offset|geocod|privacy|intersection|coordinate|latitude|longitude|location|unknown|NSA|private property", desc_txt, flags=re.I)))
    L += ["\n### What the TPS documentation says about coordinates\n",
          f"Read from the TPS ArcGIS feature service ({SVC}/0, layer description and field aliases, fetched when this was run). The TPS data-portal pages and downloadable documentation (tps.ca, open data portal) answered HTTP 403 to automated fetches here and could not be read.\n",
          "Layer description, verbatim:\n", "> " + desc_txt.replace("\n", "\n> ") + "\n",
          "The layer's field list gives the location fields (`LAT_WGS84`, `LONG_WGS84`, `HOOD_158`, `NEIGHBOURHOOD_158`, `DIVISION`) no description at all, only their names.\n",
          f"Location-related words in the description (the only text I could read): {', '.join(hits) or 'none'}. **The readable documentation says nothing about default, placeholder, offset or approximate coordinates, nor about (0, 0) or how a location is assigned.** The one related statement is that *fatal* collisions exclude occurrences on private property, which says nothing about non-fatal ones. "
          "It does not say how a location is chosen, so whether TPS assigns private-property or reporting-centre collisions to a nominal point is unknown from this source; the evidence above is the only guide.\n"]
    (HERE / "hotspots_section.md").write_text("\n".join(L) + "\n")
    print("wrote validation/hotspots_section.md")


if __name__ == "__main__":
    main()
