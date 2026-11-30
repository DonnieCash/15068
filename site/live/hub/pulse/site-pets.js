// NK15068 Pulse add-on: the lost-and-found pets board of nk15068.com, read as Pulse items (kind "pet") for the live layer of the map.
// One export does the work: readPets({ api, boardUrl, streetsUrl, placesUrl, listingBase, now, issuesUrl }) -> Promise of an array of items (spec 6.1, newest first, at most 60).
// It never throws and never writes anywhere. It does not import any other file of the Pulse layer (only lib/clean.js and geo.js, which every layer shares).
//
// Where the listings come from, in this order:
//   1. the snapshot the site's deploy writes (data/pets-board.json, same origin as the map; trusted while it is at most 26 hours old; boardUrl: '' skips it);
//   2. only when option api is true AND the snapshot is missing, unreadable or too old: the public GitHub issues API of the site's repository (read only, no key, cached 5 minutes
//      in sessionStorage as FINISHED ITEMS, and given up for the rest of the visit at the first answer 403 or 429, because the allowance of 60 requests an hour is then used up).
//      The default of api is FALSE: the GitHub list is never asked unless the owner switches it on;
//   3. a snapshot between 26 and 48 hours old is used when the API is off or fails, and every item then says stale: true and as_of (the time of the snapshot);
//   4. otherwise nothing: an empty list. An empty board says nothing else (never "all clear", never "no lost pets").
//
// What can reach the map, and what cannot (the site's own tests forbid house numbers; these rules are stricter, because the map is public and searchable):
//   * Text never travels. The title is built from the listing's status, its animal and the OFFICIAL names of the streets the listing names (matched against the
//     site's streets.json) or the name of a landmark of a kind a neighbour would name (a school, a park, a church, a supermarket: see isLandmark), and the summary is built
//     only from a fixed vocabulary of describing words (colours, size, coat, breed, collar and tags). A name, a phone number, an e-mail address, a link, a house number or
//     anything else typed into a free-text field has no way through, because nothing typed is copied.
//   * The summary never says the opposite of what was typed: there is no temper word at all (a neighbour's "not friendly, will bite" cannot become "friendly"), gear is named only
//     when the whole description holds no negation or loss word, and a word that follows "named" or "called" is a name, never a colour.
//   * The pet's name, the "how to reach you" line and every photo are never read into an item and no image address is ever requested.
//   * The place is a block, never a house: the site's own pin (an intersection, or the middle of a named street), or the same worked out here from streets.json
//     and the site's road lines, rounded to 10 m. A street that runs through more than one town or is longer than 1,500 m is pinned at the point of its road lines nearest
//     the middle of the listing's own town and says precision "area", or has no pin. A listing whose street the site does not know is listed with no pin, not put in a wrong place.
//   * A closed, resolved or reunited listing, a pull request, a free-form issue that was not made with the form, and a listing older than 30 days are left out.
import * as clean from '../lib/clean.js';
import { toLocal } from '../geo.js';

export const KIND = 'pet';
export const SOURCE = 'NK15068 lost and found board';
const TOWNS = ['New Kensington', 'Arnold', 'Lower Burrell'];
const SITE_HOSTS = ['nk15068.com', 'www.nk15068.com'];   // (a map served from another host reads the site's data from here; same-origin addresses need no list)
const API_HOST = 'api.github.com';
const TZ = 'America/New_York';
const DEF = {
  boardUrl: '../../data/pets-board.json',
  streetsUrl: '../../data/streets.json',
  placesUrl: '../../data/places.json',
  metaUrl: '../../data/meta.json',
  roadsUrl: '../../data/roads.json',
  listingBase: 'https://nk15068.com/lost-pets/',
  issuesUrl: 'https://api.github.com/repos/DonnieCash/15068/issues'
};
const H = 3600000, DAY = 86400000;
const LIM = { items: 60, ageDays: 30, freshH: 26, staleH: 48, cacheMs: 5 * 60000, snapMs: 6000, apiMs: 8000, dataMs: 6000, totalMs: 40000, skewMs: 5 * 60000, apiBytes: 8000000, bodyChars: 65536, backDays: 30, longStreetM: 1500, townReachM: 2500 };
const CACHE_KEY = 'nk15068:site-pets:items:v2', OLD_CACHE_KEY = 'nk15068:site-pets:issues:v1', STOP_KEY = 'nk15068:site-pets:stopped:v1';
const FORM_MARK = '### Lost, found or spotted?';
const BAD_LABELS = ['resolved', 'reunited', 'closed', 'duplicate', 'invalid', 'spam', 'wontfix'];
const VERB = { lost: 'Lost', found: 'Found', spotted: 'Spotted' };
const STATUSES = ['lost', 'found', 'spotted'], ANIMALS = ['dog', 'cat', 'other'];
const NOTE = {
  corner: 'Placed at the corner of the two streets named (a block, not an exact spot).',
  stretch: 'Placed on the stretch between the two cross streets named (a block, not an exact spot).',
  street: 'No cross street was given: the pin is the middle of the street.',
  area: 'The street runs through more than one town or is very long: the pin is the point of it nearest the middle of the town, not an exact spot.',
  place: 'Placed near a named place (a block, not an exact spot).',
  none: 'Location not placed.'
};
const PLACE_KINDS = Object.keys(NOTE);

