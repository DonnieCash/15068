// PART 1 of 5 (environment): a storefront built from a description of its front: a clean, game-style model of a real building,
// made from a few measurements, colours and words, instead of a scan. No pictures, no files: every surface is drawn by code.
//   kind "facade":  a building front (wall, windows, doors, signs, a sidewalk and curb, lamps) and an open lot in front of it.
// Returns { group, nav, slots } like the other kinds.
//
// environment.json:
//   "kind": "facade",
//   "lot":    { "x0": 5.7, "x1": 30, "z0": -16, "z1": 16 },            the asphalt in front of the building (the curb stands at x0)
//   "walk":   [[x0, z0, x1, z1], ...],                                 where a visitor may walk (the sidewalk and the lot)
//   "facade": { "x": 4.0, "z0": -6.6, "z1": 6.6, "h": 4.3, "depth": 14, "wall": "#15161a", "sidewalk": 1.5,
//               "parts": [ ...see below... ], "lamps": [{ "x": 6.2, "z": -7.4, "h": 6.8, "color": "#ffd9a0" }] }
//   "slots":  [{ "id": "A1", "x": 8.2, "z": -7.5, "heading": 90 }, ...]
// The front faces +x; z runs along it; y is up. A part's "z" is its middle, "w" its width, "y" its bottom, "h" its height.
//   window        { type, z, w, y, h, frame, banner: { text, bg, ink, h }, lines: [text rows], glow: "#2fe060", neon: "OPEN" }
//   door          { type, z, w, h, frame, wrap: { bg: [top, bottom], lines: [{ text, size, color, stroke }], foot } }
//   sign          { type, z, y, w, h, bg, lines: [ { text, x, y, size, color, italic, weight } ], arc: "#a8d83a" }
//   overheadDoor  { type, z, w, h, recess, color, windows }
//   fascia        { type, z0, z1, y, h, bg, text, color, italic }
//   plaque        { type, z, y, text }
import * as THREE from '../lib/three.js';
import { NavGrid } from './nav.js';
import { asphaltTexture, glowTexture } from './textures.js';

const RAD = Math.PI / 180;
const FONT = '"Arial Black", "Segoe UI Black", Impact, system-ui, "Segoe UI", Arial, sans-serif';

