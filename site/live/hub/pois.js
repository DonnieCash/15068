// NK15068 hub: the names layer. Real businesses, schools, churches, civic buildings and fire stations on the map (pills that appear as the view comes close),
// and the place-search and geocoding service the other layers use (ext.api.places): "Valley High School", "Fifth Ave and 9th St" and "near Freeport Rd" all land on the map.
// The names and addresses are from Overture Maps Foundation Places (CDLA-Permissive-2.0), made into data/pois.json by tools/Make-Pois.ps1.txt; the streets are the map's own.
// A layer is an ES module with init(ext); everything the page draws here is DOM in ext.dom.labels (text goes in as text, never as HTML), laid out after every picture.
import * as clean from './lib/clean.js';

const table = o => Object.assign(Object.create(null), o);   // (a plain object also answers to words like constructor and toString; a search is outside text)
const GROUPS = ['food', 'shop', 'service', 'health', 'school', 'civic', 'worship', 'park', 'lodging', 'auto', 'other'];
// how much a group matters when the screen is full (0 first): schools, civic buildings and health come first, then worship and parks, then the rest
const TIER = table({ school: 0, civic: 0, health: 0, worship: 1, park: 1, food: 2, shop: 2, lodging: 2, auto: 3, service: 3, other: 3 });
// how far away (metres from the eye) a name is still drawn: the places people look for from afar are drawn from further out
const FAR_BIG = 1600, FAR_SMALL = 650;
const BIG_GROUPS = table({ school: 1, civic: 1, health: 1, worship: 1 });
const FONT = '600 11.5px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
const PILL_H = 22, TAIL = 5, PAD = 34, MAX_W = 190, TAP_REACH = 28;

// ---- words. Matching ignores case, accents and punctuation; "5th", "fifth" and "5" are one word; "Avenue" and "Ave" are one word. Built by number: no invisible character sits in this file.
const MARKS = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g');
const QUOTES = new RegExp('[' + String.fromCharCode(0x27, 0x60, 0xB4, 0x2018, 0x2019, 0x2032) + ']', 'g');
const ORDINALS = table({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20 });
const SAME = table({
  avenue: 'ave', av: 'ave', street: 'st', str: 'st', saint: 'st', road: 'rd', drive: 'dr', boulevard: 'blvd', lane: 'ln', court: 'ct', place: 'pl', terrace: 'ter', highway: 'hwy', mount: 'mt', fort: 'ft',
  square: 'sq', expressway: 'expy', extension: 'ext', extended: 'ext', north: 'n', south: 's', east: 'e', west: 'w', junior: 'jr', senior: 'sr', elementary: 'elem', hs: 'high school', center: 'ctr', centre: 'ctr'
});
// words a search adds to describe a venue; a search may have these and the name not ("Valley High School Football Field"), but not a different name ("Burrell")
const GENERIC = table({ football: 1, field: 1, stadium: 1, gym: 1, gymnasium: 1, campus: 1, athletic: 1, athletics: 1, complex: 1, entrance: 1, parking: 1, lot: 1, building: 1 });
const STOP = table({ the: 1, and: 1, of: 1, a: 1, an: 1, at: 1, in: 1, on: 1, for: 1, to: 1 });
const DIRS = table({ n: 1, s: 1, e: 1, w: 1 });
const PLACE_TAIL = table({ pa: 1, pennsylvania: 1, '15068': 1, usa: 1 });   // "Valley High School, New Kensington, PA 15068": the town and the state do not help a match
// the suffix of a street, as printed on a map
const ABBR_SUFFIX = table({ Avenue: 'Ave', Street: 'St', Road: 'Rd', Drive: 'Dr', Boulevard: 'Blvd', Lane: 'Ln', Court: 'Ct', Place: 'Pl', Terrace: 'Ter' });

// (a search is outside text: only its first thousand characters are looked at, so a huge string costs nothing)
const head = v => (typeof v === 'string' && v.length > 1000 ? v.slice(0, 1000) : v);
function words(text) {
  const s = clean.text(head(text), 200).normalize('NFD').replace(MARKS, '').toLowerCase().replace(QUOTES, '').replace(/&/g, ' and ');
  return s.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}
// the words of a name in their one canonical form (see above); the same function is used for what is searched and for what is searched in
function canon(raw) {
  const out = [];
  for (let t of raw) {
    if (t.length >= 5 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);   // a plural or a possessive: the same word
    if (ORDINALS[t]) { out.push(String(ORDINALS[t])); continue; }
    const m = /^(\d+)(st|nd|rd|th)$/.exec(t); if (m) { out.push(m[1]); continue; }
    if (STOP[t]) continue;
    const s = SAME[t]; if (s) { for (const p of s.split(' ')) out.push(p); continue; }
    out.push(t);
  }
  return out;
}
const tokensOf = text => canon(words(text));
// a short name as drawn on a map: "Fifth Avenue" -> "Fifth Ave", "9th Street" -> "9th St"
function shortStreet(name) { const p = String(name).trim().split(/\s+/), last = p[p.length - 1]; if (p.length > 1 && ABBR_SUFFIX[last]) p[p.length - 1] = ABBR_SUFFIX[last]; return p.join(' '); }
// two words that are the same word with a typing slip (one letter wrong, missing, extra or swapped; two for a long word); numbers and short words must be exact
function lev(a, b, lim) {
  const la = a.length, lb = b.length; if (Math.abs(la - lb) > lim) return lim + 1;
  let prev = new Array(lb + 1), cur = new Array(lb + 1), prev2 = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i; let best = cur[0];
    for (let j = 1; j <= lb; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);   // two letters swapped
      cur[j] = v; if (v < best) best = v;
    }
    if (best > lim) return lim + 1;
    const t = prev2; prev2 = prev; prev = cur; cur = t;
  }
  return prev[lb];
}
function sameWord(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (la < 4 || lb < 4 || a[0] !== b[0] || /[0-9]/.test(a) || /[0-9]/.test(b)) return false;
  const lim = Math.max(la, lb) >= 9 ? 2 : 1;   // (one slip for most words, two only for the long ones: a short word with two letters changed is another word)
  return lev(a, b, lim) <= lim;
}

