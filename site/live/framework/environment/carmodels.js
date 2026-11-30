// PART 1 of 5 (environment): real 3D car models in place of the stand-in cars.
// A space can list car models (.glb files) by body kind ("sedan", "suv"...). Each car that has a model for
// its kind is rebuilt from it: turned so the nose points along +x, sized to the kind's length, set on the
// ground, and its paint recoloured to the car's own colour. A model that cannot be loaded leaves the
// stand-in car in place. The models are generic: they say "an SUV, in this colour", the photos say the rest.
//
// environment.json:
//   "carModels": {
//     "credits": ["Car models by ... (licence)"],
//     "types": {
//       "sedan": { "file": "model/cars/sedan.glb", "length": 4.8, "yaw": 0, "paint": ["Body"] },
//       "suv":   { "file": "model/cars/suv.glb" }
//     }
//   }
//   length: metres nose to tail (default: the kind's usual length). yaw: degrees to turn the model so its nose
//   points along +x (try 90, 180 or 270 if it drives sideways or backwards). paint: names (or parts of names)
//   of the model's paint materials; left out, the viewer guesses.
import * as THREE from '../lib/three.js';
import { loadGLB } from './glb.js';
import { lampGlow, contactShadow } from './models.js';

const RAD = Math.PI / 180;
const loaded = new Map();   // file address -> promise of { root, paint }

// Materials that are not paint, by name; and names that usually are.
const NOT_PAINT = /glass|window|windscreen|windshield|tire|tyre|wheel|rubber|light|lamp|disc|brake|plastic|interior|seat|grill|mirror|plate|licen|exhaust|trim|leather|carpet|emblem|logo|badge|(?:^|[^p])rim/i;
const FINISH = /chrome|black|metal|steel/i;     // a finish word means "not the paint", unless the name also says paint (Metallic_Paint, Car_Paint_Black)
const PAINT_HINT = /body|paint|exterior|shell|carpaint|car_paint|main|colou?r|primary/i;
const isPaint = n => PAINT_HINT.test(n) && !NOT_PAINT.test(n) && (!FINISH.test(n) || /paint/i.test(n));

export function normalizeCarModels(m, baseUrl) {
  if (!m || typeof m !== 'object' || !m.types || typeof m.types !== 'object') return null;
  const types = {};
  for (const [kind, c] of Object.entries(m.types)) {
    if (!c || typeof c.file !== 'string') continue;
    try { types[kind] = { url: new URL(c.file, baseUrl).href, urlSmall: typeof c.fileSmall === 'string' ? new URL(c.fileSmall, baseUrl).href : '', length: Number(c.length) > 0 ? Number(c.length) : 0, yaw: Number(c.yaw) || 0, paint: Array.isArray(c.paint) ? c.paint.map(String).filter(s => s.trim()) : null, scale: Number(c.scale) > 0 ? Number(c.scale) : 1 }; } catch (e) { /* skip a bad address */ }
  }
  if (!Object.keys(types).length) return null;
  return { types, credits: Array.isArray(m.credits) ? m.credits.map(s => String(s).slice(0, 160)).slice(0, 6) : [] };
}

// Loads one model file (once, however many cars use it) and works out which of its materials are paint.
// opts.small: a phone (or a small screen) takes the file named "fileSmall" when the space gives one: a car is 100 to 300 pixels wide there, so a model of a
// third of the triangles looks the same and a third of the bytes arrive
export function loadCarModel(cfg, opts = {}) {
  const url = opts.small && cfg.urlSmall ? cfg.urlSmall : cfg.url;
  if (!loaded.has(url)) {
    loaded.set(url, loadGLB(url, { anisotropy: opts.anisotropy }).then(root => ({ root: finishGlass(root), paint: findPaint(root, cfg.paint) })));
  }
  return loaded.get(url);
}

// Glass from a model is a see-through standard material; made again as a physical one it reflects the sky like glass does: a thin tint that is mostly
// mirror at a shallow angle, still clear enough to show the seats behind it.
function finishGlass(root) {
  const made = new Map();
  root.traverse(o => {
    if (!o.isMesh || !o.material || !o.material.transparent) return;
    const old = o.material;
    if (!made.has(old)) made.set(old, new THREE.MeshPhysicalMaterial({ name: old.name, color: old.color.clone(), metalness: 0, roughness: 0.025, transparent: true, opacity: Math.max(0.6, old.opacity), depthWrite: false, envMapIntensity: 1.9, side: old.side }));
    o.material = made.get(old);
  });
  return root;
}

