// NK15068 Pulse, part 6: what is drawn on the map. Pins are round buttons over the picture (a score shows its numbers); an incident also gets a RING on the ground:
// flat, see-through, following the hills, never animated. The ring is the area the owner's source named, not a spot. Pins keep clear of each other and of what the
// other layers already took; at most 40 show at once (the nearest first).
// Several briefs, events or pet listings that stand on one spot (a town that has only its city hall to be placed at) are ONE marker with a count; a single item keeps its own pin.
import { icon, KIND_COLOR } from './ui.js';
import { scoreText, displayTitle, clusterPins } from './model.js';

const MAX_PINS = 40, SEG = 72, LIFT = 1.2, SIDE = 54;
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

// o: { onSelect(id), onCluster(entry), extraRects() -> [[x0,y0,x1,y1]] (what this layer's own strip covers) }
export function makeLayer(ext, o) {
  const THREE = ext.THREE, el = ext.el;
  const host = el('div', { class: 'pulse-pins' }); ext.root.append(host);
  const nodes = new Map();
  let order = [], rings = [], selected = '';
  // another layer has asked for the map (the record of the site, while its list is open): the pins of stories, events, scores and pets step back until it lets go.
  // An incident's pin and its ring stay: what is happening now is never hidden.
  let focus = '';
  ext.bus.on('map:focus', f => { focus = typeof f === 'string' ? f : ''; ext.invalidate(); });
  const group = new THREE.Group(); group.name = 'pulse-rings'; ext.scene.add(group);
  let mesh = null;
  const v = new THREE.Vector3(), out = [], pool = Array.from({ length: MAX_PINS + 2 }, () => [0, 0, 0, 0]), kept = [];
  const colorOf = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

  // e: one entry of clusterPins: a single item (its own pin) or several that share a spot (a marker with their count)
  function makePin(e) {
    const it = e.items[0], multi = e.count > 1, kinds = new Set(e.items.map(i => i.kind)), demo = e.items.some(i => i.demo);
    const score = !multi && it.kind === 'sports' ? scoreText(it) : '';
    const b = el('button', { class: 'pulse-pin pulse-pin-' + it.kind + (multi ? ' pulse-pin-cluster' : '') + (demo ? ' pulse-pin-demo' : '') + (score ? ' pulse-pin-score' : ''), type: 'button', 'data-id': e.id },
      el('span', { class: 'pulse-pin-dot' }, score ? el('b', { text: score }) : icon(multi && kinds.size > 1 ? 'stack' : it.kind, 20), multi ? el('i', { class: 'pulse-pin-count', text: String(e.count) }) : null),
      demo ? el('i', { class: 'pulse-pin-tag', text: 'DEMO' }) : null, el('i', { class: 'pulse-pin-stem' }));
    b.style.setProperty('--pin', KIND_COLOR[multi && kinds.size > 1 ? 'news' : it.kind] || '#fff');   // (a marker for several kinds is the neutral colour of a story)
    b.setAttribute('aria-label', (demo ? 'DEMO: ' : '') + (multi ? e.label + '. Open the list.' : displayTitle(it) + (score ? ', ' + score : '')));
    b.addEventListener('click', () => { if (multi) o.onCluster(e); else o.onSelect(it.id); });
    b.style.display = 'none';
    host.append(b);
    return { id: e.id, it, entry: e, b, px: e.px, py: e.py, wy: 0, z: 0, sx: 0, sy: 0, inView: false, shown: false, x: -1, y: -1, w: score ? Math.max(48, 20 + score.length * 10) : (multi ? 48 : 44), sel: 0, off: 0, prio: 2, sig: '' };
  }
  let ghost = null;
  function buildRings() {
    if (mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; }
    if (ghost) { group.remove(ghost); ghost.material.dispose(); ghost = null; }   // (it shares the geometry, which is disposed above)
    if (!rings.length) { ext.invalidate(); return; }
    const pos = [], col = [], idx = [];
    for (const it of rings) {
      const R = it.ring, sel = it.id === selected, base = colorOf(it.demo ? '#ffb020' : KIND_COLOR.incident), band = sel ? colorOf('#ffffff') : base;
      const rows = [[0, base, 0.05], [R * 0.5, base, 0.12], [R - 11, base, 0.24], [R - 11, band, sel ? 1 : 0.88], [R, band, sel ? 1 : 0.88]];
      const first = pos.length / 3;
      const at = (r, a) => { const x = it.px + Math.cos(a) * r, y = it.py + Math.sin(a) * r; return [x, ext.ground(x, y) + LIFT, -y]; };
      // row 0 is the centre (one vertex); the others are circles of SEG vertices
      const c0 = at(0, 0); pos.push(c0[0], c0[1], c0[2]); col.push(rows[0][1][0], rows[0][1][1], rows[0][1][2], rows[0][2]);
      for (let r = 1; r < rows.length; r++) for (let s = 0; s < SEG; s++) { const p = at(rows[r][0], s / SEG * Math.PI * 2); pos.push(p[0], p[1], p[2]); col.push(rows[r][1][0], rows[r][1][1], rows[r][1][2], rows[r][2]); }
      const ringStart = r => first + 1 + (r - 1) * SEG;
      for (let s = 0; s < SEG; s++) {
        const n = (s + 1) % SEG;
        idx.push(first, ringStart(1) + s, ringStart(1) + n);                                              // the fan from the centre
        for (const [r0, r1] of [[1, 2], [3, 4]]) { const a = ringStart(r0) + s, b = ringStart(r0) + n, c = ringStart(r1) + s, d = ringStart(r1) + n; idx.push(a, c, b, b, c, d); }
        // (rows 1 to 2 are the soft fill and rows 3 to 4 the solid band; a gap between rows 2 and 3 does not exist: they lie on the same circle)
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mesh = new THREE.Mesh(g, m); mesh.renderOrder = 4; mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = 'pulse-ring-mesh'; group.add(mesh);
    // the same ring again, faint and with no depth test: where a house or a tree stands on the ring it is still seen as a whole (the solid ring above is only on the open ground)
    const gm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    ghost = new THREE.Mesh(g, gm); ghost.renderOrder = 3; ghost.castShadow = false; ghost.receiveShadow = false; ghost.name = 'pulse-ring-ghost'; group.add(ghost);
    ext.invalidate();
  }
  function setItems(list) {
    const pins = list.filter(it => it.visible && it.placed && it.kind !== 'weather' && (it.phase === 'active' || it.phase === 'upcoming') && isFinite(it.px) && isFinite(it.py));
    const entries = clusterPins(pins);
    const keep = new Set(entries.map(e => e.id));
    for (const [id, n] of nodes) if (!keep.has(id)) { n.b.remove(); nodes.delete(id); }
    for (const e of entries) {
      let n = nodes.get(e.id);
      const it = e.items[0], sig = e.id + '|' + e.count + '|' + e.items.map(i => i.id).join(',') + '|' + scoreText(it) + '|' + it.title + '|' + e.items.some(i => i.demo) + '|' + (e.label || '');
      if (n && n.sig !== sig) { n.b.remove(); nodes.delete(e.id); n = null; }
      if (!n) { n = makePin(e); n.sig = sig; nodes.set(e.id, n); }
      n.it = it; n.entry = e; n.px = e.px; n.py = e.py; n.wy = ext.ground(e.px, e.py) + 12;
      // when two pins would lie over each other at the same spot, the one that matters more is kept: an incident, then a live score, then a story, then a score to come, then an event
      n.prio = it.kind === 'incident' ? 0 : (it.kind === 'sports' && it.state === 'live') ? 1 : it.kind === 'sports' ? 3 : it.kind === 'event' ? 4 : it.kind === 'pet' ? 3 : 2;
    }
    order = [...nodes.values()];
    // two markers on one spot (a town's briefs and its pet listings, say) stand side by side and do not hide each other
    const bySpot = new Map();
    for (const n of order) { const k = Math.round(n.px / 6) + ',' + Math.round(n.py / 6); let a = bySpot.get(k); if (!a) bySpot.set(k, a = []); a.push(n); }
    for (const a of bySpot.values()) { a.sort((p, q) => (p.prio - q.prio) || (p.id < q.id ? -1 : 1)); a.forEach((n, i) => { n.off = (i - (a.length - 1) / 2) * SIDE; }); }
    rings = pins.filter(it => it.kind === 'incident' && it.ring > 0);
    // the business names layer keeps its names out of a ring (it listens for this message): a name inside it would read as "this business is on fire"
    ext.bus.emit('incident-rings', rings.map(r => ({ x: r.px, y: r.py, r: r.ring })));
    // a new picture is asked for only when something the map shows has changed (the timer that brings ages up to date asks for nothing when all is as it was)
    const pinKey = order.map(n => n.id + '|' + n.px + '|' + n.py + '|' + n.entry.count + '|' + scoreText(n.it) + '|' + n.prio + '|' + n.off).join(';');
    const moved = pinKey !== lastPinKey; lastPinKey = pinKey;
    setSelected(selected, moved);
  }
  // the ring mesh is built again only when a ring appears, moves, goes, or the chosen one changes
  let ringKey = null, lastPinKey = null;
  const ringSig = () => rings.map(it => it.id + ':' + it.px.toFixed(1) + ':' + it.py.toFixed(1) + ':' + it.ring + ':' + it.demo).join('|') + '#' + selected;
  function setSelected(id, force) {
    const changed = (id || '') !== selected; selected = id || '';
    for (const n of nodes.values()) { n.sel = n.id === selected ? 1 : 0; n.b.classList.toggle('pulse-pin-on', !!n.sel); }
    const k = ringSig();
    if (k !== ringKey) { ringKey = k; buildRings(); } else if (changed || force) ext.invalidate();
  }
  const byNear = (a, b) => (b.sel - a.sel) || (Math.abs(a.z - b.z) > 1e-7 ? a.z - b.z : a.prio - b.prio);
  // called after every picture: project the pins, keep the nearest 40 that are clear of what is taken, move their buttons, return the places they cover
  function frame(camera, W, H, now, taken) {
    out.length = 0; kept.length = 0;
    const extra = o.extraRects();   // (this layer's own strip and banner: a pin under them could not be seen or tapped)
    for (const r of extra) out.push(r);
    if (!order.length) return out;
    for (const n of order) {
      v.set(n.px, n.wy, -n.py).project(camera);
      n.z = v.z; n.sx = Math.round((v.x * 0.5 + 0.5) * W * 2) / 2 + n.off; n.sy = Math.round((-v.y * 0.5 + 0.5) * H * 2) / 2;
      // a marker is shown only when its whole button is on the screen (at most 4 px cut): a half-hidden one looks broken and is hard to tap. It comes into view as the map is moved.
      n.inView = v.z < 1 && n.sx - n.w / 2 >= -4 && n.sx + n.w / 2 <= W + 4 && n.sy - 58 >= -4 && n.sy <= H;
    }
    order.sort(byNear);
    let shown = 0;
    for (const n of order) {
      let show = n.inView && shown < MAX_PINS && !(focus && n.prio > 0);
      if (show) {
        const r = pool[shown]; r[0] = n.sx - n.w / 2; r[1] = n.sy - 58; r[2] = n.sx + n.w / 2; r[3] = n.sy;
        if (!n.sel) {
          if (n.prio > 0) for (let i = 0; i < taken.length && show; i++) if (hit(r, taken[i])) show = false;   // (an incident pin, prio 0, is never hidden by the names layer)
          for (let i = 0; i < extra.length && show; i++) if (hit(r, extra[i])) show = false;
          for (let i = 0; i < kept.length && show; i++) if (hit(r, kept[i])) show = false;
        }
        if (show) { kept.push(r); out.push(r); shown++; }
      }
      if (show !== n.shown) { n.b.style.display = show ? '' : 'none'; n.shown = show; }
      if (show && (n.sx !== n.x || n.sy !== n.y)) { n.b.style.transform = 'translate(' + n.sx + 'px,' + n.sy + 'px)'; n.x = n.sx; n.y = n.sy; }
    }
    return out;
  }
  return {
    setItems, setSelected, frame,
    // a tap on the ground inside a ring: the ring's item
    hitRing(x, y) { let best = null, bd = Infinity; for (const it of rings) { const d = Math.hypot(x - it.px, y - it.py); if (d <= it.ring && d < bd) { bd = d; best = it; } } return best ? best.id : null; },
    pins: () => [...nodes.values()].map(n => ({ id: n.id, kind: n.it.kind, shown: n.shown, x: n.x, y: n.y, w: n.w, text: n.b.textContent, demo: n.entry.items.some(i => i.demo), selected: !!n.sel, count: n.entry.count, cluster: n.entry.count > 1, ids: n.entry.items.map(i => i.id), label: n.entry.label || '' })),
    ringInfo: () => ({ count: rings.length, triangles: mesh ? mesh.geometry.index.count / 3 : 0, ids: rings.map(r => r.id), selected }),
    ringMesh: () => mesh
  };
}
