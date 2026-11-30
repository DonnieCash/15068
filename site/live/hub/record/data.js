// NK15068 Record, part 1: reading the site's own safety file (data/safety.json on nk15068.com) and making every row safe to show.
// The file holds the site's police blotter (incidents reported by a news outlet, the police or a prosecutor, or taken from a public database, each with a short summary in
// the site's words, a source link and a location rounded to a block, an intersection or a named place) and PennDOT's fatal and serious-injury crash points.
// This layer rewords nothing. The one thing it adds is the nearest street names to a crash, from the map's own street data (record.js does that).
// Everything that comes out of here is plain text, a checked https link, or a number. A row whose words could show a person's contact details, a house number or what looks
// like a person's name is held back. Pure functions, no page needed (the checks run them in a plain page).
import * as clean from '../lib/clean.js';
import { toLocal } from '../geo.js';

export const LIMITS = { bytes: 1500000, incidents: 600, crashes: 3000, summary: 1200, label: 80 };
// (the tables have their own keys only: a kind or a precision called "constructor" in a changed file must find nothing here)
const table = o => Object.assign(Object.create(null), o);
// the kinds the site uses, with the site's own words for them; a kind that is not on the list is shown by its own name, tidied (letters only), so a new kind on the site is not lost
export const KIND_LABEL = table({ shooting: 'Shooting', police_shooting: 'Police shooting', homicide: 'Homicide', robbery: 'Robbery', stabbing: 'Stabbing', burglary: 'Burglary', arson: 'Arson', fire: 'Fire', drugs: 'Drug case', pursuit: 'Police pursuit' });
export const CAT_LABEL = table({ violent: 'Violent', property: 'Property', police: 'Police and other' });
const PRECISION = table({ block: 1, intersection: 1, place: 1, street: 1 });
const COLLISION = ['Angle', 'Hit fixed object', 'Hit pedestrian', 'Rear-end', 'Head-on', 'Non-collision', 'Sideswipe (opposite direction)', 'Sideswipe (same direction)', 'Other'];
// who published a source link, by the host of the link (the names the site itself prints); any other host is shown as the host
const SOURCE_NAME = table({
  'triblive.com': 'Valley News Dispatch (TribLive)', 'community.triblive.com': 'TribLive community news', 'archive.triblive.com': 'Tribune-Review archive',
  'crimewatch.net': 'CrimeWatch', 'westmoreland.crimewatchpa.com': 'CrimeWatch', 'cbsnews.com': 'CBS News Pittsburgh', 'post-gazette.com': 'Pittsburgh Post-Gazette', 'wpxi.com': 'WPXI'
});
const MONTH_AP = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// a box round the three towns: a point outside it is not a point of this record (a typing mistake, or another file)
const BOX = { lat0: 40.45, lat1: 40.70, lon0: -79.90, lon1: -79.60 };