function findPaint(root, names) {
  const tris = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris.set(o.material, (tris.get(o.material) || 0) + t);
  });
  const mats = [...tris.keys()];
  if (names && names.length) {
    const want = names.map(n => n.toLowerCase());
    const hit = mats.filter(m => want.some(n => (m.name || '').toLowerCase().includes(n)));
    if (hit.length) return new Set(hit);
    console.info('[nks] car model: the "paint" names matched no material, so the paint is guessed');
  }
  const hinted = mats.filter(m => isPaint(m.name || ''));
  if (hinted.length) return new Set(hinted);
  // no help from the names: the biggest surface that is not obviously glass or rubber
  const rest = mats.filter(m => !NOT_PAINT.test(m.name || '') && !FINISH.test(m.name || '') && !m.transparent).sort((a, b) => tris.get(b) - tris.get(a));
  return new Set(rest.length ? [rest[0]] : []);
}

// One car from a loaded model. spec: { color }. dims: the kind's usual size (length, width) from models.js.
export function carFromModel(entry, spec, cfg, dims) {
  // no paint material found: keep the stand-in (correctly coloured) rather than show the model in its own colour on every car
  if (!entry.paint.size) throw new Error('no paint material found; list its name under "paint"');
  const inner = entry.root.clone(true);
  const pivot = new THREE.Group();
  pivot.rotation.y = cfg.yaw * RAD;
  pivot.add(inner);
  const wrap = new THREE.Group();
  wrap.add(pivot);
  wrap.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pivot), size = box.getSize(new THREE.Vector3());
  const k = (cfg.length || dims.L) / Math.max(0.01, size.x) * (cfg.scale || 1);
  pivot.scale.setScalar(k);
  wrap.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(pivot);
  pivot.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
  wrap.updateMatrixWorld(true);
  const b3 = new THREE.Box3().setFromObject(wrap), s3 = b3.getSize(new THREE.Vector3());
  // a model that draws nothing usable must not replace the stand-in (this runs before the stand-in is hidden)
  if (![s3.x, s3.y, s3.z].every(v => isFinite(v) && v > 0.1)) throw new Error('the model draws nothing usable (no triangles, or no size)');

  // each car gets its own copy of the paint, in its own colour; everything else is shared between cars
  const paint = new Map();
  inner.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !(o.material && o.material.transparent); o.receiveShadow = true;   // (drawn only when the space has sun shadows)
    if (!entry.paint.has(o.material)) return;
    if (!paint.has(o.material)) {
      // the paint is made again as clear-coated paint (a glossy lacquer over coloured metal), so it reflects the sky as paint does
      const old = o.material;
      const m = new THREE.MeshPhysicalMaterial({
        name: old.name, color: new THREE.Color(spec.color || '#9aa3ad'), metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.15
      });
      paint.set(old, m);
    }
    o.material = paint.get(o.material);
  });
  // lamps that glow at dusk, found from the model's size (the nose is +x): two at the front, two at the back
  const glows = [], Lh = s3.x, Wh = s3.z, Hh = s3.y;
  for (const side of [1, -1]) {
    for (const [x, y, c, s] of [[Lh / 2 + 0.1, Hh * 0.38, '#fff0c8', 1.15], [-Lh / 2 - 0.08, Hh * 0.42, '#ff2a18', 0.8]]) {
      const sp = new THREE.Sprite(lampGlow(c)); sp.scale.set(s, s, 1); sp.position.set(x, y, side * Wh * 0.32); sp.renderOrder = 4; sp.visible = false; wrap.add(sp); glows.push(sp);
    }
  }
  wrap.add(contactShadow(s3.x * 1.06, s3.z * 1.02));
  wrap.userData = { real: true, length: s3.x, width: s3.z, height: s3.y, setLights(on) { for (const g of glows) g.visible = !!on; } };
  return wrap;
}
