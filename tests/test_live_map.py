"""The live map (site/live/) against the guide: the few things the two must agree on.

site/live/ is placed whole from a separate build and is not generated (CLAUDE.md), so nothing here checks its code.
These tests read its settings and pin what it shares with the guide: the links it makes into the guide's pages, and
what it keeps on a visitor's device, which the guide's privacy page has to name. Either one fails only in front of a
visitor when it is wrong.
"""
import json
import re
import sys
import unittest
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from nkpages import pages_towns as T  # noqa: E402

SITE = ROOT / "site"
LIVE = SITE / "live"
HUB = LIVE / "hub"
BASE = "https://nk15068.com"
# the scripts the map's page loads: everything under hub/, and these of framework/ (hub.js, world.js, labels.js,
# roofs.js and look.js import them); the rest of framework/ is storefront code that no page of the site loads
LOADED_FRAMEWORK = ("util.js", "lib/three.js", "environment/look.js", "environment/textures.js")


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


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class WhatTheMapKeepsOnTheDevice(unittest.TestCase):
    """The map and the guide share one origin, so one storage. The guide's privacy page lists what is kept, and its
    "Forget my settings" button promises to clear it: both have to cover the map."""

    SET_ITEM = re.compile(r"""(?:localStorage|sessionStorage)\.setItem\(\s*(['"])([^'"]+)\1""")

    def stored(self):
        files = sorted(HUB.rglob("*.js")) + [LIVE / "framework" / f for f in LOADED_FRAMEWORK]
        return {m.group(2) for p in files for m in self.SET_ITEM.finditer(p.read_text(encoding="utf-8"))}

    def test_every_key_the_map_stores_is_on_the_privacy_page(self):
        # (hub/pulse/site-pets.js also keeps a pets cache in session storage, under names built from constants that
        #  begin "nk15068:", but only while its GitHub fallback is on: "api" in hub/pulse/config.json, off today)
        keys = self.stored()
        self.assertEqual(keys, {"nks-time:hub"},
                         "the map stores something else now: name it in LOCAL_KEYS (scripts/nkpages/pages_towns.py) and here")
        self.assertLessEqual(keys, set(T.STORAGE_KEYS))

    def test_the_pets_fallback_is_off_or_its_cache_is_declared(self):
        cfg = json.loads((HUB / "pulse" / "config.json").read_text(encoding="utf-8"))
        if cfg["feeds"]["pets"].get("api"):
            self.assertTrue(any(k.startswith("nk15068:") for k in T.STORAGE_KEYS),
                            "the map's pets fallback is on: its session cache (nk15068:site-pets:...) belongs on /privacy/")

    def test_forget_my_settings_removes_what_the_map_stores(self):
        js = (SITE / "assets" / "js" / "50-towns.js").read_text(encoding="utf-8")
        m = re.search(r"const mine = \(k\) => \[([^\]]+)\]\.some", js)
        self.assertIsNotNone(m, "the Forget button's list of key prefixes moved (site/assets/js/50-towns.js)")
        prefixes = tuple(re.findall(r'"([^"]+)"', m.group(1)))
        for k in self.stored() | {"nk15068:site-pets:items:v2"}:
            self.assertTrue(k.startswith(prefixes), f"{k} would survive Forget my settings")


if __name__ == "__main__":
    unittest.main()
