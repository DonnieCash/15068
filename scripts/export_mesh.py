#!/usr/bin/env python3
"""Export a slice of the NK15068 map as a Wavefront OBJ + MTL a game engine can import.

    python scripts/export_mesh.py --out build/mesh
    python scripts/export_mesh.py --center -79.76523,40.56576 --radius 400 --out build/mesh
    python scripts/export_mesh.py --out build/mesh --preview-svg top.svg

Reads the data files the site ships (site/data/meta.json, terrain.png, roads.json,
buildings.json, base.json), decoded exactly as site/assets/nkmap.js decodes them (delta +
quantised int lists, terrain elevation in decimetres = R*256 + G). Nothing is fetched.

Conventions (also written at the top of the OBJ and into README.md):
  * metres, Y up, right-handed; +X east, +Y up, +Z south (the site's world y is Z here).
  * origin at the chosen centre, ground height 0 there.
  * triangles are counter-clockwise seen from outside; every face has an outward normal.
  * objects ground / roads / buildings; buildings has groups buildings_walls and buildings_roofs.

Python standard library only. Not imported by build_pages.py (that must stay independent).
"""
import argparse
import json
import math
import re
import struct
import sys
import zlib
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"

# Centre of downtown New Kensington: the middle of the densest cluster of places on 5th Avenue
# (28 places within 100 m, the 900 block). This is find_center() rounded to 5 decimals (about 1 m);
# `--center auto` recomputes it from places.json.
DEFAULT_CENTER = (-79.76523, 40.56576)
DEFAULT_RADIUS = 400.0

# The data carries a rank per road, not a width. Metres by rank
# (0 motorway, 1 trunk/primary, 2 secondary, 3 tertiary, 4 residential/unclassified,
#  5 service/unknown, 6 track, 7 footway/path/steps/cycleway/pedestrian).
ROAD_WIDTH = [14.0, 12.0, 10.0, 8.0, 7.0, 4.5, 3.0, 1.8]
ROAD_MATERIAL = ["road_major"] * 3 + ["road_street"] * 3 + ["road_track", "road_path"]
ROAD_LIFT = 0.03             # metres above the ground for the lowest rank ...
ROAD_LIFT_STEP = 0.005       # ... plus this per rank above it, so crossings never z-fight
BRIDGE_FLANK = 0.25          # beyond a bridge span the deck falls away at this slope (1 in 4)
BRIDGE_MERGE_GAP = 10.0      # bridge footprints closer than this along a road are one span
BRIDGE_MIN_SPAN = 1.0        # shorter overlaps with a bridge footprint are ignored
BUILDING_SKIRT = 0.2         # walls reach this far below the lowest ground under the footprint
BUILDING_MIN_WALL = 1.0      # a roof is at least this far above the highest ground under the footprint
GROUND_CELL = 10.0           # metres; the source terrain is 30 m, resampled bilinearly
ROUND = 4                    # decimals written (0.1 mm)
WELD = 1e-3                  # vertices closer than this (1 mm) become one vertex
MIN_AREA = 1e-5              # m2; smaller triangles are dropped
MIN_ALTITUDE = 1e-4          # m; triangles thinner than this are dropped
EDGE_SEGMENTS = 72           # the radius boundary is an inscribed polygon of this many sides
MAX_GROUND_TRIANGLES = 5_000_000

MATERIALS = {   # name: (Kd rgb)
    "ground": (0.42, 0.52, 0.34),
    "road_major": (0.85, 0.55, 0.28),
    "road_street": (0.30, 0.31, 0.33),
    "road_track": (0.55, 0.45, 0.32),
    "road_path": (0.62, 0.62, 0.58),
    "wall": (0.72, 0.66, 0.58),
    "roof": (0.45, 0.30, 0.28),
}
CREDIT = ("Map data (c) OpenStreetMap contributors (ODbL), Overture Maps Foundation.",
          "Terrain: Terrain Tiles on AWS (Mapzen terrarium; USGS 3DEP / SRTM).")
# object -> its groups, in the order they are written (always all of them, even when empty)
LAYOUT = (("ground", ("ground",)), ("roads", ("roads",)), ("buildings", ("buildings_walls", "buildings_roofs")))


# --------------------------------------------------------------------------- #
# data decoding (mirrors site/assets/nkmap.js)
# --------------------------------------------------------------------------- #
def _read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _write_text(path, text):
    """UTF-8 with Unix line ends on every platform, so the same input gives the same bytes"""
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def dec(arr, q):
    """delta/quantised int list -> [(x, y)] metres"""
    out, x, y = [], 0, 0
    for i in range(0, len(arr) - 1, 2):
        x += arr[i]
        y += arr[i + 1]
        out.append((x / q, y / q))
    return out


def read_png_rgb(path):
    """Minimal 8-bit RGB PNG reader -> (w, h, bytes of w*h*3)."""
    raw = Path(path).read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos, idat, w, h = 8, [], 0, 0
    while pos < len(raw):
        n, = struct.unpack(">I", raw[pos:pos + 4])
        typ = raw[pos + 4:pos + 8]
        body = raw[pos + 8:pos + 8 + n]
        pos += 12 + n
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if (depth, ctype, interlace) != (8, 2, 0):
                raise ValueError("terrain.png must be 8-bit RGB, not interlaced")
        elif typ == b"IDAT":
            idat.append(body)
        elif typ == b"IEND":
            break
    data = zlib.decompress(b"".join(idat))
    bpp, stride = 3, w * 3
    out = bytearray(h * stride)
    prev = bytearray(stride)
    p = 0
    for j in range(h):
        f = data[p]
        line = bytearray(data[p + 1:p + 1 + stride])
        p += 1 + stride
        if f:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                if f == 1:
                    line[i] = (line[i] + a) & 255
                elif f == 2:
                    line[i] = (line[i] + b) & 255
                elif f == 3:
                    line[i] = (line[i] + ((a + b) >> 1)) & 255
                elif f == 4:
                    pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                    pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                    line[i] = (line[i] + pr) & 255
                else:
                    raise ValueError("terrain.png: unknown filter type %d" % f)
        out[j * stride:(j + 1) * stride] = line
        prev = line
    return w, h, bytes(out)


class Terrain:
    """Heightmap in the site's world coordinates; height_at() is nkmap.js heightAt()."""

    def __init__(self, meta, data_dir):
        t = meta["terrain"]
        self.w, self.h, self.cell, self.x0, self.y0 = t["w"], t["h"], t["cell"], t["x0"], t["y0"]
        w, h, px = read_png_rgb(Path(data_dir) / t["file"])
        if (w, h) != (self.w, self.h):
            raise ValueError("terrain.png size differs from meta.json")
        self.d = [(px[i * 3] * 256 + px[i * 3 + 1]) / 10 for i in range(w * h)]

    def extent(self):
        """(x0, y0, x1, y1) of the sampled area, world metres"""
        return self.x0, self.y0, self.x0 + (self.w - 1) * self.cell, self.y0 + (self.h - 1) * self.cell

    def contains(self, x, y):
        x0, y0, x1, y1 = self.extent()
        return x0 <= x <= x1 and y0 <= y <= y1

    def height_at(self, x, y):
        fx, fy = (x - self.x0) / self.cell, (y - self.y0) / self.cell
        i = max(0, min(self.w - 2, math.floor(fx)))
        j = max(0, min(self.h - 2, math.floor(fy)))
        u = min(1.0, max(0.0, fx - i))
        v = min(1.0, max(0.0, fy - j))
        d, w = self.d, self.w
        return (d[j * w + i] * (1 - u) * (1 - v) + d[j * w + i + 1] * u * (1 - v)
                + d[(j + 1) * w + i] * (1 - u) * v + d[(j + 1) * w + i + 1] * u * v)


