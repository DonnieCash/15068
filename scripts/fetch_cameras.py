"""License plate reader cameras mapped on OpenStreetMap -> site/data/cameras.json (stdlib only).

    python scripts/fetch_cameras.py --fetch   # ask Overpass once, save data/raw/osm_alpr.json, then build
    python scripts/fetch_cameras.py           # build from the saved data/raw/osm_alpr.json

Source: OpenStreetMap nodes tagged surveillance:type=ALPR, licence ODbL, credit "OpenStreetMap contributors".
Area: the site map's whole frame (site/data/meta.json "bounds"); each camera says whether it stands inside the ZIP 15068
boundary (data/raw/zcta15068.geojson). The file also lists "ways": every place a drivable road crosses that boundary,
with the nearest mapped camera within 1,000 m. The file says only where a camera stands, who made and runs it when volunteers tagged that, and which way it faces; nothing about who drives
past. The shape is the contract the iPhone app reads too (https://nk15068.com/data/cameras.json).
"""
import argparse
import json
import math
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "osm_alpr.json"
ZCTA = ROOT / "data" / "raw" / "zcta15068.geojson"
BASE = ROOT / "site" / "data" / "base.json"
META = ROOT / "site" / "data" / "meta.json"
ROADS = ROOT / "site" / "data" / "roads.json"
OUT = ROOT / "site" / "data" / "cameras.json"

# Same projection as build_data.py (tests/test_cameras.py checks the copies still match).
LON0, LAT0 = -79.7250, 40.5690
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110574.0
NEAR_M = 1000          # a way's nearest camera must be this close (metres)
MERGE_M = 150          # crossings of the same road name this close count once
DRIVABLE = 4           # roads.json rank 1 to 4: trunk and primary through residential
MOTORWAY = 0           # left out: a motorway is entered and left only at an exit, never where it crosses the line
PAD_DEG = 0.001        # the Overpass box is the frame plus this

OVERPASS = "https://overpass-api.de/api/interpreter"
USER_AGENT = "nk15068-data"
FORMAT = "nk15068-cameras/1"
SOURCE = {"name": "OpenStreetMap contributors", "license": "ODbL", "url": "https://www.openstreetmap.org/copyright"}
KEYS = ("id", "lat", "lon", "x", "y", "t", "z", "m", "o", "d", "src")
WAY_KEYS = ("id", "lat", "lon", "x", "y", "road", "rank", "bridge", "near")
CORE_TOWNS = ("New Kensington", "Arnold", "Lower Burrell")
WORDS = ("north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west")


# --------------------------------------------------------------------------- words


