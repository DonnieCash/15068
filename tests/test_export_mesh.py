"""scripts/export_mesh.py: triangulator, winding and normals, ground draping, and a tiny real export."""
import math
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import export_mesh as em  # noqa: E402


def tri_area_sum(pts, tris):
    return sum(em.signed_area([pts[a], pts[b], pts[c]]) for a, b, c in tris)


class WavyTerrain:
    """stand-in for Terrain: bumpy enough that cells are not planar"""
    def height_at(self, x, y):
        return 300 + 5 * math.sin(x / 17) + 3 * math.cos(y / 23) + 0.02 * x


class TriangulateTest(unittest.TestCase):
    def check(self, outer, holes=()):
        pts, tris = em.triangulate(outer, holes)
        expect = abs(em.signed_area(outer)) - sum(abs(em.signed_area(h)) for h in holes)
        self.assertAlmostEqual(tri_area_sum(pts, tris), expect, places=6)
        for a, b, c in tris:
            self.assertGreater(em.signed_area([pts[a], pts[b], pts[c]]), 1e-12, "counter-clockwise, non-zero area")
        return pts, tris

    def test_square_and_triangle(self):
        self.assertEqual(len(self.check([(0, 0), (4, 0), (4, 4), (0, 4)])[1]), 2)
        self.assertEqual(len(self.check([(0, 0), (4, 0), (0, 3)])[1]), 1)

    def test_orientation_does_not_matter(self):
        sq = [(0, 0), (4, 0), (4, 4), (0, 4)]
        self.check(sq[::-1])

    def test_concave_L_and_comb(self):
        self.check([(0, 0), (6, 0), (6, 2), (2, 2), (2, 6), (0, 6)])
        comb = [(0, 0), (9, 0), (9, 5), (7, 5), (7, 1), (5, 1), (5, 5), (3, 5), (3, 1), (1, 1), (1, 5), (0, 5)]
        self.check(comb)

    def test_collinear_vertices(self):
        pts, tris = self.check([(0, 0), (2, 0), (4, 0), (4, 4), (0, 4)])
        self.assertTrue(all(len(t) == 3 for t in tris))

    def test_one_hole(self):
        self.check([(0, 0), (10, 0), (10, 10), (0, 10)], [[(3, 3), (3, 7), (7, 7), (7, 3)]])

    def test_hole_orientation_does_not_matter(self):
        outer = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.check(outer, [[(3, 3), (7, 3), (7, 7), (3, 7)]])

    def test_two_holes_and_concave_outer(self):
        outer = [(0, 0), (20, 0), (20, 12), (12, 12), (12, 6), (8, 6), (8, 12), (0, 12)]
        holes = [[(2, 2), (2, 5), (6, 5), (6, 2)], [(14, 2), (14, 8), (18, 8), (18, 2)]]
        self.check(outer, holes)

    def test_hole_triangles_stay_out_of_the_hole(self):
        pts, tris = self.check([(0, 0), (10, 0), (10, 10), (0, 10)], [[(3, 3), (3, 7), (7, 7), (7, 3)]])
        for a, b, c in tris:
            cx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3
            cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3
            self.assertFalse(3 < cx < 7 and 3 < cy < 7, "triangle centroid inside the hole")

    def test_too_few_points(self):
        with self.assertRaises(ValueError):
            em.triangulate([(0, 0), (1, 1)])


