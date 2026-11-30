// PART 1 of 5 (environment): builds a space from a description, no model file needed.
//   kind "room": walls, floor, ceiling, shelving, tables, a counter, a sign (a shop interior)
//   kind "lot":  asphalt, painted bays, a small building, fences, light poles (an outdoor lot)
// Both return { group, nav, slots } in the same shape a scanned space produces.
//
// Slots are the places a product can sit: { id, type: 'card' | 'car', x, y, z, heading, w, h, label }.
// heading is a compass bearing in degrees (0 = toward -z, 90 = toward +x) and is the way the thing FACES.
import * as THREE from '../lib/three.js';
import { NavGrid } from './nav.js';
import { woodTexture, stoneTexture, asphaltTexture, plasterTexture, signTexture } from './textures.js';
import { blob } from './models.js';

const RAD = Math.PI / 180;
const std = (color, rough = 0.85, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const lambert = color => new THREE.MeshLambertMaterial({ color });
const glow = color => new THREE.MeshBasicMaterial({ color });
function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }
// the direction something with this heading faces, and the viewer's right when looking back at it
const outOf = h => ({ x: Math.sin(h * RAD), z: -Math.cos(h * RAD) });
const rightOf = h => ({ x: Math.cos((h + 180) * RAD), z: Math.sin((h + 180) * RAD) });

