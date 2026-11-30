// NK15068 Record: the site's own record on the map. Two lists, each entry at its place: the police blotter (incidents that local news reported, as the NK15068 site
// summarises them) and the serious crashes (PennDOT's fatal and serious-injury crash points, as the site lists them). It reads one file of the site itself
// (data/safety.json, same address, read when a visitor opens a list and not before), adds nothing to it and rewords nothing.
// What this layer never does: it is never "live" (no ticker line, no ring, no alarm colour), it names nobody, it pins nothing that is known only by its street,
// and its markers are on the map only while its sheet is open. While it is open the business names and the other pins step back (the bus message "map:focus"),
// so that no name stands beside a report as if it were about that business.
// This file wires the parts together: data.js (reading and guarding the file), layer.js (the markers), ui.js (the sheet). See README.md in this folder (for the owner).
import * as clean from '../lib/clean.js';
import { parseSafety, placeRows, pick, LIMITS } from './data.js';
import { makeLayer, icon } from './layer.js';
import { makeUi, SECTIONS } from './ui.js';

const DEFAULTS = { enabled: true, dataUrl: '../../../data/safety.json', everySeconds: 3600, blotter: { enabled: true, months: 24 }, crashes: { enabled: true, sinceYear: 2020 } };
const mergeCfg = (a, b) => { const o = Object.assign({}, a); if (!b || typeof b !== 'object') return o; for (const k of Object.keys(b)) o[k] = (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && b[k] && typeof b[k] === 'object') ? mergeCfg(a[k], b[k]) : b[k]; return o; };

