// PART 1 of 5 (environment): loads environment.json and returns the space.
//   kind "room"  built from a description (build.js)
//   kind "lot"   built from a description (build.js)
//   kind "scan"  a scanned model (.glb) with its walk grid (made by tools/NKScan)
//   kind "facade"  a building front described by measurements and wording (facade.js), with a lot in front
// Every kind returns { env, group, nav, slots, start, eye, sky, fog, tags, fov }.
import * as THREE from '../lib/three.js';
import { NavGrid } from './nav.js';
import { loadGLB } from './glb.js';
import { buildRoom, buildLot } from './build.js';
import { buildFacade } from './facade.js';
import { asphaltTexture } from './textures.js';
import { normalizeCarModels } from './carmodels.js';
import { normalizeLook } from './look.js';

export async function loadEnvironment(url, { renderer, small, onProgress }) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('This storefront has no environment file (' + res.status + ').');
  const env = await res.json();
  const kind = env.kind || 'room';
  const opts = { anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), small: !!small, baseUrl: url };
  let built;
  if (kind === 'scan') built = await buildScan(env, url, { ...opts, small, onProgress });
  else if (kind === 'lot') built = buildLot(env, opts);
  else if (kind === 'facade') built = buildFacade(env, opts);
  else built = buildRoom(env, opts);

  const nav = built.nav;
  for (const b of env.blockers || []) nav.blockRect(b[0], b[1], b[2], b[3]);
  const slots = built.slots.map(s => ({ ...s }));
  const start = Object.assign({ x: 0, z: 0, heading: 0 }, env.start || {});
  const dflt = kind === 'lot' || kind === 'scan' || kind === 'facade'
    ? { sky: { top: '#6f9ad6', mid: '#cfe0f2', bottom: '#e8dcc8' }, fog: { color: '#cfe0f2', near: 45, far: 140 }, tags: 'always' }
    : { sky: { top: '#d9e6f4', mid: '#e6eef6', bottom: '#f4efe6' }, fog: null, tags: 'near' };
  const hotspots = normalizeHotspots(env.hotspots, nav);
  return {
    env, kind, group: built.group, nav, slots, start, hotspots,
    carModels: normalizeCarModels(env.carModels, url),
    look: normalizeLook(env.look, kind),
    overview: normalizeOverview(env.overview, kind, slots, start, hotspots),
    eye: env.eye || 1.62,
    sky: Object.assign({}, dflt.sky, env.sky || {}),
    fog: env.fog === undefined ? dflt.fog : env.fog,
    tags: env.tags || dflt.tags,
    fov: env.fov || 62,
    accent: env.accent
  };
}

// The pins for the business's pages. Each says which page it opens and where it hangs in the space.
//   { page, x, y, z, heading, dist, label?, icon? }   heading: the compass direction you walk up from (0 = north, 90 = east)
function normalizeHotspots(list, nav) {
  const out = [];
  for (const h of Array.isArray(list) ? list : []) {
    if (!h || typeof h.page !== 'string') continue;
    const x = Number(h.x), z = Number(h.z);
    if (!isFinite(x) || !isFinite(z)) continue;
    out.push({
      page: h.page, x, z,
      y: isFinite(Number(h.y)) ? Number(h.y) : nav.ground(x, z) + 1.6,
      heading: isFinite(Number(h.heading)) ? Number(h.heading) : 0,
      dist: isFinite(Number(h.dist)) ? Number(h.dist) : 0,
      width: isFinite(Number(h.width)) ? Number(h.width) : 0,
      label: typeof h.label === 'string' ? h.label.slice(0, 24) : '',
      icon: typeof h.icon === 'string' ? h.icon : ''
    });
  }
  return out;
}

