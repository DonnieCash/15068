// PART 1 of 5 (environment): the look. What makes a frame read as a modern open-world game rather than a model viewer:
//   a real-looking sky (sun, haze, clouds, stars) that the fog, the light and the reflections all agree with; glossy paint and glass that reflect
//   that sky; wet dark ground; lit lamps with a glow; and a film grade (vignette, a little grain, warm and cool tones).
// Everything here is made by code from numbers. No pictures, no models, nothing from any game.
//
// environment.json:
//   "look": { "time": "dusk", "times": ["golden", "dusk", "night"], "wet": 0.6, "glow": 1, "grade": 1, "lamps": [[x, y, z], ...],
//             "sun": { "az": 240, "el": 8 }, "sky": { "top": "#..", "mid": "#..", "hor": "#.." } }
//   "look": false   turns it off.   Lots and scans get it by default (golden hour); rooms get it only when they ask.
// A visitor can change the time of day in the Help dialog (the choice is remembered in this browser).
import * as THREE from '../lib/three.js';
import { glowTexture } from './textures.js';

const RAD = Math.PI / 180;

// ---- the times of day. Colours are sRGB hex. az: the compass bearing of the sun (0 = toward -z, 90 = toward +x), el: its height in degrees.
export const TIMES = {
  // sun.behind: when the space says which way a visitor first looks, the sun stands that many degrees to the side of straight behind them (front light, shadows
  // falling away), the way a dealer's photographer would shoot it. Without it (or with look.sun.az) the compass bearing az is used.
  day: {
    label: 'Day',
    sky: { top: '#2f6fd0', mid: '#86b6ee', hor: '#d9e8f6', gnd: '#555a62' },
    sun: { az: 215, el: 50, behind: 54, color: '#fff2dc', glow: 0.7 }, sunLight: 4.2,
    hemi: { sky: '#cfe2ff', gnd: '#5d5f66', i: 0.5 }, fog: '#c4d8ec', fogK: 1.0, exposure: 0.88,
    cloud: 0.5, cloudLit: '#ffffff', cloudShade: '#9db4d2', stars: 0, lamps: 0, wet: 0.15, softbox: 2.4, ridge: '#86a1bd', town: 0,
    grade: { wash: 0.22, top: '#9cc8ff', bot: '#ffe0b0', vig: 0.24, grain: 0.035 }
  },
  golden: {
    label: 'Golden hour',
    sky: { top: '#35639f', mid: '#d99f78', hor: '#ffc98f', gnd: '#3b332f' },
    sun: { az: 240, el: 17, behind: -50, color: '#ffd2a6', glow: 1.0 }, sunLight: 4.4,
    hemi: { sky: '#9fb6e0', gnd: '#46413d', i: 0.55 }, fog: '#d8aa8e', fogK: 0.85, exposure: 0.95,
    cloud: 0.55, cloudLit: '#ffd9b0', cloudShade: '#7d6a86', stars: 0, lamps: 0.25, wet: 0.25, softbox: 1.6, ridge: '#8b6f78', town: 0.15,
    grade: { wash: 0.3, top: '#6f9ae0', bot: '#f0b078', vig: 0.32, grain: 0.045 }
  },
  dusk: {
    label: 'Dusk',
    sky: { top: '#16244a', mid: '#575a92', hor: '#ee9468', gnd: '#222228' },
    sun: { az: 250, el: 1.5, color: '#ff8c5c', glow: 1.15 }, sunLight: 1.1,
    hemi: { sky: '#7c92cc', gnd: '#34302e', i: 1.15 }, fog: '#5e5f94', fogK: 0.8, exposure: 1.5,
    cloud: 0.5, cloudLit: '#ffb08a', cloudShade: '#3a3f6e', stars: 0.12, lamps: 1, wet: 0.6, softbox: 0.7, ridge: '#2f3159', town: 0.7,
    grade: { wash: 0.3, top: '#4f78d8', bot: '#f09060', vig: 0.38, grain: 0.055 }
  },
  night: {
    label: 'Night',
    sky: { top: '#04081a', mid: '#0c1532', hor: '#25305a', gnd: '#13141a' },
    sun: { az: 250, el: 26, color: '#8da6ff', glow: 0.25 }, sunLight: 0.6,
    hemi: { sky: '#4a5c94', gnd: '#1c1b22', i: 0.95 }, fog: '#10183a', fogK: 0.75, exposure: 1.65,
    cloud: 0.25, cloudLit: '#4b5c96', cloudShade: '#0f1630', stars: 1, lamps: 1, wet: 0.8, softbox: 0.2, ridge: '#0a0f22', town: 1,
    grade: { wash: 0.3, top: '#3a58c0', bot: '#f08a50', vig: 0.44, grain: 0.06 }
  }
};
const ORDER = ['day', 'golden', 'dusk', 'night'];

