// PART 1 of 5 (environment): textures drawn by code. No image files, so nothing to download
// or license. Every picture here is made on a canvas when the storefront opens.
import * as THREE from '../lib/three.js';

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function shade(hex, k) {
  const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString();
}
function wrap(c, rx = 1, ry = 1, aniso = 4) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso;
  return t;
}

// Wood planks, about 2 m x 2 m per tile.
export function woodTexture(base = '#b4834f', rx = 4, ry = 4, seed = 3) {
  const c = cv(512, 512), g = c.getContext('2d'), r = rng(seed), rows = 14, h = 512 / rows;
  for (let i = 0; i < rows; i++) {
    let x = -r() * 200;
    while (x < 512) {
      const len = 160 + r() * 220;
      g.fillStyle = shade(base, (r() - 0.5) * 0.09); g.fillRect(x, i * h, len, h - 1);
      g.strokeStyle = 'rgba(60,35,15,.16)'; g.lineWidth = 1;
      for (let k = 0; k < 4; k++) { const yy = i * h + 3 + r() * (h - 6); g.beginPath(); g.moveTo(x, yy); g.lineTo(x + len, yy + (r() - 0.5) * 3); g.stroke(); }
      g.fillStyle = 'rgba(20,10,0,.55)'; g.fillRect(x, i * h, 1.5, h);
      x += len;
    }
    g.fillStyle = 'rgba(20,10,0,.5)'; g.fillRect(0, i * h + h - 1, 512, 1);
  }
  return wrap(c, rx, ry);
}

// Speckled stone or concrete.
export function stoneTexture(base = '#8c8d90', rx = 4, ry = 4, seed = 5, grain = 0.05) {
  const c = cv(256, 256), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,' + (r() * grain * 2).toFixed(3) + ')' : 'rgba(0,0,0,' + (r() * grain * 3).toFixed(3) + ')';
    const s = 1 + r() * 3; g.fillRect(r() * 256, r() * 256, s, s);
  }
  return wrap(c, rx, ry);
}

// Dark asphalt with lighter chips.
export function asphaltTexture(rx = 10, ry = 10, seed = 11) {
  const S = 512, c = cv(S, S), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = '#3a3c41'; g.fillRect(0, 0, S, S);
  // (no wide patches: a tile this small repeats, and a patch then shows as a pattern from far away) the fine stone, then a few cracks
  for (let i = 0; i < 0; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,' + (0.025 + r() * 0.03).toFixed(3) + ')' : 'rgba(255,255,255,' + (0.012 + r() * 0.016).toFixed(3) + ')'; g.beginPath(); g.ellipse(r() * S, r() * S, 40 + r() * 120, 30 + r() * 90, r() * 3, 0, 6.3); g.fill(); }
  for (let i = 0; i < 9000; i++) {
    const v = 40 + r() * 80; g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 5) + ',' + (0.07 + r() * 0.16).toFixed(2) + ')';
    const s = 1 + (r() < 0.12 ? 1 : 0); g.fillRect(r() * S, r() * S, s, s);
  }
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1.1;
  for (let k = 0; k < 2; k++) { let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 14; j++) { x += (r() - 0.5) * 34; y += 8 + r() * 22; g.lineTo(x, y); } g.stroke(); }
  return wrap(c, rx, ry);
}

// Painted wall: flat colour with a little plaster noise.
export function plasterTexture(base = '#e8e3d9', rx = 3, ry = 2, seed = 7) {
  const c = cv(256, 256), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(' + (r() < 0.5 ? '255,255,255' : '0,0,0') + ',' + (r() * 0.02).toFixed(3) + ')'; g.fillRect(r() * 256, r() * 256, 2 + r() * 4, 2 + r() * 4); }
  return wrap(c, rx, ry);
}