def load_world(data_dir=DATA):
    data_dir = Path(data_dir)
    meta = _read_json(data_dir / "meta.json")
    base = data_dir / "base.json"
    bridges = _read_json(base).get("bridges", []) if base.is_file() else []
    return {
        "meta": meta,
        "terrain": Terrain(meta, data_dir),
        "roads": _read_json(data_dir / "roads.json"),
        "buildings": _read_json(data_dir / "buildings.json"),
        "bridges": [dec(r, meta["q"]) for r in bridges],     # mapped bridge footprints, world metres
        "data_dir": data_dir,
    }


def lonlat_to_world(meta, lon, lat):
    """same projection as build_data.proj(): x east, y south, metres from the origin"""
    return (lon - meta["origin"][0]) * meta["kx"], (meta["origin"][1] - lat) * meta["ky"]


def world_to_lonlat(meta, x, y):
    return x / meta["kx"] + meta["origin"][0], meta["origin"][1] - y / meta["ky"]


def find_center(data_dir=DATA):
    """Middle of the densest cluster of places on 5th Avenue in New Kensington -> (lon, lat)."""
    places = _read_json(Path(data_dir) / "places.json")
    f = [p for p in places if p.get("t") == "New Kensington"
         and any(s in p.get("a", "") for s in ("5th Ave", "Fifth Ave"))]
    best = max(f, key=lambda a: sum(1 for b in f if math.hypot(a["x"] - b["x"], a["y"] - b["y"]) < 100))
    near = [b for b in f if math.hypot(best["x"] - b["x"], best["y"] - b["y"]) < 100]
    return (sum(b["lon"] for b in near) / len(near), sum(b["lat"] for b in near) / len(near))


# --------------------------------------------------------------------------- #
# 2D geometry: polygon area, triangulation with holes (ear clipping)
# --------------------------------------------------------------------------- #
def signed_area(pts):
    """shoelace; positive when counter-clockwise with x right, y up"""
    s = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return s / 2


def _cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _in_tri(p, a, b, c):
    """p inside or on the border of counter-clockwise triangle abc"""
    return _cross(a, b, p) >= 0 and _cross(b, c, p) >= 0 and _cross(c, a, p) >= 0


def _dedupe(ring):
    """a ring as tuples, without repeated consecutive points or a repeated closing point"""
    out = []
    for p in ring:
        p = (p[0], p[1])
        if not out or p != out[-1]:
            out.append(p)
    while len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def _sector_contains(prv, v, nxt, m):
    """Is the direction v -> m inside the interior angle at v of a counter-clockwise ring
    (... prv, v, nxt ...)? Decides which visit of a repeated vertex a bridge belongs to."""
    if _cross(prv, v, nxt) > 0:                                    # convex corner
        return _cross(v, nxt, m) >= 0 and _cross(prv, v, m) >= 0
    return _cross(v, nxt, m) > 0 or _cross(prv, v, m) > 0          # reflex or straight


def _bridge_holes(pts, ring, holes):
    """Merge each hole into the outer ring through a two-way bridge edge (Eberly's method, with
    earcut's care for repeated vertices). pts: shared point list (appended to). ring: counter-clockwise
    index ring. holes: clockwise point lists. Holes are taken rightmost first, so nothing that is
    still unmerged can stand between a hole and the ring to its right."""
    order = sorted(holes, key=lambda hl: -max(p[0] for p in hl))
    for hole in order:
        base = len(pts)
        pts.extend(hole)
        hi = max(range(len(hole)), key=lambda i: (hole[i][0], -hole[i][1]))
        m = hole[hi]
        n = len(ring)
        target = None
        prefer = None                       # ring position known to be the right visit of `target`
        if any(pts[i] == m for i in ring):
            target = m                      # the hole touches the ring at this very point
        else:
            # nearest point of the ring on a ray from m towards +x. The ring's inside is on the left
            # of its edges, so the edge that faces m runs upwards; the closed interval catches a ray
            # that passes exactly through a vertex.
            best = None
            for k in range(n):
                a, b = pts[ring[k]], pts[ring[(k + 1) % n]]
                if a[1] <= m[1] <= b[1] and a[1] != b[1]:
                    if m[1] == a[1]:
                        x = a[0]
                    elif m[1] == b[1]:
                        x = b[0]
                    else:
                        x = a[0] + (m[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                    if x >= m[0] and (best is None or x < best[0]):
                        best = (x, k)
            if best is None:
                raise ValueError("hole lies outside the outer ring")
            ix, k = best
            a, b = pts[ring[k]], pts[ring[(k + 1) % n]]
            inter = (ix, m[1])
            if inter == a:
                target, prefer = a, k
            elif inter == b:
                target, prefer = b, (k + 1) % n
            else:
                # the edge end further along +x, unless ring vertices lie inside triangle
                # (m, inter, that end): then the one at the smallest angle to the ray (nearest first)
                p, prefer = (a, k) if a[0] > b[0] else (b, (k + 1) % n)
                tri = (m, inter, p) if _cross(m, inter, p) > 0 else (m, p, inter)
                target, bestkey = p, None
                for t in range(n):
                    qq = pts[ring[t]]
                    if qq == m or not _in_tri(qq, *tri):
                        continue
                    dx, dy = qq[0] - m[0], qq[1] - m[1]
                    key = (abs(dy) / dx if dx > 0 else math.inf, dx * dx + dy * dy)
                    if bestkey is None or key < bestkey:
                        target, bestkey = qq, key
                if target != p:
                    prefer = None
        # a vertex that earlier bridges already use appears several times in the ring: take the
        # visit whose inside angle holds the direction to m
        cands = [t for t in range(n) if pts[ring[t]] == target]
        if prefer in cands:
            cands.remove(prefer)
            cands.insert(0, prefer)
        pos = cands[0]
        if len(cands) > 1:
            look = m if target != m else hole[(hi + 1) % len(hole)]
            for t in cands:
                if _sector_contains(pts[ring[t - 1]], target, pts[ring[(t + 1) % n]], look):
                    pos = t
                    break
        loop = [base + (hi + s) % len(hole) for s in range(len(hole))] + [base + hi]
        ring = ring[:pos + 1] + loop + [ring[pos]] + ring[pos + 1:]
    return ring


def _ear_clip(pts, ring):
    """Clip ears off a counter-clockwise index ring (bridged holes make some vertices appear twice)."""
    ring = list(ring)
    tris = []
    i = 0
    while len(ring) > 3:
        n = len(ring)
        found = False
        for step in range(n):
            k = (i + step) % n
            a, b, c = ring[k - 1], ring[k], ring[(k + 1) % n]
            pa, pb, pc = pts[a], pts[b], pts[c]
            if _cross(pa, pb, pc) <= 1e-12:
                continue                                   # reflex or flat: not an ear
            ok = True
            for t in ring:
                if t == a or t == b or t == c:
                    continue
                q = pts[t]
                if q == pa or q == pb or q == pc:
                    continue
                if _in_tri(q, pa, pb, pc):
                    ok = False
                    break
            if ok:
                tris.append((a, b, c))
                del ring[k]
                i = k - 1 if k > 0 else 0
                found = True
                break
        if found:
            continue
        # no ear: drop a zero-area corner (collinear run, spike or repeated point) and go on
        for k in range(n):
            a, b, c = ring[k - 1], ring[k], ring[(k + 1) % n]
            if abs(_cross(pts[a], pts[b], pts[c])) <= 1e-9 or pts[b] == pts[a]:
                del ring[k]
                found = True
                break
        if not found:
            raise ValueError("no ear found: polygon is not simple")
    if len(ring) == 3 and _cross(pts[ring[0]], pts[ring[1]], pts[ring[2]]) > 1e-12:
        tris.append(tuple(ring))
    return tris


def triangulate(outer, holes=()):
    """Ear-clipping triangulation of a simple polygon with optional holes.

    outer / holes are lists of (x, y); orientation does not matter; repeated consecutive points are
    ignored. Returns (points, tris): `points` is the vertex list the indices refer to (outer ring
    made counter-clockwise, then each hole made clockwise) and each triangle is an index triple,
    counter-clockwise (positive area). Raises ValueError when the triangles do not add up to the
    polygon (self-intersecting rings, a hole outside the outer ring, overlapping holes)."""
    pts = _dedupe(outer)
    if len(pts) < 3:
        raise ValueError("polygon needs 3 points")
    if signed_area(pts) < 0:
        pts.reverse()
    want = signed_area(pts)
    ring = list(range(len(pts)))
    hl = []
    for h in holes:
        h = _dedupe(h)
        if len(h) < 3:
            continue
        if signed_area(h) > 0:
            h.reverse()                              # holes run clockwise
        want += signed_area(h)
        hl.append(h)
    if hl:
        ring = _bridge_holes(pts, ring, hl)
    tris = _ear_clip(pts, ring)
    got = sum(signed_area([pts[a], pts[b], pts[c]]) for a, b, c in tris)
    if abs(got - want) > 1e-7 * max(1.0, abs(want)):
        raise ValueError("triangles do not add up to the polygon (rings cross or overlap)")
    return pts, tris


def _properly_cross(a, b, c, d):
    """do segments ab and cd cross at a point inside both"""
    d1, d2 = _cross(c, d, a), _cross(c, d, b)
    d3, d4 = _cross(a, b, c), _cross(a, b, d)
    return ((d1 > 0 > d2) or (d1 < 0 < d2)) and ((d3 > 0 > d4) or (d3 < 0 < d4))


def _crossing(ring):
    """(i, j): ring edges i and j cross each other; None for a simple ring"""
    n = len(ring)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if _properly_cross(a, b, ring[j], ring[(j + 1) % n]):
                return i, j
    return None


def untangle(ring):
    """Undo self-crossings by reversing the loop between two crossing edges (2-opt); a quantised
    footprint sometimes has a tiny bow-tie. Raises ValueError when that does not end."""
    ring = list(ring)
    for _ in range(len(ring) + 1):
        x = _crossing(ring)
        if x is None:
            return ring
        i, j = x
        ring[i + 1:j + 1] = ring[i + 1:j + 1][::-1]
    raise ValueError("self-intersecting footprint")


def _inside(ring, p):
    """even-odd point in polygon"""
    x, y = p
    ins = False
    n = len(ring)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        if (a[1] > y) != (b[1] > y) and x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]):
            ins = not ins
    return ins