// ---- small helpers ----------------------------------------------------------------------------------------------------------------------------
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const brief = e => String((e && e.message) || e || 'error').slice(0, 90);
function nowOf(v) {
  let n = NaN;
  if (typeof v === 'function') { try { n = Number(v()); } catch (e) { n = NaN; /* a clock that throws: the real time is used instead */ } }
  else if (typeof v === 'number') n = v;
  return isFinite(n) && n > 0 ? n : Date.now();
}
// a promise that gives up after ms even when the thing it waits for ignores its abort signal (a stalled network must never hold the page)
function deadline(p, ms, what) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(what + ': no answer in ' + Math.round(ms / 100) / 10 + ' s')), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}
function getJson(url, allow, ms, maxBytes) { return deadline(clean.fetchJson(url, { allow, timeoutMs: ms, maxBytes }), ms + 1500, 'fetch'); }
function listingBaseOf(v) {
  let b = typeof v === 'string' && v.trim() ? v.trim() : DEF.listingBase;
  try { b = new URL(b, typeof document !== 'undefined' ? document.baseURI : 'https://nk15068.com/').href; } catch (e) { b = DEF.listingBase; /* an unreadable base: the site's own address is used */ }
  return b.endsWith('/') ? b : b + '/';
}
// a data address option: '' (or false, or null) switches that source off on purpose; anything that is not text gives the default
const addr = (v, def) => (v === '' || v === false || v === null ? '' : typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : def);
function apiUrlOf(v) {
  try { const u = new URL(typeof v === 'string' ? v : DEF.issuesUrl); if (u.protocol === 'https:' && u.hostname === API_HOST && !u.username && !u.password) return u.origin + u.pathname.replace(/\/+$/, ''); } catch (e) { /* not an address: the default below */ }
  return DEF.issuesUrl;
}
// the calendar day (yyyy-mm-dd) of a moment in the site's zone; '' when the engine cannot say
function etDay(ms) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); } catch (e) { return ''; /* the stated date is then not used */ } }

// ---- the session: a cache of the finished items and the "stop asking" flag (sessionStorage when the browser allows it, memory when it does not) -----
let memStop = false, memCache = null, last = null;
function store() { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; /* a private window can throw on the accessor: memory is used */ } }
function isStopped() { if (memStop) return true; try { const s = store(); return !!(s && s.getItem(STOP_KEY)); } catch (e) { return false; /* unreadable storage: only the memory flag counts */ } }
function stopApi(why) { memStop = true; try { const s = store(); if (s) s.setItem(STOP_KEY, String(why).slice(0, 20)); } catch (e) { /* the memory flag covers this visit */ } }
// What is cached is the FINISHED items and nothing else: no title, no body, no contact line, nothing a neighbour typed (an earlier version kept the issues themselves; that entry is removed).
function readCache() {
  let c = null;
  try { const s = store(), raw = s ? s.getItem(CACHE_KEY) : null; if (raw) c = JSON.parse(raw); } catch (e) { c = null; /* a damaged entry is ignored and will be overwritten */ }
  if (!c) c = memCache;
  const age = c && typeof c.t === 'number' ? Date.now() - c.t : NaN;   // (the network cache runs on the real clock, not on the preview clock)
  if (!(c && Array.isArray(c.items) && age >= -60000 && age < LIM.cacheMs)) return null;
  return { t: c.t, items: c.items.slice(0, LIM.items).map(cleanItem).filter(Boolean) };   // (read again through the same checks: the stored copy is not trusted more than the network)
}
function writeCache(items) {
  const c = { t: Date.now(), items };
  memCache = c;
  try { const s = store(); if (s) { s.removeItem(OLD_CACHE_KEY); s.setItem(CACHE_KEY, JSON.stringify(c)); } } catch (e) { /* storage full or refused: the memory copy still serves this visit */ }
}
export function reset() {   // for the tests: forget the cache, the stop flag and the data files read so far
  memStop = false; memCache = null; last = null; memo.clear();
  try { const s = store(); if (s) { s.removeItem(CACHE_KEY); s.removeItem(OLD_CACHE_KEY); s.removeItem(STOP_KEY); } } catch (e) { /* nothing stored, nothing to forget */ }
}
export function lastRead() { return last; }

// ---- the site's data files (read once per visit; a file that does not come simply leaves out what it would have given) -------------------------------
const memo = new Map();
function loadData(url, ms, maxBytes) {
  if (!memo.has(url)) memo.set(url, getJson(url, SITE_HOSTS, ms, maxBytes).catch(() => { memo.delete(url); return null; /* the next call may try again */ }));
  return memo.get(url);
}

// ---- house numbers never leave this file: standalone numbers and ranges go; ordinals (9th) and route numbers (Route 56) stay --------------------------
const ROUTE_WORD = /^(?:route|rte|pa|sr|us|i)$/i;
const NUM_TOKEN = /^\(?#?\d{1,6}[a-z]?(?:[-/]\d{1,6}[a-z]?)?[.,;:)]*$/i;
const ORDINAL = /^\d+(?:st|nd|rd|th)[.,;:)]*$/i;
const ZIP_TOKEN = /^15068[.,;:)]*$/;   // (the ZIP code of the whole site is the one number that may stand: "in the 15068 area" names no house)
export function dropNumbers(s) {
  const toks = String(s == null ? '' : s).split(/\s+/).filter(Boolean), out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], prev = i > 0 ? toks[i - 1].replace(/[^a-z]/gi, '') : '';
    if (NUM_TOKEN.test(t) && !ORDINAL.test(t) && !ROUTE_WORD.test(prev)) {
      if (/^block$/i.test(toks[i + 1] || '')) { i += 1; if (/^of$/i.test(toks[i + 1] || '')) i += 1; }   // ("400 block of Fifth Ave": the block number goes with the rest)
      continue;
    }
    out.push(t);
  }
  return out.join(' ');
}
// the last guard on every string an item carries: any digit left over that is not part of an ordinal, a route number or the site's ZIP code is removed
function scrub(s) {
  const toks = String(s || '').split(' '), out = [];
  for (let i = 0; i < toks.length; i++) {
    let t = toks[i];
    const prev = i > 0 ? toks[i - 1].replace(/[^a-z]/gi, '') : '';
    if (/\d/.test(t) && !ORDINAL.test(t) && !ROUTE_WORD.test(prev) && !ZIP_TOKEN.test(t)) t = t.replace(/\d+/g, '');
    if (t) out.push(t);
  }
  return out.join(' ');
}

