// NK15068 hub, part 3: street and river names. A name is laid along its street (or along the river) in the picture, appears when the view is near enough to read it,
// and keeps clear of the pins and of the names already placed. The names come with the map data (OpenStreetMap, as the credit line says).
import * as THREE from '../framework/lib/three.js';

const FONT = '600 11.5px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
// how far away (metres from the eye) a street of each class is still named: the main roads from the whole-town view, the small streets only from close by
const NEAR = [380, 650, 1400, 3300];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const boxHit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

// the pieces of a street (one piece per block, as the map data has them) joined end to end into longer runs
function chainsOf(list) {
  const used = new Array(list.length).fill(false), out = [], near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2;
  for (let i = 0; i < list.length; i++) {
    if (used[i]) continue; used[i] = true;
    let pts = list[i].line.slice(), grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < list.length; j++) {
        if (used[j]) continue;
        const l = list[j].line, s = l[0], e = l[l.length - 1], h = pts[0], t = pts[pts.length - 1];
        if (near(t, s)) pts = pts.concat(l.slice(1));
        else if (near(t, e)) pts = pts.concat(l.slice(0, -1).reverse());
        else if (near(h, e)) pts = l.slice(0, -1).concat(pts);
        else if (near(h, s)) pts = l.slice(1).reverse().concat(pts);
        else continue;
        used[j] = true; grew = true;
      }
    }
    out.push(pts);
  }
  return out;
}
function pointAt(pts, cum, s) {
  let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i], f = Math.min(1, Math.max(0, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export function makeLabels(layer, world, opts = {}) {
  const small = !!opts.small, riverName = String(opts.river || '');
  const ctx = document.createElement('canvas').getContext('2d'); ctx.font = FONT;
  const widthOf = (text, spaced) => Math.ceil(ctx.measureText(text).width + (spaced ? text.length * 2.6 : 0)) + 6;
  const anchors = [];

  // streets: each long run of one name gets its name in the middle (and again every 400 m or so on a long street)
  const byName = new Map();
  for (const r of world.roadList) { if (!r.name || !r.line || r.line.length < 2) continue; let l = byName.get(r.name); if (!l) byName.set(r.name, l = []); l.push(r); }
  for (const [name, list] of byName) {
    const cls = Math.max(...list.map(r => r.cls)), w = widthOf(name, false);
    for (const pts of chainsOf(list)) {
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[cum.length - 1]; if (L < 40) continue;
      const n = L > 700 ? Math.round(L / 420) : 1;
      for (let i = 0; i < n; i++) {
        const s = L * (i + 0.5) / n, a = pointAt(pts, cum, Math.max(0, s - 20)), b = pointAt(pts, cum, Math.min(L, s + 20)), m = pointAt(pts, cum, s);
        const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
        anchors.push({ name, cls, x: m[0], y: m[1], tx: dx / d, ty: dy / d, avail: 2 * Math.min(s, L - s), w, water: false });
      }
    }
  }
  // the river
  if (riverName) for (const s of world.waterLabels || []) anchors.push({ name: riverName, cls: 4, x: s.x, y: s.y, tx: s.tx, ty: s.ty, avail: s.avail, w: widthOf(riverName, true), water: true });
  for (const a of anchors) { a.sy = world.ground(a.x, a.y) + 2; a.sy2 = world.ground(a.x + a.tx * 25, a.y + a.ty * 25) + 2; }
  anchors.sort((a, b) => (b.cls - a.cls) || (b.avail - a.avail));

  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), maxCount = small ? 16 : 30;
  let active = new Map(); const free = [];
  const make = () => { const e = document.createElement('div'); e.style.display = 'none'; layer.append(e); return e; };

  // one call per picture: camera, size of the picture, and the rectangles to keep clear of (the pins and their names)
  function update(camera, W, H, avoid) {
    const eye = camera.position, boxes = (avoid || []).slice(), next = new Map(), where = new Map(); let placed = 0;
    for (const a of anchors) {
      if (placed >= maxCount) break;
      const dx = a.x - eye.x, dz = -a.y - eye.z, dy = a.sy - eye.y, dist = Math.sqrt(dx * dx + dy * dy + dz * dz), far = a.water ? 8000 : NEAR[a.cls];
      if (dist > far || dist < (a.water ? 150 : 25)) continue;
      v0.set(a.x, a.sy, -a.y).project(camera); if (v0.z >= 1) continue;
      const x0 = (v0.x * 0.5 + 0.5) * W, y0 = (-v0.y * 0.5 + 0.5) * H;
      if (x0 < 28 || x0 > W - 28 || y0 < 28 || y0 > H - 28) continue;
      v1.set(a.x + a.tx * 25, a.sy2, -(a.y + a.ty * 25)).project(camera); if (v1.z >= 1) continue;
      const x1 = (v1.x * 0.5 + 0.5) * W, y1 = (-v1.y * 0.5 + 0.5) * H, sx = x1 - x0, sy = y1 - y0, pxm = Math.hypot(sx, sy) / 25;
      if (pxm * a.avail < a.w * 1.05) continue;   // the street is shorter in the picture than its name is long: no name here
      let ang = Math.atan2(sy, sx); if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;   // always upright to read
      const ca = Math.abs(Math.cos(ang)), sa = Math.abs(Math.sin(ang)), hw = (a.w * ca + 14 * sa) / 2 + 3, hh = (a.w * sa + 14 * ca) / 2 + 2, box = [x0 - hw, y0 - hh, x0 + hw, y0 + hh];
      if (boxes.some(b => boxHit(box, b))) continue;
      // the same name is not shown twice close together (it looks like a stutter); a long street gets its name again only a screenful further on
      const gap = a.water ? 200 : 320, seen = where.get(a.name); if (seen && seen.some(p => Math.hypot(p[0] - x0, p[1] - y0) < gap)) continue;
      if (seen) seen.push([x0, y0]); else where.set(a.name, [[x0, y0]]);
      boxes.push(box); placed++;
      let e = active.get(a);
      if (!e) { e = free.pop() || make(); e.textContent = a.name; e.className = 'hub-label' + (a.water ? ' hub-label-water' : a.cls >= 3 ? ' hub-label-main' : ''); e.style.display = ''; e._k = null; e._o = -1; }
      next.set(a, e);
      const X = Math.round(x0 * 2) / 2, Y = Math.round(y0 * 2) / 2, A = Math.round(ang * 57.29578 * 2) / 2, key = X + ',' + Y + ',' + A;
      if (e._k !== key) { e.style.transform = 'translate(' + X + 'px,' + Y + 'px) rotate(' + A + 'deg) translate(-50%,-50%)'; e._k = key; }
      const o = Math.round((1 - smooth(0.7 * far, far, dist)) * 20) / 20; if (e._o !== o) { e.style.opacity = String(o); e._o = o; }
    }
    for (const [a, e] of active) if (!next.has(a)) { e.style.display = 'none'; free.push(e); }
    active = next;
  }
  return { update, count: anchors.length, shown: () => active.size, names: () => [...active.keys()].map(a => a.name) };
}