# --------------------------------------------------------------------------- #
# convex-polygon clipping
# --------------------------------------------------------------------------- #
def clip_field(poly, vals):
    """The part of convex `poly` where a linear field is >= 0; vals holds the field at each vertex."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        dp, dq = vals[i], vals[(i + 1) % n]
        if dp >= 0 and (not out or out[-1] != p):
            out.append(p)
        if (dp >= 0) != (dq >= 0):
            t = dp / (dp - dq)
            x = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
            if not out or out[-1] != x:            # a cut through a corner would repeat the corner
                out.append(x)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def clip_halfplane(poly, a, b, c):
    """keep the part of convex `poly` with a*x + b*y + c >= 0"""
    return clip_field(poly, [a * p[0] + b * p[1] + c for p in poly])


def clip_convex(poly, clip):
    """Sutherland-Hodgman: `poly` against convex counter-clockwise `clip` (both (x, y) lists)"""
    for i in range(len(clip)):
        p, q = clip[i], clip[(i + 1) % len(clip)]
        a, b = -(q[1] - p[1]), (q[0] - p[0])
        poly = clip_halfplane(poly, a, b, -(a * p[0] + b * p[1]))
        if len(poly) < 3:
            return []
    return poly


def split_at(pieces, f, cuts):
    """split convex pieces along the lines f(p) = c for every c in cuts (f is linear)"""
    EPS = 1e-9
    for c in cuts:
        nxt = []
        for pc in pieces:
            v = [f(p) - c for p in pc]
            if min(v) < -EPS and max(v) > EPS:
                nxt += [x for x in (clip_field(pc, v), clip_field(pc, [-t for t in v])) if len(x) >= 3]
            else:
                nxt.append(pc)
        pieces = nxt
    return pieces


def split_family(pieces, f):
    """split convex pieces along every line f(p) = integer (f is linear)"""
    out = []
    for poly in pieces:
        vals = [f(p) for p in poly]
        out += split_at([poly], f, range(math.floor(min(vals)) + 1, math.ceil(max(vals))))
    return out


# --------------------------------------------------------------------------- #
# ground: a lattice of heights, two triangles per cell (diagonal A-C)
# --------------------------------------------------------------------------- #
def _origin_distance(a, b):
    """distance from the origin to the line through a and b"""
    return abs(a[0] * b[1] - a[1] * b[0]) / math.dist(a, b)


def _radii(boundary):
    """(inner, outer): radius of the largest circle inside / smallest circle around a convex polygon
    that holds the origin"""
    n = len(boundary)
    return (min(_origin_distance(boundary[i], boundary[(i + 1) % n]) for i in range(n)),
            max(math.hypot(*p) for p in boundary))


class Ground:
    """Piecewise-planar ground: the exact surface that gets written. Local metres, x east, z south."""

    def __init__(self, terrain, cx, cy, cell=GROUND_CELL):
        self.t, self.cx, self.cy, self.cell = terrain, cx, cy, cell
        self.cache = {}
        self.h0 = terrain.height_at(cx, cy)

    def lat(self, i, j):
        k = (i, j)
        v = self.cache.get(k)
        if v is None:
            v = self.t.height_at(self.cx + i * self.cell, self.cy + j * self.cell) - self.h0
            self.cache[k] = v
        return v

    def height(self, x, z):
        u, v = x / self.cell, z / self.cell
        i, j = math.floor(u), math.floor(v)
        fu, fv = u - i, v - j
        a, c = self.lat(i, j), self.lat(i + 1, j + 1)
        if fu >= fv:                                   # triangle A, B, C
            b = self.lat(i + 1, j)
            return a + fu * (b - a) + fv * (c - b)
        d = self.lat(i, j + 1)                         # triangle A, C, D
        return a + fv * (d - a) + fu * (c - d)

    def triangles(self, boundary):
        """ground polygons (triangles, or their pieces at the edge) inside the convex boundary:
        [[(x, y, z), ...], ...]"""
        r_in, r_out = _radii(boundary)
        c = self.cell
        n = int(math.ceil(r_out / c)) + 1
        out = []
        for j in range(-n, n):
            z0, z1 = j * c, (j + 1) * c
            for i in range(-n, n):
                x0, x1 = i * c, (i + 1) * c
                if math.hypot(min(max(0.0, x0), x1), min(max(0.0, z0), z1)) >= r_out:
                    continue                           # the whole cell is outside
                whole = math.hypot(max(abs(x0), abs(x1)), max(abs(z0), abs(z1))) <= r_in
                for tri in (((x0, z0), (x1, z1), (x1, z0)), ((x0, z0), (x0, z1), (x1, z1))):
                    poly = list(tri) if whole else clip_convex(list(tri), boundary)
                    if len(poly) >= 3:
                        out.append([(p[0], self.height(*p), p[1]) for p in poly])
        return out

    def split_to_triangles(self, poly):
        """split a convex (x, z) polygon so each piece lies inside one ground triangle"""
        c = self.cell
        pieces = split_family([poly], lambda p: p[0] / c)
        pieces = split_family(pieces, lambda p: p[1] / c)
        return split_family(pieces, lambda p: p[0] / c - p[1] / c)

    def range_under(self, ring):
        """(lowest, highest) ground under a polygon, exact: the surface is planar per triangle, so its
        extremes are at the polygon's corners, at lattice points inside it, or where its edges cross
        the lattice lines and diagonals."""
        c = self.cell
        hs = [self.height(*p) for p in ring]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        for i in range(math.floor(min(xs) / c), math.ceil(max(xs) / c) + 1):
            for j in range(math.floor(min(zs) / c), math.ceil(max(zs) / c) + 1):
                if _inside(ring, (i * c, j * c)):
                    hs.append(self.lat(i, j))
        for k in range(len(ring)):
            p, q = ring[k], ring[(k + 1) % len(ring)]
            for f in (lambda t: t[0] / c, lambda t: t[1] / c, lambda t: (t[0] - t[1]) / c):
                fp, fq = f(p), f(q)
                for v in range(math.floor(min(fp, fq)) + 1, math.ceil(max(fp, fq))):
                    t = (v - fp) / (fq - fp)
                    hs.append(self.height(p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
        return min(hs), max(hs)


# --------------------------------------------------------------------------- #
# mesh container + OBJ writer
# --------------------------------------------------------------------------- #
def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _cross3(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def face_normal(a, b, c):
    """right-hand-rule normal (unnormalised) of triangle abc: counter-clockwise = outward"""
    return _cross3(_sub(b, a), _sub(c, a))


class Mesh:
    """Groups of triangles over a shared vertex pool. Coordinates are rounded to ROUND decimals and
    vertices closer than WELD are merged, so pieces cut by different clips meet without slivers."""

    def __init__(self):
        self.verts = []
        self.index = {}        # rounded coordinate -> vertex
        self.grid = {}         # coarse cell -> vertices, for welding
        self.groups = {}       # (object, group, material) -> [(i, j, k)]
        self.dropped = 0

    def vert(self, p):
        scale = 10 ** ROUND
        key = (round(p[0] * scale), round(p[1] * scale), round(p[2] * scale))
        i = self.index.get(key)
        if i is not None:
            return i
        pos = (key[0] / scale, key[1] / scale, key[2] / scale)
        g = 2 * WELD
        cell = [math.floor(c / g) for c in pos]
        side = [1 if c / g - math.floor(c / g) >= 0.5 else -1 for c in pos]
        best, bestd = None, WELD * WELD
        for dx in (0, side[0]):
            for dy in (0, side[1]):
                for dz in (0, side[2]):
                    for j in self.grid.get((cell[0] + dx, cell[1] + dy, cell[2] + dz), ()):
                        v = self.verts[j]
                        d = (v[0] - pos[0]) ** 2 + (v[1] - pos[1]) ** 2 + (v[2] - pos[2]) ** 2
                        if d <= bestd:
                            best, bestd = j, d
        if best is None:
            best = len(self.verts)
            self.verts.append(pos)
            self.grid.setdefault(tuple(cell), []).append(best)
        self.index[key] = best
        return best

    def tri(self, obj, grp, mat, a, b, c):
        """add one triangle (counter-clockwise from outside); degenerate ones are dropped"""
        ia, ib, ic = self.vert(a), self.vert(b), self.vert(c)
        if ia == ib or ib == ic or ia == ic:
            self.dropped += 1
            return
        va, vb, vc = self.verts[ia], self.verts[ib], self.verts[ic]
        n = face_normal(va, vb, vc)
        twice_area = math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2)
        longest = max(math.dist(va, vb), math.dist(vb, vc), math.dist(vc, va))
        if twice_area < 2 * MIN_AREA or twice_area < MIN_ALTITUDE * longest:
            self.dropped += 1
            return
        self.groups.setdefault((obj, grp, mat), []).append((ia, ib, ic))

    def tri_up(self, obj, grp, mat, a, b, c):
        """a triangle that faces +Y whatever order it came in"""
        if face_normal(a, b, c)[1] < 0:
            b, c = c, b
        self.tri(obj, grp, mat, a, b, c)

    def poly_up(self, obj, grp, mat, poly3):
        """fan a convex polygon of 3D points (all facing +Y)"""
        for i in range(1, len(poly3) - 1):
            self.tri_up(obj, grp, mat, poly3[0], poly3[i], poly3[i + 1])

    def count(self, obj=None, grp=None):
        return sum(len(t) for (o, g, _), t in self.groups.items()
                   if (obj is None or o == obj) and (grp is None or g == grp))

    def used(self):
        return sorted({i for t in self.groups.values() for f in t for i in f})

    def bbox(self):
        vs = [self.verts[i] for i in self.used()]
        return (tuple(min(v[k] for v in vs) for k in range(3)),
                tuple(max(v[k] for v in vs) for k in range(3)))


def write_obj(mesh, out_dir, name, header):
    """Write name.obj, name.mtl; returns (obj_path, mtl_path)."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    obj, mtl = out_dir / (name + ".obj"), out_dir / (name + ".mtl")
    used = mesh.used()
    new = {old: n + 1 for n, old in enumerate(used)}
    normals, nindex = [], {}
    lines = ["# " + h if h else "#" for h in header]
    lines.append("mtllib " + mtl.name)
    fmt = "%%.%df" % ROUND
    lines += ["v " + " ".join(fmt % c for c in mesh.verts[i]) for i in used]
    body = []
    for obj_name, grps in LAYOUT:
        body.append("o " + obj_name)
        for g in grps:
            body.append("g " + g)
            for key in sorted(k for k in mesh.groups if k[0] == obj_name and k[1] == g):
                body.append("usemtl " + key[2])
                for (a, b, c) in mesh.groups[key]:
                    n = face_normal(mesh.verts[a], mesh.verts[b], mesh.verts[c])
                    ln = math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2)
                    nk = tuple(round(k / ln, 3) + 0.0 for k in n)
                    ni = nindex.get(nk)
                    if ni is None:
                        normals.append(nk)
                        ni = nindex[nk] = len(normals)
                    body.append("f %d//%d %d//%d %d//%d" % (new[a], ni, new[b], ni, new[c], ni))
    lines += ["vn %.3f %.3f %.3f" % n for n in normals]
    lines += body
    _write_text(obj, "\n".join(lines) + "\n")
    m = ["# NK15068 materials (flat colours; no textures yet)"]
    for nme, (r, g, b) in MATERIALS.items():
        m += ["newmtl " + nme, "Kd %.3f %.3f %.3f" % (r, g, b), "Ka 0 0 0", "Ks 0 0 0", "d 1", "illum 1", ""]
    _write_text(mtl, "\n".join(m))
    return obj, mtl


