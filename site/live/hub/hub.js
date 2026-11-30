// NK15068 hub: a 3D map of New Kensington that zooms from the whole town down to a single storefront.
// Drag to move, pinch or scroll to zoom, twist or right-drag to turn and tilt; round pins mark the places that have been worked up. Tap one to fly there.
// The page is #nks-hub with data-data (the folder made by tools\Make-HubData.ps1.txt) and data-places (the places file). No build step.
import * as THREE from '../framework/lib/three.js';
import { TIMES, makeSkyMaterial, paintSky, makeEnv, sunVector } from '../framework/environment/look.js';
import { el, trapTab } from '../framework/util.js';
import { loadWorld } from './world.js';
import { makeLabels } from './labels.js';

const RAD = Math.PI / 180, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const angleDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const ORDER = ['day', 'golden', 'dusk', 'night'];
const NIGHT = { day: 0, golden: 0.12, dusk: 0.8, night: 1 };
const ICONS = {
  car: '<path d="M3 14l1.6-5.2A2 2 0 016.5 7.4h11a2 2 0 011.9 1.4L21 14v4h-3v-1.6H6V18H3z"/><circle cx="7.6" cy="13.6" r="1.1"/><circle cx="16.4" cy="13.6" r="1.1"/>',
  shoe: '<path d="M2.5 17.5v-3.2l4.2-1.1 2-4.2 2 1 2.2 3 5 1.2c1.9.5 3 1.5 3 3.2v1.1z"/><path d="M9 11.5l2 1.4M12.5 12.9l1.4 1.6"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  street: '<path d="M9 21l2-18M15 21l-2-18"/><path d="M12 5.5v2M12 11v2M12 16.5v2"/>',
  pin: '<path d="M12 21s6-5.5 6-11a6 6 0 10-12 0c0 5.5 6 11 6 11z"/><circle cx="12" cy="10" r="2.2"/>'
};
const svg = (name, size = 22) => { const w = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); w.setAttribute('viewBox', '0 0 24 24'); w.setAttribute('width', size); w.setAttribute('height', size); w.setAttribute('fill', 'none'); w.setAttribute('stroke', 'currentColor'); w.setAttribute('stroke-width', '1.9'); w.setAttribute('stroke-linecap', 'round'); w.setAttribute('stroke-linejoin', 'round'); w.setAttribute('aria-hidden', 'true'); w.innerHTML = ICONS[name] || ICONS.pin; return w; };
function hasWebGL() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }

async function main() {
  const root = document.getElementById('nks-hub'); if (!root) return;
  const dataUrl = new URL(root.dataset.data || './data/', document.baseURI), placesUrl = new URL(root.dataset.places || './places.json', document.baseURI);
  const params = new URLSearchParams(location.search);
  const tier = params.get('tier');     // ?tier=phone or ?tier=computer forces the lighter or the fuller drawing (the tests use it; a visitor never needs to)
  const small = tier === 'phone' ? true : tier === 'computer' ? false : (matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;   // no flights: the map jumps
  const dpr = window.devicePixelRatio || 1;
  // (what the page itself put in the box, a line that says the map is opening, stays until the map's own parts replace it below: if this script or the 3D library never arrives, the visitor still reads something)
  root.classList.add('nks-root', 'hub-root');

  // ---- extension points: the layers that are added to the map (sponsors, business names, the live layer) plug in through these; a layer that fails is switched off and the map goes on
  const hooks = { frame: [], before: [], tap: [], time: [] };
  const hookFail = (f, err) => { console.warn('[hub] a layer failed and was switched off:', err); for (const k in hooks) { const i = hooks[k].indexOf(f); if (i >= 0) hooks[k].splice(i, 1); } };
  const addHook = (k, fn) => { hooks[k].push(fn); return () => { const i = hooks[k].indexOf(fn); if (i >= 0) hooks[k].splice(i, 1); }; };
  const busSubs = new Map(), busLast = new Map();   // (a message is a piece of state: a layer that listens late is told the last one at once)
  const bus = {
    on(type, fn) { let a = busSubs.get(type); if (!a) busSubs.set(type, a = []); a.push(fn); if (busLast.has(type)) { try { fn(busLast.get(type)); } catch (e) { console.warn('[hub] bus', type, e); } } return () => { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }; },
    emit(type, payload) { busLast.set(type, payload); for (const fn of (busSubs.get(type) || []).slice()) { try { fn(payload); } catch (e) { console.warn('[hub] bus', type, e); } } },
    last: type => busLast.get(type)
  };
  const hashParams = () => new URLSearchParams(location.hash.replace(/^#/, ''));
  function setHash(key, value) { try { const h = hashParams(); if (value == null) h.delete(key); else h.set(key, value); const s = h.toString(); history.replaceState(null, '', location.pathname + location.search + (s ? '#' + s : '')); } catch (e) { /* a sandboxed frame may refuse; the map still works */ } }

  // ---- the places (read first: a place can change how its own building is drawn)
  let cfg = { title: 'NK15068', tagline: 'New Kensington, PA', places: [] };
  try { cfg = Object.assign(cfg, await (await fetch(placesUrl)).json()); } catch (e) { console.warn('[hub] no places file', e); }
  const places = (Array.isArray(cfg.places) ? cfg.places : []).filter(p => p && p.id && isFinite(p.x) && isFinite(p.y));
  document.title = cfg.title + ' · ' + cfg.tagline;

  // ---- the frame: loading screen, stage, bars
  const bar = el('div', { class: 'nks-loading-bar' }, el('i'));
  const loadText = el('p', { class: 'nks-loading-text', text: 'Opening the map' });
  const loading = el('div', { class: 'nks-loading' }, el('p', { class: 'nks-loading-name', text: cfg.title }), el('p', { class: 'nks-loading-tag', text: cfg.tagline }), bar, loadText);
  const stage = el('div', { class: 'nks-stage' }), fade = el('div', { class: 'nks-fade' });
  const pinsLayer = el('div', { class: 'hub-pins' }), labelsLayer = el('div', { class: 'hub-labels', 'aria-hidden': 'true' });
  const homeLink = root.dataset.home ? el('a', { class: 'nks-home', href: root.dataset.home, rel: 'noopener', 'aria-label': root.dataset.homeLabel || 'Back', text: '←' }) : null;
  const placesBtn = el('button', { class: 'nks-topbtn hub-placesbtn', type: 'button', text: 'Places', 'aria-haspopup': 'dialog', hidden: places.length === 0 });   // (a map with no worked-up places has nothing to list)
  const helpBtn = el('button', { class: 'nks-topbtn nks-helpbtn', type: 'button', text: '?', 'aria-label': 'How to move around' });
  const topActions = el('div', { class: 'nks-top-actions' }, placesBtn, helpBtn);
  const top = el('header', { class: 'nks-top' }, homeLink, el('div', { class: 'nks-id' }, el('h1', { class: 'nks-name', text: cfg.title }), el('p', { class: 'nks-tagline', text: cfg.tagline })), topActions);
  const hint = el('p', { class: 'nks-hint', hidden: true, text: (matchMedia('(pointer: coarse)').matches ? 'Drag to move. Pinch to zoom, twist to turn. ' : 'Drag to move. Scroll to zoom. Right-drag to turn and tilt. ') + 'Tap a pin to visit a place.' });
  const osmLink = () => el('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener', text: 'OpenStreetMap contributors' });
  const credit = el('p', { class: 'hub-credit' }, el('span', {}, '© ', osmLink(), ', Overture Maps Foundation, USGS, USDA '), el('button', { class: 'hub-linkbtn', type: 'button', text: 'Details' }));   // (the corner line is short on purpose: it must stay on two lines on a 360 px phone and clear of the buttons; the card's credit and the Details dialog say "Map data")
  const zoomIn = el('button', { class: 'hub-roundbtn', type: 'button', 'aria-label': 'Zoom in', text: '+' }), zoomOut = el('button', { class: 'hub-roundbtn', type: 'button', 'aria-label': 'Zoom out', text: '−' });
  const homeBtn = el('button', { class: 'hub-roundbtn', type: 'button', 'aria-label': 'Whole town' }, svgHome());
  const compass = el('button', { class: 'hub-roundbtn hub-compass', type: 'button', 'aria-label': 'Turn north up' }, el('i', { class: 'hub-needle' }), el('b', { text: 'N' }));
  const controls = el('div', { class: 'hub-controls' }, zoomIn, zoomOut, homeBtn, compass);
  const timeBtn = el('button', { class: 'nks-timebtn', type: 'button', 'aria-label': 'Time of day' });
  const grade = el('div', { class: 'nks-grade', 'aria-hidden': 'true' }, el('i', { class: 'g-wash' }), el('i', { class: 'g-vig' }), el('i', { class: 'g-grain' }));
  const card = el('aside', { class: 'hub-card', hidden: true, role: 'dialog', 'aria-labelledby': 'hub-card-title' });
  const list = el('aside', { class: 'hub-list', hidden: true, role: 'dialog', 'aria-label': 'Places' });
  const sheet = el('aside', { class: 'hub-card hub-sheet', hidden: true, role: 'dialog', 'aria-label': 'Details' });   // (a third panel, for the layers that are added to the map)
  const extTop = el('div', { class: 'hub-ext-top' }), extBottom = el('div', { class: 'hub-ext-bottom' });   // (where those layers put their strip and their buttons)
  // (the card and the list come before the hint, the buttons and the time button in the page, so the style sheet can tell them to step aside: a sibling rule only looks forward)
  root.replaceChildren(stage, grade, labelsLayer, pinsLayer, top, extTop, card, list, sheet, hint, controls, timeBtn, extBottom, credit, fade, loading);
  function svgHome() { const w = svg('pin', 20); w.innerHTML = '<path d="M3 11l9-7.5 9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>'; return w; }
  const setProgress = (f, t) => { bar.firstChild.style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; if (t) loadText.textContent = t; };

  if (!hasWebGL()) { showFallback(); return; }

  // ---- renderer, scene, camera
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: !(small && dpr >= 2), powerPreference: 'high-performance' }); } catch (e) { console.warn('[hub] no 3D renderer', e); showFallback(); return; }
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', 'Map of New Kensington. Arrow keys move, plus and minus zoom.');
  stage.append(canvas);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 1, 20000);
  // a phone draws fewer pixels while the picture moves and the full number when it rests: every cost per pixel goes with the pixel count (see frame())
  const pixelRatio = Math.min(dpr, small ? 1.5 : 2); let ratio = pixelRatio, ratioTimer = 0;
  let W = 1, H = 1;
  let lost = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; setTime(timeId, true); shadowDirty = true; invalidate(); });

  setProgress(0.04, 'Starting the 3D view');
  const overrides = new Map();
  for (const p of places) if (p.override && Number.isInteger(p.override.building)) overrides.set(p.override.building, p.override);
  let world;
  try { world = await loadWorld(dataUrl, { small, progress: setProgress, overrides }); }
  catch (e) {
    console.error('[hub]', e); loadText.textContent = 'The map could not open: ' + (e && e.message ? e.message : e);
    // (a way out of the full-screen cover: try again, or go back to the front page of the site)
    loading.append(el('p', { class: 'nks-loading-actions' }, el('button', { class: 'nks-btn', type: 'button', text: 'Try again', onclick: () => location.reload() }), root.dataset.home ? el('a', { class: 'nks-btn', href: root.dataset.home, text: root.dataset.homeLabel || 'Go to the front page' }) : null));
    return;
  }
  scene.add(world.group);
  // ---- a made-up place (status "demo") gets a little to look at on the map: a lot, a shop and, for a car lot, a row of cars. A real place gets nothing: its building is already on the map.
  {
    const g = new THREE.Group(); g.name = 'hub-demo-places';
    const box = new THREE.BoxGeometry(1, 1, 1), asphalt = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a3b40'), roughness: 0.85 }), roofMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4a4b50'), roughness: 0.9 });
    const palette = ['#b23a3a', '#2f4f7f', '#d8d8d8', '#34363a', '#5f7d4e', '#c9a23a', '#7a4a7a', '#9aa3ad'].map(h => new THREE.Color(h));
    const put = (mesh, x, y, z, sx, sy, sz) => { mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); };
    for (const p of places) {
      if (p.status !== 'demo') continue;
      const shoe = p.icon === 'shoe', lw = shoe ? 16 : 34, ld = shoe ? 14 : 22, cx = p.x, cz = -p.y, hs = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) hs.push(world.ground(cx + sx * lw / 2, p.y + sy * ld / 2));
      const top = Math.max(...hs) + 0.15, low = Math.min(...hs), thick = top - low + 1.5;   // (the slab's top is level; its sides go down into the slope)
      put(new THREE.Mesh(box, asphalt), cx, top - thick / 2, cz, lw, thick, ld);
      const wall = new THREE.MeshStandardMaterial({ color: new THREE.Color('#cdc6b8'), roughness: 0.8 }), band = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.accent || '#ff6a2b'), roughness: 0.6 });
      const bw = shoe ? 9 : 8, bd = shoe ? 7 : ld * 0.6, bh = 4.2, bx = cx + lw / 2 - bw / 2 - 1.5;
      put(new THREE.Mesh(box, wall), bx, top + bh / 2, cz, bw, bh, bd);
      put(new THREE.Mesh(box, band), bx, top + bh - 0.7, cz, bw + 0.15, 0.9, bd + 0.15);   // (a stripe in the place's own colour)
      put(new THREE.Mesh(box, roofMat), bx, top + bh + 0.25, cz, bw + 0.6, 0.5, bd + 0.6);
      if (!shoe) {
        const cars = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.25 }), 8), m = new THREE.Object3D();
        for (let i = 0; i < 8; i++) { m.position.set(cx - lw / 2 + 4 + (i % 4) * 5.4, top + 0.8, cz + (i < 4 ? -4.5 : 4.5)); m.scale.set(4.6, 1.5, 1.9); m.updateMatrix(); cars.setMatrixAt(i, m.matrix); cars.setColorAt(i, palette[(i * 3 + 1) % palette.length]); }
        cars.castShadow = cars.receiveShadow = true; g.add(cars);
      }
    }
    if (g.children.length) world.group.add(g);
  }
  let labels = null;   // street and river names (a failure here must not stop the map)
  try { labels = makeLabels(labelsLayer, world, { small, river: cfg.river }); } catch (e) { console.warn('[hub] no street names', e); }

  // ---- sky, light, shadows (the sky and the colours of each time of day are the storefronts' own)
  const skyMat = makeSkyMaterial(true, small ? 2 : 4);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat); dome.renderOrder = 100; dome.frustumCulled = false; scene.add(dome);   // (drawn last: the sky shader then runs only where nothing nearer was drawn)
  const edgeCol = new THREE.Color();
  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 3), fill = new THREE.DirectionalLight(0xffffff, 0); scene.add(sun, sun.target, fill);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const shadowSize = small ? 1536 : 4096;
  // far away the shadows are too small to see: past this distance the shadow map is not drawn and the ground and the buildings do not look it up
  // (receiveShadow is a switch inside the shader, so nothing is compiled again)
  // (chosen so that the whole-town view, 3 km, is always on the far side with its shadows off, whichever way it was reached: the switch has a little slack each way)
  const SHADOW_FAR = small ? 1500 : 2200, receivers = []; let shadowRecv = true;
  world.group.traverse(o => { if (o.isMesh && o.receiveShadow) receivers.push(o); });
  function setShadowRecv(on) { if (on === shadowRecv) return; shadowRecv = on; for (const o of receivers) o.receiveShadow = on; if (on) shadowDirty = true; }
  sun.castShadow = true; sun.shadow.mapSize.set(shadowSize, shadowSize); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5; sun.shadow.radius = small ? 2 : 3;
  scene.fog = new THREE.Fog(0xc4d8ec, 1000, 9000);
  let timeId = 'golden', P = TIMES.golden, sunDir = sunVector(240, 17), shadowsOn = true;
  const isTime = id => Object.prototype.hasOwnProperty.call(TIMES, id);   // (not "constructor" and the like, which an address could send)
  const wanted = params.get('time') || (() => { try { return localStorage.getItem('nks-time:hub'); } catch (e) { return null; } })();
  if (isTime(wanted)) timeId = wanted;
  function setTime(id, force) {
    if (!isTime(id)) return; timeId = id; P = TIMES[id];
    sunDir = sunVector(P.sun.az, P.sun.el);
    paintSky(skyMat, P, sunDir);
    // below the horizon the sky is a haze, and the ground fades into the same colour at the edge of the data (the same mix as in world.js): a cool, slightly deeper
    // haze, not a flat peach slab, and no black void
    { const f = new THREE.Color(P.fog).getRGB({}, THREE.SRGBColorSpace); edgeCol.setRGB(f.r * 0.45 + 0.30 * 0.55, f.g * 0.45 + 0.34 * 0.55, f.b * 0.45 + 0.44 * 0.55, THREE.SRGBColorSpace); skyMat.uniforms.uGnd.value.copy(edgeCol); }
    if (envRT) envRT.dispose(); envRT = makeEnv(pmrem, P, sunDir); scene.environment = envRT.texture;
    renderer.toneMappingExposure = P.exposure * 1.12;
    scene.fog.color.set(P.fog);
    hemi.color.set(P.hemi.sky); hemi.groundColor.set(P.hemi.gnd); hemi.intensity = P.hemi.i * 1.3;
    const key = P.sunLight >= 1.5 && P.sun.el >= 6;
    sun.color.set(P.sun.color); sun.intensity = key ? P.sunLight : 0; fill.color.set(P.sun.color); fill.intensity = key ? 0 : P.sunLight * 0.7;
    fill.position.copy(sunVector(P.sun.az, key ? P.sun.el : 40)).multiplyScalar(100);
    shadowsOn = key;
    world.shared.uNight.value = NIGHT[id] || 0;
    for (const f of hooks.time.slice()) { try { f(id, P); } catch (e) { hookFail(f, e); } }
    const g = id === 'night' ? { wash: 0.16, top: '#2b4390', bot: '#4a3f8a', vig: P.grade.vig, grain: P.grade.grain } : P.grade, s = grade.style; s.setProperty('--g-top', g.top); s.setProperty('--g-bot', g.bot); s.setProperty('--g-wash', g.wash.toFixed(3)); s.setProperty('--g-vig', g.vig.toFixed(3)); s.setProperty('--g-grain', (small ? 0 : g.grain).toFixed(3));
    timeBtn.replaceChildren(sunIcon(id), el('span', { text: P.label }));
    shadowDirty = true; invalidate();
    try { localStorage.setItem('nks-time:hub', id); } catch (e) { /* private window: the choice is simply not kept */ }
  }
  function sunIcon(id) {
    const s = svg('pin', 20);
    s.innerHTML = id === 'night' ? '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>'
      : id === 'dusk' ? '<path d="M3 18h18M6.5 18a5.5 5.5 0 0111 0M12 5v3M4.6 9.6l1.8 1.8M19.4 9.6l-1.8 1.8"/>'
      : '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>';
    return s;
  }

  // ---- the view: a point on the ground (tx, tz in scene metres), a distance, a heading (0 = north, 90 = east) and a pitch (90 = straight down)
  const LIM = { dMin: 16, dMax: 7200, pMin: 0.1, pMax: 1.5 };
  const ext = world.extent;
  // the first view (the whole town): the places file gives it, and may give another for a tall phone screen (homePortrait), where the width is the narrow side
  const homeFrom = h => ({ tx: h.x != null ? h.x : (ext.x0 + ext.x1) / 2 - 300, tz: h.y != null ? -h.y : -((ext.y0 + ext.y1) / 2) + 200, D: h.dist || 3600, yaw: (h.heading || 0) * RAD, pitch: (h.pitch != null ? h.pitch : 50) * RAD });
  const home = homeFrom(cfg.home || {});
  const useHome = () => Object.assign(home, homeFrom((W / H < 0.8 && cfg.homePortrait) || cfg.home || {}));
  const cur = Object.assign({}, home), goal = Object.assign({}, home);
  let fly = null, anchor = null, inertia = null, shadowDirty = true, needsRender = true, running = false, lastView = '', lastShadowAt = 0, shadowFit = { x: 1e9, z: 1e9, R: 0 };
  // tmpCam answers the wheel, the pinch and the anchor; panCam is the one a drag is measured against (a wheel turn in the middle of a drag must not move it)
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), tmpCam = new THREE.PerspectiveCamera(42, 1, 1, 20000), panCam = new THREE.PerspectiveCamera(42, 1, 1, 20000);
  const groundAt = (x, z) => world.ground(x, -z);

  function placeFor(c, s) {   // put camera c where view state s says
    const ty = groundAt(s.tx, s.tz), cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
    c.position.set(s.tx - Math.sin(s.yaw) * cp * s.D, ty + sp * s.D, s.tz + Math.cos(s.yaw) * cp * s.D);
    const gy = groundAt(c.position.x, c.position.z) + 3; if (c.position.y < gy) c.position.y = gy;
    c.lookAt(s.tx, ty, s.tz); c.near = Math.max(0.4, s.D * 0.01); c.far = 20000; c.aspect = W / H; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
  }
  function groundPoint(px, py, c, y) {   // where the line of sight through pixel (px, py) meets the plane at height y
    ray.setFromCamera(new THREE.Vector2(px / W * 2 - 1, -(py / H * 2 - 1)), c); plane.constant = -y;
    const out = new THREE.Vector3(); return ray.ray.intersectPlane(plane, out) ? out : null;
  }
  // where the line of sight through a pixel meets the ground: a flat plane is settled onto the ground a few times (DATA metres: x east, y north; h is the ground height)
  function pickGround(px, py) {
    placeFor(tmpCam, cur); let y = groundAt(cur.tx, cur.tz), q = null;
    for (let i = 0; i < 6; i++) { q = groundPoint(px, py, tmpCam, y); if (!q) return null; const gy = groundAt(q.x, q.z); const done = Math.abs(gy - y) < 0.05; y = gy; if (done) break; }
    q = groundPoint(px, py, tmpCam, y); return q ? { x: q.x, y: -q.z, h: y } : null;
  }
  function offerTap(px, py, ev) {
    const info = { x: px, y: py, hit: pickGround(px, py), pointerType: ev.pointerType, shift: !!ev.shiftKey };
    for (const f of hooks.tap.slice()) { try { if (f(info) === true) return true; } catch (err) { hookFail(f, err); } }
    return false;
  }
  function resize() {
    W = Math.max(1, stage.clientWidth); H = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H; camera.fov = W / H < 0.8 ? 50 : 42; tmpCam.fov = panCam.fov = camera.fov; camera.updateProjectionMatrix(); useHome(); invalidate();
  }
  function setRatio(r) { if (r === ratio) return; ratio = r; renderer.setPixelRatio(r); renderer.setSize(W, H, false); needsRender = true; }
  new ResizeObserver(resize).observe(stage); resize();

  // ---- fly-to: an eased move that rises a little on a long trip (so a far place is seen to approach) and settles
  const copyState = (a, b) => { a.tx = b.tx; a.tz = b.tz; a.D = b.D; a.yaw = b.yaw; a.pitch = b.pitch; };
  function flyTo(t, ms = 1900, opts = {}) {
    const to = { tx: t.tx, tz: t.tz, D: clamp(t.D, LIM.dMin, LIM.dMax), yaw: t.yaw, pitch: clamp(t.pitch, LIM.pMin, LIM.pMax) };
    const from = Object.assign({}, cur); const travel = Math.hypot(to.tx - from.tx, to.tz - from.tz);
    if (opts.instant || reduced) { copyState(cur, to); copyState(goal, to); fly = null; shadowDirty = true; invalidate(); if (opts.done) opts.done(); return; }
    fly = { t0: performance.now(), ms, from, to, dyaw: angleDiff(from.yaw, to.yaw), arc: opts.arc != null ? opts.arc : clamp(travel / Math.max(from.D, to.D, 200) * 0.22, 0, 0.8), out: !!opts.out, done: opts.done || null };
    anchor = null; inertia = null; invalidate();
  }
  function stepFly(now) {
    const f = fly; if (!f) return false;
    const t = clamp((now - f.t0) / f.ms, 0, 1), e = f.out ? 1 - Math.pow(1 - t, 3) : ease(t);
    cur.tx = f.from.tx + (f.to.tx - f.from.tx) * e; cur.tz = f.from.tz + (f.to.tz - f.from.tz) * e;
    cur.yaw = f.from.yaw + f.dyaw * e; cur.pitch = f.from.pitch + (f.to.pitch - f.from.pitch) * e;
    cur.D = Math.exp(Math.log(f.from.D) + (Math.log(f.to.D) - Math.log(f.from.D)) * e) * (1 + f.arc * Math.sin(Math.PI * e));
    if (t >= 1) { copyState(cur, f.to); copyState(goal, f.to); const d = f.done; fly = null; if (d) d(); }
    return true;
  }
  // a hand, a key or the wheel takes the map in the middle of a flight: it stays where the flight had brought it (the goal the smoothing pulls toward is brought there too)
  function stopFly() { if (!fly) return; copyState(goal, cur); fly = null; anchor = null; }

  // ---- looking at a place, the whole town, the world's ground
  function poseOf(p) { const v = p.view || {}; return { tx: p.x, tz: -p.y, D: v.dist || 80, yaw: (v.heading || 0) * RAD, pitch: (v.pitch != null ? v.pitch : 26) * RAD }; }
  const byId = new Map(places.map(p => [p.id, p]));
  let selected = null;
  function select(id, opts = {}) {
    const p = byId.get(id); if (!p) return;
    selected = id; hideHint(); closeList();
    showCard(p); markPins();
    setHash('place', id);
    flyTo(poseOf(p), opts.instant ? 0 : 2200, { instant: !!opts.instant });
  }
  // the card and the list open a panel at the side of a computer screen: the page says so (nks.css moves the top bar), and the buttons make room
  function syncPanel() { root.classList.toggle('nks-panel-open', !card.hidden || !list.hidden || !sheet.hidden); }
  function deselect() { selected = null; card.hidden = true; syncPanel(); markPins(); setHash('place', null); }
  function goHome() { deselect(); flyTo(home, 1900); }

  // ---- pins: round buttons over the map, one per place
  const pinEls = new Map();
  for (const p of places) {
    const b = el('button', { class: 'hub-pin', type: 'button', 'aria-label': p.name + (p.kind ? ', ' + p.kind : ''), 'data-id': p.id }, el('span', { class: 'hub-pin-name', text: p.name }), el('span', { class: 'hub-pin-dot' }, svg(p.icon || 'pin')), el('i', { class: 'hub-pin-stem' }));
    if (p.accent) b.style.setProperty('--pin', p.accent);
    b.addEventListener('click', () => select(p.id));
    pinsLayer.append(b); pinEls.set(p.id, { b, p, wy: groundAt(p.x, -p.y) + (p.height != null ? p.height : 12), vis: null, x: -1, y: -1 });
  }
  function markPins() { for (const [id, o] of pinEls) o.b.classList.toggle('hub-pin-on', id === selected); }
  const _v = new THREE.Vector3();
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  let pinRects = [];   // where the pins and their names are on the screen this frame (the street names keep clear of them)
  let pinsQuiet = false;
  function placePins() {
    // a layer has asked for the map (the record of the site, while its list is open; the bus message "map:focus"): the map's own place pins and their names step back too
    const quietNow = typeof bus.last('map:focus') === 'string' && bus.last('map:focus') !== '';
    if (quietNow !== pinsQuiet) { pinsQuiet = quietNow; pinsLayer.style.display = quietNow ? 'none' : ''; }
    if (quietNow) { pinRects = []; return; }
    const on = [];
    for (const o of pinEls.values()) {
      _v.set(o.p.x, o.wy, -o.p.y).project(camera);
      const inView = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
      const x = Math.round((_v.x * 0.5 + 0.5) * W * 2) / 2, y = Math.round((-_v.y * 0.5 + 0.5) * H * 2) / 2;
      if (inView !== o.vis) { o.b.style.visibility = inView ? 'visible' : 'hidden'; o.vis = inView; }
      if (!inView) continue;
      if (x !== o.x || y !== o.y) { o.b.style.transform = 'translate(' + x + 'px,' + y + 'px)'; o.x = x; o.y = y; }
      o.b.style.zIndex = String(1000 - Math.round(_v.z * 900)); on.push({ o, x, y, z: _v.z });
    }
    // the open place first, then the nearer ones.
    // Pass 1, the round parts: one that would lie over a round part already kept waits (it is not drawn and not tappable) until the view comes closer or its place is chosen from the list.
    on.sort((a, b) => ((b.o.p.id === selected) - (a.o.p.id === selected)) || a.z - b.z);
    const discs = [];
    for (const it of on) {
      it.crowded = it.o.p.id !== selected && discs.some(d => Math.hypot(d[0] - it.x, d[1] - (it.y - 38)) < 44);
      if (!it.crowded) discs.push([it.x, it.y - 38]);
      if (it.crowded !== it.o.small) { it.o.b.classList.toggle('hub-pin-hide', it.crowded); it.o.small = it.crowded; }
    }
    // Pass 2, the names: a name is shown when it lies over no round part (its own included) and over no name already shown, and it slides sideways to stay on the screen.
    const rects = [], names = [];
    for (const it of on) if (!it.crowded) { it.rect = [it.x - 24, it.y - 62, it.x + 24, it.y]; rects.push(it.rect); }
    for (const it of on) {
      if (it.crowded) continue;
      const nw = it.o.b.firstChild.offsetWidth; if (nw) it.o.nameW = nw;   // (measured while the pin is drawn; a pin that waits is not measured as nothing)
      const w = (it.o.nameW || 90) / 2 + 4;
      const shift = 2 * w > W - 16 ? 0 : clamp(0, 8 - (it.x - w), (W - 8) - (it.x + w));
      const pill = [it.x + shift - w, it.y - 90, it.x + shift + w, it.y - 62];
      const show = !rects.some(r => r !== it.rect && hit(pill, r)) && !names.some(r => hit(pill, r));   // (a name is not blocked by its own pin's round part)
      if (show !== it.o.named) { it.o.b.classList.toggle('hub-pin-noname', !show); it.o.named = show; }
      if (show && shift !== it.o.shift) { it.o.b.style.setProperty('--ns', shift + 'px'); it.o.shift = shift; }
      if (show) names.push(pill);
    }
    pinRects = rects.concat(names);
  }

  // ---- the place card (a sheet from the bottom on a phone, a panel at the side on a computer) and the list of places
  function showCard(p) {
    if (!sheet.hidden) closeSheet(true);
    const status = { demo: 'Demo', preview: 'Private preview', soon: 'Coming soon' }[p.status] || '';
    card.replaceChildren(...[
      el('button', { class: 'hub-close', type: 'button', 'aria-label': 'Close', text: '×', onclick: () => deselect() }),
      el('p', { class: 'hub-eyebrow', text: [p.kind, p.street].filter(Boolean).join(' · ') }),
      el('h2', { class: 'hub-card-title', id: 'hub-card-title', tabindex: '-1', text: p.name }),
      status ? el('p', { class: 'hub-status', text: status }) : null,
      p.blurb ? el('p', { class: 'hub-blurb', text: p.blurb }) : null,
      p.facts && p.facts.length ? el('ul', { class: 'hub-facts' }, ...p.facts.map(f => el('li', { text: f }))) : null,
      el('div', { class: 'hub-card-actions' },
        p.store ? el('a', { class: 'nks-btn hub-go', href: p.store, text: p.status === 'demo' ? 'Step inside the demo' : 'Step inside', onclick: ev => { ev.preventDefault(); stepInside(p); } })
          : el('span', { class: 'hub-soon', text: 'Nothing to step into yet' }),
        el('button', { class: 'nks-btn hub-ghost', type: 'button', text: 'Whole town', onclick: () => goHome() })),
      creditFoot()].filter(Boolean));   // (a missing line is null: replaceChildren would print it as the word "null")
    card.hidden = false; list.hidden = true; syncPanel();
    try { card.querySelector('.hub-card-title').focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ }
  }
  // (on a phone the sheet covers the credit line of the map, so the sheet carries one too)
  function creditFoot() { return el('p', { class: 'hub-card-credit' }, 'Map data © ', osmLink(), ', Overture Maps Foundation, USGS, USDA. ', el('button', { class: 'hub-linkbtn hub-linkbtn-dark', type: 'button', text: 'Details', onclick: () => creditDialog() })); }
  window.addEventListener('pageshow', ev => { if (ev.persisted) fade.classList.remove('nks-fade-on'); });   // back from a store (a restored page): the map is not left black
  function stepInside(p) {
    const u = new URL(p.store, location.href); if (u.origin !== location.origin) return;   // (a store link goes to a page of this site only)
    u.searchParams.set('hub', location.pathname + '#place=' + encodeURIComponent(p.id));
    fade.classList.add('nks-fade-on'); setTimeout(() => { location.href = u.href; }, 260);
  }
  function openList() {
    if (!sheet.hidden) closeSheet(true);
    list.replaceChildren(el('button', { class: 'hub-close', type: 'button', 'aria-label': 'Close', text: '×', onclick: () => closeList() }), el('h2', { class: 'hub-card-title', text: 'Places' }),
      ...places.map(p => el('button', { class: 'hub-row', type: 'button', onclick: () => select(p.id) }, el('span', { class: 'hub-row-dot' }, svg(p.icon || 'pin', 18)), el('span', { class: 'hub-row-text' }, el('b', { text: p.name }), el('small', { text: [p.kind, p.street].filter(Boolean).join(' · ') })))),
      el('button', { class: 'hub-row hub-row-home', type: 'button', onclick: () => { closeList(); goHome(); } }, el('span', { class: 'hub-row-dot' }, svgHome()), el('span', { class: 'hub-row-text' }, el('b', { text: 'The whole town' }))), creditFoot());
    list.hidden = false; card.hidden = true; syncPanel(); list.querySelector('.hub-close').focus();
  }
  function closeList() { list.hidden = true; if (selected) card.hidden = false; syncPanel(); }
  // the third panel: a layer gives it content (a node or a list of nodes); it takes the place of the card and the list, and the card comes back when it closes
  let sheetClose = null;
  function openSheet(content, opts = {}) {
    closeSheet(true);
    card.hidden = true; list.hidden = true;
    sheet.setAttribute('aria-label', opts.label || 'Details');
    // (the Close button sits in a zero-height strip that sticks to the top of the scrolling panel: a long sheet on a phone keeps its Close button in reach)
    sheet.replaceChildren(el('div', { class: 'hub-sheet-closewrap' }, el('button', { class: 'hub-close', type: 'button', 'aria-label': 'Close', text: '×', onclick: () => closeSheet() })), ...[].concat(content).filter(Boolean));
    sheet.hidden = false; sheetClose = opts.onClose || null; syncPanel(); sheet.scrollTop = 0;
    if (opts.focus !== false) { const t = sheet.querySelector('[data-autofocus]') || sheet.querySelector('h2, h3'); if (t) { if (!t.hasAttribute('tabindex')) t.tabIndex = -1; try { t.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } }
  }
  function closeSheet(quiet) {
    if (sheet.hidden) return;
    sheet.hidden = true; const f = sheetClose; sheetClose = null;
    if (!quiet && selected) card.hidden = false;
    syncPanel(); if (f) { try { f(); } catch (e) { console.warn('[hub] a sheet did not close cleanly', e); } }
  }
  placesBtn.addEventListener('click', () => (list.hidden ? openList() : closeList()));
  homeBtn.addEventListener('click', () => goHome());
  compass.addEventListener('click', () => flyTo(Object.assign({}, cur, { yaw: Math.round(cur.yaw / TAU) * TAU }), 700));
  zoomIn.addEventListener('click', () => zoomBy(0.55)); zoomOut.addEventListener('click', () => zoomBy(1.8));
  function zoomBy(k) { const to = Object.assign({}, cur, { D: clamp(cur.D * k, LIM.dMin, LIM.dMax) }); flyTo(to, 380); }
  timeBtn.addEventListener('click', () => setTime(ORDER[(ORDER.indexOf(timeId) + 1) % ORDER.length]));
  helpBtn.addEventListener('click', () => dialog('How to move around', [
    ['Move', 'Drag the map with a finger or the mouse.'], ['Zoom', 'Pinch, or scroll the wheel. The plus and minus buttons do the same.'],
    ['Turn and tilt', 'Twist two fingers to turn; slide two fingers up or down to tilt. With a mouse: right-drag, or hold Shift and drag.'],
    ['Visit a place', 'Tap a round pin, or open Places. The map flies there; Step inside opens the place.'], ['Keyboard', 'Arrow keys move, plus and minus zoom, Q and E turn, Home shows the whole town.']]));
  function creditDialog() {
    dialog('Map data', [['Credit', world.meta.credit], ['Licence', world.meta.licence],
      ['Honesty', 'Most heights and roof shapes are measured from lidar (about 97% and 87% of the buildings); the rest are estimates, and a building the lidar missed is drawn a few metres high. Wall colours, windows and woodland trees are generic. Names and addresses of businesses and public places come from Overture Maps Foundation open data (a snapshot; each place card shows its date) and can be wrong or out of date. A listing is not an endorsement, and no business pays to be listed.'],
      ['Software', '3D drawing: three.js (MIT licence), loaded from the jsDelivr network.']]);
  }
  credit.querySelector('button').addEventListener('click', creditDialog);
  const linkify = text => String(text).split(/(https?:\/\/[^\s),]+)/).map((part, i) => (i % 2 ? el('a', { href: part, target: '_blank', rel: 'noopener', text: part }) : part));
  // a dialog over the map: a title, nodes for the body and a Close button (the layers that are added to the map use it for their own words)
  function dialogNode(title, nodes, opts = {}) {
    const opener = document.activeElement;
    const close = () => { wrap.remove(); (opener && opener.focus && opener !== document.body ? opener : canvas).focus(); if (opts.onClose) { try { opts.onClose(); } catch (e) { console.warn('[hub] a dialog did not close cleanly', e); } } };
    const box = el('div', { class: 'nks-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' }, el('h3', { text: title }),
      ...[].concat(nodes).filter(Boolean),
      el('div', { class: 'nks-dialog-actions' }, el('button', { class: 'nks-btn', type: 'button', text: opts.closeLabel || 'Close', onclick: close })));
    const wrap = el('div', { class: 'nks-dialog-wrap', onclick: ev => { if (ev.target === wrap) close(); } }, box);
    wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } else trapTab(box, ev); });   // (Escape here must not also close the open card)
    root.append(wrap); box.focus();
    return { close, box };
  }
  function dialog(title, rows) {
    return dialogNode(title, rows.flatMap(([k, v]) => [el('span', { class: 'nks-dialog-label', text: k }), el('p', {}, linkify(v))]));
  }
  function hideHint() { hint.hidden = true; }
  function showFallback() {
    loading.remove(); root.classList.add('hub-nogl');
    // (with no places to list, the way out is the front page of the site)
    root.append(el('main', { class: 'hub-fallback' }, el('h2', { text: 'This map needs 3D graphics' }), el('p', { text: places.length ? 'Your browser did not start them. The places can still be visited:' : 'Your browser did not start them.' }),
      ...places.map(p => el('p', {}, p.store ? el('a', { class: 'nks-btn', href: p.store, text: p.name }) : el('span', { text: p.name + ' (coming soon)' }))),
      root.dataset.home ? el('p', {}, el('a', { class: 'nks-btn', href: root.dataset.home, text: root.dataset.homeLabel || 'Go to the front page' })) : null));
  }

  // ---- touch and mouse
  const pts = new Map(); let g = null;
  const rect = () => canvas.getBoundingClientRect();
  function beginPan(x, y) { const s = Object.assign({}, cur); placeFor(panCam, s); const ty = groundAt(s.tx, s.tz); g = { type: 'pan', s, y: ty, p0: groundPoint(x, y, panCam, ty), last: null, v: null, moved: 0 }; }
  function beginOrbit(x, y) { g = { type: 'orbit', x, y, yaw: cur.yaw, pitch: cur.pitch, moved: 0 }; }
  function beginPinch() {
    const [a, b] = [...pts.values()]; const r = rect(); const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
    placeFor(tmpCam, cur); const ty = groundAt(cur.tx, cur.tz); const wp = groundPoint(mx, my, tmpCam, ty);
    g = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), ang0: Math.atan2(b.y - a.y, b.x - a.x), D0: cur.D, yaw0: cur.yaw, pitch0: cur.pitch, my0: my, wp, mx, my, moved: 0, ty };
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    if (pts.size >= 2 && !pts.has(e.pointerId)) return;   // a third finger is ignored: the map answers two
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), ts: e.timeStamp });
    stopFly(); inertia = null; hideHint(); canvas.focus({ preventScroll: true });
    const r = rect();
    if (pts.size === 2) beginPinch();
    else if (pts.size === 1) { if (e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) beginOrbit(e.clientX, e.clientY); else beginPan(e.clientX - r.left, e.clientY - r.top); canvas.classList.add('nks-grabbing'); }
  });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !g) return;
    const r = rect(), prev = { x: p.x, y: p.y }; p.x = e.clientX; p.y = e.clientY;
    if (g.type === 'pan' && pts.size === 1) {
      const q = groundPoint(e.clientX - r.left, e.clientY - r.top, panCam, g.y);
      if (q && g.p0) {
        let dx = g.p0.x - q.x, dz = g.p0.z - q.z; const L = Math.hypot(dx, dz), lim = g.s.D * 4; if (L > lim) { dx *= lim / L; dz *= lim / L; }
        cur.tx = goal.tx = g.s.tx + dx; cur.tz = goal.tz = g.s.tz + dz; g.moved += Math.abs(e.clientX - prev.x) + Math.abs(e.clientY - prev.y);
        const now = performance.now(); if (g.last) { const dt = Math.max(1, now - g.last.t); g.v = { x: (cur.tx - g.last.x) / dt * 1000, z: (cur.tz - g.last.z) / dt * 1000, t: now }; } g.last = { x: cur.tx, z: cur.tz, t: now };
        invalidate();
      }
    } else if (g.type === 'orbit' && pts.size === 1) {
      cur.yaw = goal.yaw = g.yaw - (e.clientX - g.x) * 0.0055; cur.pitch = goal.pitch = clamp(g.pitch + (e.clientY - g.y) * 0.0042, LIM.pMin, LIM.pMax); invalidate();
    } else if (g.type === 'pinch' && pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      const dang = angleDiff(g.ang0, ang), scale = g.d0 / d;
      cur.D = goal.D = clamp(g.D0 * scale, LIM.dMin, LIM.dMax);
      if (Math.abs(Math.log(scale)) < 0.35 || Math.abs(dang) > 0.05) cur.yaw = goal.yaw = g.yaw0 - dang;
      cur.pitch = goal.pitch = clamp(g.pitch0 + (my - g.my0) * -0.0035, LIM.pMin, LIM.pMax);
      keepAnchor(g.wp, mx, my, g.ty); invalidate();
    }
  });
  function endPointer(e) {
    const p0 = pts.get(e.pointerId), had = pts.delete(e.pointerId);
    if (!had) return;   // (the browser also says "capture lost" after every release: that second word changes nothing)
    // a tap (a click or a touch that did not drag) is offered to the layers that were added to the map, with the spot on the ground it was on
    // (the time between the press and the release is read from the two events' own stamps: a slow picture in between does not make a quick tap a long press)
    if (e.type === 'pointerup' && hooks.tap.length && g && g.type === 'pan' && g.moved < 6 && pts.size === 0 && p0 && e.timeStamp - p0.ts < 700) { const r = rect(); offerTap(e.clientX - r.left, e.clientY - r.top, e); }
    // a flick glides on for a fixed half second (an eased move of up to a screen's width), however fast the pictures are drawn; a visitor who asked for less motion gets none
    if (!reduced && g && g.type === 'pan' && g.v && performance.now() - g.v.t < 90) {
      const sp = Math.hypot(g.v.x, g.v.z);
      if (sp > 8) { const dist = Math.min(sp * 0.3, cur.D * 1.4); flyTo({ tx: cur.tx + g.v.x / sp * dist, tz: cur.tz + g.v.z / sp * dist, D: cur.D, yaw: cur.yaw, pitch: cur.pitch }, 550, { out: true, arc: 0 }); }
    }
    if (pts.size === 0) { g = null; canvas.classList.remove('nks-grabbing'); }
    else if (pts.size === 1) { const [id, p] = [...pts.entries()][0]; const r = rect(); g = null; beginPan(p.x - r.left, p.y - r.top); }
    invalidate();
  }
  canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer); canvas.addEventListener('lostpointercapture', endPointer);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  // the window loses the hand (an alert, another window, a system gesture): no finger or key is left held down
  window.addEventListener('blur', () => { keys.clear(); pts.clear(); g = null; canvas.classList.remove('nks-grabbing'); });
  // the point under (mx, my) stays where it was: after a zoom or a turn the target slides to make that so
  function keepAnchor(wp, mx, my, ty) {
    if (!wp) return;
    for (let i = 0; i < 2; i++) { placeFor(tmpCam, cur); const q = groundPoint(mx, my, tmpCam, ty); if (!q) return; cur.tx = goal.tx = cur.tx + (wp.x - q.x); cur.tz = goal.tz = cur.tz + (wp.z - q.z); }
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); stopFly(); inertia = null; hideHint();
    const r = rect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (!anchor || performance.now() - anchor.t > 220) { placeFor(tmpCam, cur); const ty = groundAt(cur.tx, cur.tz); anchor = { mx, my, ty, wp: groundPoint(mx, my, tmpCam, ty), t: 0 }; }
    anchor.t = performance.now(); anchor.mx = mx; anchor.my = my;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    goal.D = clamp(goal.D * Math.exp(clamp(dy, -240, 240) * 0.0017), LIM.dMin, LIM.dMax); invalidate();
  }, { passive: false });
  canvas.addEventListener('dblclick', e => { const r = rect(), mx = e.clientX - r.left, my = e.clientY - r.top; placeFor(tmpCam, cur); const ty = groundAt(cur.tx, cur.tz), wp = groundPoint(mx, my, tmpCam, ty); if (wp) flyTo(Object.assign({}, cur, { tx: wp.x, tz: wp.z, D: clamp(cur.D * 0.45, LIM.dMin, LIM.dMax) }), 650); });
  // keys are named by the key's place on the keyboard (e.code), so letting go of Shift before the plus does not leave the plus held down; the written name is the fallback
  const KEYCODE = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Equal: 'in', NumpadAdd: 'in', Minus: 'out', NumpadSubtract: 'out', KeyQ: 'turnL', KeyE: 'turnR' };
  const KEYNAME = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', '+': 'in', '=': 'in', '-': 'out', '_': 'out', q: 'turnL', e: 'turnR' };
  const keyOf = e => KEYCODE[e.code] || KEYNAME[String(e.key).toLowerCase()];
  const keys = new Set();
  canvas.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // the browser's own shortcuts (reload, page zoom) are left alone
    if (e.code === 'Home' || e.code === 'KeyR' || e.key === 'Home') { goHome(); e.preventDefault(); return; }
    const k = keyOf(e); if (!k) return;
    keys.add(k); stopFly(); inertia = null; hideHint(); e.preventDefault(); invalidate();
  });
  canvas.addEventListener('keyup', e => { const k = keyOf(e); if (k) keys.delete(k); }); canvas.addEventListener('blur', () => keys.clear());
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!sheet.hidden) { closeSheet(); canvas.focus({ preventScroll: true }); } else if (!list.hidden) { closeList(); canvas.focus({ preventScroll: true }); } else if (selected) { deselect(); canvas.focus({ preventScroll: true }); }
  });

  // ---- one frame: motion, then the picture, then the pins; the loop stops when nothing moves
  let lastT = performance.now();
  function frame(now) {
    running = false; const dt = Math.min(0.25, (now - lastT) / 1000); lastT = now; let busy = false;
    if (lost) return;   // (the restore handler asks for a new picture when the 3D context is back; until then there is nothing to draw, and no loop that spins)
    if (stepFly(now)) busy = true;
    else {
      // keys
      if (keys.size) {
        const sp = cur.D * 0.9 * dt, f = [Math.sin(cur.yaw), -Math.cos(cur.yaw)], rt = [Math.cos(cur.yaw), Math.sin(cur.yaw)];
        if (keys.has('up')) { goal.tx += f[0] * sp; goal.tz += f[1] * sp; } if (keys.has('down')) { goal.tx -= f[0] * sp; goal.tz -= f[1] * sp; }
        if (keys.has('right')) { goal.tx += rt[0] * sp; goal.tz += rt[1] * sp; } if (keys.has('left')) { goal.tx -= rt[0] * sp; goal.tz -= rt[1] * sp; }
        if (keys.has('in')) goal.D = clamp(goal.D * Math.exp(-dt * 1.6), LIM.dMin, LIM.dMax); if (keys.has('out')) goal.D = clamp(goal.D * Math.exp(dt * 1.6), LIM.dMin, LIM.dMax);
        if (keys.has('turnL')) goal.yaw -= dt * 1.3; if (keys.has('turnR')) goal.yaw += dt * 1.3; busy = true;
      }
      // smoothing toward the goal (zoom, keys)
      const a = 1 - Math.exp(-dt * 12);
      if (!g) {
        const dD = goal.D - cur.D, dyaw = angleDiff(cur.yaw, goal.yaw), dtx = goal.tx - cur.tx, dtz = goal.tz - cur.tz;
        if (Math.abs(dD) > cur.D * 0.0008 || Math.abs(dyaw) > 0.0004 || Math.abs(dtx) + Math.abs(dtz) > 0.02) {
          cur.D += dD * a; cur.yaw += dyaw * a; cur.tx += dtx * a; cur.tz += dtz * a; cur.pitch += (goal.pitch - cur.pitch) * a; busy = true;
          if (anchor && anchor.wp && performance.now() - anchor.t < 700) keepAnchor(anchor.wp, anchor.mx, anchor.my, anchor.ty);
        } else { copyState(cur, goal); anchor = null; }
      }
    }
    // stay on the map
    cur.tx = clamp(cur.tx, ext.x0 - 200, ext.x1 + 200); cur.tz = clamp(cur.tz, -ext.y1 - 200, -ext.y0 + 200); goal.tx = clamp(goal.tx, ext.x0 - 200, ext.x1 + 200); goal.tz = clamp(goal.tz, -ext.y1 - 200, -ext.y0 + 200);
    // while the picture moves a phone draws it at one pixel per point; 0.28 s after it comes to rest it is drawn again in full
    if (small && pixelRatio > 1 && (busy || g)) { if (ratio !== 1) setRatio(1); clearTimeout(ratioTimer); ratioTimer = setTimeout(() => { setRatio(pixelRatio); invalidate(); }, 280); }
    const key = cur.tx.toFixed(2) + ',' + cur.tz.toFixed(2) + ',' + cur.D.toFixed(2) + ',' + cur.yaw.toFixed(4) + ',' + cur.pitch.toFixed(4) + ',' + W + 'x' + H;
    if (needsRender || key !== lastView || shadowDirty) {
      lastView = key; needsRender = false; render(now);
    }
    if (busy || g) invalidate();
  }
  function render(now) {
    placeFor(camera, cur);
    dome.position.copy(camera.position); dome.scale.setScalar(camera.far * 0.85);
    scene.fog.near = cur.D * 0.45; scene.fog.far = cur.D * 3.3 + 3600;
    world.lod(cur.D);
    const wantShadow = shadowsOn && cur.D < (shadowRecv ? SHADOW_FAR * 1.08 : SHADOW_FAR * 0.92);   // (a little slack each way, so the edge of the range does not flicker)
    setShadowRecv(wantShadow); if (wantShadow) fitShadows(now);
    for (const f of hooks.before.slice()) { try { f(camera, W, H, now); } catch (e) { hookFail(f, e); } }
    renderer.render(scene, camera);
    placePins();
    // the layers added to the map lay out their own labels and buttons now: each is told what is already taken and says what it takes, and the street names keep clear of all of it
    let taken = pinRects;
    if (hooks.frame.length) { taken = pinRects.slice(); for (const f of hooks.frame.slice()) { try { const r = f(camera, W, H, now, taken); if (r) for (const b of r) taken.push(b); } catch (e) { hookFail(f, e); } } }
    if (labels) labels.update(camera, W, H, taken);
    compass.style.setProperty('--turn', (-cur.yaw * 180 / Math.PI).toFixed(1) + 'deg');
    if (cur.D < 2500) credit.classList.remove('hub-credit-hi');
  }
  // the shadow map is fitted to the ground the camera is looking at, snapped to its own texels so shadows do not swim, and drawn again when the view has moved on
  function fitShadows(now) {
    if (!shadowsOn) return;
    const R = clamp(cur.D * 1.15, 140, 3000), moved = Math.hypot(cur.tx - shadowFit.x, cur.tz - shadowFit.z) > shadowFit.R * 0.12 || Math.abs(Math.log(R / (shadowFit.R || 1))) > 0.18;
    if (!shadowDirty && !(moved && now - lastShadowAt > (small ? 160 : 70))) return;
    const T = new THREE.Vector3(cur.tx, groundAt(cur.tx, cur.tz), cur.tz), z = sunDir.clone().normalize(), x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    const texel = 2 * R / shadowSize, tx = Math.round(T.dot(x) / texel) * texel, ty = Math.round(T.dot(y) / texel) * texel, tz = T.dot(z);
    const S = new THREE.Vector3().addScaledVector(x, tx).addScaledVector(y, ty).addScaledVector(z, tz);
    sun.target.position.copy(S); sun.position.copy(S).addScaledVector(z, R * 2 + 700); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    const c = sun.shadow.camera; c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 20; c.far = R * 4 + 1600; c.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true; shadowDirty = false; lastShadowAt = now; shadowFit = { x: cur.tx, z: cur.tz, R };
  }
  function invalidate() { needsRender = true; if (!running) { running = true; requestAnimationFrame(frame); } }

  // ---- start: the loading screen goes, the map settles from a high view onto the whole town; a place in the address is visited at once
  setTime(timeId, true);
  setProgress(0.97, 'Almost there');
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  try { if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera); } catch (e) { /* the first frame compiles them */ }
  const startPlace = (() => { const m = location.hash.match(/place=([^&]+)/); if (!m) return null; try { return decodeURIComponent(m[1]); } catch (e) { return null; } })();   // (an address with a broken % must not stop the map)
  if (startPlace && byId.has(startPlace)) { select(startPlace, { instant: true }); }
  else { copyState(cur, { tx: home.tx, tz: home.tz, D: home.D * 1.7, yaw: home.yaw - 0.5, pitch: Math.min(LIM.pMax, home.pitch + 0.3) }); copyState(goal, cur); flyTo(home, 2800); }
  invalidate();
  setProgress(1, ''); loading.classList.add('nks-loading-done'); setTimeout(() => loading.remove(), 500);
  hint.hidden = false; setTimeout(hideHint, 10000);
  markPins();
  window.hub = {
    world, scene, camera, renderer, places, ground: world.ground, cur, goal, home,
    select, deselect, goHome, flyTo, setTime, zoomBy, pose: () => Object.assign({}, cur), selected: () => selected, time: () => timeId,
    moving: () => !!fly || !!inertia || !!g || (Math.abs(goal.D - cur.D) > 0.5),
    info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    pins: () => [...pinEls.values()].map(o => ({ id: o.p.id, visible: o.vis, x: o.x, y: o.y, named: !!o.named, hidden: !!o.small })),
    labels: () => labels ? { total: labels.count, shown: labels.shown(), names: labels.names() } : null,
    shadows: () => ({ on: shadowRecv, far: SHADOW_FAR, programs: renderer.info.programs ? renderer.info.programs.length : -1 }),
    ratio: () => ({ now: ratio, full: pixelRatio }),
    project: (x, y, z) => { const v = new THREE.Vector3(x, z, -y).project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z }; },
    renderNow: () => { needsRender = true; render(performance.now()); }
  };

  // ---- the layers that are added to the map. places.json lists them ("extensions": ["market/market.js", ...]); on a computer's own address ?ext=a.js,b.js names them instead (a test aid: a visitor's address cannot).
  // Each file exports init(ext) and may return nothing; it registers what other layers and the tests may call as ext.api.<its name>. One that fails is skipped.
  let sitePromise = null;
  // the clock the layers use for "now": the real one, unless the address says ?at=<a time with its offset> (a preview of another hour: it starts there and runs on) or a test sets it.
  // A chip says so whenever it is not the real time, so nobody mistakes a preview for the present.
  const clockChip = el('p', { class: 'hub-clockchip', hidden: true, role: 'status' });
  let clockOffset = 0;
  const clockNow = () => Date.now() + clockOffset;
  const paintClock = () => { clockChip.hidden = clockOffset === 0; if (!clockChip.hidden) clockChip.textContent = 'Preview, not now: ' + new Date(clockNow()).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; };
  const setClock = ms => { clockOffset = ms == null || !isFinite(ms) ? 0 : ms - Date.now(); paintClock(); invalidate(); };
  { const atMs = params.get('at') ? Date.parse(params.get('at')) : NaN; if (isFinite(atMs)) setClock(atMs); }
  root.append(clockChip); setInterval(paintClock, 30000);
  const localHost =/^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(location.hostname);
  const okPath = s => typeof s === 'string' && /^[\w./-]+\.js$/.test(s) && !s.includes('..') && !s.startsWith('/');
  const extList = (localHost && params.get('ext') ? params.get('ext').split(',').map(s => s.trim()).filter(okPath) : null) || (Array.isArray(cfg.extensions) ? cfg.extensions.filter(okPath) : []);
  const layerApi = {   // (what a layer is handed: init(ext) in its file; "ext" inside this file is already the map's extent)
    THREE, el, svg, trapTab, root, stage, canvas, scene, camera, renderer, world, params, cfg, small, reduced, localHost, places, home,
    ground: (x, y) => world.ground(x, y),   // data metres in (x east, y north), the height in the scene out
    dom: { top: extTop, bottom: extBottom, topActions, labels: labelsLayer, credit, controls },
    site: () => sitePromise || (sitePromise = fetch(new URL('site.json', import.meta.url), { cache: 'no-store' }).then(r => (r.ok ? r.json() : {})).catch(() => ({}))),   // the site's own settings (contact, tip jar, operator): one file for every layer
    size: () => ({ W, H }), view: () => Object.assign({}, cur), time: () => timeId,
    now: () => clockNow(), setNow: ms => setClock(ms),   // the shared clock (see above): layers ask this, never Date.now()
    invalidate: () => invalidate(),
    flyToData: (t, ms, opts) => flyTo({ tx: t.x, tz: -t.y, D: t.dist, yaw: (t.heading || 0) * RAD, pitch: (t.pitch != null ? t.pitch : 50) * RAD }, ms == null ? 1900 : ms, opts || {}),
    project: (x, y, z) => { const v = new THREE.Vector3(x, z, -y).project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z }; },   // data x, data y, scene height -> pixels (z < 1 is in front of the eye)
    pick: (px, py) => pickGround(px, py),
    onFrame: fn => addHook('frame', fn), beforeRender: fn => addHook('before', fn), onTap: fn => addHook('tap', fn), onTime: fn => addHook('time', fn),
    openSheet, closeSheet, sheetOpen: () => !sheet.hidden, dialog, dialogNode, creditDialog: () => creditDialog(), select: id => select(id), deselect: () => deselect(),
    hash: { get: k => hashParams().get(k), set: setHash },
    loadCss: href => { const l = el('link', { rel: 'stylesheet', href }); document.head.append(l); return l; },
    bus, api: {}
  };
  window.hub.ext = layerApi; window.hub.layers = layerApi.api; window.hub.pick = (px, py) => pickGround(px, py); window.hub.sheetOpen = () => !sheet.hidden;
  window.hub.extReady = (async () => {
    for (const path of extList) {
      try { const m = await import(new URL(path, import.meta.url).href); if (m && typeof m.init === 'function') await m.init(layerApi); }
      catch (e) { console.warn('[hub] a layer did not start:', path, e); }
    }
    invalidate(); return extList.slice();
  })();
}
main();