def compass(deg):
    """'north', 'north-east' ... for a bearing in degrees (0 = north, clockwise)."""
    return WORDS[int(((deg % 360) + 22.5) // 45) % 8]


def compass_words(degs):
    """The words people see after 'Faces': each direction once, in compass order, several joined with 'and'."""
    seen = sorted({WORDS.index(compass(d)) for d in degs})
    names = [WORDS[i] for i in seen]
    if len(names) < 2:
        return "".join(names)
    return ", ".join(names[:-1]) + " and " + names[-1]


# --------------------------------------------------------------------------- tags


def clean(s):
    """A tag value as shown to people: trimmed, no em or en dashes; None when empty."""
    s = " ".join(str(s or "").split()).replace("—", "-").replace("–", "-")
    return s or None


def maker(tag):
    v = clean(tag)
    if v is None:
        return None
    if v.lower().startswith("platesmart"):
        return "PlateSmart"
    return v


def directions(tag):
    """Whole degrees 0 to 359 from a direction tag split on ';'; anything that is not a number is dropped."""
    out = []
    for part in str(tag or "").split(";"):
        try:
            v = float(part.strip())
        except ValueError:
            continue
        if math.isfinite(v):
            d = int(round(v)) % 360
            if d not in out:
                out.append(d)
    return out


# --------------------------------------------------------------------------- geometry


def proj(lon, lat):
    return (lon - LON0) * KX, (LAT0 - lat) * KY


def rings_of(geometry):
    """[(exterior, [holes])] for a Polygon or MultiPolygon, rings as [(lon, lat)]."""
    polys = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return [([tuple(p[:2]) for p in poly[0]], [[tuple(p[:2]) for p in h] for h in poly[1:]]) for poly in polys]


def in_ring(x, y, ring):
    inside, j = False, len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def in_zip(lon, lat, polys):
    return any(in_ring(lon, lat, ext) and not any(in_ring(lon, lat, h) for h in holes) for ext, holes in polys)


def in_frame(x, y, bounds):
    return bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]


def dec(arr, q):
    """Delta/quantised int list -> [(x, y)] in metres (the same decode as site/assets/nkmap.js)."""
    out, x, y = [], 0, 0
    for i in range(0, len(arr) - 1, 2):
        x += arr[i]
        y += arr[i + 1]
        out.append((x / q, y / q))
    return out


def town_rings(base, q):
    return {t["n"]: [dec(r, q) for r in t["r"]] for t in base["towns"]}


def town_at(towns, x, y):
    """The town polygon holding (x, y), core towns first (even-odd over its rings, so holes work); else None."""
    for name in list(CORE_TOWNS) + [n for n in towns if n not in CORE_TOWNS]:
        if sum(in_ring(x, y, r) for r in towns.get(name) or []) % 2:
            return name
    return None


# --------------------------------------------------------------------------- build


def unproj(x, y):
    return x / KX + LON0, LAT0 - y / KY


def bbox(bounds):
    """(south, west, north, east) in degrees covering the map frame (meta.json bounds, world metres)."""
    w, n = unproj(bounds[0], bounds[1])
    e, s = unproj(bounds[2], bounds[3])
    return s - PAD_DEG, w - PAD_DEG, n + PAD_DEG, e + PAD_DEG


def query(bounds):
    s, w, n, e = bbox(bounds)
    return f'[out:json][timeout:60];node["surveillance:type"="ALPR"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});out body;'


def fetch(bounds):
    req = urllib.request.Request(OVERPASS, data=("data=" + urllib.request.quote(query(bounds))).encode(),
                                 headers={"User-Agent": USER_AGENT,
                                          "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))


def seg_cross(a, b, c, d):
    """Where segment a-b meets segment c-d, as (x, y), else None."""
    rx, ry, sx, sy = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]
    den = rx * sy - ry * sx
    if den == 0:
        return None
    t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den
    u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den
    if 0 <= t <= 1 and 0 <= u <= 1:
        return a[0] + t * rx, a[1] + t * ry
    return None


def crossings(roads, zip_rings, q):
    """[(x, y, name, rank, bridge)] for every place a drivable road line meets the ZIP line.
    roads is roads.json ({"names", "r": [[rank, name_index, bridge, encoded line]]}); zip_rings are metre rings."""
    segs = [(r[i], r[i + 1]) for r in zip_rings for i in range(len(r) - 1)]
    segs += [(r[-1], r[0]) for r in zip_rings if r and r[0] != r[-1]]
    out = []
    for rank, ni, brg, enc in roads["r"]:
        if rank > DRIVABLE or rank == MOTORWAY:
            continue
        name = roads["names"][ni] if ni >= 0 else None
        pts = dec(enc, q)
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            lox, hix, loy, hiy = min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1])
            for c, d in segs:
                if max(c[0], d[0]) < lox or min(c[0], d[0]) > hix or max(c[1], d[1]) < loy or min(c[1], d[1]) > hiy:
                    continue
                p = seg_cross(a, b, c, d)
                if p:
                    out.append((p[0], p[1], name, rank, bool(brg)))
    return out


def merge_crossings(cs):
    """Crossings of the same road name within MERGE_M of each other count once (a road that runs along the line)."""
    groups = []
    for c in sorted(cs, key=lambda c: (c[2] or "", c[0], c[1])):
        for g in groups:
            if g[0][2] == c[2] and any(math.hypot(c[0] - o[0], c[1] - o[1]) <= MERGE_M for o in g):
                g.append(c)
                break
        else:
            groups.append([c])
    return [(g[0][0], g[0][1], g[0][2], min(o[3] for o in g), any(o[4] for o in g)) for g in groups]


