// NK15068 sponsors and spots, part 2: the 200 m squares ("spots"), which of them can be claimed, and a place for the billboard. Pure logic over the map's own data; the only page
// thing here is reading the land-cover picture (to know where the river is).
// A square is named like a spreadsheet cell: the column in letters from the west (A, B, ... Z, AA ...), the row in numbers from the north edge (1, 2 ...): "K9".

export function lettersOf(col) { let s = '', n = col + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
export function colOf(letters) { let n = 0; for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n - 1; }

// g = { size, x0, y1 }: the squares start at x0 (west edge) and y1 (north edge) of the map's metres. A point on a shared edge belongs to the square east of it / south of it.
export function makeGrid(g) {
  const size = g.size, x0 = g.x0, y1 = g.y1;
  const parse = id => { const m = /^([A-Z]{1,2})([1-9]\d{0,2})$/.exec(typeof id === 'string' ? id : ''); return m ? { col: colOf(m[1]), row: +m[2] - 1 } : null; };
  const cellId = (x, y) => { const c = Math.floor((x - x0) / size), r = Math.floor((y1 - y) / size); return isFinite(c) && isFinite(r) && c >= 0 && r >= 0 && c < 702 && r < 999 ? lettersOf(c) + (r + 1) : ''; };
  const cellBounds = id => { const p = parse(id); if (!p) return null; const bx = x0 + p.col * size, by1 = y1 - p.row * size; return { x0: bx, x1: bx + size, y0: by1 - size, y1: by1 }; };
  const cellCenter = id => { const b = cellBounds(id); return b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } : null; };
  return { size, x0, y1, parse, cellId, cellBounds, cellCenter };
}

// Which squares can be claimed: it holds at least one building (its middle) or `minStreet` metres of street, its middle is not water, and the whole square lies at least `edge` metres
// inside the data (the town fades into haze at the edge of the data).
// buildings: [[x, y], ...] (a point in each building); roads: [[[x, y], ...], ...] (the lines of the streets, bridges left out); isWater(x, y) -> bool.
export function computeClaimable({ grid, extent, edge, buildings, roads, isWater, minStreet = 120 }) {
  const size = grid.size, key = (c, r) => r * 1024 + c, count = new Map(), street = new Map();
  const at = (x, y) => { const c = Math.floor((x - grid.x0) / size), r = Math.floor((grid.y1 - y) / size); return c < 0 || r < 0 || c > 1000 || r > 1000 ? -1 : key(c, r); };
  for (const b of buildings) { const k = at(b[0], b[1]); if (k >= 0) count.set(k, (count.get(k) || 0) + 1); }
  for (const line of roads) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(L > 0)) continue;
      const n = Math.max(1, Math.ceil(L / 4));   // (every 4 m of street is counted in the square it lies in)
      for (let k = 0; k < n; k++) { const f = (k + 0.5) / n, kk = at(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); if (kk >= 0) street.set(kk, (street.get(kk) || 0) + L / n); }
    }
  }
  const ids = [], info = new Map();
  const cMax = Math.ceil((extent.x1 - grid.x0) / size), rMax = Math.ceil((grid.y1 - extent.y0) / size);
  for (let r = 0; r <= rMax; r++) for (let c = 0; c <= cMax; c++) {
    const bx0 = grid.x0 + c * size, bx1 = bx0 + size, by1 = grid.y1 - r * size, by0 = by1 - size;
    const inside = bx0 >= extent.x0 + edge && bx1 <= extent.x1 - edge && by0 >= extent.y0 + edge && by1 <= extent.y1 - edge;
    if (!inside) continue;
    const k = key(c, r), nb = count.get(k) || 0, st = street.get(k) || 0, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    const water = !!isWater(cx, cy), ok = !water && (nb >= 1 || st >= minStreet), id = lettersOf(c) + (r + 1);
    info.set(id, { buildings: nb, street: Math.round(st), water, claimable: ok });
    if (ok) ids.push(id);
  }
  return { ids, set: new Set(ids), info, considered: info.size };
}