# --------------------------------------------------------------------------- #
# the export: ground
# --------------------------------------------------------------------------- #
def boundary_polygon(radius):
    """inscribed regular polygon, counter-clockwise, every vertex inside the radius"""
    r = radius - 0.001
    return [(r * math.cos(2 * math.pi * k / EDGE_SEGMENTS), r * math.sin(2 * math.pi * k / EDGE_SEGMENTS))
            for k in range(EDGE_SEGMENTS)]


def build_ground(mesh, ground, boundary):
    for poly in ground.triangles(boundary):
        mesh.poly_up("ground", "ground", "ground", poly)


# --------------------------------------------------------------------------- #
# the export: roads and bridge decks
# --------------------------------------------------------------------------- #
def _segment_hits(p, q, radius):
    """does segment pq come within `radius` of the origin"""
    dx, dy = q[0] - p[0], q[1] - p[1]
    L = dx * dx + dy * dy
    t = 0.0 if L == 0 else max(0.0, min(1.0, -(p[0] * dx + p[1] * dy) / L))
    return math.hypot(p[0] + t * dx, p[1] + t * dy) <= radius


def _disc(c, r, n=8):
    rr = r / math.cos(math.pi / n)              # circumscribed: covers the whole disc
    return [(c[0] + rr * math.cos(2 * math.pi * k / n), c[1] + rr * math.sin(2 * math.pi * k / n)) for k in range(n)]


