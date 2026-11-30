// NK15068 Pulse: the live layer of the map. News, scores, incidents, weather and the river, as a ticker under the top bar, a list, pins and rings, and one card for each item.
// Pre-alpha, and it says so. Weather and the river come from official open feeds (off until config.json says so); stories, scores and incidents are added by hand, and an
// incident is shown only when it is official or confirmed, and only as an AREA. No news site is ever read by the page. See README.md in this folder (for the owner).
// It also puts the NK15068 site's own news briefs, calendar and lost-pets board on the map by place, as a news board: every one of them shows the date words the site gives it, and none is
// ever called live (the ticker carries only what is current; the site's briefs have their own group in the list and, when nothing is current, their own lines on the ticker).
// This file wires the parts together: model.js (the item and its rules), feeds.js (where rows come from), ticker.js, ui.js (the sheet), layer.js (pins and rings).
import * as clean from '../lib/clean.js';
import { WORDS, LIMITS, normaliseRows, mergeItems, evaluate, tickerList, siteLines, makeStreets, placeItem, clock } from './model.js';
import { makeFeeds } from './feeds.js';
import { makeTicker } from './ticker.js';
import { makeUi } from './ui.js';
import { makeLayer } from './layer.js';

const DEFAULTS = {
  feeds: {
    json: { enabled: true },
    site: { enabled: true, board: 'site-board.json', everySeconds: 900 },
    pets: { enabled: true, api: false, boardUrl: '', streetsUrl: '../../data/streets.json', placesUrl: '../../data/places.json', listingBase: '../../lost-pets/', everySeconds: 300 },
    sheet: { enabled: false, url: '' }, nws: { enabled: false, point: [40.5698, -79.7648], everySeconds: 300 }, usgs: { enabled: false, site: '03049500', everySeconds: 600 },
    desk: { enabled: false, url: '/desk/v1/events.json', everySeconds: 60 }
  },
  demo: false, preview: 'Pre-alpha'
};
const mergeCfg = (a, b) => { const o = Object.assign({}, a); if (!b || typeof b !== 'object') return o; for (const k of Object.keys(b)) o[k] = (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && b[k] && typeof b[k] === 'object') ? mergeCfg(a[k], b[k]) : b[k]; return o; };

