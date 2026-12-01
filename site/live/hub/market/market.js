// NK15068 sponsors and spots (the "market" layer): a sponsor of the hour on the ticker and on a billboard on the map ($5 an hour), and a flag with a name on a 200 m square ($1 for 30 days).
// The money is not handled here: a buyer is sent to a payment page the owner made, and the owner approves what was bought by setting its status to "approved" in a published sheet.
// This file is the glue: settings, data, the timers, the taps, the keyboard, the bus messages and the API the tests use (ext.api.market). The pieces: model.js (rules), grid.js (squares),
// layer3d.js (what is drawn), ui.js (what a visitor touches).
import * as clean from '../lib/clean.js';
import * as M from './model.js';
import { makeGrid, computeClaimable, loadClassMap, makeWaterTest, findOpenGround } from './grid.js';
import { makeLayer3d } from './layer3d.js';
import { makeUi } from './ui.js';

// where the billboard stands when config.json does not say: a point of open meadow near the whole-town view (it is checked against the map's own data at every start, and the nearest
// open ground is taken if it is not clear any more)
const PREFERRED_SIGN = { x: 430, y: -230 };
const RAD = Math.PI / 180;

export async function init(ext) {
  // ---- settings
  // (rawCfg is the file as it was read; baseCfg is what the settings in use were made from: the file, or the file with a test's changes. The Desk's links are laid over baseCfg.)
  let rawCfg = null, baseCfg = null, cfg = M.mergeConfig(null);
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) { rawCfg = await r.json(); baseCfg = rawCfg; cfg = M.mergeConfig(rawCfg); } }
  catch (e) { console.warn('[market] no settings file, the defaults are used', e); }   // (the layer still runs, with its built-in settings)
  // the style sheet first, so nothing appears unstyled
  await new Promise(res => { const l = ext.loadCss(new URL('./market.css', import.meta.url).href); l.addEventListener('load', res); l.addEventListener('error', res); setTimeout(res, 3000); });

  // ---- the squares and which of them can be claimed (from the map's own buildings, streets and river)
  const world = ext.world, grid = makeGrid(cfg.grid);
  const bpts = [], rings = [];
  for (const b of world.parsed.list) { const r = world.parsed.ring(b); if (!r || !r.length) continue; rings.push(r); let sx = 0, sy = 0; for (const p of r) { sx += p[0]; sy += p[1]; } bpts.push([sx / r.length, sy / r.length]); }
  const roadLines = world.roadList.filter(r => !r.bridge && r.line && r.line.length > 1).map(r => r.line);
  let classAt = null;
  try { const dataUrl = new URL(ext.root.dataset.data || './data/', document.baseURI); classAt = (await loadClassMap(new URL(world.meta.ground.file, dataUrl).href, world.meta)).classAt; }
  catch (e) { console.warn('[market] the land-cover picture did not load; the river is read from the ground heights instead', e); }
  const water = makeWaterTest(ext.ground, world.extent, classAt);
  let claim = computeClaimable({ grid, extent: world.extent, edge: cfg.grid.edge, buildings: bpts, roads: roadLines, isWater: water.isWater });

  // ---- state
  let rows = [], rowsSig = '', table = new Map(), active = null, mode = 'browse', injected = false, emitted = false, offerOn = null, quiet = false;
  const now = () => ext.now(), places = () => ext.api && ext.api.places;
  const describe = (x, y) => { try { const p = places(), s = p && typeof p.describe === 'function' ? p.describe(x, y) : ''; return typeof s === 'string' ? clean.text(s, 80) : ''; } catch (e) { return ''; } };   // (a names layer that is missing or fails: no place words)
  const L = makeLayer3d(ext, grid);

  function cellInfo(id) {
    const c = grid.cellCenter(id); if (!c) return null;
    const ok = claim.set.has(id), t = table.get(id);
    return { id, x: c.x, y: c.y, claimable: ok, state: !ok ? 'unavailable' : t ? t.state : 'free', row: t ? t.row : null };
  }
  const hours = iso => M.hoursOf(cfg, rows, now(), iso);
  function stats() {
    const n = now(), today = M.dayIsoOf(n, cfg.timezone); let claimed = 0, held = 0;
    for (const [id, t] of table) { if (!claim.set.has(id)) continue; if (t.state === 'claimed') claimed++; else held++; }
    const booked = M.daySlots(cfg, today).filter(s => { const b = M.bookingFor(rows, s.start, s.end); return !!b && b.status === 'approved'; }).length;
    return { claimable: claim.ids.length, flagsClaimed: claimed, flagsHeld: held, hoursToday: M.daySlots(cfg, today).length, hoursBookedToday: booked, onAir: !!active };
  }
  const canBook = () => cfg.live && M.dayList(cfg, now()).some(iso => hours(iso).some(s => s.state === 'open'));

  // ---- the billboard's place: config.json, or open ground near the preferred point (no building within 40 m, not water, not on a street, not steep), facing the whole-town camera
  function chooseSign() {
    // the whole-town camera of the places file (the same on every device; a tall phone screen starts from another view, which would turn the sign a little)
    const hc = ext.cfg && ext.cfg.home && isFinite(ext.cfg.home.x) && isFinite(ext.cfg.home.y) ? ext.cfg.home : null, h = ext.home;
    const cam = hc ? { x: hc.x - Math.sin((hc.heading || 0) * RAD) * Math.cos((hc.pitch != null ? hc.pitch : 50) * RAD) * (hc.dist || 3000), y: hc.y - Math.cos((hc.heading || 0) * RAD) * Math.cos((hc.pitch != null ? hc.pitch : 50) * RAD) * (hc.dist || 3000) }
      : { x: h.tx - Math.sin(h.yaw) * Math.cos(h.pitch) * h.D, y: -(h.tz + Math.cos(h.yaw) * Math.cos(h.pitch) * h.D) };
    const facing = p => Math.round(((Math.atan2(cam.x - p.x, cam.y - p.y) / RAD) + 360) % 360);
    if (cfg.billboard) return { x: cfg.billboard.x, y: cfg.billboard.y, heading: cfg.billboard.heading || facing(cfg.billboard) };
    let c = [];
    // the preferred point is taken as it is when no building is near, it is not water and not on a street (the slope is not asked about: a phone draws a coarser ground, and the sign
    // should stand in the same place on every device); otherwise the nearest open ground to it, slope included
    try {
      const common = { rings, roads: roadLines, isWater: water.isWater, ground: ext.ground, extent: world.extent, step: 10, classAt, max: 1 };
      c = findOpenGround(Object.assign({ want: PREFERRED_SIGN, radius: 0, maxSlope: 99 }, common));
      if (!c.length) c = findOpenGround(Object.assign({ want: PREFERRED_SIGN, radius: 1500 }, common));
    } catch (e) { console.warn('[market] could not search for open ground', e); }   // (the preferred point is used as it is)
    const p = c.length ? c[0] : PREFERRED_SIGN;
    return { x: p.x, y: p.y, heading: facing(p) };
  }
  const sign = chooseSign(); L.placeSign(sign);

  // ---- what to draw, and what the bus is told
  const emojiOf = r => r.emoji || M.EMOJI[0], colorOf = r => r.color || M.DEFAULT_COLOR;
  let lastCellsSig = '', lastFlagsSig = '';
  function pushLayer(force) {
    const entries = [], flags = [];
    for (const [id, t] of table) {
      if (!claim.set.has(id)) continue;
      if (t.state === 'claimed') { entries.push({ id, kind: 'claimed', color: colorOf(t.row) }); flags.push({ id, emoji: emojiOf(t.row), color: colorOf(t.row), name: t.row.name }); }
      else entries.push({ id, kind: 'held' });
    }
    if (mode === 'claim') for (const id of claim.ids) if (!table.has(id)) entries.push({ id, kind: 'free' });
    const cs = mode + '#' + entries.map(e => e.id + e.kind + (e.color || '')).join(','), fs = flags.map(f => f.id + f.emoji + f.color + f.name).join(',');
    if (force || cs !== lastCellsSig) { lastCellsSig = cs; L.setCells(entries); }
    if (force || fs !== lastFlagsSig) { lastFlagsSig = fs; L.setFlags(flags); }
  }
  const sameSponsor = (a, b) => (!a && !b) || (!!a && !!b && a.ref === b.ref && a.start === b.start && a.end === b.end && a.message === b.message && a.name === b.name && a.color === b.color && a.emoji === b.emoji);
  // (while another layer has the map, see "quiet" below, the billboard shows its plain face: a sponsor's message does not stand beside a report of the police blotter)
  function paintFace() {
    L.setSignFace(active && !quiet ? { idle: false, color: colorOf(active), name: active.name, message: active.message, emoji: active.emoji, endText: 'Until ' + M.fmtClock(active.end, cfg.timezone) }
      : { idle: true, closed: !cfg.live, priceText: M.money(cfg.pay.sponsor.price), promoText: (cfg.promo && cfg.promo.short) || '' });
  }
  function emitSponsor() {
    ext.bus.emit('sponsor', active ? { ref: active.ref, name: active.name, message: active.message, emoji: active.emoji, color: colorOf(active), url: active.url, start: active.start, end: active.end } : null);
  }
  function emitOffer() {
    const on = canBook();
    if (on === offerOn) return; offerOn = on;
    ext.bus.emit('sponsor:offer', on ? { price: cfg.pay.sponsor.price, label: cfg.pay.sponsor.price === 0 ? 'Sponsor this ticker for free' : 'Sponsor this ticker, ' + M.money(cfg.pay.sponsor.price) + ' an hour', open: () => api.openSponsor() } : null);
  }
  // everything that depends on the rows and on the clock
  function recompute() {
    const n = now(); table = M.flagTable(rows, n);
    const prev = active; active = M.activeSponsor(rows, n);
    pushLayer();
    if (!emitted || !sameSponsor(prev, active)) { emitSponsor(); paintFace(); emitted = true; }
    emitOffer(); ui.paintBar(); ui.showBar(cfg.live, mode === 'claim'); measure(); ext.invalidate();
  }
  let timer = 0;
  function schedule() {   // one timer to the next moment something changes (a row starts or ends, or the clock passes a whole hour), then the same again
    clearTimeout(timer);
    const delay = Math.min(3600000, Math.max(1000, M.nextChange(cfg, rows, now()) - now() + 100));
    timer = setTimeout(() => { recompute(); ui.refresh(); schedule(); }, delay);
  }

  // ---- the table: from claims.json, from the published sheet, or (on localhost) from ?claims=<a file under site/hub>
  const okPath = s => typeof s === 'string' && /^[\w./-]+\.(json|csv)$/.test(s) && !s.includes('..') && !s.startsWith('/');
  // ---- the owner's Desk (when config.json switches it on): the rows the owner approved there, and the two payment links. What the Desk says about a link wins over
  // config.json, also when it says "none" (an empty address), so the owner can open and close the payments from a phone. A link is used only when it is an https address.
  // While the Desk is the one in charge (desk.enabled) and has not answered yet, both links are closed: a link from config.json must not open sales the owner closed
  // at the Desk, or sell an hour the map cannot yet know is taken. A link the Desk gives is used only when its site is on the list in the settings (desk.payHosts).
  // When a later answer says nothing about a link, the Desk's last word about it stays.
  let deskPay = null, deskSeen = false;
  const withDeskPay = () => {
    const merged = JSON.parse(JSON.stringify(baseCfg || {}));
    if (deskPay) { merged.pay = merged.pay && typeof merged.pay === 'object' ? merged.pay : {}; for (const k of ['sponsor', 'flag']) merged.pay[k] = Object.assign({}, merged.pay[k] && typeof merged.pay[k] === 'object' ? merged.pay[k] : {}, { url: deskPay[k] }); }
    return M.mergeConfig(merged);
  };
  if (cfg.desk.enabled) { deskPay = { sponsor: '', flag: '' }; cfg = withDeskPay(); }
  function takeDeskPay(j) {
    const one = (o, was) => {
      if (!o || typeof o !== 'object' || typeof o.url !== 'string') return was;   // (the Desk says nothing about this link: what it said last stays)
      const link = clean.url(o.url, { max: 400 });
      let host = ''; try { host = new URL(link).hostname.toLowerCase(); } catch (e) { host = ''; }
      if (link && cfg.desk.payHosts.indexOf(host) < 0) { console.info('[market] a payment link from the Desk is not on the list of payment sites in the settings (desk.payHosts), so it is not used'); return ''; }
      return link;
    };
    const p = j && j.pay && typeof j.pay === 'object' ? j.pay : {}, was = deskPay || { sponsor: '', flag: '' }, next = { sponsor: one(p.sponsor, was.sponsor), flag: one(p.flag, was.flag) };
    if (deskPay && deskPay.sponsor === next.sponsor && deskPay.flag === next.flag) return;
    deskPay = next; cfg = withDeskPay(); emitted = false; offerOn = null;
    recompute(); schedule(); ui.refresh();
  }
  async function fetchRows() {
    const q = ext.localHost ? ext.params.get('claims') : null;
    const tryOne = async (address, hint, allow) => M.parseTable(await clean.fetchText(address, { allow, maxBytes: 1500000, timeoutMs: 8000 }), hint);
    if (q && okPath(q)) { try { return await tryOne(new URL(q, document.baseURI).href, q.endsWith('.csv') ? 'csv' : 'json', []); } catch (e) { console.warn('[market] the ?claims file could not be read', e); } }
    if (cfg.desk.enabled) {
      try {
        const text = await clean.fetchText(new URL(cfg.desk.url, location.origin).href, { allow: [], maxBytes: 1500000, timeoutMs: 8000, accept: 'application/json' });
        const list = M.parseTable(text, 'json'); deskSeen = true; takeDeskPay(JSON.parse(text));
        return list;
      } catch (e) {
        console.info('[market] the Desk could not be read: ' + clean.text(e && e.message ? e.message : String(e), 100));
        if (deskSeen) return null;   // (it answered before: what the page has stays, instead of an older bundled file taking its place)
      }
    }
    if (cfg.dataUrl) { try { return await tryOne(cfg.dataUrl, 'csv', ['docs.google.com', '*.googleusercontent.com']); } catch (e) { console.warn('[market] the published sheet could not be read; the bundled file is used', e); } }
    try { return await tryOne(new URL('claims.json', import.meta.url).href, 'json', []); } catch (e) { console.warn('[market] claims.json could not be read; nothing is shown', e); }
    return null;
  }
  function applyList(list, quiet) {
    const res = M.cleanRows(list, cfg, 2000);
    if (res.over) console.warn('[market] more than 2000 rows; the rest were left out:', res.over);
    const sig = JSON.stringify(res.rows);
    if (sig !== rowsSig) { rows = res.rows; rowsSig = sig; recompute(); schedule(); ui.refresh(); }
    else if (!quiet) recompute();
    return { kept: res.rows.length, dropped: res.dropped, over: res.over };
  }
  async function reload() {
    const list = await fetchRows();
    if (list && !injected) applyList(list, true);   // (nothing came back: what the page had stays)
  }

  // ---- the visitor's side
  const env = {
    ext, cfg: () => cfg, now, hours, stats, cellInfo,
    openSponsor: p => api.openSponsor(p), enterClaim: () => enterClaim(), exitClaim: () => exitClaim(),
    chooseAnother: () => { ui.closeAll(); if (mode !== 'claim') enterClaim(); else { L.setSelected(''); focusChip(); } },
    sheetOpened: (kind, id) => { if (kind === 'sponsor') ext.hash.set('sponsor', '1'); else if (id) { L.setSelected(id); ext.hash.set('spot', id); } measure(); },
    sheetClosed: () => { ext.hash.set('spot', null); ext.hash.set('sponsor', null); L.setSelected(''); measure(); }
  };
  const ui = makeUi(env);
  ui.showBar(cfg.live, false);
  let barRects = [];
  const measure = () => { try { barRects = ui.barRects(); } catch (e) { barRects = []; } };   // (a failure here leaves the street names unhindered)
  new ResizeObserver(measure).observe(ext.dom.bottom); addEventListener('resize', measure);
  const focusChip = () => { try { ui.chip.querySelector('button').focus({ preventScroll: true }); } catch (e) { /* the focus stays where it is */ } };

  function enterClaim() {
    if (!cfg.live) return;
    ui.closeAll(); mode = 'claim'; pushLayer(); ui.showBar(cfg.live, true); measure();
    const v = ext.view();
    if (v.D < 1800) ext.flyToData({ x: v.tx, y: -v.tz, dist: 2600, heading: 0, pitch: 62 }, 1500);   // a high view, so the squares are seen together
    focusChip(); ext.invalidate();
  }
  function exitClaim() {
    if (mode !== 'claim') return;
    mode = 'browse'; ui.closeAll(); L.setSelected(''); pushLayer(); ui.showBar(cfg.live, false); ext.hash.set('spot', null); measure();
    try { ui.btnSpot.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it is */ }
    ext.invalidate();
  }
  function openSpot(id) {
    if (id == null || id === '') { enterClaim(); return; }
    id = String(id).toUpperCase(); const info = cellInfo(id); if (!info) return;
    if (mode !== 'claim' && info.claimable) ext.flyToData({ x: info.x, y: info.y, dist: 800, heading: 0, pitch: 55 }, 1400);
    const where = describe(info.x, info.y);
    if (info.state === 'held') ui.openReserved(id); else ui.openSpot(id, info, where);
  }
  function openSponsor(prefill) { if (!cfg.live) return; ui.openSponsor(prefill); }

  // ---- hooks into the map
  const ret = [];
  ext.beforeRender((camera, W, H) => L.beforeRender(camera, W, H));
  // another layer has asked for the map (the record of the site, while its list is open): the names of the spots step back with the business names, so that no
  // buyer's name stands beside a report of the police blotter. The squares, the emoji and the billboard stay. ("Everything is taken" hides every name.)
  const EVERYWHERE = [[-1e9, -1e9, 1e9, 1e9]];
  ext.bus.on('map:focus', f => { const q = typeof f === 'string' && f !== ''; if (q === quiet) return; quiet = q; paintFace(); ext.invalidate(); });
  ext.onFrame((camera, W, H, nowMs, taken) => {   // the names of the nearest spots, clear of what is taken; the rectangles of the buttons are handed back too, so street names keep off them
    const pills = L.layoutPills(camera, W, H, quiet ? EVERYWHERE : taken, barRects);
    ret.length = 0; for (const r of barRects) ret.push(r); for (const r of pills) ret.push(r);
    return ret;
  });
  ext.onTime(id => L.setTone(id)); L.setTone(ext.time());
  ext.onTap(t => {
    const { W, H } = ext.size();
    if (L.hitSign(ext.camera, W, H, t.x, t.y)) { openSponsor(); return true; }
    const flag = L.hitFlag(t.x, t.y, mode === 'claim' ? 14 : 0);   // (while choosing, the ground under the finger decides unless the finger is right on an emoji)
    if (mode === 'claim') {
      const id = flag || (t.hit ? grid.cellId(t.hit.x, t.hit.y) : '');
      if (!id) { ui.flashChip('Tap a square on the ground'); return true; }
      const info = cellInfo(id);
      if (!info || !info.claimable) { ui.flashChip('That square is not for sale'); return true; }
      openSpot(id); return true;
    }
    if (flag) { openSpot(flag); return true; }
    return false;
  });
  // Escape: the sheet first, then the choosing of squares (one key closes one thing)
  let escWasSheet = false;
  ext.root.addEventListener('keydown', e => { if (e.key === 'Escape') escWasSheet = ext.sheetOpen(); }, true);
  ext.root.addEventListener('keydown', e => { if (e.key === 'Escape' && mode === 'claim' && !escWasSheet) { e.preventDefault(); exitClaim(); } });
  // a sheet of ours keeps the Tab key inside it
  ext.root.addEventListener('keydown', e => { if (e.key === 'Tab' && ui.current()) { const s = ext.root.querySelector('.hub-sheet'); if (s && !s.hidden && s.contains(document.activeElement)) ext.trapTab(s, e); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { recompute(); schedule(); if (!injected) reload(); } });
  setInterval(() => { if (!document.hidden && !injected) reload(); }, Math.round(cfg.refreshSeconds * 1000));

  // the About link in the credit line
  const aboutBtn = ext.el('button', { class: 'hub-linkbtn mk-about', type: 'button', text: 'About' });
  aboutBtn.addEventListener('click', () => api.openAbout());
  ext.dom.credit.append(' ', aboutBtn);

  // ---- deep links: #spot=K9 opens that square's sheet, #sponsor opens the hours
  function handleHash() {
    const s = ext.hash.get('spot'), sp = ext.hash.get('sponsor');
    if (s && /^[A-Za-z]{1,2}[1-9]\d{0,2}$/.test(s)) { const cur = ui.current(); if (!(cur && cur.cell === s.toUpperCase())) openSpot(s); }
    else if (sp !== null && sp !== undefined) { const cur = ui.current(); if (!(cur && cur.kind === 'sponsor')) openSponsor(); }
  }
  addEventListener('hashchange', handleHash);

  // ---- the API (for the other layers and the tests)
  const api = {
    config: () => JSON.parse(JSON.stringify(cfg)),
    rows: () => JSON.parse(JSON.stringify(rows)),
    stats, active: () => (active ? Object.assign({}, active) : null),
    hours: iso => hours(iso).map(s => ({ start: s.start, end: s.end, state: s.state })),
    cellId: (x, y) => grid.cellId(x, y), cellCenter: id => grid.cellCenter(id), cellBounds: id => grid.cellBounds(id), cellInfo,
    claimable: () => claim.ids.slice(), mode: () => mode,
    onAir: () => (active ? Object.assign({}, active) : null),
    openSponsor, openSpot, openAbout: () => ui.openAbout(), close: () => { ui.closeAll(); exitClaim(); },
    payUrl: (type, ref) => M.payUrl(cfg, type, ref),
    flags3d: () => L.flagList(), billboard3d: () => L.info().billboard,
    info: () => Object.assign({ water: { level: water.level }, claimed: claim.considered, sign: Object.assign({}, sign) }, L.info()),
    layer: () => L, ui: () => ui, grid: () => grid, canvasPixels: () => L.atlasHasPixels(), faceData: () => L.faceData(), pills: () => L.pillCount(), signRect: () => { const { W, H } = ext.size(); return L.signRect(ext.camera, W, H); },
    refresh: () => { recompute(); schedule(); ui.refresh(); return stats(); },
    barRects: () => { measure(); return barRects.map(r => r.slice()); }
  };
  if (ext.localHost) {   // test aids: only on localhost
    api.loadRows = list => { injected = true; return applyList(Array.isArray(list) ? list : [], false); };
    api.reload = async () => { const list = await fetchRows(); return list ? applyList(list, true) : null; };   // (reads the sources again, whatever a test put in by hand)
    api.setConfig = patch => {
      const merged = JSON.parse(JSON.stringify(rawCfg || {})), deep = (a, b) => { for (const k of Object.keys(b)) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) { a[k] = a[k] && typeof a[k] === 'object' ? a[k] : {}; deep(a[k], b[k]); } else a[k] = b[k]; } };
      deep(merged, patch && typeof patch === 'object' ? patch : {}); baseCfg = merged; deskSeen = false; deskPay = M.mergeConfig(merged).desk.enabled ? { sponsor: '', flag: '' } : null; cfg = withDeskPay();
      emitted = false; offerOn = null; recompute(); schedule(); ui.refresh(); return api.config();
    };
  }
  ext.api.market = api;

  // ---- go: the table, the first picture of the sign, then a deep link if the address has one
  // (the first read may be the Desk, which can be slow: the map's other layers start after this one, so it is given a second and a half and then goes on by itself.
  // What arrives later is painted when it arrives.)
  const first = reload().catch(e => console.warn('[market] first read failed', e));
  await Promise.race([first, new Promise(r => setTimeout(r, 1500))]);
  if (!emitted) recompute();
  schedule(); measure();
  handleHash();
}