// ---- environment.json "look" -> a settled description (or null for no look)
export function normalizeLook(raw, kind) {
  if (raw === false) return null;
  if (raw === undefined && kind === 'room') return null;          // a shop interior has no sky: it gets the look only when it asks
  const o = typeof raw === 'string' ? { time: raw } : raw && typeof raw === 'object' ? raw : {};
  const wanted = Array.isArray(o.times) ? o.times.filter(t => TIMES[t]) : ORDER.filter(t => t !== 'day' || kind !== 'scan');
  const times = wanted.length ? wanted : ['golden'];
  const time = TIMES[o.time] && times.includes(o.time) ? o.time : times.includes('golden') ? 'golden' : times[0];
  const num = (v, d, a, b) => (isFinite(Number(v)) && v !== null && v !== '' ? Math.min(b, Math.max(a, Number(v))) : d);
  const lamps = [];
  for (const l of Array.isArray(o.lamps) ? o.lamps : []) if (Array.isArray(l) && l.length >= 3 && l.slice(0, 3).every(v => isFinite(Number(v)))) lamps.push(l.slice(0, 3).map(Number));
  return {
    time, times, lamps,
    wet: o.wet == null ? null : num(o.wet, null, 0, 1),
    glow: num(o.glow, 1, 0, 2), grade: num(o.grade, 1, 0, 1.5),
    shadows: o.shadows !== false && kind !== 'scan',     // sun shadows (a scan has its own baked light)
    indoor: kind === 'room',
    sun: o.sun && typeof o.sun === 'object' ? o.sun : null,
    sky: o.sky && typeof o.sky === 'object' ? o.sky : null
  };
}