function cv(w, h) { const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h)); return c; }
function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function tex(c, { repeat = false, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const std = (color, rough = 0.85, metal = 0, extra = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra));
const num = (v, d) => (isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

// ------------------------------------------------------------------------------------------------ textures
// Painted concrete block, 4 m wide and 4.4 m tall: blocks of 0.4 x 0.2 m in a running bond, painted joints, scuffs, and dust toward the ground.
// Returns { map, bump }: the colour picture and a height picture (grooves and joints dark) that lets the sun pick out the relief.
function blockTexture(base, seed = 3, pattern = 'block') {
  const W = 1024, H = 1100, c = cv(W, H), g = c.getContext('2d'), r = rng(seed), bw = W / 10, bh = H / 22;
  const bc = cv(W, H), b = bc.getContext('2d');
  const height = t => { t.colorSpace = THREE.NoColorSpace; return t; };
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  b.fillStyle = '#a4a4a4'; b.fillRect(0, 0, W, H);
  if (pattern !== 'block') {
    // cladding: panels with a groove between them (1.2 m wide, 1.1 m tall), a faint stain, dust toward the ground
    for (let k = 0; k < 1800; k++) { const lite = r() < 0.5, a = (r() * 0.05).toFixed(3), s = 1 + r() * 3, x = r() * W, y = r() * H; g.fillStyle = (lite ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + a + ')'; g.fillRect(x, y, s, s); b.fillStyle = (lite ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + (a * 1.6).toFixed(3) + ')'; b.fillRect(x, y, s, s); }
    if (pattern === 'panel') {
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; b.lineWidth = 6;
      const lines = [];
      for (let i = 0; i <= 4; i++) lines.push([0, i * H / 4, W, i * H / 4]);
      for (let i = 0; i <= 3; i++) lines.push([i * W / 3.333, 0, i * W / 3.333, H]);
      for (const [x0, y0, x1, y1] of lines) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); b.strokeStyle = '#2c2c2c'; b.beginPath(); b.moveTo(x0, y0); b.lineTo(x1, y1); b.stroke(); b.strokeStyle = '#c8c8c8'; b.lineWidth = 2; b.beginPath(); b.moveTo(x0 + (y0 === y1 ? 0 : 5), y0 + (y0 === y1 ? 5 : 0)); b.lineTo(x1 + (y0 === y1 ? 0 : 5), y1 + (y0 === y1 ? 5 : 0)); b.stroke(); b.lineWidth = 6; }
    }
    const dust0 = g.createLinearGradient(0, H * 0.6, 0, H); dust0.addColorStop(0, 'rgba(90,96,108,0)'); dust0.addColorStop(1, 'rgba(90,96,108,.28)'); g.fillStyle = dust0; g.fillRect(0, H * 0.6, W, H * 0.4);
    return { map: tex(c, { repeat: true, aniso: 8 }), bump: height(tex(bc, { repeat: true, aniso: 8 })) };
  }
  for (let row = 0; row < 22; row++) {
    const off = (row % 2) * bw / 2;
    for (let i = -1; i <= 10; i++) {
      const v = Math.round(r() * 44), hv = 150 + Math.round(r() * 46);
      g.fillStyle = 'rgba(' + (v + 26) + ',' + (v + 28) + ',' + (v + 36) + ',' + (0.2 + r() * 0.34).toFixed(2) + ')';
      g.fillRect(i * bw + off + 3, row * bh + 3, bw - 6, bh - 6);
      b.fillStyle = 'rgb(' + hv + ',' + hv + ',' + hv + ')'; b.fillRect(i * bw + off + 4, row * bh + 4, bw - 8, bh - 8);   // every block a little proud by its own amount
    }
  }
  g.strokeStyle = 'rgba(120,128,144,.55)'; g.lineWidth = 3; b.strokeStyle = '#2a2a2a'; b.lineWidth = 6;
  for (let row = 0; row <= 22; row++) { g.beginPath(); g.moveTo(0, row * bh); g.lineTo(W, row * bh); g.stroke(); b.beginPath(); b.moveTo(0, row * bh); b.lineTo(W, row * bh); b.stroke(); }
  for (let row = 0; row < 22; row++) { const off = (row % 2) * bw / 2; for (let i = -1; i <= 10; i++) { g.beginPath(); g.moveTo(i * bw + off, row * bh); g.lineTo(i * bw + off, (row + 1) * bh); g.stroke(); b.beginPath(); b.moveTo(i * bw + off, row * bh); b.lineTo(i * bw + off, (row + 1) * bh); b.stroke(); } }
  for (let k = 0; k < 2600; k++) { g.fillStyle = 'rgba(190,196,210,' + (r() * 0.16).toFixed(3) + ')'; const s = 1 + r() * 3; g.fillRect(r() * W, r() * H, s, s * (0.6 + r())); }
  const dust = g.createLinearGradient(0, H * 0.45, 0, H); dust.addColorStop(0, 'rgba(120,128,146,0)'); dust.addColorStop(1, 'rgba(120,128,146,.3)');
  g.fillStyle = dust; g.fillRect(0, H * 0.45, W, H * 0.55);
  return { map: tex(c, { repeat: true, aniso: 8 }), bump: height(tex(bc, { repeat: true, aniso: 8 })) };
}

// ---- ground and plants (drawn, tiled; every edge wraps so the tiles meet)
function wrapAt(S, x, y, rad, draw) { for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) if (x + dx > -rad && x + dx < S + rad && y + dy > -rad && y + dy < S + rad) draw(x + dx, y + dy); }
// dormant lawn: tan and olive, flecked with blades
function grassTexture(seed = 11) {
  const S = 512, c = cv(S, S), g = c.getContext('2d'), r = rng(seed), bc = cv(S, S), b = bc.getContext('2d');
  g.fillStyle = '#74704c'; g.fillRect(0, 0, S, S); b.fillStyle = '#909090'; b.fillRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) {
    const x = r() * S, y = r() * S, rad = 30 + r() * 80, dark = r() < 0.5;
    wrapAt(S, x, y, rad, (px, py) => { const gr = g.createRadialGradient(px, py, 0, px, py, rad); gr.addColorStop(0, dark ? 'rgba(48,54,32,.38)' : 'rgba(160,148,96,.30)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px - rad, py - rad, rad * 2, rad * 2); });
  }
  for (let i = 0; i < 9000; i++) {
    const x = r() * S, y = r() * S, lite = r() < 0.5, dx = (r() - 0.5) * 4, dy = -3 - r() * 5;
    const col = lite ? 'rgba(168,156,102,' + (0.15 + r() * 0.3).toFixed(2) + ')' : 'rgba(52,60,34,' + (0.2 + r() * 0.3).toFixed(2) + ')';
    wrapAt(S, x, y, 8, (px, py) => { g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(px + dx, py + dy); g.stroke(); b.strokeStyle = lite ? '#c4c4c4' : '#4a4a4a'; b.beginPath(); b.moveTo(px, py); b.lineTo(px + dx, py + dy); b.stroke(); });
  }
  const bump = tex(bc, { repeat: true, aniso: 8 }); bump.colorSpace = THREE.NoColorSpace;
  return { map: tex(c, { repeat: true, aniso: 8 }), bump };
}
// evergreen foliage: mottled green with lighter and darker leaf flecks
function leafTexture(seed = 5, base = '#2f4b2c') {
  const S = 256, c = cv(S, S), g = c.getContext('2d'), r = rng(seed), bc = cv(S, S), b = bc.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, S, S); b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
  for (let i = 0; i < 1800; i++) {
    const x = r() * S, y = r() * S, a = r() * 6.3, l = 3 + r() * 6, lite = r() < 0.45, v = 0.2 + r() * 0.35;
    wrapAt(S, x, y, 10, (px, py) => {
      g.strokeStyle = lite ? 'rgba(120,160,84,' + v.toFixed(2) + ')' : 'rgba(10,26,12,' + v.toFixed(2) + ')'; g.lineWidth = 2; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke();
      b.strokeStyle = lite ? '#d0d0d0' : '#303030'; b.lineWidth = 2; b.beginPath(); b.moveTo(px, py); b.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); b.stroke();
    });
  }
  const bump = tex(bc, { repeat: true, aniso: 4 }); bump.colorSpace = THREE.NoColorSpace;
  return { map: tex(c, { repeat: true, aniso: 4 }), bump };
}
// What a lot's surface carries that a repeating picture cannot: patched seams, cracks, oil under the engine bays, tyre marks down the aisles, a drain.
// One picture for the whole lot (x0..x1 by z0..z1 metres), laid over the asphalt as a see-through layer.
function lotDetailTexture(L, slots, seed = 9) {
  // drawn in a 2048 square of numbers, kept as a 1024 square of pixels (3 cm a pixel: enough for a crack, and a quarter of the memory)
  const W = 2048, H = 2048, c = cv(1024, 1024), g = c.getContext('2d'), r = rng(seed), lw = L.x1 - L.x0, ld = L.z1 - L.z0;
  const px = x => (x - L.x0) / lw * W, pz = z => (z - L.z0) / ld * H, sx = W / lw, sz = H / ld;
  g.scale(0.5, 0.5);
  g.lineCap = 'round'; g.lineJoin = 'round';
  // two patched strips (a utility trench and a pothole repair): a slightly different black with a hard edge
  for (const [x, z, w, h, d] of [[L.x0 + lw * 0.42, L.z0 + ld * 0.12, 1.1, ld * 0.62, 0.22], [L.x0 + lw * 0.72, L.z0 + ld * 0.72, 3.2, 2.4, 0.18]]) {
    g.fillStyle = 'rgba(8,9,12,' + d + ')'; g.fillRect(px(x), pz(z), w * sx, h * sz); g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 3; g.strokeRect(px(x), pz(z), w * sx, h * sz);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 6; g.strokeRect(px(x) - 4, pz(z) - 4, w * sx + 8, h * sz + 8);
  }
  // tyre marks: pairs of faint dark lines along the aisles, wearing away toward the ends
  for (const [x, a, b2] of [[L.x0 + lw * 0.45, L.z0 + 1, L.z1 - 1], [L.x0 + lw * 0.55, L.z0 + 2, L.z1 - 2]]) for (const off of [-0.8, 0.8]) {
    g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 0.22 * sx; g.beginPath(); let xx = x + off; g.moveTo(px(xx), pz(a));
    for (let z = a; z < b2; z += 1.2) { xx += (r() - 0.5) * 0.06; g.lineTo(px(xx), pz(z)); } g.stroke();
  }
  // oil under the engine bays: a dark stain with a rainbow-less sheen, two or three drips round the middle of the bay
  for (const s of slots || []) {
    if (r() < 0.35) continue;
    const ex = s.x + (r() - 0.5) * 1.1, ez = s.z + (r() - 0.5) * 0.7;
    for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
      const x = px(ex + (r() - 0.5) * 0.5), z = pz(ez + (r() - 0.5) * 0.4), rad = (0.12 + r() * 0.28) * sx, gr = g.createRadialGradient(x, z, 0, x, z, rad);
      gr.addColorStop(0, 'rgba(6,5,5,' + (0.35 + r() * 0.3).toFixed(2) + ')'); gr.addColorStop(0.6, 'rgba(6,5,5,.18)'); gr.addColorStop(1, 'rgba(6,5,5,0)'); g.fillStyle = gr; g.fillRect(x - rad, z - rad, rad * 2, rad * 2);
    }
  }
  // cracks: branching hairlines that wander across the lot, a few wider
  function crack(x, z, ang, len, wd, depth) {
    g.lineWidth = wd; g.strokeStyle = 'rgba(0,0,0,' + (0.4 + r() * 0.3).toFixed(2) + ')'; g.beginPath(); g.moveTo(x, z);
    for (let i = 0; i < len; i += 8) { ang += (r() - 0.5) * 0.5; x += Math.cos(ang) * 8; z += Math.sin(ang) * 8; g.lineTo(x, z); }
    g.stroke();
    if (depth > 0 && r() < 0.8) crack(x, z, ang + (r() < 0.5 ? 0.9 : -0.9), len * 0.5, Math.max(1, wd * 0.6), depth - 1);
  }
  for (let i = 0; i < 9; i++) crack(r() * W, r() * H, r() * 6.3, 160 + r() * 360, 1.5 + r() * 1.5, 2);
  // a storm drain: a steel grate in a concrete frame
  const dx = px(L.x0 + lw * 0.62), dz = pz(L.z0 + ld * 0.5), gw = 0.9 * sx, gh = 0.55 * sz;
  g.fillStyle = 'rgba(86,88,92,.95)'; g.fillRect(dx - gw / 2 - 5, dz - gh / 2 - 5, gw + 10, gh + 10); g.fillStyle = 'rgba(10,10,12,.96)'; g.fillRect(dx - gw / 2, dz - gh / 2, gw, gh);
  g.strokeStyle = 'rgba(120,122,128,.9)'; g.lineWidth = 3; for (let i = 1; i < 9; i++) { const x = dx - gw / 2 + i * gw / 9; g.beginPath(); g.moveTo(x, dz - gh / 2); g.lineTo(x, dz + gh / 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// Poured concrete with joints every 1.5 m: 3 m x 3 m.
function concreteTexture(base, seed = 5) {
  const S = 512, c = cv(S, S), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (let k = 0; k < 2400; k++) { g.fillStyle = (r() < 0.5 ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + (r() * 0.1).toFixed(3) + ')'; const s = 1 + r() * 3; g.fillRect(r() * S, r() * S, s, s); }
  for (let k = 0; k < 7; k++) { g.fillStyle = 'rgba(0,0,0,' + (0.03 + r() * 0.05).toFixed(3) + ')'; g.beginPath(); g.ellipse(r() * S, r() * S, 30 + r() * 80, 20 + r() * 50, r() * 3, 0, 6.3); g.fill(); }
  g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3; g.strokeRect(1, 1, S - 2, S - 2); g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
  return tex(c, { repeat: true, aniso: 8 });
}

function drawText(g, t, W, H) {
  if (!t || t.text == null || String(t.text) === '') return;       // no words, nothing drawn (not the word "undefined")
  t = Object.assign({}, t, { text: String(t.text) });
  let px = num(t.size, 0.2) * H;
  const fontOf = p => (t.italic ? 'italic ' : '') + (t.weight || 900) + ' ' + p + 'px ' + (t.font || FONT);
  g.font = fontOf(px);
  // a line never runs wider than the panel: it is set smaller until it fits
  const maxW = num(t.maxW, 0.94) * W, wide = g.measureText(t.text).width;
  if (wide > maxW) { px *= maxW / wide; g.font = fontOf(px); }
  g.textAlign = t.align || 'center'; g.textBaseline = 'middle';
  const x = num(t.x, 0.5) * W, y = num(t.y, 0.5) * H;
  if (t.stroke) { g.lineWidth = px * num(t.strokeW, 0.14); g.strokeStyle = t.stroke; g.lineJoin = 'round'; g.strokeText(t.text, x, y); }
  if (t.glow) { g.shadowColor = t.glow; g.shadowBlur = px * 0.5; }
  g.fillStyle = t.color || '#ffffff'; g.fillText(t.text, x, y);
  g.shadowBlur = 0;
}

// A colour the canvas will take, or the fallback. A gradient stop THROWS on a colour it cannot read, which used to lose the whole space over one typo in a JSON file.
let colourProbe = null;
function okColour(c, fallback) {
  if (typeof c !== 'string' || !c.trim()) return fallback;
  if (!colourProbe) colourProbe = cv(1, 1).getContext('2d');
  colourProbe.fillStyle = '#010203'; colourProbe.fillStyle = c;
  return colourProbe.fillStyle !== '#010203' ? c : fallback;       // an unreadable colour leaves the probe as it was
}
const listOf = v => (Array.isArray(v) ? v : []);

// A sign's picture. A business supplies its own logo as a picture of its own (`logo: { src, x, y, w, h }`, fractions of the sign, relative to its environment
// file): the framework draws no business's mark. `arc` (an accent colour) draws two plain slanted stripes at the left edge, a generic bit of sign design.
// The sign is drawn at once and drawn again, with the logo under the text, when the picture arrives.
function signTexture(p, W, H, baseUrl) {
  const c = cv(W, H), g = c.getContext('2d'), t = tex(c);
  const paint = logo => {
    g.fillStyle = okColour(p.bg, '#0b0c0e'); g.fillRect(0, 0, W, H);
    if (logo && p.logo) g.drawImage(logo, num(p.logo.x, 0) * W, num(p.logo.y, 0) * H, num(p.logo.w, 1) * W, num(p.logo.h, 1) * H);
    if (p.arc) {
      g.fillStyle = okColour(p.arc, '#cfcfcf'); const sw = W * 0.012, sk = H * 0.16;
      for (let i = 0; i < 2; i++) { const x = W * (0.035 + i * 0.03); g.beginPath(); g.moveTo(x + sk, H * 0.16); g.lineTo(x + sk + sw, H * 0.16); g.lineTo(x + sw, H * 0.84); g.lineTo(x, H * 0.84); g.closePath(); g.fill(); }
    }
    for (const l of listOf(p.lines)) if (l && typeof l === 'object') drawText(g, l, W, H);
  };
  paint(null);
  if (p.logo && typeof p.logo.src === 'string') {
    let src = ''; try { src = new URL(p.logo.src, baseUrl || location.href).href; } catch (e) { src = ''; }
    if (src) { const im = new Image(); im.onload = () => { paint(im); t.needsUpdate = true; document.dispatchEvent(new CustomEvent('nks:changed')); }; im.onerror = () => console.warn('[nks] a sign\'s logo picture did not load: ' + src); im.src = src; }
  }
  return t;
}

function wrapTexture(p, W, H) {
  const c = cv(W, H), g = c.getContext('2d'), bg = (Array.isArray(p.bg) ? p.bg : typeof p.bg === 'string' ? [p.bg] : ['#dcdcdc', '#b8b8b8']).slice(0, 2);
  const b0 = okColour(bg[0], '#dcdcdc'), b1 = okColour(bg[1], b0);
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, b0); gr.addColorStop(1, b1); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  listOf(p.lines).forEach((t, i) => { if (t && typeof t === 'object') drawText(g, Object.assign({ x: 0.5, y: 0.12 + i * 0.145, size: 0.15, color: '#ffffff', stroke: '#111', strokeW: 0.16, italic: false }, t), W, H); });
  if (p.foot) drawText(g, { text: p.foot, x: 0.5, y: 0.88, size: 0.09, color: '#202020', italic: true }, W, H);
  return tex(c);
}

function windowTexture(p, W, H) {
  const c = cv(W, H), g = c.getContext('2d');
  g.fillStyle = '#0a100e'; g.fillRect(0, 0, W, H);
  // the right-hand pane glows (a lit interior: nothing of the inside is drawn, only a soft colour)
  const glow = okColour(p.glow, '#ffb36b'), gr = g.createRadialGradient(W * 0.76, H * 0.38, 4, W * 0.76, H * 0.38, W * 0.34);
  gr.addColorStop(0, glow); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = 0.55; g.fillStyle = gr; g.fillRect(W * 0.5, 0, W * 0.5, H); g.globalAlpha = 1;
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, 'rgba(120,150,190,.18)'); sky.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  listOf(p.lines).forEach((t, i) => { if (t) drawText(g, Object.assign({ x: i < 2 ? 0.25 : 0.75, y: 0.32 + (i % 2) * 0.2, size: 0.085, color: '#f2f4f0', italic: true, weight: 800 }, typeof t === 'string' ? { text: t } : t), W, H); });
  if (p.neon) drawText(g, { text: p.neon, x: 0.75, y: 0.12, size: 0.11, color: '#ffffff', glow: glow, weight: 700, italic: false, font: 'system-ui, "Segoe UI", Arial, sans-serif' }, W, H);
  if (p.banner && typeof p.banner === 'object') {
    const b = p.banner, bh = num(b.h, 0.3) * H;
    g.fillStyle = okColour(b.bg, '#e9e9e4'); g.fillRect(0, H - bh, W, bh);
    drawText(g, { text: b.text, x: 0.5, y: 1 - (bh / H) / 2, size: (bh / H) * 0.78, color: okColour(b.ink, '#101410'), italic: true }, W, H);
  }
  return tex(c);
}

function overheadTexture(color, W, H, rows) {
  const c = cv(W, H), g = c.getContext('2d'), base = new THREE.Color(color);
  g.fillStyle = '#' + base.getHexString(); g.fillRect(0, 0, W, H);
  for (let i = 0; i < rows; i++) {
    const y0 = i * H / rows, y1 = (i + 1) * H / rows;
    const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, 'rgba(255,255,255,.07)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.22)');
    g.fillStyle = gr; g.fillRect(0, y0, W, y1 - y0);
    g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = Math.max(2, H / 160); g.beginPath(); g.moveTo(0, y1); g.lineTo(W, y1); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y1 + 3); g.lineTo(W, y1 + 3); g.stroke();
  }
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; for (const x of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(x * W, 0); g.lineTo(x * W, H); g.stroke(); }
  return tex(c);
}

