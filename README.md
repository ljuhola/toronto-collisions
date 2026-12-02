# Toronto Collision Map

An independent, free web map of police-reported traffic collisions in the City of Toronto (2014 to 2025): a city-wide hexagon map, 56 main streets with segment charts, and a Top intersections ranking, and a route view that shows the collisions along a route. Static HTML and native ES modules, MapLibre GL JS, no build step for the site; a Python pipeline in `scripts/` builds the data files.

**Not official.** This project is not affiliated with, or endorsed by, the City of Toronto or the Toronto Police Service. What the numbers are and are not, and what the site sends to other services, is on the [About page](frontend/about.html).

**No warranty.** The data has been checked carefully, but errors are still possible, either in the police and City source data or in how this project processes it. The site and the code are provided as is, without any warranty (see [LICENSE](LICENSE)). For official figures, see the City of Toronto and Toronto Police Service.

**Live site:** https://torontocollisions.com · **Source:** https://github.com/ljuhola/toronto-collisions

## Screenshots

| | |
|---|---|
| ![The city map: hexagons coloured by the number of collisions, with the legend, years and filters in the left panel](docs/screenshots/city-map-desktop.png) | ![A main street (Yonge Street): collisions along the street on the map and in the segment chart, with the severity and road-user breakdown](docs/screenshots/street-view-desktop.png) |
| ![The Top intersections list: intersections ranked by fatal and injury collisions, with a column per severity](docs/screenshots/top-intersections-desktop.png) | ![On a phone: the welcome card with its three buttons above the legend, and the bottom navigation bar](docs/screenshots/welcome-card-phone.png) |

## Run it locally

```
git clone https://github.com/ljuhola/toronto-collisions.git
cd toronto-collisions/frontend && python3 -m http.server 8000     # then open http://localhost:8000/
```

Rebuilding the data (needs Python 3 with requests, pandas, shapely, pyproj; downloads over 130 MB of raw data into `scripts/data/raw/`, which is not committed):

```
python3 scripts/build_corridors.py --year 2025
python3 scripts/build_city.py --year 2025
python3 scripts/build_boundary.py
```

Tests: `pytest tests/`, `node --test "tests/*.mjs"`, and `npx playwright test` in `tests/e2e/` (one-off: `npx playwright install chromium webkit`). The data are documented in [docs/DATA_NOTES.md](docs/DATA_NOTES.md) (sources, fields, caveats) and checked by an independent validator, `validation/validate.py`, whose report is [docs/DATA_VALIDATION.md](docs/DATA_VALIDATION.md).

## Built with Claude Code

This project was built by its maintainer together with [Claude Code](https://claude.com/claude-code), Anthropic's coding assistant.

## Licences

### Code: MIT
The source code (`frontend/js`, `frontend/css`, `frontend/*.html`, `scripts/`, `tests/`) is under the MIT licence: see [LICENSE](LICENSE). `frontend/vendor/` holds third-party files that keep their own licences (MapLibre GL JS: BSD-3-Clause, see below).

### Data: NOT covered by the MIT licence
**The generated data in `frontend/data/` remains under the licences of the data it was made from.** It is a processed copy of open data (collisions snapped to intersections and grouped, street geometry, an outline), not original data:

| Files | Made from | Licence |
|---|---|---|
| `frontend/data/corridors/*`, `frontend/data/city/*` (collisions) | Toronto Police Service Open Data, "Traffic Collisions" ([data.tps.ca](https://data.tps.ca/)) | **Open Government Licence – Ontario** |
| `frontend/data/corridors/*/geometry.json`, `lines.json`, `frontend/data/city/*.names.json`, `frontend/data/boundary.json` (streets, intersections, city outline) | City of Toronto Open Data: Toronto Centreline, Centreline Intersections, Former Municipality Boundaries ([open.toronto.ca](https://open.toronto.ca/)) | **Open Government Licence – Toronto** |
| `frontend/data/traffic.json` (typical-weekday vehicles entering each intersection, from the City's counts; used by "Relative to traffic") | City of Toronto Open Data: Traffic Volumes at Intersections for All Modes, turning movement counts ([open.toronto.ca](https://open.toronto.ca/dataset/traffic-volumes-at-intersections-for-all-modes/)) | **Open Government Licence – Toronto** |

Files that combine both (for example `city/*.bin`, which holds collision flags at City intersection coordinates, and `corridors/*/{year}.json`) carry both licences.

If you reuse the data files, keep these attributions and licences: "Contains information licensed under the Open Government Licence – Ontario" (Toronto Police Service) and "Contains information licensed under the Open Government Licence – Toronto" (City of Toronto). The licences ask that you do not suggest the publishers endorse your use. Details of every source and how it is fetched: `docs/DATA_NOTES.md`.

### Other third-party material
- **Base map:** © OpenStreetMap contributors (ODbL), served by [OpenFreeMap](https://openfreemap.org/) from OpenMapTiles data, drawn with [MapLibre GL JS](https://maplibre.org/) 5.24.1 (BSD-3-Clause, copyright (c) 2023 MapLibre contributors), a copy of which is in `frontend/vendor/maplibre/` together with its `LICENSE.txt`; the site loads it from there, not from a CDN.
- **Routing and address search (run time only):** [OSRM](https://project-osrm.org/) demo server and [Photon](https://photon.komoot.io/), © OpenStreetMap contributors. Both are best-effort public services with their own terms; what the site sends to them is listed on the [About page](frontend/about.html).
- **Test fixtures:** `tests/fixtures/route/` holds recorded responses of those two services, and `tests/fixtures/basemap/` a trimmed copy of the OpenFreeMap "positron" style; both derive from OpenStreetMap / OpenMapTiles data and are kept only so the tests do not call the public servers.
- **Data validation:** `validation/cache/osm.json` holds cached OpenStreetMap Nominatim and Overpass answers used by the validation report: © OpenStreetMap contributors, data under the [Open Database Licence (ODbL)](https://opendatacommons.org/licenses/odbl/) (details in `validation/README.md`). Nothing from it is used by the site.