// Soft dark spot, used as a fake shadow under cars and furniture.
export function blobTexture() {
  const c = cv(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,.62)'); gr.addColorStop(0.55, 'rgba(0,0,0,.34)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// The dark patch under a car where the ground gets almost no light from the sky: a soft rounded rectangle the size of the car, darkest under the
// middle, with a firmer dark spot under each tyre (the car's own length runs along the picture's width).
let contactTex = null;
export function contactTexture() {
  if (contactTex) return contactTex;
  const W = 256, H = 128, c = cv(W, H), g = c.getContext('2d');
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  // soft body shadow: nested rectangles, each a little smaller and a little darker
  for (let i = 0; i < 14; i++) { const k = i * 4.2; rr(10 + k, 10 + k * 0.55, W - 20 - k * 2, H - 20 - k * 1.1, Math.max(4, 26 - k * 0.7)); g.fillStyle = 'rgba(0,0,0,0.055)'; g.fill(); }
  // the tyres
  for (const [x, y] of [[0.2, 0.2], [0.2, 0.8], [0.79, 0.2], [0.79, 0.8]]) {
    const gr = g.createRadialGradient(x * W, y * H, 2, x * W, y * H, 22); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x * W - 24, y * H - 24, 48, 48);
  }
  contactTex = new THREE.CanvasTexture(c); contactTex.colorSpace = THREE.SRGBColorSpace; contactTex.anisotropy = 4;
  return contactTex;
}

// A soft round glow (white in the middle, clear at the edge), drawn once. Lamps and lit windows use it with additive blending.
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = cv(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.1, 'rgba(255,255,255,.8)'); gr.addColorStop(0.3, 'rgba(255,255,255,.26)');
  gr.addColorStop(0.62, 'rgba(255,255,255,.07)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

// A column of light that fades upward (white at the foot, clear at the top): the marker over the car you have picked.
let beamTex = null;
export function beamTexture() {
  if (beamTex) return beamTex;
  const c = cv(8, 128), g = c.getContext('2d'), gr = g.createLinearGradient(0, 128, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.35, 'rgba(255,255,255,.34)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
  beamTex = new THREE.CanvasTexture(c); beamTex.colorSpace = THREE.SRGBColorSpace; return beamTex;
}

// A sign: text with a glow. Returns { texture, aspect }.
export function signTexture(text, { color = '#ffffff', glow = '#ff6a2b', font = '800', pad = 36 } = {}) {
  const probe = cv(8, 8).getContext('2d'), size = 160;
  probe.font = font + ' ' + size + 'px system-ui, "Segoe UI", Arial, sans-serif';
  const w = Math.ceil(probe.measureText(text).width) + pad * 2, h = size + pad * 2;
  const k = Math.min(1, 2048 / w), c = cv(Math.ceil(w * k), Math.ceil(h * k)), g = c.getContext('2d');
  g.scale(k, k);
  g.font = font + ' ' + size + 'px system-ui, "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = glow; g.shadowBlur = 38; g.fillStyle = glow; g.fillText(text, w / 2, h / 2 + 6);
  g.shadowBlur = 16; g.fillText(text, w / 2, h / 2 + 6);
  g.shadowBlur = 0; g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { texture: t, aspect: w / h };
}

// A small price tag. Returns { texture, aspect }.
export function tagTexture(text, { bg = '#111318', fg = '#ffffff', border = '#ffffff55' } = {}) {
  const size = 64, probe = cv(8, 8).getContext('2d');
  probe.font = '800 ' + size + 'px system-ui, "Segoe UI", Arial, sans-serif';
  const w = Math.ceil(probe.measureText(text).width) + 56, h = size + 34, c = cv(w, h), g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.roundRect ? g.roundRect(2, 2, w - 4, h - 4, h / 2 - 2) : g.rect(2, 2, w - 4, h - 4); g.fill();
  g.strokeStyle = border; g.lineWidth = 3; g.stroke();
  g.font = '800 ' + size + 'px system-ui, "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { texture: t, aspect: w / h };
}

// A vertical colour gradient for the sky.
export function skyColors(top, mid, bottom) {
  return { top: new THREE.Color(top), mid: new THREE.Color(mid || bottom), bottom: new THREE.Color(bottom) };
}

// A little room made of colour, lit from a few panels, so glossy paint has something to reflect.
export function makeReflectionEnv(renderer, sky) {
  const scene = new THREE.Scene();
  const g = new THREE.SphereGeometry(50, 24, 16), n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = g.attributes.position.getY(i) / 50;
    if (y > 0) c.copy(sky.mid).lerp(sky.top, Math.pow(y, 0.7)); else c.copy(sky.mid).lerp(sky.bottom, Math.min(1, -y * 1.6));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const [x, y, z, w, h] of [[-18, 24, 10, 22, 8], [20, 20, -14, 18, 7], [0, 30, 0, 30, 4]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), panel); m.position.set(x, y, z); m.lookAt(0, 0, 0); m.material.color.setScalar(3); scene.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.02);
  pm.dispose();
  return rt.texture;
}
