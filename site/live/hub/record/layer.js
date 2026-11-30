// NK15068 Record, part 2: the markers on the map. A report of the police blotter is a small square marker on the middle of its block (or its intersection, or its named place);
// a crash is a small square marker where PennDOT's record places it. They are deliberately unlike the round pins of the live layer: nothing here is happening now, and nothing
// here is drawn as an alarm (no ring, no red, no motion). Rows that share a spot are one marker with a count. The markers are on the map only while the record's sheet is open.
// No entry is ever dropped from the picture for want of room: a marker that would stand on another one joins it, and that marker's count goes up. Zooming in parts them again.
import { clusterRows } from './data.js';

const MAX = 120, TOP = 54, JOIN_X = 26, JOIN_Y = 30;
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const NS = 'http://www.w3.org/2000/svg';
// small line drawings on a 24 x 24 grid (made one node at a time, never from markup): a sheet of paper for a report, a car for a crash
const ICONS = {
  incident: ['M7 4h7l4 4v12H7z', 'M14 4v4h4', 'M10 12h5M10 15.5h5'],
  crash: ['M5 15l1.6-4.6A2 2 0 018.5 9h7a2 2 0 011.9 1.4L19 15v3H5z', 'M5 15h14', 'M8 18v1.5M16 18v1.5'],
  stack: ['M12 4l8 4-8 4-8-4 8-4z', 'M4 12l8 4 8-4', 'M4 16l8 4 8-4']
};
export function icon(name, size = 18) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.9'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  for (const d of ICONS[name] || ICONS.incident) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); }
  return s;
}
export const markerName = r => (r.type === 'crash' ? r.kindLabel + ', ' + r.dateText + (r.town ? ', ' + r.town : '') : r.kindLabel + ', ' + r.label + ', ' + r.dateText);