// ---- geometry on the ground, in the map's metres
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0, qx = ax + t * dx - px, qy = ay + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
}
// the closest approach of two segments (a-b and c-d): the distance and the middle of the closest pair of points; the answer is left in CLOSE
const CLOSE = { d: 0, x: 0, y: 0 };
function segSeg(ax, ay, bx, by, cx, cy, dx, dy) {
  const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy, wx = ax - cx, wy = ay - cy;
  const a = ux * ux + uy * uy, b = ux * vx + uy * vy, c = vx * vx + vy * vy, d = ux * wx + uy * wy, e = vx * wx + vy * wy, den = a * c - b * b;
  let s = 0, t = 0;
  if (den > 1e-9) s = Math.max(0, Math.min(1, (b * e - c * d) / den));
  t = c > 1e-9 ? (b * s + e) / c : 0;
  if (t < 0) { t = 0; s = a > 1e-9 ? Math.max(0, Math.min(1, -d / a)) : 0; } else if (t > 1) { t = 1; s = a > 1e-9 ? Math.max(0, Math.min(1, (b - d) / a)) : 0; }
  const p1x = ax + ux * s, p1y = ay + uy * s, p2x = cx + vx * t, p2y = cy + vy * t;
  CLOSE.d = Math.hypot(p1x - p2x, p1y - p2y); CLOSE.x = (p1x + p2x) / 2; CLOSE.y = (p1y + p2y) / 2;
}

// ---- the streets, from the map's own street list: one entry for each street (the pieces with one canonical name), and a grid of their segments for "what is near here"
function buildStreets(roadList) {
  const byKey = new Map(), list = [];
  for (const r of roadList || []) {
    if (!r || !r.name || !r.line || r.line.length < 2) continue;
    const toks = tokensOf(r.name); if (!toks.length) continue;
    const key = toks.join(' ');
    let s = byKey.get(key);
    if (!s) { s = { key, toks, base: toks.filter(t => !DIRS[t]).join(' '), names: new Map(), pieces: [], pieceNames: [], cls: 0, len: 0, chain: null }; byKey.set(key, s); s.id = list.length; list.push(s); }
    let L = 0; for (let i = 1; i < r.line.length; i++) L += Math.hypot(r.line[i][0] - r.line[i - 1][0], r.line[i][1] - r.line[i - 1][1]);
    s.names.set(r.name, (s.names.get(r.name) || 0) + L); s.len += L; s.cls = Math.max(s.cls, r.cls | 0); s.pieces.push(r.line); s.pieceNames.push(r.name);
  }
  for (const s of list) { let best = '', bl = -1; for (const [n, l] of s.names) if (l > bl) { best = n; bl = l; } s.name = best; }
  // the grid: every segment of every street in the 100 m squares it touches
  const CELL = 100, grid = new Map(), SA = [], SB = [], SC = [], SD = [], SS = [], SN = [];   // (SN: the name of the piece each segment belongs to)
  const cellKey = (i, j) => i * 100003 + j;
  for (const s of list) for (let pi = 0; pi < s.pieces.length; pi++) for (let k = 1, line = s.pieces[pi]; k < line.length; k++) {
    const a = line[k - 1], b = line[k], n = SA.length; SA.push(a[0]); SB.push(a[1]); SC.push(b[0]); SD.push(b[1]); SS.push(s.id); SN.push(s.pieceNames[pi]);
    const i0 = Math.floor(Math.min(a[0], b[0]) / CELL), i1 = Math.floor(Math.max(a[0], b[0]) / CELL), j0 = Math.floor(Math.min(a[1], b[1]) / CELL), j1 = Math.floor(Math.max(a[1], b[1]) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const key = cellKey(i, j); let c = grid.get(key); if (!c) grid.set(key, c = []); c.push(n); }
  }
  return { list, byKey, CELL, grid, cellKey, SA, SB, SC, SD, SS, SN, stamp: new Int32Array(SA.length), stampNo: 0 };
}
// the streets within r metres of a point, nearest first: [{s, d}] (each street once, at its nearest segment)
function streetsNear(S, x, y, r) {
  // (a point that is not on this map's ground, 1e300 for instance, would make the loop below run for ever: it has no streets near it)
  if (!(Math.abs(x) < 1e6 && Math.abs(y) < 1e6)) return [];
  const out = [], best = new Map(); S.stampNo++;
  const i0 = Math.floor((x - r) / S.CELL), i1 = Math.floor((x + r) / S.CELL), j0 = Math.floor((y - r) / S.CELL), j1 = Math.floor((y + r) / S.CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const c = S.grid.get(S.cellKey(i, j)); if (!c) continue;
    for (const n of c) {
      if (S.stamp[n] === S.stampNo) continue; S.stamp[n] = S.stampNo;
      const d = segDist(x, y, S.SA[n], S.SB[n], S.SC[n], S.SD[n]); if (d > r) continue;
      const id = S.SS[n], o = best.get(id); if (!o || d < o.d) best.set(id, { s: S.list[id], d, n });
    }
  }
  for (const o of best.values()) out.push(o);
  out.sort((p, q) => p.d - q.d);
  return out;
}

