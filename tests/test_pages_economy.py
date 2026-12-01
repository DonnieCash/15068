"""/economy/: the money clocks, the side-by-side ledgers and the "Run the city" game.

The research (data/research/economy.json) must be sourced and add up; the page must carry its figures as text without
JavaScript; the game's starting point must equal the books it says it starts from.

Run with the other page tests: python -m unittest tests.test_pages_economy
"""
import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from pagebuild import ROOT, build, parse  # noqa: E402
from test_pages import GENERATED  # noqa: E402

needs_site = unittest.skipUnless(GENERATED, "site/ has not been generated yet (run scripts/build_pages.py)")
E = json.loads((ROOT / "data/research/economy.json").read_text(encoding="utf-8"))
SLUGS = ("new-kensington", "arnold", "lower-burrell")


class Research(unittest.TestCase):
    def test_every_town_sourced(self):
        for s in SLUGS:
            t = E["towns"][s]
            with self.subTest(town=s):
                for key in ("finance", "debt", "pension", "census"):
                    self.assertRegex(t[key]["source"], r"^https://", key)
                for k, r in list(t["rates"].items()) + list(t["rates_now"].items()):
                    self.assertRegex(r["source"], r"^https://", k)
                for y in t["history"]:
                    self.assertRegex(y["source"], r"^https://")

    def test_lines_add_up(self):
        for s in SLUGS:
            f = E["towns"][s]["finance"]
            with self.subTest(town=s):
                self.assertEqual(sum(i["v"] for i in f["revenue_items"]), f["revenue"])
                self.assertEqual(sum(i["v"] for i in f["spending_items"]), f["spending"])
                self.assertEqual(E["towns"][s]["history"][-1]["revenue"], f["revenue"])

    def test_pension_arithmetic(self):
        for s in SLUGS:
            p = E["towns"][s]["pension"]
            self.assertEqual(p["unfunded"], p["liability"] - p["assets"], s)
            self.assertAlmostEqual(p["funded_ratio"], p["assets"] / p["liability"] * 100, places=0)

    def test_taxed_lines_have_rates(self):
        for s in SLUGS:
            t = E["towns"][s]
            for i in t["finance"]["revenue_items"]:
                if i.get("tax"):
                    self.assertIn(i["tax"], t["rates"], s)


@needs_site
class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.t = (build("default") / "economy" / "index.html").read_text(encoding="utf-8")

    def test_sections(self):
        for sid in ("clocks", "compare", "years", "ledgers", "run", "people", "how"):
            self.assertIn(f'id="{sid}"', self.t, sid)
        self.assertEqual(len(parse(self.t).h1), 1)

    def test_figures_without_js(self):
        text = " ".join(parse(self.t).main_text)
        for name in ("New Kensington", "Arnold", "Lower Burrell"):
            self.assertIn(name, text)
        self.assertRegex(text, r"\$\d[\d,]* a second|\$\d+\.\d\d a second")
        self.assertIn("needs JavaScript", text)

    def test_clock_amounts_are_the_books(self):
        annual = sorted(int(a) for a in re.findall(r'data-clock="year" data-annual="(\d+)"', self.t))
        self.assertEqual(annual, sorted(E["towns"][s]["finance"]["spending"] for s in SLUGS))

    def test_game_starts_from_the_books(self):
        m = re.search(r'<script type="application/json" id="econ-data">(.*?)</script>', self.t, re.S)
        data = json.loads(m.group(1))
        self.assertEqual({t["slug"] for t in data["towns"]}, set(SLUGS))
        for g in data["towns"]:
            f = E["towns"][g["slug"]]["finance"]
            self.assertEqual(g["revenue"], f["revenue"])
            self.assertEqual(g["spending"], f["spending"])
            self.assertTrue(any(i["fixed"] for i in g["exp"]), "debt payments must be fixed")
            for k, r in g["rates"].items():
                self.assertEqual(r["v"], E["towns"][g["slug"]]["rates"][k]["v"])

    def test_no_maroon_in_charts(self):
        css = (ROOT / "site/assets/css/70-economy.css").read_text()
        self.assertNotRegex(css, r"--press|--bar\b|--ember|#8a1c2b")