def road_ribbons(pts, hw):
    """Convex polygons that cover a polyline of half-width hw: a rectangle per segment and an octagon
    at every vertex (so bends and junctions have no wedge gaps). Each comes with its along-road
    frame (origin, unit direction, s at the origin): s(p) = s0 + (p - origin) . direction is the
    distance along the road, which is what a bridge deck's height depends on."""
    out, dirs, cum = [], [], [0.0]
    for i in range(len(pts) - 1):
        L = math.dist(pts[i], pts[i + 1])
        cum.append(cum[-1] + L)
        dirs.append(((pts[i + 1][0] - pts[i][0]) / L, (pts[i + 1][1] - pts[i][1]) / L) if L > 1e-6 else None)
    for i, d in enumerate(dirs):
        if d is None:
            continue
        p, q = pts[i], pts[i + 1]
        nx, ny = -d[1] * hw, d[0] * hw
        out.append(([(p[0] + nx, p[1] + ny), (q[0] + nx, q[1] + ny), (q[0] - nx, q[1] - ny),
                     (p[0] - nx, p[1] - ny)], (p, d, cum[i])))
    if not any(dirs):
        return out
    for i, p in enumerate(pts):
        before = next((dirs[k] for k in range(i - 1, -1, -1) if dirs[k]), None)
        after = next((dirs[k] for k in range(i, len(dirs)) if dirs[k]), None)
        a, b = before or after, after or before
        bx, by = a[0] + b[0], a[1] + b[1]
        L = math.hypot(bx, by)
        out.append((_disc(p, hw), (p, (bx / L, by / L) if L > 1e-6 else (0.0, 0.0), cum[i])))
    return out


class Deck:
    """Deck height (over the export's ground datum, before the road's lift) along one road.

    spans: [(s_a, h_a, s_b, h_b)] or [(s_a, h_a, s_b, h_b, open_a, open_b)]: straight spans, by
    distance along the road. Past a span's end the deck falls away at BRIDGE_FLANK, so where the
    ground is lower to one side of the road the ribbon comes down on a short ramp, not a step.
    An open end is a joint with the next piece of the same bridge: there the span's own line carries
    on. The road surface is max(deck, ground)."""

    def __init__(self, spans):
        spans = sorted(tuple(s) + (False, False) if len(s) == 4 else tuple(s) for s in spans)
        self.spans = [s[:4] for s in spans]
        F = BRIDGE_FLANK
        pieces = []                                   # [from, to, a, b]: height = a + b * s
        for i, (sa, ha, sb, hb, open_a, open_b) in enumerate(spans):
            b = (hb - ha) / (sb - sa)
            lo = sa
            if i == 0:
                if open_a:
                    lo = -math.inf
                else:
                    pieces.append([-math.inf, sa, ha - F * sa, F])
            pieces.append([lo, sb, ha - b * sa, b])
            if i + 1 < len(spans):
                na, nh = spans[i + 1][0], spans[i + 1][1]
                mid = min(max((hb - nh + F * (sb + na)) / (2 * F), sb), na)
                if mid > sb:
                    pieces.append([sb, mid, hb + F * sb, -F])
                if mid < na:
                    pieces.append([mid, na, nh - F * na, F])
            elif open_b:
                pieces[-1][1] = math.inf
            else:
                pieces.append([sb, math.inf, hb + F * sb, -F])
        self.pieces = pieces
        self.knots = [p[0] for p in pieces[1:]]

    def line(self, s):
        """(a, b) of the straight piece that holds s: height = a + b * s"""
        for _lo, hi, a, b in self.pieces:
            if s <= hi:
                return a, b
        return self.pieces[-1][2], self.pieces[-1][3]

    def height(self, s):
        a, b = self.line(s)
        return a + b * s


def _ring_crossings(p, q, ring):
    """parameters t in [0, 1] where segment p -> q meets the ring's edges"""
    ts = []
    d1 = (q[0] - p[0], q[1] - p[1])
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        d2 = (b[0] - a[0], b[1] - a[1])
        den = d1[0] * d2[1] - d1[1] * d2[0]
        if abs(den) < 1e-12:
            continue
        t = ((a[0] - p[0]) * d2[1] - (a[1] - p[1]) * d2[0]) / den
        u = ((a[0] - p[0]) * d1[1] - (a[1] - p[1]) * d1[0]) / den
        if 0 <= t <= 1 and 0 <= u <= 1:
            ts.append(t)
    return ts


def inside_intervals(pts, polys):
    """([[s_from, s_to], ...], length): the stretches of a polyline, by distance along it, that run
    inside any of the polygons. polys: [(ring, (x0, y0, x1, y1))]."""
    out, s = [], 0.0
    for i in range(len(pts) - 1):
        p, q = pts[i], pts[i + 1]
        L = math.dist(p, q)
        if L == 0:
            continue
        near = [ring for ring, bb in polys
                if min(p[0], q[0]) <= bb[2] and max(p[0], q[0]) >= bb[0]
                and min(p[1], q[1]) <= bb[3] and max(p[1], q[1]) >= bb[1]]
        if near:
            ts = {0.0, 1.0}
            for ring in near:
                ts.update(_ring_crossings(p, q, ring))
            ts = sorted(ts)
            for a, b in zip(ts, ts[1:]):
                if b - a < 1e-9:
                    continue
                t = (a + b) / 2
                mid = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
                if any(_inside(ring, mid) for ring in near):
                    if out and abs(out[-1][1] - (s + a * L)) < 1e-6:
                        out[-1][1] = s + b * L
                    else:
                        out.append([s + a * L, s + b * L])
        s += L
    return out, s


