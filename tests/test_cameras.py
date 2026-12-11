"""The Cameras layer: scripts/fetch_cameras.py, site/data/cameras.json, and the words the map shows for it."""
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import fetch_cameras as FC  # noqa: E402

FILE = ROOT / "site/data/cameras.json"
META = json.loads((ROOT / "site/data/meta.json").read_text())
POLYS = FC.rings_of(json.loads((ROOT / "data/raw/zcta15068.geojson").read_text())["geometry"])
NOTE = "License plate readers mapped by OpenStreetMap volunteers, and every road into 15068"


def node(i, lon, lat, **tags):
    return {"type": "node", "id": i, "lat": lat, "lon": lon, "tags": {"surveillance:type": "ALPR", **tags}}


class Words(unittest.TestCase):
    def test_compass(self):
        for d, w in [(0, "north"), (44, "north-east"), (90, "east"), (135, "south-east"), (180, "south"), (225, "south-west"),
                     (270, "west"), (315, "north-west"), (359, "north"), (22, "north"), (23, "north-east")]:
            self.assertEqual(FC.compass(d), w)

    def test_joined_with_and(self):
        self.assertEqual(FC.compass_words([80]), "east")
        self.assertEqual(FC.compass_words([225, 45]), "north-east and south-west")
        self.assertEqual(FC.compass_words([5, 15, 355]), "north")
        self.assertEqual(FC.compass_words([90, 180, 270]), "east, south and west")
        self.assertEqual(FC.compass_words([]), "")

    def test_js_agrees(self):
        js = ('global.window={};global.document=undefined;require(process.argv[1]);'
              'const N=window.NK;const out=[[0],[45,225],[90,180,270],[355,5],[]].map(d=>N.compassWords(d));'
              'console.log(JSON.stringify(out))')
        r = subprocess.run(["node", "-e", js, str(ROOT / "site/assets/nkmap.js")], capture_output=True, text=True)
        if r.returncode != 0 and "ENOENT" in r.stderr:
            self.skipTest("node not installed")
        self.assertEqual(r.returncode, 0, r.stderr)
        want = [FC.compass_words(d) for d in ([0], [45, 225], [90, 180, 270], [355, 5], [])]
        self.assertEqual(json.loads(r.stdout), want)

    def test_tags(self):
        self.assertEqual(FC.maker("PlateSmart/CyclopsTchnlgs"), "PlateSmart")
        self.assertEqual(FC.maker("Flock Safety"), "Flock Safety")
        self.assertEqual(FC.maker("Acme"), "Acme")
        self.assertIsNone(FC.maker(None))
        self.assertIsNone(FC.maker("  "))
        self.assertEqual(FC.directions("125;210;225"), [125, 210, 225])
        self.assertEqual(FC.directions("90;north;360"), [90, 0])
        self.assertEqual(FC.directions("44.6"), [45])
        self.assertEqual(FC.directions(None), [])
        self.assertEqual(FC.clean("A — B"), "A - B")

    def test_constants_match_build_data(self):
        src = (ROOT / "scripts/build_data.py").read_text()
        self.assertIn("LON0, LAT0 = -79.7250, 40.5690", src)
        self.assertEqual((FC.LON0, FC.LAT0, FC.KY), (-79.725, 40.569, 110574.0))
        self.assertIn("KX = math.cos(math.radians(LAT0)) * 111320.0", src)


class Build(unittest.TestCase):
    """A small made-up Overpass answer."""

    @classmethod
    def setUpClass(cls):
        cls.bounds = [-1000, -1000, 1000, 1000]
        lon, lat = FC.unproj(0, 0)
        olon, olat = FC.unproj(5000, 0)
        cls.towns = {"New Kensington": [[(-500, -500), (500, -500), (500, 500), (-500, 500)]]}
        cls.answer = {"osm3s": {"timestamp_osm_base": "2026-01-02T03:04:05Z"}, "elements": [
            node(9000001, lon, lat, manufacturer="PlateSmart/CyclopsTchnlgs", direction="45;225", operator="Test Co"),
            node(9000002, lon, lat + 0.001),
            node(9000003, olon, olat, manufacturer="Flock Safety"),
            {"type": "node", "id": 9000004, "lat": lat, "lon": lon, "tags": {"man_made": "surveillance"}},
            {"type": "way", "id": 9000005, "tags": {"surveillance:type": "ALPR"}},
        ]}
        cls.doc = FC.build(cls.answer, POLYS, cls.towns, cls.bounds)

    def test_kept_dropped(self):
        ids = [c["id"] for c in self.doc["cameras"]]
        self.assertEqual(ids, ["osm-9000001", "osm-9000002"])  # outside the frame, non-ALPR and non-nodes are gone

    def test_fields(self):
        a, b = self.doc["cameras"]
        self.assertEqual((a["m"], a["o"], a["d"], a["t"]), ("PlateSmart", "Test Co", [45, 225], "New Kensington"))
        self.assertEqual((b["m"], b["o"], b["d"]), (None, None, []))
        self.assertEqual(a["src"], "https://www.openstreetmap.org/node/9000001")
        self.assertEqual(set(a), set(FC.KEYS))
        self.assertEqual(self.doc["fetched"], "2026-01-02")
        self.assertEqual(self.doc["format"], "nk15068-cameras/1")

    def test_z_flag(self):
        lon, lat = FC.unproj(0, 0)
        self.assertTrue(FC.in_zip(-79.725, 40.569, POLYS))
        self.assertFalse(FC.in_zip(-79.80, 40.50, POLYS))
        self.assertIsInstance(self.doc["cameras"][0]["z"], bool)