// ---- street names: the same matching the site uses (nkpages street_key), so "Fifth Ave" finds "5th Avenue" ------------------------------------
const ORD = Object.assign(Object.create(null), { first: '1', second: '2', third: '3', fourth: '4', fifth: '5', sixth: '6', seventh: '7', eighth: '8', ninth: '9', tenth: '10', eleventh: '11', twelfth: '12', thirteenth: '13', fourteenth: '14', fifteenth: '15', sixteenth: '16', seventeenth: '17', eighteenth: '18', nineteenth: '19', twentieth: '20' });
const TYPES = Object.assign(Object.create(null), { street: 'st', st: 'st', avenue: 'ave', ave: 'ave', av: 'ave', road: 'rd', rd: 'rd', drive: 'dr', dr: 'dr', boulevard: 'blvd', blvd: 'blvd', lane: 'ln', ln: 'ln', court: 'ct', ct: 'ct', place: 'pl', pl: 'pl', way: 'way', alley: 'aly', aly: 'aly', terrace: 'ter', ter: 'ter', highway: 'hwy', hwy: 'hwy', pike: 'pike', circle: 'cir', cir: 'cir' });
export function streetKey(name) {
  if (typeof name !== 'string' || !name) return null;
  let t = name.slice(0, 120).toLowerCase().replace(/[.,#']/g, ' ').split(/\s+/).filter(Boolean);
  t = t.map(w => ORD[w] || w.replace(/^(\d+)(st|nd|rd|th)$/, '$1'));
  let type = null;
  while (t.length && TYPES[t[t.length - 1]]) { type = type || TYPES[t[t.length - 1]]; t.pop(); }
  if (t.length > 1 && /^(n|s|e|w|north|south|east|west)$/.test(t[0])) t.shift();
  const core = t.join(' ');
  return core ? { core, type } : null;
}
const ABBR = [[/\bAvenue\b/g, 'Ave'], [/\bStreet\b/g, 'St'], [/\bRoad\b/g, 'Rd'], [/\bDrive\b/g, 'Dr'], [/\bBoulevard\b/g, 'Blvd'], [/\bPlace\b/g, 'Pl'], [/\bCourt\b/g, 'Ct'], [/\bLane\b/g, 'Ln'], [/\bTerrace\b/g, 'Ter'], [/\bHighway\b/g, 'Hwy']];
const abbr = n => ABBR.reduce((s, [re, to]) => s.replace(re, to), String(n || ''));
function indexStreets(list) {
  const idx = new Map();
  if (!Array.isArray(list)) return idx;
  for (const s of list.slice(0, 6000)) {
    if (!s || typeof s.n !== 'string' || !isFinite(s.x) || !isFinite(s.y)) continue;
    const k = streetKey(s.n); if (!k) continue;
    if (!idx.has(k.core)) idx.set(k.core, []);
    idx.get(k.core).push({ n: clean.text(s.n, 60), type: k.type, t: Array.isArray(s.t) ? s.t.filter(x => typeof x === 'string') : [], x: +s.x, y: +s.y, m: isFinite(s.m) ? +s.m : 0 });
  }
  return idx;
}
function matchStreet(part, town, idx) {
  const k = streetKey(part);
  if (!k || !idx) return null;
  const c = (idx.get(k.core) || []).filter(s => !k.type || !s.type || s.type === k.type);   // (a wrong street type is not a match)
  if (!c.length) return null;
  const typed = k.type ? c.filter(s => s.type === k.type) : [], pool = typed.length ? typed : c;   // ("Tarentum Bridge Road" is the road, not the short piece the site lists as just "Tarentum Bridge")
  return pool.find(s => s.t.includes(town)) || pool.slice().sort((a, b) => b.m - a.m)[0];
}
// a street that runs through more than one town, or is long, has a label point (the middle of it) that can lie in another town than the listing's
const isLong = rec => rec.t.length > 1 || rec.m > LIM.longStreetM;
// "Fifth Ave & 9th St", "Fifth Ave at 9th", "Fifth Ave between 9th and 11th": the parts that name streets
const SPLIT = /\s*(?:&|\band\b|\bat\b|\/|@|,|\bnear\b)\s*/i;
export function nearParts(text) {
  const t = String(text || '').trim().slice(0, 120);
  const m = /^(.+?)\s+(?:between|btwn|from)\s+(.+?)\s+(?:and|&|to|-)\s+(.+)$/i.exec(t);
  if (m) return { between: true, parts: [m[1], m[2], m[3]].map(s => s.trim()).filter(Boolean) };
  return { between: false, parts: t.split(SPLIT).map(s => s.trim()).filter(Boolean) };
}

// ---- the site's own frame: x east, y SOUTH, metres, from meta.json's origin. The map's frame is x east, y north (geo.js). ---------------------------
const FRAME_DEFAULT = { lon0: -79.725, lat0: 40.569, kx: 84561.2656358081, ky: 110574, q: 4 };
export function frameOf(m) {
  const o = m && Array.isArray(m.origin) ? m.origin : null;
  const good = o && isFinite(o[0]) && isFinite(o[1]) && o[0] > -80.7 && o[0] < -78.8 && o[1] > 39.5 && o[1] < 41.5 && isFinite(m.kx) && m.kx > 60000 && m.kx < 100000 && isFinite(m.ky) && m.ky > 100000 && m.ky < 120000;
  return good ? { lon0: +o[0], lat0: +o[1], kx: +m.kx, ky: +m.ky, q: m.q > 0 && m.q <= 64 ? +m.q : 4 } : FRAME_DEFAULT;
}
export function siteToHub(x, y, f) {
  const lon = f.lon0 + x / f.kx, lat = f.lat0 - y / f.ky, p = toLocal(lon, lat);
  return { x: p.x, y: p.y };
}
const r10 = v => Math.round(v / 10) * 10;

// ---- the site's road lines (roads.json: delta-coded, in 1/q m), only for finding where two named streets cross, or where a long street comes near a town -
function indexRoads(roads) {
  if (!roads || !Array.isArray(roads.names) || !Array.isArray(roads.r)) return null;
  const keys = roads.names.map(n => streetKey(n)), by = new Map();
  for (const r of roads.r) {
    if (!Array.isArray(r) || r.length < 4 || !Array.isArray(r[3])) continue;
    const k = keys[r[1]];
    if (!k) continue;
    if (!by.has(k.core)) by.set(k.core, []);
    by.get(k.core).push({ type: k.type, c: r[3], pts: null });
  }
  return by;
}
function linePts(l, q) {
  if (!l.pts) {
    const out = []; let x = 0, y = 0;
    for (let i = 0; i + 1 < l.c.length; i += 2) { if (typeof l.c[i] !== 'number' || typeof l.c[i + 1] !== 'number') break; x += l.c[i]; y += l.c[i + 1]; out.push(x / q, y / q); }
    l.pts = out;
  }
  return l.pts;
}
function linesOf(by, rec, q) {
  const k = streetKey(rec.n), all = (k && by.get(k.core)) || [], typed = all.filter(l => !k.type || !l.type || l.type === k.type);
  return (typed.length ? typed : all).map(l => linePts(l, q)).filter(p => p.length >= 2);
}
function cornerOf(by, q, A, B) {   // the place where the two streets come within 80 m of each other (the site's own rule), else null
  const la = linesOf(by, A, q), lb = linesOf(by, B, q);
  let best = null;
  for (const pa of la) for (const pb of lb) for (let i = 0; i < pa.length; i += 2) for (let j = 0; j < pb.length; j += 2) {
    const d = (pa[i] - pb[j]) * (pa[i] - pb[j]) + (pa[i + 1] - pb[j + 1]) * (pa[i + 1] - pb[j + 1]);
    if (!best || d < best.d) best = { d, x: (pa[i] + pb[j]) / 2, y: (pa[i + 1] + pb[j + 1]) / 2 };
  }
  return best && best.d < 6400 ? { x: best.x, y: best.y } : null;
}
// the point of a street's lines nearest to a point c (site frame): { x, y, d } or null
function nearestOnLines(lines, c) {
  let best = null;
  for (const pts of lines) for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], ay = pts[i + 1], dx = pts[i + 2] - ax, dy = pts[i + 3] - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.y - ay) * dy) / L)) : 0, px = ax + t * dx, py = ay + t * dy, d = Math.hypot(c.x - px, c.y - py);
    if (!best || d < best.d) best = { x: px, y: py, d };
  }
  return best;
}
// the middle of a town: the mean position of its places in places.json (the site's own frame). Null when the town has too few places to say.
function townCentre(places, town) {
  if (!Array.isArray(places) || !town) return null;
  let sx = 0, sy = 0, n = 0;
  for (const p of places.slice(0, 4000)) if (p && p.t === town && isFinite(p.x) && isFinite(p.y)) { sx += +p.x; sy += +p.y; n++; }
  return n >= 5 ? { x: sx / n, y: sy / n } : null;
}