def nearest(x, y, cams):
    """{"id", "m", "dist"} for the nearest camera within NEAR_M (dist rounded to 10 m), else None."""
    best = min(((math.hypot(c["x"] - x, c["y"] - y), c) for c in cams), key=lambda t: t[0], default=None)
    if best is None or best[0] > NEAR_M:
        return None
    return {"id": best[1]["id"], "m": best[1]["m"], "dist": int(round(best[0] / 10.0)) * 10}


def ways(roads, zip_rings, cams, q):
    ws = merge_crossings(crossings(roads, zip_rings, q))
    ws.sort(key=lambda w: (w[3], w[2] is None, w[2] or "", w[0]))
    out = []
    for i, (x, y, name, rank, brg) in enumerate(ws, 1):
        lon, lat = unproj(x, y)
        out.append({"id": f"way-{i:02d}", "lat": round(lat, 5), "lon": round(lon, 5), "x": round(x, 1), "y": round(y, 1),
                    "road": clean(name), "rank": rank, "bridge": brg, "near": nearest(x, y, cams)})
    return out


def build(answer, polys, towns, bounds, roads=None, zip_rings=(), q=4, fetched=None):
    """The cameras.json document for an Overpass answer."""
    cams = []
    for el in answer.get("elements") or []:
        tags = el.get("tags") or {}
        if el.get("type") != "node" or tags.get("surveillance:type") != "ALPR":
            continue
        lon, lat = el["lon"], el["lat"]
        x, y = proj(lon, lat)
        if not in_frame(x, y, bounds):
            continue
        cams.append({"id": f"osm-{el['id']}", "lat": round(lat, 5), "lon": round(lon, 5),
                     "x": round(x, 1), "y": round(y, 1), "t": town_at(towns, x, y), "z": in_zip(lon, lat, polys),
                     "m": maker(tags.get("manufacturer")), "o": clean(tags.get("operator")),
                     "d": directions(tags.get("direction")),
                     "src": f"https://www.openstreetmap.org/node/{el['id']}"})
    cams.sort(key=lambda c: c["id"])
    if fetched is None:
        fetched = str((answer.get("osm3s") or {}).get("timestamp_osm_base", ""))[:10]
    return {"format": FORMAT, "fetched": fetched, "source": dict(SOURCE), "cameras": cams,
            "ways": ways(roads, zip_rings, cams, q) if roads else []}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fetch", action="store_true", help="ask Overpass once and save data/raw/osm_alpr.json first")
    a = ap.parse_args(argv)
    polys = rings_of(json.loads(ZCTA.read_text())["geometry"])
    meta = json.loads(META.read_text())
    bounds, q = meta["bounds"], meta["q"]
    if a.fetch:
        ans = fetch(bounds)
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(ans, ensure_ascii=False))
        print(f"saved {len(ans.get('elements') or [])} nodes to {RAW.relative_to(ROOT)}")
    elif not RAW.exists():
        raise SystemExit(f"{RAW.relative_to(ROOT)} is missing; run with --fetch")
    ans = json.loads(RAW.read_text())
    base = json.loads(BASE.read_text())
    zip_rings = [dec(r, q) for r in base["zip"]]
    doc = build(ans, polys, town_rings(base, q), bounds, json.loads(ROADS.read_text()), zip_rings, q)
    OUT.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
    makers = {}
    for c in doc["cameras"]:
        k = c["m"] or "not recorded"
        makers[k] = makers.get(k, 0) + 1
    near = sum(1 for w in doc["ways"] if w["near"])
    print(f"{OUT.relative_to(ROOT)}: {len(doc['cameras'])} cameras {makers}; "
          f"{len(doc['ways'])} ways, {near} with a camera within 1 km; fetched {doc['fetched']}")


if __name__ == "__main__":
    main()