// ------------------------------------------------------------------------------------------------ geometry helpers
// UVs from the world position, so a texture lines up across separate pieces of one wall: u along the wall (z or x), v up (y)
function worldUV(mesh, su, sv) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv; mesh.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    const ax = Math.abs(n.getX(i)), az = Math.abs(n.getZ(i));
    uv.setXY(i, (ax > 0.5 ? v.z : v.x + (az > 0.5 ? 0 : v.z * 0.37)) / su, v.y / sv);
  }
  uv.needsUpdate = true;
}
function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }
// a flat panel facing +x, `off` metres in front of the wall plane
function panel(w, h, mat, X, off, z, yMid) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.y = Math.PI / 2; m.position.set(X + off, yMid, z); return m; }
function cyl(r, h, mat, x, y, z, seg = 10) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y, z); return m; }

// a wall light over a door: a housing on the wall with a lit lens facing down (halo and a pool of light on the ground at dusk)
function wallPack(group, X, z, y, halos, spots) {
  const body = std('#1b1d22', 0.5, 0.5);
  group.add(box(0.2, 0.22, 0.52, body, X + 0.1, y, z), box(0.3, 0.05, 0.56, body, X + 0.16, y - 0.12, z));
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.18), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3d6'), toneMapped: false }));
  lens.rotation.x = Math.PI / 2; lens.position.set(X + 0.16, y - 0.148, z); group.add(lens);
  halos.push([X + 0.2, y - 0.2, z, '#ffe2b0', 2.2]);
  spots.push({ p: [X + 0.2, y - 0.2, z], t: [X + 2.6, 0, z], color: '#ffe6bf', i: 260, d: 14, angle: 0.95 });
}