// ---- what must never be shown, whatever the file says: an email address, a phone number, a house number with its street (or a flat number), and the usual written
// forms of a person's name in a police report ("John Smith, 34," and a rank with a surname). A wrong hold is the safe side: a year or a count that stands right
// before a street name holds its entry too, and the list then says so to the owner.
const DASHES = '-.\\s' + String.fromCharCode(0x2010) + '-' + String.fromCharCode(0x2015);   // (a hyphen, a full stop, a space, and the printed dashes; made by number so no odd character sits in this file)
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE = new RegExp('(?:\\(\\d{3}\\)\\s*|\\b\\d{3}[' + DASHES + '])\\d{3}[' + DASHES + ']\\d{4}\\b');
const PHONE7 = /(?:^|[^\d-])\d{3}-\d{4}\b/;
const STREET = '(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Boulevard|Blvd|Lane|Ln|Court|Ct|Way|Alley|Place|Pl|Terrace|Ter|Square|Sq|Extension|Ext|Circle|Cir|Highway|Hwy|Pike|Point|Expressway)';
const HOUSE = new RegExp('\\b\\d{1,5}(?:-?[A-Za-z])?\\s+(?:[NSEW]\\.?\\s+)?(?:(?:[A-Z][A-Za-z\'.-]*|\\d{1,3}(?:st|nd|rd|th))\\s+){1,4}' + STREET + '\\b');
const HOUSE_CAPS = /\b\d{1,5}(?:-?[A-Z])?\s+(?:[A-Z0-9'.-]+\s+){1,4}(?:STREET|ST|AVENUE|AVE|ROAD|RD|DRIVE|DR|BOULEVARD|BLVD|LANE|LN|COURT|CT|WAY|ALLEY|PLACE|PL|TERRACE|HIGHWAY|HWY|PIKE)\b/;
const UNIT = /\b(?:Apt|Apartment|Unit|Suite|Ste)\.?\s*#?\s*\d+[A-Za-z]?\b/i;
const NAME_AGE = /\b[A-Z][a-z]+(?: [A-Z]\.)? [A-Z][a-z'-]+, \d{1,2},/;
const NAME_RANK = /\b(?:Officer|Ofc\.|Patrolman|Det\.|Detective|Sgt\.|Sergeant|Cpl\.|Corporal|Trooper|Lt\.|Lieutenant)\s+[A-Z][a-z'-]+/;
export function heldReason(text) {
  if (EMAIL.test(text)) return 'an email address';
  if (PHONE.test(text) || PHONE7.test(text)) return 'a phone number';
  if (HOUSE.test(text) || HOUSE_CAPS.test(text) || UNIT.test(text)) return 'a house number';
  if (NAME_AGE.test(text) || NAME_RANK.test(text)) return 'a person\'s name';
  return '';
}

const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
export const monthIndex = (yr, mo) => yr * 12 + (mo - 1);
// "2026-07" -> July 2026, "2025-12-06" -> Dec. 6, 2025 (the way the site writes its dates)
function readDate(v) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(typeof v === 'string' ? v.trim() : '');
  if (!m) return null;
  const yr = +m[1], mo = +m[2], day = m[3] ? +m[3] : 0;
  if (yr < 1990 || yr > 2100 || mo < 1 || mo > 12 || day < 0 || day > 31) return null;
  if (day) { const t = new Date(Date.UTC(yr, mo - 1, day)); if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== day) return null; }
  return { yr, mo, day, text: day ? MONTH_AP[mo - 1] + ' ' + day + ', ' + yr : MONTH_AP[mo - 1] + ' ' + yr, sort: yr * 10000 + mo * 100 + day };
}
function readPoint(row) {
  const lat = clean.num(own(row, 'lat'), BOX.lat0, BOX.lat1, NaN), lon = clean.num(own(row, 'lon'), BOX.lon0, BOX.lon1, NaN);
  if (!isFinite(lat) || !isFinite(lon)) return null;
  const q = toLocal(lon, lat);
  return isFinite(q.x) && isFinite(q.y) ? { lat, lon, px: Math.round(q.x * 10) / 10, py: Math.round(q.y * 10) / 10 } : null;
}
const kindWords = k => { const w = k.replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
// the name of a town: letters, spaces, full stops, apostrophes and hyphens only; anything else is not a town and is not shown
const townOf = v => { const t = clean.text(v, 40); return /^[A-Za-z][A-Za-z .'-]{1,39}$/.test(t) ? t : ''; };
export function sourceName(url) {
  const h = clean.host(url); if (!h) return '';
  if (SOURCE_NAME[h]) return SOURCE_NAME[h];
  // (the newspaper's own public data files on GitHub, and only those)
  try { const u = new URL(url); if (u.hostname === 'raw.githubusercontent.com' && u.pathname.toLowerCase().indexOf('/washingtonpost/') === 0) return 'Washington Post data'; } catch (e) { /* not an address: the host is shown */ }
  return h;
}

function readIncident(row, seen) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return { drop: 'not a row' };
  const date = readDate(own(row, 'd')); if (!date) return { drop: 'no date' };
  const k = typeof own(row, 'k') === 'string' ? own(row, 'k').trim().toLowerCase() : '';
  if (!/^[a-z][a-z_]{1,23}$/.test(k)) return { drop: 'no kind' };
  const label = clean.text(own(row, 'l'), LIMITS.label); if (!label) return { drop: 'no location words' };
  const whole = clean.text(own(row, 's'), 4000); if (!whole) return { drop: 'no summary' };
  const held = heldReason(whole) || heldReason(label); if (held) return { held };
  // a summary that is too long is not cut (half a sentence about a charge can say the opposite of the whole one): the card then points to the entry on the site
  const long = Array.from(whole).length > LIMITS.summary;
  const pRaw = own(row, 'p'), p = typeof pRaw === 'string' && PRECISION[pRaw] ? pRaw : 'street';   // (an unknown precision is treated as the least exact one: listed, never pinned)
  const cRaw = own(row, 'c'), c = typeof cRaw === 'string' && CAT_LABEL[cRaw] ? cRaw : 'other';
  const src = clean.url(typeof own(row, 'src') === 'string' ? own(row, 'src') : '', { max: 400 });
  let id = date.yr + '-' + String(date.mo).padStart(2, '0') + (date.day ? '-' + String(date.day).padStart(2, '0') : '') + '-' + slug(label);
  const base = id; for (let n = 2; seen.has(id); n++) id = base + '-' + n;
  seen.add(id);
  const pt = readPoint(row);
  return { item: {
    type: 'incident', id, siteId: base, kind: k, kindLabel: KIND_LABEL[k] || kindWords(k), cat: c,
    catLabel: CAT_LABEL[c] || (typeof cRaw === 'string' && /^[a-z][a-z_]{1,23}$/.test(cRaw) ? kindWords(cRaw) : 'Other'), town: townOf(own(row, 't')),
    yr: date.yr, mo: date.mo, day: date.day, dateText: date.text, sort: date.sort, precision: p, label, summary: long ? '' : whole, cut: long,
    src, srcName: src ? sourceName(src) : '', police: own(row, 'pi') === true,
    lat: pt ? pt.lat : NaN, lon: pt ? pt.lon : NaN, px: pt ? pt.px : NaN, py: pt ? pt.py : NaN
  } };
}
function readCrash(row, seen) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const yr = clean.num(own(row, 'yr'), 1990, 2100, NaN), mo = clean.num(own(row, 'mo'), 1, 12, NaN);
  if (!Number.isInteger(yr) || !Number.isInteger(mo)) return null;
  const pt = readPoint(row); if (!pt) return null;   // (a crash with no point has nothing to show on a map; the totals come from the yearly counts)
  const fatal = clean.num(own(row, 'f'), 0, 50, 0), serious = clean.num(own(row, 's'), 0, 100, 0);
  const col = COLLISION.indexOf(own(row, 'col')) >= 0 ? own(row, 'col') : 'Other';
  // the id is the month and the point (not the place in the file), so a link or a correction keeps meaning the same crash when the file changes; exact twins get a number
  const base = 'crash-' + yr + '-' + String(mo).padStart(2, '0') + '-' + Math.round(pt.lat * 1e5) + '-' + Math.round(Math.abs(pt.lon) * 1e5);
  let id = base; for (let n = 2; seen.has(id); n++) id = base + '-' + n;
  seen.add(id);
  return { type: 'crash', id, yr, mo, day: 0, dateText: MONTH_LONG[mo - 1] + ' ' + yr, sort: yr * 10000 + mo * 100, town: townOf(own(row, 't')),
    fatal: Math.round(fatal), serious: Math.round(serious), col, kindLabel: fatal > 0 ? 'Fatal crash' : 'Serious-injury crash', lat: pt.lat, lon: pt.lon, px: pt.px, py: pt.py };
}

// text in, the record out. Throws on a file that is not the site's safety file (the caller writes that down as "could not be read").
export function parseSafety(text) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) throw new Error('the file is too big');
  const j = JSON.parse(text);
  if (!j || typeof j !== 'object' || Array.isArray(j) || !Array.isArray(own(j, 'incidents'))) throw new Error('not the safety file of the site');
  const info = { incidentsRead: 0, incidentsHeld: 0, incidentsDropped: 0, crashesRead: 0, crashesDropped: 0, held: [] };
  const incidents = [], seen = new Set();
  for (const row of own(j, 'incidents').slice(0, LIMITS.incidents)) {
    info.incidentsRead++;
    const r = readIncident(row, seen);
    if (r.item) incidents.push(r.item); else if (r.held) { info.incidentsHeld++; if (info.held.length < 20) info.held.push(r.held); } else info.incidentsDropped++;
  }
  incidents.sort((a, b) => (b.sort - a.sort) || (a.id < b.id ? -1 : 1));
  const cr = own(j, 'crashes'), crashes = [], seenCrash = new Set();
  const points = cr && typeof cr === 'object' && Array.isArray(own(cr, 'points')) ? own(cr, 'points') : [];
  for (const row of points.slice(0, LIMITS.crashes)) { info.crashesRead++; const c = readCrash(row, seenCrash); if (c) crashes.push(c); else info.crashesDropped++; }
  crashes.sort((a, b) => (b.sort - a.sort) || (a.id < b.id ? -1 : 1));
  // the yearly counts by town (they include crashes that have no recorded location): summed for the table of the list
  const totals = new Map(), stats = cr && typeof cr === 'object' && Array.isArray(own(cr, 'stats')) ? own(cr, 'stats') : [];
  let y0 = Infinity, y1 = -Infinity;
  for (const s of stats.slice(0, 2000)) {
    if (!s || typeof s !== 'object') continue;
    const town = townOf(own(s, 't')), year = clean.num(own(s, 'year'), 1990, 2100, NaN), n = clean.num(own(s, 'crashes'), 0, 100000, NaN);
    if (!town || !Number.isInteger(year) || !isFinite(n)) continue;
    const t = totals.get(town) || { town, crashes: 0, fatal: 0, serious: 0 };
    t.crashes += Math.round(n); t.fatal += Math.round(clean.num(own(s, 'fatal'), 0, 100000, 0)); t.serious += Math.round(clean.num(own(s, 'serious'), 0, 100000, 0));
    totals.set(town, t); y0 = Math.min(y0, year); y1 = Math.max(y1, year);
  }
  const gen = readDate(typeof own(j, 'generated') === 'string' ? own(j, 'generated').slice(0, 10) : '');
  const notes = cr && typeof cr === 'object' ? clean.text(own(cr, 'notes'), 400) : '';
  return {
    generated: gen && gen.day ? MONTH_AP[gen.mo - 1] + ' ' + gen.day + ', ' + gen.yr : '', generatedSort: gen ? gen.sort : 0,
    incidents, crashes,
    crashSource: { url: cr && typeof cr === 'object' ? clean.url(typeof own(cr, 'source') === 'string' ? own(cr, 'source') : '', { max: 300 }) : '', notes: heldReason(notes) ? '' : notes,
      unmapped: cr && typeof cr === 'object' ? Math.round(clean.num(own(cr, 'unmapped'), 0, 100000, 0)) : 0 },
    crashTotals: [...totals.values()].sort((a, b) => b.crashes - a.crashes), crashYears: isFinite(y0) ? [y0, y1] : null, info
  };
}

// where a row stands on the 3D map. An incident gets a marker only when the record gives its block or its intersection and it lies inside the part of the towns the
// map draws (500 m inside the edge of the data, where the haze begins). One known only by its street has none; one known by a NAMED PLACE has none either: a marker
// there would stand on a club's or a shop's own door. A crash gets a marker where PennDOT's record places it. The words say why a row has no marker.
export function placeRows(rows, extent, edge = 500) {
  for (const r of rows) {
    const has = isFinite(r.px) && isFinite(r.py), exact = r.type !== 'incident' || r.precision === 'block' || r.precision === 'intersection';
    r.outside = has && !!extent && (r.px < extent.x0 + edge || r.px > extent.x1 - edge || r.py < extent.y0 + edge || r.py > extent.y1 - edge);
    r.pin = has && !r.outside && exact;
    r.pinNote = r.pin ? '' : !has ? 'no location in the record' : r.outside ? 'outside the 3D map for now' : r.precision === 'place' ? 'known by a named place, so it has no pin' : 'known by its street only, so it has no pin';
  }
  return rows;
}
// the rows a visitor asked for. Incidents: the last `months` months (0 = all) and one category ('' = all). Crashes: from `sinceYear` on (0 = all), fatal ones only when asked.
export function pick(rows, f, nowMs) {
  const d = new Date(nowMs), nowIdx = monthIndex(d.getUTCFullYear(), d.getUTCMonth() + 1);
  return rows.filter(r => {
    if (r.type === 'incident') return (!f.months || nowIdx - monthIndex(r.yr, r.mo) <= f.months) && (!f.cat || r.cat === f.cat);
    return (!f.sinceYear || r.yr >= f.sinceYear) && (!f.fatalOnly || r.fatal > 0);
  });
}
// rows that share a spot (two reports at one intersection) are one marker with a count
export function clusterRows(rows, grid = 8) {
  const by = new Map();
  for (const r of rows) { if (!r.pin) continue; const k = Math.round(r.px / grid) + ',' + Math.round(r.py / grid); let e = by.get(k); if (!e) by.set(k, e = { id: 'spot:' + k, px: r.px, py: r.py, items: [] }); e.items.push(r); }
  return [...by.values()].map(e => (e.items.length === 1 ? { id: e.items[0].id, px: e.px, py: e.py, items: e.items, count: 1 } : Object.assign(e, { count: e.items.length })));
}