// the middle of a street: its longest unbroken run (the pieces joined end to end), halfway along
function middleOf(s) {
  if (s.chain) return s.chain;
  const used = new Array(s.pieces.length).fill(false), near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2.5;
  let bestPts = null, bestL = -1;
  for (let i = 0; i < s.pieces.length; i++) {
    if (used[i]) continue; used[i] = true; let pts = s.pieces[i].slice(), grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < s.pieces.length; j++) {
        if (used[j]) continue; const l = s.pieces[j], a = l[0], e = l[l.length - 1], h = pts[0], t = pts[pts.length - 1];
        if (near(t, a)) pts = pts.concat(l.slice(1)); else if (near(t, e)) pts = pts.concat(l.slice(0, -1).reverse()); else if (near(h, e)) pts = l.slice(0, -1).concat(pts); else if (near(h, a)) pts = l.slice(1).reverse().concat(pts); else continue;
        used[j] = true; grew = true;
      }
    }
    let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (L > bestL) { bestL = L; bestPts = pts; }
  }
  let half = bestL / 2, x = bestPts[0][0], y = bestPts[0][1];
  for (let k = 1; k < bestPts.length; k++) { const a = bestPts[k - 1], b = bestPts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (half <= L) { const f = L ? half / L : 0; x = a[0] + (b[0] - a[0]) * f; y = a[1] + (b[1] - a[1]) * f; break; } half -= L; x = b[0]; y = b[1]; }
  return (s.chain = { x, y });
}
// where two streets come closest: the middle of the closest pair of points and how far apart they are
function meeting(sa, sb) {
  let best = null;
  for (const pa of sa.pieces) {
    let ax0 = 1e9, ax1 = -1e9, ay0 = 1e9, ay1 = -1e9; for (const p of pa) { if (p[0] < ax0) ax0 = p[0]; if (p[0] > ax1) ax1 = p[0]; if (p[1] < ay0) ay0 = p[1]; if (p[1] > ay1) ay1 = p[1]; }
    for (const pb of sb.pieces) {
      let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9; for (const p of pb) { if (p[0] < bx0) bx0 = p[0]; if (p[0] > bx1) bx1 = p[0]; if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1]; }
      const gap = Math.max(bx0 - ax1, ax0 - bx1, by0 - ay1, ay0 - by1, 0); if (best && gap > best.d) continue;   // (the two boxes are further apart than the best pair so far)
      for (let i = 1; i < pa.length; i++) for (let j = 1; j < pb.length; j++) {
        segSeg(pa[i - 1][0], pa[i - 1][1], pa[i][0], pa[i][1], pb[j - 1][0], pb[j - 1][1], pb[j][0], pb[j][1]);
        if (!best || CLOSE.d < best.d) best = { d: CLOSE.d, x: CLOSE.x, y: CLOSE.y };
      }
    }
  }
  return best;
}

// ---- how well a name matches a search: 0 for no, up to 100 for the same words
function matchScore(q, t, tkey) {
  const nq = q.length; if (!nq || !t.length) return 0;
  if (q.join(' ') === tkey) return 100;
  let hit = 0, exact = 0, fuzzy = 0, prefix = 0, generic = 0; const used = new Array(t.length).fill(false);
  for (let qi = 0; qi < nq; qi++) {
    const w = q[qi]; let at = -1, kind = 0;
    for (let k = 0; k < t.length && at < 0; k++) if (!used[k] && t[k] === w) { at = k; kind = 1; }
    if (at < 0 && qi === nq - 1 && w.length >= 3 && !/^[0-9]+$/.test(w)) for (let k = 0; k < t.length && at < 0; k++) if (!used[k] && t[k].startsWith(w)) { at = k; kind = 3; }   // (the last word may be half typed)
    if (at < 0) for (let k = 0; k < t.length && at < 0; k++) if (!used[k] && sameWord(w, t[k])) { at = k; kind = 2; }
    if (at >= 0) { used[at] = true; hit++; if (kind === 1) exact++; else if (kind === 2) fuzzy++; else prefix++; } else if (GENERIC[w]) generic++;
  }
  if (hit === nq) return Math.min(99, 55 + 25 * (nq / t.length) + (exact === nq ? 12 : 0) - 6 * fuzzy - 2 * prefix);
  if (nq >= 3 && hit >= 2 && hit + generic === nq) return 46 + 12 * (hit / nq);   // a search with a word or two that only describes the venue
  if (nq >= 4 && hit >= 3 && hit / nq >= 0.75) return 46 + 12 * (hit / nq);   // a long search with one word that the name does not have
  return 0;
}