// the things a real building front has that a drawing leaves out: downspouts, wall lights over the doors, a camera, a meter box with its pipe,
// a canopy over the entrance. Placed from the front's own measurements; "details": false leaves them out.
function frontDetails(group, G, halos, spots) {
  const { X, z0, z1, H, parts } = G, steel = std('#868a90', 0.42, 0.78), dark = std('#1b1d22', 0.5, 0.5), white = std('#d9dcde', 0.4, 0.2);
  for (const zz of [z0 + 0.2, z1 - 0.2]) {
    group.add(cyl(0.045, H + 0.12, steel, X + 0.075, (H + 0.12) / 2, zz), box(0.1, 0.12, 0.12, steel, X + 0.07, H + 0.02, zz));
    group.add(cyl(0.06, 0.26, steel, X + 0.075, 0.13, zz, 12));
  }
  for (const p of parts) {
    if (p.type === 'overheadDoor') wallPack(group, X, p.z, H - 0.34, halos, spots);
    if (p.type === 'door' && num(p.w, 1) > 0.7) {
      const dw = num(p.w, 1), dh = num(p.h, 2.2), z = num(p.z, 0);
      group.add(box(0.9, 0.09, dw + 0.5, dark, X + 0.45, dh + 0.28, z), box(0.05, 0.2, dw + 0.5, dark, X + 0.9, dh + 0.2, z));
      for (const s of [-1, 1]) group.add(cyl(0.012, 0.3, steel, X + 0.82, dh + 0.1, z + s * (dw / 2 + 0.2), 6));
      wallPack(group, X, z + dw / 2 + 0.7, dh + 0.55, halos, spots);
    }
  }
  group.add(box(0.12, 0.12, 0.36, white, X + 0.3, H - 0.62, z1 - 0.55), box(0.3, 0.05, 0.05, dark, X + 0.15, H - 0.58, z1 - 0.55));
  group.add(box(0.24, 0.62, 0.4, std('#8e9195', 0.5, 0.5), X + 0.12, 1.4, z1 - 0.62), cyl(0.026, H - 1.95, steel, X + 0.045, 1.72 + (H - 1.95) / 2, z1 - 0.62, 8));
}