def bridge_decks(roads, polygons, ground):
    """{road index: Deck} for the bridge-flagged roads that run over a mapped bridge footprint.

    The data's bridge flag covers a whole road segment, often hundreds of metres with a short bridge
    somewhere in it, so the flag alone does not say where the deck is. A flagged road therefore
    rides a deck only while it is inside a bridge footprint (base.json "bridges"); everywhere else
    it follows the ground like any road.

    A span is straight between its two ends. An end where the road enters or leaves the footprint is
    at ground level. An end that is the road's own end inside the footprint is at ground level if a
    road that is not on a deck meets it there; otherwise it is a joint between deck pieces and takes
    the height that makes the pieces through it straight (weighted by 1/length), so a bridge mapped
    as several roads does not dip at each joint.

    roads: [(rank, bridge_flag, [(x, z), ...])]; polygons: [[(x, z), ...]]; all local metres."""
    polys = []
    for ring in polygons:
        if len(ring) >= 3:
            xs, zs = [p[0] for p in ring], [p[1] for p in ring]
            polys.append((ring, (min(xs), min(zs), max(xs), max(zs))))
    if not polys:
        return {}
    spans, lengths = {}, {}
    for j, (_rank, flag, pts) in enumerate(roads):
        if not flag or len(pts) < 2:
            continue
        iv, total = inside_intervals(pts, polys)
        merged = []
        for a, b in iv:
            if merged and a - merged[-1][1] <= BRIDGE_MERGE_GAP:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        merged = [m for m in merged if m[1] - m[0] >= BRIDGE_MIN_SPAN]
        if merged:
            spans[j], lengths[j] = merged, total
    if not spans:
        return {}

    def at_start(s):
        return s <= 1e-6

    def at_end(j, s):
        return s >= lengths[j] - 1e-6

    def point_at(pts, s):
        for i in range(len(pts) - 1):
            L = math.dist(pts[i], pts[i + 1])
            if s <= L or i == len(pts) - 2:
                t = 0.0 if L == 0 else min(1.0, max(0.0, s / L))
                return (pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1]))
            s -= L
        return pts[-1]

    # joints: road ends that lie inside a footprint
    joints = set()
    for j, iv in spans.items():
        pts = roads[j][2]
        for a, b in iv:
            if at_start(a):
                joints.add(pts[0])
            if at_end(j, b):
                joints.add(pts[-1])
    # a joint is held at ground level when any road passes it without being on a deck there
    held = set()
    for j, (_rank, _flag, pts) in enumerate(roads):
        s = 0.0
        for v, p in enumerate(pts):
            if v:
                s += math.dist(pts[v - 1], p)
            if p in joints and p not in held:
                if not any(a - 1e-6 <= s <= b + 1e-6 for a, b in spans.get(j, ())):
                    held.add(p)
    # spans as edges between anchors: a fixed height, or a free joint
    edges = []                                # (road, s_a, s_b, anchor_a, anchor_b)
    links = defaultdict(list)                 # free joint -> [(other anchor, weight)]
    for j, iv in spans.items():
        pts = roads[j][2]
        for a, b in iv:
            ends = []
            for s, is_end, node in ((a, at_start(a), pts[0]), (b, at_end(j, b), pts[-1])):
                if is_end and node not in held:
                    ends.append(("joint", node))
                else:
                    ends.append(("fixed", ground.height(*point_at(pts, s))))
            edges.append((j, a, b, ends[0], ends[1]))
            w = 1.0 / (b - a)
            for me, other in ((ends[0], ends[1]), (ends[1], ends[0])):
                if me[0] == "joint":
                    links[me[1]].append((other, w))
    # joints with no fixed anchor anywhere in their group stay at ground level
    h = {node: ground.height(*node) for node in links}
    anchored, frontier = set(), [n for n in links if any(o[0] == "fixed" for o, _ in links[n])]
    while frontier:
        node = frontier.pop()
        if node in anchored:
            continue
        anchored.add(node)
        frontier += [o[1] for o, _ in links[node] if o[0] == "joint" and o[1] not in anchored]
    order = sorted(anchored)
    for _ in range(2000):
        change = 0.0
        for node in order:
            num = sum(w * (o[1] if o[0] == "fixed" else h[o[1]]) for o, w in links[node])
            den = sum(w for _, w in links[node])
            change = max(change, abs(num / den - h[node]))
            h[node] = num / den
        if change < 1e-5:
            break
    out = defaultdict(list)
    for j, a, b, ea, eb in edges:
        out[j].append((a, ea[1] if ea[0] == "fixed" else h[ea[1]], b, eb[1] if eb[0] == "fixed" else h[eb[1]],
                       ea[0] == "joint", eb[0] == "joint"))
    return {j: Deck(sp) for j, sp in out.items()}


def local_roads(roads_json, q, cx, cy):
    """roads.json -> [(rank, bridge_flag, [(x, z), ...])] in local metres"""
    return [(rank, bool(brg), [(x - cx, y - cy) for x, y in dec(coded, q)])
            for rank, _ni, brg, coded in roads_json["r"]]


def build_roads(mesh, ground, boundary, roads, decks=None):
    """Each road polyline becomes flat ribbons (road_ribbons). Every ribbon polygon is clipped to the
    boundary and split along the ground's triangle edges, so each piece lies in one ground plane and
    sits exactly `lift` above it. Where a road has a bridge deck its surface is max(deck, ground):
    pieces are also cut where the deck's slope changes and where deck and ground meet, so the result
    is planar piece by piece and never under the ground.

    roads: [(rank, bridge_flag, [(x, z), ...])] local metres. decks: {road index: Deck}.
    Returns (roads drawn, roads with a deck in view)."""
    r_in, r_out = _radii(boundary)
    count = decked = 0
    for idx, (rank, _flag, pts) in enumerate(roads):
        if len(pts) < 2:
            continue
        hw = ROAD_WIDTH[rank] / 2
        if not any(_segment_hits(pts[i], pts[i + 1], r_out + 1.1 * hw) for i in range(len(pts) - 1)):
            continue
        count += 1
        lift = ROAD_LIFT + ROAD_LIFT_STEP * (7 - rank)
        mat = ROAD_MATERIAL[rank]
        deck = decks.get(idx) if decks else None
        on_deck = False

        def drape(piece):
            mesh.poly_up("roads", "roads", mat, [(p[0], ground.height(p[0], p[1]) + lift, p[1]) for p in piece])

        for poly, (o, d, s0) in road_ribbons(pts, hw):
            if any(math.hypot(*p) > r_in for p in poly):
                poly = clip_convex(poly, boundary)
                if len(poly) < 3:
                    continue
            if deck is None:
                for piece in ground.split_to_triangles(poly):
                    drape(piece)
                continue

            def along(p, o=o, d=d, s0=s0):
                return s0 + (p[0] - o[0]) * d[0] + (p[1] - o[1]) * d[1]

            for part in (split_at([poly], along, deck.knots) if d != (0.0, 0.0) else [poly]):
                for piece in ground.split_to_triangles(part):
                    ss = [along(p) for p in piece]
                    a, b = deck.line(sum(ss) / len(ss))
                    over = [a + b * s - ground.height(*p) for s, p in zip(ss, piece)]
                    if max(over) <= 1e-6:
                        drape(piece)
                        continue
                    if min(over) < -1e-6:              # the deck meets the ground inside this piece
                        low = clip_field(piece, [-v for v in over])
                        if len(low) >= 3:
                            drape(low)
                        piece = clip_field(piece, over)
                        if len(piece) < 3:
                            continue
                    on_deck = True
                    mesh.poly_up("roads", "roads", mat,
                                 [(p[0], max(a + b * along(p), ground.height(*p)) + lift, p[1]) for p in piece])
        decked += on_deck
    return count, decked


# --------------------------------------------------------------------------- #
# the export: buildings
# --------------------------------------------------------------------------- #
def _clean_ring(ring):
    """drop points closer than 1 cm to the one before, and a repeated closing point"""
    out = []
    for p in ring:
        if not out or math.dist(p, out[-1]) > 0.01:
            out.append((p[0], p[1]))
    while len(out) > 1 and math.dist(out[0], out[-1]) <= 0.01:
        out.pop()
    return out


def add_building(mesh, ring, height, ground):
    """Extrude a footprint. The data's height runs from the building's lowest point, so the flat roof
    is at (lowest ground under the footprint + height), but never less than BUILDING_MIN_WALL above
    the highest ground under it; walls go down to (lowest ground - skirt).
    Raises ValueError when the footprint cannot be used."""
    ring = _clean_ring(ring)
    if len(ring) < 3 or abs(signed_area(ring)) < 1.0:
        raise ValueError("degenerate footprint")
    ring = untangle(ring)
    if abs(signed_area(ring)) < 1.0:
        raise ValueError("degenerate footprint")
    pts, tris = triangulate(ring)
    low, high = ground.range_under(ring)
    top = max(low + height, high + BUILDING_MIN_WALL)
    bot = low - BUILDING_SKIRT
    for a, b, c in tris:
        mesh.tri_up("buildings", "buildings_roofs", "roof",
                    (pts[a][0], top, pts[a][1]), (pts[b][0], top, pts[b][1]), (pts[c][0], top, pts[c][1]))
    r = ring if signed_area(ring) > 0 else ring[::-1]
    for k in range(len(r)):
        p, q = r[k], r[(k + 1) % len(r)]
        pb, qb, qt, pt = (p[0], bot, p[1]), (q[0], bot, q[1]), (q[0], top, q[1]), (p[0], top, p[1])
        # r has positive shoelace area in (x, z): outward is to the right of p -> q
        mesh.tri("buildings", "buildings_walls", "wall", pb, qt, qb)
        mesh.tri("buildings", "buildings_walls", "wall", pb, pt, qt)