// ------------------------------------------------------------------------------------ room
export function buildRoom(env, opts = {}) {
  const R = env.room || {}, W = R.w || 10, D = R.d || 12, H = R.h || 3.6;
  const group = new THREE.Group(), slots = [], blocks = [];
  const accent = env.accent || '#ff6a2b', aniso = opts.anisotropy || 4;

  const floorTex = R.floor === 'concrete' ? stoneTexture(R.floorColor || '#7d7f84', W / 2, D / 2) : woodTexture(R.floorColor || '#b4834f', W / 2, D / 2);
  floorTex.anisotropy = aniso;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTex, bumpMap: floorTex, bumpScale: 0.6, roughness: 0.42, metalness: 0.04 }));   // the plank seams are dark in the picture, so they sink in the bump
  floor.rotation.x = -Math.PI / 2; group.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), lambert(R.ceiling || '#202228'));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; group.add(ceil);

  // walls: inside faces only. The front wall has a shop window in the middle.
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTexture(R.wall || '#e9e4da', W / 3, H / 2.4), roughness: 0.95 });
  const wall = (w, h, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat); m.position.set(x, y, z); m.rotation.y = ry; group.add(m); };
  wall(W, H, 0, H / 2, -D / 2, 0); wall(D, H, -W / 2, H / 2, 0, Math.PI / 2); wall(D, H, W / 2, H / 2, 0, -Math.PI / 2);
  const win = Object.assign({ w: Math.min(6, W - 2), h: 2.5, y: 0.3 }, R.window || {});
  const sideW = (W - win.w) / 2, topH = H - win.y - win.h;
  wall(sideW, H, -W / 2 + sideW / 2, H / 2, D / 2, Math.PI); wall(sideW, H, W / 2 - sideW / 2, H / 2, D / 2, Math.PI);
  wall(win.w, topH, 0, H - topH / 2, D / 2, Math.PI); wall(win.w, win.y, 0, win.y / 2, D / 2, Math.PI);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(win.w, win.h), new THREE.MeshBasicMaterial({ color: new THREE.Color(R.windowColor || '#d6e8f7'), transparent: true, opacity: 0.5, depthWrite: false }));
  pane.position.set(0, win.y + win.h / 2, D / 2 - 0.02); pane.rotation.y = Math.PI; group.add(pane);
  const frame = std('#1b1c20', 0.5, 0.4);
  for (let i = 0; i <= 3; i++) group.add(box(0.06, win.h, 0.08, frame, -win.w / 2 + (win.w * i) / 3, win.y + win.h / 2, D / 2 - 0.03));
  group.add(box(win.w, 0.06, 0.08, frame, 0, win.y + win.h, D / 2 - 0.03), box(win.w, 0.06, 0.08, frame, 0, win.y, D / 2 - 0.03));
  const skirt = std('#2b2d33', 0.7);
  group.add(box(W, 0.12, 0.03, skirt, 0, 0.06, -D / 2 + 0.015), box(0.03, 0.12, D, skirt, -W / 2 + 0.015, 0.06, 0), box(0.03, 0.12, D, skirt, W / 2 - 0.015, 0.06, 0));
  // what the window shows: a sidewalk, a curb and a street (turn round and the glass looks onto a place, not a void). "street": false leaves it out.
  if (R.street !== false) {
    const out = [];   // all of it is scenery: it takes the sun's shadows but is far too big for the shadow map to be fitted to
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(240, 3.4), new THREE.MeshStandardMaterial({ map: stoneTexture('#8b8d92', 60, 0.9, 6, 0.07), roughness: 0.9 }));
    walk.rotation.x = -Math.PI / 2; walk.position.set(0, -0.012, D / 2 + 1.7); group.add(walk); out.push(walk);
    const kerb = box(240, 0.16, 0.22, std('#9a9ca1', 0.9), 0, 0.0, D / 2 + 3.5); group.add(kerb); out.push(kerb);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(240, 120), new THREE.MeshStandardMaterial({ map: asphaltTexture(60, 30), roughness: 0.9, color: 0xb0b2b6 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, -0.06, D / 2 + 3.6 + 60); road.userData.ground = true; group.add(road); out.push(road);
    for (const dx of [-0.09, 0.09]) { const ln = new THREE.Mesh(new THREE.PlaneGeometry(240, 0.1), new THREE.MeshStandardMaterial({ color: 0xcfa92f, roughness: 0.8 })); ln.rotation.x = -Math.PI / 2; ln.position.set(0, -0.055, D / 2 + 3.6 + 5.2 + dx); group.add(ln); out.push(ln); }
    const far = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x4a4b4e, roughness: 1 })); far.rotation.x = -Math.PI / 2; far.position.set(0, -0.08, 0); group.add(far); out.push(far);
    group.userData.scenery = out;
  }

  // ceiling light tracks
  const track = std('#101114', 0.6, 0.3), lamp = glow(0xfff1d6), rows = Math.max(2, Math.round(W / 3));
  for (let i = 0; i < rows; i++) {
    const x = -W / 2 + (W * (i + 0.5)) / rows;
    group.add(box(0.05, 0.05, D - 0.6, track, x, H - 0.05, 0));
    for (let k = 0; k < Math.floor(D / 2.4); k++) group.add(box(0.12, 0.05, 0.12, lamp, x, H - 0.09, -D / 2 + 1.2 + k * 2.4));
  }

  let n = 0;
  for (const f of env.fixtures || []) {
    const id = f.id || 'F' + (++n);
    if (f.type === 'wallShelf') wallShelf(group, slots, f, id, { W, D });
    else if (f.type === 'table') table(group, slots, blocks, f, id);
    else if (f.type === 'counter') counter(group, blocks, f, accent);
    else if (f.type === 'bench') { const w = f.w || 1.8, d = f.d || 0.5; group.add(box(w, 0.45, d, std(f.color || '#2a2c33', 0.6), f.x, 0.225, f.z)); blocks.push([f.x - w / 2, f.z - d / 2, f.x + w / 2, f.z + d / 2]); }
    else if (f.type === 'rug') { const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w || 3, f.d || 2), new THREE.MeshStandardMaterial({ color: f.color || accent, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.012, f.z); group.add(m); }
    else if (f.type === 'plant') plant(group, blocks, f);
    else if (f.type === 'sign') sign(group, f, accent);
    else if (f.type === 'poster') { const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w || 1, f.h || 1.4), new THREE.MeshStandardMaterial({ color: f.color || accent, roughness: 0.7 })); m.position.set(f.x, f.y || 1.5, f.z); m.rotation.y = Math.PI - (f.heading || 0) * RAD; group.add(m); }
  }
  if (R.sign) sign(group, { text: R.sign.text, x: R.sign.x || 0, y: R.sign.y || H - 0.8, z: -D / 2 + 0.03, heading: 180, h: R.sign.h || 0.7, color: R.sign.color, glow: R.sign.glow }, accent);

  const L = env.lights || {};
  group.add(new THREE.HemisphereLight(0xfff6e8, 0x6b625a, L.hemi != null ? L.hemi : 0.55));
  for (const p of L.points || [[0, H - 0.6, -D * 0.2], [0, H - 0.6, D * 0.2]]) {
    const l = new THREE.PointLight(0xffe7c8, L.point != null ? L.point : 7, Math.max(W, D) * 1.4, 1.6); l.position.set(p[0], p[1], p[2]); group.add(l);
  }

  const nav = new NavGrid(-W / 2, -D / 2, 0.2, Math.round(W / 0.2), Math.round(D / 0.2));
  nav.fillRect(-W / 2 + 0.55, -D / 2 + 0.55, W / 2 - 0.55, D / 2 - 0.3, 0, true);
  for (const b of blocks) nav.blockRect(b[0] - 0.3, b[1] - 0.3, b[2] + 0.3, b[3] + 0.3);
  return { group, nav, slots };
}