// ---- named places (places.json), for "behind the Giant Eagle": only a whole name that appears in the text counts, and only a landmark ---------------
// A neighbour names a school, a park, a church, a fire station or a supermarket. A business of a person (a clinic, an insurance or real estate office, a lawyer), a trade, a
// car dealer, a college, a shop of one maker or one owner is never named on the public map, so the list below is an ALLOW list of the site's own groups and categories
// (places.json: g and c). Nothing about who the owners are has to be known here, and no business name appears in this file.
const PLACE_ANY_GROUP = { faith: true, stay: true };
const PLACE_CATEGORIES = {
  civic: /^(fire department|police department|town hall|central government office|public service and government|post office)$/i,
  learn: /^(elementary school|middle school|high school|public school|private school|preschool|library)$/i,
  play: /^(park|dog park|golf course|playground|sports and recreation venue|amateur sports league|bowling alley)$/i,
  culture: /^(landmark and historical building|cemeteries|museum|castle)$/i,
  shop: /^(grocery store|supermarket|pharmacy|convenience store|discount store|hardware store|home improvement store|building supply store)$/i,
  eat: /^(fast food restaurant|pizza restaurant|restaurant|bar and grill restaurant|american restaurant|italian restaurant|mexican restaurant|chicken wings restaurant|hot dog restaurant|sandwich shop|coffee shop|bakery|donuts|ice cream shop|diner|pub|bar|brewery|winery)$/i
};
const PERSON_PLACE = /,\s*(?:md|do|dds|dmd|dc|od|crnp|pa-?c|np|phd|dpm|pt|esq)\b|^(?:dr|mr|mrs|ms|rev|fr)\.?\s/i;   // (a name with a title or a credential after it is a person, whatever the category)
export function isLandmark(p) {
  if (!p || typeof p.n !== 'string' || PERSON_PLACE.test(p.n.trim())) return false;
  const g = String(p.g || '').toLowerCase();
  if (PLACE_ANY_GROUP[g]) return true;
  const rx = PLACE_CATEGORIES[g];
  return !!rx && rx.test(String(p.c || '').trim());
}
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
function matchPlace(text, town, places) {
  const hay = ' ' + norm(text) + ' ';
  if (!Array.isArray(places) || hay.length < 6) return null;
  let longest = '';
  const hits = [];
  for (const p of places.slice(0, 4000)) {
    if (!p || typeof p.n !== 'string' || !isFinite(p.lat) || !isFinite(p.lon) || !isLandmark(p)) continue;
    const pn = norm(p.n);
    if (pn.length < 6 || hay.indexOf(' ' + pn + ' ') < 0) continue;
    hits.push({ pn, p });
    if (pn.length > longest.length) longest = pn;
  }
  const all = hits.filter(h => h.pn === longest).map(h => h.p), inTown = all.filter(p => p.t === town), same = inTown.length ? inTown : all;   // (the listing's own town decides between two branches of one shop)
  if (!same.length) return null;
  // two places of the same name far apart (two branches of one shop in one town) are not told apart by the text: no guess
  for (const a of same) for (const b of same) if (Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 84000) > 400) return null;
  const best = same.slice().sort((a, b) => (+b.q || 0) - (+a.q || 0))[0];
  return { n: clean.text(best.n, 60), lat: +best.lat, lon: +best.lon };
}

