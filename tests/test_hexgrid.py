"""The browser's hex grid uses local equirectangular metres around a fixed origin (frontend/js/hexbin.js). Check that its distances agree with EPSG:26917
(the project's metric reference: metric geometry is never in degrees) across the whole city, so a '250 m' hexagon really is 250 m."""
import math
import re
from pathlib import Path

import numpy as np
import pytest
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "frontend" / "js" / "hexbin.js").read_text()
TO_UTM = Transformer.from_crs(4326, 26917, always_xy=True)


def constants():
    lon0 = float(re.search(r"lon0:\s*(-?[\d.]+)", SRC).group(1))
    lat0 = float(re.search(r"lat0:\s*(-?[\d.]+)", SRC).group(1))
    kx = re.search(r"KX = ([\d.]+) \* Math\.cos", SRC)
    ky = re.search(r"KY = ([\d.]+)", SRC)
    return lon0, lat0, float(kx.group(1)), float(ky.group(1))


def local(lon, lat):
    lon0, lat0, kx0, ky = constants()
    return (lon - lon0) * kx0 * math.cos(math.radians(lat0)), (lat - lat0) * ky


def test_constants_are_the_documented_ones():
    assert constants() == (-79.40, 43.72, 111320.0, 110574.0)


# corners and centre of the city (Etobicoke Creek, Rouge, Steeles, the lake shore)
POINTS = [(-79.64, 43.58), (-79.12, 43.58), (-79.64, 43.86), (-79.12, 43.86), (-79.40, 43.72), (-79.55, 43.65), (-79.20, 43.80)]


@pytest.mark.parametrize("a", range(len(POINTS)))
def test_local_metres_match_utm_distances_within_half_a_percent(a):
    for b in range(a + 1, len(POINTS)):
        (x1, y1), (x2, y2) = local(*POINTS[a]), local(*POINTS[b])
        (u1, v1), (u2, v2) = TO_UTM.transform(*POINTS[a]), TO_UTM.transform(*POINTS[b])
        d_local, d_utm = math.hypot(x2 - x1, y2 - y1), math.hypot(u2 - u1, v2 - v1)
        assert abs(d_local / d_utm - 1) < 0.005, (POINTS[a], POINTS[b], d_local, d_utm)


def test_hexagon_sizes_in_utm_across_the_city():
    """A hexagon of radius R has opposite corners 2R apart and neighbouring centres sqrt(3)R apart; measure both in UTM at several places."""
    lon0, lat0, _, _ = constants()
    for R in (500, 250, 88):
        for lon, lat in POINTS:
            x, y = local(lon, lat)
            centre = (x, y)
            def back(px, py):
                kx = constants()[2] * math.cos(math.radians(lat0))
                return lon0 + px / kx, lat0 + py / constants()[3]
            # corner to opposite corner
            c1, c2 = back(x + R, y), back(x - R, y)
            u1, u2 = TO_UTM.transform(*c1), TO_UTM.transform(*c2)
            assert abs(math.hypot(u2[0] - u1[0], u2[1] - u1[1]) / (2 * R) - 1) < 0.005
            n1, n2 = back(x, y), back(x + math.sqrt(3) * R, y)
            v1, v2 = TO_UTM.transform(*n1), TO_UTM.transform(*n2)
            assert abs(math.hypot(v2[0] - v1[0], v2[1] - v1[1]) / (math.sqrt(3) * R) - 1) < 0.005
