// PART 1 of 5 (environment): shapes made by code. Original geometry, no files, no licences.
// A car is a side profile pushed out to the car's width, a cabin with glass, four wheels, lights.
// It is a stand-in that says "a sedan, in this colour" - the real photos carry the buying decision.
//
// Car frame: nose toward +x, width along z, up is y, ground at y = 0.
import * as THREE from '../lib/three.js';
import { blobTexture, contactTexture, glowTexture } from './textures.js';

// L length, W width, bl beltline, roof, wheel radius; cab = [rear base, rear roof, front roof, front base] along x.
export const BODIES = {
  sedan: { L: 4.75, W: 1.84, bl: 0.88, roof: 1.44, R: 0.34, cab: [-1.05, -0.64, 0.26, 0.98], wheels: [-1.45, 1.42] },
  hatch: { L: 4.15, W: 1.78, bl: 0.9, roof: 1.5, R: 0.33, cab: [-1.72, -1.42, 0.2, 0.86], wheels: [-1.22, 1.2] },
  coupe: { L: 4.5, W: 1.84, bl: 0.84, roof: 1.3, R: 0.34, cab: [-1.15, -0.55, 0.1, 0.92], wheels: [-1.38, 1.36] },
  suv: { L: 4.7, W: 1.92, bl: 0.98, roof: 1.74, R: 0.39, cab: [-2.05, -1.98, 0.5, 1.18], wheels: [-1.5, 1.46] },
  van: { L: 5.1, W: 1.96, bl: 0.96, roof: 1.96, R: 0.37, cab: [-2.42, -2.38, 1.05, 1.72], wheels: [-1.62, 1.6] },
  truck: { L: 5.5, W: 2.0, bl: 1.04, roof: 1.92, R: 0.42, cab: [-0.4, -0.36, 0.78, 1.32], wheels: [-1.72, 1.7] }
};
export function carDims(body) { return BODIES[body] || BODIES.sedan; }

const glass = new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.12, metalness: 0.6 });
const tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9, metalness: 0 });
const rim = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.28, metalness: 0.85 });
const dark = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.9, metalness: 0 });
const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3cf });
const tailMat = new THREE.MeshBasicMaterial({ color: 0xc41414 });
// the glow of a lit lamp: one soft additive picture per colour, shared by every car (a car only shows or hides its own sprites)
const glowMats = {};
export function lampGlow(color) {
  if (!glowMats[color]) glowMats[color] = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  return glowMats[color];
}
// one material per strength, so a shadow made with one opacity never changes another that was made earlier
const blobMats = new Map();
let blobTex = null;

export function blob(w, l, opacity = 1) {
  let mat = blobMats.get(opacity);
  if (!mat) {
    if (!blobTex) blobTex = blobTexture();
    mat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity });
    blobMats.set(opacity, mat);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.renderOrder = 1;
  m.userData.keep = true;   // stays when a real model replaces a stand-in car
  return m;
}

// the shadow where a car meets the ground (w across the picture = along the car, l = across the car)
const contactMat = new Map();
export function contactShadow(w, l, opacity = 0.9) {
  let mat = contactMat.get(opacity);
  if (!mat) { mat = new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, opacity }); contactMat.set(opacity, mat); }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.016; m.renderOrder = 1;
  m.userData.keep = true;
  return m;
}

function arch(shape, xc, R, ra, g) {
  const dx = Math.sqrt(ra * ra - (R - g) * (R - g));
  shape.lineTo(xc - dx, g);
  shape.absarc(xc, R, ra, Math.atan2(g - R, -dx) + 2 * Math.PI, Math.atan2(g - R, dx), true);
}

function extrude(shape, width, bevel = 0.05) {
  const d = Math.max(0.01, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 14 });
  geo.translate(0, 0, -d / 2);
  return geo;
}

function topY(cab, bl, roof, x) {
  const [a0, a1, b1, b0] = cab;
  if (x <= a0) return bl;
  if (x < a1) return bl + (roof - bl) * (x - a0) / (a1 - a0);
  if (x <= b1) return roof;
  if (x < b0) return roof - (roof - bl) * (x - b1) / (b0 - b1);
  return bl;
}

