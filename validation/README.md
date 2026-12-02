# Data validation

An independent check of the data the app shows. It shares no code with `scripts/` or `frontend/js/`. Results: `docs/DATA_VALIDATION.md` (counts and descriptions, no individual event numbers). The spot-check list and the New Year list name individual police event numbers, so they are not published: `validate.py` writes them to the git-ignored `validation/private/`; the conclusions about official fatality figures are in `docs/DATA_NOTES.md`.

```
python3 validation/validate.py          # all checks, about 40 s; writes the reports; exit status 1 only if a check FAILs
python3 validation/hotspots.py          # follow-up: what sits at the most repeated coordinates (needs the network the first time)
python3 validation/shifts.py            # follow-up: Lake Shore / Jameson and city-wide point shifts
```

Needs the raw TPS and Centreline files in `scripts/data/raw/` (fetched automatically if missing) and the generated files in `frontend/data/`.

| File | What it is |
|---|---|
| `validate.py` | the validator (nine checks and the spot-check list) |
| `hotspots.py`, `shifts.py` | follow-up investigations; they write `hotspots_section.md` and `shifts_section.md`, which `validate.py` appends to the report |
| `external_reference.json` | figures read by hand from the City's Vision Zero dashboard and the TPS Fatal Collisions dashboard on 2026-11-24, with their sources |
| `cache/osm.json` | cached answers of OpenStreetMap services (see below) |

## OpenStreetMap data

`cache/osm.json` holds answers from the OpenStreetMap Nominatim reverse-geocoding service and the Overpass API: addresses and the names of nearby features (malls, car parks, police stations, ramps) for the most repeated collision coordinates. It is kept so the report can be re-run without calling those services again; only collision coordinates were ever sent to them.

**© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), data under the [Open Database Licence (ODbL)](https://opendatacommons.org/licenses/odbl/).** If you reuse the file, keep this attribution and the licence terms (share-alike applies to the database).
