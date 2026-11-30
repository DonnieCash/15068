// NK15068 Pulse, part 2: the feeds. Seven adapters read rows in the shape of the item model (model.js makes them safe):
//   json   the events file beside this layer, entered by hand (bundled, no network)
//   site   the news briefs and the calendar of the NK15068 site itself: the SAVED BOARD (site-board.json, beside this file, written by tools/Import-Site15068.ps1.txt). Nothing reads the
//          site's pages in the browser: the owner refreshes the board by running the importer. Every row of this adapter is a board item (never "now", never on the ticker as if live).
//   pets   the lost-and-found board of the site (site-pets.js: its published snapshot; the GitHub issues list only when config.json says "api": true)
//   sheet  a spreadsheet the owner publishes to the web as CSV (Google, docs.google.com), the same columns
//   nws    National Weather Service alerts for one point (api.weather.gov), official open data
//   usgs   the Allegheny River gauge (waterservices.usgs.gov), official open data
//   desk   the owner's Desk: the small back office on the site's OWN address (/desk/v1/events.json). The same rows as the events file, entered from a phone, and the ids of
//          the board rows the owner keeps off the map. Off until config.json says "enabled": true (the Desk must answer on the site first). Its rows are judged like any row a
//          person typed: the model holds back what it would hold back from the events file.
// There is NO adapter for news sites: a story from outside enters only as a row a person adds (or as one of the site's own briefs, which already name their source and link to it).
// The two network adapters (and the sheet) are off until config.json says "enabled": true.
// Every adapter has a time limit, a size limit, a longer wait after each failure, writes its health down, and never throws into the page.
import * as clean from '../lib/clean.js';
import { toLocal } from '../geo.js';
import { LIMITS } from './model.js';
import { readPets } from './site-pets.js';

export const HOSTS = { nws: ['api.weather.gov'], usgs: ['waterservices.usgs.gov'], sheet: ['docs.google.com', '*.googleusercontent.com'] };
const n4 = v => Number(v).toFixed(4);
export const nwsUrl = point => 'https://api.weather.gov/alerts/active?point=' + n4(point[0]) + ',' + n4(point[1]);
export const nwsPage = point => 'https://forecast.weather.gov/MapClick.php?lat=' + n4(point[0]) + '&lon=' + n4(point[1]);   // (the weather service's own page for the point: what the alert links to)
export const usgsUrl = site => 'https://waterservices.usgs.gov/nwis/iv/?format=json&sites=' + site + '&parameterCd=00060,00065&period=PT3H';
export const usgsPage = site => 'https://waterdata.usgs.gov/monitoring-location/' + site + '/';

