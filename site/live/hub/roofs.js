// NK15068 hub, part 2: the buildings. Each one is made at load time from what the data file holds: its footprint, the height of its eaves and of its ridge
// (both measured from lidar) and the shape of its roof (gable, hip, shed, flat). Walls reach up to the roof, so a gable end is a triangle with no gap.
// Everything is flat-shaded triangles in a few big meshes (one per 500 m square) so the whole town is a handful of draw calls.
//
// Frame: the data is in local metres (x east, y north); the scene is x east, y up, z south (so north is -z). `ground(x, y)` gives the scene height.
import * as THREE from '../framework/lib/three.js';

export const ROOF = { FLAT: 0, GABLE: 1, HIP: 2, SHED: 3, CROSS: 4, ELL: 5, UNKNOWN: 6 };

const col = list => list.map(h => new THREE.Color(h));
const BRICK = col(['#8e4a3a', '#9b5b45', '#7c4033', '#a86a50', '#6f3b30', '#85473a']);
const SIDING = col(['#c8c0ae', '#b9b8ad', '#d3cbb6', '#a9b0b3', '#bdb09a', '#c9b79a', '#b4a88f', '#9fa8a0']);
const CONCRETE = col(['#9a9a96', '#8b8d90', '#b2ada0', '#a39c90']);
const SHINGLE = col(['#4b4a50', '#5a5551', '#66605a', '#3d3e42', '#6b5b52', '#55616b']);
const FLATROOF = col(['#5d6065', '#7d7f84', '#8a7a6a', '#6b6d72']);

function h32(n) { n = Math.imul(n ^ (n >>> 16), 0x7feb352d); n = Math.imul(n ^ (n >>> 15), 0x846ca68b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }

// ---- the data file: 8 bytes (count, points), then 16 bytes per building, then the points as pairs of u16 (tenths of a metre from the frame's origin)
export function parseBuildings(bytes, meta) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const N = dv.getUint32(0, true), ptOff = 8 + N * 16, q = meta.quant;
  const list = new Array(N);
  for (let i = 0; i < N; i++) {
    const o = 8 + i * 16;
    list[i] = { i, first: dv.getUint32(o, true), n: dv.getUint8(o + 4), roof: dv.getUint8(o + 5), pitch: dv.getUint8(o + 6), flags: dv.getUint8(o + 7),
      eave: dv.getUint16(o + 8, true) / 10, top: dv.getUint16(o + 10, true) / 10, area: dv.getUint16(o + 12, true), seed: dv.getUint16(o + 14, true) };
  }
  // 'first' counts u16 values (two per point)
  const ring = b => { const a = new Array(b.n); for (let k = 0; k < b.n; k++) { const p = ptOff + b.first * 2 + k * 4; a[k] = [q.x0 + dv.getUint16(p, true) * q.unit, q.y0 + dv.getUint16(p + 2, true) * q.unit]; } return a; };
  return { list, ring };
}

// ---- a growing interleaved vertex buffer: x y z, nx ny nz, r g b, u v, kind (0 wall, 1 roof), lit (a random number per building, for lit windows at night)
const STRIDE = 13;
class Buf {
  constructor() { this.a = new Float32Array(STRIDE * 6000); this.n = 0; }
  tri(a, b, c, hint, r, g, bl, uvs, kind, lit) {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const L = Math.hypot(nx, ny, nz); if (L < 1e-9) return;
    nx /= L; ny /= L; nz /= L;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; if (uvs) uvs = [uvs[0], uvs[2], uvs[1]]; }
    if ((this.n + 3) * STRIDE > this.a.length) { const na = new Float32Array(this.a.length * 2); na.set(this.a); this.a = na; }
    const P = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const o = (this.n + k) * STRIDE, p = P[k], uv = uvs ? uvs[k] : [p[0], p[2]];
      this.a[o] = p[0]; this.a[o + 1] = p[1]; this.a[o + 2] = p[2]; this.a[o + 3] = nx; this.a[o + 4] = ny; this.a[o + 5] = nz;
      this.a[o + 6] = r; this.a[o + 7] = g; this.a[o + 8] = bl; this.a[o + 9] = uv[0]; this.a[o + 10] = uv[1]; this.a[o + 11] = kind; this.a[o + 12] = lit;
    }
    this.n += 3;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(this.a.slice(0, this.n * STRIDE), STRIDE);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 6));
    g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 9));
    g.setAttribute('aKind', new THREE.InterleavedBufferAttribute(ib, 1, 11));
    g.setAttribute('aLit', new THREE.InterleavedBufferAttribute(ib, 1, 12));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ---- the smallest rectangle round the footprint (turned to its longest sides): centre, long axis U, short axis V, half lengths a >= b