// ---- the summary: only words from a fixed list pass, so nothing typed (a name, a number, a link) can be copied -------------------------------------
// It says LESS rather than something wrong: there is no word for a temper (friendly, shy, scared: a neighbour's "not at all friendly, will bite" has no safe short form), a piece of
// gear (collar, harness, tags, leash, chip) is named only when the WHOLE description has no negation and no loss word, and a word after "named" or "called" is a name.
const set = s => new Set(s.split(' '));
const SIZES = set('tiny small medium large big giant'), AGES = set('puppy kitten young adult senior elderly');
const COLORS = set('black white brown tan gray grey orange yellow golden gold red cream buff fawn chocolate silver blue sable ginger blonde');
const PATTERNS = set('tabby calico tortoiseshell tortie tuxedo merle brindle striped tricolor');   // ("spotted" is also what a person does with a pet: it is read in context below)
const BREEDS = set('beagle lab labrador retriever shepherd husky pitbull terrier chihuahua poodle boxer bulldog dachshund corgi collie spaniel hound mastiff rottweiler doberman schnauzer pug maltese yorkie yorkshire pomeranian labradoodle goldendoodle cockapoo greyhound whippet setter pointer akita sheltie siamese persian ragdoll bengal domestic bully heeler german australian cattle shih tzu bichon malamute samoyed pyrenees newfoundland weimaraner vizsla basset bloodhound coonhound');
const GEAR = set('collar harness tag tags microchip microchipped chipped leash bandana sweater vest');
const TRAITS = set('neutered spayed male female limping injured declawed indoor fluffy curly');
const OTHERS = set('rabbit bunny bird parrot parakeet cockatiel ferret hamster snake lizard turtle tortoise chicken rooster goat duck');
// every word of negation or loss, with the stems of the n't forms (a typed apostrophe is joined first: "isn't" -> "isnt")
const NEG = set('not no non never none nor neither without less missing lost slipped off removed broke broken lacks lacking minus cannot cant dont doesnt didnt isnt wasnt arent werent wont wouldnt couldnt shouldnt hasnt havent hadnt neednt aint mustnt isn doesn didn wasn aren weren wouldn couldn shouldn hasn haven hadn');
const NAMED = set('named called nicknamed dubbed');
const SAME = Object.assign(Object.create(null), { grey: 'gray', tricolour: 'tricolor', chipped: 'microchipped', microchip: 'microchipped', tag: 'tags', labrador: 'lab', pit: 'pitbull', bunny: 'rabbit' });
const APOSTROPHES = new RegExp('([a-z])[' + String.fromCharCode(0x27, 0x2018, 0x2019, 0x2BC, 0x60, 0xB4) + ']([a-z])', 'g');
const uniq = a => a.filter((v, i) => a.indexOf(v) === i);
const listOf = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
export function describePet(animal, desc) {
  const text = String(desc == null ? '' : desc).slice(0, 1500).toLowerCase().normalize('NFKD').replace(APOSTROPHES, '$1$2').replace(/-/g, ' ');
  const clauses = text.split(/[.,;:!?()\n\/]+/).slice(0, 80).map(c => (c.match(/[a-z]+/g) || []).slice(0, 60));
  const hasNeg = clauses.some(ts => ts.some(w => NEG.has(w)));   // (one negation or loss word anywhere: no gear is named at all)
  const size = [], colors = [], patterns = [], breed = [], gear = [], traits = [], other = [];
  let mix = false, coat = '', count = 0;
  for (let ci = 0; ci < clauses.length; ci++) {
    const ts = clauses[ci];
    let skip = 0, tinted = -1;   // tinted: the position of the colour word that was just taken, so a collar can claim it
    for (let i = 0; i < ts.length && count < 300; i++, count++) {
      const raw = ts[i], w = SAME[raw] || raw, p = i > 0 ? ts[i - 1] : '', pp = i > 1 ? ts[i - 2] : '', ppp = i > 2 ? ts[i - 3] : '';
      if (skip > 0) { skip--; continue; }
      if (NAMED.has(raw)) { skip = 1; continue; }   // ("named Blue": the word after is a name, whatever it looks like)
      if (raw === 'name' || raw === 'names') { skip = /^(is|was|are)$/.test(ts[i + 1] || '') ? 2 : 1; continue; }
      const negated = NEG.has(p) || NEG.has(pp) || NEG.has(ppp);   // (a negation in the same clause, up to three words back)
      if (w === 'mix' || w === 'mixed') { if (!negated) mix = true; continue; }
      if ((w === 'long' || w === 'short') && /^hair(?:ed|s)?$/.test(ts[i + 1] || '')) { if (!negated && !coat) coat = w + ' hair'; i += 1; continue; }
      if (GEAR.has(w)) {
        const pc = SAME[p] || p, worn = (w === 'collar' || w === 'harness') && tinted === i - 1;
        if (worn) colors.pop();   // ("red collar": the red belongs to the collar, not to the coat, whether or not the collar is named)
        if (!hasNeg) gear.push(worn ? pc + ' ' + w : w);
        continue;
      }
      if (negated) continue;
      if (w === 'spotted') { if (COLORS.has(SAME[p] || p) || /^(dog|cat|coat|fur|pup|puppy|kitten|markings|pattern)$/.test(ts[i + 1] || '')) patterns.push('spotted'); continue; }
      if (SIZES.has(w) || AGES.has(w)) size.push(w);
      else if (COLORS.has(w)) { colors.push(w); tinted = i; }
      else if (PATTERNS.has(w)) patterns.push(w);
      else if (BREEDS.has(w)) breed.push(w);
      else if (TRAITS.has(w)) traits.push(w);
      else if (OTHERS.has(w)) other.push(w);
    }
  }
  const isDog = animal === 'dog', isCat = animal === 'cat';
  const lead = [uniq(size).slice(0, 2).join(' '), listOf(uniq(colors).slice(0, 4)), uniq(patterns).slice(0, 2).join(' '), coat, uniq(breed).slice(0, 3).join(' ') + (mix ? (breed.length ? ' mix' : 'mixed breed') : '')].map(s => s.trim()).filter(Boolean).join(' ');
  const parts = [lead, ...uniq(gear).slice(0, 3), ...uniq(traits).slice(0, 4)].filter(Boolean);
  const word = isDog ? 'Dog' : isCat ? 'Cat' : other.length ? other[0][0].toUpperCase() + other[0].slice(1) : 'Pet';
  const out = parts.length ? word + ': ' + parts.join(', ') + '.' : word + '. Details are on the listing page.';
  return scrub(clean.text(out, 200));
}

