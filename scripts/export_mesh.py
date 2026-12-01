#!/usr/bin/env python3
"""Export a slice of the NK15068 map as a Wavefront OBJ + MTL a game engine can import.

    python scripts/export_mesh.py --out build/mesh
    python scripts/export_mesh.py --center -79.7651,40.5658 --radius 400 --out build/mesh
    python scripts/export_mesh.py --out build/mesh --preview-svg top.svg

Reads the data files the site ships (site/data/meta.json, terrain.png, roads.json,
buildings.json), decoded exactly as site/assets/nkmap.js decodes them (delta + quantised
int lists, terrain elevation in decimetres = R*256 + G). Nothing is fetched.

Conventions (also written at the top of the OBJ and into README.md):
  * metres, Y up, right-handed; +X east, +Y up, +Z south (the site's world y is Z here).
  * origin at the chosen centre, ground height 0 at the centre.
  * triangles are counter-clockwise seen from outside; every face has an outward normal.
  * groups: ground / roads / buildings_walls / buildings_roofs (objects: ground, roads, buildings).

Python standard library only. Not imported by build_pages.py (that must stay independent).
"""
import argparse
import json
import math
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"

# Centre of downtown New Kensington: the densest cluster of places on 5th Avenue
# (28 places within 100 m, the 900 block). `--center auto` recomputes it from places.json.
DEFAULT_CENTER = (-79.7651, 40.5658)
DEFAULT_RADIUS = 400.0

# The data carries a rank per road, not a width. Metres by rank
# (0 motorway, 1 trunk/primary, 2 secondary, 3 tertiary, 4 residential, 5 service, 6 track, 7 path).
ROAD_WIDTH = [14.0, 12.0, 10.0, 8.0, 7.0, 4.5, 3.0, 1.8]
ROAD_MATERIAL = ["road_major"] * 3 + ["road_street"] * 3 + ["road_track", "road_path"]
ROAD_LIFT = 0.03             # metres above the ground for the lowest rank ...
ROAD_LIFT_STEP = 0.005       # ... plus this per rank above it, so crossings never z-fight
BUILDING_SKIRT = 0.2         # walls reach this far below the lowest ground under the footprint
GROUND_CELL = 10.0           # metres; the source terrain is 30 m, resampled bilinearly
ROUND = 4                    # decimals written (0.1 mm)
MIN_AREA = 1e-5              # m2; smaller triangles are dropped
EDGE_SEGMENTS = 72           # the radius boundary is an inscribed polygon of this many sides

MATERIALS = {   # name: (Kd rgb)
    "ground": (0.42, 0.52, 0.34),
    "road_major": (0.85, 0.55, 0.28),
    "road_street": (0.30, 0.31, 0.33),
    "road_track": (0.55, 0.45, 0.32),
    "road_path": (0.62, 0.62, 0.58),
    "wall": (0.72, 0.66, 0.58),
    "roof": (0.45, 0.30, 0.28),
}


# --------------------------------------------------------------------------- #
# data decoding (mirrors site/assets/nkmap.js)
# --------------------------------------------------------------------------- #
def dec(arr, q):
    """delta/quantised int list -> [(x, y)] metres"""
    out, x, y = [], 0, 0
    for i in range(0, len(arr), 2):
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
    meta = json.loads((data_dir / "meta.json").read_text())
    return {
        "meta": meta,
        "terrain": Terrain(meta, data_dir),
        "roads": json.loads((data_dir / "roads.json").read_text()),
        "buildings": json.loads((data_dir / "buildings.json").read_text()),
        "data_dir": data_dir,
    }


def lonlat_to_world(meta, lon, lat):
    """same projection as build_data.proj(): x east, y south, metres from the origin"""
    return (lon - meta["origin"][0]) * meta["kx"], (meta["origin"][1] - lat) * meta["ky"]


def find_center(data_dir=DATA):
    """Densest cluster of places on 5th Avenue in New Kensington -> (lon, lat)."""
    places = json.loads((Path(data_dir) / "places.json").read_text())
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
    """p inside or on the border of CCW triangle abc"""
    return _cross(a, b, p) >= 0 and _cross(b, c, p) >= 0 and _cross(c, a, p) >= 0