// The angled "overview" of the whole place. A space can describe it; a lot or a scan gets one worked out
// from where its cars, pins and start point are. Rooms have a roof, so they get none unless they ask.
//   { target:[x,y,z], span, heading, pitch, fov, fit, plate:{ x0,z0,x1,z1,y }, background }
// fit: a place that gives no span of its own is framed, whenever the overview opens, to hold every pin and every price tag at the screen's
// own shape (a pin on a roof, or the narrow width of a phone, used to push one off the edge); `fit: false` keeps the numbers as they are.
function normalizeOverview(o, kind, slots, start, hotspots) {
  if (o === false || (!o && kind !== 'lot' && kind !== 'scan' && kind !== 'facade')) return null;
  o = o && typeof o === 'object' ? o : {};
  const pts = [[start.x, start.z], ...slots.map(s => [s.x, s.z]), ...hotspots.map(h => [h.x, h.z])];
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const t = Array.isArray(o.target) && o.target.length >= 3 && o.target.every(v => isFinite(Number(v))) ? o.target.map(Number) : [(x0 + x1) / 2, 0.5, (z0 + z1) / 2];
  const num = (v, d) => (isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
  let plate = o.plate && typeof o.plate === 'object' ? { x0: num(o.plate.x0, x0 - 6), z0: num(o.plate.z0, z0 - 6), x1: num(o.plate.x1, x1 + 6), z1: num(o.plate.z1, z1 + 6), y: num(o.plate.y, -0.24), color: typeof o.plate.color === 'string' ? o.plate.color : '' } : null;
  // values the view cannot use are brought into range (a wrong number must not blank the overview): the same limits the visitor's own zoom and tilt keep
  const within = (v, a, b) => Math.min(b, Math.max(a, v));
  if (plate) {
    if (plate.x1 < plate.x0) [plate.x0, plate.x1] = [plate.x1, plate.x0];
    if (plate.z1 < plate.z0) [plate.z0, plate.z1] = [plate.z1, plate.z0];
    if (plate.x1 - plate.x0 < 1 || plate.z1 - plate.z0 < 1) plate = null;   // a slab under a metre wide is a mistake, not a slab
  }
  const spanGiven = isFinite(Number(o.span)) && o.span !== null && o.span !== '';
  return {
    target: t,
    fit: o.fit === false ? false : !spanGiven,
    // (the camera sits about 1.6 x span away at the usual lens, and the far plane is 700 m: a span over 400 would put the place beyond it)
    span: within(num(o.span, Math.max(x1 - x0, z1 - z0, 14) * 1.5), 4, 400),
    heading: num(o.heading, 300),
    pitch: within(num(o.pitch, 36), 18, 82),
    fov: within(num(o.fov, 22), 8, 60),
    plate,
    background: typeof o.background === 'string' ? o.background : ''
  };
}

async function buildScan(env, url, opts) {
  const group = new THREE.Group();
  const model = await loadGLB(new URL(env.model, url).href, {
    unlit: true, anisotropy: opts.anisotropy,
    textureSuffix: opts.small ? (env.smallTextures || '_1024') : '',
    onProgress: f => opts.onProgress && opts.onProgress(f)
  });
  group.add(model);
  // Hide part of the scan: nothing on the far side of a vertical plane is drawn. Used to leave out the INSIDE of a
  // building (everything behind its front wall) so it is not shown to a visitor. A plain dark wall stands just behind the
  // cut so the front reads as a solid front and not as a hollow shell. { x0: keep everything with x >= x0, backdrop: true | { color } }
  if (env.scanClip && isFinite(Number(env.scanClip.x0))) {
    const x0 = Number(env.scanClip.x0), plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -x0);
    model.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.clippingPlanes = [plane]; m.needsUpdate = true; }
    });
    if (env.scanClip.backdrop) {
      const box = new THREE.Box3().setFromObject(model), cfg = env.scanClip.backdrop && typeof env.scanClip.backdrop === 'object' ? env.scanClip.backdrop : {};
      const z0 = isFinite(cfg.z0) ? cfg.z0 : box.min.z, z1 = isFinite(cfg.z1) ? cfg.z1 : box.max.z, y0 = isFinite(cfg.y0) ? cfg.y0 : box.min.y, y1 = isFinite(cfg.y1) ? cfg.y1 : box.max.y;
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.color || '#0a0c10'), side: THREE.DoubleSide, toneMapped: false }));
      wall.rotation.y = Math.PI / 2;               // faces along x
      wall.position.set(x0 - 0.02, (y0 + y1) / 2, (z0 + z1) / 2);
      wall.name = 'nks-scan-backdrop';
      group.add(wall);
    }
  }
  if (env.ground) {
    const g = env.ground, size = g.size || 400;
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(g.color || '#2b2d31') });
    if (g.texture === 'asphalt') { mat.map = asphaltTexture(size / 3, size / 3); mat.map.anisotropy = opts.anisotropy; }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    m.name = 'nks-ground';
    m.rotation.x = -Math.PI / 2; m.position.set(g.x || 0, g.y != null ? g.y : -0.3, g.z || 0); group.add(m);
  }
  // light for the stand-in cars. The scan is shown as photographed and ignores it.
  const L = env.lights || {};
  group.add(new THREE.HemisphereLight(new THREE.Color(L.sky || '#cdd8ee'), new THREE.Color(L.ground || '#4d4438'), L.hemi != null ? L.hemi : 1.1));
  const sun = new THREE.DirectionalLight(new THREE.Color(L.sun || '#fff1dc'), L.sunIntensity != null ? L.sunIntensity : 1.6);
  sun.position.set(-8, 14, 10); group.add(sun);
  const navRes = await fetch(new URL(env.nav, url), { cache: 'no-cache' });
  if (!navRes.ok) throw new Error('The scan has no walk grid file (' + navRes.status + ').');
  let nav = NavGrid.fromScan(await navRes.json());
  // open ground that the scan did not reach (a plain surface is laid there, see "ground")
  for (const r of env.walkable || []) {
    nav = nav.grown(Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3]));
    nav.fillRect(r[0], r[1], r[2], r[3], r[4] != null ? r[4] : 0, true);
  }
  const slots = (env.slots || []).map(s => ({ type: 'car', w: 3, h: 4.8, ...s, explicitY: s.y != null, y: s.y != null ? s.y : nav.ground(s.x, s.z) }));
  return { group, nav, slots };
}