// A bookcase of cubbies against a wall, each holding one display card.
// wall: back (-z) | front (+z) | left (-x) | right (+x). x: where along the wall, in metres to the viewer's right of the middle.
function wallShelf(group, slots, f, id, ctx) {
  const rows = f.rows || 3, cols = f.cols || 4, cw = f.cell ? f.cell[0] : 0.58, ch = f.cell ? f.cell[1] : 0.5, y0 = f.y0 != null ? f.y0 : 0.4;
  const width = cols * cw, totalH = rows * ch + 0.07, wall = f.wall || 'back';
  const heading = { back: 180, front: 0, left: 90, right: 270 }[wall];
  const centre = { back: [0, -ctx.D / 2], front: [0, ctx.D / 2], left: [-ctx.W / 2, 0], right: [ctx.W / 2, 0] }[wall];
  const out = outOf(heading), right = rightOf(heading), along = f.x || 0;
  const cx = centre[0] + right.x * along, cz = centre[1] + right.z * along;

  const g = new THREE.Group();            // local: x to the viewer's right, z out of the wall
  const dark = std(f.color || '#23252b', 0.6, 0.2), wood = std(f.shelf || '#c9a679', 0.6), strip = glow(0xfff0d0);
  g.add(box(width + 0.08, totalH, 0.04, dark, 0, y0 - 0.04 + totalH / 2, 0.02));
  for (let r = 0; r <= rows; r++) g.add(box(width + 0.08, 0.035, 0.3, wood, 0, y0 - 0.04 + r * ch, 0.15));
  for (let c = 0; c <= cols; c++) g.add(box(0.025, totalH - 0.02, 0.3, dark, -width / 2 + c * cw, y0 - 0.04 + totalH / 2, 0.15));
  for (let r = 1; r <= rows; r++) g.add(box(width, 0.012, 0.012, strip, 0, y0 - 0.04 + r * ch - 0.02, 0.27));
  g.position.set(cx, 0, cz); g.rotation.y = Math.PI - heading * RAD;
  group.add(g);

  const sh = ch * 0.84;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const lx = (c - (cols - 1) / 2) * cw, board = y0 - 0.04 + (rows - 1 - r) * ch;
    slots.push({
      id: id + '-' + (r + 1) + '.' + (c + 1), type: f.slot || 'card', heading, w: cw * 0.88, h: sh,
      x: cx + right.x * lx + out.x * 0.1, z: cz + right.z * lx + out.z * 0.1, y: board + 0.02 + sh / 2,
      label: (f.label || 'Wall') + ', shelf ' + (r + 1)
    });
  }
}

function table(group, slots, blocks, f, id) {
  const w = f.w || 2.2, d = f.d || 1, h = f.h || 0.62;
  group.add(box(w, 0.06, d, std(f.top || '#e8e2d6', 0.5), f.x, h, f.z), box(w - 0.2, h - 0.06, d - 0.2, std(f.color || '#23252b', 0.6, 0.2), f.x, (h - 0.06) / 2, f.z));
  const sh = blob(w * 1.5, d * 1.6, 0.7); sh.position.set(f.x, 0.012, f.z); group.add(sh);
  blocks.push([f.x - w / 2, f.z - d / 2, f.x + w / 2, f.z + d / 2]);
  const n = f.cards || 2, heading = f.heading != null ? f.heading : 180, right = rightOf(heading), sh2 = 0.34;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * (w / n);
    slots.push({ id: id + '.' + (i + 1), type: f.slot || 'card', heading, w: Math.min(0.46, (w / n) * 0.86), h: sh2, x: f.x + right.x * off, z: f.z + right.z * off, y: h + 0.03 + sh2 / 2, label: f.label || 'Display table' });
  }
}

