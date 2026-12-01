// NK15068 the sponsor car (the "car" layer): one small car that drives up and down a main street of the map and carries a sponsor's name
// (and their logo, when the settings name a picture that lies in this folder). It is an advertising placement like the billboard: the owner
// decides who is on it, it is marked as a sponsor's, and it steps back while the site's record (police blotter, crashes) is open.
// Where the car is depends only on the map's shared clock, so every visitor sees it at the same spot, and a test can move the clock.
import * as clean from '../lib/clean.js';

export const DEFAULTS = { enabled: false, sponsor: { name: '', full: '', logo: '', icon: '', url: '' }, streets: ['Fifth Avenue', '5th Avenue'], kmh: 28 };
// a picture of the sponsor's: a plain file name in this folder (never a path, never another site)
const picName = v => (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.(png|jpg|jpeg|webp|svg)$/.test(v) && !v.includes('..') ? v : '');
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// the settings (config.json), checked: a wrong value falls back to the default instead of breaking the page
export function mergeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, s = r.sponsor && typeof r.sponsor === 'object' ? r.sponsor : {};
  const logo = picName(s.logo), icon = picName(s.icon);   // (logo: the sign on the roof and the card; icon: the small mark on the name tag)
  const streets = Array.isArray(r.streets) ? r.streets.map(n => clean.text(n, 60)).filter(Boolean).slice(0, 6) : [];
  return {
    enabled: r.enabled === true,
    sponsor: { name: clean.text(s.name, 24), full: clean.text(s.full, 60), logo, icon, url: clean.url(typeof s.url === 'string' ? s.url : '', { max: 400 }),
      // (the sponsor's own words for the card: a line and a few sentences, as plain text)
      tagline: clean.text(s.tagline, 80), blurb: clean.text(s.blurb, 280) },
    streets: streets.length ? streets : DEFAULTS.streets.slice(),
    kmh: clean.num(r.kmh, 5, 60, DEFAULTS.kmh)
  };
}

// the route: the longest run of the named streets, their pieces joined end to end where the ends meet (within 12 m). Bridges are left out (their deck is not the ground).
export function buildRoute(roads, names) {
  const want = new Set((names || []).map(n => String(n).toLowerCase()));
  const pieces = (roads || []).filter(r => r && !r.bridge && Array.isArray(r.line) && r.line.length >= 2 && want.has(String(r.name || '').toLowerCase())).map(r => r.line.map(p => [p[0], p[1]]));
  if (!pieces.length) return null;
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 12;
  const lengthOf = l => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };
  const used = new Array(pieces.length).fill(false); let best = null, bestLen = 0;
  for (let i = 0; i < pieces.length; i++) {
    if (used[i]) continue;
    used[i] = true; let chain = pieces[i].slice(), grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < pieces.length; j++) {
        if (used[j]) continue;
        const q = pieces[j], head = chain[0], tail = chain[chain.length - 1];
        if (near(tail, q[0])) chain = chain.concat(q.slice(1));
        else if (near(tail, q[q.length - 1])) chain = chain.concat(q.slice(0, -1).reverse());
        else if (near(head, q[q.length - 1])) chain = q.slice(0, -1).concat(chain);
        else if (near(head, q[0])) chain = q.slice(1).reverse().concat(chain);
        else continue;
        used[j] = true; grew = true;
      }
    }
    const L = lengthOf(chain); if (L > bestLen) { bestLen = L; best = chain; }
  }
  if (!best || bestLen < 200) return null;
  const cum = [0]; for (let i = 1; i < best.length; i++) cum.push(cum[i - 1] + Math.hypot(best[i][0] - best[i - 1][0], best[i][1] - best[i - 1][1]));
  return { pts: best, cum, length: bestLen };
}
// the point of the route that lies s metres from its start, and the way the street runs there
export function pointAt(route, s) {
  const c = route.cum; let lo = 0, hi = c.length - 1;
  s = clamp(s, 0, route.length);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  const a = route.pts[lo], b = route.pts[hi], t = (s - c[lo]) / Math.max(1e-6, c[hi] - c[lo]), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L };
}
// where the car is at a moment of the shared clock: up the street, then back down, for ever. It keeps to the right side of its own way.
export function placeAt(route, nowMs, kmh) {
  const v = kmh / 3.6, L = route.length, u = (((nowMs / 1000) * v) % (2 * L) + 2 * L) % (2 * L), fwd = u <= L, s = fwd ? u : 2 * L - u, p = pointAt(route, s), k = fwd ? 1 : -1;
  const hx = p.ux * k, hy = p.uy * k;
  return { x: p.x + hy * 1.7, y: p.y - hx * 1.7, hx, hy, s, fwd };
}

