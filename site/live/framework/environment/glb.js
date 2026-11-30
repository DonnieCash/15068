// PART 1 of 5 (environment): a small reader for .glb models (glTF 2.0 binary).
// It reads what tools/NKScan writes and ordinary models such as cars: meshes, node transforms, colour,
// roughness, metal, normal and emissive pictures, vertex colours, see-through glass, and 16-bit packed
// positions and UVs (KHR_mesh_quantization) and unlit materials.
// It does not read compressed geometry (Draco, meshopt) or KTX2 pictures; a model that needs those is
// refused with a clear message instead of showing up broken.
import * as THREE from '../lib/three.js';

const ARRAY = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const READ = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const WRAP = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };
const CAN_READ = ['KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_texture_transform'];

// opts: onProgress(0..1), textureSuffix ('_1024' picks the small textures), anisotropy, unlit (force)
export async function loadGLB(url, opts = {}) {
  const buf = await fetchBytes(url, f => opts.onProgress && opts.onProgress(f * 0.7));
  const dv = new DataView(buf);
  if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a .glb model: ' + url);
  let json = null, bin = null;
  for (let off = 12; off + 8 <= dv.byteLength;) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new Uint8Array(buf, off + 8, len);
    off += 8 + len;
  }
  if (!json) throw new Error('The model has no description chunk: ' + url);
  for (const ext of json.extensionsRequired || []) {
    if (!CAN_READ.includes(ext)) throw new Error('This model needs "' + ext + '", which the viewer does not read. Convert it with tools/NKScan first.');
  }
  // extensions the model only USES (it does not require them) are skipped, but a model that leans on one may look different from its maker's picture of it
  const unread = (json.extensionsUsed || []).filter(e => !CAN_READ.includes(e));
  if (unread.length) console.warn('[nks] the model uses extensions the viewer does not read, so it may look different: ' + unread.join(', '));
  const binView = bin ? new DataView(bin.buffer, bin.byteOffset, bin.byteLength) : null;

  function accessor(i) {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const A = ARRAY[a.componentType], n = WIDTH[a.type], bytes = A.BYTES_PER_ELEMENT;
    const start = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || bytes * n;
    const out = new A(a.count * n);
    if (stride === bytes * n && (bin.byteOffset + start) % bytes === 0) out.set(new A(bin.buffer, bin.byteOffset + start, a.count * n));
    else { const get = READ[a.componentType]; for (let e = 0; e < a.count; e++) for (let k = 0; k < n; k++) out[e * n + k] = binView[get](start + e * stride + k * bytes, true); }
    return new THREE.BufferAttribute(out, n, a.normalized === true);
  }

  // Pictures are loaded when a material asks for one. Colour pictures and data pictures (normals, roughness)
  // are treated differently by the graphics card, so one source picture can be loaded once for each use.
  const loader = new THREE.TextureLoader();
  const pending = [], texCache = new Map();
  function texture(ref, srgb) {
    if (!ref || ref.index == null || !(json.textures || [])[ref.index]) return Promise.resolve(null);
    const tf = ref.extensions && ref.extensions.KHR_texture_transform;
    const key = ref.index + (srgb ? 's' : 'l') + (tf ? JSON.stringify(tf) : '');
    if (texCache.has(key)) return texCache.get(key);
    const t = json.textures[ref.index], img = json.images && json.images[t.source];
    if (!img) return Promise.resolve(null);
    let src;
    if (img.uri) {
      const uri = opts.textureSuffix && !/^data:/.test(img.uri) ? img.uri.replace(/(\.[a-z0-9]+)$/i, opts.textureSuffix + '$1') : img.uri;
      src = new URL(uri, url).href;
    } else {
      const v = json.bufferViews[img.bufferView];
      src = URL.createObjectURL(new Blob([bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)], { type: img.mimeType || 'image/jpeg' }));
    }
    const s = (json.samplers || [])[t.sampler] || {};
    // the small picture of a phone-sized load falls back to the full-size one if it is missing; a picture that cannot be had at all says so in the console
    const full = img.uri && opts.textureSuffix && !/^data:/.test(img.uri) ? new URL(img.uri, url).href : '';
    const p = loader.loadAsync(src).catch(err => {
      if (!full || full === src) throw err;
      console.warn('[nks] the small picture would not load, trying the full-size one: ' + src);
      return loader.loadAsync(full);
    }).then(tex => {
      tex.flipY = false;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = WRAP[s.wrapS] || THREE.RepeatWrapping;
      tex.wrapT = WRAP[s.wrapT] || THREE.RepeatWrapping;
      tex.anisotropy = opts.anisotropy || 1;
      if (tf) {
        if (tf.offset) tex.offset.fromArray(tf.offset);
        if (tf.scale) tex.repeat.fromArray(tf.scale);
        if (tf.rotation) tex.rotation = tf.rotation;
      }
      tex.needsUpdate = true;
      return tex;
    }).catch(() => { console.warn('[nks] a picture of the model did not load, so that part is drawn plain: ' + src); return null; });
    pending.push(p);
    p.then(() => { done++; if (opts.onProgress) opts.onProgress(0.7 + 0.3 * done / pending.length); });
    texCache.set(key, p);
    return p;
  }
  let done = 0;
  // start loading the colour pictures at once, so the progress bar can count them
  for (const m of json.materials || []) texture((m.pbrMetallicRoughness || {}).baseColorTexture, true);

  const fallback = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 1, metalness: 0 });
  const matCache = new Map();
  // vc: the primitive carries vertex colours, which the material must be told about
  function material(i, vc) {
    const key = i + (vc ? 'v' : '');
    if (!matCache.has(key)) matCache.set(key, buildMaterial(i, vc));
    return matCache.get(key);
  }
  async function buildMaterial(i, vc) {
    const m = (json.materials || [])[i];
    if (!m) return fallback;
    const pbr = m.pbrMetallicRoughness || {}, sg = m.extensions && m.extensions.KHR_materials_pbrSpecularGlossiness;
    const map = await texture(pbr.baseColorTexture || (sg && sg.diffuseTexture), true);
    const f = pbr.baseColorFactor || (sg && sg.diffuseFactor) || [1, 1, 1, 1];
    const color = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace);
    const side = m.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    if (opts.unlit || (m.extensions && m.extensions.KHR_materials_unlit)) {
      // A scan carries the light it was photographed in, so it is shown as it is.
      return new THREE.MeshBasicMaterial({ map, color, side, toneMapped: false, name: m.name || '', vertexColors: vc });
    }
    const mat = new THREE.MeshStandardMaterial({
      map, color, side, name: m.name || '', vertexColors: vc,
      metalness: sg ? 0 : (pbr.metallicFactor != null ? pbr.metallicFactor : 1),
      roughness: sg ? 1 - (sg.glossinessFactor != null ? sg.glossinessFactor : 1) : (pbr.roughnessFactor != null ? pbr.roughnessFactor : 1)
    });
    const mr = await texture(pbr.metallicRoughnessTexture, false);
    if (mr) { mat.roughnessMap = mr; mat.metalnessMap = mr; }
    const nm = await texture(m.normalTexture, false);
    if (nm) { mat.normalMap = nm; const s = m.normalTexture.scale != null ? m.normalTexture.scale : 1; mat.normalScale.set(s, s); }
    const em = await texture(m.emissiveTexture, true);
    if (m.emissiveFactor || em) {
      const e = m.emissiveFactor || [1, 1, 1];
      mat.emissive.setRGB(e[0], e[1], e[2], THREE.LinearSRGBColorSpace);
      if (em) mat.emissiveMap = em;
      const es = m.extensions && m.extensions.KHR_materials_emissive_strength;
      if (es && es.emissiveStrength != null) mat.emissiveIntensity = es.emissiveStrength;
    }
    if (m.alphaMode === 'BLEND') { mat.transparent = true; mat.opacity = f[3] != null ? f[3] : 1; mat.depthWrite = false; }
    else if (m.alphaMode === 'MASK') mat.alphaTest = m.alphaCutoff != null ? m.alphaCutoff : 0.5;
    return mat;
  }

  let triangles = 0;
  async function node(i) {
    const n = json.nodes[i], o = new THREE.Object3D();
    o.name = n.name || '';
    if (n.matrix) { o.matrix.fromArray(n.matrix); o.matrix.decompose(o.position, o.quaternion, o.scale); }
    else {
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
    }
    if (n.mesh != null) {
      for (const prim of json.meshes[n.mesh].primitives) {
        if (prim.mode != null && prim.mode !== 4) continue;   // triangles only
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', accessor(prim.attributes.POSITION));
        if (prim.attributes.TEXCOORD_0 != null) g.setAttribute('uv', accessor(prim.attributes.TEXCOORD_0));
        if (prim.attributes.NORMAL != null) g.setAttribute('normal', accessor(prim.attributes.NORMAL));
        const vc = prim.attributes.COLOR_0 != null;
        if (vc) g.setAttribute('color', accessor(prim.attributes.COLOR_0));
        if (prim.indices != null) g.setIndex(accessor(prim.indices));
        const mat = prim.material != null ? await material(prim.material, vc) : fallback;
        if (!g.attributes.normal && !mat.isMeshBasicMaterial) g.computeVertexNormals();
        g.computeBoundingSphere();
        triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
        o.add(new THREE.Mesh(g, mat));
      }
    }
    for (const c of await Promise.all((n.children || []).map(node))) o.add(c);
    return o;
  }
  const root = new THREE.Group();
  const scene = (json.scenes || [])[json.scene || 0];
  const tops = await Promise.all((scene ? scene.nodes : []).map(node));
  for (const t of tops) root.add(t);
  await Promise.all(pending);
  if (opts.onProgress) opts.onProgress(1);
  root.userData.triangles = triangles;
  return root;
}

// fetch with progress. Works whether or not the server compresses the file.
async function fetchBytes(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load the model (' + res.status + '): ' + url);
  // "name.glb.b64.txt": the same model written as base64 text. A host that serves only web files (the preview page, which has no .glb type) takes it that way.
  if (/\.b64\.txt(\?|#|$)/i.test(url)) {
    const bin = atob((await res.text()).replace(/\s+/g, '')), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    onProgress(1);
    return out.buffer;
  }
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out.buffer;
}