function counter(group, blocks, f, accent) {
  const w = f.w || 3, d = f.d || 0.8, h = 1.05;
  group.add(box(w, h, d, std(f.color || '#23252b', 0.55, 0.2), f.x, h / 2, f.z), box(w + 0.1, 0.05, d + 0.1, std(f.top || '#e8e2d6', 0.4), f.x, h + 0.025, f.z));
  group.add(box(0.5, 0.04, 0.38, std('#111318', 0.4, 0.3), f.x - w / 4, h + 0.07, f.z), box(0.04, 0.3, 0.3, std('#111318', 0.4, 0.3), f.x - w / 4, h + 0.2, f.z - 0.1));
  group.add(box(w, 0.04, 0.03, glow(new THREE.Color(accent)), f.x, h * 0.35, f.z + d / 2 + 0.002));
  blocks.push([f.x - w / 2, f.z - d / 2, f.x + w / 2, f.z + d / 2]);
}

function plant(group, blocks, f) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.4, 14), std('#2a2c33', 0.7)); pot.position.set(f.x, 0.2, f.z); group.add(pot);
  const leaf = std('#2f6b3c', 0.8);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), leaf);
    l.scale.set(0.6, 1.6, 0.35); l.position.set(f.x + Math.cos(a) * 0.14, 0.82 + (i % 3) * 0.12, f.z + Math.sin(a) * 0.14); l.rotation.set(Math.sin(a) * 0.4, -a, Math.cos(a) * 0.4); group.add(l);
  }
  blocks.push([f.x - 0.25, f.z - 0.25, f.x + 0.25, f.z + 0.25]);
}

function sign(group, f, accent) {
  const { texture, aspect } = signTexture(f.text || '', { color: f.color || '#ffffff', glow: f.glow || accent });
  const h = f.h || 0.7, m = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
  m.position.set(f.x || 0, f.y || 2.8, f.z || 0); m.rotation.y = Math.PI - (f.heading != null ? f.heading : 180) * RAD; group.add(m);
}