// ---- the item, built in one place so a cached item and a new one have exactly the same shape ------------------------------------------------------
function mk(f) {
  const o = {
    kind: KIND, id: f.id, title: f.title, summary: f.summary, time: f.time, until: f.until, status: f.status, place: f.place, precision: f.precision, source: SOURCE, source_url: f.source_url,
    verified: 'unverified', animal: f.animal, town: f.town, place_kind: f.place_kind, place_note: f.place_note, stale: f.stale === true
  };
  if (o.stale && f.as_of) o.as_of = f.as_of;
  if (isFinite(f.x) && isFinite(f.y)) { o.x = f.x; o.y = f.y; }
  return o;
}
// a stored item read back: every field goes through the same cleaning as a new one, and anything that is not a finished pet item is dropped
function cleanItem(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const m = /^pet-(\d{1,9})$/.exec(typeof r.id === 'string' ? r.id : '');
  const t = Date.parse(r.time), u = Date.parse(r.until);
  if (!m || STATUSES.indexOf(r.status) < 0 || !isFinite(t) || !isFinite(u) || u <= t) return null;
  const plain = (v, n) => scrub(clean.text(v, n).replace(/[<>]/g, ''));   // (no angle bracket and no stray digit can come back out of a stored copy)
  const title = plain(r.title, 120);
  if (!title) return null;
  const link = clean.url(r.source_url, { max: 300 });
  const kind = PLACE_KINDS.indexOf(r.place_kind) >= 0 ? r.place_kind : 'none';
  const f = {
    id: 'pet-' + m[1], title, summary: plain(r.summary, 200), time: new Date(t).toISOString(), until: new Date(u).toISOString(), status: r.status, place: plain(r.place, 100),
    precision: r.precision === 'area' ? 'area' : 'block', source_url: /^https:\/\/nk15068\.com\//.test(link) ? link : '', animal: ANIMALS.indexOf(r.animal) >= 0 ? r.animal : 'other',
    town: TOWNS.indexOf(r.town) >= 0 ? r.town : '', place_kind: kind, place_note: NOTE[kind], stale: r.stale === true
  };
  if (f.stale && typeof r.as_of === 'string' && isFinite(Date.parse(r.as_of))) f.as_of = new Date(Date.parse(r.as_of)).toISOString();
  if (typeof r.x === 'number' && typeof r.y === 'number' && isFinite(r.x) && isFinite(r.y) && Math.abs(r.x) < 20000 && Math.abs(r.y) < 20000) { f.x = r.x; f.y = r.y; }
  return mk(f);
}

// ---- reading the two sources ------------------------------------------------------------------------------------------------------------------
function postFromSnapshot(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const o = { id: str(p.id, 20), status: str(p.status, 12).toLowerCase(), animal: str(p.animal, 12).toLowerCase(), near: str(p.near, 160), town: str(p.town, 40), date: str(p.date, 12), desc: str(p.desc, 2000), created: str(p.created, 40) };
  if (typeof p.x === 'number' && typeof p.y === 'number' && isFinite(p.x) && isFinite(p.y) && Math.abs(p.x) < 20000 && Math.abs(p.y) < 20000) { o.x = p.x; o.y = p.y; o.prec = str(p.prec, 14); }
  if (p.state && p.state !== 'open') o.closed = true;
  if (p.closed_at || p.reunited === true || p.resolved === true || p.closed === true) o.closed = true;
  if (typeof p.status === 'string' && /^(reunited|resolved|closed)$/i.test(p.status)) o.closed = true;
  return o;
}
function fieldOf(body, label) {
  const m = new RegExp('###\\s*' + label + '[^\\n]*\\n+([\\s\\S]*?)(?=\\n###|$)', 'i').exec(body), v = m ? m[1].trim() : '';
  return v === '_No response_' ? '' : v;
}
// one issue of the GitHub list -> the few fields of a listing. The fields are read from the body up to 65,536 characters (a very long description cannot push the street out of
// reach), and each field is cut to its own length. Nothing else of the issue is kept: no author, no link, no title text beyond its [Lost] marker.
function postFromIssue(i) {
  if (!i || typeof i !== 'object' || Array.isArray(i) || i.pull_request || typeof i.body !== 'string') return null;
  const body = i.body.slice(0, LIM.bodyChars);
  if (body.indexOf(FORM_MARK) < 0) return null;
  const n = Number(i.number);
  if (!(n >= 1 && n <= 999999999) || Math.floor(n) !== n) return null;
  const labels = Array.isArray(i.labels) ? i.labels.slice(0, 20).map(l => String((l && typeof l === 'object' ? l.name : l) || '').toLowerCase()) : [];
  const tm = /^\s*\[(lost|found|spotted)\]/i.exec(str(i.title, 120));
  const o = {
    id: 'gh-' + n, status: (fieldOf(body, 'Lost, found or spotted') || (tm ? tm[1] : '')).toLowerCase().slice(0, 12), animal: fieldOf(body, 'Animal').toLowerCase().slice(0, 12), near: fieldOf(body, 'Last seen near').slice(0, 160),
    town: fieldOf(body, 'Town').slice(0, 40), date: fieldOf(body, 'Date').slice(0, 12), desc: fieldOf(body, 'Description').slice(0, 2000), created: str(i.created_at, 40)
  };
  if ((i.state && i.state !== 'open') || i.closed_at || i.closed || labels.some(l => BAD_LABELS.indexOf(l) >= 0)) o.closed = true;
  return o;
}
async function readSnapshot(cfg, now) {
  if (!cfg.boardUrl) return { ok: false, why: 'no snapshot address' };
  let j;
  try { j = await getJson(cfg.boardUrl, SITE_HOSTS, cfg.snapMs, 600000); } catch (e) { return { ok: false, why: brief(e) }; /* a missing file (a 404 until the deploy writes one) or a stalled one: the API is asked next, when it is on */ }
  const t = j && typeof j === 'object' && !Array.isArray(j) && typeof j.fetched === 'string' ? Date.parse(j.fetched) : NaN;
  if (!j || !Array.isArray(j.posts) || !isFinite(t)) return { ok: false, why: 'the snapshot is not a board' };
  const age = now - t;
  return { ok: true, fetched: t, fresh: age <= LIM.freshH * H, usable: age <= LIM.staleH * H, posts: j.posts.slice(0, 400) };
}
async function readIssues(cfg) {
  if (isStopped()) return { ok: false, why: 'stopped for this visit' };
  const c = readCache();
  if (c) return { ok: true, cached: true, fetched: c.t, items: c.items };
  let j;
  try {
    const q = '?state=open&per_page=100&sort=created&direction=desc' + (cfg.labels ? '&labels=' + encodeURIComponent(cfg.labels) : '');
    j = await getJson(cfg.issuesUrl + q, [API_HOST], cfg.apiMs, LIM.apiBytes);
  } catch (e) {
    if (/answered (403|429)\b/.test(brief(e))) stopApi(brief(e).replace(/\D+/g, ''));   // the hourly allowance is used up: no more asks until the visitor closes the tab
    return { ok: false, why: brief(e) };
  }
  if (!Array.isArray(j)) return { ok: false, why: 'the answer is not a list' };
  return { ok: true, cached: false, fetched: Date.now(), posts: j.slice(0, 200).map(postFromIssue).filter(Boolean) };
}