export async function init(ext) {
  const here = import.meta.url, p = ext.params, local = ext.localHost;
  ext.loadCss(new URL('./pulse.css', here).href);
  let cfg = DEFAULTS;
  try { const r = await fetch(new URL('config.json', here), { cache: 'no-store' }); if (r.ok) cfg = mergeCfg(DEFAULTS, await r.json()); }
  catch (e) { console.warn('[pulse] config.json could not be read: the built-in settings are used, and the network feeds stay off', e); }
  const site = await ext.site(), tz = clean.text(site && site.timezone, 40) || 'America/New_York';
  // on a computer's own address a test may switch feeds on or off and point the sheet somewhere (a visitor's address cannot: see "local" below)
  if (local && p.get('feeds') != null) { const want = p.get('feeds').split(',').map(s => s.trim()); for (const k of ['json', 'site', 'pets', 'sheet', 'nws', 'usgs', 'desk']) cfg.feeds[k] = Object.assign({}, cfg.feeds[k], { enabled: want.includes(k) }); }
  if (local && p.get('sheet')) cfg.feeds.sheet = Object.assign({}, cfg.feeds.sheet, { url: p.get('sheet') });
  // (a test may also give the pets board an address, put the pets' listing links on a real address, and turn the GitHub fallback of the pets on: a visitor's address cannot)
  if (local && p.get('petsboard')) cfg.feeds.pets = Object.assign({}, cfg.feeds.pets, { boardUrl: p.get('petsboard') });
  if (local && p.get('petslisting')) cfg.feeds.pets = Object.assign({}, cfg.feeds.pets, { listingBase: p.get('petslisting') });
  if (local && p.get('petsapi') === 'on') cfg.feeds.pets = Object.assign({}, cfg.feeds.pets, { api: true });
  const rotateMs = local && Number(p.get('rotate')) >= 500 ? Number(p.get('rotate')) : 7000;

  // ---- demo mode: only with ?demo=pulse, and only when demo/demo.json is there. It REPLACES every feed (nothing real is mixed with simulated items), and it is loud.
  let demoRaw = null;
  if (p.get('demo') === 'pulse' && cfg.demo !== false) {
    try { const r = await fetch(new URL('demo/demo.json', here), { cache: 'no-store' }); if (r.ok) { const j = await r.json(); demoRaw = Array.isArray(j && j.items) ? j.items.filter(x => x && x.demo === true) : null; } }
    catch (e) { console.info('[pulse] no demo file here, so demo mode stays off'); }
  }
  const demo = !!(demoRaw && demoRaw.length);
  const demoRows = now => demoRaw.map(r => { const row = Object.assign({}, r); const ago = Number(r.minutesAgo) || 0, until = Number(r.untilMinutes); delete row.minutesAgo; delete row.untilMinutes; row.time = now - ago * 60000; if (isFinite(until)) row.until = now + until * 60000; return row; });

  // ---- state
  let items = [], manual = null, streets = null; const droppedBy = {};
  const feeds = makeFeeds({ cfg: cfg.feeds, base: here, now: () => ext.now(), extent: ext.world.extent, paused: demo, timeoutMs: local && Number(p.get('timeout')) > 0 ? Number(p.get('timeout')) : 8000, onChange: () => { rebuild(); } });
  const feedList = () => (demo ? feeds.list().map(f => Object.assign({}, f, { enabled: false, health: 'off' })) : feeds.list());
  const places = () => ext.api.places || null;
  const worldStreets = () => streets || (streets = makeStreets(ext.world.roadList));
  const statements = () => {
    const a = feeds.byId('nws'), now = ext.now();
    return { weather: !demo && !manual && a && a.enabled && a.health.state === 'ok' && a.rows.length === 0 && now - a.health.lastRead < 15 * 60000 ? 'No active weather alerts for New Kensington, National Weather Service, ' + clock(a.health.lastRead, tz) : '' };
  };

  // ---- the parts
  const ui = makeUi(ext, {
    items: () => items, feeds: feedList, statements, now: () => ext.now(), tz, site: site || {}, demo, preview: clean.text(cfg.preview, 24) || 'Pre-alpha',
    onSelect: id => layer.setSelected(id),
    flyTo: it => {
      // the sheet covers the lower part of a phone screen (the part above is left) and the right 380 px of a computer screen: the item is put in the middle of what is left, north up.
      // (metres per pixel at the middle of the picture, then the camera's aim is moved that many pixels the other way)
      const { W, H } = ext.size(), dist = it.kind === 'incident' ? 650 : 480, pitch = 55, half = (W / H < 0.8 ? 25 : 21) * Math.PI / 180, mpp = 2 * dist * Math.tan(half) / H;
      let x = it.px, y = it.py;
      if (W < 820) y -= H * 0.3 * mpp / Math.sin(pitch * Math.PI / 180); else x += 190 * mpp;
      ext.flyToData({ x, y, dist, heading: 0, pitch }, 1700);
    },
    getLiveButton: () => ticker.liveBtn
  });
  const ticker = makeTicker(ext, { onOpen: id => { if (id) ui.openItem(id, { fly: true }); else ui.openList(); }, onLive: () => ui.toggle(), now: () => ext.now(), tz, rotateMs, demo });
  const layer = makeLayer(ext, { onSelect: id => ui.openItem(id, { fly: true }), onCluster: c => ui.openSpot(c), extraRects: () => (ticker.rect()[2] > ticker.rect()[0] ? [ticker.rect()] : []) });
  ext.onFrame((cam, W, H, now, taken) => layer.frame(cam, W, H, now, taken));
  ext.onTap(info => { if (!info.hit) return false; const id = layer.hitRing(info.hit.x, info.hit.y); if (!id) return false; ui.openItem(id, { fly: false }); return true; });

  // ---- from rows to what the visitor sees
  function placeAll() {
    const pl = places(), ctx = { geocode: pl && typeof pl.geocode === 'function' ? t => pl.geocode(t) : null, describe: pl && typeof pl.describe === 'function' ? (x, y) => pl.describe(x, y) : null, streets: worldStreets(), extent: ext.world.extent, edge: 500 };
    for (const it of items) placeItem(it, ctx);
  }
  const evaluateAll = now => { for (const it of items) evaluate(it, now, { demo, tz }); };
  function dotState(now) { return feeds.adapters.some(a => !demo && a.network && a.enabled && a.health.state === 'ok' && a.health.lastRead != null && now - a.health.lastRead < 600000) ? 'green' : 'amber'; }
  function emptyText(now) {
    const st = statements().weather;
    if (items.some(x => x.visible && x.group === 'earlier')) return 'Earlier items are in the list. Tap to open Live.';
    if (items.some(x => x.visible)) return 'Nothing is current. What is on file is in the list. Tap to open Live.';
    if (st) return st;
    const on = feedList().filter(f => f.network && f.enabled && f.health === 'ok');
    if (on.length) return 'Connected: ' + on.map(f => f.label).join(', ') + '. Tap for details.';
    return WORDS.noFeeds;
  }
  function publish() {
    const now = ext.now(), current = tickerList(items, now), board = current.length ? [] : siteLines(items);
    ticker.setList(current.length ? current : board, emptyText(now), { site: !current.length && board.length > 0 }); ticker.setDot(dotState(now));
    layer.setItems(items); ui.refresh();   // (the layer asks for a new picture itself, and only when a pin or a ring changed)
  }
  function rebuild() {
    const now = ext.now(), lists = [];
    // (the Desk may bring at most 140 items, whatever it answers, so the board, the pets and the feeds always keep room; the ones that can be shown at this hour
    // come first, so a pile of rows dated far ahead cannot push out what is happening now)
    const canShow = it => !(now >= it.gone || it.time - now > LIMITS.eventAhead);
    const deskCut = list => list.filter(canShow).concat(list.filter(it => !canShow(it))).slice(0, 140);
    if (manual) { const r = normaliseRows(manual, { now, tz, feed: 'manual' }); droppedBy.manual = r.dropped; lists.push(r.items); }
    else if (demo) lists.push(normaliseRows(demoRows(now), { now, tz, demo: true, trusted: true, feed: 'demo' }).items);
    else for (const a of feeds.adapters) { if (!a.enabled) continue; const r = normaliseRows(a.rows, { now, tz, feed: a.id, trusted: a.id === 'nws' || a.id === 'usgs', site: a.id === 'site' || a.id === 'pets' }); lists.push(a.id === 'desk' ? deskCut(r.items) : r.items); droppedBy[a.id] = r.dropped; }
    items = mergeItems(lists, now).items;
    placeAll(); evaluateAll(now); publish();
  }
  function sync() { if (demo) { rebuild(); return; } evaluateAll(ext.now()); publish(); }   // (the clock moved: ages, hand-overs from now to earlier to gone)
  setInterval(() => { if (!document.hidden) sync(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  ext.bus.on('sponsor', v => ticker.setSponsor(v));
  ext.bus.on('sponsor:offer', v => ticker.setOffer(v));
  ext.bus.on('places:ready', () => rebuild());   // (the names service is ready: items that were "not placed" for want of it are tried again)

  // ---- what the layer offers to the other layers and to the tests
  const copy = it => Object.assign({}, it, { extra: Object.assign({}, it.extra) });
  ext.api.pulse = {
    items() { sync(); return items.map(copy); },
    open(id) { return ui.openItem(String(id)); },
    openList() { ui.openList({ force: true }); },
    feeds: () => feedList().map(f => Object.assign({}, f)),
    reload() { return feeds.reload().then(() => { rebuild(); return feedList(); }); },
    refresh: sync,
    // another layer adds a section among the chips of the list: { key, label, open() } (the record of the site does); see ui.js
    addSection: s => ui.addSection(s), sections: () => ui.sections(),
    // the rest is for the tests, and works only on a computer's own address
    setItems(list) { if (!local) return false; manual = Array.isArray(list) ? list : null; rebuild(); return true; },
    setFeedHealth(name, health) { if (!local) return false; feeds.setHealth(String(name), health || {}); publish(); return true; },
    async setFeedEnabled(name, on) { if (!local) return false; await feeds.setEnabled(String(name), !!on); rebuild(); return true; },
    tickerShow(id) { if (!local) return false; ticker.show(String(id)); return true; },
    state: () => ({ demo, tz, rotateMs, dropped: droppedBy, count: items.length, visible: items.filter(x => x.visible).length, streets: worldStreets().count, config: cfg }),
    ticker: () => ticker.state(), pins: () => layer.pins(), rings: () => layer.ringInfo(), ringMesh: () => layer.ringMesh(), ui: () => ui.state(), setFilter: k => ui.setFilter(k), words: WORDS, streets: () => worldStreets()
  };

  if (!demo) feeds.start();   // (demo mode reads nothing: not even the events file)
  rebuild();
  const h = ext.hash.get('live');
  if (h != null) { if (h && h !== '1') { if (!ui.openItem(h, { fly: false })) ui.openList(); } else ui.openList(); }
}
