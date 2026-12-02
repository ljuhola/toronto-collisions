"""The published validation files carry no personal-looking third-party data: no contact fields, house numbers or postal codes from OpenStreetMap."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "validation"))
import hotspots  # noqa: E402

POSTCODE = re.compile(r"\b[A-Z][0-9][A-Z] ?[0-9][A-Z][0-9]\b")


def test_scrub_address_drops_house_number_and_postcode_from_the_address_and_display_name():
    geo = {"display_name": "97, Highland Hill, Yorkdale-Glen Park, Toronto, Ontario, M6A 2R1, Canada",
           "address": {"house_number": "97", "road": "Highland Hill", "postcode": "M6A 2R1", "city": "Toronto"}}
    out = hotspots.scrub_address(geo)
    assert out["display_name"] == "Highland Hill, Yorkdale-Glen Park, Toronto, Ontario, Canada"
    assert out["address"] == {"road": "Highland Hill", "city": "Toronto"}
    assert hotspots.scrub_address({"display_name": "Progress Avenue, Toronto"})["display_name"] == "Progress Avenue, Toronto"


def test_strip_contacts_drops_contact_fields_house_numbers_and_postcodes_and_keeps_the_rest():
    els = [{"tags": {"shop": "mall", "name": "A Mall", "phone": "+1-416-000-0000", "contact:email": "x@y.z", "website": "https://a.example", "addr:housenumber": "1", "addr:postcode": "M1M 1M1", "addr:street": "Main St", "operator": "Op"}}]
    assert hotspots.strip_contacts(els)[0]["tags"] == {"shop": "mall", "name": "A Mall", "addr:street": "Main St", "operator": "Op"}
    assert hotspots.strip_contacts(None) is None


def test_the_committed_cache_and_reports_hold_none_of_it():
    cache = json.loads((ROOT / "validation" / "cache" / "osm.json").read_text())
    text = json.dumps(cache)
    assert not POSTCODE.search(text)
    for k in ("house_number", "addr:housenumber", "addr:postcode", "contact:email", '"phone"', '"email"', '"website"'):
        assert k not in text, k
    for f in (ROOT / "validation" / "hotspots_section.md", ROOT / "docs" / "DATA_VALIDATION.md"):
        body = f.read_text()
        assert not POSTCODE.search(body), f.name
        assert not re.search(r"OSM address: \d+,", body), f.name