function boundingRect(ring) {
  let best = null; const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n]; let dx = q[0] - p[0], dy = q[1] - p[1]; const L = Math.hypot(dx, dy); if (L < 0.5) continue; dx /= L; dy /= L;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const r of ring) { const u = (r[0] - p[0]) * dx + (r[1] - p[1]) * dy, v = -(r[0] - p[0]) * dy + (r[1] - p[1]) * dx; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, dx, dy, u0, u1, v0, v1, ox: p[0], oy: p[1] };
  }
  if (!best) return null;
  const cu = (best.u0 + best.u1) / 2, cv = (best.v0 + best.v1) / 2, h1 = (best.u1 - best.u0) / 2, h2 = (best.v1 - best.v0) / 2;
  const cx = best.ox + best.dx * cu - best.dy * cv, cy = best.oy + best.dy * cu + best.dx * cv;
  return h1 >= h2 ? { cx, cy, ux: best.dx, uy: best.dy, vx: -best.dy, vy: best.dx, a: h1, b: h2, area: best.area }
    : { cx, cy, ux: -best.dy, uy: best.dx, vx: best.dx, vy: best.dy, a: h2, b: h1, area: best.area };
}

// keep the part of a polygon on one side of a line (n . p = d); Sutherland-Hodgman
function clipSide(poly, nx, ny, d, keepPositive) {
  const out = [], s = keepPositive ? 1 : -1, m = poly.length;
  for (let i = 0; i < m; i++) {
    const p = poly[i], q = poly[(i + 1) % m], dp = s * (nx * p[0] + ny * p[1] - d), dq = s * (nx * q[0] + ny * q[1] - d);
    if (dp >= 0) out.push(p);
    if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
const tmpV = [];
function triangulate(poly) {
  if (poly.length < 3) return [];
  if (poly.length === 3) return [[0, 1, 2]];
  tmpV.length = 0; for (const p of poly) tmpV.push(new THREE.Vector2(p[0], p[1]));
  try { return THREE.ShapeUtils.triangulateShape(tmpV, []); } catch (e) { return []; }
}

// ---- one building into the buffer. ring: counter-clockwise [x, y] in local metres; B: its record; ov: optional overrides { top, eave, roof, pitch, wall, roofColor }
function addBuilding(buf, B, ring, ground, ov) {
  const n = ring.length;
  let gMin = 1e9, gSum = 0; for (const p of ring) { const g = ground(p[0], p[1]); if (g < gMin) gMin = g; gSum += g; }
  const g0 = gSum / n, base = gMin - 0.6;
  let top = ov && ov.top != null ? ov.top : B.top, eave = ov && ov.eave != null ? ov.eave : B.eave;
  let roof = ov && ov.roof != null ? ov.roof : B.roof;
  const R = boundingRect(ring); if (!R) return 0;
  const rectish = n === 4 && R.area > 0 && B.area >= 0.9 * 4 * R.a * R.b;
  // what to do with a roof the lidar could not read: small houses get a gable over the long side, bigger buildings a flat roof
  if (roof === ROOF.UNKNOWN) roof = (B.area < 400 && top < 11.5) ? ROOF.GABLE : ROOF.FLAT;
  if (roof === ROOF.HIP && !rectish) roof = ROOF.GABLE;
  if (R.b < 0.8) roof = ROOF.FLAT;
  let pitch = (ov && ov.pitch != null ? ov.pitch : B.pitch) * Math.PI / 180;
  let rise = Math.max(0, top - eave);
  if ((roof === ROOF.GABLE || roof === ROOF.CROSS || roof === ROOF.ELL || roof === ROOF.HIP) && rise < 0.9) { rise = Math.min(5, Math.max(1.1, Math.tan(Math.max(pitch, 0.35)) * R.b)); eave = Math.max(2.6, top - rise); rise = top - eave; }
  if (roof === ROOF.SHED && rise < 0.6) { rise = Math.min(3, Math.max(0.8, R.b * 0.25)); eave = Math.max(2.6, top - rise); }
  if (roof === ROOF.FLAT) eave = top;
  const seed = B.seed * 2654435761 >>> 0, r1 = h32(seed), r2 = h32(seed + 1), r3 = h32(seed + 2);
  // colours: houses are siding or brick, big buildings are brick, concrete or siding
  const big = B.area > 260 || top > 11.5;
  let wc; { const k = r1; wc = big ? (k < 0.4 ? BRICK[(r2 * BRICK.length) | 0] : k < 0.85 ? CONCRETE[(r2 * CONCRETE.length) | 0] : SIDING[(r2 * SIDING.length) | 0]) : (k < 0.55 ? SIDING[(r2 * SIDING.length) | 0] : k < 0.92 ? BRICK[(r2 * BRICK.length) | 0] : CONCRETE[(r2 * CONCRETE.length) | 0]); }
  let rc = roof === ROOF.FLAT ? FLATROOF[(r3 * FLATROOF.length) | 0] : SHINGLE[(r3 * SHINGLE.length) | 0];
  if (ov && ov.wall) wc = new THREE.Color(ov.wall); if (ov && ov.roofColor) rc = new THREE.Color(ov.roofColor);
  const lit = Math.floor(h32(seed + 7) * 255) / 255;   // a whole number over 255, so the shader can round it back exactly
  // the roof height at a point (scene units, above g0 + 0)
  const U = [R.ux, R.uy], V = [R.vx, R.vy];
  const vOf = (x, y) => (x - R.cx) * V[0] + (y - R.cy) * V[1];
  const uOf = (x, y) => (x - R.cx) * U[0] + (y - R.cy) * U[1];
  let zAt;
  if (roof === ROOF.FLAT) zAt = () => top;
  else if (roof === ROOF.SHED) { const dir = r1 < 0.5 ? 1 : -1; zAt = (x, y) => eave + rise * Math.min(1, Math.max(0, (dir * vOf(x, y) + R.b) / (2 * R.b))); }
  else if (roof === ROOF.HIP) zAt = (x, y) => eave + (rise / R.b) * Math.max(0, Math.min(R.a - Math.abs(uOf(x, y)), R.b - Math.abs(vOf(x, y))));
  else zAt = (x, y) => top - rise * Math.min(1, Math.abs(vOf(x, y)) / R.b);
  const Y = z => g0 + z;
  let tris = 0;
  const up = [0, 1, 0];
  const P3 = (x, y, z) => [x, Y(z), -y];
  // ---- the roof
  const emitRoofPoly = (poly) => {
    const t = triangulate(poly);
    for (const k of t) { const a = poly[k[0]], b = poly[k[1]], c = poly[k[2]]; buf.tri(P3(a[0], a[1], zAt(a[0], a[1])), P3(b[0], b[1], zAt(b[0], b[1])), P3(c[0], c[1], zAt(c[0], c[1])), up, rc.r, rc.g, rc.b, null, 1, lit); tris++; }
  };
  if (roof === ROOF.FLAT || roof === ROOF.SHED) emitRoofPoly(ring);
  else if (roof === ROOF.HIP) {
    // the four corners, the long axis between the middles of the two short sides, the ridge a half short-side in from each end
    const c = ring; const L = [Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]), Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1])];
    // sides 0-1 and 2-3 are one pair, sides 1-2 and 3-0 the other; the short pair carries the hip ends
    const shortPair = L[0] <= L[1] ? 0 : 1;
    const A0 = shortPair === 0 ? c[0] : c[1], A1 = shortPair === 0 ? c[1] : c[2], B0 = shortPair === 0 ? c[2] : c[3], B1 = shortPair === 0 ? c[3] : c[0];
    const ma = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2], mb = [(B0[0] + B1[0]) / 2, (B0[1] + B1[1]) / 2];
    let dx = mb[0] - ma[0], dy = mb[1] - ma[1]; const D = Math.hypot(dx, dy); dx /= D; dy /= D;
    const half = Math.min(Math.hypot(A1[0] - A0[0], A1[1] - A0[1]) / 2, D / 2);
    const r0 = [ma[0] + dx * half, ma[1] + dy * half], r1p = [mb[0] - dx * half, mb[1] - dy * half];
    const z = (p) => P3(p[0], p[1], eave), zr = (p) => P3(p[0], p[1], top);
    const T = (a, b, c3) => { buf.tri(a, b, c3, up, rc.r, rc.g, rc.b, null, 1, lit); tris++; };
    T(z(A0), z(A1), zr(r0)); T(z(B0), z(B1), zr(r1p));                       // the two hip ends
    T(z(A1), z(B0), zr(r1p)); T(z(A1), zr(r1p), zr(r0));                      // one long side
    T(z(B1), z(A0), zr(r0)); T(z(B1), zr(r0), zr(r1p));                       // the other
  } else {
    // a gable: the ring is cut along the ridge (the line v = 0) so the ridge is a line of vertices; each half is a flat plane
    const half1 = clipSide(ring, V[0], V[1], V[0] * R.cx + V[1] * R.cy, true), half2 = clipSide(ring, V[0], V[1], V[0] * R.cx + V[1] * R.cy, false);
    emitRoofPoly(half1); emitRoofPoly(half2);
  }
  // ---- the walls, from the ground up to the roof edge; an edge that crosses the ridge gets a middle vertex at the ridge height (the gable end's point)
  let run = 0;
  const gable = roof === ROOF.GABLE || roof === ROOF.CROSS || roof === ROOF.ELL;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n]; const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy); if (len < 0.05) continue;
    const out = [dy / len, 0, -dx / len];            // outward in the scene (the ring runs counter-clockwise; scene z = -y)
    const outH = [dy / len, 0, dx / len];
    // (scene outward for an edge going along local (dx, dy): local normal (dy, -dx) -> scene (dy, 0, +dx))
    const stops = [0, 1];
    if (gable) { const vp = vOf(p[0], p[1]), vq = vOf(q[0], q[1]); if (vp * vq < 0) stops.splice(1, 0, vp / (vp - vq)); }
    for (let s = 0; s + 1 < stops.length; s++) {
      const t0 = stops[s], t1 = stops[s + 1];
      const x0 = p[0] + dx * t0, y0 = p[1] + dy * t0, x1 = p[0] + dx * t1, y1 = p[1] + dy * t1;
      let z0, z1;
      if (roof === ROOF.HIP) { z0 = eave; z1 = eave; } else { z0 = zAt(x0, y0); z1 = zAt(x1, y1); }
      const bot0 = [x0, base, -y0], bot1 = [x1, base, -y1], tp0 = P3(x0, y0, z0), tp1 = P3(x1, y1, z1);
      const u0 = run + len * t0, u1 = run + len * t1, vb = 0, v0 = Y(z0) - base, v1 = Y(z1) - base;
      buf.tri(bot0, bot1, tp1, outH, wc.r, wc.g, wc.b, [[u0, vb], [u1, vb], [u1, v1]], 0, lit);
      buf.tri(bot0, tp1, tp0, outH, wc.r, wc.g, wc.b, [[u0, vb], [u1, v1], [u0, v0]], 0, lit);
      tris += 2;
    }
    run += len;
  }
  return tris;
}

// ---- all the buildings, in chunks of 500 m. Returns [{ geometry, x, y }] and the number of triangles.
// step(share) is called every few hundred buildings and may wait: the page breathes (the loading bar moves) while a slow phone raises the town.
export async function buildChunks(parsed, ground, overrides, step) {
  const chunks = new Map(); let tris = 0, count = 0;
  for (const B of parsed.list) {
    const ring = parsed.ring(B);
    const cx = (ring[0][0] + ring[(ring.length / 2) | 0][0]) / 2, cy = (ring[0][1] + ring[(ring.length / 2) | 0][1]) / 2;
    const key = Math.floor((cx + 1500) / 500) + ',' + Math.floor((cy + 2400) / 500);
    let c = chunks.get(key); if (!c) { c = { buf: new Buf(), key }; chunks.set(key, c); }
    tris += addBuilding(c.buf, B, ring, ground, overrides ? overrides.get(B.i) : null); count++;
    if (step && count % 400 === 0) await step(count / parsed.list.length);
  }
  const out = [];
  for (const c of chunks.values()) if (c.buf.n) out.push({ geometry: c.buf.geometry(), key: c.key });
  return { chunks: out, tris, count };
}