// ------------------------------------------------------------------------------------------------ the building
function buildFront(F, group, opts) {
  const X = num(F.x, 4), z0 = num(F.z0, -6.6), z1 = num(F.z1, 6.6), H = num(F.h, 4.3), D = num(F.depth, 14), T = 0.6;
  const wt = blockTexture(F.wall || '#15161a', 3, F.pattern || 'block'); wt.map.anisotropy = wt.bump.anisotropy = opts.anisotropy || 4;
  const wall = new THREE.MeshStandardMaterial({ map: wt.map, bumpMap: wt.bump, bumpScale: 2.2, roughness: 0.92, metalness: 0 });
  const dark = std('#0c0d10', 0.55, 0.35), trim = std('#1b1d22', 0.5, 0.5);
  const parts = (Array.isArray(F.parts) ? F.parts : []).filter(p => p && typeof p === 'object');   // a null or a number in the list is skipped, not fatal
  const blocks = [], halos = [], spots = [];
  const details = F.details !== false, plinthMat = std('#6a6c70', 0.93, 0, { map: concreteTexture('#74777c', 8) });
  const piece = (za, zb, ya, yb, depth = T) => {
    if (zb - za < 0.01 || yb - ya < 0.01) return;
    const m = box(depth, yb - ya, zb - za, wall, X - depth / 2, (ya + yb) / 2, (za + zb) / 2); group.add(m); worldUV(m, 4, 4.4);
    // the concrete the wall stands on, a little proud of the face
    if (details && ya < 0.01) { const pl = box(0.07, 0.3, zb - za, plinthMat, X + 0.035, 0.15, (za + zb) / 2); group.add(pl); worldUV(pl, 3, 3); }
  };

  // the wall: whole pieces between the overhead doors (which stand back from the face), and a lintel over each
  const cuts = parts.filter(p => p.type === 'overheadDoor').map(p => ({ a: p.z - num(p.w, 2.7) / 2, b: p.z + num(p.w, 2.7) / 2, h: num(p.h, 3) })).sort((a, b) => a.a - b.a);
  let cursor = z0;
  for (const c of cuts) { piece(cursor, c.a, 0, H); piece(c.a, c.b, c.h, H); cursor = c.b; }
  piece(cursor, z1, 0, H);
  const body = box(D - T, H, z1 - z0, wall, X - T - (D - T) / 2, H / 2, (z0 + z1) / 2); group.add(body); worldUV(body, 4, 4.4);
  blocks.push([X - D, z0, X + 0.05, z1]);
  // roof and parapet
  const roofMat = std('#1a1b1f', 0.9);
  group.add(box(D + 0.4, 0.2, z1 - z0 + 0.4, roofMat, X - D / 2 + 0.1, H + 0.1, (z0 + z1) / 2));
  const cap = std('#25272d', 0.7, 0.2);
  group.add(box(0.5, 0.3, z1 - z0 + 0.5, cap, X - 0.05, H + 0.15, (z0 + z1) / 2), box(0.3, 0.3, z1 - z0 + 0.5, cap, X - D + 0.1, H + 0.15, (z0 + z1) / 2));
  for (const zz of [z0 - 0.05, z1 + 0.05]) group.add(box(D, 0.3, 0.3, cap, X - D / 2, H + 0.15, zz));
  group.add(box(2.2, 0.9, 1.6, std('#2a2d33', 0.6, 0.4), X - 6, H + 0.65, z0 + 3), box(1.4, 0.6, 1.2, std('#2a2d33', 0.6, 0.4), X - 8.5, H + 0.5, z1 - 3));

  // a part that cannot be built (a wrong kind of value in the file) is left out with a note in the console; the rest of the space still opens
  const sharedDoors = new Map();    // two doors alike share one picture
  for (const p of parts) try {
    const w = num(p.w, 1), h = num(p.h, 1), z = num(p.z, 0);
    if (p.type === 'window') {
      // pictures are at most 1024 px wide (about 2.5 cm a pixel at 420 px a metre on a 2.4 m window; the full 420 only paid for flat colour)
      const y = num(p.y, 0.95), fw = 0.09, PX = Math.min(420, 1024 / Math.max(0.5, w));
      const glass = new THREE.MeshStandardMaterial({ map: windowTexture(p, Math.round(w * PX), Math.round(h * PX)), roughness: 0.1, metalness: 0.55, envMapIntensity: 1.2, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.0 });
      glass.emissiveMap = glass.map; glass.emissiveIntensity = 0.55;
      group.add(panel(w, h, glass, X, 0.02, z, y + h / 2));
      const fr = std(p.frame || '#0a0b0d', 0.45, 0.6);
      group.add(box(0.12, fw, w + 0.2, fr, X + 0.06, y - fw / 2, z), box(0.12, fw, w + 0.2, fr, X + 0.06, y + h + fw / 2, z));
      for (const s of [-1, 1]) group.add(box(0.12, h + fw * 2, fw, fr, X + 0.06, y + h / 2, z + s * (w / 2 + fw / 2)));
      group.add(box(0.12, h, fw * 0.8, fr, X + 0.06, y + h / 2, z));
      group.add(box(0.14, 0.05, w + 0.3, std('#25272d', 0.7, 0.2), X + 0.08, y - fw - 0.025, z));   // the sill
      if (p.neon) { const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(okColour(p.glow, '#ffb36b')), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0.5 })); gl.scale.set(w * 0.7, h * 0.9, 1); gl.position.set(X + 0.2, y + h * 0.55, z + w * 0.24); gl.renderOrder = 4; gl.name = 'nks-neon'; group.add(gl); }
    } else if (p.type === 'door') {
      const dw = w, dh = h, PX = 380, frame = std(p.frame || '#0a0b0d', 0.4, 0.65);
      const leaf = new THREE.MeshStandardMaterial({ map: wrapTexture(p.wrap || {}, Math.round(dw * PX), Math.round(dh * PX)), roughness: 0.3, metalness: 0.2, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.28 });
      leaf.emissiveMap = leaf.map;
      group.add(panel(dw - 0.12, dh - 0.08, leaf, X, 0.05, z, dh / 2 + 0.02));
      const fw = 0.07;
      group.add(box(0.1, dh, fw, frame, X + 0.05, dh / 2, z - dw / 2), box(0.1, dh, fw, frame, X + 0.05, dh / 2, z + dw / 2), box(0.1, fw, dw + fw, frame, X + 0.05, dh, z));
      group.add(box(0.06, 0.5, 0.05, std('#15161a', 0.35, 0.8), X + 0.14, dh * 0.5, z + dw / 2 - 0.2));   // the pull handle
      group.add(box(0.5, 0.05, dw + 0.4, std('#35373d', 0.8), X + 0.25, 0.025, z));                          // the step
    } else if (p.type === 'sign') {
      const PX = Math.min(420, 1024 / Math.max(0.5, w)), W = Math.round(w * PX), Hh = Math.round(h * PX), y = num(p.y, 2.5);
      const mat = new THREE.MeshStandardMaterial({ map: signTexture(p, W, Hh, opts.baseUrl), roughness: 0.55, metalness: 0.1, emissive: new THREE.Color(0xffffff), emissiveIntensity: num(p.lit, 0.3) });
      mat.emissiveMap = mat.map;
      group.add(panel(w, h, mat, X, 0.095, z, y + h / 2));
      group.add(box(0.08, h + 0.1, w + 0.1, std('#08090b', 0.6, 0.3), X + 0.04, y + h / 2, z));
    } else if (p.type === 'overheadDoor') {
      const rec = num(p.recess, 0.25), PX = 200, rows = 4, dk = (p.color || '#26282d') + '|' + Math.round(w * PX) + '|' + Math.round(h * PX);
      if (!sharedDoors.has(dk)) sharedDoors.set(dk, overheadTexture(okColour(p.color, '#26282d'), Math.round(w * PX), Math.round(h * PX), rows));
      const leaf = new THREE.MeshStandardMaterial({ map: sharedDoors.get(dk), roughness: 0.55, metalness: 0.35 });
      group.add(panel(w, h, leaf, X, -rec, z, h / 2));
      const n = Math.max(0, Math.round(num(p.windows, 6)));
      if (n) {
        const ww = (w - 0.4) / n - 0.08, wm = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe3b5'), toneMapped: false });
        for (let i = 0; i < n; i++) group.add(panel(ww, 0.34, wm, X, -rec + 0.012, z - w / 2 + 0.24 + (i + 0.5) * (w - 0.4) / n, h * 0.8));
      }
      group.add(box(0.06, 0.1, w, std('#08090b', 0.6, 0.3), X - rec + 0.03, h + 0.05, z));
    } else if (p.type === 'fascia') {
      const za = num(p.z0, z0), zb = num(p.z1, z1), fw = zb - za, y = num(p.y, 3.05), PX = Math.min(300, 1024 / Math.max(0.5, fw)), c = cv(fw * PX, h * PX), g = c.getContext('2d'), fc = okColour(p.color, '#f2f2ee');
      g.fillStyle = okColour(p.bg, '#16181d'); g.fillRect(0, 0, c.width, c.height);
      drawText(g, { text: p.text || '', x: 0.5, y: 0.52, size: 0.66, color: fc, italic: p.italic !== false, glow: fc }, c.width, c.height);
      const mat = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.5, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.4 }); mat.emissiveMap = mat.map;
      group.add(panel(fw, h, mat, X, 0.03, (za + zb) / 2, y + h / 2));
    } else if (p.type === 'plaque' && String(p.text || '').trim()) {      // a house number: no number, no plaque
      const c = cv(96, 192), g = c.getContext('2d'); g.fillStyle = '#b08a3a'; g.fillRect(0, 0, 96, 192); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, 0, 96, 8);
      const chars = String(p.text).slice(0, 8).split(''); chars.forEach((ch, i) => drawText(g, { text: ch, x: 0.5, y: (i + 0.5) / chars.length, size: 0.26, color: '#1a1408', weight: 700, font: 'system-ui, Arial, sans-serif' }, 96, 192));
      group.add(panel(0.16, 0.42, new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.4, metalness: 0.5 }), X, 0.03, z, num(p.y, 1.5)));
    }
  } catch (e) { console.warn('[nks] a part of the building front was left out (' + (p && p.type) + '): ' + (e && e.message || e)); }
  // the sidewalk and the curb
  const sw = num(F.sidewalk, 1.5), conc = concreteTexture('#5b5e63'); conc.repeat.set((z1 - z0 + 20) / 3, sw / 3);
  const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.14, z1 - z0 + 20), new THREE.MeshStandardMaterial({ map: conc, roughness: 0.85 }));
  sidewalk.position.set(X + sw / 2, 0.07, (z0 + z1) / 2); sidewalk.name = 'nks-sidewalk'; group.add(sidewalk);
  group.add(box(0.2, 0.18, z1 - z0 + 20, std('#6a6d72', 0.8), X + sw + 0.1, 0.09, (z0 + z1) / 2));
  const lamps = [];
  for (const l of (Array.isArray(F.lamps) ? F.lamps : []).filter(l => l && typeof l === 'object')) {
    const lx = num(l.x, X + sw + 0.8), lz = num(l.z, 0), lh = num(l.h, 6.8), col = okColour(l.color, '#ffd9a0');
    group.add(box(0.14, lh, 0.14, std('#1c1e22', 0.5, 0.5), lx, lh / 2, lz), box(1.1, 0.1, 0.1, std('#1c1e22', 0.5, 0.5), lx - 0.5, lh, lz));
    group.add(box(0.55, 0.12, 0.3, new THREE.MeshBasicMaterial({ color: new THREE.Color(col), toneMapped: false }), lx - 1.0, lh - 0.06, lz));
    lamps.push([lx - 1.0, lh - 0.2, lz]); blocks.push([lx - 0.25, lz - 0.25, lx + 0.25, lz + 0.25]);
    spots.push({ p: [lx - 1.0, lh - 0.25, lz], t: [lx - 1.6, 0, lz], color: col, i: 900, d: 30, angle: 1.05 });
  }
  if (details) frontDetails(group, { X, z0, z1, H, parts }, halos, spots);
  return { blocks, lamps, halos, spots, X, sw };
}