export async function init(ext) {
  const el = ext.el, T = ext.THREE;
  ext.loadCss(new URL('car.css', import.meta.url).href);
  let raw = null;
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) raw = await r.json(); } catch (e) { /* no settings: no car */ }
  let cfg = mergeConfig(raw), route = null, group = null, pill = null, host = null, signTex = null, logoImg = null;
  let quiet = false, fps = 0, timer = 0, pos = null, shown = false, pillRect = null, sheetOpen = false;
  // what the name tag must never stand on: the fixed parts of the page (found once) and the things that come and go (looked up for every picture)
  const chrome = [ext.root.querySelector('.nks-top'), ext.dom && ext.dom.top, ext.dom && ext.dom.bottom, ext.dom && ext.dom.controls, ext.dom && ext.dom.credit, ext.root.querySelector('.nks-timebtn'), ext.root.querySelector('.nks-hint'), ext.root.querySelector('.hub-clockchip')].filter(Boolean);
  const MOVING = '.pulse-pins button, .rec-pins button, .cv-pins button, .hub-pins button, .mk-chip, .hub-sheet:not([hidden]), .hub-card:not([hidden]), .hub-list:not([hidden]), .nks-dialog';

  function drawSign(cv) {
    const c = cv.getContext('2d'), w = cv.width, h = cv.height, name = cfg.sponsor.name;
    c.clearRect(0, 0, w, h); c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#111318'; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10);
    let x0 = 24;
    if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
      const ar = logoImg.naturalWidth / logoImg.naturalHeight;
      if (ar >= 3) {
        // a wide wordmark is the name already: it fills the sign, and nothing is written beside it
        const lw = Math.min(w - 44, (h - 44) * ar), lh = lw / ar;
        try { c.drawImage(logoImg, (w - lw) / 2, (h - lh) / 2, lw, lh); return; } catch (e) { /* the name is written instead */ }
      } else {
        const lh = h - 48, lw = Math.min(w * 0.45, lh * ar);
        try { c.drawImage(logoImg, 24, (h - lh) / 2, lw, lh); x0 = 24 + lw + 18; } catch (e) { x0 = 24; }
      }
    }
    c.fillStyle = '#111318'; c.textBaseline = 'middle'; c.textAlign = 'center';
    let size = 124; c.font = '800 ' + size + 'px system-ui, sans-serif';
    while (size > 40 && c.measureText(name).width > w - x0 - 24) { size -= 4; c.font = '800 ' + size + 'px system-ui, sans-serif'; }
    c.fillText(name, x0 + (w - 24 - x0) / 2, h / 2 + 4);
  }

  function build() {
    teardown();
    if (!cfg.enabled || !cfg.sponsor.name) return;
    route = buildRoute(ext.world && ext.world.roadList, cfg.streets);
    if (!route) { console.warn('[car] none of the named streets is on the map: no car'); return; }
    // the car: a body, a cabin, four wheels and a sign on the roof that reads from both sides. Its nose points along its own +x.
    group = new T.Group(); group.name = 'car-sponsor';
    const lam = hex => new T.MeshLambertMaterial({ color: hex });
    const body = new T.Mesh(new T.BoxGeometry(4.4, 0.9, 1.85), lam('#f5f3ee')); body.position.set(0, 0.75, 0);
    const stripe = new T.Mesh(new T.BoxGeometry(4.42, 0.22, 1.87), lam('#ff6a2b')); stripe.position.set(0, 0.62, 0);
    const cabin = new T.Mesh(new T.BoxGeometry(2.3, 0.75, 1.65), lam('#20242c')); cabin.position.set(-0.25, 1.55, 0);
    group.add(body, stripe, cabin);
    const wg = new T.CylinderGeometry(0.36, 0.36, 0.26, 14), wm = lam('#16181d');
    for (const [x, z] of [[1.4, 0.95], [1.4, -0.95], [-1.4, 0.95], [-1.4, -0.95]]) { const w = new T.Mesh(wg, wm); w.rotation.x = Math.PI / 2; w.position.set(x, 0.36, z); group.add(w); }
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192; drawSign(cv);
    signTex = new T.CanvasTexture(cv); signTex.colorSpace = T.SRGBColorSpace;
    const face = new T.MeshBasicMaterial({ map: signTex }), edge = new T.MeshBasicMaterial({ color: '#111318' });
    const sign = new T.Mesh(new T.BoxGeometry(2.7, 1.0, 0.14), [edge, edge, edge, edge, face, face]); sign.position.set(-0.25, 2.55, 0);
    const post = new T.Mesh(new T.BoxGeometry(0.16, 0.2, 0.16), edge); post.position.set(-0.25, 2.0, 0);
    group.add(sign, post);
    group.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
    ext.scene.add(group);
    if (cfg.sponsor.logo) {
      const img = new Image(); img.decoding = 'async';
      img.onload = () => { logoImg = img; drawSign(cv); if (signTex) signTex.needsUpdate = true; ext.invalidate(); };
      img.onerror = () => { logoImg = null; };
      img.src = new URL(cfg.sponsor.logo, import.meta.url).href;
    }
    // the name tag that follows the car: a button, so that the car can be found and asked about from far away
    host = el('div', { class: 'car-pins' });
    const tagLogo = cfg.sponsor.icon ? el('img', { class: 'car-logo', alt: '', hidden: true, src: new URL(cfg.sponsor.icon, import.meta.url).href }) : null;
    if (tagLogo) { tagLogo.addEventListener('load', () => { tagLogo.hidden = false; }); tagLogo.addEventListener('error', () => { tagLogo.hidden = true; }); }
    pill = el('button', { class: 'car-pill', type: 'button', 'aria-label': 'Sponsor car: ' + (cfg.sponsor.full || cfg.sponsor.name) + '. Open.' },
      el('span', { class: 'car-chip' }, tagLogo, el('b', { text: cfg.sponsor.name }), el('span', { class: 'car-tag', text: 'sponsor' })));
    pill.addEventListener('click', () => openCard());
    host.append(pill); ext.root.append(host);
    ext.invalidate();
  }
  function teardown() {
    if (timer) { clearTimeout(timer); timer = 0; } fps = 0; pos = null; shown = false; pillRect = null; logoImg = null;
    if (group) { ext.scene.remove(group); group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); group = null; }
    if (signTex) { signTex.dispose(); signTex = null; }
    if (host) { host.remove(); host = null; pill = null; }
    route = null;
  }

  // every picture: put the car where the clock says, as large as the distance asks, and work out how often it has to move
  ext.beforeRender((camera, W, H) => {
    if (!group) return;
    if (quiet) { group.visible = false; fps = 0; return; }
    pos = placeAt(route, ext.now(), cfg.kmh);
    // (drawn larger than life so that it can be seen, but never wider than a street: from 10 m long close by to 18 m from far away, where its name tag shows where it is)
    const gy = ext.ground(pos.x, pos.y) + 0.18, D = (ext.view() || {}).D || 1000, k = clamp(D / 130, 2.4, 4.2);
    group.position.set(pos.x, gy, -pos.y); group.rotation.y = Math.atan2(pos.hy, pos.hx); group.scale.setScalar(k); group.visible = true;
    pos.gy = gy; pos.k = k;
    const p0 = ext.project(pos.x, pos.y, gy), p1 = ext.project(pos.x + pos.hx * 10, pos.y + pos.hy * 10, gy);
    const onScreen = p0.z < 1 && p0.x > -60 && p0.x < W + 60 && p0.y > -60 && p0.y < H + 60;
    const pxPerSecond = (cfg.kmh / 3.6) * Math.hypot(p1.x - p0.x, p1.y - p0.y) / 10;
    fps = ext.reduced || document.hidden ? 0 : (onScreen ? clamp(pxPerSecond / 1.5, 1, 20) : 0.5);
    schedule();
  });
  function schedule() { if (timer || !(fps > 0)) return; timer = setTimeout(() => { timer = 0; if (group && !quiet && !document.hidden) ext.invalidate(); }, 1000 / fps); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && group) ext.invalidate(); });

  // the name tag: above the car, never over another layer's button or pin, never under the bars at the top and the bottom
  ext.onFrame((camera, W, H, now, taken) => {
    if (!pill) return null;
    shown = false; pillRect = null;
    if (group && group.visible && pos && !quiet) {
      const p = ext.project(pos.x, pos.y, pos.gy + 3.3 * pos.k);
      if (p.z < 1) {
        const w = pill.offsetWidth || 96, h = pill.offsetHeight || 44, r = [p.x - w / 2, p.y - h, p.x + w / 2, p.y];
        // The tag passes over the names of streets and businesses (it is gone again in a moment), but it never stands on a button, a pin or an open panel:
        // the bars at the top and the bottom, the map's own buttons, the pins of the live layer and of the record, a card, a list or a dialog.
        let ok = r[0] >= 6 && r[2] <= W - 6 && r[1] >= 6 && r[3] <= H - 6;
        const blockers = chrome.concat(Array.from(ext.root.querySelectorAll(MOVING)));
        for (let i = 0; ok && i < blockers.length; i++) { const b = blockers[i].getBoundingClientRect(); if (b.width > 0 && b.height > 0 && hit(r, [b.left - 6, b.top - 6, b.right + 6, b.bottom + 6])) ok = false; }
        if (ok) { pill.style.transform = 'translate(' + r[0].toFixed(1) + 'px,' + r[1].toFixed(1) + 'px)'; shown = true; pillRect = r; }
      }
    }
    pill.hidden = !shown;
    return shown ? [pillRect] : null;
  });

  function openCard() {
    if (!group) return;
    const s = cfg.sponsor, street = cfg.streets[0] || 'the town';
    const go = el('button', { class: 'car-btn', type: 'button', text: 'Go to the car' });
    go.addEventListener('click', () => { if (pos) ext.flyToData({ x: pos.x, y: pos.y, dist: 330, heading: 0, pitch: 55 }, 1400); });
    sheetOpen = true;
    const mark = s.logo ? el('img', { class: 'car-card-logo', alt: (s.full || s.name) + ' logo', src: new URL(s.logo, import.meta.url).href }) : null;
    if (mark) mark.addEventListener('error', () => { mark.hidden = true; });
    ext.openSheet([
      el('p', { class: 'hub-eyebrow', text: 'Sponsor car' }),
      el('h2', { class: 'hub-card-title', tabindex: '-1', text: s.full || s.name }),
      mark,
      s.tagline ? el('p', { class: 'car-tagline', text: s.tagline }) : null,
      s.blurb ? el('p', { class: 'car-blurb', text: s.blurb }) : null,
      el('p', { class: 'car-text', text: s.name + ' has the car that drives ' + street + ' on this map. It is an advertising placement, chosen and reviewed by NK15068.' }),
      el('div', { class: 'car-actions' }, go, s.url ? el('a', { class: 'car-btn car-btn-line', href: s.url, target: '_blank', rel: 'noopener noreferrer', text: 'Visit ' + clean.host(s.url) }) : null),
      el('p', { class: 'car-fine', text: 'The name and the logo are the sponsor\'s own, shown with its permission.' })
    ], { label: 'Sponsor car', onClose: () => { sheetOpen = false; if (pill && !pill.hidden) { try { pill.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } } });
  }

  // while another layer has the map (the site's record), the car and its name are not drawn: a sponsor does not drive past a police report
  if (ext.bus && typeof ext.bus.on === 'function') ext.bus.on('map:focus', f => { const q = typeof f === 'string' && f !== ''; if (q === quiet) return; quiet = q; if (quiet && sheetOpen) ext.closeSheet(); ext.invalidate(); });

  // what the layer offers to the other layers and to the tests
  const api = {
    state: () => ({ enabled: !!group, sponsor: Object.assign({}, cfg.sponsor), streets: cfg.streets.slice(), kmh: cfg.kmh, length: route ? route.length : 0, quiet, fps, shown,
      logoLoaded: !!(logoImg && logoImg.naturalWidth > 0), x: pos ? pos.x : null, y: pos ? pos.y : null, s: pos ? pos.s : null, forward: pos ? pos.fwd : null, scale: pos ? pos.k : null, rect: pillRect ? pillRect.slice() : null, inScene: !!(group && group.parent) }),
    open: () => openCard()
  };
  // for the tests, and only on a computer's own address: other settings
  if (ext.localHost) api.setConfig = patch => { cfg = mergeConfig(Object.assign({}, raw || {}, patch && typeof patch === 'object' ? patch : {})); build(); return api.state(); };
  ext.api.car = api;
  build();
}