export async function init(ext) {
  ext.loadCss(new URL('./pois.css', import.meta.url).href);
  const { THREE } = ext, el = ext.el, small = ext.small;
  const CAP = small ? 14 : 24;
  const S = buildStreets(ext.world && ext.world.roadList);

  // ---- the places (data/pois.json): loaded after the page is up; until then the places API answers with streets only
  let meta = { asOf: '', source: '', kinds: [] }, items = [], N = 0, loaded = false;
  let X = new Float32Array(0), Y = new Float32Array(0), AY = new Float32Array(0), FAR = new Float32Array(0), TR = new Uint8Array(0), PW = new Float32Array(0);
  let RX0 = new Float32Array(0), RY0 = new Float32Array(0), RX1 = new Float32Array(0), RY1 = new Float32Array(0), LAST = new Int32Array(0), PXS = new Float32Array(0), PYS = new Float32Array(0), DST = new Float32Array(0), RANK = new Float32Array(0);
  let nodeOf = [], timers = [];
  const addrIndex = new Map();
  let resolveReady; const ready = new Promise(r => { resolveReady = r; });

  // the height of the roof under a point, so a name sits on its building and not in the street in front of it (a building is found in a grid of its bounding box)
  function roofHeights() {
    const P = ext.world && ext.world.parsed; if (!P || !P.list || !P.ring) return;
    const CELL = 60, grid = new Map(), key = (i, j) => i * 100003 + j, rings = new Array(P.list.length);
    for (let b = 0; b < P.list.length; b++) {
      const r = P.ring(P.list[b]); rings[b] = r; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      for (let i = Math.floor((x0 - 8) / CELL); i <= Math.floor((x1 + 8) / CELL); i++) for (let j = Math.floor((y0 - 8) / CELL); j <= Math.floor((y1 + 8) / CELL); j++) { const k = key(i, j); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(b); }
    }
    for (let n = 0; n < N; n++) {
      const c = grid.get(key(Math.floor(X[n] / CELL), Math.floor(Y[n] / CELL))); let bestD = 8.01, top = 0;
      if (c) for (const b of c) {
        const r = rings[b]; let inside = false, d = 1e9;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
          if (((yi > Y[n]) !== (yj > Y[n])) && (X[n] < (xj - xi) * (Y[n] - yi) / (yj - yi) + xi)) inside = !inside;
          const e = segDist(X[n], Y[n], xj, yj, xi, yi); if (e < d) d = e;
        }
        if (inside) d = 0;
        if (d < bestD) { bestD = d; top = Math.min(P.list[b].top || 0, 40); }
      }
      AY[n] = ext.ground(X[n], Y[n]) + (top > 0 ? top : 3);
    }
  }

  async function load() {
    let data = null;
    try {
      const r = await fetch(new URL('./data/pois.json', import.meta.url), { cache: 'no-cache' });
      if (!r.ok) throw new Error('answered ' + r.status);
      data = await r.json();
    } catch (e) { console.warn('[places] the names file could not be read; streets and corners still work:', e); }
    if (data && Array.isArray(data.items) && Array.isArray(data.kinds)) {
      meta = { asOf: clean.text(data.asOf, 20), source: clean.text(data.source, 120), kinds: data.kinds.map(k => ({ id: clean.text(k.id, 24), label: clean.text(k.label, 40), group: GROUPS.indexOf(k.group) >= 0 ? k.group : 'other' })) };
      const rows = [];
      for (const it of data.items) {
        if (!Array.isArray(it) || it.length < 4) continue;
        const name = clean.text(it[0], 80), k = meta.kinds[it[1] | 0], x = Number(it[2]), y = Number(it[3]);
        if (!name || !k || !isFinite(x) || !isFinite(y)) continue;
        rows.push({ name, kind: k.id, kindLabel: k.label, group: k.group, x, y, addr: clean.text(it[4], 90) });
      }
      N = rows.length;
      X = new Float32Array(N); Y = new Float32Array(N); AY = new Float32Array(N); FAR = new Float32Array(N); TR = new Uint8Array(N); PW = new Float32Array(N);
      RX0 = new Float32Array(N); RY0 = new Float32Array(N); RX1 = new Float32Array(N); RY1 = new Float32Array(N); LAST = new Int32Array(N).fill(-1); PXS = new Float32Array(N); PYS = new Float32Array(N); DST = new Float32Array(N); RANK = new Float32Array(N);
      nodeOf = new Array(N).fill(null); timers = new Array(N).fill(0);
      items = rows.map((r, i) => {
        X[i] = r.x; Y[i] = r.y; TR[i] = TIER[r.group] == null ? 3 : TIER[r.group]; FAR[i] = BIG_GROUPS[r.group] || r.kind === 'fire' ? FAR_BIG : FAR_SMALL;
        const t = tokensOf(r.name);
        const ak = tokensOf(r.addr).join(' '); if (ak) { if (!addrIndex.has(ak)) addrIndex.set(ak, []); addrIndex.get(ak).push(i); }
        return { id: 'p' + i, name: r.name, kind: r.kind, kindLabel: r.kindLabel, group: r.group, x: r.x, y: r.y, addr: r.addr, t, key: t.join(' '), kt: tokensOf(r.kind.replace(/_/g, ' ') + ' ' + r.kindLabel) };
      });
      try { roofHeights(); } catch (e) { for (let n = 0; n < N; n++) AY[n] = ext.ground(X[n], Y[n]) + 3; console.warn('[places] roof heights not read; names sit on the ground:', e); }
      loaded = true;
    }
    ext.bus.emit('places:ready', true);   // (it can answer now: with the names, or with the streets alone when the file is missing)
    resolveReady(loaded);
    ext.invalidate();
  }

  // ---- the answers
  const lean = i => { const o = items[i]; return { id: o.id, name: o.name, kind: o.kind, group: o.group, x: o.x, y: o.y, addr: o.addr }; };
  // the words of a search, with a town and a state at the end taken off
  function queryTokens(text) {
    let w = words(text);
    while (w.length > 1 && PLACE_TAIL[w[w.length - 1]]) w.pop();
    if (w.length > 2 && w[w.length - 2] === 'new' && w[w.length - 1] === 'kensington') w = w.slice(0, -2);
    return canon(w);
  }
  function rankedPlaces(q, min) {
    const out = [];
    for (let i = 0; i < N; i++) {
      let s = matchScore(q, items[i].t, items[i].key); if (s < min - 6) continue;
      if (s < 100 && q.length <= 2 && items[i].kt.some(w => q.indexOf(w) >= 0)) s += 6;   // (a short search for "police" prefers the police station to a name that merely has the word; a long one is about the name)
      if (s >= min) out.push({ i, s });
    }
    out.sort((a, b) => (b.s - a.s) || (TR[a.i] - TR[b.i]) || (items[a.i].t.length - items[b.i].t.length) || (a.i - b.i));
    return out;
  }
  function find(text, n = 5) {
    const q = queryTokens(text); if (!q.length || !N) return [];
    return rankedPlaces(q, 40).slice(0, Math.max(1, n | 0)).map(m => Object.assign(lean(m.i), { score: Math.round(m.s) }));
  }
  function streetMatches(q) {
    const out = [];
    for (const s of S.list) { const sc = matchScore(q, s.toks, s.key); if (sc >= 55) out.push({ s, sc: sc + s.cls * 0.8 }); }   // (the bigger street first when two match alike)
    out.sort((a, b) => b.sc - a.sc);
    return out;
  }
  // "A and B", "A & B", "A at B", "A / B": the two halves
  function splitCorner(text) {
    const t = clean.text(text, 200), m = /^(.+?)\s*(?:\s+and\s+|\s*&\s*|\s+at\s+|\s*@\s*|\s*\/\s*|\s*\+\s*)\s*(.+)$/i.exec(t);
    return m ? [m[1], m[2]] : null;
  }
  function corner(a, b) {
    const qa = queryTokens(a), qb = queryTokens(b); if (!qa.length || !qb.length) return null;
    const ca = streetMatches(qa).slice(0, 8), cb = streetMatches(qb).slice(0, 8); let best = null;
    for (const A of ca) for (const B of cb) {
      if (A.s === B.s || A.s.base === B.s.base) continue;
      const m = meeting(A.s, B.s); if (!m || m.d > 60) continue;
      const score = A.sc + B.sc - m.d * 0.5;
      if (!best || score > best.score) best = { score, m, A: A.s, B: B.s };
    }
    return best ? { x: best.m.x, y: best.m.y, label: shortStreet(best.A.name) + ' and ' + shortStreet(best.B.name), kind: 'intersection', source: 'intersection' } : null;
  }
  // a search such as "Valley High School, Lower Burrell": when the whole text finds nothing, what comes before the last comma is tried (twice at most)
  function geocode(text) {
    let t = head(text), r = geocodeOnce(t);
    for (let k = 0; k < 2 && !r && typeof t === 'string' && t.indexOf(',') > 0; k++) { t = t.slice(0, t.lastIndexOf(',')); r = geocodeOnce(t); }
    return r;
  }
  function geocodeOnce(text) {
    // (the little words a spreadsheet puts in front of a corner: "corner of Fifth and Ninth", "near Fifth Ave and 9th St")
    const t = clean.text(head(text), 200).replace(/^(?:the\s+)?(?:corner|intersection|junction)\s+of\s+/i, '').replace(/^(?:near|at)\s+/i, ''); if (!t) return null;
    const parts = splitCorner(t);
    if (parts) { const c = corner(parts[0], parts[1]); if (c) return c; }
    // "1710 7th St": a place with that address, else the street
    const am = /^(\d{1,5})\s+(.+)$/.exec(t);
    if (am) { const ak = tokensOf(t).join(' '), hits = addrIndex.get(ak); if (hits && hits.length) { const o = items[hits[0]]; return { x: o.x, y: o.y, label: o.name, kind: o.kind, source: 'place' }; } }
    const q = queryTokens(am ? am[2] : t); if (!q.length) return null;
    const p = N && !am ? rankedPlaces(q, 50)[0] : null, st = streetMatches(q)[0];
    if (p && (!st || p.s >= st.sc)) { const o = items[p.i]; return { x: o.x, y: o.y, label: o.name, kind: o.kind, source: 'place' }; }
    if (st) { const m = middleOf(st.s); return { x: m.x, y: m.y, label: st.s.name, kind: 'street', source: 'street' }; }
    return null;
  }
  function describe(x, y) {
    if (!isFinite(x) || !isFinite(y)) return 'in New Kensington';
    const near = streetsNear(S, x, y, 45);
    if (!near.length) return 'in New Kensington';
    // the two streets that make the corner: the nearest, with a little weight for the bigger street (an alley mouth beside the corner is not the corner)
    near.sort((a, b) => (a.d - 7 * a.s.cls) - (b.d - 7 * b.s.cls));
    const a = near[0]; let b = null;
    for (let i = 1; i < near.length && !b; i++) if (near[i].s.base !== a.s.base) b = near[i];
    if (!b) return 'near ' + shortStreet(S.SN[a.n]);
    const two = [a, b].sort((p, q) => (q.s.cls - p.s.cls) || (p.d - q.d));   // (the bigger street is named first, as people say it: Freeport Rd and Warren Ave)
    return 'near ' + shortStreet(S.SN[two[0].n]) + ' and ' + shortStreet(S.SN[two[1].n]);
  }
  function streetAt(x, y) { const n = streetsNear(S, x, y, 120)[0]; return n ? { name: S.SN[n.n], dist: n.d } : null; }
  function near(x, y, radius, opts = {}) {
    const groups = Array.isArray(opts.groups) ? opts.groups : null, r2 = radius * radius, out = [];
    for (let i = 0; i < N; i++) { const d2 = (X[i] - x) * (X[i] - x) + (Y[i] - y) * (Y[i] - y); if (d2 <= r2 && (!groups || groups.indexOf(items[i].group) >= 0)) out.push(Object.assign(lean(i), { dist: Math.sqrt(d2) })); }
    out.sort((a, b) => a.dist - b.dist); return out;
  }

  // ---- the pills: a pool of DOM nodes, laid out after every picture
  const ctx = document.createElement('canvas').getContext('2d'); if (ctx) ctx.font = FONT;
  const pool = [], v = new THREE.Vector3(), NONE = [], rects = [], cand = [];
  for (let i = 0; i < CAP + 8; i++) rects.push([0, 0, 0, 0]);
  let frameNo = 0, selected = -1;
  // the areas of the incidents on the map (the live layer sends them): no business or place name is drawn inside one, or within 70 m of it. A name beside a fire icon would read as "this business is on fire".
  // (70 m, not less: a name sits on the roof of its building, so on a tilted view a building just outside the ring puts its name on the drawn ring; a test showed names 60 m outside still looked as if they were on it)
  let ringAreas = [];
  ext.bus.on('incident-rings', v => { ringAreas = Array.isArray(v) ? v.filter(q => q && isFinite(q.x) && isFinite(q.y) && isFinite(q.r)) : []; ext.invalidate(); });
  const inRing = (x, y) => { for (const q of ringAreas) if (Math.hypot(x - q.x, y - q.y) <= q.r + 70) return true; return false; };
  // another layer has asked for the map (the record of the site, while its list is open): no business or place name is drawn until it lets go.
  // A name beside a report of the police blotter would read as if the report were about that business. The street names stay.
  let quiet = false;
  ext.bus.on('map:focus', f => { quiet = typeof f === 'string' && f !== ''; ext.invalidate(); });
  const placedIdx = new Int32Array(CAP + 8);
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function widthOf(i) { if (!PW[i]) PW[i] = Math.min(MAX_W, Math.ceil(ctx ? ctx.measureText(items[i].name).width : items[i].name.length * 6.5) + PAD); return PW[i]; }
  let made = 0;
  function takeNode() {
    if (!pool.length && made >= CAP + 8) { for (let k = 0; k < N; k++) if (nodeOf[k] && nodeOf[k]._out) { release(k); break; } }   // (a fast flick can fade out more names than the pool holds: the oldest fading one goes now)
    return pool.pop() || (() => { made++; const e = el('div', { class: 'nkp-pill' }, el('i', { class: 'nkp-dot' }), el('span', { class: 'nkp-txt' })); e.style.display = 'none'; ext.dom.labels.append(e); return e; })();
  }
  function release(i) {
    const n = nodeOf[i]; if (!n) return;
    if (timers[i]) { clearTimeout(timers[i]); timers[i] = 0; }
    n.style.display = 'none'; n.className = 'nkp-pill'; n._i = -1; n._x = n._y = n._t = NaN; n._o = -1; nodeOf[i] = null; pool.push(n);
  }
  function fadeOut(i) {
    const n = nodeOf[i]; if (!n || n._out) return;
    if (ext.reduced) { release(i); return; }
    n._out = true; n.classList.add('nkp-out'); n.style.opacity = '0'; n._o = 0;
    timers[i] = setTimeout(() => { timers[i] = 0; if (nodeOf[i] === n && n._out) { release(i); ext.invalidate(); } }, 260);   // (the fade is CSS; this only takes the node out of the page and asks for one more picture)
  }
  const byRank = (a, b) => RANK[a] - RANK[b];
  function layout(camera, W, H, now, taken) {
    if (!loaded || !N) return NONE;
    frameNo++;
    const eye = camera.position, cx = W / 2, cy = H / 2, diag = Math.hypot(W, H);
    // a panel at the side of a wide screen covers the map beneath it
    const right = ext.root.classList.contains('nks-panel-open') && W >= 820 ? W - 392 : W - 8, top = 96, bottom = small ? H - 132 : H - 78, left = 8;
    cand.length = 0;
    for (let i = 0; i < N && !quiet; i++) {
      const dx = X[i] - eye.x, dy = AY[i] - eye.y, dz = -Y[i] - eye.z, far = FAR[i], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > far * far) continue;
      if (ringAreas.length && inRing(X[i], Y[i])) continue;
      v.set(X[i], AY[i], -Y[i]).project(camera); if (v.z >= 1) continue;
      const px = (v.x * 0.5 + 0.5) * W, py = (-v.y * 0.5 + 0.5) * H;
      // a name that is already up may sit right at the edge of the allowed area; a newcomer has to be 14 px inside it (so a name at the edge does not blink as the view turns a little)
      const m = LAST[i] === frameNo - 1 ? 0 : 14;
      if (px < left + 20 + m || px > right - 20 - m || py < top + PILL_H + TAIL + m || py > bottom - m) continue;
      PXS[i] = px; PYS[i] = py; DST[i] = Math.sqrt(d2);
      // the middle of the picture first, then the group; a name that is already up keeps its place (so the picture does not flicker when the view moves a little)
      RANK[i] = TR[i] * 0.2 * diag + Math.hypot(px - cx, py - cy);
      cand.push(i);
    }
    cand.sort(byRank);
    // a name that was up in the last picture is placed before any newcomer (while it is still among the best 1.6 x CAP): a newcomer fills a gap and never pushes a name out, so the picture does not flicker as the view moves
    if (cand.length > 1) {
      const keep = cand.length > CAP * 1.6 ? RANK[cand[Math.floor(CAP * 1.6)]] : 1e9;
      let any = false; for (let c = 0; c < cand.length; c++) { const i = cand[c]; if ((LAST[i] === frameNo - 1 || i === selected) && RANK[i] <= keep) { RANK[i] -= 1e6; any = true; } }
      if (any) cand.sort(byRank);
    }
    let placed = 0; const tk = taken || NONE;
    for (let c = 0; c < cand.length && placed < CAP; c++) {
      const i = cand[c], w = widthOf(i), x0 = PXS[i] - w / 2, y1 = PYS[i] - TAIL + TAIL, y0 = PYS[i] - TAIL - PILL_H;
      const r = rects[placed]; r[0] = Math.max(left, Math.min(right - w, x0)); r[1] = y0; r[2] = r[0] + w; r[3] = y1;
      let ok = true; r[0] -= 2; r[1] -= 2; r[2] += 2; r[3] += 2;   // (two pixels of air round a name while it is tested against the others)
      for (let k = 0; k < tk.length && ok; k++) if (hit(r, tk[k])) ok = false;
      for (let k = 0; k < placed && ok; k++) if (hit(r, rects[k])) ok = false;
      r[0] += 2; r[1] += 2; r[2] -= 2; r[3] -= 2;
      if (!ok) continue;
      RX0[i] = r[0]; RY0[i] = r[1]; RX1[i] = r[2]; RY1[i] = r[3]; LAST[i] = frameNo; placedIdx[placed] = i; placed++;
    }
    // the names that were up and are not now fade out FIRST, so the nodes of the ones that left (and are fading) can be taken by the ones that arrive
    for (let i = 0; i < N; i++) if (nodeOf[i] && LAST[i] !== frameNo) fadeOut(i);
    for (let k = 0; k < placed; k++) {
      const i = placedIdx[k], r = rects[k], w = r[2] - r[0];
      // (the pill is centred on the point unless that would push it off the screen: then it slides, and the tail stays on the point)
      let n = nodeOf[i]; if (!n) { n = takeNode(); nodeOf[i] = n; }
      if (n._i !== i) { n._i = i; n._x = n._y = n._t = NaN; n.lastChild.textContent = items[i].name; n.className = 'nkp-pill nkp-g-' + items[i].group + (ext.reduced ? '' : ' nkp-in'); n._out = false; n._o = -1; n._on = false; n.style.display = ''; n.style.width = w + 'px'; }
      else if (n._out) { n._out = false; n.classList.remove('nkp-out'); if (timers[i]) { clearTimeout(timers[i]); timers[i] = 0; } }
      const on = i === selected; if (n._on !== on) { n.classList.toggle('nkp-on', on); n._on = on; }
      // (written to the page only when it changed, and compared as numbers: nothing is built for a name that has not moved)
      const X0 = Math.round(r[0] * 2) / 2, Y1 = Math.round((r[3] - TAIL) * 2) / 2, TXp = Math.round(PXS[i] - r[0]);
      if (n._x !== X0 || n._y !== Y1 || n._t !== TXp) { n.style.transform = 'translate(' + X0 + 'px,' + Y1 + 'px) translate(0,-100%)'; n.style.setProperty('--tx', TXp + 'px'); n._x = X0; n._y = Y1; n._t = TXp; }
      // (a name is plain until it is nearly out of range, then it fades)
      const o = Math.round((1 - smooth(0.9 * FAR[i], FAR[i], DST[i])) * 20) / 20; if (n._o !== o) { n.style.opacity = String(o); n._o = o; }
    }
    return placedView(placed);
  }
  // (the rectangles taken this picture: a view of the pool with the right length, without making a new array for each picture)
  const view = []; function placedView(n) { view.length = n; for (let k = 0; k < n; k++) view[k] = rects[k]; return view; }
  ext.onFrame(layout);

  // ---- a tap on or near a name opens its sheet
  const mail = s => (typeof s === 'string' && /^[^\s@<>"'()]+@[^\s@<>"'()]+[.][a-z]{2,}$/i.test(s.trim()) ? s.trim() : '');
  const when = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' }) : clean.text(s, 20); };
  function openPlace(i) {
    const o = items[i]; if (!o) return false;
    selected = i; ext.invalidate();
    const near = describe(o.x, o.y), tell = el('span', { text: 'tell us if this is wrong' });
    const credit = el('p', { class: 'hub-card-credit nkp-credit' }, 'Name and address from Overture Maps Foundation open data, as of ' + when(meta.asOf) + '. A listing is not an endorsement, and no business pays to be listed. Businesses open and close; ', tell, '.');
    const m = ext.api.market, offer = m && typeof m.openSponsor === 'function' && ext.bus.last('sponsor:offer');   // (only while hours can be booked)
    const title = el('h2', { class: 'hub-card-title', tabindex: '-1', text: o.name });
    const nodes = [el('p', { class: 'hub-eyebrow', text: o.kindLabel }), title,
      o.addr ? el('p', { class: 'hub-blurb nkp-addr', text: o.addr }) : null, el('p', { class: 'hub-blurb nkp-near', text: near.charAt(0).toUpperCase() + near.slice(1) }),
      offer ? el('button', { class: 'hub-linkbtn hub-linkbtn-dark nkp-link nkp-sponsor', type: 'button', text: 'Own this business? Sponsor the ticker for an hour', onclick: () => { try { m.openSponsor({ name: o.name }); } catch (e) { console.warn('[places] the sponsor form did not open:', e); } } }) : null,
      credit];
    ext.openSheet(nodes.filter(Boolean), { label: o.name, onClose: () => { selected = -1; ext.invalidate(); } });
    // (after a touch the browser sends its own mouse events, and they give the map the focus back: the title takes it again a moment later)
    const refocus = () => { if (selected === i && title.isConnected && document.activeElement === ext.canvas) { try { title.focus({ preventScroll: true }); } catch (e) { /* the focus stays on the map */ } } };
    setTimeout(refocus, 150);
    const events = ['mouseup', 'click']; for (const k of events) ext.canvas.addEventListener(k, refocus);   // (for the next second only: a visitor who clicks the map later keeps the map)
    setTimeout(() => { for (const k of events) ext.canvas.removeEventListener(k, refocus); }, 1000);
    // the contact address is in the site settings, which can take a moment to arrive: the sheet is already up, and the words become a mail link when the address is there
    Promise.resolve(ext.site()).then(site => {
      const href = clean.reportHref(site, 'NK15068 map: ' + o.name);   // (a mail link when the site has a contact address, else its public correction form)
      if (href && selected === i && tell.isConnected) tell.replaceWith(el('a', Object.assign({ class: 'nkp-link', href, text: 'tell us if this is wrong' }, href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})));
    }).catch(() => { /* no settings: the words stay words, with no link */ });
    return true;
  }
  ext.onTap(t => {
    // (the sponsor layer asks first while a visitor is choosing a square on the map: a tap near a name is then a tap on the map, not on the name)
    const mk = ext.api.market; if (mk && typeof mk.mode === 'function' && mk.mode() === 'claim') return false;
    let best = -1, bd = TAP_REACH + 0.001;
    for (let i = 0; i < N; i++) {
      if (LAST[i] !== frameNo || !nodeOf[i] || nodeOf[i]._out || nodeOf[i]._o < 0.3) continue;   // (only a name that is up, and not one that is fading)
      const dx = Math.max(RX0[i] - t.x, 0, t.x - RX1[i]), dy = Math.max(RY0[i] - t.y, 0, t.y - RY1[i]), d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return false;
    openPlace(best); return true;
  });

  // ---- the API the other layers use (and the tests)
  const kindsOut = () => meta.kinds.map(k => Object.assign({}, k));
  ext.api.places = {
    ready, all: () => items.map((_, i) => lean(i)), find, near, streetAt, describe, geocode,
    kinds: kindsOut, get: id => { const i = items.findIndex(o => o.id === id); return i >= 0 ? lean(i) : null; }, open: id => { const i = items.findIndex(o => o.id === id); return i >= 0 ? openPlace(i) : false; },
    status: () => ({ loaded, count: N, streets: S.list.length, asOf: meta.asOf, source: meta.source, cap: CAP }),
    // for the tests: what is up on the screen now (the pills, in pixels), and a picture laid out against rectangles that are taken (only on localhost)
    labels: () => { const out = []; for (let i = 0; i < N; i++) if (nodeOf[i] && LAST[i] === frameNo && !nodeOf[i]._out) out.push({ id: items[i].id, name: items[i].name, group: items[i].group, x0: RX0[i], y0: RY0[i], x1: RX1[i], y1: RY1[i], opacity: nodeOf[i]._o }); return out; },
    layoutAgainst: ext.localHost ? (taken => { const r = layout(ext.camera, ext.size().W, ext.size().H, 0, taken); return r.map(q => q.slice()); }) : undefined
  };
  load();
}
