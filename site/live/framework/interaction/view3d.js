// PART 3 of 5 (interaction): the 3D view.
// Look around (drag), walk (tap or click the ground, or arrow keys), select (tap a product),
// zoom (pinch or wheel). It loads the space, puts the products in it and draws it, only when
// something changes, so a phone is not working while you read.
import * as THREE from '../lib/three.js';
import { loadEnvironment } from '../environment/environment.js';
import { createDisplays } from '../environment/displays.js';
import { createHotspots, PIN_SHAPE } from '../environment/hotspots.js';
import { makeReflectionEnv, skyColors, asphaltTexture } from '../environment/textures.js';
import { createLook } from '../environment/look.js';
import { createRadar } from './radar.js';
import { clamp, lerp, coarsePointer, reducedMotion, money } from '../util.js';

const RAD = Math.PI / 180, TAU = Math.PI * 2;
const angleDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export async function startView({ shell, business, inventory, params }) {
  const stage = shell.stage;
  const dpr = window.devicePixelRatio || 1;
  const small = coarsePointer() || Math.min(screen.width, screen.height) < 700;

  shell.setProgress(0.12, 'Starting the 3D view');
  const renderer = new THREE.WebGLRenderer({ antialias: !(small && dpr >= 2), powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;   // a scan and the photo cards switch this off per material
  renderer.localClippingEnabled = true;                  // lets a space hide part of a scan (environment.json "scanClip")
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D view of ' + business.name + '. Use the List button for a version without 3D.');
  stage.append(canvas);

  const lost = { v: false };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost.v = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost.v = false; if (lk) lk.rebuild(); invalidate(); });   // the reflection picture and the shadow picture were lost with the context: made again

  // ---- the space
  const E = await loadEnvironment(business.environmentUrl, {
    renderer, small,
    onProgress: f => shell.setProgress(0.15 + f * 0.7, f < 0.97 ? 'Loading the space' : 'Almost there')
  });
  shell.setProgress(0.88, 'Setting up the products');

  const scene = new THREE.Scene();
  const sky = skyColors(E.sky.top, E.sky.mid, E.sky.bottom);
  scene.background = sky.mid.clone();
  if (E.fog) scene.fog = new THREE.Fog(new THREE.Color(E.fog.color || E.sky.mid), E.fog.near, E.fog.far);
  // what glossy paint reflects: the sky colours made lighter, unless the space says otherwise
  scene.add(E.group);
  // the look (a sky with a sun and clouds, light and haze that agree with it, reflections made from it, wet ground, lamps that glow, a film grade),
  // when the space has one; otherwise the plain gradient sky and a reflection room made of its colours
  const lk = E.look ? createLook({ renderer, scene, group: E.group, cfg: E.look, small, stage, heading: E.start ? E.start.heading : null, fogBase: E.fog ? { near: E.fog.near, far: E.fog.far } : null }) : null;
  const dome = lk ? lk.dome : makeSkyDome(sky);
  if (!lk) {
    const white = new THREE.Color(0xffffff), lift = c => c.clone().lerp(white, 0.42);
    const refl = E.env.reflect ? skyColors(E.env.reflect.top, E.env.reflect.mid, E.env.reflect.bottom) : { top: lift(sky.top), mid: lift(sky.mid), bottom: sky.bottom.clone().lerp(white, 0.2) };
    scene.environment = makeReflectionEnv(renderer, refl);
    scene.add(dome);
  }

  const nav = E.nav;
  let dirty = true;
  const invalidate = () => { dirty = true; };
  document.addEventListener('nks:changed', invalidate);     // a picture that arrived late (a sign's logo) asks for a new frame

  const displays = createDisplays({
    products: inventory.products, slots: E.slots, nav, business,
    accent: E.accent || business.brand.accent, tags: E.tags, invalidate
  });
  scene.add(displays.group);

  // real car models, when the space lists them. The stand-in cars show until each model has arrived.
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  // the models' credits are shown only once at least one car really uses a model
  const carsReady = E.carModels ? displays.upgradeCars(E.carModels, { anisotropy, small, onEach: () => { if (lk) lk.refreshCars(); invalidate(); } }).then(n => { if (n > 0) shell.addCredits(E.carModels.credits); return n; }) : Promise.resolve(0);

  // the pins that open the business's pages (apply, warranty, hours...)
  const hotspots = createHotspots({ hotspots: E.hotspots, pages: business.pages, accent: E.accent || business.brand.accent });
  scene.add(hotspots.group);
  // the round map in the corner (part of the game-style look; a space can turn it off with "hud": false, or on with true)
  const radar = (E.env.hud === true || (E.env.hud !== false && E.look)) ? createRadar({ nav, accent: E.accent || business.brand.accent, radius: E.kind === 'room' ? 9 : 22 }) : null;
  if (radar) {
    radar.setBlips([...displays.list.filter(d => d.kind === 'car').map(d => ({ kind: 'car', id: d.product.id, x: d.slot.x, z: d.slot.z })), ...hotspots.list.map(d => ({ kind: 'pin', id: d.pageId, x: d.focus.x, z: d.focus.z }))]);
    stage.parentElement.append(radar.el);
  }

  // ---- camera
  const baseFov = E.fov;
  const cam = new THREE.PerspectiveCamera(baseFov, 1, 0.05, 500);
  // on a tall narrow screen (a phone held upright) a space can ask to start further back, so more fits across
  const portrait = stage.clientWidth > 0 && stage.clientWidth / Math.max(1, stage.clientHeight) < 0.8;
  const start = Object.assign({}, E.start, portrait && E.env.startPortrait && typeof E.env.startPortrait === 'object' ? E.env.startPortrait : {});
  const pose = {
    x: start.x, z: start.z, yaw: (start.heading || 0) * RAD, pitch: (start.pitch != null ? start.pitch : -7) * RAD,
    y: nav.ground(start.x, start.z) + E.eye, fov: baseFov
  };
  // ?pose=x,z,heading,pitch is for tests and support: it is used only when a walkable spot lies within 10 m of it (so the eye can never
  // start where there is no way to move, such as behind a cut), and the tilt is kept to what a visitor can reach
  if (params.has('pose')) {
    const p = params.get('pose').split(',').map(s => (s.trim() === '' ? NaN : Number(s)));   // an empty field is not a zero
    if (p.length >= 4 && p.every(isFinite) && nav.nearest(p[0], p[1], 10)) { pose.x = p[0]; pose.z = p[1]; pose.yaw = p[2] * RAD; pose.pitch = clamp(p[3] * RAD, -1.25, 1.25); pose.y = nav.ground(p[0], p[1]) + E.eye; }
  }
  // start on a walkable spot
  { const s = nav.nearest(pose.x, pose.z, 10); if (s) { pose.x = s.x; pose.z = s.z; pose.y = nav.ground(s.x, s.z) + E.eye; } }

  // ---- the angled overview: the camera circles a point of the place, up high, through a narrow lens,
  // so the whole place reads like a small model that can be turned. Everything else is shared with walking.
  const OV = E.overview;
  const ov = OV ? { tx: OV.target[0], ty: OV.target[1], tz: OV.target[2], yaw: OV.heading * RAD, pitch: OV.pitch * RAD, span: OV.span, fov: OV.fov, goal: null } : null;
  const ovHome = ov ? { tx: ov.tx, ty: ov.ty, tz: ov.tz, span: ov.span } : null;
  const ovZoom = OV ? { min: OV.span * 0.2, max: OV.span * 1.7 } : null;
  let mode = 'walk';            // what is on screen
  let modeWanted = 'walk';      // what was asked for (the switch takes a moment)
  const walkFog = scene.fog ? { near: scene.fog.near, far: scene.fog.far } : null;
  // the time of day: from ?time=, else what this visitor chose last time in this browser, else the space's own
  // (the key is a short hash of the address, so a private folder's name is not written into the browser's storage)
  const timeKey = 'nks-time:' + (() => { let h = 5381; const s = location.pathname; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); })();
  function applyTime(id, remember) {
    lk.setTime(id);
    if (scene.fog && walkFog) { walkFog.near = scene.fog.near; walkFog.far = scene.fog.far; if (mode === 'overview') { scene.fog.near = 1e5; scene.fog.far = 2e5; } }
    if (remember) { try { localStorage.setItem(timeKey, lk.time); } catch (e) { /* private window: not remembered */ } }
    invalidate();
  }
  if (lk) {
    let saved = null; try { saved = localStorage.getItem(timeKey); } catch (e) { /* no storage: the default */ }
    const ids = lk.times.map(t => t.id), want = [params.get('time'), saved].find(t => t && ids.includes(t));
    lk.attachCars(displays.list);
    applyTime(want || E.look.time, false);
  }
  const groundMesh = E.group.getObjectByName('nks-ground');
  const farMesh = E.kind === 'facade' ? E.group.getObjectByName('nks-far') : null;   // the plain plane under a facade space: the overview's slab stands in for it
  const scenery = E.group.userData.scenery || [];                  // the lawn, the street beyond the lot: left out of the overview, where the slab stands alone
  const backdrop = E.group.getObjectByName('nks-scan-backdrop');   // the dark wall behind a cut scan: nothing behind it can be picked
  const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };   // hidden things (a stand-in under a real model, a ring) are not pickable
  let plate = null;
  if (OV && OV.plate) { plate = makePlate(OV.plate, E.env.ground && E.env.ground.color, !!lk); plate.visible = false; scene.add(plate); if (lk) lk.addGround(plate.userData.top); }

  const offset = { x: 0, y: 0 };
  let W = 1, H = 1, pixelRatio = Math.min(dpr, small ? 1.5 : 2);
  const maxPixelRatio = pixelRatio;
  function resize() {
    W = Math.max(1, stage.clientWidth); H = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(pixelRatio); renderer.setSize(W, H, false);
    cam.aspect = W / H; applyFov(); invalidate();
  }
  function applyFov() {
    cam.fov = mode === 'overview' ? ov.fov : pose.fov * (cam.aspect < 0.8 ? 1.12 : 1);
    cam.updateProjectionMatrix();
    if (offset.x || offset.y) cam.setViewOffset(W, H, offset.x, offset.y, W, H);
  }
  const ro = new ResizeObserver(resize); ro.observe(stage);
  resize();

  // ---- state
  let job = null;          // a walk: { pts, i, dist, total, speed, yawEnd, pitchEnd }
  let look = null;         // easing the view toward { yaw, pitch }
  let selectedRef = null;  // what is open in the panel: { kind: 'product' | 'page', id }
  const keys = new Set();
  let hoverId = null;

  const forward = yaw => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

  function stopMoving() { job = null; }
  function walk(pts, opts = {}) {
    if (!pts || pts.length < 2) { return false; }
    let total = 0; for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    job = { pts, i: 1, total, travelled: 0, speed: opts.speed || 3.2, yawEnd: opts.yaw, pitchEnd: opts.pitch, from: { x: pose.x, z: pose.z } };
    look = null;
    invalidate();
    return true;
  }

  // ---- per-frame motion
  function step(dt) {
    if (mode === 'overview') return stepOverview(dt);
    let moving = false;
    // walking along a path
    if (job) {
      moving = true;
      const a = job.pts[job.i - 1], b = job.pts[job.i], segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
      const toEnd = job.total - job.travelled;
      const ramp = Math.min(1, 0.25 + job.travelled / 0.9, 0.2 + toEnd / 1.2);
      const adv = job.speed * ramp * dt;
      job.travelled += adv; job.seg = (job.seg || 0) + adv;
      let t = job.seg / segLen;
      while (t >= 1 && job.i < job.pts.length - 1) { job.seg -= segLen; job.i++; return step(0); }
      t = Math.min(1, t);
      pose.x = lerp(a.x, b.x, t); pose.z = lerp(a.z, b.z, t);
      // turn toward where we are going, then toward the product near the end
      const dir = Math.atan2(b.x - a.x, -(b.z - a.z));
      const nearEnd = job.yawEnd != null && toEnd < 2.4;
      const want = nearEnd ? job.yawEnd : dir;
      // once the visitor has dragged to look somewhere, the walk stops steering the view
      if (!job.free && (segLen > 0.25 || nearEnd)) pose.yaw += angleDiff(pose.yaw, want) * Math.min(1, (nearEnd ? 5 : 4) * dt);
      if (!job.free && job.pitchEnd != null && toEnd < 2.4) pose.pitch += (job.pitchEnd - pose.pitch) * Math.min(1, 5 * dt);
      if (t >= 1 && job.i >= job.pts.length - 1) {
        pose.x = b.x; pose.z = b.z;
        if (job.yawEnd != null) look = { yaw: job.yawEnd, pitch: job.pitchEnd != null ? job.pitchEnd : pose.pitch };
        job = null;
      }
    }
    // keyboard walking
    if (keys.size) {
      const f = (keys.has('ArrowUp') || keys.has('w') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('s') ? 1 : 0);
      const s = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const turn = (keys.has('ArrowLeft') ? -1 : 0) + (keys.has('ArrowRight') ? 1 : 0);
      if (turn) { pose.yaw += turn * 1.6 * dt; look = null; moving = true; }
      if (f || s) {
        job = null; look = null; moving = true;
        const sp = (keys.has('Shift') ? 4.2 : 2.4) * dt, fw = forward(pose.yaw), rt = { x: -fw.z, z: fw.x };
        let dx = (fw.x * f + rt.x * s) * sp, dz = (fw.z * f + rt.z * s) * sp;
        if (nav.walkable(pose.x + dx, pose.z + dz)) { pose.x += dx; pose.z += dz; }
        else if (nav.walkable(pose.x + dx, pose.z)) pose.x += dx;
        else if (nav.walkable(pose.x, pose.z + dz)) pose.z += dz;
      }
    }
    // easing the view toward a target direction
    if (look) {
      moving = true;
      const k = Math.min(1, 6 * dt), dy = angleDiff(pose.yaw, look.yaw), dp = look.pitch - pose.pitch;
      pose.yaw += dy * k; pose.pitch += dp * k;
      if (Math.abs(dy) < 0.002 && Math.abs(dp) < 0.002) look = null;
    }
    // eye height follows the ground
    const gy = nav.ground(pose.x, pose.z) + E.eye;
    if (Math.abs(gy - pose.y) > 0.001) { pose.y += (gy - pose.y) * Math.min(1, 10 * dt); moving = true; }
    pose.pitch = clamp(pose.pitch, -1.25, 1.25);

    if (easeInsets(dt)) moving = true;
    return moving;
  }

  // keep the product clear of the panel: slide the picture so what you are looking at sits in the part of the screen the panel leaves free
  function easeInsets(dt) {
    const ins = shell.insets();
    const tx = ins.right * 0.5, ty = ins.bottom * 0.5;
    if (Math.abs(tx - offset.x) > 0.3 || Math.abs(ty - offset.y) > 0.3) {
      offset.x += (tx - offset.x) * Math.min(1, 12 * dt); offset.y += (ty - offset.y) * Math.min(1, 12 * dt);
      if (Math.abs(tx - offset.x) <= 0.3 && Math.abs(ty - offset.y) <= 0.3) { offset.x = tx; offset.y = ty; }
      if (offset.x || offset.y) cam.setViewOffset(W, H, offset.x, offset.y, W, H); else cam.clearViewOffset();
      return true;
    }
    return false;
  }

  // the overview's own motion: easing to a goal, and the keyboard (arrows turn and tilt, + and - zoom)
  function stepOverview(dt) {
    let moving = false;
    const g = ov.goal;
    if (g) {
      moving = true;
      const k = Math.min(1, 5 * dt);
      ov.tx += (g.tx - ov.tx) * k; ov.ty += (g.ty - ov.ty) * k; ov.tz += (g.tz - ov.tz) * k;
      if (g.span != null) ov.span += (g.span - ov.span) * k;
      if (g.yaw != null) ov.yaw += angleDiff(ov.yaw, g.yaw) * k;
      if (Math.abs(g.tx - ov.tx) + Math.abs(g.tz - ov.tz) + Math.abs(g.ty - ov.ty) < 0.03 && (g.span == null || Math.abs(g.span - ov.span) < 0.06) && (g.yaw == null || Math.abs(angleDiff(ov.yaw, g.yaw)) < 0.004)) ov.goal = null;
    }
    if (keys.size) {
      const turn = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
      const tilt = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0);
      if (turn || tilt) { ov.yaw += turn * 1.1 * dt; ov.pitch = clamp(ov.pitch + tilt * 0.7 * dt, 18 * RAD, 82 * RAD); ov.goal = null; moving = true; }
    }
    if (easeInsets(dt)) moving = true;
    return moving;
  }

  // metres from the top of the screen to the bottom at the point being looked at, and how far back the camera sits for that
  const ovHeight = () => ov.span / clamp(W / H, 0.62, 1.6);
  const ovDist = () => (ovHeight() / 2) / Math.tan((ov.fov * RAD) / 2);

  // A place whose overview gives no span of its own (OV.fit) is framed, each time the overview opens, to hold every pin and every price tag at
  // the screen's own shape: a pin on a roof, or the narrow width of a phone, used to push one off the edge. The place's own turn and tilt are
  // kept; only the point looked at (slid along the ground) and the span are fitted, in a few rounds, inside the zoom a visitor has anyway.
  function fitHome() {
    if (!OV || !OV.fit || !ovHome) return;
    const pts = [];
    for (const d of hotspots.list) pts.push(d.focus);
    for (const d of displays.list) {
      pts.push(d.tag && d.tag.position ? d.tag.position : d.focus);
      if (d.kind === 'car' && d.size > 0) { const h = d.size * 0.4; for (const sx of [-h, h]) for (const sz of [-h, h]) pts.push({ x: d.focus.x + sx, y: OV.target[1], z: d.focus.z + sz }); }   // the car's own footprint
    }
    if (!pts.length) return;
    const yaw = OV.heading * RAD, pitch = OV.pitch * RAD, cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
    const f = [sy * cp, -sp, -cy * cp], r = [cy, 0, sy], u = [sp * sy, cp, -sp * cy], g = [sy, 0, -cy];   // forward, right, up of the camera; g is forward along the ground
    const tanHalf = Math.tan((OV.fov * RAD) / 2), aspect = W / H;
    // the part of the screen kept clear: a margin at the sides, the top bar and notice, the hint at the foot
    const wx0 = -1 + Math.min(0.4, 44 / (W / 2)), wx1 = 1 - Math.min(0.4, 44 / (W / 2)), wy0 = -1 + Math.min(0.45, 96 / (H / 2)), wy1 = 1 - Math.min(0.45, 112 / (H / 2));
    let tx = OV.target[0], tz = OV.target[2], span = OV.span;
    for (let round = 0; round < 10; round++) {
      const dist = (span / clamp(aspect, 0.62, 1.6) / 2) / tanHalf;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        const qx = p.x - tx, qy = p.y - OV.target[1], qz = p.z - tz;
        const k = tanHalf * (dist + qx * f[0] + qy * f[1] + qz * f[2]);   // half the height the lens shows at that point's depth
        if (!(k > 0.01)) continue;
        const nx = (qx * r[0] + qy * r[1] + qz * r[2]) / (k * aspect), ny = (qx * u[0] + qy * u[1] + qz * u[2]) / k;   // -1 .. 1 across and up the screen
        x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
      }
      if (!isFinite(x0 + x1 + y0 + y1)) return;
      // slide so the middle of the content sits in the middle of the clear part of the screen, then scale so it fills that part
      const dx = ((x0 + x1) - (wx0 + wx1)) / 2 * tanHalf * dist * aspect, dy = ((y0 + y1) - (wy0 + wy1)) / 2 * tanHalf * dist;
      tx += r[0] * dx + g[0] * dy / sp; tz += r[2] * dx + g[2] * dy / sp;
      const need = Math.max((x1 - x0) / (wx1 - wx0), (y1 - y0) / (wy1 - wy0)) * 1.06;
      span = clamp(span * clamp(need, 0.6, 1.8), OV.span * 0.5, OV.span * 1.7);
    }
    if (![tx, tz, span].every(isFinite)) return;
    ovHome.tx = tx; ovHome.tz = tz; ovHome.span = span;
    ovZoom.min = span * 0.2; ovZoom.max = span * 1.7;
  }

  function placeCamera() {
    if (mode === 'overview') {
      const d = ovDist(), cp = Math.cos(ov.pitch), sp = Math.sin(ov.pitch);
      cam.position.set(ov.tx - Math.sin(ov.yaw) * cp * d, ov.ty + sp * d, ov.tz + Math.cos(ov.yaw) * cp * d);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(-ov.pitch, -ov.yaw, 0);
    } else {
      cam.position.set(pose.x, pose.y, pose.z);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(pose.pitch, -pose.yaw, 0);
    }
    dome.position.set(cam.position.x, 0, cam.position.z);
    cam.updateMatrixWorld();   // everything that projects a point right after this (pins, tags, picking, the test hooks) sees THIS pose, not the last drawn one
  }

  // ---- walking or the overview (the switch dips through black for a moment)
  function setMode(next) {
    if (!ov || (next !== 'walk' && next !== 'overview') || next === modeWanted) return false;
    modeWanted = next;
    const apply = () => {
      if (modeWanted !== next || mode === next) return;
      mode = next; job = null; look = null; keys.clear();
      hoverId = null; shell.showTip(''); canvas.classList.remove('nks-pointing');   // a name tip (and the pointing hand) that belonged to the other view must not stay
      const over = mode === 'overview';
      cam.near = over ? 1 : 0.05; cam.far = over ? 700 : 500;
      if (plate) { plate.visible = over; if (groundMesh) groundMesh.visible = !over; if (farMesh) farMesh.visible = !over; for (const s of scenery) s.visible = !over; }
      if (lk) lk.setOverview(over);
      if (scene.fog && walkFog) { scene.fog.near = over ? 1e5 : walkFog.near; scene.fog.far = over ? 2e5 : walkFog.far; }   // no haze when seen from afar
      if (over) {
        fitHome();
        Object.assign(ov, { tx: ovHome.tx, ty: ovHome.ty, tz: ovHome.tz, span: ovHome.span, goal: null });
        if (selectedRef) overviewTo(selectedRef);
      }
      applyFov();
      if (!over && selectedRef) goTo(selectedRef);
      shell.modeChanged(mode);
      invalidate();
    };
    if (reducedMotion()) apply(); else shell.fadeThrough(apply);
    return true;
  }
  // in the overview, bring the camera's point of interest to a car or a pin
  function overviewTo(ref) {
    const d = thingOf(ref); if (!d) return;
    const size = d.kind === 'page' ? 9 : d.kind === 'car' ? d.size * 3.4 : d.size * 8;
    ov.goal = { tx: d.focus.x, ty: d.kind === 'page' ? d.focus.y - 1.2 : d.focus.y, tz: d.focus.z, span: clamp(size, ovZoom.min, ovZoom.max) };
  }

  // ---- frame loop, adapting the sharpness to the device
  let last = performance.now(), slow = 0, fast = 0, running = true, rafId = 0;
  function frame(now) {
    rafId = requestAnimationFrame(frame);
    if (!running || lost.v) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const moved = step(dt);
    if (moved || dirty) {
      placeCamera();
      if (radar) { radar.el.hidden = mode !== 'walk'; if (mode === 'walk') radar.update(pose.x, pose.z, pose.yaw); }
      displays.update(cam, mode === 'overview', W, H);
      // the parts of the page that lie over the view (top bar, notice pill), in this canvas's own pixels: a pin never shows through them
      const cr = canvas.getBoundingClientRect();
      const covered = shell.obstacles().map(r => [r[0] - cr.left, r[1] - cr.top, r[2] - cr.left, r[3] - cr.top]);
      hotspots.update(cam, H, mode === 'overview' ? ov.span : null, W, covered);
      renderer.render(scene, cam);
      dirty = moved;
      if (moved) {
        const ms = dt * 1000;
        if (ms > 36) { slow++; fast = 0; } else if (ms < 20) { fast++; slow = 0; } else { slow = 0; fast = 0; }
        if (slow > 40 && pixelRatio > 0.8) { pixelRatio = Math.max(0.8, pixelRatio * 0.8); resize(); slow = 0; }
        else if (fast > 240 && pixelRatio < maxPixelRatio) { pixelRatio = Math.min(maxPixelRatio, pixelRatio * 1.15); resize(); fast = 0; }
      }
    }
  }
  const onVis = () => { running = !document.hidden; last = performance.now(); if (running) invalidate(); };
  document.addEventListener('visibilitychange', onVis);
  rafId = requestAnimationFrame(frame);

  // ---- picking
  const ray = new THREE.Raycaster(); ray.far = 90;
  const ndc = new THREE.Vector2();
  function setRay(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    placeCamera(); cam.updateMatrixWorld();
    ray.far = mode === 'overview' ? ovDist() * 2.6 : 90;
    ray.setFromCamera(ndc, cam);
  }
  // What is under the pointer: a product, or a pin for a page. A price tag is DRAWN over every pin (displays.js renderOrder 8 against 6),
  // so a tag under the pointer wins however near the pin is; otherwise the nearer one wins. Of the pins the ray meets, the one whose
  // middle is nearest (in radii of its own round picture) wins, not the one nearest the camera; a pin that has faded out is never picked.
  function pick(clientX, clientY) {
    setRay(clientX, clientY);
    let best = null;
    const wall = backdrop ? ray.intersectObject(backdrop, false)[0] : null, limit = wall ? wall.distance : Infinity;
    for (const h of ray.intersectObjects(displays.pickables, true)) {
      // behind the wall of a cut scan: not pickable (a price tag in the overview is drawn over the wall, without a depth test, so it is)
      if (h.distance > limit && !(mode === 'overview' && h.object.isSprite)) continue;
      if (!shown(h.object)) continue;                  // hidden
      let o = h.object; while (o && !(o.userData && o.userData.pid)) o = o.parent;
      if (o) { best = { kind: 'product', id: o.userData.pid, dist: h.distance, tag: !!h.object.isSprite }; break; }
    }
    let pin = null, near = Infinity;
    for (const h of ray.intersectObjects(hotspots.pickables, false)) {
      if (!shown(h.object)) continue;
      const o = h.object, n = h.point.distanceTo(o.position) / Math.max(1e-6, o.scale.x * PIN_SHAPE.DISC_D / PIN_SHAPE.W / 2);
      if (n < near) { near = n; pin = h; }
    }
    if (pin && pin.distance < limit && (!best || (!best.tag && pin.distance < best.dist))) best = { kind: 'page', id: pin.object.userData.hid, dist: pin.distance };
    return best;
  }
  function pickProduct(clientX, clientY) { const t = pick(clientX, clientY); return t && t.kind === 'product' ? t.id : null; }
  // The point on the walkable ground under the pointer: march along the ray until it dips under the ground.
  function pickGround(clientX, clientY) {
    setRay(clientX, clientY);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y > -0.01) return null;
    let prev = 0;
    const tMax = mode === 'overview' ? ovDist() * 2.4 : 80, dt = mode === 'overview' ? 0.3 : 0.12;
    for (let t = 0.2; t < tMax; t += dt) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y <= nav.ground(x, z) + 0.02) {
        let lo = prev, hi = t;
        for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (o.y + d.y * m <= nav.ground(o.x + d.x * m, o.z + d.z * m) + 0.02) hi = m; else lo = m; }
        return { x: o.x + d.x * hi, z: o.z + d.z * hi };
      }
      prev = t;
    }
    return null;
  }

  // ---- pointer input: drag to look, tap to select or walk, pinch or wheel to zoom
  const pointers = new Map();
  let gesture = null;
  canvas.addEventListener('pointerdown', e => {
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) gesture = { id: e.pointerId, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false, mouse: e.pointerType === 'mouse', button: e.button };
    else if (pointers.size === 2) { const [a, b] = [...pointers.values()]; gesture = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y), fov0: pose.fov, span0: ov ? ov.span : 0, moved: true }; }
    shell.interacted();
  });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') hover(e);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (!gesture) return;
    if (gesture.pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (gesture.d0 > 10) {
        if (mode === 'overview') { ov.span = clamp(gesture.span0 * gesture.d0 / d, ovZoom.min, ovZoom.max); ov.goal = null; }
        else { pose.fov = clamp(gesture.fov0 * gesture.d0 / d, 34, 85); applyFov(); }
        invalidate();
      }
      return;
    }
    if (!gesture.moved && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 7) { gesture.moved = true; canvas.classList.add('nks-grabbing'); }
    if (gesture.moved) {
      if (mode === 'overview') {
        // turn the place: drag sideways to circle it, up or down to tilt
        ov.yaw -= dx * 0.0062; ov.pitch = clamp(ov.pitch + dy * 0.004, 18 * RAD, 82 * RAD); ov.goal = null;
      } else {
        const k = (cam.fov * RAD) / H;     // radians of turn per pixel: the world follows the finger
        pose.yaw -= dx * k; pose.pitch += dy * k; pose.pitch = clamp(pose.pitch, -1.25, 1.25);
        look = null; if (job) { job.yawEnd = job.pitchEnd = undefined; job.free = true; }
      }
      invalidate();
    }
  });
  // a tap is a short press of the main button (or a finger) that was let go, never a right or middle click and never a touch the system took away
  const endPointer = (e, cancelled) => {
    const g = gesture;
    pointers.delete(e.pointerId);
    canvas.classList.remove('nks-grabbing');
    if (g && !g.pinch && g.id === e.pointerId && !g.moved && !cancelled && g.button === 0 && performance.now() - g.t < 1500) tap(e.clientX, e.clientY);
    if (pointers.size === 0) gesture = null;
    else if (pointers.size === 1 && g && g.pinch) gesture = { id: [...pointers.keys()][0], sx: 0, sy: 0, t: 0, moved: true };
  };
  canvas.addEventListener('pointerup', e => endPointer(e, false));
  canvas.addEventListener('pointercancel', e => endPointer(e, true));
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    // a wheel that reports lines or pages (Firefox) is turned into pixels, so it zooms as fast as one that reports pixels
    const dy = clamp(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY, -240, 240);
    if (mode === 'overview') { ov.span = clamp(ov.span * Math.exp(dy * 0.0012), ovZoom.min, ovZoom.max); ov.goal = null; }
    else { pose.fov = clamp(pose.fov * Math.exp(dy * 0.0012), 34, 85); applyFov(); }
    invalidate(); shell.interacted();
  }, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  function hover(e) {
    const t = pick(e.clientX, e.clientY), key = t ? t.kind + ':' + t.id : null;
    if (key === hoverId) { if (t) shell.showTip(tipFor(t), e.clientX, e.clientY); return; }
    hoverId = key;
    canvas.classList.toggle('nks-pointing', !!t);
    shell.showTip(t ? tipFor(t) : '', e.clientX, e.clientY);
  }
  function tipFor(t) {
    if (t.kind === 'page') { const pg = business.pages.find(p => p.id === t.id); return pg ? pg.title : ''; }
    const p = inventory.byId.get(t.id); if (!p) return '';
    return p.title + (p.colourway ? ' · ' + p.colourway : '') + (p.priceMin != null ? '  ·  ' + money(p.priceMin, business.currency, business.locale) + p.priceMark : '');
  }
  canvas.addEventListener('pointerleave', () => { hoverId = null; shell.showTip(''); canvas.classList.remove('nks-pointing'); });

  function tap(x, y) {
    hoverId = null; shell.showTip(''); canvas.classList.remove('nks-pointing');   // a tap opens or moves something: the name tip of what was under the pointer is done
    const t = pick(x, y);
    if (t) { if (t.kind === 'page') shell.pickedPageInView(t.id); else shell.pickedInView(t.id); return; }
    const g = pickGround(x, y);
    if (!g) return;
    if (mode === 'overview') {
      // tapping bare ground in the overview brings that spot to the middle
      if (shell.panelOpen()) shell.clear();
      // keep the middle of the picture on the place (on its slab if it has one), so a stray tap cannot send it off into the void
      const pl = OV.plate, lim = ovHome.span;
      const cx = pl ? clamp(g.x, pl.x0, pl.x1) : clamp(g.x, ovHome.tx - lim, ovHome.tx + lim), cz = pl ? clamp(g.z, pl.z0, pl.z1) : clamp(g.z, ovHome.tz - lim, ovHome.tz + lim);
      ov.goal = { tx: cx, ty: nav.ground(cx, cz) + 0.4, tz: cz, span: null };
      return;
    }
    const route = nav.path(pose.x, pose.z, g.x, g.z);
    if (!route) return;
    if (shell.panelOpen()) shell.clear();
    walk(route, { speed: 3.4 });
  }

  // ---- keyboard
  const KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'Shift'];
  const onKeyDown = e => {
    if (e.target && /^(input|textarea|select)$/i.test(e.target.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // a browser shortcut (Ctrl+S, Ctrl+D, Cmd+W...) is not a step
    // keys typed inside a dialog, the list or a panel belong to it (the arrow keys scroll it); they do not move the camera behind it
    if (e.target && e.target.closest && e.target.closest('.nks-dialog-wrap, .nks-catalog, .nks-panel')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (KEYS.includes(k)) { keys.add(k); if (k.startsWith('Arrow')) e.preventDefault(); shell.interacted(); invalidate(); }
    else if (k === '+' || k === '=') { if (mode === 'overview') { ov.span = clamp(ov.span * 0.85, ovZoom.min, ovZoom.max); ov.goal = null; } else { pose.fov = clamp(pose.fov - 5, 34, 85); applyFov(); } invalidate(); }
    else if (k === '-') { if (mode === 'overview') { ov.span = clamp(ov.span / 0.85, ovZoom.min, ovZoom.max); ov.goal = null; } else { pose.fov = clamp(pose.fov + 5, 34, 85); applyFov(); } invalidate(); }
  };
  const onKeyUp = e => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; keys.delete(k); };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);

  // ---- going to a product, or to a pin
  // The thing a reference points at: a product's display or a page's pin.
  const thingOf = ref => (ref ? (ref.kind === 'page' ? hotspots.byPage.get(ref.id) : displays.byId.get(ref.id)) : null);

  // Where to stand: in front of it, as far back as it takes to fit it in the visible part of the screen.
  function standFor(d) {
    // f: the camera's focal length in pixels. The item should take `fill` of the part of the screen the panel leaves free.
    const ins = shell.insets(), effW = Math.max(120, W - ins.right);
    const f = (H / 2) / Math.tan((cam.fov * RAD) / 2);
    const car = d.kind === 'car', pin = d.kind === 'page';
    const fill = car ? 0.6 : pin ? 0.42 : 0.34, width = car ? d.size * 0.85 : pin ? d.stand.width : d.size;
    let dist = pin && d.stand.dist > 0 ? d.stand.dist : (width * f) / (fill * effW);
    dist = clamp(dist, car ? 4.2 : pin ? 3 : 1.5, car ? 13 : pin ? 14 : 3.2);
    const o = d.stand.heading;
    // first choice: a spot with a clear view (no other car in the way); second choice: any spot that can see it
    for (const strict of car ? [true, false] : [false]) for (const scale of [1, 0.82, 0.66]) for (const a of d.stand.angles) {
      const h = (o + a) * RAD, sx = d.focus.x + Math.sin(h) * dist * scale, sz = d.focus.z - Math.cos(h) * dist * scale;
      if (!nav.walkable(sx, sz)) continue;
      if (car && !(strict ? nav.visibleOutside(sx, sz, d.focus.x, d.focus.z, d.footprint) : nav.sees(sx, sz, d.focus.x, d.focus.z))) continue;
      return { x: sx, z: sz };
    }
    return nav.nearest(d.focus.x + Math.sin(o * RAD) * dist, d.focus.z - Math.cos(o * RAD) * dist, 12);
  }

  // Walk up to a car or a pin and face it. In the overview the camera's centre moves to it instead.
  function goTo(ref) {
    const d = thingOf(ref);
    if (!d) { invalidate(); return; }
    if (mode === 'overview') { overviewTo(ref); invalidate(); return; }
    const s = standFor(d);
    if (!s) { invalidate(); return; }
    const gy = nav.ground(s.x, s.z) + E.eye, dx = d.focus.x - s.x, dz = d.focus.z - s.z;
    const yaw = Math.atan2(dx, -dz), pitch = Math.atan2(d.focus.y - gy, Math.hypot(dx, dz));
    const route = nav.path(pose.x, pose.z, s.x, s.z);
    if (reducedMotion() || !route) {
      job = null; pose.x = s.x; pose.z = s.z; pose.y = gy; look = { yaw, pitch }; pose.yaw = yaw; pose.pitch = pitch;
    } else {
      walk(route, { speed: 5.2, yaw, pitch });
    }
    invalidate();
  }
  function focus(id) {
    selectedRef = { kind: 'product', id }; displays.setSelected(id); hotspots.setSelected(null); if (radar) radar.setSelected(id);
    goTo(selectedRef);
  }
  function focusPage(id) {
    selectedRef = { kind: 'page', id }; displays.setSelected(null); hotspots.setSelected(id); if (radar) radar.setSelected(id);
    goTo(selectedRef);
  }
  function clearFocus() {
    selectedRef = null; displays.setSelected(null); hotspots.setSelected(null); if (radar) radar.setSelected(null);
    if (mode === 'overview') ov.goal = { tx: ovHome.tx, ty: ovHome.ty, tz: ovHome.tz, span: ovHome.span };   // back out to the whole place
    invalidate();
  }

  // ---- hand back
  const order = displays.list.map(d => d.product.id);
  const slotLabels = new Map(displays.list.map(d => [d.product.id, d.slot.label || '']));
  if (E.carModels) {
    // give the car models a moment; a slow one finishes later and swaps in by itself (the stand-in shows until then). A visitor on a slow connection is not
    // made to look at a loading screen for the 3 to 6 MB of models: after a few seconds the place opens, and each car changes into its model when it arrives.
    shell.setProgress(0.96, 'Loading the cars');
    await Promise.race([carsReady, new Promise(r => setTimeout(r, 3500))]);
  }
  // Every shader is compiled NOW, while the loading screen is still up (in the browsers that can compile off the main thread, without freezing the page);
  // left to the first frame it is a freeze of a second or more on a weak computer, at the moment the visitor first sees the place.
  shell.setProgress(0.98, 'Getting the light ready');
  try {
    placeCamera(); cam.updateMatrixWorld();
    if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.race([renderer.compileAsync(scene, cam), new Promise(r => setTimeout(r, 12000))]);
    else renderer.compile(scene, cam);       // (no parallel compiling here: it is done in one go, still behind the loading screen)
  } catch (e) { /* the first frame compiles them, as it used to */ }
  shell.setProgress(1, 'Ready');
  invalidate();

  // Where does a ray first meet the scanned model? For placing pins on a building: ask it from a point
  // (origin, direction) or from a spot on the screen. Gives the point, the way the surface faces, and the distance.
  function probeWith(origin, dir) {
    const r = new THREE.Raycaster(origin.clone(), dir.clone().normalize(), 0, 600);
    E.group.updateMatrixWorld(true);
    for (const h of r.intersectObject(E.group, true)) {
      // the ground and the dark wall that stands behind a cut-away scan are not part of the model that is being measured
      if (h.object === groundMesh || h.object.name === 'nks-scan-backdrop' || !h.face) continue;
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.dot(dir) > 0) n.negate();   // a ray that meets the back of a face reports the side it came from
      const q = v => Math.round(v * 100) / 100;
      return { x: q(h.point.x), y: q(h.point.y), z: q(h.point.z), nx: q(n.x), ny: q(n.y), nz: q(n.z), dist: q(h.distance) };
    }
    return null;
  }

  return {
    info: { order, slotLabels, kind: E.kind, zone: !!radar, pages: [...hotspots.byPage.keys()], look: lk && lk.times.length > 1 ? { times: lk.times, current: () => lk.time, set: id => applyTime(id, true) } : null },
    time: () => (lk ? lk.time : null),
    setTime: id => { if (lk && lk.times.some(t => t.id === id)) { applyTime(id, false); return lk.time; } return null; },
    // swap in car models from a description like environment.json's "carModels" (also used by tests)
    upgradeCars: models => displays.upgradeCars(models, { anisotropy, small, onEach: () => { if (lk) lk.refreshCars(); invalidate(); } }).then(n => { invalidate(); return n; }),
    focus, focusPage, clearFocus,
    hasOverview: !!ov,
    mode: () => modeWanted,
    setMode,
    pose: () => ({ x: pose.x, z: pose.z, yaw: pose.yaw / RAD, pitch: pose.pitch / RAD, fov: pose.fov }),
    // where a product (or the pin of a page, with kind 'page') is on the screen right now (client pixels), for tests and for support
    project(id, kind = 'product') {
      const d = thingOf({ kind, id }); if (!d) return null;
      placeCamera(); cam.updateMatrixWorld();
      const v = d.focus.clone().project(cam), r = canvas.getBoundingClientRect();
      const x = r.left + (v.x * 0.5 + 0.5) * r.width, y = r.top + (-v.y * 0.5 + 0.5) * r.height;
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.92;
      const t = visible ? pick(x, y) : null;
      return { x, y, visible, clear: !!t && t.kind === kind && t.id === id };   // clear: nothing else is in front of it
    },
    // Where the price tags and the pins are on the screen right now, in client pixels, for tests and for support:
    // { tags: [{ id, x0, y0, x1, y1 }], pins: [{ id, alpha, named, below, disc: [x0, y0, x1, y1], name: [..] | null }], covered: [[l, t, r, b]] }
    // (below: the name stands under the round part, which it does only where there is no room above it)
    // (covered: the parts of the page that lie over the view). The name's width is an estimate (the widest a name can be).
    rects() {
      placeCamera(); cam.updateMatrixWorld();
      const r = canvas.getBoundingClientRect(), k = Math.tan(cam.fov * RAD / 2);
      const box = sp => {
        const v = sp.position.clone().project(cam); if (v.z > 1) return null;
        // a sprite is sized by its DEPTH along the view axis (not its distance): off the middle of the view it is drawn larger than distance would say
        const depth = -sp.position.clone().applyMatrix4(cam.matrixWorldInverse).z;
        const ppu = r.height / (2 * Math.max(0.01, depth) * k), w = sp.scale.x * ppu, h = sp.scale.y * ppu;
        const cx = r.left + (v.x * 0.5 + 0.5) * r.width, cy = r.top + (-v.y * 0.5 + 0.5) * r.height;
        return { cx, cy, w, h, x0: cx - sp.center.x * w, y0: cy - (1 - sp.center.y) * h, x1: cx + (1 - sp.center.x) * w, y1: cy + sp.center.y * h };
      };
      const out = { tags: [], pins: [], covered: shell.obstacles() };
      for (const d of displays.list) {
        if (!d.tag || !d.tag.visible) continue;
        const q = box(d.tag); if (q) out.tags.push({ id: d.product.id, x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1 });
      }
      out.hiddenPins = hotspots.list.filter(d => !d.sprite.visible).map(d => d.pageId);   // pins faded out (under the page's own bars, cut by the top edge, behind the camera)
      for (const d of hotspots.list) {
        if (!d.sprite.visible) continue;
        const q = box(d.sprite); if (!q) continue;
        const s = q.w / PIN_SHAPE.W, rad = PIN_SHAPE.DISC_D * s / 2, S = d.below ? PIN_SHAPE.DOWN : PIN_SHAPE.UP;   // the name stands above the round part, or under it when there is no room above
        out.pins.push({
          id: d.pageId, alpha: d.sprite.material.opacity, named: !!d.labelled, below: !!d.below,
          disc: [q.cx - rad, q.cy - rad, q.cx + rad, q.cy + rad],
          name: d.labelled ? [q.cx - 0.45 * q.w, q.cy + (S.PILL_TOP - S.DISC_Y) * s, q.cx + 0.45 * q.w, q.cy + (S.PILL_BOTTOM - S.DISC_Y) * s] : null
        });
      }
      return out;
    },
    // what a tap at this spot of the screen would open: { kind: 'product' | 'page', id, tag } or null (for tests and for support)
    pickAt(clientX, clientY) { const t = pick(clientX, clientY); return t ? { kind: t.kind, id: t.id, tag: !!t.tag } : null; },
    probeScreen(clientX, clientY) { setRay(clientX, clientY); return probeWith(ray.ray.origin, ray.ray.direction); },
    probeRay(ox, oy, oz, dx, dy, dz) { return probeWith(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, dy, dz)); },
    overview: () => (ov ? { tx: ov.tx, ty: ov.ty, tz: ov.tz, yaw: ov.yaw / RAD, pitch: ov.pitch / RAD, span: ov.span, moving: !!ov.goal } : null),
    moving: () => !!job || !!look || (mode === 'overview' && !!ov.goal),
    setPose(x, z, yawDeg, pitchDeg) { job = null; look = null; pose.x = x; pose.z = z; pose.yaw = yawDeg * RAD; pose.pitch = pitchDeg * RAD; pose.y = nav.ground(x, z) + E.eye; invalidate(); },
    // put the overview camera somewhere exact (for tests and for composing screenshots)
    setOverview(o) { if (!ov) return; if (o.tx != null) ov.tx = o.tx; if (o.ty != null) ov.ty = o.ty; if (o.tz != null) ov.tz = o.tz; if (o.heading != null) ov.yaw = o.heading * RAD; if (o.pitch != null) ov.pitch = o.pitch * RAD; if (o.span != null) ov.span = clamp(o.span, ovZoom.min, ovZoom.max); ov.goal = null; invalidate(); },
    stats: () => {
      let lights = 0, casters = 0, key = 0, all = 0; scene.traverse(o => { if (o.isLight) all++; if (o.isLight && o.castShadow) { lights++; key = Math.max(key, o.intensity); } if (o.isMesh && o.castShadow && o.visible) casters++; });
      return { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, pixelRatio, kind: E.kind, products: displays.list.length, slots: E.slots.length, pins: hotspots.list.length, realCars: displays.list.filter(d => d.real).length, mode, shadows: { on: renderer.shadowMap.enabled, lights, casters, key, allLights: all } };
    },
    nav,
    dispose() {
      running = false; cancelAnimationFrame(rafId); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis); document.removeEventListener('nks:changed', invalidate);
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      renderer.dispose(); canvas.remove();
    }
  };
}