class ClipTest(unittest.TestCase):
    def test_clip_convex(self):
        sq = [(-5, -5), (5, -5), (5, 5), (-5, 5)]
        box = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        self.assertAlmostEqual(abs(em.signed_area(em.clip_convex(sq, box))), 4.0)
        self.assertEqual(em.clip_convex([(10, 10), (11, 10), (11, 11)], box), [])

    def test_split_pieces_conserve_area_and_stay_in_one_triangle(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        poly = [(-13, -4), (31, 3), (30, 9), (-14, 2)]          # a long thin ribbon across many cells
        pieces = g.split_to_triangles(poly)
        self.assertAlmostEqual(sum(abs(em.signed_area(p)) for p in pieces), abs(em.signed_area(poly)), places=6)
        for p in pieces:
            # ground is linear inside one triangle: the height at the centroid is the mean of the corners
            cx = sum(v[0] for v in p) / len(p)
            cz = sum(v[1] for v in p) / len(p)
            mean = sum(g.height(*v) for v in p) / len(p)
            self.assertAlmostEqual(g.height(cx, cz), mean, places=6)


class BuildingTest(unittest.TestCase):
    def setUp(self):
        self.ground = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)

    def mesh_for(self, ring, h=6.0):
        m = em.Mesh()
        em.add_building(m, ring, h, self.ground)
        return m

    def test_roofs_face_up_walls_face_out(self):
        for ring in ([(0, 0), (12, 0), (12, 8), (0, 8)],                     # one winding ...
                     [(0, 0), (0, 8), (12, 8), (12, 0)],                     # ... and the other
                     [(0, 0), (12, 0), (12, 4), (5, 4), (5, 9), (0, 9)]):    # concave L
            m = self.mesh_for(ring)
            outline = em._clean_ring(ring)
            for (obj, grp, mat), tris in m.groups.items():
                for a, b, c in tris:
                    va, vb, vc = m.verts[a], m.verts[b], m.verts[c]
                    n = em.face_normal(va, vb, vc)
                    ln = math.sqrt(sum(x * x for x in n))
                    n = tuple(x / ln for x in n)
                    if grp == "buildings_roofs":
                        self.assertGreater(n[1], 0.999)
                    else:
                        self.assertAlmostEqual(n[1], 0.0, places=3)
                        mid = ((va[0] + vb[0] + vc[0]) / 3, (va[2] + vb[2] + vc[2]) / 3)
                        outside = (mid[0] + 0.05 * n[0], mid[1] + 0.05 * n[2])
                        inside = (mid[0] - 0.05 * n[0], mid[1] - 0.05 * n[2])
                        self.assertFalse(em._inside(outline, outside), "wall normal must point out of the footprint")
                        self.assertTrue(em._inside(outline, inside))

    def test_roof_covers_footprint_and_walls_close_the_top(self):
        ring = [(0, 0), (12, 0), (12, 4), (5, 4), (5, 9), (0, 9)]
        m = self.mesh_for(ring)
        roof_area = 0.0
        top_edges = {}
        for (obj, grp, mat), tris in m.groups.items():
            for t in tris:
                vs = [m.verts[i] for i in t]
                if grp == "buildings_roofs":
                    roof_area += 0.5 * math.sqrt(sum(x * x for x in em.face_normal(*vs)))
                for k in range(3):
                    p, q = vs[k], vs[(k + 1) % 3]
                    if abs(p[1] - q[1]) < 1e-9 and p[1] == max(v[1] for tris2 in m.groups.values() for f in tris2 for v in [m.verts[f[0]]]):
                        top_edges.setdefault(frozenset((p, q)), []).append((grp, p, q))
        self.assertAlmostEqual(roof_area, abs(em.signed_area(ring)), places=3)
        # every outline edge on the roof level is used by exactly one wall triangle and (as a roof border)
        # by exactly one roof triangle, running in opposite directions: no gap between roof and wall
        for edge, uses in top_edges.items():
            walls = [u for u in uses if u[0] == "buildings_walls"]
            roofs = [u for u in uses if u[0] == "buildings_roofs"]
            if walls:
                self.assertEqual(len(walls), 1)
                self.assertEqual(len(roofs), 1)
                self.assertEqual((walls[0][1], walls[0][2]), (roofs[0][2], roofs[0][1]))

    def test_walls_reach_below_the_lowest_ground(self):
        ring = [(0, 0), (30, 0), (30, 30), (0, 30)]
        m = self.mesh_for(ring, h=5)
        ys = [v[1] for v in m.verts]
        low = min(self.ground.height(*p) for p in [(0, 0), (30, 0), (30, 30), (0, 30), (10, 10), (20, 20)])
        self.assertLessEqual(min(ys), low - em.BUILDING_SKIRT + 1e-3)

    def test_unusable_footprint(self):
        with self.assertRaises(ValueError):
            self.mesh_for([(0, 0), (0.1, 0), (0, 0.1)])


