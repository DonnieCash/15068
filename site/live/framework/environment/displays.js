// PART 1 of 5 (environment): puts each product where it belongs in the space.
//   card  a flat display card with the product's photo, standing in a shelf or on a table
//   car   a stand-in car in a parking space, painted the product's colour
// The space is for finding things. The photos and the panel are for buying.
import * as THREE from '../lib/three.js';
import { makeCar, carDims } from './models.js';
import { loadCarModel, carFromModel } from './carmodels.js';
import { tagTexture, beamTexture } from './textures.js';
import { money } from '../util.js';

const RAD = Math.PI / 180;

// Products with a slot id that exists keep it. The rest take free slots in order.
export function assignSlots(products, slots) {
  const bySlot = new Map(slots.map(s => [s.id, s])), taken = new Set(), pairs = [];
  const placed = new Set();
  for (const p of products) {
    const s = p.slot && bySlot.get(p.slot);
    if (s && !taken.has(s.id)) { taken.add(s.id); placed.add(p); pairs.push({ product: p, slot: s }); }
  }
  const free = slots.filter(s => !taken.has(s.id));
  let i = 0;
  for (const p of products) { if (placed.has(p)) continue; if (i >= free.length) break; pairs.push({ product: p, slot: free[i++] }); }
  const order = new Map(slots.map((s, k) => [s.id, k]));
  pairs.sort((a, b) => order.get(a.slot.id) - order.get(b.slot.id));
  return pairs;
}