// The base the place sits on in the overview: a flat slab of asphalt with a clean edge, so the place reads as a model.
// lit: the space has a look (sun, shadows, wet ground), so the slab is lit asphalt like the lot, not a flat picture
function makePlate(p, groundColor, lit) {
  const w = p.x1 - p.x0, d = p.z1 - p.z0, thick = 1.1, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, g = new THREE.Group();
  const lift = new THREE.Color(p.color || 'white').multiplyScalar(p.color ? 1 : 1.55);   // the asphalt picture is dark, so brighten it
  const map = asphaltTexture(w / 3, d / 3);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lit ? new THREE.MeshStandardMaterial({ map, roughness: 0.9, color: p.color ? new THREE.Color(p.color) : new THREE.Color(0xffffff) }) : new THREE.MeshBasicMaterial({ map, color: lift, toneMapped: false }));
  top.rotation.x = -Math.PI / 2; top.position.set(cx, p.y + 0.004, cz);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, thick, d), new THREE.MeshBasicMaterial({ color: 0x17191d, toneMapped: false }));
  body.position.set(cx, p.y - thick / 2 - 0.01, cz);
  g.add(body, top); g.userData.top = top;
  return g;
}

// A big sphere with a colour gradient, kept centred on the viewer.
function makeSkyDome(sky) {
  const g = new THREE.SphereGeometry(300, 24, 14), n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = g.attributes.position.getY(i) / 300;
    if (y > 0) c.copy(sky.mid).lerp(sky.top, Math.pow(y, 0.6)); else c.copy(sky.mid).lerp(sky.bottom, Math.min(1, -y * 3));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -10; m.frustumCulled = false;
  return m;
}