// ---- the sky: a gradient from the horizon, a sun with a glow, clouds that catch its light, stars at night
// octaves: how many layers of noise the clouds are made of (4 looks best; a phone does 2, as the sky is a full-screen pass that runs on every pixel above the horizon)
export function makeSkyMaterial(withClouds, octaves = 4) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
      uGlow: { value: 1 }, uCloud: { value: withClouds ? 0.5 : 0 }, uStars: { value: 0 }
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uTop, uMid, uHor, uGnd, uSunDir, uSunCol, uCloudLit, uCloudShade;
      uniform float uGlow, uCloud, uStars;
      varying vec3 vDir;
      // a hash of a lattice point: an integer mix (the two multipliers are the public-domain constants of Chris Wellons's "lowbias32"), written here, not copied
      float h21(vec2 p) {
        uvec2 q = uvec2(ivec2(floor(p)));
        uint n = (q.x * 1597334677u) ^ (q.y * 3812015801u);
        n ^= n >> 16; n *= 0x7feb352du; n ^= n >> 15; n *= 0x846ca68bu; n ^= n >> 16;
        return float(n) * (1.0 / 4294967295.0);
      }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < ${octaves}; i++) { s += a * vnoise(p); p = p * 2.03 + 17.3; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir); float h = d.y;
        vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.2, h));
        col = mix(col, uTop, smoothstep(0.12, 0.8, h));
        col += uHor * 0.22 * exp(-abs(h) * 8.0);
        col = mix(col, uGnd, smoothstep(0.0, -0.1, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(s, 4.0) * 0.12 + pow(s, 26.0) * 0.38 + pow(s, 240.0) * 1.5) * uGlow;
        col += uSunCol * 16.0 * smoothstep(0.99935, 0.9997, s) * uGlow * step(-0.02, h);
        if (uCloud > 0.01 && h > 0.01) {
          vec2 uv = d.xz / (h + 0.22) * 1.5;
          float n = fbm(uv + vec2(3.1, 1.7)), n2 = fbm(uv + uSunDir.xz * 0.14 + vec2(3.1, 1.7));
          float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.32, n);
          float lit = clamp(0.5 + (n - n2) * 4.5, 0.0, 1.0);
          vec3 cc = mix(uCloudShade, uCloudLit, lit) + uSunCol * pow(s, 8.0) * 0.45 * uGlow;
          col = mix(col, cc, cov * smoothstep(0.01, 0.22, h) * 0.92);
        }
        if (uStars > 0.01 && h > 0.04) {
          vec2 g = d.xz / (h + 0.1) * 48.0, id = floor(g), f = fract(g) - 0.5;
          vec2 jit = (vec2(h21(id + 3.1), h21(id + 7.7)) - 0.5) * 0.5;
          float st = step(0.9965, h21(id)) * smoothstep(0.11, 0.0, length(f - jit));
          col += vec3(st) * uStars * smoothstep(0.04, 0.35, h) * 1.3;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}
export function paintSky(mat, P, sunDir) {
  const u = mat.uniforms;
  u.uTop.value.set(P.sky.top); u.uMid.value.set(P.sky.mid); u.uHor.value.set(P.sky.hor); u.uGnd.value.set(P.sky.gnd);
  u.uSunDir.value.copy(sunDir); u.uSunCol.value.set(P.sun.color); u.uGlow.value = P.sun.glow;
  u.uCloudLit.value.set(P.cloudLit); u.uCloudShade.value.set(P.cloudShade); u.uCloud.value = P.cloud; u.uStars.value = P.stars;
}

// what glossy things reflect: the same sky (with a very bright sun, so the highlights are crisp), a dark ground, and a soft overhead panel
// pm: ONE generator kept for the life of the look (making a new one for every change of time rebuilds its shaders). Returns the render target, which the caller
// must dispose with rt.dispose() before it makes the next one: disposing only its texture frees nothing, and each target is 9 MB of the GPU's memory.
export function makeEnv(pm, P, sunDir) {
  const sc = new THREE.Scene();
  const mat = makeSkyMaterial(false, 3); paintSky(mat, P, sunDir);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), mat); dome.frustumCulled = false; sc.add(dome);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(46, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(P.softbox), side: THREE.DoubleSide }));
  panel.position.set(-8, 34, 6); panel.lookAt(0, 0, 0); sc.add(panel);
  const rt = pm.fromScene(sc, 0.025);
  mat.dispose(); dome.geometry.dispose(); panel.geometry.dispose(); panel.material.dispose();
  return rt;
}

export const sunVector = (az, el) => new THREE.Vector3(Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD)).normalize();
const lerpColor = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);

