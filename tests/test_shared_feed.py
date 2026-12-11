"""The shared feed: what nk15068.com publishes for NK City (the FiveM game server) to read, and the rules both sides keep.

The game server reads site/live/hub/pulse/events.json and fixtures.json from nk15068.com every 5 minutes; the live map reads
events.json too. Everything in those files is public. The format and the rules are in docs/shared-feed.md. These tests fail
when a row breaks a rule both sides agreed with the owner on 2026-12-07, and when a new pack of the map loses the
owner's hand edits listed in CLAUDE.md (the 60-minute wait for incidents, and the weather and river feeds switched on).
"""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PULSE = ROOT / "site" / "live" / "hub" / "pulse"

KINDS = {"news", "incident", "sports", "weather", "river", "event", "notice", "pet"}
# the never-show list both sides keep (docs/shared-feed.md): no row is about any of these
NEVER = re.compile(r"\b(dead|death|died|dies|killed|homicide|murder|police shooting|shot by police|suicide|sexual|rape|"
                   r"overdose|child|children|student|juvenile|minor)\b", re.I)
HOUSE = re.compile(r"\b\d{1,5}[A-Za-z]?\s+(?!block\b)[A-Z][a-z]+\s+(Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd)\b")
CONTACT = re.compile(r"@|\b\d{3}[-. )]\s*\d{3}[-. ]\d{4}\b")


def load(name):
    return json.loads((PULSE / name).read_text(encoding="utf-8-sig"))


def words(row):
    return " ".join(str(row.get(k) or "") for k in ("title", "summary", "place", "credit"))


class TheFilesTheGameReads(unittest.TestCase):
    def test_events_file_is_versioned(self):
        j = load("events.json")
        self.assertEqual(j.get("v"), 1, "events.json lost its version: NK City reads {v, updated, items}")
        self.assertIsInstance(j.get("items"), list)

    def test_fixtures_file_is_versioned(self):
        j = load("fixtures.json")
        self.assertEqual(j.get("v"), 1)
        self.assertIsInstance(j.get("fixtures"), list)

    def test_event_rows_keep_the_rules(self):
        for r in load("events.json")["items"]:
            rid = r.get("id") or r.get("title")
            self.assertIn(r.get("kind"), KINDS, f"{rid}: unknown kind")
            self.assertNotEqual(r.get("show"), "game", f"{rid}: a game-only row never goes in the site's files")
            self.assertNotRegex(words(r), NEVER, f"{rid}: on the never-show list")
            self.assertNotRegex(words(r), HOUSE, f"{rid}: a house number")
            self.assertNotRegex(words(r), CONTACT, f"{rid}: a phone number or an email address")
            self.assertNotIn("@", str(r.get("approved_by") or ""), f"{rid}: approved_by is a role word, never an email")
            if r.get("kind") == "incident":
                self.assertTrue(r.get("source"), f"{rid}: an incident needs its source")
                self.assertIn(r.get("verified"), ("official", "confirmed"), f"{rid}: an incident is official or confirmed")
            for m in r.get("media") or []:
                self.assertIn(m.get("rights"), ("own", "station", "public"), f"{rid}: media without its rights")

    def test_fixture_rows_keep_the_rules(self):
        for f in load("fixtures.json")["fixtures"]:
            fid = f.get("id")
            self.assertTrue(fid, "a fixture needs an id")
            self.assertNotEqual(f.get("show"), "game", f"{fid}: a game-only row never goes in the site's files")
            self.assertNotRegex(words(f), re.compile(r"\bsponsor", re.I),
                                f"{fid}: a fixture is never sponsorship (sponsorship stays on the website; owner, 2026-12-07)")
            media = f.get("media") or {}
            # the music billboard: nothing public before the artist's written yes
            self.assertTrue(media.get("rights") and media.get("rights_ref"), f"{fid}: media without its written permission")


class TheOwnersRulesInTheMap(unittest.TestCase):
    """Hand edits of 2026-12-07 inside the placed pack (CLAUDE.md lists them); a new pack must carry them."""

    def test_weather_and_river_are_on(self):
        feeds = load("config.json")["feeds"]
        self.assertTrue(feeds["nws"]["enabled"], "the weather feed was switched off (owner: on, 2026-12-07)")
        self.assertTrue(feeds["usgs"]["enabled"], "the river feed was switched off (owner: on, 2026-12-07)")

    def test_the_browser_may_reach_them_and_the_privacy_pages_say_so(self):
        csp = (ROOT / "site" / "live" / "hub" / "index.html").read_text(encoding="utf-8")
        guide = (ROOT / "site" / "privacy" / "index.html").read_text(encoding="utf-8")
        mapp = (ROOT / "site" / "live" / "hub" / "legal" / "privacy.html").read_text(encoding="utf-8")
        for host in ("api.weather.gov", "waterservices.usgs.gov"):
            self.assertIn("https://" + host, csp)
            self.assertIn(host, guide)
            self.assertIn(host, mapp)

    def test_incidents_wait_60_minutes(self):
        js = (PULSE / "model.js").read_text(encoding="utf-8")
        self.assertIn("export const INCIDENT_WAIT = 60 * 60000;", js, "the map lost the 60-minute wait for incidents")

    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_the_wait_in_the_running_model(self):
        r = subprocess.run(["node", str(ROOT / "tests" / "check_incident_wait.mjs"), str(ROOT)],
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