// A string of pennants hung between two points: the cord sags along a parabola and a small triangle of coloured plastic hangs from it every half metre.
// One mesh for all the flags (vertex colours) and one line for the cord, however long the string.
function pennantString(s) {
  const a = new THREE.Vector3().fromArray((s.from || [0, 6, 0]).map(Number)), b = new THREE.Vector3().fromArray((s.to || [0, 6, 10]).map(Number));
  const len = a.distanceTo(b), n = Math.max(2, Math.round(len / num(s.gap, 0.52))), sag = num(s.sag, Math.max(0.3, len * 0.025));
  const colors = (Array.isArray(s.colors) && s.colors.length ? s.colors : ['#e8532b', '#f4f4f0', '#1b1d22']).map(c => new THREE.Color(c));
  const pt = t => new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -4 * sag * t * (1 - t), 0));
  const along = b.clone().sub(a).normalize(), pos = [], col = [], cord = [];
  for (let i = 0; i <= n; i++) { const p = pt(i / n); cord.push(p.x, p.y, p.z); }
  for (let i = 0; i < n; i++) {
    const p0 = pt(i / n), p1 = pt((i + 1) / n), m = p0.clone().add(p1).multiplyScalar(0.5), c = colors[i % colors.length];
    const q0 = p0.clone().addScaledVector(along, 0.05), q1 = p1.clone().addScaledVector(along, -0.05), tip = m.clone().add(new THREE.Vector3(0, -num(s.drop, 0.42), 0));
    for (const v of [q0, q1, tip]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const flags = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65, metalness: 0 }));
  flags.userData.noShadow = true;
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cord, 3));
  const line = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0x2a2b2e }));
  const grp = new THREE.Group(); grp.add(flags, line); return grp;
}