// ---- where the river is: the land-cover picture of the map data (class 1 is water, the same reading the map itself uses), and the water level read off it
export async function loadClassMap(url, meta) {
  const G = meta.ground;
  const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('the land-cover picture did not load')); im.src = url; });
  const cv = document.createElement('canvas'); cv.width = G.cols; cv.height = G.rows;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, G.cols, G.rows).data, x0 = meta.extent.x0, yTop = meta.extent.yTop, step = G.step;
  return { classAt: (x, y) => { const c = Math.floor((x - x0) / step), r = Math.floor((yTop - y) / step); return c < 0 || r < 0 || c >= G.cols || r >= G.rows ? -1 : Math.round(d[(r * G.cols + c) * 4] / 32); } };
}
// water: the land-cover class when there is one, and the ground height at or below the level of the river (the middle value of the heights where the class says water)
export function makeWaterTest(ground, extent, classAt) {
  let level = NaN;
  const hs = [], hAll = [];
  for (let y = extent.y0 + 20; y < extent.y1; y += 24) for (let x = extent.x0 + 20; x < extent.x1; x += 24) {
    const h = ground(x, y); hAll.push(h);
    if (classAt && classAt(x, y) === 1) hs.push(h);
  }
  if (hs.length > 50) { hs.sort((a, b) => a - b); level = hs[hs.length >> 1]; }
  else if (hAll.length) { hAll.sort((a, b) => a - b); level = hAll[Math.floor(hAll.length * 0.02)] + 0.3; }   // (no land-cover picture: the lowest two percent of the ground is taken for the river)
  return { level, isWater: (x, y) => (classAt && classAt(x, y) === 1) || ground(x, y) <= level + 0.25 };
}

// ---- open ground for the billboard: no building within `clear` metres, not water, not on a street, not on a steep slope, away from the haze at the edge of the data.
// rings: [[[x, y], ...], ...] building outlines; roads: lines of streets. Returns candidates, the best first (closest to `want`, the spot where the sign would look best).
export function findOpenGround({ rings, roads, isWater, ground, extent, want, clear = 40, roadClear = 18, radius = 1600, step = 10, classAt = null, max = 12, maxSlope = 3.5 }) {
  // the segments of the building outlines and of the streets are filed in 60 m buckets, so a point only looks at the few segments near it
  const B = 60, bk = (cx, cy) => cx * 100003 + cy, bl = new Map(), rd = new Map();
  const fill = (map, a, b) => {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let cx = Math.floor(x0 / B); cx <= Math.floor(x1 / B); cx++) for (let cy = Math.floor(y0 / B); cy <= Math.floor(y1 / B); cy++) { const k = bk(cx, cy); let l = map.get(k); if (!l) map.set(k, l = []); l.push(a[0], a[1], b[0], b[1]); }
  };
  for (const ring of rings) for (let i = 0; i < ring.length; i++) fill(bl, ring[i], ring[(i + 1) % ring.length]);
  for (const line of roads) for (let i = 1; i < line.length; i++) fill(rd, line[i - 1], line[i]);
  const near = (map, x, y, r) => {   // the distance to the nearest segment within r (r or more when none)
    let best = r;
    for (let cx = Math.floor((x - r) / B); cx <= Math.floor((x + r) / B); cx++) for (let cy = Math.floor((y - r) / B); cy <= Math.floor((y + r) / B); cy++) {
      const l = map.get(bk(cx, cy)); if (!l) continue;
      for (let i = 0; i < l.length; i += 4) {
        const ax = l[i], ay = l[i + 1], dx = l[i + 2] - ax, dy = l[i + 3] - ay, L2 = dx * dx + dy * dy;
        let t = L2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t)); if (d < best) best = d;
      }
    }
    return best;
  };
  const out = [], inner = 600;
  for (let y = want.y - radius; y <= want.y + radius; y += step) for (let x = want.x - radius; x <= want.x + radius; x += step) {
    if (x < extent.x0 + inner || x > extent.x1 - inner || y < extent.y0 + inner || y > extent.y1 - inner) continue;
    if (isWater(x, y)) continue;
    if (near(bl, x, y, clear) < clear) continue;
    if (near(rd, x, y, roadClear) < roadClear) continue;
    const g0 = ground(x, y); let lo = g0, hi = g0;
    for (const [dx, dy] of [[-30, 0], [30, 0], [0, -30], [0, 30], [-22, -22], [22, 22], [-22, 22], [22, -22]]) { const g = ground(x + dx, y + dy); if (g < lo) lo = g; if (g > hi) hi = g; }
    if (hi - lo > maxSlope) continue;   // (a steady slope is fine, a bank or a cut is not)
    if (classAt) { const c = classAt(x, y); if (c !== 3 && c !== 0 && c !== 6) continue; }   // (grass, unclassified or gravel: not woodland, pavement or water)
    out.push({ x, y, d: Math.hypot(x - want.x, y - want.y), clearance: near(bl, x, y, 400) });
  }
  out.sort((a, b) => a.d - b.d);
  return out.slice(0, max);
}