// o: { onSelect(id), onSpot({ id, px, py, items, joined }), extraRects() -> [[x0,y0,x1,y1]] }
export function makeLayer(ext, o) {
  const el = ext.el, THREE = ext.THREE;
  const host = el('div', { class: 'rec-pins' }); ext.root.append(host);
  const nodes = new Map(), v = new THREE.Vector3(), out = [], kept = [], rect = [0, 0, 0, 0], pool = Array.from({ length: MAX + 2 }, () => [0, 0, 0, 0]);
  let order = [], selected = '', sigAll = '';

  // every entry a marker stands for right now: its own, and those of the markers that have joined it in this picture
  const itemsOf = n => { const a = n.entry.items.slice(); for (const j of n.joined) for (const i of j.entry.items) a.push(i); return a; };
  function make(e) {
    const r = e.items[0];
    const dot = el('span', { class: 'rec-pin-dot' }), b = el('button', { class: 'rec-pin rec-pin-' + r.type, type: 'button', 'data-id': e.id }, dot, el('i', { class: 'rec-pin-stem' }));
    const n = { id: e.id, entry: e, b, dot, px: e.px, py: e.py, wy: 0, z: 0, sx: 0, sy: 0, x: -1, y: -1, zi: -1, shown: false, inView: false, sel: 0, joined: [], host: null, total: 0, fatal: null,
      fatalOwn: e.items.some(i => i.type === 'crash' && i.fatal > 0) };
    b.addEventListener('click', () => { const items = itemsOf(n); if (items.length > 1) o.onSpot({ id: n.id, px: n.px, py: n.py, items, joined: n.joined.length > 0 }); else o.onSelect(r.id); });
    b.style.display = 'none'; host.append(b);
    return n;
  }
  // the count on a marker, its drawing and its name follow what it stands for in this picture (the page is touched only when that has changed)
  function paint(n) {
    let total = n.entry.count, fatal = n.fatalOwn;
    for (const j of n.joined) { total += j.entry.count; if (j.fatalOwn) fatal = true; }
    if (fatal !== n.fatal) { n.fatal = fatal; n.b.classList.toggle('rec-pin-fatal', fatal); }
    if (total === n.total) return;
    n.total = total;
    const multi = total > 1, kids = [icon(multi ? 'stack' : n.entry.items[0].type, 18)];
    if (multi) kids.push(el('i', { class: 'rec-pin-count', text: String(total) }));
    n.dot.replaceChildren(...kids); n.b.classList.toggle('rec-pin-multi', multi);
    n.b.setAttribute('aria-label', multi ? total + ' entries here. Open the list.' : markerName(n.entry.items[0]));
  }
  function setItems(rows) {
    const entries = clusterRows(rows), sig = entries.map(e => e.id + ':' + e.items.map(i => i.id).join(',')).join('|');
    if (sig === sigAll) return;
    sigAll = sig;
    for (const n of nodes.values()) n.b.remove();
    nodes.clear();
    for (const e of entries) { const n = make(e); n.wy = ext.ground(e.px, e.py) + 10; paint(n); nodes.set(e.id, n); }
    order = [...nodes.values()];
    setSelected(selected, true);
  }
  // the marker of an entry: its own, or the marker of the spot it shares
  const nodeOf = id => nodes.get(id) || order.find(n => n.entry.items.some(i => i.id === id)) || null;
  function setSelected(id, force) {
    const was = selected; selected = id || '';
    const on = selected ? nodeOf(selected) : null;
    for (const n of order) { n.sel = n === on ? 1 : 0; n.b.classList.toggle('rec-pin-on', !!n.sel); }
    if (force || was !== selected) ext.invalidate();
  }
  const byNear = (a, b) => (b.sel - a.sel) || (a.z - b.z);
  // after every picture: project the markers; the chosen one first, then the nearest. One that is clear of what the other layers took stands; one that would stand on a
  // marker already placed joins it. Then the buttons are moved, and the places they cover are handed back (the street names keep clear of them).
  function frame(camera, W, H, now, taken) {
    out.length = 0; kept.length = 0;
    if (!order.length) return out;
    const extra = o.extraRects ? o.extraRects() : [];
    for (const n of order) {
      v.set(n.px, n.wy, -n.py).project(camera);
      n.z = v.z; n.sx = Math.round((v.x * 0.5 + 0.5) * W * 2) / 2; n.sy = Math.round((-v.y * 0.5 + 0.5) * H * 2) / 2;
      n.inView = v.z < 1 && n.sx - 22 >= -4 && n.sx + 22 <= W + 4 && n.sy - TOP >= -4 && n.sy <= H;
      n.joined.length = 0; n.host = null;
    }
    order.sort(byNear);
    for (const n of order) {
      let show = n.inView;
      if (show && !n.sel) {
        rect[0] = n.sx - 22; rect[1] = n.sy - TOP; rect[2] = n.sx + 22; rect[3] = n.sy;
        for (let i = 0; i < taken.length && show; i++) if (hit(rect, taken[i])) show = false;
        for (let i = 0; i < extra.length && show; i++) if (hit(rect, extra[i])) show = false;
      }
      if (show) {
        let join = null;
        for (let i = 0; i < kept.length && !join; i++) if (Math.abs(n.sx - kept[i].sx) < JOIN_X && Math.abs(n.sy - kept[i].sy) < JOIN_Y) join = kept[i];
        // (more markers than the page should carry: the rest join the nearest one that stands, so none is lost)
        if (!join && kept.length >= MAX) { let bd = Infinity; for (const k of kept) { const d = Math.hypot(n.sx - k.sx, n.sy - k.sy); if (d < bd) { bd = d; join = k; } } }
        if (join) { join.joined.push(n); n.host = join; show = false; }
        else { const r = pool[kept.length]; r[0] = n.sx - 22; r[1] = n.sy - TOP; r[2] = n.sx + 22; r[3] = n.sy; kept.push(n); out.push(r); }
      }
      if (show !== n.shown) { n.b.style.display = show ? '' : 'none'; n.shown = show; }
    }
    for (const n of kept) {
      paint(n);
      if (n.sx !== n.x || n.sy !== n.y) { n.b.style.transform = 'translate(' + n.sx + 'px,' + n.sy + 'px)'; n.x = n.sx; n.y = n.sy; }
      // (the marker lower on the screen is nearer to the eye: it lies on top where two overlap, and so does the chosen one)
      const zi = n.sel ? 100000 : Math.max(1, Math.round(n.sy)); if (zi !== n.zi) { n.b.style.zIndex = String(zi); n.zi = zi; }
    }
    return out;
  }
  return {
    setItems, setSelected, frame,
    clear() { sigAll = ''; for (const n of nodes.values()) n.b.remove(); nodes.clear(); order = []; selected = ''; ext.invalidate(); },
    // for the tests: every marker, whether it stands (shown), has joined another (host) or is off the screen; total and allIds say what a standing marker stands for now
    pins: () => order.map(n => ({ id: n.id, type: n.entry.items[0].type, count: n.entry.count, ids: n.entry.items.map(i => i.id), shown: n.shown, host: n.host ? n.host.id : '', total: n.shown ? n.total : 0,
      allIds: n.shown ? itemsOf(n).map(i => i.id) : [], x: n.x, y: n.y, selected: !!n.sel, name: n.b.getAttribute('aria-label') })),
    count: () => order.length
  };
}