// spec: { body, color, scale }
export function makeCar(spec = {}) {
  const D = carDims(spec.body), { L, W, bl, roof, R, cab, wheels } = D;
  const isTruck = spec.body === 'truck';
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color || '#9aa3ad'), roughness: 0.3, metalness: 0.55, envMapIntensity: 1.1 });
  const car = new THREE.Group();
  const g = 0.2, ra = R + 0.08;

  // lower body
  const s = new THREE.Shape();
  s.moveTo(-L / 2 + 0.1, g);
  arch(s, wheels[0], R, ra, g);
  s.lineTo(wheels[1] - Math.sqrt(ra * ra - (R - g) * (R - g)), g);
  arch(s, wheels[1], R, ra, g);
  s.lineTo(L / 2 - 0.12, g);
  s.quadraticCurveTo(L / 2, g, L / 2, g + 0.2);
  s.lineTo(L / 2, bl * 0.7);
  s.quadraticCurveTo(L / 2 - 0.02, bl - 0.12, L / 2 - 0.3, bl - 0.06);
  s.lineTo(cab[3], bl + 0.02);
  s.lineTo(cab[0], bl + 0.02);
  const rearTop = isTruck ? bl + 0.02 : bl + 0.0;
  s.lineTo(-L / 2 + 0.2, rearTop);
  s.quadraticCurveTo(-L / 2, rearTop - 0.02, -L / 2, rearTop - 0.22);
  s.lineTo(-L / 2, g + 0.2);
  s.quadraticCurveTo(-L / 2, g, -L / 2 + 0.1, g);
  const lower = new THREE.Mesh(extrude(s, W, 0.07), paint);
  car.add(lower);

  // dark under the arches so you cannot see through the car
  for (const wx of wheels) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(ra * 2.1, R + 0.16, W - 0.44), dark);
    f.position.set(wx, (R + 0.16) / 2 + g * 0.5, 0); car.add(f);
  }

  // cabin
  const Wc = W * 0.88, cs = new THREE.Shape();
  cs.moveTo(cab[0], bl); cs.lineTo(cab[1], roof); cs.lineTo(cab[2], roof); cs.lineTo(cab[3], bl); cs.lineTo(cab[0], bl);
  const cabin = new THREE.Mesh(extrude(cs, Wc, 0.045), paint);
  cabin.position.y = 0.01; car.add(cabin);

  // side glass: two panes with a pillar between them
  const gap = 0.1, xm = (cab[1] + cab[2]) * 0.5 + (isTruck ? 0.1 : 0.05), inset = 0.075;
  const panes = isTruck ? [[cab[0] + 0.12, cab[3] - 0.05]] : [[cab[0] + 0.12, xm - gap / 2], [xm + gap / 2, cab[3] - 0.07]];
  for (const [x1, x2] of panes) {
    const sh = new THREE.Shape(), steps = 5, bot = bl + 0.1;
    sh.moveTo(x1, bot);
    sh.lineTo(x2, bot);
    for (let i = steps; i >= 0; i--) { const x = x1 + (x2 - x1) * i / steps; sh.lineTo(x, Math.max(bot + 0.12, topY(cab, bl, roof, x) - inset)); }
    const geo = new THREE.ShapeGeometry(sh);
    for (const side of [1, -1]) {
      const m = new THREE.Mesh(geo, glass);
      m.position.z = side * (Wc / 2 + 0.052); if (side < 0) m.rotation.y = Math.PI;
      if (side < 0) m.position.z = -(Wc / 2 + 0.052);
      car.add(m);
    }
  }
  // windshield and rear glass
  const quad = (a, b, c, d) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    geo.computeVertexNormals(); return geo;
  };
  const gw = Wc * 0.9 / 2, e = 0.045;
  const wsA = [cab[3] - 0.05, bl + 0.09, gw], wsB = [cab[2] + 0.02, roof - 0.07, gw];
  car.add(new THREE.Mesh(quad([wsA[0], wsA[1], -gw], [wsB[0], wsB[1], -gw], [wsB[0], wsB[1], gw], [wsA[0], wsA[1], gw]), new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.12, metalness: 0.6, side: THREE.DoubleSide })));
  const rg = Math.max(0.12, Math.abs(cab[0] - cab[1]));
  const rA = [cab[0] + 0.05, bl + 0.1], rB = [cab[1] + 0.02, roof - 0.07];
  car.add(new THREE.Mesh(quad([rA[0], rA[1], gw], [rB[0], rB[1], gw], [rB[0], rB[1], -gw], [rA[0], rA[1], -gw]), new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.12, metalness: 0.6, side: THREE.DoubleSide })));

  // truck bed: a dark floor inset in the rear deck
  if (isTruck) {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, W - 0.34), dark);
    bed.position.set(-L / 2 + 1.25, bl + 0.1, 0); car.add(bed);
  }

  // wheels
  for (const wx of wheels) for (const side of [1, -1]) {
    const w = new THREE.Group();
    const t = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.27, 28), tire); t.rotation.x = Math.PI / 2; w.add(t);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.62, R * 0.62, 0.285, 20), rim); r.rotation.x = Math.PI / 2; w.add(r);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.16, R * 0.16, 0.3, 10), dark); h.rotation.x = Math.PI / 2; w.add(h);
    w.position.set(wx, R, side * (W / 2 - 0.2)); car.add(w);
  }

  // lights, grille, mirrors
  for (const side of [1, -1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.34), headMat); hl.position.set(L / 2 - 0.03, bl * 0.72, side * (W / 2 - 0.3)); car.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.4), tailMat); tl.position.set(-L / 2 + 0.01, bl * 0.8, side * (W / 2 - 0.28)); car.add(tl);
    const mi = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.12), paint); mi.position.set(cab[3] - 0.05, bl + 0.14, side * (Wc / 2 + 0.1)); car.add(mi);
  }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.7), dark); grille.position.set(L / 2 - 0.02, bl * 0.56, 0); car.add(grille);
  const bump = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, W - 0.5), dark); bump.position.set(L / 2 - 0.04, g + 0.2, 0); car.add(bump);

  car.add(blob(L * 1.18, W * 1.35));

  // lamps that glow when the look says it is dusk or dark (a car with no look simply never shows them)
  const glows = [];
  for (const side of [1, -1]) {
    for (const [x, y, c, s] of [[L / 2 + 0.1, bl * 0.72, '#fff0c8', 1.15], [-L / 2 - 0.08, bl * 0.8, '#ff2a18', 0.8]]) {
      const sp = new THREE.Sprite(lampGlow(c)); sp.scale.set(s, s, 1); sp.position.set(x, y, side * (W / 2 - 0.3)); sp.renderOrder = 4; sp.visible = false; car.add(sp); glows.push(sp);
    }
  }

  const sc = Number(spec.scale) > 0 ? Number(spec.scale) : 1;
  car.scale.setScalar(sc);
  car.userData = { length: L * sc, width: W * sc, height: roof * sc, body: spec.body || 'sedan', setLights(on) { for (const g of glows) g.visible = !!on; } };
  if (spec.lights) car.userData.setLights(true);
  return car;
}