// ---- parsers: text in, rows out. A parser throws on an answer it cannot read, and the runner writes that down as the feed's health.
export function parseEvents(text) {
  const j = JSON.parse(text);
  const list = Array.isArray(j) ? j : (j && Array.isArray(j.items) ? j.items : null);
  if (!list) throw new Error('no list of items in the events file');
  return { rows: list.slice(0, LIMITS.rows), info: { updated: clean.text(j && j.updated, 40) } };
}
// the saved board of the site (written by tools/Import-Site15068.ps1.txt): rows like the events file, and what the board says about its own age. The file says when it was IMPORTED
// (`imported`, earlier `updated`) and what date the site's own content is "as of" (`content_as_of`: one date, or one for the briefs and one for the calendar; earlier `site_updated` and
// `calendar_as_of`). Every row is read as a board item whatever its fields say (the model puts it under From the site or Coming up, never Now, never on the ticker as if live).
const day = v => clean.text(v, 12);
export function parseBoard(text) {
  const j = JSON.parse(text);
  const list = j && Array.isArray(j.items) ? j.items : null;
  if (!list) throw new Error('no list of items in the board file');
  const ca = j.content_as_of, caObj = ca && typeof ca === 'object' && !Array.isArray(ca) ? ca : {};
  const first = (...vals) => { for (const v of vals) { const s = day(v); if (s) return s; } return ''; };
  return { rows: list.slice(0, LIMITS.rows), info: {
    imported: clean.text(j.imported || j.updated, 40), boardToday: day(j.today), note: clean.text(j.note, 300),
    contentAsOf: typeof ca === 'string' ? day(ca) : '',
    siteUpdated: first(j.site_updated, caObj.briefs, caObj.news, caObj.site), calendarAsOf: first(j.calendar_as_of, caObj.calendar, caObj.events)
  } };
}
// the owner's Desk: the shape of the events file, plus "hide": the ids of rows of the saved board that the map must not show (letters, digits and hyphens only; 500 at most)
const HIDE_ID = /^[a-z0-9][a-z0-9-]{2,119}$/;
export function parseDesk(text) {
  const j = JSON.parse(text);
  const list = j && !Array.isArray(j) && Array.isArray(j.items) ? j.items : null;
  if (!list) throw new Error('no list of items in the answer of the Desk');
  // (an answer that carries no list of hidden rows at all says nothing about them: null, and the reader keeps the list it had. An empty list means "none".)
  const hide = Array.isArray(j.hide) ? [...new Set(j.hide.filter(x => typeof x === 'string' && HIDE_ID.test(x)))].slice(0, 500) : null;
  // (the Desk promises 200 items at most; no more than that is ever read from it)
  return { rows: list.slice(0, 200), info: { updated: clean.text(j.updated, 40), hide } };
}
export function parseSheet(text) {
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('that is a web page, not a published CSV');   // (a sheet that is not published answers with a sign-in page)
  return { rows: clean.parseCsv(text, { maxRows: LIMITS.rows, maxChars: 600000 }), info: {} };
}
// weather service alerts (GeoJSON): only status Actual and message type Alert or Update; our own short words, and a link to the weather service, never its long text
export function parseNws(text, ctx = {}) {
  const j = JSON.parse(text);
  const feats = j && Array.isArray(j.features) ? j.features : null;
  if (!feats) throw new Error('not a list of alerts');
  const point = ctx.point || [40.5698, -79.7648], rows = []; let skipped = 0;
  for (const f of feats.slice(0, 50)) {
    const p = f && f.properties;
    if (!p || p.status !== 'Actual' || (p.messageType !== 'Alert' && p.messageType !== 'Update') || !p.event) { skipped++; continue; }
    rows.push({
      kind: 'weather', id: 'nws:' + clean.text(p.id || (f && f.id) || p.event, 90).slice(-50), title: p.event, summary: p.headline || '',
      time: p.effective || p.sent, until: p.ends || p.expires, status: 'live', verified: 'official', source: 'National Weather Service', source_url: nwsPage(point), precision: 'area',
      extra: { severity: p.severity, certainty: p.certainty, urgency: p.urgency, event: p.event, areaDesc: p.areaDesc, onset: p.onset, ends: p.ends, expires: p.expires, effective: p.effective, sender: p.senderName, feed: 'nws', readAt: ctx.now }
    });
    if (rows.length >= 20) break;
  }
  return { rows, info: { total: feats.length, skipped } };
}
function prettySite(s) {
  const words = clean.text(s, 80).toLowerCase().split(' ');
  return words.map((w, i) => ((i === words.length - 1 && words.length > 1 && /^[a-z]{2}$/.test(w) && words[i - 1].endsWith(',')) ? w.toUpperCase() : (['at', 'near', 'of', 'the', 'and', 'on'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))).join(' ');
}
// river gauge (WaterML as JSON): the latest discharge (00060, cubic feet per second) and gage height (00065, feet) over the last three hours
export function parseUsgs(text, ctx = {}) {
  const j = JSON.parse(text);
  const ts = j && j.value && Array.isArray(j.value.timeSeries) ? j.value.timeSeries : null;
  if (!ts) throw new Error('not a river gauge answer');
  const site = ctx.site || '03049500', got = {}; let src = null;
  for (const s of ts.slice(0, 8)) {
    const vc = s && s.variable && Array.isArray(s.variable.variableCode) && s.variable.variableCode[0];
    const key = vc && vc.value === '00060' ? 'flow' : vc && vc.value === '00065' ? 'gage' : null;
    if (!key) continue;
    const nodata = Number(s.variable.noDataValue);
    const raw = s.values && s.values[0] && Array.isArray(s.values[0].value) ? s.values[0].value.slice(-60) : [];
    const good = raw.map(v => ({ v: Number(v && v.value), t: clean.time(v && v.dateTime) })).filter(p => isFinite(p.v) && isFinite(p.t) && p.v !== nodata && p.v > -999990);
    if (!good.length) continue;
    got[key] = { first: good[0], last: good[good.length - 1] }; if (!src) src = s.sourceInfo;
  }
  if (!got.flow && !got.gage) return { rows: [], info: { note: 'the gauge gave no readings' } };
  const lastT = Math.max(got.flow ? got.flow.last.t : 0, got.gage ? got.gage.last.t : 0);
  let trend = '', changePct = NaN, changeFt = NaN, since = NaN;
  if (got.flow && got.flow.last.t - got.flow.first.t >= 3600000 && got.flow.first.v > 0) { changePct = (got.flow.last.v - got.flow.first.v) / got.flow.first.v * 100; since = got.flow.first.t; trend = changePct > 2 ? 'rising' : changePct < -2 ? 'falling' : 'steady'; }
  if (got.gage && got.gage.last.t - got.gage.first.t >= 3600000) { changeFt = got.gage.last.v - got.gage.first.v; if (!trend) { since = got.gage.first.t; trend = changeFt > 0.2 ? 'rising' : changeFt < -0.2 ? 'falling' : 'steady'; } }
  const name = prettySite(src && src.siteName ? src.siteName : 'Allegheny River at Natrona, PA');
  const loc = src && src.geoLocation && src.geoLocation.geogLocation, lat = loc ? Number(loc.latitude) : NaN, lon = loc ? Number(loc.longitude) : NaN;
  let gx = NaN, gy = NaN, inMap = false;
  if (isFinite(lat) && isFinite(lon)) { const q = toLocal(lon, lat); gx = q.x; gy = q.y; const e = ctx.extent; inMap = !e || (gx >= e.x0 && gx <= e.x1 && gy >= e.y0 && gy <= e.y1); }
  const high = !!(ctx.high && ((ctx.high.cfs != null && got.flow && got.flow.last.v >= ctx.high.cfs) || (ctx.high.ft != null && got.gage && got.gage.last.v >= ctx.high.ft)));
  const fmt = v => Math.round(v).toLocaleString('en-US');
  const bits = []; if (got.flow) bits.push(fmt(got.flow.last.v) + ' cfs'); if (got.gage) bits.push(got.gage.last.v.toFixed(1) + ' ft');
  const row = {
    kind: 'river', id: 'usgs:' + site, title: name + ': ' + bits.join(', '), summary: 'Latest reading from the USGS gauge' + (trend && isFinite(since) ? ', ' + trend + ' over about ' + Math.max(1, Math.round((lastT - since) / 3600000)) + ' hours.' : '.'),
    time: lastT, status: 'live', verified: 'official', source: 'USGS', source_url: usgsPage(site), precision: 'exact',
    extra: { site, siteName: name, flowCfs: got.flow ? got.flow.last.v : undefined, gageFt: got.gage ? got.gage.last.v : undefined, changePct, changeFt, trend, since, high, gx, gy, outsideMap: !inMap, distKm: isFinite(gx) ? Math.hypot(gx, gy) / 1000 : undefined, flowAt: got.flow ? got.flow.last.t : undefined, gageAt: got.gage ? got.gage.last.t : undefined, feed: 'usgs', readAt: ctx.now, page: usgsPage(site) }
  };
  if (inMap && isFinite(gx)) { row.x = gx; row.y = gy; }
  return { rows: [row], info: { site, inMap, trend } };
}

// ---- the runner. o: { cfg (the "feeds" part of config.json), base (the address events.json is beside), now() (the shared clock), fetchText, onChange(id), extent, timeoutMs }
export function makeFeeds(o) {
  const cfg = o.cfg || {}, now = o.now || (() => Date.now()), fetchText = o.fetchText || clean.fetchText, onChange = o.onChange || (() => {}), timeoutMs = o.timeoutMs || 8000;
  const adapters = [];
  const sec = (v, d) => { const n = clean.num(v, 30, 86400, d); return n; };
  function add(def) {
    const a = Object.assign({ rows: [], info: {}, failures: 0, timer: 0, p: null, nextAt: 0 }, def);
    a.health = { state: a.enabled ? 'idle' : 'off', lastRead: null, lastAttempt: null, error: '', count: 0 };
    adapters.push(a); return a;
  }
  const point = Array.isArray(cfg.nws && cfg.nws.point) && cfg.nws.point.length === 2 && isFinite(cfg.nws.point[0]) && isFinite(cfg.nws.point[1]) ? [Number(cfg.nws.point[0]), Number(cfg.nws.point[1])] : [40.5698, -79.7648];
  const site = cfg.usgs && /^\d{8,15}$/.test(String(cfg.usgs.site)) ? String(cfg.usgs.site) : '03049500';
  const hi = cfg.usgs && cfg.usgs.high ? { cfs: clean.num(cfg.usgs.high.cfs, 0, 1e7, null), ft: clean.num(cfg.usgs.high.ft, 0, 500, null) } : { cfs: null, ft: null };
  const sheetUrl = cfg.sheet ? clean.url(cfg.sheet.url || '', { max: 400 }) : '';
  const sheetOk = sheetUrl && HOSTS.sheet.some(h => { const u = new URL(sheetUrl).hostname; return u === h || (h.startsWith('*.') && u.endsWith(h.slice(1))); });
  const siteCfg = cfg.site || {}, petsCfg = cfg.pets || {}, txt = e => clean.text(e && e.message ? e.message : String(e), 80);
  const petsBoard = typeof petsCfg.boardUrl === 'string' ? petsCfg.boardUrl.trim() : '';   // ("" = no snapshot address yet: the public build sets it, because a missing file would log an error on every visit)
  // the Desk is read at this site's own address only: the address in the settings must lead there, end in .json and carry no query
  const deskCfg = cfg.desk || {};
  let deskUrl = '';
  try { const u = new URL(typeof deskCfg.url === 'string' && deskCfg.url ? deskCfg.url : '/desk/v1/events.json', o.base); if (u.origin === new URL(o.base).origin && /\.json$/.test(u.pathname) && !u.search && !u.username) deskUrl = u.origin + u.pathname; }
  catch (e) { /* not an address: the feed stays off */ }

  // rows of the saved board the owner keeps off the map: the ids in config.json (feeds.site.hide) and the ids the Desk gives: a brief that is out of date, or an event whose
  // date is not confirmed. The board file itself is left as the importer wrote it; the list is applied again whenever the Desk answers, so a row hidden there goes within a minute.
  const cfgHide = Array.isArray(siteCfg.hide) ? siteCfg.hide.filter(x => typeof x === 'string') : [];
  const deskHide = () => { const d = adapters.find(x => x.id === 'desk'); return d && d.enabled && d.info && Array.isArray(d.info.hide) ? d.info.hide : []; };
  function visibleBoard(rows) { const hide = new Set(cfgHide.concat(deskHide())); return hide.size ? rows.filter(r => !(r && hide.has(r.id))) : rows; }
  function reapplyHide() { const s = adapters.find(x => x.id === 'site'); if (s && s.all) { s.rows = visibleBoard(s.all); s.health = Object.assign({}, s.health, { count: s.rows.length }); } }
  // the site's briefs and calendar: the saved board beside this layer, nothing else. It never throws; a board that does not come is "not reachable".
  async function readSite(a) {
    const board = typeof siteCfg.board === 'string' && siteCfg.board ? siteCfg.board : 'site-board.json';
    try {
      const b = parseBoard(await fetchText(new URL(board, o.base).href, { timeoutMs: a.timeoutMs || timeoutMs, allow: [], maxBytes: 400000, accept: 'application/json' }));
      a.all = b.rows;
      return { rows: visibleBoard(b.rows), info: b.info };
    } catch (e) { throw new Error('not reachable (' + txt(e) + ')'); }
  }
  // the lost-and-found board: the reader never throws and says in its notes which source answered. The GitHub list is asked only when config.json says "api": true.
  async function readPetsFeed(a) {
    const s = v => (typeof v === 'string' ? v : undefined);
    const items = await readPets({ boardUrl: petsBoard, streetsUrl: s(petsCfg.streetsUrl), placesUrl: s(petsCfg.placesUrl), listingBase: s(petsCfg.listingBase), api: petsCfg.api === true, now: () => now(), timeoutMs: a.timeoutMs || timeoutMs });
    const meta = items.meta || {};
    if (meta.source === 'none') throw new Error('not reachable' + (petsCfg.api === true ? '' : ' (the GitHub list is off)') + (meta.note ? ': ' + clean.text(meta.note, 60) : ''));
    return { rows: items.slice(), info: { source: meta.source, fetched: meta.fetched, read: meta.read, kept: meta.kept, placed: meta.placed, stale: !!meta.stale, api: petsCfg.api === true } };
  }

  add({ id: 'json', label: 'Entered by hand (events file)', network: false, enabled: !(cfg.json && cfg.json.enabled === false), every: sec(cfg.json && cfg.json.everySeconds, 120), url: () => new URL('events.json', o.base).href, allow: [], maxBytes: 600000, accept: 'application/json', parse: parseEvents });
  add({ id: 'sheet', label: 'Published sheet (entered by hand)', network: true, enabled: !!(cfg.sheet && cfg.sheet.enabled === true && sheetOk), every: sec(cfg.sheet && cfg.sheet.everySeconds, 120), url: () => sheetUrl, allow: HOSTS.sheet, maxBytes: 600000, accept: 'text/csv,text/plain,*/*', parse: parseSheet });
  add({ id: 'nws', label: 'National Weather Service', network: true, enabled: !!(cfg.nws && cfg.nws.enabled === true), every: sec(cfg.nws && cfg.nws.everySeconds, 300), url: () => nwsUrl(point), allow: HOSTS.nws, maxBytes: 300000, accept: 'application/geo+json,application/json', parse: t => parseNws(t, { point, now: now() }) });
  add({ id: 'usgs', label: 'USGS river gauge', network: true, enabled: !!(cfg.usgs && cfg.usgs.enabled === true), every: sec(cfg.usgs && cfg.usgs.everySeconds, 600), url: () => usgsUrl(site), allow: HOSTS.usgs, maxBytes: 300000, accept: 'application/json', parse: t => parseUsgs(t, { site, extent: o.extent, high: hi, now: now() }) });
  // (the site's own two: files of the owner's own site, same origin, so they are not "network feeds" for the status dot, which stays amber until the weather or river feed answers.
  // The pets feed has a source only when a board address is set or the GitHub list is on: with neither it is "configured" but not connected, and the sheet says so)
  add({ id: 'site', label: 'NK15068 news and calendar', network: false, enabled: !!(siteCfg.enabled === true), every: sec(siteCfg.everySeconds, 900), read: readSite });
  add({ id: 'pets', label: 'NK15068 lost and found pets', network: false, enabled: !!(petsCfg.enabled === true && (petsBoard || petsCfg.api === true)), configured: petsCfg.enabled === true, every: sec(petsCfg.everySeconds, 300), api: petsCfg.api === true, read: readPetsFeed });
  // (the Desk: this site's own address again, so not a "network feed" for the status dot either; what it holds is entered by hand, and the sheet counts it with the events file)
  add({ id: 'desk', label: 'NK15068 Desk (entered by hand)', network: false, enabled: !!(deskCfg.enabled === true && deskUrl), every: sec(deskCfg.everySeconds, 60), url: () => deskUrl, allow: [], maxBytes: 600000, accept: 'application/json', parse: parseDesk });

  async function go(a) {
    a.health.lastAttempt = now();
    try {
      let out;
      if (a.read) out = await a.read(a);
      else out = a.parse(await fetchText(a.url(), { timeoutMs: a.timeoutMs || timeoutMs, allow: a.allow, maxBytes: a.maxBytes, accept: a.accept }));
      const was = a.info;
      a.rows = out.rows; a.info = out.info || {}; a.failures = 0;
      a.health = { state: 'ok', lastRead: now(), lastAttempt: now(), error: '', count: out.rows.length };
      if (a.id === 'desk') { if (a.info.hide === null) a.info.hide = was && Array.isArray(was.hide) ? was.hide : []; reapplyHide(); }
    } catch (e) {
      // the rows read earlier stay (an alert and a reading each carry their own end), the state says what went wrong, and the next try waits longer each time
      a.failures++; a.health = Object.assign({}, a.health, { state: 'error', error: clean.text(e && e.message ? e.message : String(e), 120), lastAttempt: now() });
    }
    try { onChange(a.id); } catch (e) { console.warn('[pulse] a listener failed after a feed read', e); }
    schedule(a);
  }
  function run(a) { if (!a.enabled) return Promise.resolve(); if (!a.p) a.p = go(a).finally(() => { a.p = null; }); return a.p; }
  function schedule(a) {
    clearTimeout(a.timer); if (!a.enabled || o.paused) return;
    const wait = Math.min(1800000, a.every * 1000 * Math.min(8, Math.pow(2, a.failures)));
    a.nextAt = Date.now() + wait; a.timer = setTimeout(() => { if (typeof document !== 'undefined' && document.hidden) return; run(a); }, wait);   // (a tab in the background waits: it reads again when the visitor is back)
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) for (const a of adapters) if (a.enabled && !a.p && a.nextAt && a.nextAt <= Date.now()) run(a); });
  return {
    adapters,
    start() {
      const d = adapters.find(x => x.id === 'desk'), s = adapters.find(x => x.id === 'site');
      for (const a of adapters) if (a.enabled && a !== s) run(a);
      // (the board waits for the Desk's first answer, 2.5 seconds at most: a row the owner hid there does not flash up before the list of hidden rows has arrived)
      if (s && s.enabled) { if (d && d.enabled) Promise.race([d.p || Promise.resolve(), new Promise(r => setTimeout(r, 2500))]).then(() => run(s)); else run(s); }
    },
    reload() { return Promise.all(adapters.filter(a => a.enabled).map(a => { a.failures = 0; return run(a); })); },
    // for the tests (the layer offers it on a computer's own address only): switch one adapter off (its rows go) or on again (it reads at once)
    setEnabled(id, on) {
      const a = adapters.find(x => x.id === id); if (!a) return Promise.resolve();
      clearTimeout(a.timer); a.failures = 0;
      if (!on) { a.enabled = false; a.rows = []; a.info = {}; a.all = null; a.health = { state: 'off', lastRead: null, lastAttempt: null, error: '', count: 0 }; if (id === 'desk') reapplyHide(); return Promise.resolve(); }
      if (id === 'desk' && !deskUrl) return Promise.resolve();   // (no address of this site to read: it cannot be switched on)
      a.enabled = true; a.health = { state: 'idle', lastRead: null, lastAttempt: null, error: '', count: 0 }; return run(a);
    },
    stop() { for (const a of adapters) clearTimeout(a.timer); },
    rows(id) { const a = adapters.find(x => x.id === id); return a ? a.rows : []; },
    setHealth(id, patch) { const a = adapters.find(x => x.id === id); if (a) a.health = Object.assign({}, a.health, patch); },
    list() { return adapters.map(a => ({ name: a.id, label: a.label, network: a.network, enabled: a.enabled, configured: a.configured === undefined ? a.enabled : a.configured, health: a.health.state, lastRead: a.health.lastRead, error: a.health.error, count: a.health.count, failures: a.failures, info: a.info, api: a.api === true })); },
    byId: id => adapters.find(x => x.id === id)
  };
}