def _inside_convex(boundary, p, margin):
    """is p at least `margin` inside every edge of a convex counter-clockwise polygon"""
    n = len(boundary)
    return all(_cross(boundary[k], boundary[(k + 1) % n], p) >= margin * math.dist(boundary[k], boundary[(k + 1) % n])
               for k in range(n))


def build_buildings(mesh, ground, boundary, bld, q, cx, cy):
    """Buildings wholly inside the boundary (1 cm clear of it); returns (kept, skipped_unusable,
    cut_by_edge): a footprint with corners on both sides of the boundary is left out and counted."""
    r_in, r_out = _radii(boundary)
    kept = bad = cut = 0
    for coded, h in zip(bld["p"], bld["h"]):
        ring = [(x - cx, y - cy) for x, y in dec(coded, q)]
        if not ring:
            continue
        dist = [math.hypot(*p) for p in ring]
        if min(dist) >= r_out:
            continue
        inside = [d <= r_in - 0.01 or _inside_convex(boundary, p, 0.01) for d, p in zip(dist, ring)]
        if not all(inside):
            cut += any(inside)
            continue
        try:
            add_building(mesh, ring, float(h), ground)
            kept += 1
        except ValueError:
            bad += 1
    return kept, bad, cut


# --------------------------------------------------------------------------- #
def export(center, radius, out_dir, data_dir=DATA, name="nk15068", ground_cell=GROUND_CELL, world=None):
    """Build the mesh and write OBJ, MTL and README. Returns a result dict (for the summary and tests).
    Raises ValueError for a centre outside the data or arguments that make no mesh."""
    if not (math.isfinite(radius) and radius >= 1.0):
        raise ValueError("radius must be a number of metres, 1 or more")
    if not (math.isfinite(ground_cell) and ground_cell >= 0.5):
        raise ValueError("ground cell must be a number of metres, 0.5 or more")
    if 2 * math.pi * (radius / ground_cell) ** 2 > MAX_GROUND_TRIANGLES:
        raise ValueError("that radius and ground cell make over %d ground triangles; use a larger --ground-cell"
                         % MAX_GROUND_TRIANGLES)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", name):
        raise ValueError("name must be letters, digits, '_', '-' or '.', starting with a letter or digit")
    if not all(math.isfinite(c) for c in center):
        raise ValueError("centre must be two numbers: longitude, latitude")
    W = world or load_world(data_dir)
    meta, T = W["meta"], W["terrain"]
    cx, cy = lonlat_to_world(meta, *center)
    x0, y0, x1, y1 = T.extent()
    if not T.contains(cx, cy):
        (lon0, lat1), (lon1, lat0) = world_to_lonlat(meta, x0, y0), world_to_lonlat(meta, x1, y1)
        raise ValueError("centre %.5f,%.5f is outside the data (longitude %.4f to %.4f, latitude %.4f to %.4f)"
                         % (center[0], center[1], lon0, lon1, lat0, lat1))
    warnings = []
    if cx - radius < x0 or cx + radius > x1 or cy - radius < y0 or cy + radius > y1:
        warnings.append("the radius reaches past the edge of the data: beyond it the ground repeats the edge "
                        "heights and there are no roads or buildings")
    ground = Ground(T, cx, cy, ground_cell)
    boundary = boundary_polygon(radius)
    mesh = Mesh()
    build_ground(mesh, ground, boundary)
    roads = local_roads(W["roads"], meta["q"], cx, cy)
    decks = bridge_decks(roads, [[(x - cx, y - cy) for x, y in ring] for ring in W.get("bridges", [])], ground)
    n_roads, n_decks = build_roads(mesh, ground, boundary, roads, decks)
    kept, bad, cut = build_buildings(mesh, ground, boundary, W["buildings"], meta["q"], cx, cy)
    header = [
        "NK15068 mesh export - ZIP 15068 (New Kensington, Arnold, Lower Burrell, PA) - scripts/export_mesh.py",
        CREDIT[0], CREDIT[1] + " See README.md.",
        "Centre lon,lat = %.5f,%.5f (world x=%.1f y=%.1f m); radius %.0f m" % (center[0], center[1], cx, cy, radius),
        "Units: metres. Up axis: +Y. Right-handed. +X = east, +Z = south (-Z = north).",
        "Origin: the centre point, ground height 0 there (real elevation %.1f m above sea level)." % ground.h0,
        "Faces: counter-clockwise seen from outside, so right-hand-rule normals point outward; vn is written.",
        "Objects: ground (terrain, %g m grid), roads (flat ribbons), buildings (groups buildings_walls, buildings_roofs)."
        % ground_cell,
        "Roads lie %.3f-%.3f m above the ground (bridge decks higher); widths come from road class, the data has none."
        % (ROAD_LIFT, ROAD_LIFT + 7 * ROAD_LIFT_STEP),
        "Unity: import with Scale Factor 1 and Convert Units off. Unity is left-handed and is reported to",
        "  negate X on OBJ import: the map then looks right (not mirrored) with east = -X and north = -Z.",
        "  Not verified here: check a landmark on first import (README.md says how).",
    ]
    obj, mtl = write_obj(mesh, out_dir, name, header)
    _write_text(Path(out_dir) / "README.md", readme_text(name, center, radius, ground_cell, ground.h0))
    lo, hi = mesh.bbox()
    return {
        "obj": obj, "mtl": mtl, "mesh": mesh, "ground": ground, "center": center, "radius": radius,
        "world_center": (cx, cy), "roads": n_roads, "decks": n_decks, "buildings": kept,
        "buildings_unusable": bad, "buildings_cut": cut, "warnings": warnings, "tris": {
            "ground": mesh.count("ground"), "roads": mesh.count("roads"),
            "buildings_walls": mesh.count(grp="buildings_walls"), "buildings_roofs": mesh.count(grp="buildings_roofs")},
        "bbox": (lo, hi), "bytes": obj.stat().st_size, "dropped": mesh.dropped,
    }


