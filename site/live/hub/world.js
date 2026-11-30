// NK15068 hub, part 1: the world. Loads the extract in data/ (see tools\Make-HubData.ps1.txt) and makes the ground, the buildings, the roads, the trees and the rails.
// Frame: the data is in local metres (x east, y north); the scene is x east, y up, z south (north is -z). Scene y = elevation - the lowest ground (Z0).
import * as THREE from '../framework/lib/three.js';
import { parseBuildings, buildChunks } from './roofs.js';

async function getBytes(base, file, b64) {
  // a host that serves only web file types gets the same bytes as base64 text (name.bin.b64.txt)
  if (b64) {
    const r = await fetch(new URL(file + '.b64.txt', base)); if (!r.ok) throw new Error('could not read ' + file);
    const s = atob((await r.text()).trim()), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
  }
  const r = await fetch(new URL(file, base)); if (!r.ok) throw new Error('could not read ' + file);
  return new Uint8Array(await r.arrayBuffer());
}
const tick = () => new Promise(r => setTimeout(r, 0));   // let the page breathe (the loading bar moves) between the big jobs

// ---- value noise for the ground detail, the same in every shader that needs it
const NOISE = `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
`;

export async function loadWorld(dataUrl, opts = {}) {
  const small = !!opts.small, progress = opts.progress || (() => {});
  const meta = await (await fetch(new URL('meta.json', dataUrl))).json();
  const b64 = meta.encoding === 'b64';
  progress(0.06, 'Reading the town');
  const [terrBytes, bldBytes, roadBytes, treeBytes, railJson, groundImg] = await Promise.all([
    getBytes(dataUrl, meta.terrain.file, b64), getBytes(dataUrl, meta.buildings.file, b64), getBytes(dataUrl, meta.roads.file, b64), getBytes(dataUrl, meta.trees.file, b64),
    fetch(new URL(meta.rails.file, dataUrl)).then(r => r.json()),
    new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('could not read ' + meta.ground.file)); im.src = new URL(meta.ground.file, dataUrl).href; })
  ]);
  progress(0.3, 'Shaping the ground');
  await tick();

  // ---- terrain: elevations above the lowest ground, and a way to ask for the ground height anywhere
  const T = meta.terrain, Z0 = T.zmin, span = T.zmax - T.zmin, cols = T.cols, rows = T.rows, S = T.step;
  const x0 = meta.extent.x0, yTop = meta.extent.yTop;
  const tdv = new DataView(terrBytes.buffer, terrBytes.byteOffset, terrBytes.byteLength);
  const H = new Float32Array(cols * rows);
  for (let k = 0; k < H.length; k++) H[k] = tdv.getUint16(2 * k, true) / 65535 * span;
  const extent = { x0, x1: x0 + (cols - 1) * S, y0: yTop - (rows - 1) * S, y1: yTop };

  // the ground mesh (every node on a computer, every second one on a phone), with the land cover painted on it by the shader.
  // The height of the ground anywhere is read off the TRIANGLES that are drawn (the same nodes and the same diagonal), so a building, a road or a tree
  // stands exactly on the surface that is on screen (a phone draws every second node; reading the full grid left 14% of the buildings hanging in the air).
  const dec = small ? 2 : 1, mc = Math.floor((cols - 1) / dec) + 1, mr = Math.floor((rows - 1) / dec) + 1;
  const Hd = new Float32Array(mc * mr);
  for (let j = 0; j < mr; j++) for (let i = 0; i < mc; i++) Hd[j * mc + i] = H[j * dec * cols + i * dec];
  const Sd = S * dec;
  const ground = (x, y) => {
    let fi = (x - x0) / Sd, fj = (yTop - y) / Sd; fi = Math.min(mc - 1.0001, Math.max(0, fi)); fj = Math.min(mr - 1.0001, Math.max(0, fj));
    const i = fi | 0, j = fj | 0, fx = fi - i, fy = fj - j, o = j * mc + i;
    const ha = Hd[o], hb = Hd[o + 1], hc = Hd[o + mc], hd = Hd[o + mc + 1];
    // the quad is cut along the line from its east-north corner (b) to its west-south corner (c): two triangles, a-c-b and b-c-d
    return fx + fy <= 1 ? ha + (hb - ha) * fx + (hc - ha) * fy : hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fy);
  };
  const pos = new Float32Array(mc * mr * 3), nor = new Float32Array(mc * mr * 3);
  for (let j = 0; j < mr; j++) for (let i = 0; i < mc; i++) {
    const gi = i * dec, gj = j * dec, o = (j * mc + i) * 3;
    pos[o] = x0 + gi * S; pos[o + 1] = H[gj * cols + gi]; pos[o + 2] = -(yTop - gj * S);
    const l = H[gj * cols + Math.max(0, gi - dec)], r = H[gj * cols + Math.min(cols - 1, gi + dec)], u = H[Math.max(0, gj - dec) * cols + gi], d = H[Math.min(rows - 1, gj + dec) * cols + gi];
    // the slope in x (east) and in scene z (south)
    let nx = (l - r) / (2 * S * dec), nz = (u - d) / (2 * S * dec), ny = 1; const L = Math.hypot(nx, ny, nz);
    nor[o] = nx / L; nor[o + 1] = ny / L; nor[o + 2] = nz / L;
  }
  const idx = new Uint32Array((mc - 1) * (mr - 1) * 6); let q = 0;
  for (let j = 0; j < mr - 1; j++) for (let i = 0; i < mc - 1; i++) { const a = j * mc + i, b = a + 1, c = a + mc, d = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); tg.setIndex(new THREE.BufferAttribute(idx, 1));
  tg.computeBoundingSphere(); tg.computeBoundingBox();
  // the nodes of one scene unit of ground are lifted by Z0 in the data; the scene keeps them above the lowest ground (y = 0 at the river)

  const classTex = new THREE.Texture(groundImg); classTex.flipY = false; classTex.minFilter = classTex.magFilter = THREE.NearestFilter; classTex.generateMipmaps = false;
  classTex.colorSpace = THREE.NoColorSpace; classTex.needsUpdate = true;
  const G = meta.ground;
  const PAL = ['#788360', '#3f7590', '#3a5d33', '#72934b', '#45474c', '#a0a09e', '#8a8579'].map(c => new THREE.Color(c));
  const shared = { uNight: { value: 0 }, uTime: { value: 0 } };
  const tmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  tmat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared, { uClass: { value: classTex }, uClassSize: { value: new THREE.Vector2(G.cols, G.rows) }, uOrigin: { value: new THREE.Vector2(x0, yTop) }, uStep: { value: G.step }, uPal: { value: PAL },
      uExt: { value: new THREE.Vector4(x0, x0 + (cols - 1) * S, -yTop, -(yTop - (rows - 1) * S)) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWp; uniform sampler2D uClass; uniform vec2 uClassSize; uniform vec2 uOrigin; uniform float uStep; uniform vec3 uPal[7]; uniform vec4 uExt;
      ${NOISE}
      float cls(vec2 c) { c = clamp(c, vec2(0.0), uClassSize - 1.0); return floor(texture2D(uClass, (c + 0.5) / uClassSize).r * 255.0 / 32.0 + 0.5); }
      vec3 palette(float c) { int i = int(c + 0.5); return uPal[i > 6 ? 0 : i]; }
      float gWater = 0.0;
      vec3 groundColor(vec3 wp) {
        vec2 uv = vec2(wp.x - uOrigin.x, uOrigin.y + wp.z) / uStep - 0.5;
        // the land cover is one class per 4 m cell: the edges between cells are bent a little by noise, so a lawn or a lot does not end in a straight staircase
        uv += (vec2(vnoise(wp.xz * 0.23), vnoise(wp.xz * 0.23 + 17.3)) - 0.5) * 1.2;
        vec2 i = floor(uv), f = fract(uv); f = f * f * (3.0 - 2.0 * f);
        float c00 = cls(i), c10 = cls(i + vec2(1.0, 0.0)), c01 = cls(i + vec2(0.0, 1.0)), c11 = cls(i + vec2(1.0, 1.0));
        vec3 col = mix(mix(palette(c00), palette(c10), f.x), mix(palette(c01), palette(c11), f.x), f.y);
        gWater = mix(mix(float(c00 == 1.0), float(c10 == 1.0), f.x), mix(float(c01 == 1.0), float(c11 == 1.0), f.x), f.y);
        // the fine mottling fades with distance (below a pixel it only shimmers, and it costs) and does not lie on the river
        float nd = length(vViewPosition), n1 = vnoise(wp.xz * 0.09), n2 = vnoise(wp.xz * 0.6), n3 = nd < 420.0 ? vnoise(wp.xz * 3.1) : 0.5;
        float mott = 0.8 + 0.32 * n1 + 0.16 * (n2 - 0.5) * (1.0 - smoothstep(500.0, 1400.0, nd)) + 0.08 * (n3 - 0.5) * (1.0 - smoothstep(150.0, 420.0, nd));
        col *= mix(mott, 1.0, gWater * 0.8);
        return col;
      }`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = groundColor(vWp);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.05, gWater);')
      // the town ends in haze: near the edge of the data the ground fades into the colour of the fog, so there is no cliff and no void
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n{ float d = min(min(vWp.x - uExt.x, uExt.y - vWp.x), min(vWp.z - uExt.z, uExt.w - vWp.z)); gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 0.45 + vec3(0.30, 0.34, 0.44) * 0.55, (1.0 - smoothstep(0.0, 420.0, d)) * 0.94); }');
  };
  // (drawn after the buildings, roads and trees: where they already stand the ground behind them is not shaded a second time)
  const terrain = new THREE.Mesh(tg, tmat); terrain.name = 'hub-terrain'; terrain.receiveShadow = true; terrain.renderOrder = 1;
  progress(0.45, 'Raising the buildings');
  await tick();

  // ---- the buildings
  const parsed = parseBuildings(bldBytes, meta);
  const groundY = ground;     // (x, y) in local metres -> scene height
  const built = await buildChunks(parsed, groundY, opts.overrides || null, async f => { progress(0.45 + 0.22 * f, 'Raising the buildings'); await tick(); });
  const bmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  bmat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; attribute float aLit; varying float vKind; varying float vLit; varying vec2 vWUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vLit = aLit; vWUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vKind; varying float vLit; varying vec2 vWUv; uniform float uNight;
      ${NOISE}
      float gWin = 0.0; float gLit = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float wall = 1.0 - vKind;
        // the building's random number, rounded to a whole number first: an interpolated value carries a hair of noise, and a hash magnifies it into per-pixel flicker
        float L = floor(vLit * 255.0 + 0.5); vec2 lo1 = vec2(L * 0.618, L * 0.371), lo2 = vec2(L * 0.147, L * 0.903), lo3 = vec2(L * 0.511, L * 0.277);
        vec2 cell = vec2(vWUv.x / 3.4, (vWUv.y - 1.0) / 3.1); vec2 fc = fract(cell), id = floor(cell);
        float win = step(0.2, fc.x) * step(fc.x, 0.8) * step(0.22, fc.y) * step(fc.y, 0.8) * step(0.0, cell.y);
        win *= step(0.12, hash21(id + lo1));
        float fade = 1.0 - smoothstep(160.0, 480.0, length(vViewPosition));
        gWin = win * wall * fade; gLit = step(0.52, hash21(id + lo2)) * gWin;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.11), gWin * 0.85);
        diffuseColor.rgb *= mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 3.5, vWUv.y)), wall);
        diffuseColor.rgb *= 1.0 + 0.1 * (hash21(floor(vWUv * 0.35) + lo3) - 0.5) * wall;
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, gWin);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.62, 0.28) * gLit * uNight * 1.1;');
  };
  const buildings = new THREE.Group(); buildings.name = 'hub-buildings';
  for (const c of built.chunks) { const m = new THREE.Mesh(c.geometry, bmat); m.castShadow = true; m.receiveShadow = true; m.userData.key = c.key; buildings.add(m); }
  progress(0.7, 'Laying the streets');
  await tick();

  // ---- the roads: ribbons laid on the ground, a little above it. A bridge is a straight deck from one bank to the other with a rail along each side.
  const rdv = new DataView(roadBytes.buffer, roadBytes.byteOffset, roadBytes.byteLength), qm = meta.quant;
  const rp = [], rc = [], rn = [], ruv = [], ri = []; const bp = [], bi = [], bc = [];
  const lin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };   // an ordinary hex colour as the linear numbers the lighting works in
  const ROADCOL = ['#2b2c32', '#303137', '#36373d', '#3c3d44'].map(lin), BRIDGECOL = lin('#5f6065');
  const LIFT = [0.1, 0.12, 0.14, 0.16];
  let off = 0; const roads = [];
  while (off < roadBytes.length) {
    const cls = rdv.getUint8(off), bridge = rdv.getUint8(off + 1), w = rdv.getUint8(off + 2) / 4, ni = rdv.getUint16(off + 4, true), np = rdv.getUint16(off + 6, true); off += 8;
    const line = []; for (let k = 0; k < np; k++) { line.push([qm.x0 + rdv.getUint16(off, true) * qm.unit, qm.y0 + rdv.getUint16(off + 2, true) * qm.unit]); off += 4; }
    roads.push({ cls, bridge, w, name: ni === 65535 ? '' : meta.names[ni], line });
    // resample so the ribbon follows the hills: a point at least every 9 m
    const pts = [line[0]]; for (let k = 1; k < line.length; k++) { const a = line[k - 1], b = line[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / 9)); for (let s = 1; s <= m; s++) pts.push([a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m]); }
    const g0 = ground(pts[0][0], pts[0][1]), g1 = ground(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const P = rp, base = P.length / 3; let run = 0; const lift = bridge ? 0.5 : LIFT[cls], bcol = bridge ? BRIDGECOL : ROADCOL[cls];
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      if (k > 0) run += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]);
      const y = bridge ? g0 + (g1 - g0) * (k / (pts.length - 1)) + lift : ground(p[0], p[1]) + lift;
      for (const side of [-1, 1]) { const px = p[0] - dy * side * w / 2, py = p[1] + dx * side * w / 2; P.push(px, bridge ? y : Math.max(ground(px, py), y - 0.02) + 0.0, -py); rc.push(bcol[0], bcol[1], bcol[2]); rn.push(0, 1, 0); ruv.push(side < 0 ? 0 : 1, run); }
    }
    for (let k = 0; k < pts.length - 1; k++) { const a = base + 2 * k; ri.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    if (bridge) {   // a rail along each side, one metre high
      for (const side of [-1, 1]) { const b0 = bp.length / 3; for (let k = 0; k < pts.length; k++) { const j = base + 2 * k + (side < 0 ? 0 : 1); const x = rp[j * 3], y = rp[j * 3 + 1], z = rp[j * 3 + 2]; bp.push(x, y, z, x, y + 1.0, z, x, y - 0.8, z); bc.push(...lin('#8c8e92'), ...lin('#7f8186'), ...lin('#2a2b30')); }
        for (let k = 0; k < pts.length - 1; k++) { const a = b0 + 3 * k; bi.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a, a + 3, a + 2, a + 3, a + 5, a + 2); } }
    }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2)); rg.setIndex(ri);
  rg.computeBoundingSphere();
  const rmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  rmat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRuv; varying vec3 vRwp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRuv = uv; vRwp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vRuv; varying vec3 vRwp; uniform float uNight;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float e = min(vRuv.x, 1.0 - vRuv.x); float dash = step(0.5, fract(vRuv.y / 9.0));
        float mid = smoothstep(0.035, 0.0, abs(vRuv.x - 0.5)) * dash * 0.55;
        float edge = smoothstep(0.1, 0.03, e) * 0.35;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.55, 0.28), mid) * (1.0 + 0.5 * edge) * (0.92 + 0.16 * vnoise(vRwp.xz * 1.3)); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = 0.82 - 0.0;')
      // at night a short warm patch every 34 m along the middle of a street (street lights, seen from far away as a thread of light)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.40) * uNight * 0.55 * step(0.88, fract(vRuv.y / 34.0)) * step(abs(vRuv.x - 0.5), 0.2);');
  };
  const roadMesh = new THREE.Mesh(rg, rmat); roadMesh.name = 'hub-roads'; roadMesh.receiveShadow = true;
  const bridgeGeo = new THREE.BufferGeometry(); bridgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bridgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3)); bridgeGeo.setIndex(bi); bridgeGeo.computeVertexNormals();
  const bridgeMesh = new THREE.Mesh(bridgeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })); bridgeMesh.name = 'hub-bridges'; bridgeMesh.castShadow = true;

  // ---- rails: a narrow gravel ribbon
  const RAILCOL = lin('#6a665f');
  const rails = (() => {
    const p = [], ix = [], c = []; const lines = railJson;
    for (const flat of lines) {
      const pts = []; for (let k = 0; k < flat.length; k += 2) pts.push([qm.x0 + flat[k] * qm.unit, qm.y0 + flat[k + 1] * qm.unit]);
      const base = p.length / 3;
      for (let k = 0; k < pts.length; k++) { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)]; let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        for (const s of [-1, 1]) { const x = pts[k][0] - dy * s * 1.5, y = pts[k][1] + dx * s * 1.5; p.push(x, ground(x, y) + 0.18, -y); c.push(...RAILCOL); } }
      for (let k = 0; k < pts.length - 1; k++) { const a = base + 2 * k; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide })); m.name = 'hub-rails'; return m;
  })();
  progress(0.85, 'Planting the trees');
  await tick();

  // ---- trees: the ones the lidar found (with trunks), and a scatter over the woodland of the land cover (crowns only)
  const trees = new THREE.Group(); trees.name = 'hub-trees';
  const tdvv = new DataView(treeBytes.buffer, treeBytes.byteOffset, treeBytes.byteLength), nt = tdvv.getUint32(0, true);
  // a crown is an icosahedron with every point pushed in or out a little (the same push for the same point, so it stays closed): lumpy like foliage, not a cut gem.
  // Every point is lit as a point of a ball (smooth), so a 20-sided crown reads as a soft blob. The trees the lidar found get a finer one (80 sides) on a computer.
  const lumpy = detail => {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, nrm = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), L = Math.hypot(x, y, z) || 1, h = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1, k = 0.82 + 0.34 * h;
      nrm.setXYZ(i, x / L, y / L, z / L); p.setXYZ(i, x * k, y * k * 0.92, z * k);
    }
    return g;
  };
  const crown = lumpy(0), crownNear = lumpy(small ? 0 : 1);
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 1, 5); trunkG.translate(0, 0.5, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1, metalness: 0 });
  const mCrown = new THREE.InstancedMesh(crownNear, crownMat, Math.max(1, nt)), mTrunk = new THREE.InstancedMesh(trunkG, trunkMat, Math.max(1, nt));
  const dummy = new THREE.Object3D(), tc = new THREE.Color(); const rnd = (k) => { k = Math.imul(k ^ (k >>> 15), 0x2c1b3c6d); k = Math.imul(k ^ (k >>> 12), 0x297a2d39); return ((k ^ (k >>> 15)) >>> 0) / 4294967296; };
  // the trees are put in a shuffled order, so the first part of the list (all that is drawn from far away) is an even sprinkle over the town and not one corner of it
  const order = new Uint32Array(nt); for (let k = 0; k < nt; k++) order[k] = k;
  for (let k = nt - 1; k > 0; k--) { const j = Math.floor(rnd(k * 7919 + 13) * (k + 1)), t = order[k]; order[k] = order[j]; order[j] = t; }
  for (let k = 0; k < nt; k++) {
    const o = 4 + order[k] * 5, x = qm.x0 + tdvv.getUint16(o, true) * qm.unit, y = qm.y0 + tdvv.getUint16(o + 2, true) * qm.unit, sz = tdvv.getUint8(o + 4) / 50;
    const g = ground(x, y), cr = 2.4 + sz * 1.9, th = 2.2 + sz * 1.6;
    dummy.position.set(x, g + th + cr * 0.55, -y); dummy.scale.set(cr * (0.9 + 0.2 * rnd(k)), cr * 0.9, cr * (0.9 + 0.2 * rnd(k + 9))); dummy.rotation.set(0, rnd(k + 3) * 6.28, 0); dummy.updateMatrix(); mCrown.setMatrixAt(k, dummy.matrix);
    tc.setHSL(0.26 + 0.07 * rnd(k + 5), 0.4, 0.2 + 0.1 * rnd(k + 7), THREE.SRGBColorSpace); mCrown.setColorAt(k, tc);
    dummy.position.set(x, g, -y); dummy.scale.set(1, th + 0.5, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); mTrunk.setMatrixAt(k, dummy.matrix);
  }
  mCrown.count = mTrunk.count = nt;
  mCrown.castShadow = true; mTrunk.castShadow = false; mCrown.frustumCulled = false; mTrunk.frustumCulled = false; mCrown.name = 'hub-trees-near';
  // the woodland: one crown every spacing metres in a jittered grid, where the land cover says woodland
  const cv = document.createElement('canvas'); cv.width = G.cols; cv.height = G.rows; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(groundImg, 0, 0);
  const cd = cx.getImageData(0, 0, G.cols, G.rows).data;
  const spacing = small ? 26 : 15, woods = [];
  for (let y = extent.y0 + spacing / 2; y < extent.y1; y += spacing) for (let x = extent.x0 + spacing / 2; x < extent.x1; x += spacing) {
    const jx = x + (rnd(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663)) - 0.5) * spacing * 0.8, jy = y + (rnd(Math.imul(x | 0, 83492791) ^ Math.imul(y | 0, 297121507)) - 0.5) * spacing * 0.8;
    const col = Math.floor((jx - x0) / G.step), row = Math.floor((yTop - jy) / G.step); if (col < 0 || row < 0 || col >= G.cols || row >= G.rows) continue;
    if (Math.round(cd[(row * G.cols + col) * 4] / 32) === 2) woods.push([jx, jy]);
  }
  for (let k = woods.length - 1; k > 0; k--) { const j = Math.floor(rnd(k * 104729 + 7) * (k + 1)), t = woods[k]; woods[k] = woods[j]; woods[j] = t; }   // shuffled, as above
  const mWood = new THREE.InstancedMesh(crown, crownMat, Math.max(1, woods.length));
  for (let k = 0; k < woods.length; k++) {
    const [x, y] = woods[k], g = ground(x, y), r = 3.2 + 2.6 * rnd(k + 21);
    dummy.position.set(x, g + r * 1.5, -y); dummy.scale.set(r, r * 1.15, r); dummy.rotation.set(0, rnd(k + 2) * 6.28, 0); dummy.updateMatrix(); mWood.setMatrixAt(k, dummy.matrix);
    tc.setHSL(0.27 + 0.06 * rnd(k + 5), 0.38, 0.13 + 0.08 * rnd(k + 7), THREE.SRGBColorSpace); mWood.setColorAt(k, tc);
  }
  mWood.count = woods.length; mWood.frustumCulled = false; mWood.name = 'hub-trees-wood';
  trees.add(mCrown, mTrunk, mWood);
  // far away a tree is a speck: the trunks are left out, and so is part of the crowns (the lists are shuffled, so what is left is an even sprinkle)
  const nWoods = woods.length;
  function lod(D) {
    const share = 1 - 0.6 * Math.min(1, Math.max(0, (D - 1500) / 3500)), c = Math.round(nt * share), w = Math.round(nWoods * share), tv = D < 700;
    if (mCrown.count !== c) mCrown.count = c; if (mWood.count !== w) mWood.count = w; if (mTrunk.visible !== tv) mTrunk.visible = tv;
  }

  // ---- the river: the biggest body of water in the land cover. A few spots along the middle of it where its name can be laid, and which way it runs there.
  // (Found by the same flood fill every time, from the same picture, so the spots do not change between visits.)
  const waterLabels = (() => {
    const cols = G.cols, rows = G.rows, N = cols * rows, step = G.step, isW = i => Math.round(cd[i * 4] / 32) === 1;
    const comp = new Int32Array(N), stack = new Int32Array(N); let id = 0, best = 0, bestId = 0;
    for (let s = 0; s < N; s++) {
      if (comp[s] || !isW(s)) continue;
      id++; let sp = 0, size = 0; stack[sp++] = s; comp[s] = id;
      while (sp) {
        const c = stack[--sp]; size++; const cx = c % cols;
        if (cx > 0 && !comp[c - 1] && isW(c - 1)) { comp[c - 1] = id; stack[sp++] = c - 1; }
        if (cx < cols - 1 && !comp[c + 1] && isW(c + 1)) { comp[c + 1] = id; stack[sp++] = c + 1; }
        if (c >= cols && !comp[c - cols] && isW(c - cols)) { comp[c - cols] = id; stack[sp++] = c - cols; }
        if (c < N - cols && !comp[c + cols] && isW(c + cols)) { comp[c + cols] = id; stack[sp++] = c + cols; }
      }
      if (size > best) { best = size; bestId = id; }
    }
    if (best < 600) return [];
    const X = c => x0 + (c % cols + 0.5) * step, Y = c => yTop - (((c / cols) | 0) + 0.5) * step;
    let n = 0, sx = 0, sy = 0; for (let c = 0; c < N; c++) if (comp[c] === bestId) { n++; sx += X(c); sy += Y(c); }
    const mx = sx / n, my = sy / n; let cxx = 0, cxy = 0, cyy = 0; for (let c = 0; c < N; c++) if (comp[c] === bestId) { const dx = X(c) - mx, dy = Y(c) - my; cxx += dx * dx; cxy += dx * dy; cyy += dy * dy; }
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ct = Math.cos(th), st = Math.sin(th), BIN = 50, bins = new Map();
    for (let c = 0; c < N; c++) if (comp[c] === bestId) {
      const dx = X(c) - mx, dy = Y(c) - my, t = dx * ct + dy * st, u = -dx * st + dy * ct, b = Math.floor(t / BIN), e = bins.get(b) || { n: 0, su: 0 }; e.n++; e.su += u; bins.set(b, e);
    }
    const keys = [...bins.keys()].filter(b => bins.get(b).n * step * step / BIN >= 60).sort((a, b) => a - b);   // (bins where the water is at least 60 m across)
    if (keys.length < 8) return [];
    const spots = [], mid = keys[keys.length >> 1], per = Math.round(1400 / BIN);
    for (let dk = 0; dk < keys.length; dk += per) for (const sg of dk === 0 ? [1] : [1, -1]) {
      const b = mid + sg * dk, b0 = bins.get(b - 3), b1 = bins.get(b + 3), e = bins.get(b);
      if (!e || !b0 || !b1 || b < keys[0] + 4 || b > keys[keys.length - 1] - 4) continue;
      const t = (b + 0.5) * BIN, u = e.su / e.n, du = b1.su / b1.n - b0.su / b0.n, dt = 6 * BIN, L = Math.hypot(dt, du);
      const x = mx + t * ct - u * st, y = my + t * st + u * ct, col = Math.floor((x - x0) / step), row = Math.floor((yTop - y) / step);
      if (col < 0 || row < 0 || col >= cols || row >= rows || !isW(row * cols + col)) continue;   // (a bend of the river: the middle of the cells is not in the water: no name here)
      spots.push({ x, y, tx: (dt * ct - du * st) / L, ty: (dt * st + du * ct) / L, avail: 900 });
    }
    return spots;
  })();

  const group = new THREE.Group(); group.name = 'hub-world';
  group.add(terrain, buildings, roadMesh, bridgeMesh, rails, trees);
  progress(0.95, 'Almost there');
  return {
    meta, group, ground, Z0, extent, shared, terrain, buildings, roads: roadMesh, trees, parsed, roadList: roads, waterLabels, lod,
    stats: { buildings: built.count, buildingTriangles: built.tris, chunks: built.chunks.length, roads: roads.length, trees: nt, woodTrees: woods.length, terrainTriangles: (mc - 1) * (mr - 1) * 2 },
    dispose() { group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  };
}
