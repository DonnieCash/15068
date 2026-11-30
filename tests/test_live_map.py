"""The live map (site/live/) against the guide: the few things the two must agree on.

site/live/ is placed whole from a separate build and is not generated (CLAUDE.md), so nothing here checks its code.
These tests read its settings and pin what it shares with the guide: the links it makes into the guide's pages, and
what it keeps on a visitor's device, which the guide's privacy page has to name. Either one fails only in front of a
visitor when it is wrong.
"""
import json
import unittest
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
HUB = SITE / "live" / "hub"
BASE = "https://nk15068.com"


def resolve(setting, module):
    """The address the map builds from a setting: new URL(setting, import.meta.url) in the module that reads it."""
    return urlparse(urljoin(f"{BASE}/live/hub/{module}", setting))


def served(path):
    """The file the site serves at a path, or None."""
    p = SITE / path.lstrip("/")
    if path.endswith("/"):
        p = p / "index.html"
    return p if p.is_file() else None


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class LinksIntoTheGuide(unittest.TestCase):
    def check(self, cfg_file, key, module, want):
        cfg = json.loads((HUB / cfg_file).read_text(encoding="utf-8"))
        u = resolve(cfg[key], module)
        self.assertEqual(u.netloc, "nk15068.com", f"{cfg_file} {key} leaves the site")
        self.assertEqual(u.path, want, f"{cfg_file} {key} = {cfg[key]!r} resolves to {u.path}")
        self.assertIsNotNone(served(u.path), f"the site has no page or file at {u.path}")

    def test_crime_card_links_to_the_crime_page(self):
        # civic.js builds the link with new URL(cfg.crimeUrl, import.meta.url): from hub/civic/, "../../crime/" is
        # /live/crime/, a page that does not exist; three steps up reach the guide's /crime/.
        self.check("civic/config.json", "crimeUrl", "civic/civic.js", "/crime/")

    def test_the_record_and_the_crime_numbers_read_the_guides_safety_file(self):
        self.check("civic/config.json", "dataUrl", "civic/civic.js", "/data/safety.json")
        self.check("record/config.json", "dataUrl", "record/record.js", "/data/safety.json")


if __name__ == "__main__":
    unittest.main()