class Ways(unittest.TestCase):
    Q = 4

    def enc(self, pts):
        out, px, py = [], 0, 0
        for x, y in pts:
            qx, qy = round(x * self.Q), round(y * self.Q)
            out += [qx - px, qy - py]
            px, py = qx, qy
        return out

    def roads(self, *rows):
        names = []
        r = []
        for rank, name, brg, pts in rows:
            if name and name not in names:
                names.append(name)
            r.append([rank, names.index(name) if name else -1, brg, self.enc(pts)])
        return {"names": names, "r": r}

    SQUARE = [[(0, 0), (1000, 0), (1000, 1000), (0, 1000)]]

    def ways(self, roads, cams=()):
        return FC.ways(roads, self.SQUARE, list(cams), self.Q)

    def test_one_crossing_one_way(self):
        w = self.ways(self.roads((2, "Main Street", 0, [(500, -300), (500, 300)])))
        self.assertEqual(len(w), 1)
        self.assertEqual((w[0]["id"], w[0]["road"], w[0]["rank"], w[0]["bridge"], w[0]["near"]), ("way-01", "Main Street", 2, False, None))
        self.assertEqual(set(w[0]), set(FC.WAY_KEYS))
        self.assertEqual((w[0]["x"], w[0]["y"]), (500.0, 0.0))

    def test_road_along_the_line_counts_once(self):
        # dips across the line twice within 150 m
        w = self.ways(self.roads((3, "Edge Road", 0, [(300, -50), (300, 50), (380, 50), (380, -50)])))
        self.assertEqual(len(w), 1)
        # the same dip, 400 m apart, is two ways
        w = self.ways(self.roads((3, "Edge Road", 0, [(100, -50), (100, 50), (600, 50), (600, -50)])))
        self.assertEqual(len(w), 2)

    def test_other_name_not_merged(self):
        w = self.ways(self.roads((4, "A Street", 0, [(500, -50), (500, 50)]), (4, "B Street", 0, [(520, -50), (520, 50)])))
        self.assertEqual(len(w), 2)

    def test_not_drivable_and_outside(self):
        w = self.ways(self.roads((7, "Trail", 0, [(500, -50), (500, 50)]), (5, "Alley", 0, [(400, -50), (400, 50)]),
                                 (2, "Inside Road", 0, [(400, 100), (400, 200)]),
                                 (0, "Made Up Turnpike", 1, [(300, -50), (300, 50)])))
        self.assertEqual(w, [])

    def test_order_bridge_unnamed(self):
        w = self.ways(self.roads((4, None, 0, [(100, -50), (100, 50)]), (4, "Zed Road", 1, [(200, -50), (200, 50)]),
                                 (1, "Big Highway", 0, [(900, -50), (900, 50)]), (4, "Alpha Road", 0, [(800, -50), (800, 50)])))
        self.assertEqual([(x["id"], x["road"], x["rank"]) for x in w],
                         [("way-01", "Big Highway", 1), ("way-02", "Alpha Road", 4), ("way-03", "Zed Road", 4), ("way-04", None, 4)])
        self.assertTrue(w[2]["bridge"])

    def test_nearest_camera_and_cutoff(self):
        cam = lambda i, x, y, m: {"id": i, "x": x, "y": y, "m": m}  # noqa: E731
        roads = self.roads((2, "Main Street", 0, [(500, -300), (500, 300)]))
        near = self.ways(roads, [cam("osm-1", 500, 400, "Flock Safety"), cam("osm-2", 500, 247, None)])[0]["near"]
        self.assertEqual(near, {"id": "osm-2", "m": None, "dist": 250})  # 247 m rounds to 250; the 400 m one loses
        self.assertEqual(self.ways(roads, [cam("osm-1", 500, 1000, "Flock Safety")])[0]["near"]["dist"], 1000)
        self.assertIsNone(self.ways(roads, [cam("osm-1", 500, 1001, "Flock Safety")])[0]["near"])
        self.assertIsNone(self.ways(roads, [])[0]["near"])