export async function init(ext) {
  const here = import.meta.url, p = ext.params, local = ext.localHost;
  // (no settings read means no record: the owner's off switch lives in that file, so the layer does not start without it)
  let cfg = null;
  try { const r = await fetch(new URL('config.json', here), { cache: 'no-store' }); if (r.ok) cfg = mergeCfg(DEFAULTS, await r.json()); }
  catch (e) { console.warn('[record] config.json could not be read, so the record stays off', e); }
  if (!cfg || cfg.enabled === false) return;
  const on = { blotter: !(cfg.blotter && cfg.blotter.enabled === false), crashes: !(cfg.crashes && cfg.crashes.enabled === false) };
  if (!on.blotter && !on.crashes) return;
  // the file is a file of this site: the address in the settings must lead to this same address and end in .json (on a computer's own address a test may name another such file)
  let dataHref = '';
  try {
    const want = local && p.get('recorddata') ? p.get('recorddata') : cfg.dataUrl;
    const u = new URL(typeof want === 'string' ? want : '', here);
    if (u.origin === location.origin && /\.json$/.test(u.pathname) && !u.username && !u.password) dataHref = u.origin + u.pathname;
  } catch (e) { /* no address: the lists say the record could not be read */ }
  if (!dataHref) console.warn('[record] the address of the site\'s record is not a .json file of this site: the lists will say it could not be read');
  ext.loadCss(new URL('./record.css', here).href);
  const site = await ext.site(), tz = clean.text(site && site.timezone, 40) || 'America/New_York';
  const timeoutMs = local && Number(p.get('timeout')) > 0 ? Number(p.get('timeout')) : 9000;
  const every = clean.num(cfg.everySeconds, 60, 86400, 3600) * 1000;

  // ---- state
  let rec = null, status = { state: 'idle', readAt: 0, error: '' }, loading = null, fitWhenRead = false, topBtn = null;
  const monthsDefault = Math.round(clean.num(cfg.blotter && cfg.blotter.months, 1, 600, 24)), sinceDefault = Math.round(clean.num(cfg.crashes && cfg.crashes.sinceYear, 1990, 2100, 2020));
  const filters = { months: monthsDefault, monthsDefault, cat: '', sinceYear: sinceDefault, sinceDefault, fatalOnly: false };
  // (a list the owner switched off gives no rows to anything: not to a tab, not to a link that names one of its entries)
  const all = s => { const k = s === 'crashes' ? 'crashes' : 'blotter'; return rec && on[k] ? (k === 'crashes' ? rec.crashes : rec.incidents) : []; };
  const rows = (s, over) => pick(all(s), over ? Object.assign({}, filters, over) : filters, ext.now());
  // where a crash is, in the map's own street names ("near Freeport Rd and 7th St"): only words that name a street are used
  function describe(list) {
    const pl = ext.api.places; if (!pl || typeof pl.describe !== 'function') return;
    for (const r of list) { if (r.near !== undefined || r.outside || !isFinite(r.px)) continue; let w = ''; try { w = pl.describe(r.px, r.py); } catch (e) { w = ''; } r.near = typeof w === 'string' && /^near /.test(w) ? clean.text(w, 80) : ''; }
  }
  function take(text) {
    const r = parseSafety(text);
    placeRows(r.incidents, ext.world.extent); placeRows(r.crashes, ext.world.extent); describe(r.crashes);
    rec = r; status = { state: 'ok', readAt: ext.now(), error: '' };
  }
  function load() {
    if (loading) return loading;
    if (!dataHref) { status = { state: 'error', readAt: status.readAt, error: 'no address' }; publish(); return Promise.resolve(); }
    if (!rec) status = { state: 'loading', readAt: status.readAt, error: '' };
    loading = clean.fetchText(dataHref, { timeoutMs, allow: [], maxBytes: LIMITS.bytes, accept: 'application/json' })
      .then(take)
      .catch(e => { status = { state: 'error', readAt: status.readAt, error: clean.text(e && e.message ? e.message : String(e), 120) }; console.info('[record] the site\'s record could not be read: ' + status.error); })
      .then(() => { loading = null; publish(); });
    return loading;
  }
  const stale = () => !rec || ext.now() - status.readAt > every;

  // ---- the parts
  // the bar at the top of the map (the back arrow, the title, the buttons): a marker under it could be neither read nor tapped, so none stands there
  // (the same goes for the sheet itself: a marker behind it is not drawn, so no hidden button is left for a keyboard or a screen reader to land on)
  const topBar = ext.root.querySelector('.nks-top'), topRect = [0, 0, 0, 0], sheetRect = [0, 0, 0, 0], covered = [topRect, sheetRect];
  const topBottom = () => (topBar ? topBar.getBoundingClientRect().bottom : 64);
  function coveredRects() {
    const sh = ext.root.querySelector('.hub-sheet'), r = sh && !sh.hidden ? sh.getBoundingClientRect() : null;
    topRect[2] = ext.size().W; topRect[3] = topBottom();
    sheetRect[0] = r ? r.left : 0; sheetRect[1] = r ? r.top : 0; sheetRect[2] = r ? r.right : 0; sheetRect[3] = r ? r.bottom : 0;
    return covered;
  }
  const layer = makeLayer(ext, { onSelect: id => openEntry(id), onSpot: e => ui.openSpot(e), extraRects: coveredRects });
  // the part of the picture that the sheet and the bars leave free: above the sheet on a phone, left of it on a computer (in pixels)
  function freeArea() {
    const { W, H } = ext.size(), sh = ext.root.querySelector('.hub-sheet'), r = sh && !sh.hidden ? sh.getBoundingClientRect() : null, top = topBottom();
    return W < 820 ? { x0: 0, x1: W, y0: top + 6, y1: r ? Math.max(top + 120, r.top) : H * 0.44 } : { x0: 0, x1: r ? r.left : W - 380, y0: top + 52, y1: H - 96 };
  }
  // Where would the markers stand if the map looked at (x, y) from this distance? A second camera of the map's own kind is placed by the map's own rule (north up: the eye
  // is south of the spot it looks at) and the markers are projected through it, so the answer is exact before the map moves at all. The box is in pixels and holds each
  // marker whole (44 wide, 54 high above its spot). Null when a marker would be behind the eye.
  const probe = ext.camera.clone(), P = new ext.THREE.Vector3();
  function boxAt(pins, x, y, dist, pitchDeg) {
    const { W, H } = ext.size(), p = pitchDeg * Math.PI / 180, ty = ext.ground(x, y);
    probe.fov = ext.camera.fov; probe.aspect = W / H; probe.near = Math.max(0.4, dist * 0.01); probe.far = 20000;
    probe.position.set(x, ty + Math.sin(p) * dist, -y + Math.cos(p) * dist); probe.lookAt(x, ty, -y); probe.updateProjectionMatrix(); probe.updateMatrixWorld(true);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of pins) {
      P.set(r.px, ext.ground(r.px, r.py) + 10, -r.py).project(probe); if (P.z >= 1) return null;
      const sx = (P.x * 0.5 + 0.5) * W, sy = (-P.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, sx - 22); x1 = Math.max(x1, sx + 22); y0 = Math.min(y0, sy - 54); y1 = Math.max(y1, sy);
    }
    return { x0, x1, y0, y1 };
  }
  // where to look so that the markers' box sits in the middle of the free part at this distance (a few steps: the picture is a perspective, so one step is not exact)
  function centred(pins, dist, pitchDeg) {
    const { H } = ext.size(), f = freeArea(), sin = Math.sin(pitchDeg * Math.PI / 180), mpp = 2 * dist * Math.tan(ext.camera.fov * Math.PI / 360) / H;
    let x = 0, y = 0, b = null; for (const r of pins) { x += r.px / pins.length; y += r.py / pins.length; }
    for (let k = 0; k < 6; k++) {
      b = boxAt(pins, x, y, dist, pitchDeg); if (!b) return null;
      const ex = (b.x0 + b.x1) / 2 - (f.x0 + f.x1) / 2, ey = (b.y0 + b.y1) / 2 - (f.y0 + f.y1) / 2;
      if (Math.abs(ex) < 1 && Math.abs(ey) < 1) break;
      x += ex * mpp; y -= ey * mpp / sin;   // (the box is too far right: look further east; too far down: look further south)
    }
    b = boxAt(pins, x, y, dist, pitchDeg);
    return b ? { x, y, dist, fits: b.x0 >= f.x0 + 6 && b.x1 <= f.x1 - 6 && b.y0 >= f.y0 + 6 && b.y1 <= f.y1 - 6 } : null;
  }
  // one entry: its marker in the middle of the free part, from close by
  function aim(r) { const c = centred([r], 520, 55); ext.flyToData({ x: c ? c.x : r.px, y: c ? c.y : r.py, dist: 520, heading: 0, pitch: 55 }, 1500); }
  // all the markers of the list in view at once: the nearest distance at which their box, centred, fits the free part. When even the farthest view the map allows
  // (7,200 m) cannot hold them all (the crashes reach from one end of the towns to the other), that farthest view is taken, centred on them: the rest is a drag away.
  const FAR = 7200;
  function fit() {
    const pins = rows(ui.section()).filter(r => r.pin); if (!pins.length) return;
    let best = null, last = null;
    for (let dist = 700; !best; dist = Math.min(FAR, dist * 1.1)) { const c = centred(pins, dist, 60); if (c) { last = c; if (c.fits) best = c; } if (dist >= FAR) break; }
    const v = best || last; if (v) ext.flyToData({ x: v.x, y: v.y, dist: v.dist, heading: 0, pitch: 60 }, 1500);
  }
  function setFilters(patch, o) {
    if (!patch || typeof patch !== 'object') return;
    if ('months' in patch) filters.months = Math.round(clean.num(patch.months, 0, 600, filters.months));
    if ('cat' in patch) filters.cat = patch.cat === 'violent' || patch.cat === 'property' || patch.cat === 'police' ? patch.cat : '';
    if ('sinceYear' in patch) filters.sinceYear = Math.round(clean.num(patch.sinceYear, 0, 2100, filters.sinceYear));
    if ('fatalOnly' in patch) filters.fatalOnly = patch.fatalOnly === true;
    if (o && o.quiet) return;
    publish();
    if (ui.isOpen() && ui.state().view === 'list') fit();
  }
  const ui = makeUi(ext, {
    data: () => rec, status: () => status, all, rows, filters: () => Object.assign({}, filters), setFilters, sections: () => Object.keys(SECTIONS).filter(k => on[k]),
    now: () => ext.now(), tz, site: site || {},
    onSelect: id => layer.setSelected(id),
    onSection: (key, o) => { if (!on[key]) return; if (o && o.quiet) ui.setSection(key); else show(key); },
    onOpen: () => ext.bus.emit('map:focus', 'record'),
    // (closing a list puts its filters back: the next visit starts with the last two years again, not with "Fatal only" left on)
    onClosed: () => { layer.clear(); fitWhenRead = false; Object.assign(filters, { months: monthsDefault, cat: '', sinceYear: sinceDefault, fatalOnly: false }); ext.bus.emit('map:focus', null); },
    flyTo: r => aim(r),
    backToLive: ext.api.pulse && typeof ext.api.pulse.openList === 'function' ? () => ext.api.pulse.openList() : null,
    retry: () => { load(); publish(); },
    opener: () => document.querySelector('.pulse-livebtn') || topBtn
  });
  // what the sheet shows goes on the map (and comes off it when the sheet is closed)
  function publish() {
    const openNow = ui.isOpen();
    layer.setItems(openNow ? rows(ui.section()) : []);
    ui.refresh();
    if (openNow && rec && fitWhenRead) { fitWhenRead = false; fit(); }   // (the record arrived while the list was already open: the map moves to its markers once)
  }
  // open a list (or switch to it): what is already known is on the map at once, and the file is read again when it is older than an hour
  function show(key) {
    const k = SECTIONS[key] && on[key] ? key : (on.blotter ? 'blotter' : 'crashes');
    ui.open(k); publish();
    if (rec) fit();
    if (stale()) { fitWhenRead = !rec; load(); }
  }
  function openEntry(id) { const ok = ui.openItem(String(id), { fly: true }); if (ok) publish(); return ok; }
  ext.onFrame((cam, W, H, now, taken) => layer.frame(cam, W, H, now, taken));
  ext.bus.on('places:ready', () => { if (rec) { describe(rec.crashes); ui.refresh(); } });

  // ---- the way in: two more buttons among the chips of the Live sheet (the live layer offers "addSection"); with no live layer, one button in the top bar
  const pulse = ext.api.pulse;
  if (pulse && typeof pulse.addSection === 'function') { for (const key of Object.keys(SECTIONS)) if (on[key]) pulse.addSection({ key, label: SECTIONS[key].label, open: () => show(key) }); }
  else {
    topBtn = ext.el('button', { class: 'nks-topbtn rec-topbtn', type: 'button', 'aria-label': 'The record of the NK15068 site: police blotter and serious crashes', 'aria-haspopup': 'dialog' }, icon('incident', 20), ext.el('span', { class: 'rec-toptext', text: 'Record' }));
    topBtn.addEventListener('click', () => { if (ui.isOpen()) ui.close(); else show('blotter'); });
    ext.dom.topActions.insertBefore(topBtn, ext.dom.topActions.firstChild);
  }

  // ---- what the layer offers to the other layers and to the tests
  const copy = r => Object.assign({}, r);
  ext.api.record = {
    open: show, openItem: openEntry, close: () => ui.close(),
    rows: s => rows(SECTIONS[s] ? s : ui.section()).map(copy), all: s => all(SECTIONS[s] ? s : ui.section()).map(copy), pins: () => layer.pins(),
    setFilters: patch => setFilters(patch), reload: () => { status = Object.assign({}, status, { readAt: 0 }); return load(); },
    state: () => Object.assign(ui.state(), { status: Object.assign({}, status), filters: Object.assign({}, filters), dataUrl: dataHref, sections: Object.assign({}, on),
      counts: rec ? { incidents: rec.incidents.length, crashes: rec.crashes.length, held: rec.info.incidentsHeld, dropped: rec.info.incidentsDropped, crashesDropped: rec.info.crashesDropped } : null, generated: rec ? rec.generated : '' }),
    // for the tests, and only on a computer's own address: hand the layer a record as text
    setData(text) { if (!local) return false; try { take(String(text)); } catch (e) { rec = null; status = { state: 'error', readAt: 0, error: clean.text(e && e.message ? e.message : String(e), 120) }; } publish(); return !!rec; }
  };

  // ---- a link that names a list or an entry (#record=blotter, #record=crashes, #record=<the id of an entry>)
  const h = ext.hash.get('record');
  if (h) {
    if (SECTIONS[h]) show(h);
    else { show('blotter'); (loading || Promise.resolve()).then(() => { if (rec && ui.isOpen()) openEntry(h); }); }   // (not when the visitor has closed the sheet meanwhile)
  }
}
