"""The live map (site/live/) against the guide: the few things the two must agree on.

site/live/ is placed whole from a separate build and is not generated (CLAUDE.md), so nothing here checks its code,
apart from the city money layer (hub/econ/), which is kept in this repository and checked below.
These tests read its settings and its scripts and pin what it shares with the guide: the links it makes into the
guide's pages, what it keeps on a visitor's device (the guide's privacy page has to name it), and that its offers
are open only while a visitor can complete one. Each is wrong only in front of a visitor, and each comes back with a
new pack that does not carry the corrections CLAUDE.md lists.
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


def setting(cfg_file):
    return json.loads((HUB / cfg_file).read_text(encoding="utf-8-sig"))


def resolve(value, module):
    """The address the map builds from a setting: new URL(value, import.meta.url) in the module that reads it."""
    return urlparse(urljoin(f"{BASE}/live/hub/{module}", value))


def served(path):
    """The file the site serves at a path, or None."""
    p = SITE / path.lstrip("/")
    if path.endswith("/"):
        p = p / "index.html"
    return p if p.is_file() else None


IMPORT = re.compile(r"""(?:\bfrom|\bimport)\s*\(?\s*(['"])(\.{1,2}/[^'"\s]+\.js)\1""")


def loaded_scripts():
    """Every script the map's page can load. The page starts hub/hub.js and hub.js starts the layers named in
    hub/places.live.json, so everything under hub/ counts, and so does whatever those import from the rest of the
    pack, followed to the end. (Most of framework/ is storefront code that no page of the site loads.)"""
    seen = set(HUB.rglob("*.js"))
    todo = list(seen)
    while todo:
        p = todo.pop()
        for m in IMPORT.finditer(p.read_text(encoding="utf-8")):
            q = (p.parent / m.group(2)).resolve()
            if q not in seen and q.is_file() and LIVE in q.parents:
                seen.add(q)
                todo.append(q)
    return sorted(seen)


WRITE = re.compile(r"\.setItem\(\s*([^,)]+)")


def stored():
    """{name of the item: the script that writes it} for every setItem( call in the loaded scripts. The name is read
    from the call itself or from a constant of the same file. A name this cannot read is returned as "? ...", so
    that the test fails and a person reads the line."""
    out = {}
    for p in loaded_scripts():
        text = p.read_text(encoding="utf-8")
        for m in WRITE.finditer(text):
            arg = m.group(1).strip()
            lit = re.fullmatch(r"""(['"])([^'"]+)\1""", arg)
            if not lit and re.fullmatch(r"[A-Za-z_$][\w$]*", arg):
                lit = re.search(r"""\b%s\s*=\s*(['"])([^'"]+)\1""" % re.escape(arg), text)
            out[lit.group(2) if lit else f"? {arg}"] = p.relative_to(LIVE).as_posix()
    return out


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class LinksIntoTheGuide(unittest.TestCase):
    # civic.js keeps crimeUrl only when it passes this check of its own (mergeConfig); any other value is replaced,
    # without a word, by its built-in default '../../crime/', which is the dead address /live/crime/
    CIVIC_CHECK_JS = r"/^(\.\.\/){0,4}[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/?$/.test(r.crimeUrl)"
    CIVIC_CHECK = r"^(\.\./){0,4}[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/?$"

    def check(self, cfg_file, key, module, want):
        value = setting(cfg_file)[key]
        u = resolve(value, module)
        self.assertEqual(u.netloc, "nk15068.com", f"{cfg_file} {key} leaves the site")
        self.assertEqual(u.path, want, f"{cfg_file} {key} = {value!r} resolves to {u.path}")
        self.assertIsNotNone(served(u.path), f"the site has no page or file at {u.path}")

    def test_crime_card_links_to_the_crime_page(self):
        # civic.js builds the link with new URL(cfg.crimeUrl, import.meta.url): from hub/civic/, "../../crime/" is
        # /live/crime/, a page that does not exist; three steps up reach the guide's /crime/.
        self.check("civic/config.json", "crimeUrl", "civic/civic.js", "/crime/")

    def test_the_map_itself_accepts_the_crime_link(self):
        # "/crime/" or the full address would resolve just as well, and the map would throw either one away
        civic = (HUB / "civic" / "civic.js").read_text(encoding="utf-8")
        self.assertIn(self.CIVIC_CHECK_JS, civic,
                      "civic.js checks crimeUrl in another way now: bring CIVIC_CHECK in this test in line with it")
        self.assertRegex(setting("civic/config.json")["crimeUrl"], self.CIVIC_CHECK,
                         "civic.js would drop this value and use its built-in default, which leads to /live/crime/")

    def test_the_record_and_the_crime_numbers_read_the_guides_safety_file(self):
        self.check("civic/config.json", "dataUrl", "civic/civic.js", "/data/safety.json")
        self.check("record/config.json", "dataUrl", "record/record.js", "/data/safety.json")


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class WhatTheMapKeepsOnTheDevice(unittest.TestCase):
    """The map and the guide share one origin, so one storage. The guide's privacy page lists what is kept, and its
    "Forget my settings" button promises to clear it: both have to cover the map."""

    # written every time the map opens, and again when the visitor changes the time of day
    ALWAYS = {"nks-time:hub": "hub/hub.js"}
    # written only while the map's own GitHub fallback for lost pets is on ("api" in hub/pulse/config.json; off today)
    PETS_FALLBACK = {"nk15068:site-pets:items:v2": "hub/pulse/site-pets.js",
                     "nk15068:site-pets:stopped:v1": "hub/pulse/site-pets.js"}

    def test_every_write_to_storage_is_known(self):
        self.assertEqual(stored(), {**self.ALWAYS, **self.PETS_FALLBACK},
                         "the map's scripts store something else now, or from another file: read the new line, name "
                         "what it keeps on /privacy/ (LOCAL_KEYS or SESSION_KEYS in scripts/nkpages/pages_towns.py), "
                         "then list it here")

    def test_what_the_map_always_stores_is_on_the_privacy_page(self):
        self.assertLessEqual(set(self.ALWAYS), set(T.STORAGE_KEYS))

    def test_the_pets_fallback_is_off_or_its_cache_is_declared(self):
        if setting("pulse/config.json")["feeds"]["pets"].get("api"):
            self.assertLessEqual(set(self.PETS_FALLBACK), set(T.STORAGE_KEYS),
                                 "the map's pets fallback is on: its session cache belongs on /privacy/")

    def test_forget_my_settings_removes_what_the_map_stores(self):
        js = (SITE / "assets" / "js" / "50-towns.js").read_text(encoding="utf-8")
        m = re.search(r"const mine = \(k\) => \[([^\]]+)\]\.some", js)
        self.assertIsNotNone(m, "the Forget button's list of key prefixes moved (site/assets/js/50-towns.js)")
        prefixes = tuple(re.findall(r'"([^"]+)"', m.group(1)))
        for k in stored():
            self.assertTrue(k.startswith(prefixes), f"{k} would survive Forget my settings")

    def test_the_map_keeps_nothing_anywhere_else(self):
        # /privacy/: "the site sets no cookies of its own", and the map's placements "set no cookies"
        for p in loaded_scripts():
            self.assertNotRegex(p.read_text(encoding="utf-8"), r"document\.cookie|indexedDB|\bcaches\.|serviceWorker",
                                f"{p.relative_to(LIVE).as_posix()} keeps something outside local and session "
                                "storage: /privacy/ has to say so")


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class CityMoneyLayer(unittest.TestCase):
    """The city money layer (hub/econ/) is kept in this repository, not in the map's pack (CLAUDE.md, the owner's rule
    change of 2026-11-30). A new pack placed whole drops the folder or its line in places.live.json: this fails then."""

    def test_the_layer_is_there_and_started(self):
        for f in ("econ.js", "econ.css", "config.json"):
            self.assertTrue((HUB / "econ" / f).is_file(), f"site/live/hub/econ/{f} is missing: put it back (CLAUDE.md)")
        self.assertIn("econ/econ.js", setting("places.live.json")["extensions"],
                      '"econ/econ.js" is missing from the extensions in site/live/hub/places.live.json: put it back')

    def test_it_reads_the_guides_file_and_links_to_the_guide(self):
        cfg = setting("econ/config.json")
        data = resolve(cfg["dataUrl"], "econ/econ.js")
        self.assertEqual(data.path, "/data/economy.json")
        self.assertIsNotNone(served(data.path), "the guide does not publish /data/economy.json (SYNCED in nkpages/data.py)")
        page = resolve(cfg["guideUrl"], "econ/econ.js")
        self.assertEqual(page.path, "/economy/")
        self.assertIsNotNone(served(page.path))

    def test_the_file_has_what_the_layer_reads(self):
        d = json.loads((SITE / "data" / "economy.json").read_text(encoding="utf-8"))
        self.assertRegex(d["about"]["compiled"], r"^\d{4}-\d{2}-\d{2}$")
        for slug, t in d["towns"].items():
            f = t["finance"]
            with self.subTest(town=slug):
                self.assertEqual(sum(i["v"] for i in f["revenue_items"]), f["revenue"])
                self.assertEqual(sum(i["v"] for i in f["spending_items"]), f["spending"])
                for k in ("re", "eit"):
                    self.assertGreater(t["rates"][k]["v"], 0)
                self.assertTrue({"assets", "liability", "funded_ratio", "year"} <= set(t["pension"]))

    def test_the_city_halls_are_in_the_map(self):
        for h in setting("econ/config.json")["halls"]:
            self.assertIn(h["slug"], ("new-kensington", "arnold", "lower-burrell"))
            self.assertTrue(-100000 < h["x"] < 100000 and -100000 < h["y"] < 100000)


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class OffersAVisitorCanComplete(unittest.TestCase):
    """docs/billboard-desk.md, step 7. The pack ships the sponsor hour and the name on the map open, with no payment
    link and no address to write to, so every path ended in "Opens soon". A new pack placed whole would open them
    again: this fails then, and CLAUDE.md says which value to put back."""

    def test_the_offers_are_open_only_while_one_can_be_completed(self):
        market, site = setting("market/config.json"), setting("site.json")
        pay = market.get("pay") or {}
        ways = [((pay.get(k) or {}).get("url") or "").strip() for k in ("sponsor", "flag")]
        ways.append((site.get("contactEmail") or "").strip())
        desk = (market.get("desk") or {}).get("enabled") is True   # switched on, the Desk supplies the payment links
        if market.get("live") is not False:
            self.assertTrue(any(ways) or desk,
                            'the offers are open ("live" in site/live/hub/market/config.json) but nobody can pay or '
                            "write in: no payment link, no contactEmail in hub/site.json, and the Desk is off")


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class ContactOnTheSitesOwnAddress(unittest.TestCase):
    """contactEmail and contactPhone in hub/site.json are set by hand (CLAUDE.md, D162). A new pack placed whole could
    bring back a personal address or drop the phone: this fails then."""

    def test_the_contact_email_is_the_sites_own_address(self):
        self.assertEqual(setting("site.json").get("contactEmail"), "hello@nk15068.com",
                         "hub/site.json contactEmail must be the site's own address: put it back (CLAUDE.md)")

    def test_the_business_phone_is_shown_where_the_contact_is(self):
        self.assertEqual(setting("site.json").get("contactPhone"), "724-777-2212",
                         "hub/site.json contactPhone was dropped: put it back (CLAUDE.md)")
        self.assertIn("site.contactPhone", (HUB / "legal" / "legal.js").read_text(encoding="utf-8"))
        self.assertIn("site.contactPhone", (HUB / "market" / "ui.js").read_text(encoding="utf-8"))


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class LiveListHasRoomForSports(unittest.TestCase):
    """The map's Live list takes 4 sections (hub/pulse/ui.js turns away a fifth), first come first served. Valley sports
    has one of them since 2026-12-11; City money keeps its top-bar button and city hall pins instead."""

    def test_the_layers_ask_for_no_more_than_four_sections(self):
        ui = (HUB / "pulse" / "ui.js").read_text(encoding="utf-8")
        self.assertIn("sections.length >= 4", ui, "the Live list limit changed: bring this test in line with it")
        asking = {}
        for ext in setting("places.live.json")["extensions"]:
            src = (HUB / ext).read_text(encoding="utf-8")
            if "pulse.addSection(" not in src:
                continue
            if ext == "record/record.js":   # one section per record list switched on (the blotter and crashes)
                cfg = setting("record/config.json")
                asking[ext] = sum(1 for k in ("blotter", "crashes") if (cfg.get(k) or {}).get("enabled") is not False)
            else:
                asking[ext] = src.count("pulse.addSection(")
        self.assertIn("sports/sports.js", asking)
        self.assertNotIn("econ/econ.js", asking, "City money asks for a Live list section again: sports loses its slot")
        self.assertLessEqual(sum(asking.values()), 4, asking)


@unittest.skipUnless(HUB.is_dir(), "site/live is not in this checkout")
class ValleySportsLayer(unittest.TestCase):
    """The Valley sports layer (hub/sports/) is kept in this repository, not in the map's pack (CLAUDE.md, standing
    exception 3). A new pack placed whole drops the folder or its line in places.live.json: this fails then."""

    def test_the_layer_is_there_and_started(self):
        for f in ("sports.js", "sports.css", "config.json"):
            self.assertTrue((HUB / "sports" / f).is_file(), f"site/live/hub/sports/{f} is missing: put it back (CLAUDE.md)")
        self.assertIn("sports/sports.js", setting("places.live.json")["extensions"],
                      '"sports/sports.js" is missing from the extensions in site/live/hub/places.live.json: put it back')

    def test_the_data_file_is_there_and_every_score_has_a_source(self):
        cfg = setting("sports/config.json")
        d = json.loads((HUB / "sports" / cfg["data"]).read_text(encoding="utf-8"))
        self.assertTrue(d["teams"], "the sports file has no teams")
        for t in d["teams"]:
            for g in t.get("games", []):
                if g.get("result"):
                    self.assertTrue(str(g.get("url", "")).startswith("https://"),
                                    f"{t['id']} {g.get('date')}: a score with no source link")
        for a in d.get("articles", []):
            self.assertTrue(str(a.get("url", "")).startswith("https://"), f"article without a link: {a.get('headline')}")
            self.assertNotIn("text", a, "articles keep headline, outlet, date and link only")

    def test_the_layer_imports_only_what_the_pack_has(self):
        js = (HUB / "sports" / "sports.js").read_text(encoding="utf-8")
        for m in IMPORT.finditer(js):
            self.assertTrue((HUB / "sports" / m.group(2)).resolve().is_file(), f"sports.js imports {m.group(2)}, which the pack does not have")


if __name__ == "__main__":
    unittest.main()