// ---- one listing -> one item ------------------------------------------------------------------------------------------------------------------
// posted: when the listing was posted (the issue's time); when: the time of the item. A neighbour may have lost the pet days before posting, and the site prints and sorts by the day
// the poster names, so the item's time is that day (noon, in the site's zone) when it is an EARLIER day than the posting and not more than 30 days before it; otherwise the posting.
function timesOf(p, now) {
  let posted = clean.time(p.created);
  if (!isFinite(posted) && /^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) posted = clean.time(p.date + ' 12:00');   // (no posting time: the day it names, at noon in the site's zone)
  if (!isFinite(posted)) return null;
  if (posted > now + LIM.skewMs) posted = now;   // (a time in the future is a clock that is off: the listing counts as posted now)
  let when = posted;
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) {
    const stated = clean.time(p.date + ' 12:00'), day = etDay(posted);
    if (isFinite(stated) && day && p.date < day && posted - stated <= LIM.backDays * DAY) when = stated;
  }
  return { posted, when };
}
// where a one-street listing is pinned when its street runs through more than one town or is long: the point of the street's road lines nearest the middle of the listing's own town.
// Null (no pin) when the town is not known, the lines or the places did not come, or the street does not come near the town.
async function areaPin(A, town, frame, ctx) {
  if (!town) return null;
  const roads = await ctx.roads(), places = await ctx.places();
  if (!roads || !places) return null;
  const c = townCentre(places, town);
  if (!c) return null;
  const best = nearestOnLines(linesOf(roads, A, frame.q), c);
  if (!best || best.d > LIM.townReachM) return null;
  return siteToHub(best.x, best.y, frame);
}
async function locate(p, town, ctx) {
  const out = { x: NaN, y: NaN, kind: '', words: '', text: '' };
  const near = dropNumbers(clean.text(p.near, 120)), pr = nearParts(near);
  const streets = await ctx.streets();
  const recs = [];
  if (streets) for (const part of pr.parts.slice(0, 3)) { const r = matchStreet(part, town, streets); if (r && recs.indexOf(r) < 0) recs.push(r); }
  const A = recs[0], B = recs[1], C = recs[2];
  if (recs.length >= 2) { out.words = pr.between && C ? 'on ' + abbr(A.n) + ' between ' + abbr(B.n) + ' and ' + abbr(C.n) : 'near ' + abbr(A.n) + ' and ' + abbr(B.n); out.text = pr.between && C ? A.n : A.n + ' & ' + B.n; }
  else if (recs.length === 1) { out.words = 'near ' + abbr(A.n); out.text = A.n; }
  const frame = frameOf(await ctx.meta());
  // (a) the pin the site itself worked out when it built the snapshot
  if (typeof p.x === 'number') {
    out.kind = p.prec === 'intersection' ? 'corner' : p.prec === 'street' ? 'street' : 'place';
    if (out.kind === 'street' && A) {
      out.words = 'near ' + abbr(A.n); out.text = A.n;   // (the site found only one street, so the words name only that one: the words must not claim a corner the pin is not at)
      if (isLong(A)) { const h = await areaPin(A, town, frame, ctx); out.kind = h ? 'area' : ''; out.x = h ? h.x : NaN; out.y = h ? h.y : NaN; return out; }   // (the site's label point of a long street can lie in another town)
    }
    const h = siteToHub(p.x, p.y, frame);
    out.x = h.x; out.y = h.y;
    if (out.kind === 'place') { out.x = Math.round(out.x / 50) * 50; out.y = Math.round(out.y / 50) * 50; }
    return out;
  }
  // (b) worked out here: two streets cross (or a stretch between two cross streets), else the middle of the one street, else a named place
  if (recs.length >= 2) {
    const roads = await ctx.roads();
    if (roads) {
      let c = null, kind = 'corner';
      if (pr.between && C) { const c1 = cornerOf(roads, frame.q, A, B), c2 = cornerOf(roads, frame.q, A, C); if (c1 && c2) { c = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 }; kind = 'stretch'; } }
      if (!c) c = cornerOf(roads, frame.q, A, B);
      if (c) { const h = siteToHub(c.x, c.y, frame); out.x = h.x; out.y = h.y; out.kind = kind; }
    }
    return out;   // (two streets named and no crossing found: not placed, rather than put on the wrong street)
  }
  if (recs.length === 1) {
    if (isLong(A)) { const h = await areaPin(A, town, frame, ctx); if (h) { out.x = h.x; out.y = h.y; out.kind = 'area'; } return out; }
    const h = siteToHub(A.x, A.y, frame); out.x = h.x; out.y = h.y; out.kind = 'street'; return out;
  }
  const place = matchPlace(near, town, await ctx.places());
  if (place) { const h = toLocal(place.lon, place.lat); out.x = Math.round(h.x / 50) * 50; out.y = Math.round(h.y / 50) * 50; out.kind = 'place'; out.words = 'near ' + place.n; out.text = place.n; }
  return out;
}
async function buildItem(p, ts, ctx, o) {
  const m = /^gh-(\d{1,9})$/.exec(p.id);
  if (!m) return { drop: 'not a listing of the board' };
  const status = p.status;
  if (STATUSES.indexOf(status) < 0) return { drop: 'not lost, found or spotted' };
  const animal = p.animal === 'dog' || p.animal === 'cat' ? p.animal : 'other';
  const town = TOWNS.indexOf(p.town) >= 0 ? p.town : '';
  const loc = await locate(p, town, ctx);
  const placed = isFinite(loc.x) && isFinite(loc.y);
  const where = loc.words || (town ? 'in ' + town : 'in the 15068 area');
  const f = {
    id: 'pet-' + m[1], title: scrub(clean.text(VERB[status] + ' ' + (animal === 'other' ? 'pet' : animal) + ' ' + where, 120)), summary: describePet(animal, p.desc),
    time: new Date(ts.when).toISOString(), until: new Date(ts.posted + o.ageMs).toISOString(), status,
    place: scrub(clean.text(loc.text, 100)),   // (empty when no street or place was recognised: the map then says "location not placed", it does not guess)
    precision: placed && loc.kind === 'area' ? 'area' : 'block',
    source_url: clean.url(o.listingBase + (o.fromSnapshot ? 'gh-' + m[1] + '/' : '#gh-' + m[1]), { max: 300 }), animal, town, place_kind: placed ? loc.kind : 'none', place_note: placed ? NOTE[loc.kind] : NOTE.none,
    stale: o.stale, as_of: o.asOf
  };
  if (placed) { f.x = r10(loc.x); f.y = r10(loc.y); }
  return { item: mk(f), placed };
}