// a bare winter tree drawn as a silhouette (two crossed panels, cut out by the picture's own edges): trunk, then branches that fork
function treeTexture(seed) {
  const W = 256, H = 512, c = cv(W, H), g = c.getContext('2d'), r = rng(seed);
  g.lineCap = 'round'; g.strokeStyle = '#1b1713';
  function branch(x, y, ang, len, wd, depth) {
    const x2 = x + Math.sin(ang) * len, y2 = y - Math.cos(ang) * len;
    g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (depth <= 0 || len < 6) return;
    const n = depth > 3 ? 2 : 3;
    for (let i = 0; i < n; i++) branch(x2, y2, ang + (i - (n - 1) / 2) * (0.55 + r() * 0.4) + (r() - 0.5) * 0.3, len * (0.66 + r() * 0.16), Math.max(1, wd * 0.66), depth - 1);
  }
  branch(W / 2, H - 4, 0, 118, 11, 6);
  return tex(c);
}

// ------------------------------------------------------------------------------------------------ the whole space
export function buildFacade(env, opts = {}) {
  const group = new THREE.Group(), F = env.facade || {}, L = Object.assign({ x0: 5.7, x1: 30, z0: -16, z1: 16 }, env.lot || {});
  const front = buildFront(F, group, opts);
  // the slots, as numbers: one without a position is left out (it used to stop the whole space)
  const slotList = (Array.isArray(env.slots) ? env.slots : []).filter(s => s && typeof s === 'object' && isFinite(Number(s.x)) && isFinite(Number(s.z)));
  // the lot: dark asphalt, and a larger plane under it that fades into the haze (dormant lawn when the space has surroundings, else plain asphalt)
  const lw = L.x1 - L.x0, ld = L.z1 - L.z0, surround = env.surround !== false, cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, scenery = [];
  let farMat;
  if (surround) { const gt = grassTexture(); for (const t of [gt.map, gt.bump]) t.repeat.set(90, 90); farMat = new THREE.MeshStandardMaterial({ map: gt.map, bumpMap: opts.small ? null : gt.bump, bumpScale: 1.4, roughness: 1, color: 0xffffff }); }
  else farMat = new THREE.MeshStandardMaterial({ map: asphaltTexture(60, 60), roughness: 0.95, color: 0x8a8c90 });
  const far = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), farMat);
  far.rotation.x = -Math.PI / 2; far.position.set(cx, -0.02, cz); far.name = 'nks-far'; far.userData.grass = surround; group.add(far);
  const asp = asphaltTexture(lw / 4, ld / 4); asp.anisotropy = opts.anisotropy || 4;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(lw, ld), new THREE.MeshStandardMaterial({ map: asp, bumpMap: opts.small ? null : asp, bumpScale: 0.5, roughness: 0.9 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(cx, 0, cz); pad.name = 'nks-pad'; group.add(pad);
  pad.renderOrder = -1;     // drawn before the big lawn under it, so the lawn's pixels under the lot are thrown away by the depth test instead of shaded for nothing
  // wear that a repeating picture cannot show: seams, cracks, oil, tyre marks, a drain. Black marks on a see-through layer need no light of their own, so it is unlit
  // (a lit, transparent layer over the whole lot was a fifth of the frame on a fast graphics card).
  if (env.wear !== false) {
    const wear = new THREE.Mesh(new THREE.PlaneGeometry(lw, ld), new THREE.MeshBasicMaterial({ map: lotDetailTexture(L, slotList), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    wear.rotation.x = -Math.PI / 2; wear.position.set(cx, 0.005, cz); wear.name = 'nks-wear'; wear.userData.noShadow = true; group.add(wear);
  }
  group.add(new THREE.HemisphereLight(0xdbe8ff, 0x555a60, 1.0));
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.8); sun.position.set(14, 20, 12); group.add(sun);
  group.userData.lamps = front.lamps; group.userData.halos = front.halos; group.userData.spots = front.spots;
  if (surround) {
    // a curb round the three open sides of the lot, and a street beyond it
    const cm = std('#8b8e93', 0.9, 0, { map: concreteTexture('#8a8d92', 4) });
    for (const [w, d, x, z] of [[0.24, ld + 0.5, L.x1 + 0.12, cz], [lw + 0.5, 0.24, cx, L.z0 - 0.12], [lw + 0.5, 0.24, cx, L.z1 + 0.12]]) { const m = box(w, 0.16, d, cm, x, 0.08, z); group.add(m); worldUV(m, 3, 3); }
    const rx = L.x1 + 17, road = new THREE.Mesh(new THREE.PlaneGeometry(9, 400), new THREE.MeshStandardMaterial({ map: asphaltTexture(9 / 4, 100), roughness: 0.9 }));
    road.rotation.x = -Math.PI / 2; road.position.set(rx, -0.012, cz); road.userData.ground = true; group.add(road); scenery.push(road);
    const paint = (w, x, color) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 400), new THREE.MeshStandardMaterial({ color, roughness: 0.8 })); m.rotation.x = -Math.PI / 2; m.position.set(x, -0.006, cz); group.add(m); scenery.push(m); };
    paint(0.11, rx - 0.14, '#cfa92f'); paint(0.11, rx + 0.14, '#cfa92f'); paint(0.12, rx - 4.1, '#d8d8d2'); paint(0.12, rx + 4.1, '#d8d8d2');
  }
  scenery.push(far);
  group.userData.scenery = scenery;
  // painted bays: a line between neighbouring cars (the slots say where the cars stand)
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd9d7d0, roughness: 0.75 }), seen = new Set();
  for (const s of slotList) {
    if (s.flat || Math.abs(Math.sin(num(s.heading, 90) * RAD)) < 0.5) continue;
    const half = num(s.w, 2.5) / 2, sx = Number(s.x), sz = Number(s.z);
    for (const zz of [sz - half, sz + half]) { const k = sx.toFixed(1) + '|' + zz.toFixed(1); if (seen.has(k)) continue; seen.add(k); const ln = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 0.1), lineMat); ln.rotation.x = -Math.PI / 2; ln.position.set(sx, 0.012, zz); group.add(ln); }
  }
  // bare trees round the edge of the lot (late November)
  (Array.isArray(env.trees) ? env.trees : []).filter(t => t && typeof t === 'object').forEach((t, i) => {
    const th = num(t.h, 8), tm = new THREE.MeshStandardMaterial({ map: treeTexture(i + 3), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
    for (const a of [0, Math.PI / 2]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(th * 0.6, th), tm); m.position.set(num(t.x, 0), th / 2 - 0.1, num(t.z, 0)); m.rotation.y = a + i; group.add(m); }
  });
  // shrubs and evergreens: { x, z, r (radius), h (height), kind: "shrub" | "conifer" }. Smooth blobs with a leaf picture and its relief.
  const shrubList = (Array.isArray(env.shrubs) ? env.shrubs : []).filter(s => s && typeof s === 'object');
  const leaves = shrubList.length ? leafTexture(5) : null;
  if (leaves) {
    const leafMat = new THREE.MeshStandardMaterial({ map: leaves.map, bumpMap: opts.small ? null : leaves.bump, bumpScale: 2.5, roughness: 0.92 }), nr = rng(41);
    for (const s of shrubList) {
      const r = num(s.r, 0.8), h = num(s.h, r * 1.5), x = num(s.x, 0), z = num(s.z, 0);
      if (s.kind === 'conifer') {
        for (let i = 0; i < 3; i++) { const k = 1 - i * 0.26, cone = new THREE.Mesh(new THREE.ConeGeometry(r * k, h * 0.5, 14, 1), leafMat); cone.position.set(x, h * (0.25 + i * 0.27), z); cone.rotation.y = nr() * 6; group.add(cone); }
        group.add(cyl(0.07, h * 0.2, std('#3a2c20', 1), x, h * 0.08, z, 6));
      } else {
        const g = new THREE.SphereGeometry(1, 18, 12), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const k = 1 + 0.16 * Math.sin(p.getX(i) * 4.1 + p.getY(i) * 3.3 + z) * Math.cos(p.getZ(i) * 3.7 + x); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, leafMat); m.scale.set(r, h / 2, r); m.position.set(x, h * 0.46, z); group.add(m);
      }
    }
  }
  // poles and strings of pennants: the dealer's flags. poles: [{ x, z, h }]; pennants: [{ from: [x, y, z], to: [x, y, z], sag, colors: [...] }]
  for (const p of (Array.isArray(env.poles) ? env.poles : []).filter(p => p && typeof p === 'object')) {
    const h = num(p.h, 6.5), steel = std('#7a7e84', 0.45, 0.7);
    group.add(cyl(0.065, h, steel, num(p.x, 0), h / 2, num(p.z, 0), 8), cyl(0.1, 0.2, steel, num(p.x, 0), 0.1, num(p.z, 0), 10)); front.blocks.push([num(p.x, 0) - 0.2, num(p.z, 0) - 0.2, num(p.x, 0) + 0.2, num(p.z, 0) + 0.2]);
  }
  for (const s of (Array.isArray(env.pennants) ? env.pennants : []).filter(s => s && typeof s === 'object')) group.add(pennantString(s));

  const nav = new NavGrid(Math.min(L.x0, front.X) - 2, L.z0 - 2, 0.3, Math.round((L.x1 - Math.min(L.x0, front.X) + 4) / 0.3), Math.round((L.z1 - L.z0 + 4) / 0.3));
  for (const r of (Array.isArray(env.walk) ? env.walk : [[L.x0 + 0.4, L.z0 + 1, L.x1 - 1, L.z1 - 1]]).filter(r => Array.isArray(r) && r.length >= 4 && r.every(v => isFinite(Number(v))))) nav.fillRect(+r[0], +r[1], +r[2], +r[3], 0, true);
  nav.fillRect(front.X + 0.3, num(F.z0, -6.6) - 8, L.x0 + 0.5, num(F.z1, 6.6) + 8, 0, true);   // the sidewalk, and the step over the curb
  for (const b of front.blocks) nav.blockRect(b[0] - 0.2, b[1] - 0.2, b[2] + 0.2, b[3] + 0.2);
  const slots = slotList.map(s => ({ type: 'car', w: 3, h: 4.8, ...s, explicitY: s.y != null, y: s.y != null ? s.y : 0 }));
  return { group, nav, slots };
}