class RoadDrapeTest(unittest.TestCase):
    def test_every_road_triangle_sits_just_above_the_ground(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        R = 100.0
        boundary = em.boundary_polygon(R)
        m = em.Mesh()
        # a diagonal, bending road crossing many ground cells
        encoded = [-400, -100, 240, 80, 180, -120, 200, 260, 160, 20]            # quantised 4 per metre
        roads = {"r": [[4, -1, 0, encoded]]}
        n = em.build_roads(m, g, boundary, roads, 4, 0.0, 0.0, R)
        self.assertEqual(n, 1)
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 3
        tris = m.groups[("roads", "roads", "road_street")]
        self.assertGreater(len(tris), 20)
        for t in tris:
            vs = [m.verts[i] for i in t]
            for v in vs:
                self.assertAlmostEqual(v[1] - g.height(v[0], v[2]), lift, delta=2e-4)
            cx, cz = sum(v[0] for v in vs) / 3, sum(v[2] for v in vs) / 3
            cy = sum(v[1] for v in vs) / 3
            self.assertAlmostEqual(cy - g.height(cx, cz), lift, delta=2e-4, msg="triangle dips into / floats off the ground")
            self.assertGreater(em.face_normal(*vs)[1], 0)


class ExportTest(unittest.TestCase):
    """a real export, small enough to run in a second or two"""
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.radius = 90.0
        cls.result = em.export(em.DEFAULT_CENTER, cls.radius, cls.tmp.name)
        cls.text = Path(cls.result["obj"]).read_text()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def parse(self):
        V, VN, F, objs, groups, grp = [], [], [], [], [], None
        for ln in self.text.splitlines():
            t = ln.split()
            if not t or t[0] == "#":
                continue
            if t[0] == "v":
                V.append(tuple(map(float, t[1:])))
            elif t[0] == "vn":
                VN.append(tuple(map(float, t[1:])))
            elif t[0] == "o":
                objs.append(t[1])
            elif t[0] == "g":
                groups.append(t[1])
                grp = t[1]
            elif t[0] == "f":
                F.append((grp, [tuple(int(x) for x in p.split("//")) for p in t[1:]]))
        return V, VN, F, objs, groups

    def test_files_and_header(self):
        d = Path(self.tmp.name)
        for f in ("nk15068.obj", "nk15068.mtl", "README.md"):
            self.assertTrue((d / f).is_file(), f)
        head = [l for l in self.text.splitlines() if l.startswith("#")]
        joined = "\n".join(head)
        for word in ("Units: metres", "+Y", "Right-handed", "counter-clockwise", "Unity"):
            self.assertIn(word, joined)
        self.assertIn("Unity", (d / "README.md").read_text())
        self.assertIn("Scale Factor 1", (d / "README.md").read_text())

    def test_three_objects_and_building_groups(self):
        V, VN, F, objs, groups = self.parse()
        self.assertEqual(objs, ["ground", "roads", "buildings"])
        for g in ("ground", "roads", "buildings_walls", "buildings_roofs"):
            self.assertIn(g, groups)
            self.assertTrue(any(f[0] == g for f in F), "group %s has faces" % g)
        mtl = (Path(self.tmp.name) / "nk15068.mtl").read_text()
        for m in re.findall(r"^usemtl (\S+)", self.text, re.M):
            self.assertIn("newmtl " + m, mtl)

    def test_everything_inside_the_radius(self):
        V, *_ = self.parse()
        self.assertTrue(V)
        for x, y, z in V:
            self.assertLessEqual(math.hypot(x, z), self.radius + 1e-3)

    def test_centre_is_the_origin_with_ground_at_zero(self):
        self.assertAlmostEqual(self.result["ground"].height(0.0, 0.0), 0.0, places=6)
        V, *_ = self.parse()
        lo = min(v[1] for v in V)
        self.assertGreater(lo, -60)

    def test_winding_matches_normals_and_no_degenerate_faces(self):
        V, VN, F, *_ = self.parse()
        for grp, idx in F:
            self.assertEqual(len(idx), 3, "triangles only")
            (a, na), (b, nb), (c, nc) = idx
            n = em.face_normal(V[a - 1], V[b - 1], V[c - 1])
            ln = math.sqrt(sum(x * x for x in n))
            self.assertGreaterEqual(ln / 2, em.MIN_AREA, "zero-area triangle")
            self.assertGreater(sum(p * q for p, q in zip(n, VN[na - 1])) / ln, 0.99)
            if grp in ("ground", "roads", "buildings_roofs"):
                self.assertGreater(n[1], 0, grp + " faces up")

    def test_ground_is_closed_except_at_the_boundary(self):
        V, VN, F, *_ = self.parse()
        edges = {}
        for grp, idx in F:
            if grp != "ground":
                continue
            i = [p[0] for p in idx]
            for u, v in ((i[0], i[1]), (i[1], i[2]), (i[2], i[0])):
                edges.setdefault((min(u, v), max(u, v)), []).append((u, v))
        self.assertTrue(all(len(l) <= 2 for l in edges.values()), "an edge used by 3 faces")
        for (u, v), l in edges.items():
            if len(l) == 2:
                self.assertEqual(l[0], l[1][::-1], "neighbouring ground faces must run in opposite directions")
            else:                                        # an open edge must be on the boundary polygon
                for k in (u, v):
                    self.assertGreater(math.hypot(V[k - 1][0], V[k - 1][2]), self.radius * 0.99)

    def test_summary_mentions_every_count(self):
        s = em.summary(self.result)
        for word in ("triangles", "bounding box", "file", "buildings"):
            self.assertIn(word, s)


class DataTest(unittest.TestCase):
    def test_decode_matches_the_site(self):
        self.assertEqual(em.dec([4, 8, 4, -4], 4), [(1.0, 2.0), (2.0, 1.0)])

    def test_terrain_png_reads(self):
        W = em.load_world()
        t = W["terrain"]
        self.assertEqual(len(t.d), t.w * t.h)
        self.assertTrue(200 < min(t.d) and max(t.d) < 450)

    def test_find_center_is_near_the_default(self):
        lon, lat = em.find_center()
        self.assertLess(math.hypot((lon - em.DEFAULT_CENTER[0]) * 84561, (lat - em.DEFAULT_CENTER[1]) * 110574), 60)


if __name__ == "__main__":
    unittest.main()