@unittest.skipUnless(FILE.exists(), "cameras.json not built")
class File(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.txt = FILE.read_text()
        cls.d = json.loads(cls.txt)

    def test_shape(self):
        d = self.d
        self.assertEqual(set(d), {"format", "fetched", "source", "cameras", "ways"})
        self.assertEqual(d["format"], "nk15068-cameras/1")
        self.assertRegex(d["fetched"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertEqual(d["source"], {"name": "OpenStreetMap contributors", "license": "ODbL",
                                       "url": "https://www.openstreetmap.org/copyright"})

    def test_cameras(self):
        cams, b = self.d["cameras"], META["bounds"]
        self.assertTrue(cams)
        ids = [c["id"] for c in cams]
        self.assertEqual(ids, sorted(ids))
        self.assertEqual(len(ids), len(set(ids)))
        for c in cams:
            self.assertEqual(set(c), set(FC.KEYS))
            self.assertRegex(c["id"], r"^osm-\d+$")
            self.assertEqual(c["src"], "https://www.openstreetmap.org/node/" + c["id"][4:])
            self.assertTrue(b[0] <= c["x"] <= b[2] and b[1] <= c["y"] <= b[3], c["id"])
            self.assertIsInstance(c["z"], bool)
            self.assertEqual(c["z"], FC.in_zip(c["lon"], c["lat"], POLYS))
            self.assertTrue(c["m"] is None or (isinstance(c["m"], str) and c["m"] != "PlateSmart/CyclopsTchnlgs"))
            self.assertTrue(c["o"] is None or isinstance(c["o"], str))
            self.assertTrue(all(isinstance(v, int) and 0 <= v <= 359 for v in c["d"]))
            x, y = FC.proj(c["lon"], c["lat"])
            self.assertAlmostEqual(x, c["x"], delta=1)
            self.assertAlmostEqual(y, c["y"], delta=1)

    def test_ways(self):
        ways, ids = self.d["ways"], {c["id"] for c in self.d["cameras"]}
        self.assertTrue(ways)
        self.assertEqual([w["id"] for w in ways], [f"way-{i:02d}" for i in range(1, len(ways) + 1)])
        order = [(w["rank"], w["road"] is None, w["road"] or "", w["x"]) for w in ways]
        self.assertEqual(order, sorted(order))
        for w in ways:
            self.assertEqual(set(w), set(FC.WAY_KEYS))
            self.assertIn(w["rank"], range(1, 5))     # no motorway: it has no way in where it crosses
            self.assertIsInstance(w["bridge"], bool)
            if w["near"]:
                self.assertEqual(set(w["near"]), {"id", "m", "dist"})
                self.assertIn(w["near"]["id"], ids)
                self.assertTrue(0 <= w["near"]["dist"] <= 1000 and w["near"]["dist"] % 10 == 0)

    def test_no_dashes_and_same_bytes(self):
        self.assertNotRegex(self.txt, "[—–]")
        again = FC.build(json.loads((ROOT / "data/raw/osm_alpr.json").read_text()), POLYS, {}, META["bounds"]) \
            if (ROOT / "data/raw/osm_alpr.json").exists() else None
        if again:  # the raw answer is gitignored; when it is here the cameras must match it
            self.assertEqual({c["id"] for c in again["cameras"]}, {c["id"] for c in self.d["cameras"]})


class Copy(unittest.TestCase):
    """The words people see, pinned in the page and the map's code."""

    def test_page(self):
        html = (ROOT / "site/map/index.html").read_text()
        self.assertIn('id="tcam"', html)
        self.assertRegex(html, r'id="tcam"[^>]*>Cameras<')
        self.assertIn(NOTE, html)
        self.assertIn("Map data © OpenStreetMap contributors", html)
        order = [html.index(f'id="{i}"') for i in ("tpet", "tinc", "tcr", "tcam", "tbld", "trel")]
        self.assertEqual(order, sorted(order))

    def test_card_words(self):
        js = (ROOT / "site/assets/js/60-map.js").read_text()
        for s in ("License plate reader", "Maker not recorded", "Run by ", "Faces ", "Source: ", ">OpenStreetMap<",
                  "Mapped by volunteers, so the list may be incomplete or out of date.", "Way in and out of 15068",
                  "Unnamed road", "Nearest mapped camera: ", " m away (", "maker not recorded", "No mapped camera within 1 km",
                  "A camera nearby may not face this road.", "Roads: Overture Maps. Line: US Census ZIP 15068."):
            self.assertIn(s, js)

    def test_slate_not_maroon(self):
        css = (ROOT / "site/assets/css/00-base.css").read_text()
        cols = re.findall(r"--cam: (#[0-9a-f]{6})", css)
        self.assertEqual(len(cols), 3)
        for c in cols:  # blue-grey: blue is the largest channel and red the smallest
            r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
            self.assertTrue(b > g > r, c)


if __name__ == "__main__":
    unittest.main()
