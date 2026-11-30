// NK15068 sponsors and spots, part 3: what is drawn on the map. The squares (a tint on the ground for each claimed spot, faint squares while choosing), the emoji above each claimed
// spot, the names of the nearest spots, a ring round the chosen square, and the billboard. The face of the billboard is drawn by drawFace(), which the sheet uses too for its preview.
// Cost rules kept: no new lights, nothing here casts a shadow, two new shader programs at most (a vertex-coloured basic material for squares, ring, posts and glow; a textured basic
// material for the emoji and the billboard faces), under 60,000 triangles for all of it, no texture over 1024 x 1024, and nothing is drawn or changed unless the map draws.
import * as clean from '../lib/clean.js';
import { EMOJI, DEFAULT_COLOR } from './model.js';

const MID = String.fromCharCode(0xB7), ELL = String.fromCharCode(0x2026);
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const FACE_W = 1024, FACE_H = 384;

// ---------------------------------------------------------------------------------------------------------------- the face of the billboard (also the preview in the sheet)
function shade(hex, k) {
  const c = clean.color(hex, DEFAULT_COLOR), p = i => clamp(Math.round(parseInt(c.slice(i, i + 2), 16) * k), 0, 255);
  return 'rgb(' + p(1) + ',' + p(3) + ',' + p(5) + ')';
}
function cut(ctx, text, maxW) {   // the text, shortened with an ellipsis until it fits
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text; while (t.length > 1 && ctx.measureText(t + ELL).width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + ELL;
}
function wrap(ctx, text, maxW) {   // lines of words that fit; a word wider than the line is broken
  const lines = []; let cur = '';
  for (const word of text.split(' ')) {
    let w = word;
    while (ctx.measureText(w).width > maxW && w.length > 1) {
      let n = w.length; while (n > 1 && ctx.measureText(w.slice(0, n)).width > maxW) n--;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(w.slice(0, n)); w = w.slice(n);
    }
    const t = cur ? cur + ' ' + w : w;
    if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
// d: { idle, closed, color, name, message, emoji, endText, priceText }. Draws the 1024 x 384 face: a sponsor's colours and words, or the invitation when nobody is on air.
export function drawFace(ctx, w, h, d) {
  ctx.save(); ctx.clearRect(0, 0, w, h);
  // nobody on air: a light face (it reads from the whole-town view against the green and grey), the accent colour in a band, and the invitation
  const idle = !!d.idle, base = idle ? '#fff6e6' : clean.color(d.color, DEFAULT_COLOR), fg = idle ? '#171a22' : clean.textColorOn(base);
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, shade(base, idle ? 1.0 : 1.14)); g.addColorStop(1, shade(base, idle ? 0.9 : 0.82)); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = idle ? '#ff6a2b' : fg; ctx.globalAlpha = idle ? 1 : 0.5; ctx.lineWidth = idle ? 14 : 6; ctx.strokeRect(idle ? 10 : 16, idle ? 10 : 16, w - (idle ? 20 : 32), h - (idle ? 20 : 32)); ctx.globalAlpha = 1;
  ctx.fillStyle = fg; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  if (idle) {
    const line1 = d.closed ? 'NK15068' : 'Your message here', line2 = d.closed ? 'New Kensington, PA' : (d.promoText || (d.priceText || '') + ' an hour') + '  ' + MID + '  nk15068';   // (promoText: the owner's short offer line, in place of the price)
    let size = 124; ctx.font = '800 ' + size + 'px ' + SANS; while (size > 48 && ctx.measureText(line1).width > w - 120) { size -= 4; ctx.font = '800 ' + size + 'px ' + SANS; }
    ctx.textAlign = 'center'; ctx.fillText(line1, w / 2, 178);
    ctx.fillStyle = '#ff6a2b'; ctx.fillRect(w / 2 - 70, 206, 140, 8);
    ctx.fillStyle = fg; let s2 = 56; ctx.font = '700 ' + s2 + 'px ' + SANS;
    while (s2 > 34 && ctx.measureText(line2).width > w - 96) { s2 -= 2; ctx.font = '700 ' + s2 + 'px ' + SANS; }   // (an offer line can be longer than the price line: it shrinks to fit)
    ctx.fillText(line2, w / 2, 292);
    ctx.restore(); return;
  }
  const hasE = !!d.emoji, x0 = hasE ? 290 : 72, x1 = w - 64, mw = x1 - x0;
  if (hasE) { ctx.font = '150px ' + EMOJI_FONT; ctx.textAlign = 'center'; ctx.fillText(d.emoji, 156, 232); ctx.textAlign = 'left'; }
  ctx.font = '700 25px ' + SANS; ctx.globalAlpha = 0.82; ctx.fillText('SPONSORED', x0, 72); ctx.globalAlpha = 1;
  if (d.name) { ctx.font = '800 44px ' + SANS; ctx.fillText(cut(ctx, d.name, mw - 210), x0 + 190, 74); }
  const msg = d.message || '', top = 96, boxH = 200;
  let size = 92, lines = [];
  for (; size >= 30; size -= 4) {
    ctx.font = '800 ' + size + 'px ' + SANS; lines = wrap(ctx, msg, mw);
    if (lines.length * size * 1.1 <= boxH && lines.length <= 4) break;
  }
  if (lines.length * size * 1.1 > boxH) { const n = Math.max(1, Math.floor(boxH / (size * 1.1))); lines = lines.slice(0, n); lines[n - 1] = cut(ctx, lines[n - 1] + ' ' + ELL, mw); }
  const lh = size * 1.1, y0 = top + (boxH - lines.length * lh) / 2 + size * 0.84;
  ctx.font = '800 ' + size + 'px ' + SANS; lines.forEach((l, i) => ctx.fillText(l, x0, y0 + i * lh));
  ctx.font = '600 25px ' + SANS; ctx.globalAlpha = 0.82; ctx.fillText((d.endText ? d.endText + '  ' + MID + '  ' : '') + 'nk15068', x0, h - 40); ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------- the layer
const SIGN_TONE = { day: 0.86, golden: 0.92, dusk: 1, night: 1 };   // how bright the unlit face is (it glows at dusk and night)
const HALO = { day: 0, golden: 0.12, dusk: 0.45, night: 0.85 };
const POST_TONE = { day: 1, golden: 0.94, dusk: 0.62, night: 0.34 };
const CELL_TONE = { day: 1, golden: 1, dusk: 0.86, night: 0.78 };
const RING_STEPS = [3, 4.5, 6.5, 9, 13, 18, 26, 36];   // the widths (metres) the ring of the chosen square can have
const KIND = { free: { c: '#9fd6ff', a0: 0.12, a1: 0.52 }, held: { c: '#f2b84b', a0: 0.16, a1: 0.52 }, claimed: { c: null, a0: 0.20, a1: 0.64 } };

export function makeLayer3d(ext, grid, opts = {}) {
  const T = ext.THREE, scene = ext.scene, small = !!ext.small, N = 8;   // each square is 8 x 8 pieces, so a tint follows the hills
  const group = new T.Group(); group.name = 'market-layer'; scene.add(group);
  const lin = hex => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };   // an ordinary colour as the linear numbers the vertex colours are
  let timeId = 'golden';

  // two shader programs only: A = vertex colours with alpha (squares, ring, posts, glow); B = a texture (emoji, billboard faces). three.js makes a new program for any difference in
  // these settings (even "opaque" or not), so every material here says transparent (the posts and faces still write depth, so they hide what is behind them).
  const flagsA = { vertexColors: true, fog: false, toneMapped: false, transparent: true };
  const matCells = new T.MeshBasicMaterial(Object.assign({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, flagsA));
  const matRing = new T.MeshBasicMaterial(Object.assign({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }, flagsA));
  const matPosts = new T.MeshBasicMaterial(Object.assign({ depthWrite: true }, flagsA));
  const matHalo = new T.MeshBasicMaterial(Object.assign({ depthWrite: false, blending: T.AdditiveBlending, opacity: 0 }, flagsA));
  const flagsB = { fog: false, toneMapped: false, transparent: true };

  // ---- the emoji atlas: one texture (8 x 4 pictures of 128 px) for every emoji a buyer may pick
  const atlasCv = document.createElement('canvas'); atlasCv.width = 1024; atlasCv.height = 512;
  { const x = atlasCv.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '88px ' + EMOJI_FONT; EMOJI.forEach((e, i) => x.fillText(e, (i % 8) * 128 + 64, Math.floor(i / 8) * 128 + 68)); }
  const atlasTex = new T.CanvasTexture(atlasCv); atlasTex.colorSpace = T.SRGBColorSpace; atlasTex.anisotropy = 2;
  const matEmoji = new T.MeshBasicMaterial(Object.assign({ map: atlasTex, depthWrite: false }, flagsB));
  const emojiUv = i => { const c = i % 8, r = Math.floor(i / 8), e = 4 / 1024; return [c / 8 + e, 1 - (r + 1) / 4 + e, (c + 1) / 8 - e, 1 - r / 4 - e]; };

  // ------------------------------------------------------------------------------------------------------------ the squares
  const cellsMesh = new T.Mesh(new T.BufferGeometry(), matCells); cellsMesh.renderOrder = 10; cellsMesh.frustumCulled = false; cellsMesh.castShadow = false; cellsMesh.receiveShadow = false; cellsMesh.visible = false; group.add(cellsMesh);
  let cellTris = 0;
  // entries: [{ id, kind: 'free' | 'held' | 'claimed', color }]. The tint is brighter at the edge of each square and fades toward the middle, so neighbours show a seam.
  function setCells(entries) {
    const per = (N + 1) * (N + 1), pos = new Float32Array(entries.length * per * 3), col = new Float32Array(entries.length * per * 4), idx = new Uint32Array(entries.length * N * N * 6);
    let vi = 0, ii = 0, n = 0;
    for (const e of entries) {
      const b = grid.cellBounds(e.id); if (!b) continue;
      const k = KIND[e.kind] || KIND.free, rgb = lin(k.c || e.color || DEFAULT_COLOR), inset = 2, x0 = b.x0 + inset, y0 = b.y0 + inset, s = grid.size - 2 * inset, base = vi;
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const x = x0 + s * i / N, y = y0 + s * j / N, ed = Math.max(Math.abs(i - N / 2), Math.abs(j - N / 2)) / (N / 2), t = ed * ed, o = vi * 3, oc = vi * 4;
        pos[o] = x; pos[o + 1] = ext.ground(x, y) + 1.1; pos[o + 2] = -y;
        col[oc] = rgb[0]; col[oc + 1] = rgb[1]; col[oc + 2] = rgb[2]; col[oc + 3] = k.a0 + (k.a1 - k.a0) * t; vi++;
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = base + j * (N + 1) + i, bb = a + 1, c = a + N + 1, d = c + 1; idx[ii++] = a; idx[ii++] = bb; idx[ii++] = c; idx[ii++] = bb; idx[ii++] = d; idx[ii++] = c; }   // (counter-clockwise seen from above: north is -z)
      n++;
    }
    const old = cellsMesh.geometry, g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos.subarray(0, vi * 3), 3)); g.setAttribute('color', new T.BufferAttribute(col.subarray(0, vi * 4), 4)); g.setIndex(new T.BufferAttribute(idx.subarray(0, ii), 1));
    cellsMesh.geometry = g; old.dispose(); cellsMesh.visible = n > 0; cellTris = ii / 3; ext.invalidate();
  }

  // ---- a bright ring round the chosen square (rebuilt only when the choice changes or the view has come a good deal nearer or further)
  const ringMesh = new T.Mesh(new T.BufferGeometry(), matRing); ringMesh.renderOrder = 11; ringMesh.frustumCulled = false; ringMesh.visible = false; group.add(ringMesh);
  let ringId = '', ringW = 0, ringTris = 0;
  function buildRing(id, w) {
    const b = grid.cellBounds(id); if (!b) { ringMesh.visible = false; return; }
    // four strips, one along each edge of the square (in pieces of 12.5 m so they follow the hills): bright on the edge, fading inward over w metres
    const seg = 16, rgb = lin('#ffffff'), inset = 2, x0 = b.x0 + inset, x1 = b.x1 - inset, y0 = b.y0 + inset, y1 = b.y1 - inset, ww = Math.min(w, 60);
    const edges = [[x0, y1, x1, y1, 0, -1], [x1, y1, x1, y0, -1, 0], [x1, y0, x0, y0, 0, 1], [x0, y0, x0, y1, 1, 0]];   // from, to, and the way inward (east, north)
    const pos = new Float32Array(4 * (seg + 1) * 2 * 3), col = new Float32Array(4 * (seg + 1) * 2 * 4), idx = new Uint32Array(4 * seg * 6);
    let vi = 0, ii = 0;
    for (const [ax, ay, bx, by, nx, ny] of edges) {
      const base = vi;
      for (let i = 0; i <= seg; i++) {
        const px = ax + (bx - ax) * i / seg, py = ay + (by - ay) * i / seg, qx = px + nx * ww, qy = py + ny * ww;
        for (const [x, y, a] of [[px, py, 0.95], [qx, qy, 0]]) { pos[vi * 3] = x; pos[vi * 3 + 1] = ext.ground(x, y) + 1.6; pos[vi * 3 + 2] = -y; col[vi * 4] = rgb[0]; col[vi * 4 + 1] = rgb[1]; col[vi * 4 + 2] = rgb[2]; col[vi * 4 + 3] = a; vi++; }
      }
      for (let i = 0; i < seg; i++) {
        const o0 = base + i * 2, i0 = o0 + 1, o1 = o0 + 2, i1 = o0 + 3;
        // keep each triangle counter-clockwise seen from above (the way the other squares are): the edge's own direction and its inward side decide
        const cw = ((bx - ax) * ny - (by - ay) * nx) > 0;
        if (cw) { idx[ii++] = o0; idx[ii++] = o1; idx[ii++] = i0; idx[ii++] = i0; idx[ii++] = o1; idx[ii++] = i1; } else { idx[ii++] = o0; idx[ii++] = i0; idx[ii++] = o1; idx[ii++] = i0; idx[ii++] = i1; idx[ii++] = o1; }
      }
    }
    const old = ringMesh.geometry, g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 4)); g.setIndex(new T.BufferAttribute(idx, 1));
    ringMesh.geometry = g; old.dispose(); ringMesh.visible = true; ringTris = ii / 3; ringW = w; ext.invalidate();
  }
  function setSelected(id) { ringId = id || ''; if (!ringId) { ringMesh.visible = false; ringTris = 0; ext.invalidate(); } else buildRing(ringId, clamp(ringW || 8, 3, 40)); }

  // ------------------------------------------------------------------------------------------------------------ the emoji above each claimed spot, and the names of the nearest ones
  const CAP = 512;
  const spos = new Float32Array(CAP * 4 * 3), suv = new Float32Array(CAP * 4 * 2), sidx = new Uint32Array(CAP * 6);
  for (let i = 0; i < CAP; i++) { const v = i * 4; sidx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6); }
  const sg = new T.BufferGeometry(), sPosAttr = new T.BufferAttribute(spos, 3); sPosAttr.setUsage(T.DynamicDrawUsage);
  sg.setAttribute('position', sPosAttr); sg.setAttribute('uv', new T.BufferAttribute(suv, 2)); sg.setIndex(new T.BufferAttribute(sidx, 1)); sg.setDrawRange(0, 0);
  const spriteMesh = new T.Mesh(sg, matEmoji); spriteMesh.renderOrder = 12; spriteMesh.frustumCulled = false; spriteMesh.visible = false; group.add(spriteMesh);
  let flags = [];   // [{ id, x, y, g (ground height), e (emoji index), color, name, sx, sy, sr (the picture's own place on the screen), pillW }]
  const sx = new Float32Array(CAP), sy = new Float32Array(CAP), sr = new Float32Array(CAP), sz = new Float32Array(CAP);
  function setFlags(list) {
    flags = list.slice(0, CAP).map(f => { const c = grid.cellCenter(f.id); const e = Math.max(0, EMOJI.indexOf(f.emoji || EMOJI[0])); return { id: f.id, x: c.x, y: c.y, g: ext.ground(c.x, c.y), e, color: f.color || DEFAULT_COLOR, emoji: EMOJI[e], name: f.name || '', pillW: 0 }; });
    for (let i = 0; i < flags.length; i++) { const u = emojiUv(flags[i].e); suv.set([u[0], u[3], u[2], u[3], u[0], u[1], u[2], u[1]], i * 8); }
    sg.attributes.uv.needsUpdate = true; sg.setDrawRange(0, flags.length * 6); spriteMesh.visible = flags.length > 0; ext.invalidate();
  }

  // ------------------------------------------------------------------------------------------------------------ the billboard
  const FW = 90, FH = 33.75, POST = 20;   // the face is 90 m wide and 33.75 m high (1024 : 384), standing on posts 20 m tall
  const SIGN_TRIS = 10 * 12 + 4 + 2 * 128;   // ten boxes (frame, posts, feet, lamps), two faces, two glow patches
  const faceCv = document.createElement('canvas'); faceCv.width = FACE_W; faceCv.height = FACE_H; const faceCx = faceCv.getContext('2d');
  const faceTex = new T.CanvasTexture(faceCv); faceTex.colorSpace = T.SRGBColorSpace; faceTex.anisotropy = 4;
  const matFace = new T.MeshBasicMaterial(Object.assign({ map: faceTex, depthWrite: true }, flagsB));
  const sign = new T.Group(); sign.name = 'market-billboard'; sign.visible = false; group.add(sign);
  let signSpot = null, signScale = 1;
  // a box with fake light baked into its colours (the material is unlit, which keeps it to the one program): bright on top, darker on the sides
  function box(w, h, d, hex, px, py, pz) {
    const g = new T.BoxGeometry(w, h, d), nrm = g.attributes.normal, n = nrm.count, col = new Float32Array(n * 4), rgb = lin(hex);
    for (let i = 0; i < n; i++) { const k = 0.52 + 0.48 * Math.max(0, nrm.getX(i) * 0.4 + nrm.getY(i) * 0.8 + nrm.getZ(i) * 0.45); col[i * 4] = rgb[0] * k; col[i * 4 + 1] = rgb[1] * k; col[i * 4 + 2] = rgb[2] * k; col[i * 4 + 3] = 1; }
    g.setAttribute('color', new T.BufferAttribute(col, 4)); g.translate(px, py, pz);
    const m = new T.Mesh(g, matPosts); m.castShadow = false; m.receiveShadow = false; return m;
  }
  function plane(w, h, z, flip, mat, order) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), mat); m.position.set(0, POST + FH / 2, z); if (flip) m.rotation.y = Math.PI; m.renderOrder = order || 0; m.castShadow = false; m.receiveShadow = false; return m;
  }
  const frontFace = plane(FW, FH, 0.9, false, matFace), backFace = plane(FW, FH, -0.9, true, matFace);
  sign.add(box(FW + 3.2, FH + 3.2, 1.6, '#2a2e38', 0, POST + FH / 2, 0), box(2.6, POST + 3, 2.6, '#454b57', -FW * 0.3, (POST - 3) / 2, 0), box(2.6, POST + 3, 2.6, '#454b57', FW * 0.3, (POST - 3) / 2, 0),
    box(6, 1.4, 6, '#3a3f4b', -FW * 0.3, -1, 0), box(6, 1.4, 6, '#3a3f4b', FW * 0.3, -1, 0), frontFace, backFace);
  for (let i = 0; i < 5; i++) sign.add(box(2.2, 2.2, 7, '#fff1c9', -FW * 0.4 + i * FW * 0.2, POST + FH + 2.4, 3.6));   // the lamps along the top (they only look warm: nothing here lights anything)
  // the glow at dusk and night: a soft additive patch just behind each face
  function haloPlane(flip) {
    const hw = FW * 0.78, hh = FH * 1.45, n = 8, v = [], c = [], rgb = lin('#ffd9a0');   // an 8 x 8 patch: strongest in the middle, fading smoothly to nothing before its edge (so no hard rectangle shows)
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1, w = (j / n) * 2 - 1, r = Math.min(1, Math.hypot(u, w)), f = 1 - r, al = 0.55 * f * f * (0.4 + 0.6 * f);
      v.push(u * hw, w * hh, 0); c.push(rgb[0], rgb[1], rgb[2], al);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(v), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(c), 4));
    const ix = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * (n + 1) + i; ix.push(p, p + 1, p + n + 1, p + 1, p + n + 2, p + n + 1); } g.setIndex(ix);
    const m = new T.Mesh(g, matHalo); m.position.set(0, POST + FH / 2, flip ? -1.4 : 1.4); if (flip) m.rotation.y = Math.PI; m.renderOrder = 13; m.frustumCulled = false; return m;
  }
  sign.add(haloPlane(false), haloPlane(true));
  function placeSign(spot) {   // spot: { x, y, heading } (data metres, compass degrees the front looks toward)
    signSpot = { x: spot.x, y: spot.y, heading: spot.heading || 0 };
    let g = -1e9; for (const [dx, dy] of [[0, 0], [-30, 0], [30, 0], [0, -4], [0, 4]]) g = Math.max(g, ext.ground(spot.x + dx, spot.y + dy));   // (the sign stands on the highest ground under it, the feet sink into a slope)
    sign.position.set(spot.x, g, -spot.y); sign.rotation.y = Math.PI - signSpot.heading * Math.PI / 180; sign.visible = true; ext.invalidate();
  }
  let faceData = { idle: true };
  function setSignFace(d) { faceData = d; drawFace(faceCx, FACE_W, FACE_H, d); faceTex.needsUpdate = true; ext.invalidate(); }
  function setTone(id) {
    timeId = SIGN_TONE[id] != null ? id : 'golden';
    matFace.color.setScalar(SIGN_TONE[timeId]); matHalo.opacity = HALO[timeId]; matHalo.visible = true; matPosts.color.setScalar(POST_TONE[timeId]);
    matCells.color.setScalar(CELL_TONE[timeId]); matRing.color.setScalar(CELL_TONE[timeId]);
    for (const m of sign.children) if (m.material === matHalo) m.visible = HALO[timeId] > 0;
  }
  setTone('golden');

  // ------------------------------------------------------------------------------------------------------------ every picture
  const R = new T.Vector3(), U = new T.Vector3(), P = new T.Vector3(), Q = new T.Vector3(); let lastD = 3000;
  function beforeRender(camera, W, H) {
    const live = typeof window !== 'undefined' && window.hub && window.hub.cur; if (live && isFinite(live.D)) lastD = live.D;
    const e = camera.matrixWorld.elements; R.set(e[0], e[1], e[2]); U.set(e[4], e[5], e[6]);
    const s = clamp(lastD * 0.03, 22, 140);   // metres: the emoji stays readable from near to far
    const cp = camera.position;
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i], cyc = f.g + s * 0.62 + 5, h = s / 2, v = i * 12;
      P.set(f.x, cyc, -f.y);
      spos[v] = P.x - R.x * h - U.x * h; spos[v + 1] = P.y - R.y * h - U.y * h; spos[v + 2] = P.z - R.z * h - U.z * h;
      spos[v + 3] = P.x + R.x * h - U.x * h; spos[v + 4] = P.y + R.y * h - U.y * h; spos[v + 5] = P.z + R.z * h - U.z * h;
      spos[v + 6] = P.x - R.x * h + U.x * h; spos[v + 7] = P.y - R.y * h + U.y * h; spos[v + 8] = P.z - R.z * h + U.z * h;
      spos[v + 9] = P.x + R.x * h + U.x * h; spos[v + 10] = P.y + R.y * h + U.y * h; spos[v + 11] = P.z + R.z * h + U.z * h;
      Q.copy(P).project(camera); sz[i] = Q.z;
      sx[i] = (Q.x * 0.5 + 0.5) * W; sy[i] = (-Q.y * 0.5 + 0.5) * H;
      const d = cp.distanceTo(P); sr[i] = d > 0 ? s / 2 / d / Math.tan(camera.fov * Math.PI / 360) * H / 2 : 0;
    }
    if (flags.length) sPosAttr.needsUpdate = true;
    if (sign.visible) {   // the sign grows with the distance (up to 3.6 times) so it stays a landmark from the whole-town view, and is its real size from 800 m in
      const d = cp.distanceTo(sign.position), k = clamp(d / 800, 1, 3.6);
      if (Math.abs(k - signScale) > 0.01) { signScale = k; sign.scale.setScalar(k); sign.updateMatrixWorld(true); }
    }
    if (ringId) {   // the ring's width follows the distance, in steps
      const want = lastD * 0.011; let w = RING_STEPS[0], bd = Math.abs(Math.log(w / want));
      for (let i = 1; i < RING_STEPS.length; i++) { const d = Math.abs(Math.log(RING_STEPS[i] / want)); if (d < bd) { bd = d; w = RING_STEPS[i]; } }
      if (w !== ringW) buildRing(ringId, w);
    }
  }

  // the names: the nearest ten (eight on a phone: they are 1,000 m, not 1,400 m, away at most) that are in the picture, each under its emoji, clear of what is already taken
  const pills = [], rectPool = Array.from({ length: 12 }, () => [0, 0, 0, 0]), out = []; const near = new Int32Array(12), nearD = new Float32Array(12);
  const meas = document.createElement('canvas').getContext('2d'); meas.font = '700 12.5px ' + SANS;
  function pillNode(i) {
    while (pills.length <= i) { const root = document.createElement('div'); root.className = 'mk-pill'; root.style.display = 'none'; const e = document.createElement('span'), t = document.createElement('span'); e.className = 'mk-pill-e'; t.className = 'mk-pill-t'; root.append(e, t); ext.dom.labels.append(root); pills.push({ root, e, t, key: '', x: -1, y: -1 }); }
    return pills[i];
  }
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  function layoutPills(camera, W, H, taken, avoid) {
    out.length = 0; const limit = small ? 1000 : 1400, cp = camera.position; let n = 0;
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i]; if (!f.name) continue;
      if (sz[i] >= 1 || sx[i] < -40 || sx[i] > W + 40 || sy[i] < 20 || sy[i] > H + 60) continue;
      const d = Math.hypot(cp.x - f.x, cp.y - f.g, cp.z + f.y); if (d > limit) continue;
      let k = n < 10 ? n++ : 10;   // insertion into the sorted list of the nearest ten
      if (k === 10) { if (d >= nearD[9]) continue; k = 9; }
      while (k > 0 && nearD[k - 1] > d) { near[k] = near[k - 1]; nearD[k] = nearD[k - 1]; k--; }
      near[k] = i; nearD[k] = d;
    }
    let used = 0;
    for (let q = 0; q < n && q < 10; q++) {
      const i = near[q], f = flags[i]; if (!f.pillW) f.pillW = Math.ceil(meas.measureText(f.name).width) + 38;
      // the pill hangs from the foot of the spot's pole: the base point of the flag
      Q.set(f.x, f.g + 2, -f.y).project(camera); const bx = (Q.x * 0.5 + 0.5) * W, by = (-Q.y * 0.5 + 0.5) * H + 4, w = f.pillW;
      const r = rectPool[used]; r[0] = bx - w / 2; r[1] = by; r[2] = bx + w / 2; r[3] = by + 24;
      if (r[0] < 6 || r[2] > W - 6 || r[1] < 40 || r[3] > H - 6) continue;
      let clash = false; for (let t = 0; t < taken.length; t++) if (hit(r, taken[t])) { clash = true; break; }
      if (!clash) for (let t = 0; t < avoid.length; t++) if (hit(r, avoid[t])) { clash = true; break; }
      if (!clash) for (let u = 0; u < used; u++) if (hit(r, rectPool[u])) { clash = true; break; }
      if (clash) continue;
      const p = pillNode(used), key = f.id + '|' + f.name;
      if (p.key !== key) { p.key = key; p.e.textContent = f.emoji; p.t.textContent = f.name; p.root.style.setProperty('--mk-c', f.color); }
      const X = Math.round(bx * 2) / 2, Y = Math.round(by * 2) / 2;
      if (p.x !== X || p.y !== Y) { p.root.style.transform = 'translate(' + X + 'px,' + Y + 'px) translate(-50%, 0)'; p.x = X; p.y = Y; }
      p.root.style.display = ''; out.push(r); used++;
    }
    for (let i = used; i < pills.length; i++) if (pills[i].root.style.display !== 'none') { pills[i].root.style.display = 'none'; pills[i].key = ''; }
    return out;
  }

  // ---- taps: the nearest emoji (or its name) within a finger's reach, and the billboard (its rectangle on the screen, at least a finger wide)
  function hitFlag(px, py, maxR) {   // maxR (when given) is the furthest from an emoji's middle that still counts
    let best = -1, bd = 1e9;
    for (let i = 0; i < flags.length; i++) {
      if (sz[i] >= 1) continue;
      let r = Math.max(sr[i], 24); if (maxR) r = Math.min(r, maxR);
      const d = Math.hypot(px - sx[i], py - sy[i]); if (d <= r && d < bd) { best = i; bd = d; }
    }
    if (best < 0 && !maxR) for (const p of pills) { if (p.root.style.display === 'none') continue; const r = p.root.getBoundingClientRect(), s0 = ext.stage.getBoundingClientRect(); if (px + s0.left >= r.left - 6 && px + s0.left <= r.right + 6 && py + s0.top >= r.top - 10 && py + s0.top <= r.bottom + 10) { const f = flags.find(ff => ff.id + '|' + ff.name === p.key); if (f) return f.id; } }
    return best >= 0 ? flags[best].id : null;
  }
  function signRect(camera, W, H) {   // the sign's rectangle on the screen, or null when it is behind the eye
    if (!sign.visible) return null;
    sign.updateMatrixWorld(true); const v = new T.Vector3(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, front = 0;
    for (const [lx, ly] of [[-FW / 2, POST], [FW / 2, POST], [-FW / 2, POST + FH], [FW / 2, POST + FH]]) {
      v.set(lx, ly, 0.9); sign.localToWorld(v); v.project(camera); if (v.z < 1) front++;
      const px = (v.x * 0.5 + 0.5) * W, py = (-v.y * 0.5 + 0.5) * H; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    if (front < 4) return null;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = Math.max((x1 - x0) / 2, 22), hh = Math.max((y1 - y0) / 2, 22);
    return [cx - hw, cy - hh, cx + hw, cy + hh];
  }
  function hitSign(camera, W, H, px, py) { const r = signRect(camera, W, H); return !!r && px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]; }

  function info() {
    const bb = signSpot ? Object.assign({ scale: signScale, width: FW, height: FH, postHeight: POST, visible: sign.visible }, signSpot) : null;
    return { flags: flags.length, cells: cellTris / (N * N * 2), triangles: cellTris + ringTris + (flags.length * 2) + SIGN_TRIS, billboard: bb, programs: 2 };
  }
  function dispose() { scene.remove(group); group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); for (const m of [matCells, matRing, matPosts, matHalo, matEmoji, matFace]) m.dispose(); atlasTex.dispose(); faceTex.dispose(); for (const p of pills) p.root.remove(); pills.length = 0; }
  return {
    setCells, setFlags, setSelected, placeSign, setSignFace, setTone, beforeRender, layoutPills, hitFlag, hitSign, signRect, info, dispose,
    flagList: () => flags.map(f => ({ id: f.id, x: f.x, y: f.y, emoji: f.emoji, name: f.name })), faceData: () => faceData,
    flagScreen: () => flags.map((f, i) => ({ id: f.id, x: sx[i], y: sy[i], r: sr[i], front: sz[i] < 1 })),   // (where each emoji is in the picture: for the checks)
    tone: () => ({ time: timeId, face: matFace.color.r, halo: matHalo.opacity, posts: matPosts.color.r, cells: matCells.color.r, haloShown: sign.children.some(m => m.material === matHalo && m.visible) }), signGroup: sign, faceCanvas: faceCv, pillCount: () => pills.filter(p => p.root.style.display !== 'none').length,
    atlasHasPixels: () => { const d = atlasCv.getContext('2d').getImageData(0, 0, 1024, 512).data; let n = 0; for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) n++; return n; }
  };
}