def _bridge_holes(pts, ring, holes):
    """Merge each hole into the outer ring with a zero-width bridge (Eberly).
    pts: shared point list (appended to). ring: CCW index ring. holes: CW point lists."""
    order = sorted(holes, key=lambda hl: -max(p[0] for p in hl))
    for hole in order:
        base = len(pts)
        pts.extend(hole)
        hi = max(range(len(hole)), key=lambda i: hole[i][0])
        m = hole[hi]
        # nearest ring edge hit by a ray from m towards +x
        best = None
        n = len(ring)
        for k in range(n):
            a, b = pts[ring[k]], pts[ring[(k + 1) % n]]
            if (a[1] > m[1]) == (b[1] > m[1]):
                continue
            x = a[0] + (m[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
            if x >= m[0] and (best is None or x < best[0]):
                best = (x, k)
        if best is None:
            raise ValueError("hole lies outside the outer ring")
        ix, k = best
        a, b = ring[k], ring[(k + 1) % n]
        pk = k if pts[a][0] > pts[b][0] else (k + 1) % n      # endpoint further along +x
        p = pts[ring[pk]]
        inter = (ix, m[1])
        if p == inter:
            cand = pk
        else:
            # a reflex ring vertex inside triangle (m, inter, p) would block the bridge
            tri = (m, inter, p) if _cross(m, inter, p) > 0 else (m, p, inter)
            cand, bestkey = pk, None
            for t in range(n):
                q = pts[ring[t]]
                if t == pk or not _in_tri(q, *tri) or q == m:
                    continue
                prv, nxt = pts[ring[t - 1]], pts[ring[(t + 1) % n]]
                if _cross(prv, q, nxt) >= 0:       # convex vertex: cannot block
                    continue
                dx, dy = q[0] - m[0], q[1] - m[1]
                key = (abs(dy) / dx if dx > 0 else math.inf, dx * dx + dy * dy)
                if bestkey is None or key < bestkey:
                    cand, bestkey = t, key
        loop = [base + (hi + s) % len(hole) for s in range(len(hole))] + [base + hi]
        ring = ring[:cand + 1] + loop + [ring[cand]] + ring[cand + 1:]
    return ring


def triangulate(outer, holes=()):
    """Ear-clipping triangulation of a simple polygon with optional holes.

    outer / holes are lists of (x, y); orientation does not matter. Returns (points, tris):
    `points` is the vertex list the indices refer to (outer ring made counter-clockwise, then each
    hole made clockwise), and each triangle is an index triple, counter-clockwise (positive area).
    Raises ValueError on input it cannot triangulate (self-intersecting rings)."""
    pts = list(outer)
    if len(pts) < 3:
        raise ValueError("polygon needs 3 points")
    if signed_area(pts) < 0:
        pts.reverse()
    ring = list(range(len(pts)))
    hl = []
    for h in holes:
        h = list(h)
        if len(h) < 3:
            continue
        if signed_area(h) > 0:
            h.reverse()                              # holes run clockwise
        hl.append(h)
    if hl:
        ring = _bridge_holes(pts, ring, hl)
    return pts, _ear_clip(pts, ring)


def _ear_clip(pts, ring):
    ring = list(ring)
    tris = []
    guard = 0
    i = 0
    while len(ring) > 3:
        n = len(ring)
        guard += 1
        if guard > 4 * n * n + 100:
            raise ValueError("ear clipping did not converge")
        found = False
        for step in range(n):
            k = (i + step) % n
            a, b, c = ring[k - 1], ring[k], ring[(k + 1) % n]
            pa, pb, pc = pts[a], pts[b], pts[c]
            cr = _cross(pa, pb, pc)
            if cr <= 1e-12:
                continue
            ok = True
            for t in ring:
                if t in (a, b, c):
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
        # no ear: drop a zero-area (collinear / spike / duplicate) vertex and go on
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


# --------------------------------------------------------------------------- #
# convex-polygon clipping
# --------------------------------------------------------------------------- #
def clip_halfplane(poly, a, b, c):
    """keep the part of convex `poly` with a*x + b*y + c >= 0"""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        dp = a * p[0] + b * p[1] + c
        dq = a * q[0] + b * q[1] + c
        if dp >= 0:
            out.append(p)
        if (dp >= 0) != (dq >= 0):
            t = dp / (dp - dq)
            out.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
    return out


def clip_convex(poly, clip):
    """Sutherland-Hodgman: `poly` against convex CCW `clip` (both (x, y) lists)"""
    for i in range(len(clip)):
        p, q = clip[i], clip[(i + 1) % len(clip)]
        a, b = -(q[1] - p[1]), (q[0] - p[0])
        poly = clip_halfplane(poly, a, b, -(a * p[0] + b * p[1]))
        if len(poly) < 3:
            return []
    return poly


def split_family(pieces, f):
    """split convex pieces along every line f(x, y) = integer"""
    EPS = 1e-9
    out = []
    for poly in pieces:
        vals = [f(p) for p in poly]
        lo, hi = min(vals), max(vals)
        stack = [poly]
        for k in range(math.floor(lo) + 1, math.ceil(hi)):
            if not (lo + EPS < k < hi - EPS):
                continue
            nxt = []
            for pc in stack:
                v = [f(p) for p in pc]
                if min(v) + EPS < k < max(v) - EPS:
                    # f is linear: f(p) - k >= 0 side and <= 0 side
                    (a, b, c) = _linear_coeffs(f)
                    pos = clip_halfplane(pc, a, b, c - k)
                    neg = clip_halfplane(pc, -a, -b, -(c - k))
                    nxt += [x for x in (pos, neg) if len(x) >= 3]
                else:
                    nxt.append(pc)
            stack = nxt
        out += stack
    return out


def _linear_coeffs(f):
    c = f((0.0, 0.0))
    return f((1.0, 0.0)) - c, f((0.0, 1.0)) - c, c


# --------------------------------------------------------------------------- #
# ground: a lattice of heights, two triangles per cell (diagonal A-C)
# --------------------------------------------------------------------------- #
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
            return a + fu * (self.lat(i + 1, j) - a) + fv * (c - self.lat(i + 1, j))
        d = self.lat(i, j + 1)                         # triangle A, C, D
        return a + fv * (d - a) + fu * (c - d)

    def triangles(self, boundary):
        """ground triangles clipped to the convex boundary polygon: [[(x, y, z)] * 3..]"""
        r = max(math.hypot(*p) for p in boundary)
        n = int(math.ceil(r / self.cell)) + 1
        out = []
        for j in range(-n, n):
            for i in range(-n, n):
                x0, z0, x1, z1 = i * self.cell, j * self.cell, (i + 1) * self.cell, (j + 1) * self.cell
                for tri in (((x0, z0), (x1, z1), (x1, z0)), ((x0, z0), (x0, z1), (x1, z1))):
                    # these two are counter-clockwise seen from +Y; clip in the (x, z) plane
                    poly = clip_convex(list(tri), boundary)
                    if len(poly) >= 3:
                        out.append([(p[0], self.height(*p), p[1]) for p in poly])
        return out

    def split_to_triangles(self, poly):
        """split a convex (x, z) polygon so each piece lies inside one ground triangle"""
        c = self.cell
        pieces = split_family([poly], lambda p: p[0] / c)
        pieces = split_family(pieces, lambda p: p[1] / c)
        return split_family(pieces, lambda p: p[0] / c - p[1] / c)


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
    """Groups of triangles over a shared, rounded vertex pool."""

    def __init__(self):
        self.verts = []
        self.index = {}
        self.groups = {}       # (object, group, material) -> [(i, j, k)]
        self.dropped = 0

    def vert(self, p):
        key = tuple(round(c * 10 ** ROUND) for c in p)
        i = self.index.get(key)
        if i is None:
            i = len(self.verts)
            self.index[key] = i
            self.verts.append(tuple(k / 10 ** ROUND for k in key))
        return i

    def tri(self, obj, grp, mat, a, b, c):
        """add one triangle (counter-clockwise from outside); degenerate ones are dropped"""
        ia, ib, ic = self.vert(a), self.vert(b), self.vert(c)
        if ia == ib or ib == ic or ia == ic:
            self.dropped += 1
            return
        va, vb, vc = self.verts[ia], self.verts[ib], self.verts[ic]
        n = face_normal(va, vb, vc)
        if 0.5 * math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) < MIN_AREA:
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

    def bbox(self):
        used = {i for t in self.groups.values() for f in t for i in f}
        vs = [self.verts[i] for i in used]
        return (tuple(min(v[k] for v in vs) for k in range(3)),
                tuple(max(v[k] for v in vs) for k in range(3)))


def write_obj(mesh, out_dir, name, header):
    """Write name.obj, name.mtl; returns (obj_path, mtl_path)."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    obj, mtl = out_dir / (name + ".obj"), out_dir / (name + ".mtl")
    used = sorted({i for t in mesh.groups.values() for f in t for i in f})
    new = {old: n + 1 for n, old in enumerate(used)}
    normals, nindex = [], {}
    lines = ["# " + h if h else "#" for h in header]
    lines.append("mtllib " + mtl.name)
    fmt = "%%.%df" % ROUND
    lines += ["v " + " ".join(fmt % c for c in mesh.verts[i]) for i in used]
    body = []
    for obj_name in ("ground", "roads", "buildings"):
        keys = sorted(k for k in mesh.groups if k[0] == obj_name)
        if not keys:
            body += ["o " + obj_name, "g " + obj_name]
            continue
        body.append("o " + obj_name)
        cur_g = cur_m = None
        for (o, g, m) in keys:
            if g != cur_g:
                body.append("g " + g)
                cur_g, cur_m = g, None
            if m != cur_m:
                body.append("usemtl " + m)
                cur_m = m
            for (a, b, c) in mesh.groups[(o, g, m)]:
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
    obj.write_text("\n".join(lines) + "\n")
    m = ["# NK15068 materials (flat colours; no textures yet)"]
    for nme, (r, g, b) in MATERIALS.items():
        m += ["newmtl " + nme, "Kd %.3f %.3f %.3f" % (r, g, b), "Ka 0 0 0", "Ks 0 0 0", "d 1", "illum 1", ""]
    mtl.write_text("\n".join(m))
    return obj, mtl


# --------------------------------------------------------------------------- #
# the export
# --------------------------------------------------------------------------- #
def boundary_polygon(radius):
    """inscribed regular polygon, counter-clockwise, every vertex inside the radius"""
    r = radius - 0.001
    return [(r * math.cos(2 * math.pi * k / EDGE_SEGMENTS), r * math.sin(2 * math.pi * k / EDGE_SEGMENTS))
            for k in range(EDGE_SEGMENTS)]


def _segment_hits(p, q, radius):
    """does segment pq come within `radius` of the origin"""
    dx, dy = q[0] - p[0], q[1] - p[1]
    L = dx * dx + dy * dy
    t = 0.0 if L == 0 else max(0.0, min(1.0, -(p[0] * dx + p[1] * dy) / L))
    return math.hypot(p[0] + t * dx, p[1] + t * dy) <= radius


def build_ground(mesh, ground, boundary):
    for tri in ground.triangles(boundary):
        mesh.poly_up("ground", "ground", "ground", tri)


def _disc(c, r, n=8):
    rr = r / math.cos(math.pi / n)              # circumscribed: covers the whole disc
    return [(c[0] + rr * math.cos(2 * math.pi * k / n), c[1] + rr * math.sin(2 * math.pi * k / n)) for k in range(n)]


def build_roads(mesh, ground, boundary, roads, q, cx, cy, radius):
    """Each road polyline becomes flat ribbons (a rectangle per segment plus a disc at every vertex
    so bends and junctions have no wedge gaps). Every ribbon polygon is clipped to the boundary and
    split along the ground's triangle edges, so each piece lies in one ground plane and sits
    exactly `lift` above it. Bridges ride a straight deck between their two end heights instead."""
    count = 0
    for rank, _ni, brg, coded in roads["r"]:
        pts = [(x - cx, y - cy) for x, y in dec(coded, q)]
        if len(pts) < 2:
            continue
        hw = ROAD_WIDTH[rank] / 2
        if not any(_segment_hits(pts[i], pts[i + 1], radius + hw) for i in range(len(pts) - 1)):
            continue
        count += 1
        lift = ROAD_LIFT + ROAD_LIFT_STEP * (7 - rank)
        mat = ROAD_MATERIAL[rank]
        polys = []            # (convex polygon, along-road metres for each vertex or None)
        cum = [0.0]
        for i in range(len(pts) - 1):
            cum.append(cum[-1] + math.dist(pts[i], pts[i + 1]))
        for i in range(len(pts) - 1):
            p, qq = pts[i], pts[i + 1]
            L = math.dist(p, qq)
            if L < 1e-6:
                continue
            nx, ny = -(qq[1] - p[1]) / L * hw, (qq[0] - p[0]) / L * hw
            polys.append(([(p[0] + nx, p[1] + ny), (qq[0] + nx, qq[1] + ny), (qq[0] - nx, qq[1] - ny),
                           (p[0] - nx, p[1] - ny)], (i, p, qq, L)))
        for i, p in enumerate(pts):
            polys.append((_disc(p, hw), (None, i, None, None)))
        if brg:
            h_start = ground.height(*pts[0]) + lift
            h_end = ground.height(*pts[-1]) + lift
            total = cum[-1] or 1.0
        for poly, info in polys:
            poly = clip_convex(poly, boundary)
            if len(poly) < 3:
                continue
            if brg:
                out = []
                for pt in poly:
                    if info[0] is None:
                        s = cum[info[1]]
                    else:
                        i, p, qq, L = info
                        t = ((pt[0] - p[0]) * (qq[0] - p[0]) + (pt[1] - p[1]) * (qq[1] - p[1])) / (L * L)
                        s = cum[i] + max(0.0, min(1.0, t)) * L
                    out.append((pt[0], h_start + (h_end - h_start) * s / total, pt[1]))
                mesh.poly_up("roads", "roads", mat, out)
            else:
                for piece in ground.split_to_triangles(poly):
                    mesh.poly_up("roads", "roads", mat, [(p[0], ground.height(p[0], p[1]) + lift, p[1])
                                                         for p in piece])
    return count


def _clean_ring(ring):
    out = []
    for p in ring:
        if not out or math.dist(p, out[-1]) > 0.01:
            out.append(p)
    while len(out) > 1 and math.dist(out[0], out[-1]) <= 0.01:
        out.pop()
    return out


def add_building(mesh, ring, height, ground):
    """Extrude a footprint: flat roof at (highest ground under it + height), walls down to
    (lowest ground under it - skirt). Raises ValueError when the footprint cannot be triangulated."""
    ring = _clean_ring(ring)
    if len(ring) < 3 or abs(signed_area(ring)) < 1.0:
        raise ValueError("degenerate footprint")
    pts, tris = triangulate(ring)
    if abs(sum(signed_area([pts[a], pts[b], pts[c]]) for a, b, c in tris)) < 0.999 * abs(signed_area(ring)):
        raise ValueError("triangulation lost area (self-intersecting footprint)")
    # ground under the footprint: its corners plus every ground lattice point inside it
    g = [ground.height(*p) for p in ring]
    c = ground.cell
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    for i in range(math.floor(min(xs) / c), math.ceil(max(xs) / c) + 1):
        for j in range(math.floor(min(zs) / c), math.ceil(max(zs) / c) + 1):
            if _inside(ring, (i * c, j * c)):
                g.append(ground.lat(i, j))
    top = max(g) + height
    bot = min(g) - BUILDING_SKIRT
    for a, b, cc in tris:
        mesh.tri_up("buildings", "buildings_roofs", "roof",
                    (pts[a][0], top, pts[a][1]), (pts[b][0], top, pts[b][1]), (pts[cc][0], top, pts[cc][1]))
    ccw = signed_area(ring) > 0
    r = ring if ccw else ring[::-1]
    for k in range(len(r)):
        p, qq = r[k], r[(k + 1) % len(r)]
        pb, qb, qt, pt = (p[0], bot, p[1]), (qq[0], bot, qq[1]), (qq[0], top, qq[1]), (p[0], top, p[1])
        # r is counter-clockwise with x right, z up(screen): outward is to the right of p->q
        mesh.tri("buildings", "buildings_walls", "wall", pb, qt, qb)
        mesh.tri("buildings", "buildings_walls", "wall", pb, pt, qt)


def _inside(ring, p):
    x, y = p
    ins = False
    n = len(ring)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        if (a[1] > y) != (b[1] > y) and x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]):
            ins = not ins
    return ins


def build_buildings(mesh, ground, boundary_radius, bld, q, cx, cy):
    """Buildings wholly inside the boundary; returns (kept, skipped_unusable, cut_by_edge)"""
    kept = bad = cut = 0
    limit = boundary_radius * math.cos(math.pi / EDGE_SEGMENTS) - 0.01
    for coded, h in zip(bld["p"], bld["h"]):
        ring = [(x - cx, y - cy) for x, y in dec(coded, q)]
        if min(math.hypot(*p) for p in ring) > boundary_radius + 50:
            continue
        if max(math.hypot(*p) for p in ring) > limit:
            if min(math.hypot(*p) for p in ring) <= limit:
                cut += 1
            continue
        try:
            add_building(mesh, ring, float(h), ground)
            kept += 1
        except ValueError:
            bad += 1
    return kept, bad, cut


def export(center, radius, out_dir, data_dir=DATA, name="nk15068", ground_cell=GROUND_CELL, world=None):
    """Build the mesh and write OBJ, MTL and README. Returns a result dict (for the summary and tests)."""
    W = world or load_world(data_dir)
    meta = W["meta"]
    cx, cy = lonlat_to_world(meta, *center)
    ground = Ground(W["terrain"], cx, cy, ground_cell)
    boundary = boundary_polygon(radius)
    mesh = Mesh()
    build_ground(mesh, ground, boundary)
    n_roads = build_roads(mesh, ground, boundary, W["roads"], meta["q"], cx, cy, radius)
    kept, bad, cut = build_buildings(mesh, ground, radius, W["buildings"], meta["q"], cx, cy)
    header = [
        "NK15068 mesh export - New Kensington, PA (ZIP 15068) - generated by scripts/export_mesh.py",
        "Data: Overture Maps (buildings, roads), USGS 3DEP via AWS terrain tiles. See README.md.",
        "Centre lon,lat = %.5f,%.5f (world x=%.1f y=%.1f m); radius %.0f m" % (center[0], center[1], cx, cy, radius),
        "Units: metres. Up axis: +Y. Right-handed. +X = east, +Z = south (-Z = north).",
        "Origin: the centre point, ground height 0 there (real elevation %.1f m above sea level)." % ground.h0,
        "Faces: counter-clockwise seen from outside, so right-hand-rule normals point outward; vn is written.",
        "Objects: ground (terrain, %.0f m grid), roads (flat ribbons), buildings (groups buildings_walls, buildings_roofs)."
        % ground_cell,
        "Roads lie %.3f-%.3f m above the ground; widths come from road class (the data has no widths)."
        % (ROAD_LIFT, ROAD_LIFT + 7 * ROAD_LIFT_STEP),
        "Unity: import with Scale Factor 1 and Convert Units off; Unity negates X on OBJ import",
        "  (map arrives rotated 180 degrees about Y, east = -X; set the instance's Y rotation to 180 to undo).",
    ]
    obj, mtl = write_obj(mesh, out_dir, name, header)
    (Path(out_dir) / "README.md").write_text(readme_text(name, center, radius, ground_cell, ground.h0))
    lo, hi = mesh.bbox()
    return {
        "obj": obj, "mtl": mtl, "mesh": mesh, "ground": ground, "center": center, "radius": radius,
        "world_center": (cx, cy), "roads": n_roads, "buildings": kept, "buildings_unusable": bad,
        "buildings_cut": cut, "tris": {
            "ground": mesh.count("ground"), "roads": mesh.count("roads"),
            "buildings_walls": mesh.count(grp="buildings_walls"), "buildings_roofs": mesh.count(grp="buildings_roofs")},
        "bbox": (lo, hi), "bytes": obj.stat().st_size, "dropped": mesh.dropped,
    }


def readme_text(name, center, radius, cell, h0):
    return f"""# NK15068 mesh export

`{name}.obj` + `{name}.mtl`: New Kensington, PA, drawn from the same open data as nk15068.com
(Overture Maps buildings and roads, USGS terrain). Generated by `scripts/export_mesh.py`; not committed.

Centre (lon, lat): {center[0]:.5f}, {center[1]:.5f} - radius {radius:.0f} m.

## Conventions

- Units: metres. Up: +Y. Right-handed. +X east, -Z north (+Z south).
- Origin: the centre point; ground height is 0 there (it is {h0:.1f} m above sea level in the data).
- Triangles are counter-clockwise seen from outside; `vn` normals point outward (up for ground, roads, roofs).
- Objects: `ground`, `roads`, `buildings`; `buildings` has groups `buildings_walls` and `buildings_roofs`.
- Materials (flat colours, no textures): ground, road_major, road_street, road_track, road_path, wall, roof.
- Ground: {cell:.0f} m grid resampled from the 30 m source heights. Roads are ribbons 3-6.5 cm above it,
  widths by road class (the data has none). Buildings are footprints extruded to their height with flat roofs.

## Unity

Import the OBJ with Scale Factor 1 and Convert Units off. Unity negates X on OBJ import, so the map arrives
unmirrored but turned 180 degrees about Y (east = -X); set the instance's Y rotation to 180 to put east on +X.
(Not yet tried in Unity: confirm on the first import.)

Other engines: Blender imports as Y-up with "Forward = -Z"; Godot and Unreal take it with Y-up/right-handed
settings (Unreal is Z-up left-handed: rotate 90 degrees about X and mirror).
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
        out.append('<path fill="rgb(%d,%d,%d)" stroke="none" d="%s"/>' % (c - 20, c, c - 30, "".join(d)))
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
    Path(path).write_text("\n".join(out))


# --------------------------------------------------------------------------- #
def parse_center(s):
    if s == "auto":
        return find_center()
    try:
        lon, lat = (float(v) for v in s.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError("--center takes LON,LAT (for example -79.7651,40.5658) or 'auto'")
    return lon, lat


def summary(r):
    lo, hi = r["bbox"]
    t = r["tris"]
    lines = [
        "centre lon,lat   %.5f,%.5f   radius %.0f m" % (r["center"][0], r["center"][1], r["radius"]),
        "objects          ground 1 | roads %d polylines | buildings %d (%d unusable footprints skipped, "
        "%d cut by the edge left out)" % (r["roads"], r["buildings"], r["buildings_unusable"], r["buildings_cut"]),
        "triangles        ground %d | roads %d | building walls %d | building roofs %d | total %d"
        % (t["ground"], t["roads"], t["buildings_walls"], t["buildings_roofs"], sum(t.values())),
        "vertices         %d (shared, rounded to %d decimals); %d degenerate triangles dropped"
        % (len(set(i for tl in r["mesh"].groups.values() for f in tl for i in f)), ROUND, r["dropped"]),
        "bounding box     x %.1f..%.1f | y %.2f..%.2f | z %.1f..%.1f  (metres)"
        % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]),
        "file             %s  %.2f MB" % (r["obj"], r["bytes"] / 1e6),
    ]
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--center", type=parse_center, default=DEFAULT_CENTER,
                    help="LON,LAT, or 'auto' to find the densest 5th Avenue cluster (default %.4f,%.4f)" % DEFAULT_CENTER)
    ap.add_argument("--radius", type=float, default=DEFAULT_RADIUS, help="metres (default 400)")
    ap.add_argument("--out", required=True, help="output folder (created)")
    ap.add_argument("--data", default=str(DATA), help="folder holding meta.json, roads.json, ... (default site/data)")
    ap.add_argument("--ground-cell", type=float, default=GROUND_CELL, help="ground grid size in metres (default 10)")
    ap.add_argument("--name", default="nk15068", help="file name stem (default nk15068)")
    ap.add_argument("--preview-svg", help="also draw an orthographic top view to this SVG path")
    a = ap.parse_args(argv)
    if a.radius <= 0:
        ap.error("--radius must be positive")
    r = export(a.center, a.radius, a.out, a.data, a.name, a.ground_cell)
    print(summary(r))
    if a.preview_svg:
        preview_svg(r, a.preview_svg)
        print("preview          %s" % a.preview_svg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
