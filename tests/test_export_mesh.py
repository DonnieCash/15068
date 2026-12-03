"""scripts/export_mesh.py: triangulator, clipping, winding and normals, ground draping, bridge decks,
the command line, and a small real export parsed back."""
import contextlib
import io
import json
import math
import random
import re
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import export_mesh as em  # noqa: E402


def tri_area_sum(pts, tris):
    return sum(em.signed_area([pts[a], pts[b], pts[c]]) for a, b, c in tris)


def regular(n, r, cx=0.0, cy=0.0):
    return [(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def unit(v):
    ln = math.sqrt(sum(x * x for x in v))
    return tuple(x / ln for x in v)


def touches(a, b, c, d):
    """closed segments ab and cd share a point"""
    def on(p, u, v):
        return (abs(em._cross(u, v, p)) <= 1e-12 and min(u[0], v[0]) <= p[0] <= max(u[0], v[0])
                and min(u[1], v[1]) <= p[1] <= max(u[1], v[1]))
    return em._properly_cross(a, b, c, d) or on(a, c, d) or on(b, c, d) or on(c, a, b) or on(d, a, b)


def strictly_simple(ring):
    """no repeated point, no edge touching another edge, no spike"""
    n = len(ring)
    if len(set(ring)) < n:
        return False
    for i in range(n):
        a, b, c = ring[i], ring[(i + 1) % n], ring[(i + 2) % n]
        if abs(em._cross(a, b, c)) <= 1e-12 and (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0:
            return False
        for j in range(i + 2, n):
            if not (i == 0 and j == n - 1) and touches(a, b, ring[j], ring[(j + 1) % n]):
                return False
    return True


class WavyTerrain:
    """stand-in for Terrain. The last term twists every cell, so its two triangles are not in one
    plane and the diagonal between them is a real crease (a sum of f(x) + g(y) would leave cells flat)."""
    def height_at(self, x, y):
        return 300 + 5 * math.sin(x / 17) + 3 * math.cos(y / 23) + 0.02 * x + 2 * math.sin((x + 2 * y) / 19)


class ValleyTerrain:
    """a valley along the z axis: floor at x = 0, level ground 10 m higher from 40 m out"""
    def height_at(self, x, y):
        return 300 + min(10.0, 0.25 * abs(x))


class UnevenValleyTerrain:
    """like ValleyTerrain, but the east bank is 16 m up and steeper"""
    def height_at(self, x, y):
        return 300 + (min(10.0, 0.25 * -x) if x < 0 else min(16.0, 0.4 * x))


class CheckerTerrain:
    """every other lattice point 10 m up: valleys run along cell edges and diagonals"""
    def height_at(self, x, y):
        return 100 + 10 * ((round(x / 10) + round(y / 10)) % 2)


class FlatTerrain:
    def height_at(self, x, y):
        return 250.0


class DocumentedNumbersTest(unittest.TestCase):
    """the numbers docs/bmx-streets/export.md and the written README state"""
    def test_constants(self):
        self.assertEqual(em.ROAD_WIDTH, [14.0, 12.0, 10.0, 8.0, 7.0, 4.5, 3.0, 1.8])
        self.assertEqual(em.ROAD_MATERIAL, ["road_major"] * 3 + ["road_street"] * 3 + ["road_track", "road_path"])
        self.assertEqual((em.ROAD_LIFT, em.ROAD_LIFT_STEP), (0.03, 0.005))
        self.assertEqual((em.BUILDING_SKIRT, em.BUILDING_MIN_WALL), (0.2, 1.0))
        self.assertEqual((em.BRIDGE_FLANK, em.BRIDGE_MERGE_GAP, em.BRIDGE_MIN_SPAN), (0.25, 10.0, 1.0))
        self.assertEqual((em.GROUND_CELL, em.EDGE_SEGMENTS, em.ROUND), (10.0, 72, 4))
        self.assertEqual((em.DEFAULT_CENTER, em.DEFAULT_RADIUS), ((-79.76523, 40.56576), 400.0))
        self.assertEqual(sorted(em.MATERIALS), ["ground", "road_major", "road_path", "road_street", "road_track",
                                                "roof", "wall"])
        self.assertEqual(em.LAYOUT, (("ground", ("ground",)), ("roads", ("roads",)),
                                     ("buildings", ("buildings_walls", "buildings_roofs"))))

    def test_boundary_is_72_sided_and_just_inside_the_radius(self):
        b = em.boundary_polygon(100.0)
        self.assertEqual(len(set(b)), 72)
        for p in b:
            self.assertAlmostEqual(math.hypot(*p), 99.999, places=9)
        self.assertAlmostEqual(em.signed_area(b), 0.5 * 72 * 99.999 ** 2 * math.sin(2 * math.pi / 72), places=6)
        r_in, r_out = em._radii(b)
        self.assertAlmostEqual(r_out, 99.999, places=9)
        self.assertAlmostEqual(r_in, 99.999 * math.cos(math.pi / 72), places=9)


class TriangulateTest(unittest.TestCase):
    def check(self, outer, holes=()):
        pts, tris = em.triangulate(outer, holes)
        expect = abs(em.signed_area(outer)) - sum(abs(em.signed_area(h)) for h in holes)
        self.assertAlmostEqual(tri_area_sum(pts, tris), expect, places=6)
        for a, b, c in tris:
            self.assertGreater(em.signed_area([pts[a], pts[b], pts[c]]), 1e-12, "counter-clockwise, non-zero area")
            # all triangles are counter-clockwise and add up to the area, so none can overlap another;
            # a centroid outside the polygon or inside a hole would still be wrong
            cen = ((pts[a][0] + pts[b][0] + pts[c][0]) / 3, (pts[a][1] + pts[b][1] + pts[c][1]) / 3)
            self.assertTrue(em._inside(list(outer), cen), "triangle outside the outer ring")
            for h in holes:
                self.assertFalse(em._inside(list(h), cen), "triangle inside a hole")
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

    def test_collinear_and_repeated_points(self):
        self.check([(0, 0), (2, 0), (4, 0), (4, 4), (0, 4)])
        pts, tris = em.triangulate([(0, 0), (4, 0), (4, 0), (4, 4), (0, 4), (0, 0)])
        self.assertAlmostEqual(tri_area_sum(pts, tris), 16.0)
        self.assertEqual(pts, [(0, 0), (4, 0), (4, 4), (0, 4)], "repeated points are not vertices")

    def test_many_vertices(self):
        # the first version gave up on any ring of 168 or more points
        self.assertEqual(len(self.check(regular(400, 50.0))[1]), 398)
        self.check(regular(200, 50.0), [regular(90, 20.0)[::-1]])

    def test_one_hole(self):
        self.check([(0, 0), (10, 0), (10, 10), (0, 10)], [[(3, 3), (3, 7), (7, 7), (7, 3)]])

    def test_hole_orientation_does_not_matter(self):
        outer = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.check(outer, [[(3, 3), (7, 3), (7, 7), (3, 7)]])

    def test_two_holes_and_concave_outer(self):
        outer = [(0, 0), (20, 0), (20, 12), (12, 12), (12, 6), (8, 6), (8, 12), (0, 12)]
        holes = [[(2, 2), (2, 5), (6, 5), (6, 2)], [(14, 2), (14, 8), (18, 8), (18, 2)]]
        self.check(outer, holes)

    def test_holes_that_bridge_to_the_same_corner(self):
        # two holes one above the other both connect to the outer ring's top right corner
        sq = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.check(sq, [[(2, 2), (3, 2), (3, 3), (2, 3)], [(2, 6), (3, 6), (3, 7), (2, 7)]])
        grid = [[(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1)] for x in (1, 4, 7) for y in (1, 4, 7)]
        self.check(sq, grid)
        self.check(sq[::-1], [g[::-1] for g in grid])

    def test_ray_through_a_vertex_and_along_an_edge(self):
        # the hole's rightmost point is level with outer vertices: the bridge must stop at the first
        self.check([(7, 7), (4, 7), (0, 6), (0, 10), (8, 7)], [[(1, 8), (1, 7), (3, 7)]])
        self.check([(0, 0), (10, 0), (10, 4), (6, 4), (6, 10), (0, 10)], [[(2, 4), (4, 4), (4, 6), (2, 6)]])

    def test_bridge_goes_to_the_vertex_at_the_smallest_angle(self):
        # Two tips of the outer ring lie inside the triangle (hole point, ray hit, edge end). The nearer
        # one, (4, 1.8), is hidden behind the long spike whose tip is (8, 2); only the tip at the smaller
        # angle to the ray can be seen from the hole.
        outer = [(-5, -5), (10, -5), (10, 5), (4.2, 5), (4, 1.8), (3.8, 5), (-5, 5), (-5, 0.3), (8, 2), (-5, 0.25)]
        hole = [(-1, -0.5), (0, 0), (-1, 0.2)]
        self.assertTrue(strictly_simple(outer))
        pts, tris = self.check(outer, [hole])
        edges = {frozenset((pts[t[i]], pts[t[(i + 1) % 3]])) for t in tris for i in range(3)}
        self.assertIn(frozenset(((0, 0), (8, 2))), edges)
        self.assertNotIn(frozenset(((0, 0), (4, 1.8))), edges)

    def test_repeated_points_next_to_a_hole(self):
        outer = [(10, 4), (11, 1), (12, 2), (8, 11), (3, 12), (2, 10), (7, 3), (8, 8), (8, 8)]
        pts, tris = em.triangulate(outer, [[(7, 8), (5, 9), (6, 11)]])
        want = abs(em.signed_area(outer)) - abs(em.signed_area([(7, 8), (5, 9), (6, 11)]))
        self.assertAlmostEqual(tri_area_sum(pts, tris), want, places=6)

    def test_bad_input_is_refused(self):
        with self.assertRaises(ValueError):
            em.triangulate([(0, 0), (1, 1)])
        with self.assertRaises(ValueError):                       # bow-tie
            em.triangulate([(0, 0), (4, 4), (4, 0), (0, 4)])
        with self.assertRaises(ValueError):                       # hole outside
            em.triangulate([(0, 0), (4, 0), (4, 4), (0, 4)], [[(10, 10), (11, 10), (11, 11)]])

    def test_random_polygons_with_holes(self):
        rng = random.Random(15068)
        done = with_holes = 0
        for case in range(400):
            n = rng.randint(5, 40)
            snap = rng.random() < 0.5                             # half the cases on a 0.5 grid: exact ties
            def q(v):
                return round(v * 2) / 2 if snap else v
            angles = sorted(rng.uniform(0, 2 * math.pi) for _ in range(n))
            outer = em._dedupe([(q(rng.uniform(7, 12) * math.cos(a)), q(rng.uniform(7, 12) * math.sin(a)))
                                for a in angles])
            if len(outer) < 3 or abs(em.signed_area(outer)) < 1 or not strictly_simple(outer):
                continue
            holes = []
            for gx in range(-2, 2):                               # holes in separate 1.5 m cells near the middle
                for gy in range(-2, 2):
                    if rng.random() < 0.35:
                        x0, y0 = gx * 1.5 + 0.25, gy * 1.5 + 0.25
                        if rng.random() < 0.5:
                            h = [(x0, y0), (x0 + 1, y0), (x0 + 1, y0 + 1), (x0, y0 + 1)]
                        else:
                            h = [(x0 + rng.uniform(0, 1), y0 + rng.uniform(0, 1)) for _ in range(3)]
                            if abs(em.signed_area(h)) < 0.02:
                                continue
                        if all(em._inside(outer, p) for p in h) and not any(
                                touches(h[i], h[(i + 1) % len(h)], outer[k], outer[(k + 1) % len(outer)])
                                for i in range(len(h)) for k in range(len(outer))):
                            holes.append(h if rng.random() < 0.5 else h[::-1])
            if rng.random() < 0.5:
                outer = outer[::-1]
            done += 1
            with_holes += bool(holes)
            with self.subTest(case=case, outer=outer, holes=holes):
                self.check(outer, holes)
        self.assertGreater(done, 200)
        self.assertGreater(with_holes, 150)


class UntangleTest(unittest.TestCase):
    def test_bow_tie_is_undone(self):
        ring = [(0, 0), (10, 0), (10, 10), (5.2, 10.2), (5, 10), (0, 10)]       # fine
        self.assertEqual(em.untangle(ring), ring)
        tied = [(0, 0), (10, 0), (10, 10), (5, 10), (5.3, 10.2), (5.2, 9), (0, 9)]   # edges 2 and 4 cross
        self.assertIsNotNone(em._crossing(tied))
        fixed = em.untangle(tied)
        self.assertIsNone(em._crossing(fixed))
        self.assertEqual(sorted(fixed), sorted(tied))


class ClipTest(unittest.TestCase):
    def test_clip_convex(self):
        sq = [(-5, -5), (5, -5), (5, 5), (-5, 5)]
        box = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        self.assertAlmostEqual(abs(em.signed_area(em.clip_convex(sq, box))), 4.0)
        self.assertEqual(em.clip_convex([(10, 10), (11, 10), (11, 11)], box), [])

    def test_split_pieces_conserve_area_and_stay_in_one_triangle(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        twist = g.lat(0, 0) - g.lat(1, 0) + g.lat(1, 1) - g.lat(0, 1)
        self.assertGreater(abs(twist), 0.05, "the test terrain must fold along cell diagonals")
        rng = random.Random(7)
        polys = [[(-13, -4), (31, 3), (30, 9), (-14, 2)],           # a long thin ribbon across many cells
                 [(0, 0), (10, 0), (10, 10), (0, 10)],                # exactly one cell
                 [(5, 5), (25, 25), (5, 25)]]                         # an edge along the diagonals
        polys += [regular(rng.randint(3, 9), rng.uniform(1, 30), rng.uniform(-50, 50), rng.uniform(-50, 50))
                  for _ in range(60)]
        for poly in polys:
            pieces = g.split_to_triangles(poly)
            self.assertAlmostEqual(sum(abs(em.signed_area(p)) for p in pieces), abs(em.signed_area(poly)), places=6)
            for p in pieces:
                # ground is linear inside one triangle: the height at the centroid is the mean of the corners
                cx = sum(v[0] for v in p) / len(p)
                cz = sum(v[1] for v in p) / len(p)
                mean = sum(g.height(*v) for v in p) / len(p)
                self.assertAlmostEqual(g.height(cx, cz), mean, places=6)


class GroundTest(unittest.TestCase):
    def test_emitted_ground_lies_on_the_height_surface_and_fills_the_boundary(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        boundary = em.boundary_polygon(57.0)
        area = 0.0
        for poly in g.triangles(boundary):
            for x, y, z in poly:
                self.assertAlmostEqual(y, g.height(x, z), places=9)
                self.assertLessEqual(math.hypot(x, z), 57.0)
            # ... and inside the polygon, not only at its corners (the right diagonal of each cell)
            n = len(poly)
            cen = [sum(p[k] for p in poly) / n for k in range(3)]
            self.assertAlmostEqual(cen[1], g.height(cen[0], cen[2]), places=9)
            area += abs(em.signed_area([(p[0], p[2]) for p in poly]))
        self.assertAlmostEqual(area, abs(em.signed_area(boundary)), places=6)

    def test_range_under_a_polygon_is_exact(self):
        rng = random.Random(3)
        for terrain in (WavyTerrain(), CheckerTerrain()):
            g = em.Ground(terrain, 0.0, 0.0, 10.0)
            for _ in range(40):
                ring = regular(rng.randint(3, 7), rng.uniform(2, 25), rng.uniform(-40, 40), rng.uniform(-40, 40))
                low, high = g.range_under(ring)
                xs, zs = [p[0] for p in ring], [p[1] for p in ring]
                seen = []
                steps = 60
                for i in range(steps + 1):
                    for j in range(steps + 1):
                        p = (min(xs) + (max(xs) - min(xs)) * i / steps, min(zs) + (max(zs) - min(zs)) * j / steps)
                        if em._inside(ring, p):
                            seen.append(g.height(*p))
                self.assertLessEqual(low, min(seen) + 1e-9)
                self.assertGreaterEqual(high, max(seen) - 1e-9)
                # and not wildly beyond what dense sampling finds (a cell is 10 m, slopes are about 1)
                self.assertGreater(low, min(seen) - 1.0)
                self.assertLess(high, max(seen) + 1.0)


class MeshTest(unittest.TestCase):
    def test_near_vertices_weld_and_slivers_are_dropped(self):
        m = em.Mesh()
        a = m.vert((1.0, 2.0, 3.0))
        self.assertEqual(m.vert((1.0004, 2.0, 3.0003)), a, "0.5 mm apart: one vertex")
        self.assertNotEqual(m.vert((1.002, 2.0, 3.0)), a, "2 mm apart: two vertices")
        for k in range(3):                                # wherever the pair falls on the 2 mm search grid
            for base in (-0.0061, -0.0021, -0.0001, 0.0019, 0.0039, 0.0059, 7.9999):
                p, q = [50.0, 60.0, 70.0], [50.0, 60.0, 70.0]
                p[k] += base
                q[k] += base + 0.0003
                self.assertEqual(m.vert(tuple(p)), m.vert(tuple(q)), "0.3 mm apart along axis %d at %r" % (k, base))
        m.tri("ground", "ground", "ground", (0, 0, 0), (0, 0, 5), (5, 0, 0))
        m.tri("ground", "ground", "ground", (0, 0, 0), (0.0004, 0, 5), (0, 0, 5))          # welds to nothing
        m.tri("ground", "ground", "ground", (10, 0, 0), (10.00005, 0, 2.5), (10, 0, 5))    # 0.05 mm thin
        m.tri("ground", "ground", "ground", (20, 0, 0), (20, 0, 0.003), (20.003, 0, 0))    # 4.5 mm2
        m.tri("ground", "ground", "ground", (30, 0, 0), (30, 0, 0.006), (30.006, 0, 0))    # 18 mm2: kept
        # 7 m long, 0.07 mm thin: 250 mm2, so only its thinness rules it out
        m.tri("ground", "ground", "ground", (40, 0, 0), (42.5, 0, 2.5001), (45, 0, 5))
        m.tri("ground", "ground", "ground", (40, 0, 10), (42.5, 0, 12.502), (45, 0, 15))   # 1.4 mm thin: kept
        self.assertEqual(m.count("ground"), 3)
        self.assertEqual(m.dropped, 4)
        self.assertEqual((em.MIN_AREA, em.MIN_ALTITUDE, em.WELD), (1e-5, 1e-4, 1e-3))

    def test_tri_up_faces_up(self):
        m = em.Mesh()
        m.tri_up("roads", "roads", "road_street", (0, 0, 0), (1, 0, 0), (0, 0, 1))
        m.tri_up("roads", "roads", "road_street", (5, 0, 0), (5, 0, 1), (6, 0, 0))
        for t in m.groups[("roads", "roads", "road_street")]:
            self.assertGreater(em.face_normal(*[m.verts[i] for i in t])[1], 0)


class BuildingTest(unittest.TestCase):
    def setUp(self):
        self.ground = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)

    def mesh_for(self, ring, h=6.0, ground=None):
        m = em.Mesh()
        em.add_building(m, ring, h, ground or self.ground)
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
                    n = unit(em.face_normal(va, vb, vc))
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
        top = max(v[1] for v in m.verts)
        roof_area = 0.0
        edges = {}                       # undirected top edge -> [(group, from, to)]
        for (obj, grp, mat), tris in m.groups.items():
            for t in tris:
                vs = [m.verts[i] for i in t]
                if grp == "buildings_roofs":
                    roof_area += 0.5 * math.sqrt(sum(x * x for x in em.face_normal(*vs)))
                for k in range(3):
                    p, q = vs[k], vs[(k + 1) % 3]
                    if p[1] == top and q[1] == top:
                        edges.setdefault(frozenset((p, q)), []).append((grp, p, q))
        self.assertAlmostEqual(roof_area, abs(em.signed_area(ring)), places=3)
        # each outline edge at roof level belongs to one wall triangle and one roof triangle, running
        # in opposite directions: no gap between roof and wall
        walls = 0
        for uses in edges.values():
            w = [u for u in uses if u[0] == "buildings_walls"]
            r = [u for u in uses if u[0] == "buildings_roofs"]
            if w:
                walls += 1
                self.assertEqual(len(w), 1)
                self.assertEqual(len(r), 1)
                self.assertEqual((w[0][1], w[0][2]), (r[0][2], r[0][1]))
        self.assertEqual(walls, len(ring))

    def test_walls_reach_below_the_lowest_ground_wherever_it_is(self):
        # all four corners sit on high ground; the valley runs under the middle of the footprint,
        # crossing its edges but no corner and no lattice point inside
        g = em.Ground(CheckerTerrain(), 0.0, 0.0, 10.0)
        ring = [(4, 6), (5, 7), (7, 5), (6, 4)]
        m = self.mesh_for(ring, h=6.0, ground=g)
        ys = [v[1] for v in m.verts]
        lowest = min(g.height(4 + 3 * i / 200, 6 - 2 * i / 200 + d) for i in range(201) for d in (-0.5, 0, 0.5)
                     if em._inside(ring, (4 + 3 * i / 200, 6 - 2 * i / 200 + d)))
        self.assertLessEqual(min(ys), lowest - em.BUILDING_SKIRT + 1e-3)
        low, high = g.range_under(ring)
        self.assertAlmostEqual(low, 0.0, places=6)
        self.assertAlmostEqual(high, 2.0, places=6)
        self.assertAlmostEqual(min(ys), low - em.BUILDING_SKIRT, places=3)
        self.assertAlmostEqual(max(ys), low + 6.0, places=3, msg="the data's height runs from the lowest point")

    def test_roof_clears_the_highest_ground(self):
        # a 3 m shed on ground that climbs 5 m across it: lowest + 3 would bury the uphill side
        class Slope:
            def height_at(self, x, y):
                return 100 + 0.5 * x
        g = em.Ground(Slope(), 0.0, 0.0, 10.0)
        m = self.mesh_for([(0, 0), (10, 0), (10, 6), (0, 6)], h=3.0, ground=g)
        ys = [v[1] for v in m.verts]
        self.assertAlmostEqual(min(ys), 0.0 - em.BUILDING_SKIRT, places=3)
        self.assertAlmostEqual(max(ys), 5.0 + em.BUILDING_MIN_WALL, places=3)

    def test_large_and_tangled_footprints_are_kept(self):
        m = self.mesh_for(regular(360, 80.0))                       # one real footprint has 360 corners
        self.assertEqual(m.count(grp="buildings_roofs"), 358)
        tied = [(0, 0), (20, 0), (20, 20), (10, 20), (10.3, 20.2), (10.2, 19), (0, 19)]
        self.assertIsNotNone(em._crossing(tied))
        m = self.mesh_for(tied)
        self.assertEqual(m.count(grp="buildings_walls"), 14)
        self.assertEqual(m.count(grp="buildings_roofs"), 5)

    def test_unusable_footprint(self):
        with self.assertRaises(ValueError):
            self.mesh_for([(0, 0), (0.1, 0), (0, 0.1)])


def encode(points, q=4):
    """points in metres -> the site's delta/quantised int list"""
    out, px, py = [], 0, 0
    for x, y in points:
        ix, iy = round(x * q), round(y * q)
        out += [ix - px, iy - py]
        px, py = ix, iy
    return out


class RoadDrapeTest(unittest.TestCase):
    def test_every_road_triangle_sits_just_above_the_ground(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        boundary = em.boundary_polygon(100.0)
        m = em.Mesh()
        # a diagonal, bending road crossing many ground cells; it starts and ends outside the radius
        pts = [(-130, -25), (-40, -5), (5, -35), (55, 30), (140, 35)]
        roads = em.local_roads({"r": [[4, -1, 0, encode(pts)]]}, 4, 0.0, 0.0)
        self.assertEqual(roads, [(4, False, [(float(x), float(y)) for x, y in pts])])
        self.assertEqual(em.build_roads(m, g, boundary, roads), (1, 0))
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 3
        tris = m.groups[("roads", "roads", "road_street")]
        self.assertGreater(len(tris), 50)
        area = 0.0
        for t in tris:
            vs = [m.verts[i] for i in t]
            for v in vs:
                self.assertAlmostEqual(v[1] - g.height(v[0], v[2]), lift, delta=1e-3)
                self.assertLessEqual(math.hypot(v[0], v[2]), 100.0)
            cx, cz = sum(v[0] for v in vs) / 3, sum(v[2] for v in vs) / 3
            cy = sum(v[1] for v in vs) / 3
            self.assertAlmostEqual(cy - g.height(cx, cz), lift, delta=1e-3,
                                   msg="triangle dips into / floats off the ground")
            self.assertGreater(em.face_normal(*vs)[1], 0)
            area += abs(em.signed_area([(v[0], v[2]) for v in vs]))
        # the ribbon is 7 m wide: its pieces overlap at bends but must cover at least length x width
        inside = sum(math.dist(pts[i], pts[i + 1]) for i in (1, 2)) + 2 * 60
        self.assertGreater(area, 7.0 * inside * 0.9)

    def test_a_road_outside_the_radius_is_left_out(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        m = em.Mesh()
        roads = [(4, False, [(200.0, 0.0), (300.0, 50.0)])]
        self.assertEqual(em.build_roads(m, g, em.boundary_polygon(100.0), roads), (0, 0))
        self.assertEqual(m.count(), 0)
        # one that only clips the edge of the disc, and one whose points are all outside it, are drawn
        roads = [(4, False, [(-200.0, 90.0), (200.0, 90.0)]), (4, False, [(98.0, -150.0), (98.0, 150.0)])]
        self.assertEqual(em.build_roads(m, g, em.boundary_polygon(100.0), roads), (2, 0))
        vs = [m.verts[i] for t in m.groups[("roads", "roads", "road_street")] for i in t]
        self.assertTrue(any(abs(v[0]) < 5 and v[2] > 86 for v in vs))
        self.assertTrue(any(abs(v[2]) < 5 and v[0] > 94 for v in vs))

    def test_width_lift_and_material_by_class(self):
        g = em.Ground(FlatTerrain(), 0.0, 0.0, 10.0)
        boundary = em.boundary_polygon(100.0)
        for rank, width, lift, mat in ((0, 14.0, 0.065, "road_major"), (1, 12.0, 0.06, "road_major"),
                                       (2, 10.0, 0.055, "road_major"), (3, 8.0, 0.05, "road_street"),
                                       (4, 7.0, 0.045, "road_street"), (5, 4.5, 0.04, "road_street"),
                                       (6, 3.0, 0.035, "road_track"), (7, 1.8, 0.03, "road_path")):
            m = em.Mesh()
            em.build_roads(m, g, boundary, [(rank, False, [(-60.0, 0.0), (60.0, 0.0)])])
            self.assertEqual(list(m.groups), [("roads", "roads", mat)])
            vs = [m.verts[i] for t in m.groups[("roads", "roads", mat)] for i in t]
            for v in vs:
                self.assertAlmostEqual(v[1], lift, places=6)
            middle = [v for v in vs if abs(v[0]) < 40]          # clear of the round ends
            self.assertAlmostEqual(max(v[2] for v in middle), width / 2, places=3)
            self.assertAlmostEqual(min(v[2] for v in middle), -width / 2, places=3)
            ends = max(v[0] for v in vs)                        # the end cap reaches a little past the last point
            self.assertTrue(60 + width / 2 <= ends <= 60 + 0.6 * width)

    def test_bends_and_ends_are_filled(self):
        for n in (8, 5):
            disc = em._disc((3.0, -2.0), 4.0, n)
            for k in range(90):
                a = 2 * math.pi * k / 90
                self.assertTrue(em._inside(disc, (3.0 + 3.999 * math.cos(a), -2.0 + 3.999 * math.sin(a))))
        g = em.Ground(FlatTerrain(), 0.0, 0.0, 10.0)
        m = em.Mesh()
        em.build_roads(m, g, em.boundary_polygon(100.0), [(4, False, [(-50.0, 0.0), (0.0, 0.0), (0.0, 50.0)])])
        tris = [[(m.verts[i][0], m.verts[i][2]) for i in t] for t in m.groups[("roads", "roads", "road_street")]]

        def covered(p):
            return any(em._in_tri(p, *(t if em.signed_area(t) > 0 else t[::-1])) for t in tris)
        self.assertTrue(covered((2.0, -2.0)), "the outside of the bend, beyond both straight pieces")
        self.assertTrue(covered((-20.0, 3.4)))
        self.assertTrue(covered((-3.4, 30.0)))
        self.assertFalse(covered((6.0, -6.0)))
        self.assertFalse(covered((-20.0, 3.6)))


class BridgeTest(unittest.TestCase):
    """the valley is 80 m wide and 10 m deep; a bridge footprint lies over it from x = -50 to x = 50"""
    FOOT = [(-50.0, -10.0), (50.0, -10.0), (50.0, 16.0), (-50.0, 16.0)]

    def setUp(self):
        self.g = em.Ground(ValleyTerrain(), 0.0, 0.0, 10.0)
        self.boundary = em.boundary_polygon(150.0)

    def road_heights(self, roads, footprints):
        decks = em.bridge_decks(roads, footprints, self.g)
        m = em.Mesh()
        counts = em.build_roads(m, self.g, self.boundary, roads, decks)
        vs = [m.verts[i] for tris in m.groups.values() for t in tris for i in t]
        return decks, counts, m, vs

    def test_a_flagged_road_over_a_footprint_rides_a_level_deck(self):
        road = (4, True, [(-120.0, 3.0), (-60.0, 3.0), (0.0, 3.0), (70.0, 3.0), (120.0, 3.0)])
        decks, counts, m, vs = self.road_heights([road], [self.FOOT])
        self.assertEqual(counts, (1, 1))
        self.assertEqual(len(decks[0].spans), 1)
        sa, ha, sb, hb = decks[0].spans[0]
        self.assertAlmostEqual(sa, 70.0)
        self.assertAlmostEqual(sb, 170.0)
        self.assertAlmostEqual(ha, 10.0)                  # the valley floor is the datum, the banks are 10 m up
        self.assertAlmostEqual(hb, 10.0)
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 3
        mid = [v for v in vs if abs(v[0]) < 45]
        self.assertTrue(mid)
        for v in mid:
            self.assertAlmostEqual(v[1], 10.0 + lift, delta=1e-3, msg="the deck is level across the valley")
        for v in vs:                                      # and never under the ground anywhere
            self.assertGreaterEqual(v[1], self.g.height(v[0], v[2]) + lift - 1e-3)
        for v in vs:
            if abs(v[0]) > 60:
                self.assertAlmostEqual(v[1], self.g.height(v[0], v[2]) + lift, delta=1e-3, msg="draped off the bridge")

    def test_no_footprint_or_no_flag_means_the_road_follows_the_ground(self):
        pts = [(-120.0, 3.0), (0.0, 3.0), (120.0, 3.0)]
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 3
        for roads, feet in (([(4, True, pts)], []), ([(4, False, pts)], [self.FOOT])):
            decks, counts, m, vs = self.road_heights(roads, feet)
            self.assertEqual(decks, {})
            self.assertEqual(counts, (1, 0))
            self.assertLess(min(v[1] for v in vs), 0.5, "the road goes down into the valley")
            for v in vs:
                self.assertAlmostEqual(v[1], self.g.height(v[0], v[2]) + lift, delta=1e-3)

    def test_a_bridge_mapped_as_two_roads_does_not_dip_at_the_joint(self):
        west = (4, True, [(-120.0, 3.0), (0.0, 3.0)])
        east = (4, True, [(0.0, 3.0), (120.0, 3.0)])
        decks, counts, m, vs = self.road_heights([west, east], [self.FOOT])
        self.assertEqual(counts, (2, 2))
        self.assertAlmostEqual(decks[0].spans[0][3], 10.0, places=3)      # the joint in mid-valley stays up
        self.assertAlmostEqual(decks[1].spans[0][1], 10.0, places=3)
        self.assertGreater(min(v[1] for v in vs if abs(v[0]) < 45), 10.0)

    def test_a_plain_road_meeting_the_joint_holds_it_at_ground_level(self):
        west = (4, True, [(-120.0, 3.0), (0.0, 3.0)])
        east = (4, True, [(0.0, 3.0), (120.0, 3.0)])
        side = (5, False, [(0.0, 3.0), (0.0, 60.0)])
        decks, counts, m, vs = self.road_heights([west, east, side], [self.FOOT])
        self.assertAlmostEqual(decks[0].spans[0][3], 0.0, places=3)
        self.assertAlmostEqual(decks[1].spans[0][1], 0.0, places=3)
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 2
        for v in vs:
            self.assertGreaterEqual(v[1], self.g.height(v[0], v[2]) + lift - 1e-3)

    def test_the_surface_is_the_higher_of_deck_and_ground_everywhere(self):
        # banks at different heights and a footprint that ends between lattice lines: the deck slopes,
        # and the ribbon must be cut where the deck starts and stops, not only along the ground grid
        g = em.Ground(UnevenValleyTerrain(), 0.0, 0.0, 10.0)
        foot = [(-47.0, -10.0), (53.0, -10.0), (53.0, 16.0), (-47.0, 16.0)]
        road = (4, True, [(-120.0, 3.0), (-60.0, 3.0), (0.0, 3.0), (75.0, 3.0), (120.0, 3.0)])
        decks = em.bridge_decks([road], [foot], g)
        self.assertEqual([tuple(round(v, 6) for v in sp) for sp in decks[0].spans], [(73.0, 10.0, 173.0, 16.0)])
        m = em.Mesh()
        self.assertEqual(em.build_roads(m, g, self.boundary, [road], decks), (1, 1))
        lift = em.ROAD_LIFT + em.ROAD_LIFT_STEP * 3
        seen_edge = False
        tris = m.groups[("roads", "roads", "road_street")]
        flat = [[(m.verts[i][0], m.verts[i][2]) for i in t] for t in tris]
        for x in range(-110, 111):                        # nothing is missing where deck and ground meet
            for z in (-0.4, 3.0, 6.4):
                self.assertTrue(any(em._in_tri((x + 0.5, z), *(t if em.signed_area(t) > 0 else t[::-1])) for t in flat),
                                "no road at x=%.1f z=%.1f" % (x + 0.5, z))
        for t in tris:
            vs = [m.verts[i] for i in t]
            for x, y, z in vs + [tuple(sum(v[k] for v in vs) / 3 for k in range(3))]:
                if abs(x) > 118:
                    continue                              # the round end caps are measured along their own axis
                want = max(decks[0].height(x + 120.0), g.height(x, z)) + lift
                self.assertAlmostEqual(y, want, delta=1e-3, msg="at x=%.2f z=%.2f" % (x, z))
                seen_edge = seen_edge or abs(x - 53.0) < 1e-3
        self.assertTrue(seen_edge, "the ribbon has an edge where the deck ends")
        self.assertAlmostEqual(decks[0].height(123.0), 13.0)       # half way: the deck is one straight line

    def test_a_joint_between_unequal_pieces_keeps_the_deck_straight(self):
        g = em.Ground(UnevenValleyTerrain(), 0.0, 0.0, 10.0)
        foot = [(-50.0, -10.0), (50.0, -10.0), (50.0, 16.0), (-50.0, 16.0)]
        west = (4, True, [(-120.0, 3.0), (20.0, 3.0)])            # 70 m of deck
        east = (4, True, [(20.0, 3.0), (120.0, 3.0)])             # 30 m of deck
        decks = em.bridge_decks([west, east], [foot], g)
        self.assertAlmostEqual(decks[0].spans[0][3], 10.0 + 6.0 * 0.7, places=3)
        self.assertAlmostEqual(decks[1].spans[0][1], 10.0 + 6.0 * 0.7, places=3)
        # a joint that nothing holds stays at ground level: one deck road alone inside a footprint
        alone = (4, True, [(-30.0, 3.0), (30.0, 3.0)])
        d = em.bridge_decks([alone], [foot], g)[0]
        self.assertAlmostEqual(d.spans[0][1], g.height(-30.0, 3.0))
        self.assertAlmostEqual(d.spans[0][3], g.height(30.0, 3.0))

    def test_footprints_close_together_are_one_span_and_slivers_are_ignored(self):
        def box(x0, x1):
            return [(x0, -10.0), (x1, -10.0), (x1, 16.0), (x0, 16.0)]
        road = (4, True, [(-120.0, 3.0), (120.0, 3.0)])
        spans = em.bridge_decks([road], [box(-50, -4), box(2, 50)], self.g)[0].spans       # 6 m apart
        self.assertEqual([(round(a, 6), round(b, 6)) for a, _, b, _ in spans], [(70.0, 170.0)])
        spans = em.bridge_decks([road], [box(-50, -20), box(10, 50)], self.g)[0].spans     # 30 m apart
        self.assertEqual([(round(a, 6), round(b, 6)) for a, _, b, _ in spans], [(70.0, 100.0), (130.0, 170.0)])
        self.assertEqual(em.bridge_decks([road], [box(0, 0.6)], self.g), {})               # 0.6 m of overlap
        self.assertEqual(em.bridge_decks([road], [box(300, 400)], self.g), {})             # nowhere near

    def test_deck_profile(self):
        d = em.Deck([(10.0, 5.0, 30.0, 7.0), (50.0, 7.0, 60.0, 7.0)])
        self.assertAlmostEqual(d.height(10.0), 5.0)
        self.assertAlmostEqual(d.height(20.0), 6.0)
        self.assertAlmostEqual(d.height(30.0), 7.0)
        self.assertAlmostEqual(d.height(55.0), 7.0)
        self.assertAlmostEqual(d.height(40.0), 7.0 - em.BRIDGE_FLANK * 10)   # half way between: both flanks meet
        self.assertAlmostEqual(d.height(6.0), 5.0 - em.BRIDGE_FLANK * 4)
        self.assertAlmostEqual(d.height(64.0), 7.0 - em.BRIDGE_FLANK * 4)
        self.assertEqual(d.knots, [10.0, 30.0, 40.0, 50.0, 60.0])


class CommandLineTest(unittest.TestCase):
    def run_main(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = em.main(list(args))
            except SystemExit as e:
                code = e.code
        return code, out.getvalue(), err.getvalue()

    def test_the_documented_command_runs(self):
        with tempfile.TemporaryDirectory() as tmp:
            # a negative longitude after a space: argparse alone would call it an unknown option
            code, out, err = self.run_main("--center", "-79.76523,40.56576", "--radius", "40", "--out", tmp)
            self.assertEqual(code, 0, err)
            self.assertIn("centre lon,lat   -79.76523,40.56576   radius 40 m", out)
            self.assertTrue((Path(tmp) / "nk15068.obj").is_file())
            code, out, err = self.run_main("--center=-79.76523,40.56576", "--radius", "40", "--out", tmp,
                                           "--name", "downtown", "--preview-svg", str(Path(tmp) / "top.svg"))
            self.assertEqual(code, 0, err)
            self.assertTrue((Path(tmp) / "downtown.obj").is_file())
            self.assertIn("mtllib downtown.mtl", (Path(tmp) / "downtown.obj").read_text())
            self.assertIn("<svg", (Path(tmp) / "top.svg").read_text())

    def test_center_auto_reads_places_from_the_data_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            data.mkdir()
            for f in ("meta.json", "terrain.png", "roads.json", "buildings.json", "base.json"):
                (data / f).write_bytes((em.DATA / f).read_bytes())
            code, out, err = self.run_main("--data", str(data), "--center", "auto", "--radius", "30", "--out", tmp)
            self.assertEqual(code, 2)
            self.assertIn("places.json", err)
            # every place 0.01 degrees further east: the centre must follow
            places = json.loads((em.DATA / "places.json").read_text(encoding="utf-8"))
            kx = json.loads((em.DATA / "meta.json").read_text(encoding="utf-8"))["kx"]
            for p in places:
                p["lon"] += 0.01
                p["x"] += 0.01 * kx
            (data / "places.json").write_text(json.dumps(places), encoding="utf-8")
            code, out, err = self.run_main("--data", str(data), "--center", "auto", "--radius", "30",
                                           "--out", str(Path(tmp) / "o"))
            self.assertEqual(code, 0, err)
            lon, lat = em.find_center()
            self.assertIn("centre lon,lat   %.5f,%.5f" % (lon + 0.01, lat), out)

    def test_bad_arguments_are_refused_with_a_message(self):
        with tempfile.TemporaryDirectory() as tmp:
            for args, word in ((("--radius", "0"), "radius"), (("--radius", "nan"), "radius"),
                               (("--ground-cell", "0"), "ground cell"), (("--ground-cell", "-5"), "ground cell"),
                               (("--radius", "5000", "--ground-cell", "1"), "ground triangles"),
                               (("--name", "a/b"), "name"), (("--name", "my file"), "name"),
                               (("--center", "0,0"), "outside the data"),
                               (("--center", "-79.9,40.7"), "outside the data"),
                               (("--center", "nan,nan"), "centre"), (("--center", "here"), "LON,LAT")):
                code, out, err = self.run_main("--out", tmp, *args)
                self.assertEqual(code, 2, args)
                self.assertIn(word, err, args)
            self.assertEqual(list(Path(tmp).iterdir()), [], "nothing is written when the arguments are refused")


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
        for word in ("Units: metres", "+Y", "Right-handed", "counter-clockwise", "Unity", "Scale Factor 1"):
            self.assertIn(word, joined)
        self.assertTrue(self.text.isascii(), "the OBJ is plain ASCII")
        self.assertIn("OpenStreetMap contributors", joined)
        readme = (d / "README.md").read_text(encoding="utf-8")
        for word in ("Unity", "Scale Factor 1", "negate X", "Right-handed", "metres",
                     "© OpenStreetMap contributors, Overture Maps Foundation"):
            self.assertIn(word, readme)
        for f in ("nk15068.obj", "nk15068.mtl", "README.md"):
            self.assertNotIn(b"\r", (d / f).read_bytes(), "Unix line ends on every platform")

    def test_three_objects_and_building_groups(self):
        V, VN, F, objs, groups = self.parse()
        self.assertEqual(objs, ["ground", "roads", "buildings"])
        self.assertEqual(groups, ["ground", "roads", "buildings_walls", "buildings_roofs"])
        for g in groups:
            self.assertTrue(any(f[0] == g for f in F), "group %s has faces" % g)
        mtl = (Path(self.tmp.name) / "nk15068.mtl").read_text()
        for m in re.findall(r"^usemtl (\S+)", self.text, re.M):
            self.assertIn("newmtl " + m, mtl)

    def test_indices_and_vertex_pool(self):
        V, VN, F, *_ = self.parse()
        used_v, used_n = set(), set()
        for grp, idx in F:
            for v, n in idx:
                self.assertTrue(1 <= v <= len(V) and 1 <= n <= len(VN))
                used_v.add(v)
                used_n.add(n)
        self.assertEqual(len(used_v), len(V), "no unused vertices")
        self.assertEqual(len(used_n), len(VN), "no unused normals")
        self.assertEqual(len(set(V)), len(V), "no repeated vertices")

    def test_everything_inside_the_radius(self):
        V, *_ = self.parse()
        self.assertTrue(V)
        for x, y, z in V:
            self.assertLessEqual(math.hypot(x, z), self.radius + 1e-3)

    def test_centre_is_the_origin_with_ground_at_zero(self):
        self.assertAlmostEqual(self.result["ground"].height(0.0, 0.0), 0.0, places=6)
        V, VN, F, *_ = self.parse()
        centre = [V[i - 1] for grp, idx in F if grp == "ground" for i, _n in idx if V[i - 1][0] == 0 and V[i - 1][2] == 0]
        self.assertTrue(centre, "the ground has a vertex at the origin")
        self.assertEqual(centre[0][1], 0.0)

    def test_winding_matches_normals_and_no_degenerate_faces(self):
        V, VN, F, *_ = self.parse()
        for grp, idx in F:
            self.assertEqual(len(idx), 3, "triangles only")
            (a, na), (b, nb), (c, nc) = idx
            pa, pb, pc = V[a - 1], V[b - 1], V[c - 1]
            n = em.face_normal(pa, pb, pc)
            ln = math.sqrt(sum(x * x for x in n))
            self.assertGreaterEqual(ln / 2, em.MIN_AREA, "zero-area triangle")
            longest = max(math.dist(pa, pb), math.dist(pb, pc), math.dist(pc, pa))
            self.assertGreaterEqual(ln / longest, em.MIN_ALTITUDE, "needle triangle")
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
        boundary = em.boundary_polygon(self.radius)

        def off_boundary(p):
            return min(abs(em._cross(boundary[k], boundary[(k + 1) % len(boundary)], p))
                       / math.dist(boundary[k], boundary[(k + 1) % len(boundary)]) for k in range(len(boundary)))

        for (u, v), l in edges.items():
            if len(l) == 2:
                self.assertEqual(l[0], l[1][::-1], "neighbouring ground faces must run in opposite directions")
            else:                                        # an open edge must lie on the boundary polygon
                for k in (u, v):
                    self.assertLess(off_boundary((V[k - 1][0], V[k - 1][2])), 2e-3)

    def test_roads_sit_on_the_written_ground(self):
        V, VN, F, *_ = self.parse()
        g = self.result["ground"]
        seen = 0
        for grp, idx in F:
            if grp == "roads":
                for i, _n in idx:
                    x, y, z = V[i - 1]
                    gap = y - g.height(x, z)
                    self.assertGreater(gap, em.ROAD_LIFT - 1e-3)
                    self.assertLess(gap, em.ROAD_LIFT + 7 * em.ROAD_LIFT_STEP + 1e-3)
                    seen += 1
        self.assertGreater(seen, 100)

    def test_ground_buildings_and_roads_are_where_the_data_puts_them(self):
        """independent of the exporter's own bookkeeping: straight from the data files to the OBJ"""
        V, VN, F, *_ = self.parse()
        W = em.load_world()
        meta, T = W["meta"], W["terrain"]
        cx, cy = em.lonlat_to_world(meta, *em.DEFAULT_CENTER)
        h0 = T.height_at(cx, cy)
        # ground: every lattice vertex has the terrain's height at world (cx + x, cy + z)
        lattice = [V[i - 1] for grp, idx in F if grp == "ground" for i, _n in idx
                   if V[i - 1][0] % 10 == 0 and V[i - 1][2] % 10 == 0]
        self.assertGreater(len(set(lattice)), 200)
        for x, y, z in set(lattice):
            self.assertAlmostEqual(y, T.height_at(cx + x, cy + z) - h0, places=3)
        # buildings: each footprint wholly inside has its corners in the OBJ, as roof corners
        roof = {(V[i - 1][0], V[i - 1][2]) for grp, idx in F if grp == "buildings_roofs" for i, _n in idx}
        found = 0
        for coded in W["buildings"]["p"]:
            ring = [(x - cx, y - cy) for x, y in em.dec(coded, meta["q"])]
            if max(math.hypot(*p) for p in ring) < self.radius - 1:
                found += 1
                for x, z in ring:
                    self.assertIn((round(x, 4), round(z, 4)), roof)
        self.assertEqual(found, self.result["buildings"])
        self.assertGreater(found, 5)
        # roads: every centreline point in view lies under a road triangle
        tris = [[(V[i - 1][0], V[i - 1][2]) for i, _n in idx] for grp, idx in F if grp == "roads"]
        checked = 0
        for rank, _ni, _brg, coded in W["roads"]["r"]:
            for x, y in em.dec(coded, meta["q"]):
                p = (x - cx, y - cy)
                if math.hypot(*p) < self.radius - 8:
                    checked += 1
                    self.assertTrue(any(em._in_tri(p, *(t if em.signed_area(t) > 0 else t[::-1])) for t in tris),
                                    "no road under centreline point %r" % (p,))
        self.assertGreater(checked, 20)

    def test_materials_are_declared_and_used(self):
        lines = self.text.splitlines()
        self.assertEqual([l for l in lines if l.startswith("mtllib")], ["mtllib nk15068.mtl"])
        mtl = (Path(self.tmp.name) / "nk15068.mtl").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"^newmtl (\S+)", mtl, re.M), list(em.MATERIALS))
        self.assertEqual(len(re.findall(r"^Kd [01]\.\d+ [01]\.\d+ [01]\.\d+$", mtl, re.M)), len(em.MATERIALS))
        group = material = None
        used = {}
        for l in lines:
            t = l.split()
            if t and t[0] == "g":
                group, material = t[1], None
            elif t and t[0] == "usemtl":
                material = t[1]
            elif t and t[0] == "f":
                self.assertIsNotNone(material, "a face before any usemtl in group %s" % group)
                used.setdefault(group, set()).add(material)
        self.assertEqual(used["ground"], {"ground"})
        self.assertEqual(used["buildings_walls"], {"wall"})
        self.assertEqual(used["buildings_roofs"], {"roof"})
        self.assertTrue(used["roads"] <= {"road_major", "road_street", "road_track", "road_path"})

    def test_header_and_readme_state_the_axes_the_geometry_has(self):
        self.assertIn("# Units: metres. Up axis: +Y. Right-handed. +X = east, +Z = south (-Z = north).", self.text)
        self.assertIn("# Centre lon,lat = -79.76523,40.56576 (world x=-3401.9 y=358.3 m); radius 90 m", self.text)
        self.assertIn("ground (terrain, 10 m grid)", self.text)
        self.assertIn("# Roads lie 0.030-0.065 m above the ground", self.text)
        readme = (Path(self.tmp.name) / "README.md").read_text(encoding="utf-8")
        self.assertIn("- Units: metres. Up: +Y. Right-handed. +X east, -Z north (+Z south).", readme)
        self.assertIn("Roads are ribbons 3-6.5 cm above it", readme)
        self.assertIn("Centre (lon, lat): -79.76523, 40.56576 - radius 90 m.", readme)
        self.assertAlmostEqual(self.result["ground"].h0, 236.0, delta=0.5)      # the elevation the header prints
        self.assertIn("(real elevation %.1f m above sea level)" % self.result["ground"].h0, self.text)

    def test_summary_numbers_are_the_file_s(self):
        V, VN, F, *_ = self.parse()
        r = self.result
        counts = {g: sum(1 for f in F if f[0] == g) for g in ("ground", "roads", "buildings_walls", "buildings_roofs")}
        self.assertEqual(r["tris"], counts)
        lo, hi = r["bbox"]
        for k in range(3):
            self.assertEqual(lo[k], min(v[k] for v in V))
            self.assertEqual(hi[k], max(v[k] for v in V))
        s = em.summary(r)
        self.assertIn("triangles        ground %d | roads %d | building walls %d | building roofs %d | total %d"
                      % (counts["ground"], counts["roads"], counts["buildings_walls"], counts["buildings_roofs"],
                         len(F)), s)
        self.assertIn("vertices         %d (shared" % len(V), s)
        self.assertIn("roads %d polylines (0 on a bridge deck) | buildings %d (0 unusable" % (r["roads"], r["buildings"]), s)
        self.assertIn("bounding box     x %.1f..%.1f | y %.2f..%.2f | z %.1f..%.1f"
                      % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]), s)
        self.assertIn("%.2f MB" % (len(self.text.encode()) / 1e6), s)
        self.assertEqual(r["warnings"], [])
        # every road polyline that comes within the radius is counted, and only those
        W = em.load_world()
        cx, cy = r["world_center"]
        near = 0
        for rank, _ni, _brg, coded in W["roads"]["r"]:
            pts = [(x - cx, y - cy) for x, y in em.dec(coded, W["meta"]["q"])]
            reach = self.radius + em.ROAD_WIDTH[rank] / 2
            near += any(em._segment_hits(pts[i], pts[i + 1], reach * 0.98) for i in range(len(pts) - 1))
        self.assertGreaterEqual(r["roads"], near)
        self.assertLessEqual(r["roads"], near + 3)

    def test_ground_cell_option_is_used(self):
        with tempfile.TemporaryDirectory() as tmp:
            r = em.export(em.DEFAULT_CENTER, 60.0, tmp, ground_cell=30.0)
            text = Path(r["obj"]).read_text()
        self.assertIn("ground (terrain, 30 m grid)", text)
        inner = [v for (o, g, m), tris in r["mesh"].groups.items() if o == "ground"
                 for t in tris for v in (r["mesh"].verts[i] for i in t) if math.hypot(v[0], v[2]) < 59.9]
        self.assertEqual({(v[0], v[2]) for v in inner}, {(30.0 * i, 30.0 * j) for i in (-1, 0, 1) for j in (-1, 0, 1)})

    def test_export_is_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            again = em.export(em.DEFAULT_CENTER, self.radius, tmp)
            self.assertEqual(Path(again["obj"]).read_text(), self.text)


class EdgeTest(unittest.TestCase):
    def test_buildings_are_kept_whole_or_left_out(self):
        g = em.Ground(WavyTerrain(), 0.0, 0.0, 10.0)
        boundary = em.boundary_polygon(100.0)
        def sq(x, z, half=4.0):
            return [(x - half, z - half), (x + half, z - half), (x + half, z + half), (x - half, z + half)]
        chord = 100.0 * math.cos(math.pi / em.EDGE_SEGMENTS)          # where the boundary's flat sides are
        # a corner 5 cm inside the boundary's own corner, which is further out than its flat sides
        nose = [(95.0, -1.0), (99.95, 0.0), (95.0, 1.0)]
        self.assertGreater(99.95, chord)
        speck = [(-30.0, -30.0), (-29.0, -30.0), (-30.0, -29.0)]          # 0.5 m2: not a building
        rings = [sq(0, 0), sq(60, 60), sq(chord - 4.2, 0), nose, sq(99, 0), sq(120, 0), sq(0, -200), speck]
        bld = {"p": [encode(r, q=100) for r in rings], "h": [5.0, 7.0, 9.0, 4.0, 5.0, 5.0, 5.0, 5.0]}
        m = em.Mesh()
        self.assertEqual(em.build_buildings(m, g, boundary, bld, 100, 0.0, 0.0), (4, 1, 1))
        for v in m.verts:
            self.assertLess(math.hypot(v[0], v[2]), 100.0)
        # each kept building stands where its ring is, as tall as the data says
        for coded, h in zip(bld["p"][:4], bld["h"]):
            ring = em.dec(coded, 100)                       # the corners as the data holds them (1 cm steps)
            low, high = g.range_under(ring)
            ys = {v[1] for v in m.verts if any(math.dist((v[0], v[2]), p) < 1e-3 for p in ring)}
            self.assertEqual(len(ys), 2)
            self.assertAlmostEqual(max(ys), max(low + h, high + 1.0), places=3)
            self.assertAlmostEqual(min(ys), low - 0.2, places=3)
        self.assertEqual(m.count(grp="buildings_walls"), 2 * (4 + 4 + 4 + 3))
        self.assertEqual(m.count(grp="buildings_roofs"), 2 + 2 + 2 + 1)

    def test_centre_at_the_edge_of_the_data_warns(self):
        W = em.load_world()
        x0, y0, x1, y1 = W["terrain"].extent()
        with tempfile.TemporaryDirectory() as tmp:
            r = em.export(em.world_to_lonlat(W["meta"], x0 + 20, (y0 + y1) / 2), 60.0, tmp, world=W)
            self.assertEqual(len(r["warnings"]), 1)
            self.assertIn("warning", em.summary(r))
            with self.assertRaises(ValueError):
                em.export(em.world_to_lonlat(W["meta"], x0 - 20, (y0 + y1) / 2), 60.0, tmp, world=W)


class RealBridgeTest(unittest.TestCase):
    """a mapped bridge in the real data: the deck stands clear of the ground and never sinks into it"""
    def test_deck_on_the_bridge_nearest_downtown(self):
        W = em.load_world()
        meta = W["meta"]
        cx, cy = em.lonlat_to_world(meta, *em.DEFAULT_CENTER)
        g = em.Ground(W["terrain"], cx, cy)
        roads = em.local_roads(W["roads"], meta["q"], cx, cy)
        decks = em.bridge_decks(roads, [[(x - cx, y - cy) for x, y in ring] for ring in W["bridges"]], g)
        long_ones = [j for j, d in decks.items() if d.spans[0][2] - d.spans[0][0] > 100]
        if not long_ones:
            self.skipTest("the data has no long bridge with a mapped footprint")
        for d in decks.values():
            for sa, ha, sb, hb in d.spans:
                self.assertGreater(sb - sa, em.BRIDGE_MIN_SPAN - 1e-9)
                self.assertTrue(math.isfinite(ha) and math.isfinite(hb))
        # export around the end of the long deck that is nearest to downtown
        ends = [roads[j][2][k] for j in long_ones for k in (0, -1)]
        end = min(ends, key=lambda p: math.hypot(*p))
        with tempfile.TemporaryDirectory() as tmp:
            r = em.export(em.world_to_lonlat(meta, cx + end[0], cy + end[1]), 150.0, tmp, world=W)
        self.assertGreaterEqual(r["decks"], 1)
        self.assertIn("(%d on a bridge deck)" % r["decks"], em.summary(r))
        g, m = r["ground"], r["mesh"]
        up = 0.0
        for (obj, grp, mat), tris in m.groups.items():
            if obj != "roads":
                continue
            for t in tris:
                vs = [m.verts[i] for i in t]
                for x, y, z in vs + [tuple(sum(v[k] for v in vs) / 3 for k in range(3))]:
                    gap = y - g.height(x, z)
                    self.assertGreater(gap, em.ROAD_LIFT - 1e-3, "a road is under the ground")
                    up = max(up, gap)
        self.assertGreater(up, 1.0, "the deck stands clear of the ground below")
        self.assertLess(up, 60.0)


class PreviewTest(unittest.TestCase):
    def test_north_is_up_and_east_is_right(self):
        m = em.Mesh()
        m.tri_up("buildings", "buildings_roofs", "roof", (10, 5, -20), (12, 5, -20), (10, 5, -18))   # north-east
        m.tri_up("roads", "roads", "road_major", (-30, 0, 5), (-28, 0, 5), (-30, 0, 7))               # south-west
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sub" / "top.svg"
            em.preview_svg({"mesh": m, "radius": 50.0}, path, px_per_m=2.0)
            svg = path.read_text(encoding="utf-8")
        # 2 px per metre around the middle of a 240 px square: x right = east, y down = south
        self.assertIn('viewBox="0 0 240 240"', svg)
        roof = re.search(r'<path fill="#b9877d"[^>]* d="([^"]+)"', svg).group(1)
        self.assertEqual(sorted(roof[1:-1].split("L")), ["140.0 80.0", "140.0 84.0", "144.0 80.0"])
        road = re.search(r'<path fill="#e08f3c"[^>]* d="([^"]+)"', svg).group(1)
        self.assertEqual(sorted(road[1:-1].split("L")), ["60.0 130.0", "60.0 134.0", "64.0 130.0"])
        self.assertIn("N up, radius 50 m", svg)


class DataTest(unittest.TestCase):
    def test_decode_matches_the_site(self):
        self.assertEqual(em.dec([4, 8, 4, -4], 4), [(1.0, 2.0), (2.0, 1.0)])
        self.assertEqual(em.dec(encode([(1.25, -3.5), (2.0, 8.75)]), 4), [(1.25, -3.5), (2.0, 8.75)])

    def test_terrain_png_reads(self):
        W = em.load_world()
        t = W["terrain"]
        self.assertEqual(len(t.d), t.w * t.h)
        self.assertTrue(200 < min(t.d) and max(t.d) < 450)
        self.assertEqual(round(min(t.d)), W["meta"]["stats"]["elev_min_m"])
        self.assertEqual(round(max(t.d)), W["meta"]["stats"]["elev_max_m"])
        # nodes of the grid come back exactly; the middle of a cell is the mean of its corners
        x0, y0, x1, y1 = t.extent()
        self.assertEqual(t.height_at(x0, y0), t.d[0])
        self.assertEqual(t.height_at(x1, y1), t.d[-1])
        mid = t.height_at(x0 + 1.5 * t.cell, y0 + 2.5 * t.cell)
        self.assertAlmostEqual(mid, (t.d[2 * t.w + 1] + t.d[2 * t.w + 2] + t.d[3 * t.w + 1] + t.d[3 * t.w + 2]) / 4)
        self.assertTrue(W["bridges"], "base.json has bridge footprints")

    def test_projection_round_trip_and_north_is_minus_z(self):
        meta = em.load_world()["meta"]
        x, y = em.lonlat_to_world(meta, *em.DEFAULT_CENTER)
        lon, lat = em.world_to_lonlat(meta, x, y)
        self.assertAlmostEqual(lon, em.DEFAULT_CENTER[0], places=9)
        self.assertAlmostEqual(lat, em.DEFAULT_CENTER[1], places=9)
        nx, ny = em.lonlat_to_world(meta, em.DEFAULT_CENTER[0], em.DEFAULT_CENTER[1] + 0.001)   # north of it
        self.assertLess(ny - y, 0, "north is the site's -y, which the mesh writes as -Z")
        ex, ey = em.lonlat_to_world(meta, em.DEFAULT_CENTER[0] + 0.001, em.DEFAULT_CENTER[1])   # east of it
        self.assertGreater(ex - x, 0)

    def test_default_center_is_the_computed_one(self):
        lon, lat = em.find_center()
        meta = em.load_world()["meta"]
        a, b = em.lonlat_to_world(meta, lon, lat), em.lonlat_to_world(meta, *em.DEFAULT_CENTER)
        if meta["generated"] == "2026-10-03":            # the data docs/bmx-streets/export.md describes
            self.assertLess(math.dist(a, b), 1.5, "--center auto and the default are the same place")
        else:                                            # a data refresh may move the cluster along 5th Avenue
            self.assertLess(math.dist(a, b), 1500, "the default centre is no longer near 5th Avenue's cluster")
        self.assertAlmostEqual(b[0], -3401.9, delta=0.05)
        self.assertAlmostEqual(b[1], 358.3, delta=0.05)

    def test_png_reader_handles_every_filter(self):
        rng = random.Random(5)
        w, h = 7, 10
        rows = [bytes(rng.randrange(256) for _ in range(w * 3)) for _ in range(h)]
        raw, prev = bytearray(), bytes(w * 3)
        for j, row in enumerate(rows):
            f = j % 5                                     # None, Sub, Up, Average, Paeth, and round again
            raw.append(f)
            for i, v in enumerate(row):
                a = row[i - 3] if i >= 3 else 0
                b = prev[i]
                c = prev[i - 3] if i >= 3 else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                paeth = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                raw.append((v - (0, a, b, (a + b) >> 1, paeth)[f]) & 255)
            prev = row

        def chunk(t, body):
            return struct.pack(">I", len(body)) + t + body + struct.pack(">I", zlib.crc32(t + body) & 0xffffffff)
        data = zlib.compress(bytes(raw))
        png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
               + chunk(b"IDAT", data[:20]) + chunk(b"IDAT", data[20:]) + chunk(b"IEND", b""))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "t.png"
            path.write_bytes(png)
            self.assertEqual(em.read_png_rgb(path), (w, h, b"".join(rows)))
            path.write_bytes(b"GIF89a")
            with self.assertRaises(ValueError):
                em.read_png_rgb(path)


if __name__ == "__main__":
    unittest.main()