export function createDisplays({ products, slots, nav, business, accent, tags, invalidate }) {
  const group = new THREE.Group(), list = [], byId = new Map(), pickables = [];
  const loader = new THREE.TextureLoader();
  const accentColor = new THREE.Color(accent || business.brand.accent);
  const fmt = v => money(v, business.currency, business.locale);

  for (const { product, slot } of assignSlots(products, slots)) {
    const d = slot.type === 'car' ? makeCarDisplay(product, slot) : makeCardDisplay(product, slot);
    if (!d) continue;
    d.product = product; d.slot = slot;
    group.add(d.group); list.push(d); byId.set(product.id, d);
    d.group.traverse(o => { o.userData.pid = product.id; });
    pickables.push(d.group);
    // price tag
    if (tags !== 'none') {
      const label = (product.priceMin != null ? (product.priceMin === product.priceMax ? fmt(product.priceMin) : 'from ' + fmt(product.priceMin)) : 'ask') + (product.priceMin != null ? product.priceMark : '');
      const { texture, aspect } = tagTexture(product.state === 'available' ? label : product.state === 'reserved' ? 'Reserved' : 'Sold');
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
      const hh = d.kind === 'car' ? 0.42 : 0.085; sp.scale.set(hh * aspect, hh, 1);
      d.tagAspect = aspect;
      sp.position.copy(d.tagAt); sp.renderOrder = 8; sp.userData.pid = product.id;   // drawn over the pins (6): a price is never covered by a pin or its name
      d.tag = sp; group.add(sp); pickables.push(sp);   // a price tag looks tappable, so it is: it opens its own car
    }
  }

  function makeCardDisplay(product, slot) {
    const aspect = 4 / 3, cw = Math.min(slot.w, slot.h * aspect), ch = cw / aspect;
    const g = new THREE.Group(); g.position.set(slot.x, slot.y - ch / 2, slot.z); g.rotation.y = Math.PI - slot.heading * RAD;
    const lean = new THREE.Group(); lean.rotation.x = -7 * RAD; g.add(lean);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(cw + 0.025, ch + 0.025), new THREE.MeshBasicMaterial({ color: 0x15171b })); back.position.set(0, ch / 2, -0.004); lean.add(back);
    const mat = new THREE.MeshBasicMaterial({ color: 0xe9e8e4, toneMapped: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), mat); plane.position.set(0, ch / 2, 0); lean.add(plane);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(cw + 0.1, ch + 0.1), new THREE.MeshBasicMaterial({ color: accentColor })); ring.position.set(0, ch / 2, -0.008); ring.visible = false; lean.add(ring);
    const url = product.thumb || product.images[0];
    if (url) loader.load(url, tex => {
      // a card covers 100 to 300 pixels of the screen: a picture larger than 640 px is made smaller before it goes to the graphics card (an 800 x 600 drawing
      // took 4 MB there, 37 times over, in the sneaker store)
      const im = tex.image, big = im && Math.max(im.naturalWidth || im.width || 0, im.naturalHeight || im.height || 0);
      if (big > 640) {
        const k = 640 / big, c = document.createElement('canvas'); c.width = Math.max(2, Math.round((im.naturalWidth || im.width) * k)); c.height = Math.max(2, Math.round((im.naturalHeight || im.height) * k));
        const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
        tex.dispose(); tex = new THREE.CanvasTexture(c);
      }
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true; invalidate();
    }, undefined, () => {});
    const out = { x: Math.sin(slot.heading * RAD), z: -Math.cos(slot.heading * RAD) };
    return {
      kind: 'card', group: g, ring, size: cw,
      focus: new THREE.Vector3(slot.x, slot.y, slot.z),
      // where to stand: in front of the card, and the fan of directions to try
      stand: { heading: slot.heading, angles: [0, 14, -14, 28, -28, 42, -42] },
      tagAt: new THREE.Vector3(slot.x + out.x * 0.05, slot.y - ch / 2 - 0.07, slot.z + out.z * 0.05),
      tagRange: 3.6, setSelected(on) { ring.visible = on; }
    };
  }

  function makeCarDisplay(product, slot) {
    const spec = Object.assign({ body: 'sedan', color: '#9aa3ad' }, product.display || {});
    const car = makeCar(spec), dims = carDims(spec.body), L = car.userData.length, Wd = car.userData.width, Hh = car.userData.height;
    // sit on the ground: height at the middle, and tilt with the slope along the car
    const fw = { x: Math.sin(slot.heading * RAD), z: -Math.cos(slot.heading * RAD) };
    const yN = nav.ground(slot.x + fw.x * L * 0.38, slot.z + fw.z * L * 0.38), yT = nav.ground(slot.x - fw.x * L * 0.38, slot.z - fw.z * L * 0.38);
    const g = new THREE.Group(); g.position.set(slot.x, slot.explicitY ? slot.y : (yN + yT) / 2, slot.z); g.rotation.y = Math.PI / 2 - slot.heading * RAD;
    if (!slot.flat) car.rotation.z = Math.atan2(yN - yT, L * 0.76);   // "flat": true keeps the car level on ground the scan did not reach
    g.add(car);
    const ring = new THREE.Mesh(new THREE.RingGeometry(Math.hypot(L, Wd) * 0.5, Math.hypot(L, Wd) * 0.5 + 0.1, 48), new THREE.MeshBasicMaterial({ color: accentColor, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false; g.add(ring);
    // the marker over the car you have picked: a column of light in the business's colour, like a checkpoint in a game
    const bw = Math.max(L, Wd) * 0.3, beam = new THREE.Mesh(new THREE.CylinderGeometry(bw, bw, 6.5, 28, 1, true), new THREE.MeshBasicMaterial({ map: beamTexture(), color: accentColor, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, opacity: 0.5 }));
    beam.position.y = 3.25; beam.visible = false; beam.renderOrder = 3; g.add(beam);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(L * 1.05, Hh * 1.05, Wd * 1.1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.material.visible = false;      // never drawn (a blended draw for nothing, ten times over); a ray still hits it, which is all it is for
    hit.position.y = Hh / 2; g.add(hit);
    nav.blockBox(slot.x, slot.z, L / 2, Wd / 2, Math.PI / 2 - slot.heading * RAD, 0.35);
    const nose = slot.heading, to = a => ({ x: Math.sin((nose + a) * RAD), z: -Math.cos((nose + a) * RAD) });
    return {
      kind: 'car', group: g, ring, size: L, car, spec,
      footprint: { x: slot.x, z: slot.z, halfLen: L / 2, halfWid: Wd / 2, heading: slot.heading * RAD, margin: 0.7 },
      focus: new THREE.Vector3(slot.x, slot.y + Hh * 0.45, slot.z),
      stand: { heading: nose, angles: [20, -20, 36, -36, 55, -55, 80, -80, 120, -120, 150, -150, 0, 180] },
      tagAt: new THREE.Vector3(slot.x, slot.y + Hh + 0.55, slot.z),
      tagRange: 45, setSelected(on) { ring.visible = on; beam.visible = on; }
    };
  }

  // far: seen from the overview, so the tags stay on at a distance and grow to stay readable (camera: the camera; W, H: the view in pixels)
  function update(camera, far = false, W = 1000, H = 800) {
    const cam = camera.position;
    for (const d of list) {
      if (!d.tag) continue;
      const dist = d.tag.position.distanceTo(cam);
      d.tag.visible = tags === 'always' ? dist < d.tagRange * (far ? 4 : 1) : dist < d.tagRange && d.kind === 'card';
      if (d.tag.visible && d.kind === 'car') {
        // keep a car's tag a readable size on screen: bigger when far, smaller when near. In the overview on a wide screen a tag is no wider
        // than a parking space (about 2.2 m), so neighbours do not hide each other's digits; on a tall narrow screen the tags stay larger
        // (they are lifted apart below instead)
        const cap = far ? (camera.aspect >= 1 ? 0.65 : 1.05) : 0.9;
        const h = Math.min(cap, Math.max(0.2, dist * (far ? 0.03 : 0.045)));
        d.tag.scale.set(h * d.tagAspect, h, 1);
      }
      d.tag.material.depthTest = !far;                  // from above, nothing of the scan (or its dark wall) may cut a price; walking keeps depth testing
      if (!far) d.tag.center.set(0.5, 0.5);
    }
    if (far) separateTags(camera, W, H);
  }

  // In the overview, tags that would land on top of each other on the screen are lifted apart (the lowest one on the screen stays put),
  // so every price can be read. The sprite's centre is the point of the picture that sits on its position: a lower centre lifts the picture.
  const V = new THREE.Vector3();
  function separateTags(camera, W, H) {
    const k = Math.tan(camera.fov * Math.PI / 360), items = [];
    for (const d of list) {
      if (!d.tag || !d.tag.visible || d.kind !== 'car') continue;
      V.copy(d.tag.position).project(camera);
      if (V.z > 1) continue;
      const depth = -d.tag.position.clone().applyMatrix4(camera.matrixWorldInverse).z, ppu = H / (2 * Math.max(0.01, depth) * k);
      items.push({ d, x: (V.x + 1) / 2 * W, y: (1 - V.y) / 2 * H, w: d.tag.scale.x * ppu, h: d.tag.scale.y * ppu, lift: 0 });
    }
    items.sort((a, b) => b.y - a.y);                    // the lowest on the screen first: it stays
    const placed = [];
    for (const it of items) {
      for (let guard = 0, moved = true; moved && guard < 12; guard++) {
        moved = false;
        for (const p of placed) {
          const ox = Math.min(it.x + it.w / 2, p.x + p.w / 2) - Math.max(it.x - it.w / 2, p.x - p.w / 2);
          const oy = Math.min(it.y - it.lift + it.h / 2, p.y - p.lift + p.h / 2) - Math.max(it.y - it.lift - it.h / 2, p.y - p.lift - p.h / 2);
          if (ox > 0 && oy > 0) { it.lift += oy + 1; moved = true; }
        }
      }
      placed.push(it);
      it.d.tag.center.set(0.5, 0.5 - it.lift / Math.max(1, it.h));
    }
  }

  // Swap each stand-in car for a real model of its kind, when the space lists models (see carmodels.js).
  // A car whose model cannot be loaded keeps its stand-in. Resolves with how many cars now show a real model.
  async function upgradeCars(models, { anisotropy, onEach, small } = {}) {
    if (!models) return 0;
    let done = 0;
    await Promise.all(list.filter(d => d.kind === 'car').map(async d => {
      const kind = (d.spec.model && models.types[d.spec.model]) ? d.spec.model : d.spec.body;
      const cfg = models.types[kind] || models.types[d.spec.body];
      if (!cfg) return;
      try {
        const entry = await loadCarModel(cfg, { anisotropy, small });
        const real = carFromModel(entry, d.spec, cfg, carDims(d.spec.body));
        for (const ch of d.car.children) if (!ch.userData.keep) ch.visible = false;   // the stand-in stays, hidden, except its soft shadow
        d.car.add(real); d.real = real; done++;
        if (onEach) onEach(d);
      } catch (e) {
        console.info('[nks] car model not used (' + kind + '):', e && e.message ? e.message : e);
      }
    }));
    return done;
  }

  return {
    group, list, byId, pickables, update, upgradeCars,
    setSelected(id) { for (const d of list) d.setSelected(d.product.id === id); }
  };
}