// ---- the one export ---------------------------------------------------------------------------------------------------------------------------
async function run(o, meta) {
  const now = nowOf(o.now), ms = isFinite(o.timeoutMs) && o.timeoutMs > 50 ? +o.timeoutMs : 0;
  const cfg = {
    boardUrl: addr(o.boardUrl, DEF.boardUrl), issuesUrl: apiUrlOf(o.issuesUrl), labels: typeof o.labels === 'string' && /^[a-z0-9 _-]{1,30}$/i.test(o.labels) ? o.labels : '',
    useApi: o.api === true,   // (the GitHub issues list is OFF unless the caller says api: true: the Pulse layer passes it from config.json, and the owner switches it on there)
    snapMs: ms || LIM.snapMs, apiMs: ms || LIM.apiMs, dataMs: ms || LIM.dataMs
  };
  const urls = { streets: addr(o.streetsUrl, DEF.streetsUrl), places: addr(o.placesUrl, DEF.placesUrl), meta: addr(o.metaUrl, DEF.metaUrl), roads: addr(o.roadsUrl, DEF.roadsUrl) };
  const bo = { listingBase: listingBaseOf(o.listingBase), ageMs: (isFinite(o.maxAgeDays) && o.maxAgeDays > 0 ? Math.min(+o.maxAgeDays, 90) : LIM.ageDays) * DAY, fromSnapshot: false, stale: false, asOf: '' };
  let posts = null, fetched = NaN;
  const snap = await readSnapshot(cfg, now);
  if (snap.ok && snap.fresh) { posts = snap.posts.map(postFromSnapshot); fetched = snap.fetched; meta.source = 'snapshot'; bo.fromSnapshot = true; }
  else {
    const api = cfg.useApi ? await readIssues(cfg) : { ok: false, why: 'the GitHub list is switched off (api is not true)' };
    if (api.ok && api.cached) {   // finished items from this visit's earlier read: nothing is built again
      meta.source = 'api (cached)'; meta.fetched = new Date(api.fetched).toISOString(); meta.stopped = isStopped();
      const items = api.items.filter(i => Date.parse(i.until) > now).slice(0, LIM.items);
      meta.read = api.items.length; meta.kept = items.length; meta.placed = items.filter(i => isFinite(i.x)).length;
      return items;
    }
    if (api.ok) { posts = api.posts; fetched = api.fetched; meta.source = 'api'; }
    else if (snap.ok && snap.usable) { posts = snap.posts.map(postFromSnapshot); fetched = snap.fetched; meta.source = 'snapshot'; meta.stale = true; bo.fromSnapshot = true; bo.stale = true; bo.asOf = new Date(snap.fetched).toISOString(); }
    else { meta.note = (snap.why || '') + (api.why ? ' | ' + api.why : ''); meta.stopped = isStopped(); return []; }
  }
  meta.fetched = isFinite(fetched) ? new Date(fetched).toISOString() : '';
  meta.stopped = isStopped();
  const drop = why => { meta.dropped[why] = (meta.dropped[why] || 0) + 1; };
  const list = [];
  for (const p of posts) {
    meta.read++;
    if (!p) { drop('not a listing'); continue; }
    if (p.closed) { drop('closed or resolved'); continue; }
    const ts = timesOf(p, now);
    if (!ts) { drop('no usable time'); continue; }
    if (now - ts.posted >= bo.ageMs) { drop('older than the map shows'); continue; }
    list.push({ p, ts });
  }
  list.sort((a, b) => b.ts.when - a.ts.when);
  const items = [];
  if (list.length) {
    const once = f => { let v; return () => (v || (v = f())); };   // (each data file is asked for at most once per call, and only when a listing needs it)
    const ctx = {
      meta: once(async () => (urls.meta ? loadData(urls.meta, cfg.dataMs, 100000) : null)),
      streets: once(async () => { const s = urls.streets ? await loadData(urls.streets, cfg.dataMs, 600000) : null; return s ? indexStreets(s) : null; }),
      roads: once(async () => { const r = urls.roads ? await loadData(urls.roads, cfg.dataMs, 900000) : null; return r ? indexRoads(r) : null; }),
      places: once(async () => (urls.places ? loadData(urls.places, cfg.dataMs, 900000) : null))
    };
    ctx.streets(); ctx.meta();   // (both are asked for now, side by side, so a slow one costs its own time limit once and not one after the other)
    const seen = new Set();
    for (const { p, ts } of list) {
      if (items.length >= LIM.items) { drop('over the limit of 60'); continue; }
      let r;
      try { r = await buildItem(p, ts, ctx, bo); } catch (e) { r = { drop: 'could not be read' }; /* one odd listing is left out; the others go on */ }
      if (r.drop) { drop(r.drop); continue; }
      if (seen.has(r.item.id)) { drop('listed twice'); continue; }
      seen.add(r.item.id); items.push(r.item); if (r.placed) meta.placed++;
    }
  }
  meta.kept = items.length;
  if (meta.source === 'api') writeCache(items);   // (the finished items, an empty list too: it is an answer)
  return items;
}
export async function readPets(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const meta = { source: 'none', fetched: '', read: 0, kept: 0, placed: 0, dropped: {}, stale: false, stopped: false, note: '' };
  let items = [];
  try { items = await deadline(run(o, meta), LIM.totalMs, 'the pets board'); }
  catch (e) { meta.note = brief(e); items = []; /* whatever went wrong the page gets an empty list and goes on */ }
  if (!Array.isArray(items)) items = [];
  Object.defineProperty(items, 'meta', { value: meta, enumerable: false });
  last = meta;
  return items;
}
