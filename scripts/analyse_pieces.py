"""Report on the streets that come in several pieces: what kind of gap lies between the pieces (a real break, a jog / name change, a different street sharing the name, a data quirk).
Analysis only: nothing is written. The rules are in scripts/pieces_gaps.py. Usage:
  python3 scripts/analyse_pieces.py                      # counts and a few examples per class
  python3 scripts/analyse_pieces.py "Dufferin St" "Leslie St"   # every gap of the named streets
  python3 scripts/analyse_pieces.py --list c             # every gap of one class (a, b, b2, c, d)
"""
import argparse
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import centreline as C  # noqa: E402
import build_streets as B  # noqa: E402
import pieces_gaps as G  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("streets", nargs="*")
    ap.add_argument("--list", choices=["a", "b", "b2", "c", "d"])
    a = ap.parse_args()
    feats = C.load_centreline()
    by, _, _ = B.collect(feats)
    hoods = C._download("neighbourhoods", "- 4326.geojson", "neighbourhoods_4326.geojson")["features"]
    ctx = G.Context(feats, hoods)
    rows = {}
    for b in sorted(by):
        pieces, _ = B.build_pieces(by[b])
        if len(pieces) > 1:
            links = G.classify(pieces, ctx, B.base_name)
            rows[b] = (pieces, links, G.area_labels(pieces, links, ctx))
    allinks = [dict(l, street=b) for b, (_, ls, _) in rows.items() for l in ls]
    show = lambda l: f"  {l['street']}: {l['cls']}  {l['km'][0]:.2f} / {l['km'][1]:.2f} km, gap {l['gap_m']:.0f} m: {l['why'][:150]}"
    if a.streets:
        for s in a.streets:
            print("==", s, [round(p["shown_m"]) for p in rows[s][0]] if s in rows else "(not a multi-piece street)", rows[s][2] if s in rows else "")
            for l in (rows[s][1] if s in rows else []): print(show(dict(l, street=s)))
        return
    if a.list:
        for l in allinks:
            if l["cls"] == a.list: print(show(l))
        return
    print(f"streets with several pieces: {len(rows)}; gaps (links between neighbouring pieces): {len(allinks)}")
    print("gaps per class:", dict(sorted(Counter(l["cls"] for l in allinks).items())))
    worst = Counter(next(k for k in ["c", "a", "b2", "b", "d"] if k in {l["cls"] for l in ls}) for _, ls, _ in rows.values())
    print("streets by their worst gap (c > a > b2 > b > d):", dict(sorted(worst.items())))
    print("streets with area labels (a class-c gap):", sum(1 for r in rows.values() if r[2]))
    print("km of the shorter piece per class:", {k: round(sum(min(l["km"]) for l in allinks if l["cls"] == k), 1) for k in ["a", "b", "b2", "c", "d"]})
    random.seed(1)
    for k in ["a", "b", "b2", "c", "d"]:
        xs = [l for l in allinks if l["cls"] == k]
        print(f"\n{k}: {len(xs)} gaps, e.g.")
        for l in random.sample(xs, min(5, len(xs))): print(show(l))


if __name__ == "__main__":
    main()