// ------------------------------------------------------------------------------------ lot
export function buildLot(env, opts = {}) {
  const Lw = (env.lot && env.lot.w) || 44, Ld = (env.lot && env.lot.d) || 30;
  const group = new THREE.Group(), slots = [], blocks = [], aniso = opts.anisotropy || 4;
  const far = new THREE.Mesh(new THREE.PlaneGeometry(Lw + 80, Ld + 80), new THREE.MeshStandardMaterial({ map: asphaltTexture((Lw + 80) / 6, (Ld + 80) / 6), roughness: 0.95, color: 0x8a8c90 }));
  far.rotation.x = -Math.PI / 2; far.position.y = -0.02; far.name = 'nks-far'; group.add(far);
  const asp = asphaltTexture(Lw / 4, Ld / 4); asp.anisotropy = aniso;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(Lw, Ld), new THREE.MeshStandardMaterial({ map: asp, roughness: 0.9 }));
  pad.rotation.x = -Math.PI / 2; pad.name = 'nks-pad'; group.add(pad);

  const B = Object.assign({ w: 16, d: 7, h: 3.8, x: 0 }, env.building || {});
  const bz = -Ld / 2 + B.d / 2 + 1, fz = bz + B.d / 2 + 0.015;
  group.add(box(B.w, B.h, B.d, std(B.color || '#d9d6cf', 0.9), B.x, B.h / 2, bz), box(B.w + 0.6, 0.25, B.d + 0.6, std('#2a2c33', 0.6), B.x, B.h + 0.12, bz));
  const panes = 4, pw = (B.w - 3) / panes, glassMat = new THREE.MeshStandardMaterial({ color: 0x1b2a36, roughness: 0.1, metalness: 0.7 });
  for (let i = 0; i < panes; i++) group.add(box(pw - 0.2, 2.3, 0.04, glassMat, B.x - B.w / 2 + 1.5 + pw * (i + 0.5), 1.45, fz));
  group.add(box(B.w + 2, 0.12, 2.2, std('#202228', 0.6), B.x, 3.1, fz + 1.1));
  for (const px of [-B.w / 2 - 0.5, B.w / 2 + 0.5]) group.add(box(0.14, 3.1, 0.14, std('#202228', 0.6), B.x + px, 1.55, fz + 2.1));
  blocks.push([B.x - B.w / 2 - 0.4, bz - B.d / 2, B.x + B.w / 2 + 0.4, bz + B.d / 2 + 0.4]);
  if (env.sign) {
    const { texture, aspect } = signTexture(env.sign.text, { color: env.sign.color || '#ffffff', glow: env.sign.glow || env.accent || '#ff6a2b' });
    const h = env.sign.h || 0.9, m = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(B.x, B.h - 0.55, fz + 0.04); group.add(m);
  }

  const lines = glow(0xe8e6df);
  for (const row of env.rows || []) {
    const cnt = row.count, pitch = row.pitch || 3, across = row.heading % 180 === 0 ? 'x' : 'z', rid = row.id || 'R';
    for (let i = 0; i <= cnt; i++) {
      const off = (i - cnt / 2) * pitch, len = 5.2;
      const line = new THREE.Mesh(new THREE.PlaneGeometry(across === 'x' ? 0.1 : len, across === 'x' ? len : 0.1), lines);
      line.rotation.x = -Math.PI / 2; line.position.set(across === 'x' ? row.x + off : row.x, 0.014, across === 'x' ? row.z : row.z + off); group.add(line);
    }
    for (let i = 0; i < cnt; i++) {
      const off = (i - (cnt - 1) / 2) * pitch;
      slots.push({ id: rid + (i + 1), type: 'car', x: across === 'x' ? row.x + off : row.x, y: 0, z: across === 'x' ? row.z : row.z + off, heading: row.heading, w: pitch, h: 4.8, label: (row.label || 'Row ' + rid) + ', space ' + (i + 1) });
    }
  }
  const post = std('#9aa0a8', 0.5, 0.7);
  for (const s of [-1, 1]) {
    for (let x = -Lw / 2; x <= Lw / 2; x += 3) group.add(box(0.05, 1.2, 0.05, post, x, 0.6, s * Ld / 2));
    group.add(box(Lw, 0.04, 0.04, post, 0, 1.1, s * Ld / 2), box(Lw, 0.04, 0.04, post, 0, 0.5, s * Ld / 2));
    for (let z = -Ld / 2; z <= Ld / 2; z += 3) group.add(box(0.05, 1.2, 0.05, post, s * Lw / 2, 0.6, z));
    group.add(box(0.04, 0.04, Ld, post, s * Lw / 2, 1.1, 0), box(0.04, 0.04, Ld, post, s * Lw / 2, 0.5, 0));
  }
  group.userData.lamps = [];   // where the look puts a glow (and a pool of light) at dusk
  for (const [x, z] of [[-Lw / 2 + 3, Ld / 2 - 3], [Lw / 2 - 3, Ld / 2 - 3], [0, 3]]) {
    group.add(box(0.12, 7, 0.12, std('#2a2c33', 0.6), x, 3.5, z), box(0.7, 0.12, 0.35, glow(0xfff2d4), x, 7, z));
    blocks.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]);
    group.userData.lamps.push([x, 6.9, z]);
  }
  const trunk = std('#4a3626', 1), leaf = std('#2f5a36', 0.9);
  for (const [x, z, s] of [[-Lw / 2 - 5, -6, 1.2], [Lw / 2 + 6, 4, 1.4], [-Lw / 2 - 7, 9, 1], [Lw / 2 + 5, -10, 1.1], [-10, -Ld / 2 - 6, 1.3], [12, -Ld / 2 - 7, 1.2]]) {
    group.add(box(0.35 * s, 3 * s, 0.35 * s, trunk, x, 1.5 * s, z));
    const c = new THREE.Mesh(new THREE.ConeGeometry(2 * s, 5 * s, 9), leaf); c.position.set(x, 5 * s, z); group.add(c);
  }
  group.add(new THREE.HemisphereLight(0xdbe8ff, 0x555a60, 1.0));
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.8); sun.position.set(-12, 20, 16); group.add(sun);

  const nav = new NavGrid(-Lw / 2, -Ld / 2, 0.3, Math.round(Lw / 0.3), Math.round(Ld / 0.3));
  nav.fillRect(-Lw / 2 + 0.7, -Ld / 2 + 0.7, Lw / 2 - 0.7, Ld / 2 - 0.7, 0, true);
  for (const b of blocks) nav.blockRect(b[0] - 0.3, b[1] - 0.3, b[2] + 0.3, b[3] + 0.3);
  return { group, nav, slots };
}