// ---- the horizon: a ring of far hills with the roofs of a town on them, dark against the sky, a few windows lit; and the map of puddles
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rngf(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function makeHorizon(small) {
  const W = 2048, H = 256, A = cvs(W, H), B = cvs(W, H), g = A.getContext('2d'), b = B.getContext('2d'), r = rngf(21), TAU = Math.PI * 2;
  // the ridge is made of waves that fit the circle exactly, so the ring has no seam
  const ridge = x => H * 0.5 - (22 * Math.sin(TAU * 3 * x / W + 1) + 12 * Math.sin(TAU * 9 * x / W + 2.1) + 6 * Math.sin(TAU * 26 * x / W + 0.4) + 3 * Math.sin(TAU * 71 * x / W) + 18);
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 4) g.lineTo(x, ridge(x)); g.lineTo(W, H); g.closePath(); g.fill();
  b.fillStyle = '#ffd9a0';
  for (let x = 0; x < W - 20;) {
    const w = 8 + r() * 26, h = 6 + r() * 24, y = ridge(x + w / 2) - h + 5;
    g.fillRect(x, y, w, H);
    if (r() < 0.4) { g.beginPath(); g.moveTo(x - 2, y); g.lineTo(x + w / 2, y - 5 - r() * 7); g.lineTo(x + w + 2, y); g.fill(); }
    for (let k = 0; k < 4; k++) if (r() < 0.45) b.fillRect(x + 2 + r() * (w - 6), y + 3 + r() * Math.max(2, h - 8), 2, 2);
    x += w + r() * 22;
  }
  // a phone gets the ring at half size (the far hills are a few dozen pixels tall there): a quarter of the memory
  const half = c => { if (!small) return c; const h = cvs(W / 2, H / 2); h.getContext('2d').drawImage(c, 0, 0, W / 2, H / 2); return h; };
  const mk = (c0, mat) => { const c = half(c0), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1); mat.map = t; return new THREE.Mesh(new THREE.CylinderGeometry(255, 255, 80, 96, 1, true), mat); };
  const hills = mk(A, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
  const lights = mk(B, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  const ring = new THREE.Group(); ring.add(hills, lights); ring.position.y = -2; ring.renderOrder = -9; for (const m of [hills, lights]) { m.renderOrder = -9; m.frustumCulled = false; }
  return { ring, hills, lights };
}
let wetTex = null;
// where the asphalt is wet: wide soft patches that are much smoother (the value is multiplied into the roughness)
function wetMap() {
  if (wetTex) return wetTex;
  const S = 256, c = cvs(S, S), g = c.getContext('2d'), r = rngf(5);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  // every patch is drawn again one tile over where it crosses an edge, so the picture meets itself: no straight seam every 11 m of asphalt
  for (let i = 0; i < 22; i++) {
    const x0 = r() * S, y0 = r() * S, rad = 20 + r() * 52, a = (0.55 + r() * 0.35).toFixed(2);
    for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) {
      const x = x0 + dx, y = y0 + dy;
      if (x < -rad || x > S + rad || y < -rad || y > S + rad) continue;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(70,70,70,' + a + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  wetTex = new THREE.CanvasTexture(c); wetTex.wrapS = wetTex.wrapT = THREE.RepeatWrapping; return wetTex;
}

// ---------------------------------------------------------------------------------------------------------------------
// ctx: { renderer, scene, group (the space's group), cfg (normalizeLook result), small, stage, fogBase ({near, far} or null) }
export function createLook(ctx) {
  const { renderer, scene, group, cfg, small, stage } = ctx;
  // the sky is a full-screen pass: a shop interior sees only a window of it (no clouds there), and a phone makes its clouds of two layers of noise, not four
  const skyMat = makeSkyMaterial(!cfg.indoor, small ? 2 : 4);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  scene.add(dome);
  const hz = makeHorizon(small || cfg.indoor); dome.add(hz.ring);   // the ring moves with the sky
  const pmrem = new THREE.PMREMGenerator(renderer);                  // one generator, so a change of time does not rebuild its shaders

  // the lights the space made: the look turns them to the time of day (a shop interior keeps its own lamps)
  const hemis = [], suns = [];
  group.traverse(o => { if (o.isHemisphereLight) hemis.push(o); else if (o.isDirectionalLight) suns.push(o); });
  // A shop interior can be given the sun too: look.sun { az, el, i, color }. It shines in through the window; the walls, the ceiling and the furniture throw
  // its shadows (a bright patch with the window's bars across it, tables with shadows that fall away from the glass).
  let roomSun = null;
  if (cfg.indoor && cfg.shadows && cfg.sun && typeof cfg.sun === 'object') {
    roomSun = new THREE.DirectionalLight(new THREE.Color(cfg.sun.color || '#ffe2b8'), cfg.sun.i != null ? Number(cfg.sun.i) : 4);
    group.add(roomSun); suns.push(roomSun);
  }

  // ground that can look wet: the lot's asphalt, or the plain ground plane of a scan (made lit so it can reflect)
  const grounds = [];
  let wetNow = 0;
  function wetten(g) {
    const m = g.mesh.material;
    if (g.mesh.userData.grass) { m.color.copy(g.baseColor).multiplyScalar(1 - 0.2 * wetNow); m.roughness = 1; m.envMapIntensity = 0.5; return; }   // wet lawn is darker, not glossy
    m.color.copy(g.baseColor).multiplyScalar(1 - 0.38 * wetNow);
    m.roughness = 0.9 - 0.74 * wetNow; m.envMapIntensity = 0.5 + 1.5 * wetNow; m.needsUpdate = true;
  }
  function registerGround(o) {
    if (!o.isMesh || !o.material) return;
    if (o.name === 'nks-ground' && o.material.isMeshBasicMaterial) {
      const old = o.material;
      o.material = new THREE.MeshStandardMaterial({ map: old.map || null, color: old.color.clone(), roughness: 0.9, metalness: 0 });
      old.dispose();
    }
    if ((o.name === 'nks-ground' || o.name === 'nks-pad' || o.name === 'nks-far' || o.userData.ground) && o.material.isMeshStandardMaterial) {
      if (!o.userData.grass) { const gp = o.geometry.parameters || {}, tex = wetMap().clone(); tex.needsUpdate = true; tex.repeat.set((gp.width || 40) / 11, (gp.height || 40) / 11); o.material.roughnessMap = tex; }
      const g = { mesh: o, baseColor: o.material.color.clone() }; grounds.push(g); wetten(g);
    }
  }
  group.traverse(registerGround);

  // ---- shadows from the sun. Nothing in a storefront moves, so there is ONE shadow map for the whole place, drawn again only when something changes
  // (the time of day, a car model arriving): walking about costs nothing extra. Only the daylight times cast shadows (at dusk the sun is on the horizon and
  // the light comes from the sky and the lamps; a dark shadow of the whole building would only hide the lot).
  const shadowsOn = !!(cfg.shadows && suns.length && (!cfg.indoor || roomSun));
  // The set of lights never changes with the time of day (a change of the number of lights, or of which light casts a shadow, makes the graphics card compile
  // every shader again: a freeze of a second or more on a weak laptop). By day the "key" light is the sun and casts the shadows; at dusk and at night its
  // intensity goes to 0 and a second light with the same direction (no shadows) takes over.
  const fill = shadowsOn && !cfg.indoor ? new THREE.DirectionalLight(0xffffff, 0) : null;
  if (fill) group.add(fill);
  const shadowBox = new THREE.Box3();
  function castsShadow(o) {
    const m = o.material;
    if (!m || Array.isArray(m) || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial)) return false;   // glow planes and the sky are not lit things (a room's ceiling is Lambert and must block the sun)
    if (m.transparent && !(m.alphaTest > 0)) return false;                           // a soft picture does not make a hard shadow
    return !!(o.geometry && o.geometry.attributes && o.geometry.attributes.position);
  }
  if (shadowsOn) {
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    group.updateMatrixWorld(true);
    const scenery = new Set(group.userData.scenery || []);     // the lawn and the street: they take shadows but are far too big to be fitted to
    group.traverse(o => {
      if (!o.isMesh || o.userData.noShadow) return;
      if (scenery.has(o)) { o.receiveShadow = true; return; }
      const ground = o.name === 'nks-far' || o.name === 'nks-pad' || o.name === 'nks-ground';
      if (ground) { o.receiveShadow = true; if (o.name !== 'nks-far') shadowBox.union(new THREE.Box3().setFromObject(o)); return; }
      if (castsShadow(o)) {
        o.receiveShadow = true;
        const bx = new THREE.Box3().setFromObject(o), sz = bx.getSize(new THREE.Vector3());
        // a handle, a sill or a rod is too small to throw a shadow that anyone sees: it takes shadows but is not drawn into the shadow map
        if (Math.max(sz.x, sz.y, sz.z) >= 0.3) { o.castShadow = true; shadowBox.union(bx); }
      } else if (o.material && (o.material.isMeshStandardMaterial || o.material.isMeshLambertMaterial)) o.receiveShadow = true;
    });
    if (shadowBox.isEmpty()) shadowBox.set(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 6, 20));   // nothing to fit to: a box round the origin
    for (const s of suns) {
      const sh = s.shadow, size = small ? 1024 : 2048;
      sh.mapSize.set(size, size); sh.bias = -0.0006; sh.normalBias = 0.075; sh.radius = small ? 2.5 : 4;
    }
  }
  const lightSpace = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const corner = new THREE.Vector3(), centre = new THREE.Vector3();
  // the shadow camera is fitted to the box of the place, looking along the sun, so no resolution is wasted on empty ground
  function fitShadow(sun, sunDir) {
    shadowBox.getCenter(centre);
    sun.target.position.copy(centre); sun.target.updateMatrixWorld();
    sun.position.copy(centre).addScaledVector(sunDir, 90); sun.updateMatrixWorld();
    lightSpace.position.copy(sun.position); lightSpace.lookAt(centre); lightSpace.updateMatrixWorld(true);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? shadowBox.max.x : shadowBox.min.x, i & 2 ? shadowBox.max.y : shadowBox.min.y, i & 4 ? shadowBox.max.z : shadowBox.min.z).applyMatrix4(lightSpace.matrixWorldInverse);
      x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y); z0 = Math.min(z0, corner.z); z1 = Math.max(z1, corner.z);
    }
    const c = sun.shadow.camera, m = 2;
    c.left = x0 - m; c.right = x1 + m; c.bottom = y0 - m; c.top = y1 + m; c.near = Math.max(0.5, -z1 - 4); c.far = -z0 + 4; c.updateProjectionMatrix();
  }

  // glow: lamps (a halo and a pool of light on the ground) and, through displays, the cars' lamps
  const glows = new THREE.Group(); glows.name = 'nks-glows'; scene.add(glows);
  const lamps = [];
  const gt = glowTexture();
  function makeSprite(color, size, order) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: new THREE.Color(color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0 }));
    sp.scale.set(size, size, 1); sp.renderOrder = order; return sp;
  }
  function addLamp(x, y, z, color = '#ffd9a0', size = 5) {
    const halo = makeSprite(color, size, 4); halo.position.set(x, y, z); glows.add(halo);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(size * 2.6, size * 2.6), new THREE.MeshBasicMaterial({ map: gt, color: new THREE.Color(color), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0 }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.03, z); pool.renderOrder = 2; glows.add(pool);
    lamps.push({ halo, pool, o: 0.9, po: 0.5 });
  }
  for (const l of cfg.lamps) addLamp(l[0], l[1], l[2]);
  for (const d of group.userData.lamps || []) addLamp(d[0], d[1], d[2]);
  // a halo with no pool under it (a wall light: its light lands further out, so the spot light below does that work)
  for (const h of group.userData.halos || []) { const halo = makeSprite(h[3] || '#ffe2b0', h[4] || 2.2, 4); halo.position.set(h[0], h[1], h[2]); glows.add(halo); lamps.push({ halo, pool: null, o: 0.75, po: 0 }); }
  // real light from the fixtures: a spot light under the two street lamps lights the cars and the ground at dusk and at night (intensity 0 by day, but always
  // in the set, see above). Every light costs every lit pixel, so a phone has none (the pools of light on the ground do the work there) and a computer has two.
  const spotLights = [];
  for (const s of (group.userData.spots || []).slice(0, small ? 0 : 2)) {
    const sl = new THREE.SpotLight(new THREE.Color(s.color || '#ffd9a0'), 0, s.d || 20, s.angle || 1, 0.9, 2);
    sl.position.fromArray(s.p); sl.target.position.fromArray(s.t); sl.target.updateMatrixWorld(); sl.updateMatrixWorld();
    scene.add(sl); spotLights.push({ sl, i: s.i || 300 });
  }

  // the grade over the picture: a colour wash that is warm below and cool above, a vignette, and a little grain
  let grade = null;
  if (stage) {
    grade = document.createElement('div'); grade.className = 'nks-grade'; grade.setAttribute('aria-hidden', 'true');
    for (const c of ['g-wash', 'g-vig', 'g-grain']) { const i = document.createElement('i'); i.className = c; grade.append(i); }
    stage.append(grade);
  }

  let cars = [];            // displays with a car: their lamps follow the time of day
  let current = null, envRT = null, carsOn = false, baseExposure = 1, ovOn = false;
  // the cars (stand-ins or real models) cast and receive shadows too; the soft blob under a car (marked keep) and the glass do not cast
  function tagCars() {
    if (!shadowsOn) return;
    for (const d of cars) {
      if (!d.car) continue;
      d.car.traverse(o => {
        if (!o.isMesh || o.userData.keep) return;
        o.receiveShadow = true; o.castShadow = castsShadow(o);
      });
    }
    renderer.shadowMap.needsUpdate = true;
  }
  // a car that has a real model shows that model's lamps; its hidden stand-in must not show its own
  function applyCarLights() {
    for (const d of cars) {
      const stand = d.car && d.car.userData && d.car.userData.setLights, real = d.real && d.real.userData && d.real.userData.setLights;
      if (typeof real === 'function') { real(carsOn); if (typeof stand === 'function') stand(false); } else if (typeof stand === 'function') stand(carsOn);
    }
  }

  function setTime(id) {
    const base = TIMES[id] || TIMES.golden;
    const P = JSON.parse(JSON.stringify(base));
    if (cfg.sky) Object.assign(P.sky, cfg.sky);
    if (cfg.sun) Object.assign(P.sun, cfg.sun);
    current = TIMES[id] ? id : 'golden';
    // where the sun stands: a bearing, or (for the daylight times) a little to the side of straight behind the way a visitor first looks
    const az = (P.sun.behind != null && ctx.heading != null && !(cfg.sun && cfg.sun.az != null)) ? ctx.heading + 180 + P.sun.behind : P.sun.az;
    const sunDir = sunVector(az, P.sun.el);
    paintSky(skyMat, P, sunDir);
    // reflections
    const oldRT = envRT;
    envRT = makeEnv(pmrem, P, sunDir); scene.environment = envRT.texture;
    if (oldRT) oldRT.dispose();           // the render target, not only its texture: that is what frees the graphics memory
    scene.background = null;
    baseExposure = P.exposure; renderer.toneMappingExposure = baseExposure * (ovOn ? 1.28 : 1);
    // fog: the colour of the horizon, so distance fades into the sky instead of into a flat colour
    if (scene.fog && ctx.fogBase) {
      scene.fog.color.set(P.fog); scene.fog.near = ctx.fogBase.near * P.fogK; scene.fog.far = ctx.fogBase.far * P.fogK;
    }
    // the light of the space
    if (!cfg.indoor) {
      for (const h of hemis) { h.color.set(P.hemi.sky); h.groundColor.set(P.hemi.gnd); h.intensity = P.hemi.i; }
      const key = P.sunLight >= 1.5 && P.sun.el >= 6;      // the daylight times: the sun is the key light and throws the shadows
      for (const s of suns) {
        s.color.set(P.sun.color);
        if (fill) { s.intensity = key ? P.sunLight : 0; fitShadow(s, key ? sunDir : sunVector(az, 40)); s.castShadow = true; }
        else { s.intensity = P.sunLight; if (shadowsOn) { fitShadow(s, sunDir); s.castShadow = key; } else s.position.copy(sunDir).multiplyScalar(40); }
      }
      if (fill) { fill.color.set(P.sun.color); fill.intensity = key ? 0 : P.sunLight; fill.position.copy(sunDir).multiplyScalar(40); fill.updateMatrixWorld(); }
      if (shadowsOn) renderer.shadowMap.needsUpdate = true;
    } else if (roomSun) {
      const rs = cfg.sun, dir = sunVector(rs.az != null ? Number(rs.az) : 200, rs.el != null ? Number(rs.el) : 24);
      fitShadow(roomSun, dir); roomSun.castShadow = true; renderer.shadowMap.needsUpdate = true;
    }
    // wet ground: darker and glossier, so it reflects the sky
    wetNow = cfg.wet != null ? cfg.wet : P.wet;
    for (const g of grounds) wetten(g);
    // the far ridge, and the lit windows of the town on it
    hz.hills.material.color.set(P.ridge); hz.lights.material.opacity = P.town * 0.9; hz.lights.visible = P.town > 0.02;
    // lamps and car lamps: on when it is dusk or dark
    const on = Math.min(1, P.lamps) * cfg.glow;
    for (const l of lamps) { l.halo.material.opacity = l.o * on; l.halo.visible = on > 0.01; if (l.pool) { l.pool.material.opacity = l.po * on; l.pool.visible = on > 0.01; } }
    for (const s of spotLights) s.sl.intensity = s.i * on;
    carsOn = P.lamps >= 0.5; applyCarLights();
    // the grade over the picture
    if (grade) {
      const g = P.grade, k = cfg.grade, s = grade.style;
      s.setProperty('--g-top', g.top); s.setProperty('--g-bot', g.bot);
      s.setProperty('--g-wash', (g.wash * k).toFixed(3)); s.setProperty('--g-vig', (g.vig * k).toFixed(3)); s.setProperty('--g-grain', (small ? 0 : g.grain * k).toFixed(3));
    }
    return current;
  }

  return {
    dome, get time() { return current; }, times: cfg.times.map(t => ({ id: t, label: TIMES[t].label })),
    setTime,
    setOverview(on) { hz.ring.visible = !on; ovOn = !!on; renderer.toneMappingExposure = baseExposure * (ovOn ? 1.28 : 1); },   // seen from above the place is lit a little more, like a model on a lit table
    attachCars(list) { cars = list.filter(d => d.kind === 'car'); tagCars(); if (current) setTime(current); },
    refreshCars() { applyCarLights(); tagCars(); },
    // a ground the space does not own (the overview's slab): it gets the same wet look and takes the sun's shadows
    addGround(mesh) { mesh.userData.ground = true; registerGround(mesh); if (shadowsOn) { mesh.receiveShadow = true; renderer.shadowMap.needsUpdate = true; } },
    addLamp,
    shadowsDirty() { if (shadowsOn) renderer.shadowMap.needsUpdate = true; },
    // after a lost and restored graphics context everything on the card is gone: the reflection picture and the shadow picture are made again
    rebuild() { if (current) setTime(current); },
    dispose() { if (envRT) envRT.dispose(); pmrem.dispose(); if (grade) grade.remove(); scene.remove(dome, glows); for (const s of spotLights) scene.remove(s.sl); }
  };
}