def readme_text(name, center, radius, cell, h0):
    return f"""# NK15068 mesh export

`{name}.obj` + `{name}.mtl`: part of ZIP 15068 (New Kensington, Arnold, Lower Burrell, PA), drawn from the same
open data as nk15068.com. Generated by `scripts/export_mesh.py`; not committed.

Centre (lon, lat): {center[0]:.5f}, {center[1]:.5f} - radius {radius:.0f} m.

## Conventions

- Units: metres. Up: +Y. Right-handed. +X east, -Z north (+Z south).
- Origin: the centre point; ground height is 0 there (it is {h0:.1f} m above sea level in the data).
- Triangles are counter-clockwise seen from outside; `vn` normals point outward (up for ground, roads, roofs).
- Objects: `ground`, `roads`, `buildings`; `buildings` has groups `buildings_walls` and `buildings_roofs`.
- Materials (flat colours, no textures): ground, road_major, road_street, road_track, road_path, wall, roof.
- Ground: {cell:g} m grid resampled from the 30 m source heights. Roads are ribbons 3-6.5 cm above it,
  widths by road class (the data has none). Buildings are footprints with flat roofs at the data's height
  above the lowest ground under them.
- Bridges: a road flagged as a bridge rides a straight deck only where a bridge footprint is mapped;
  elsewhere it follows the ground.

## Unity

Import the OBJ with Scale Factor 1 and Convert Units off (1 unit = 1 m). Unity is left-handed and is reported to
negate X when it imports an OBJ: the map then looks right (not mirrored), with east on -X and north on -Z, that is
turned 180 degrees about Y from "east = +X, north = +Z"; set the object's Y rotation to 180 if you want that.
This has not been tried in Unity. Check on the first import: in this file east is +X and north is -Z, and seen
from above with north up the mesh must match a street map, not its mirror image. (In the default downtown export
the bridge approach, the only place where a road leaves the ground, is at the west edge.)

Other tools: Blender's OBJ import defaults (Forward -Z, Up Y) take the file as it is. An engine that is Z-up
needs the usual Y-up to Z-up rotation on import.

## Credit

Show this credit wherever the mesh is published or shipped:

    Map data © OpenStreetMap contributors, Overture Maps Foundation. Terrain: Terrain Tiles on AWS (USGS 3DEP / SRTM).

The OpenStreetMap-derived layers are under the Open Database License (ODbL).
"""


# --------------------------------------------------------------------------- #
# preview
# --------------------------------------------------------------------------- #
def preview_svg(result, path, px_per_m=2.0):
    """Orthographic top view drawn from the mesh in memory: shaded ground, roads by class, roofs."""
    mesh, R = result["mesh"], result["radius"]
    size = int(2 * R * px_per_m) + 40
    ox = oy = size / 2

    def pt(v):
        return "%.1f %.1f" % (ox + v[0] * px_per_m, oy + v[2] * px_per_m)

    def paths(keyf):
        buckets = {}
        for (o, g, m), tris in mesh.groups.items():
            for f in tris:
                v = [mesh.verts[i] for i in f]
                k = keyf(o, g, m, v)
                if k is not None:
                    buckets.setdefault(k, []).append("M" + "L".join(pt(p) for p in v) + "Z")
        return buckets

    def ground_shade(o, g, m, v):
        if o != "ground":
            return None
        n = face_normal(*v)
        ln = math.sqrt(sum(c * c for c in n)) or 1
        lit = (-n[0] * 0.5 + n[2] * -0.6 + n[1] * 0.62 * 1) / ln       # light from the north-west
        return max(0, min(15, int(lit * 10 + 4)))

    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" '
           'font-family="sans-serif">' % (size, size, size // 2, size // 2),
           '<rect width="100%" height="100%" fill="#f4f1ea"/>']
    for k, d in sorted(paths(ground_shade).items()):
        c = 150 + k * 6
        col = "rgb(%d,%d,%d)" % (c - 20, c, c - 30)
        out.append('<path fill="%s" stroke="%s" stroke-width="0.3" d="%s"/>' % (col, col, "".join(d)))
    colors = {"road_path": "#8d8a80", "road_track": "#a58a62", "road_street": "#5b5f66", "road_major": "#e08f3c"}
    for m in ("road_path", "road_track", "road_street", "road_major"):
        d = paths(lambda o, g, mm, v, m=m: 0 if mm == m else None).get(0)
        if d:
            out.append('<path fill="%s" stroke="%s" stroke-width="0.4" d="%s"/>' % (colors[m], colors[m], "".join(d)))
    d = paths(lambda o, g, m, v: 0 if g == "buildings_roofs" else None).get(0)
    if d:
        out.append('<path fill="#b9877d" stroke="#b9877d" stroke-width="0.3" d="%s"/>' % "".join(d))
    # boundary, scale bar and key
    out.append('<circle cx="%.1f" cy="%.1f" r="%.1f" fill="none" stroke="#333" stroke-width="1.5" '
               'stroke-dasharray="6 4"/>' % (ox, oy, R * px_per_m))
    out.append('<g font-size="14" fill="#222"><text x="14" y="26" font-size="18" font-weight="bold">'
               'NK15068 mesh export, top view (N up, radius %.0f m)</text>' % R)
    out.append('<rect x="14" y="%d" width="%.0f" height="5" fill="#222"/><text x="14" y="%d">100 m</text>'
               % (size - 34, 100 * px_per_m, size - 40))
    out.append('<text x="%d" y="%d" text-anchor="end">ground shaded; roads orange/grey; roofs rose</text></g>'
               % (size - 14, size - 14))
    out.append("</svg>")
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    _write_text(path, "\n".join(out))


# --------------------------------------------------------------------------- #
def parse_center(s):
    if s.strip() == "auto":
        return "auto"                 # found from places.json in --data, once that is known
    try:
        lon, lat = (float(v) for v in s.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError("takes LON,LAT (for example -79.76523,40.56576) or 'auto'")
    return lon, lat


def summary(r):
    lo, hi = r["bbox"]
    t = r["tris"]
    lines = [
        "centre lon,lat   %.5f,%.5f   radius %.0f m" % (r["center"][0], r["center"][1], r["radius"]),
        "objects          ground 1 | roads %d polylines (%d on a bridge deck) | buildings %d "
        "(%d unusable footprints skipped, %d cut by the edge left out)"
        % (r["roads"], r["decks"], r["buildings"], r["buildings_unusable"], r["buildings_cut"]),
        "triangles        ground %d | roads %d | building walls %d | building roofs %d | total %d"
        % (t["ground"], t["roads"], t["buildings_walls"], t["buildings_roofs"], sum(t.values())),
        "vertices         %d (shared; rounded to %d decimals, welded within %g mm); %d degenerate triangles dropped"
        % (len(r["mesh"].used()), ROUND, WELD * 1000, r["dropped"]),
        "bounding box     x %.1f..%.1f | y %.2f..%.2f | z %.1f..%.1f  (metres)"
        % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]),
        "file             %s  %.2f MB" % (r["obj"], r["bytes"] / 1e6),
    ]
    lines += ["warning          " + w for w in r["warnings"]]
    return "\n".join(lines)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    # "--center -79.76,40.56": argparse would read the negative longitude as an option; join the two
    for i, a in enumerate(argv[:-1]):
        if a == "--center":
            argv[i:i + 2] = ["--center=" + argv[i + 1]]
            break
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--center", type=parse_center, default=DEFAULT_CENTER, metavar="LON,LAT",
                    help="centre, or 'auto' to find the densest 5th Avenue cluster again (default %.5f,%.5f)"
                    % DEFAULT_CENTER)
    ap.add_argument("--radius", type=float, default=DEFAULT_RADIUS, help="metres (default 400)")
    ap.add_argument("--out", required=True, help="output folder (created)")
    ap.add_argument("--data", default=str(DATA), help="folder holding meta.json, roads.json, ... (default site/data)")
    ap.add_argument("--ground-cell", type=float, default=GROUND_CELL, help="ground grid size in metres (default 10)")
    ap.add_argument("--name", default="nk15068", help="file name stem (default nk15068)")
    ap.add_argument("--preview-svg", help="also draw an orthographic top view to this SVG path")
    a = ap.parse_args(argv)
    try:
        if a.center == "auto":
            if not (Path(a.data) / "places.json").is_file():
                raise ValueError("--center auto needs places.json in " + str(a.data))
            a.center = find_center(a.data)
        r = export(a.center, a.radius, a.out, a.data, a.name, a.ground_cell)
    except ValueError as e:
        ap.error(str(e))
    print(summary(r))
    if a.preview_svg:
        preview_svg(r, a.preview_svg)
        print("preview          %s" % a.preview_svg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
