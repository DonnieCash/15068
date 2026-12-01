// NK15068 sponsors and spots, part 1: the rules. Pure logic, no page needed: rows from outside made safe, the hours, the 200 m squares' names, the references, the payment address.
// Everything that comes from a sheet or a buyer goes through lib/clean.js first. Times are milliseconds since 1970; "the site's zone" is config.timezone (Eastern).
import * as clean from '../lib/clean.js';

const HOUR = 3600000, DAY = 86400000;
const cp = String.fromCodePoint;

// ---- the symbols a buyer may pick: 30 single-symbol emoji (no joiner sequences, no variation selectors), written by number so that no file holds an invisible character.
// [code point, the name a screen reader says]
const EMOJI_TABLE = [
  [0x1F6A9, 'flag'], [0x2B50, 'star'], [0x1F355, 'pizza'], [0x2615, 'coffee'], [0x1F354, 'burger'], [0x1F36A, 'cookie'], [0x1F366, 'ice cream'], [0x1F3E0, 'house'],
  [0x1F527, 'wrench'], [0x1F697, 'car'], [0x1F6B2, 'bicycle'], [0x1F4DA, 'books'], [0x1F3A8, 'paint palette'], [0x1F3B5, 'music note'], [0x26BD, 'soccer ball'], [0x1F3C8, 'football'],
  [0x1F3C0, 'basketball'], [0x26BE, 'baseball'], [0x1F338, 'blossom'], [0x1F333, 'tree'], [0x1F436, 'dog'], [0x1F431, 'cat'], [0x1F4A1, 'light bulb'], [0x2728, 'sparkles'],
  [0x1F389, 'party popper'], [0x1F499, 'blue heart'], [0x1F680, 'rocket'], [0x1F3AE, 'video game'], [0x1F4F7, 'camera'], [0x1F488, 'barber pole']
];
export const EMOJI = EMOJI_TABLE.map(([c]) => cp(c));
export const EMOJI_NAMES = EMOJI_TABLE.map(([, n]) => n);
// eight colours for the swatches (the owner may type any #rrggbb into the sheet; a buyer picks from these)
export const SWATCHES = [['#ff6a2b', 'Orange'], ['#e63946', 'Red'], ['#f4b400', 'Gold'], ['#2a9d8f', 'Teal'], ['#1d6fd8', 'Blue'], ['#7b4fd1', 'Purple'], ['#d6479b', 'Pink'], ['#2b2f3a', 'Charcoal']];
export const DEFAULT_COLOR = '#ff6a2b';

// ---- the settings (config.json), checked: a wrong value falls back to the default instead of breaking the page
export const DEFAULT_CONFIG = {
  live: true, timezone: 'America/New_York',
  pay: { flag: { url: '', price: 1, days: 30 }, sponsor: { url: '', price: 5, minutes: 60 }, refParam: '' },
  fulfilment: 'We review every spot and every hour before it goes live.',
  sale: { label: '' }, dataUrl: '', refreshSeconds: 120,
  // (an offer the owner announces, for example "free with a code": three short texts, all empty unless the settings fill them. It changes no price and opens no payment.)
  promo: { note: '', short: '', code: false },
  // (payHosts: the only sites a payment link that comes from the Desk may lead to. A link in config.json itself is the owner's own build and is not held to this list.)
  // (the list is empty here on purpose: it is read from config.json only, so a settings file that cannot be read never opens a payment link from the Desk)
  desk: { enabled: false, url: '/desk/v1/claims.json', payHosts: [] },
  hours: { fromHour: 8, toHour: 24, days: 7, firstDay: '', leadMinutes: 30 },
  grid: { size: 200, x0: -1400, y1: 3900, edge: 500 },
  billboard: null
};
export function mergeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, D = DEFAULT_CONFIG;
  const pay = r.pay && typeof r.pay === 'object' ? r.pay : {}, f = pay.flag && typeof pay.flag === 'object' ? pay.flag : {}, s = pay.sponsor && typeof pay.sponsor === 'object' ? pay.sponsor : {};
  const hrs = r.hours && typeof r.hours === 'object' ? r.hours : {}, g = r.grid && typeof r.grid === 'object' ? r.grid : {};
  let tz = clean.text(r.timezone, 60) || D.timezone;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch (e) { tz = D.timezone; }   // (an unknown zone name: the default one is used)
  const fromHour = Math.floor(clean.num(hrs.fromHour, 0, 23, D.hours.fromHour));
  let toHour = Math.floor(clean.num(hrs.toHour, 1, 24, D.hours.toHour)); if (toHour <= fromHour) toHour = Math.min(24, fromHour + 1);
  const bb = r.billboard && typeof r.billboard === 'object' ? { x: clean.num(r.billboard.x, -50000, 50000), y: clean.num(r.billboard.y, -50000, 50000), heading: clean.num(r.billboard.heading, -720, 720, 0) } : null;
  return {
    live: r.live !== false, timezone: tz,
    pay: {
      flag: { url: clean.url(typeof f.url === 'string' ? f.url : '', { max: 400 }), price: clean.num(f.price, 0, 100000, D.pay.flag.price), days: Math.floor(clean.num(f.days, 1, 365, D.pay.flag.days)) },
      sponsor: { url: clean.url(typeof s.url === 'string' ? s.url : '', { max: 400 }), price: clean.num(s.price, 0, 100000, D.pay.sponsor.price), minutes: Math.floor(clean.num(s.minutes, 15, 1440, D.pay.sponsor.minutes)) },
      refParam: typeof pay.refParam === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(pay.refParam) ? pay.refParam : ''
    },
    fulfilment: clean.text(r.fulfilment, 240) || D.fulfilment,
    sale: { label: clean.text(r.sale && r.sale.label, 40) },
    promo: { note: clean.text(r.promo && r.promo.note, 200), short: clean.text(r.promo && r.promo.short, 28), code: !!(r.promo && r.promo.code === true) },
    dataUrl: clean.url(typeof r.dataUrl === 'string' ? r.dataUrl : '', { max: 600 }),
    // the owner's Desk (the small back office on this site's OWN address): when it is switched on, the rows and the two payment links come from there first.
    // Its address is a path of this site that ends in .json, never another host.
    desk: { enabled: !!(r.desk && r.desk.enabled === true), url: r.desk && typeof r.desk.url === 'string' && /^\/[A-Za-z0-9_-]+(\/[A-Za-z0-9._-]+)*\.json$/.test(r.desk.url) && r.desk.url.indexOf('..') < 0 ? r.desk.url : D.desk.url,
      // the sites a payment link from the Desk may lead to (exact host names: "www.x.com" and "x.com" are two entries): whoever gets into the Desk can change a link, but not send buyers to a site of their own
      payHosts: r.desk && Array.isArray(r.desk.payHosts) ? r.desk.payHosts.filter(h => typeof h === 'string' && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)).slice(0, 30) : D.desk.payHosts.slice() },
    refreshSeconds: clean.num(r.refreshSeconds, 15, 3600, D.refreshSeconds),
    hours: { fromHour, toHour, days: Math.floor(clean.num(hrs.days, 1, 14, D.hours.days)), firstDay: typeof hrs.firstDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hrs.firstDay) ? hrs.firstDay : '', leadMinutes: clean.num(hrs.leadMinutes, 0, 720, D.hours.leadMinutes) },
    grid: { size: clean.num(g.size, 50, 1000, D.grid.size), x0: clean.num(g.x0, -100000, 100000, D.grid.x0), y1: clean.num(g.y1, -100000, 100000, D.grid.y1), edge: clean.num(g.edge, 0, 5000, D.grid.edge) },
    billboard: bb && isFinite(bb.x) && isFinite(bb.y) ? bb : null
  };
}
export const money = n => (n === 0 ? 'Free' : isFinite(n) ? '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2)) : '');

// ---- clock and zone: every time shown to a visitor is the site's own zone, whatever their device says
const fmtCache = new Map();
function fmt(tz, opts) {
  const key = tz + '|' + JSON.stringify(opts); let f = fmtCache.get(key);
  if (!f) { f = new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: tz }, opts)); fmtCache.set(key, f); }
  return f;
}
export function wallParts(ms, tz) {
  const o = {}; for (const p of fmt(tz, { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' }).formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: o.weekday };
}
const pad2 = n => (n < 10 ? '0' : '') + n;
export const dayIsoOf = (ms, tz) => { const p = wallParts(ms, tz); return p.y + '-' + pad2(p.mo) + '-' + pad2(p.d); };
export function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n)); return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()); }
function zoneLabel(ms, tz) {
  try { const z = fmt(tz, { timeZoneName: 'shortGeneric' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName'); if (z && z.value) return z.value; } catch (e) { /* an engine without the generic name: the plain short name below */ }
  try { const z = fmt(tz, { timeZoneName: 'short' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName'); if (z && z.value) return z.value; } catch (e) { /* no name at all: the zone's own id is used */ }
  return tz;
}
export const fmtClock = (ms, tz) => (isFinite(ms) ? fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(ms)) + ' ' + zoneLabel(ms, tz) : '');   // "3:00 PM ET"
export const fmtHourOnly = (ms, tz) => (isFinite(ms) ? fmt(tz, { hour: 'numeric' }).format(new Date(ms)) : '');                                          // "3 PM"
export const fmtDay = (ms, tz) => (isFinite(ms) ? fmt(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(ms)) : '');              // "Mon, Nov 30"
export const fmtDayShort = (ms, tz) => (isFinite(ms) ? fmt(tz, { weekday: 'short' }).format(new Date(ms)) + ' ' + wallParts(ms, tz).d : '');              // "Mon 30"
export const fmtDate = (ms, tz) => (isFinite(ms) ? fmt(tz, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(ms)) : '');              // "Dec 30, 2026"

// ---- rows: one row of the sheet or of claims.json, made safe. Returns null for anything that is not usable (the caller counts it).
// The table is cleaned without looking at the clock (an expired row is kept here and ignored when it is used), so moving the clock needs no new cleaning.
export const CELL_RE = /^[A-Z]{1,2}[1-9]\d{0,2}$/;
// a spreadsheet shows a date-time with seconds ("11/30/2026 15:00:00", "2026-11-30 15:00:00"); the map's own time reader wants minutes, so seconds written after the minutes are dropped first
// (a time with an offset, like 2026-11-30T15:00:00-05:00, is not touched: it is read as it is)
// (a text longer than any time is not a time: it is not searched at all, so a huge cell cannot keep the pattern busy)
const aTime = (v, tz) => clean.time(typeof v === 'string' && v.length <= 60 ? v.trim().replace(/^(\S+[ T,]+\s*\d{1,2}:\d{2}):\d{2}(\s*[AP]M)?$/i, '$1$2') : (typeof v === 'string' ? '' : v), tz);
export function cleanRow(o, cfg) {
  if (!o || typeof o !== 'object') return null;
  const tz = cfg.timezone, type = clean.text(o.type, 12).toLowerCase();
  if (type !== 'flag' && type !== 'sponsor') return null;
  const status = clean.text(o.status, 16).toLowerCase();
  if (status !== 'approved' && status !== 'pending') return null;   // (anything else is ignored: refunded, rejected, removed, a typo)
  const row = {
    type, status, ref: clean.text(o.ref, 40).replace(/[^A-Za-z0-9_-]/g, ''), cell: '', start: null, end: null, expires: null,
    name: clean.text(o.name, 32), message: clean.text(o.message, type === 'sponsor' ? 80 : 60), emoji: clean.symbol(o.emoji, EMOJI, ''), color: clean.color(o.color, ''), url: clean.url(typeof o.url === 'string' ? o.url : '')
  };
  const s = aTime(o.start, tz), e = aTime(o.end, tz);
  if (type === 'sponsor') {
    if (!isFinite(s) || !isFinite(e) || e <= s || e - s > DAY) return null;   // (both times are needed; a run longer than a day is a mistake)
    row.start = s; row.end = e; row.expires = e;
    if (status === 'approved' && !row.name && !row.message) return null;      // (nothing to show: an approved hour needs words)
  } else {
    const c = clean.text(o.cell, 6).replace(/\s+/g, '').toUpperCase();
    if (!CELL_RE.test(c)) return null;
    row.cell = c;
    if (isFinite(s)) row.start = s;
    if (isFinite(e)) { row.end = e; row.expires = e; }
    if (row.start != null && row.end != null && row.end <= row.start) return null;
    if (row.expires == null && row.start != null) row.expires = row.start + cfg.pay.flag.days * DAY;   // (a spot is for its number of days from its start when no end is written)
  }
  return row;
}
export function cleanRows(list, cfg, max = 2000) {
  if (!Array.isArray(list)) return { rows: [], dropped: 0, over: 0 };
  const rows = []; let dropped = 0; const n = Math.min(list.length, max);
  for (let i = 0; i < n; i++) { const r = cleanRow(list[i], cfg); if (r) rows.push(r); else dropped++; }
  return { rows, dropped, over: Math.max(0, list.length - max) };
}
// a table from outside, as JSON text ({rows: [...]} or a plain list) or as CSV text; returns the raw list, or throws when it is not a table
export function parseTable(text, hint) {
  let t = String(text == null ? '' : text); if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);   // (a leading byte-order mark)
  t = t.trimStart();
  const asJson = hint === 'json' || (hint !== 'csv' && (t.startsWith('{') || t.startsWith('[')));
  if (asJson) { const j = JSON.parse(t); const list = Array.isArray(j) ? j : j && Array.isArray(j.rows) ? j.rows : null; if (!list) throw new Error('no rows in the file'); return list; }
  return clean.parseCsv(t, { maxRows: 6000, maxChars: 1500000 });
}

// ---- the hours. A day is a list of one-hour slots on the clock of the site's zone.
export function dayList(cfg, now) {
  const today = dayIsoOf(now, cfg.timezone), first = cfg.hours.firstDay && cfg.hours.firstDay > today ? cfg.hours.firstDay : today;
  return Array.from({ length: cfg.hours.days }, (_, i) => addDays(first, i));
}
export function daySlots(cfg, iso) {
  const [y, mo, d] = iso.split('-').map(Number), tz = cfg.timezone, out = [];
  const next = addDays(iso, 1).split('-').map(Number);
  for (let h = cfg.hours.fromHour; h < cfg.hours.toHour; h++) {
    const start = clean.wallToMs(y, mo, d, h, 0, tz), end = h + 1 >= 24 ? clean.wallToMs(next[0], next[1], next[2], 0, 0, tz) : clean.wallToMs(y, mo, d, h + 1, 0, tz);
    if (isFinite(start) && isFinite(end) && end > start) out.push({ start, end, hour: h });   // (an hour that does not exist on a clock-change night is left out)
  }
  return out;
}
// who holds [start, end): an approved row beats a pending one; among rows of the same standing the earlier row in the table wins
export function bookingFor(rows, start, end) {
  let best = null;
  for (const r of rows) {
    if (r.type !== 'sponsor' || !(r.start < end && r.end > start)) continue;
    if (!best || (r.status === 'approved' && best.status !== 'approved')) best = r;
  }
  return best;
}
// past (over, or started and not booked), onair (started, approved), booked, held (pending), soon (starts within the lead time: cannot be bought), open
export function slotState(slot, now, cfg, rows) {
  const w = bookingFor(rows, slot.start, slot.end);
  if (slot.end <= now) return 'past';
  if (slot.start <= now) return w && w.status === 'approved' ? 'onair' : 'past';
  if (w) return w.status === 'approved' ? 'booked' : 'held';
  return slot.start - now < cfg.hours.leadMinutes * 60000 ? 'soon' : 'open';
}
export function hoursOf(cfg, rows, now, iso) { return daySlots(cfg, iso).map(s => ({ start: s.start, end: s.end, hour: s.hour, state: slotState(s, now, cfg, rows) })); }
// the sponsor on air now: the approved row whose [start, end) holds now (the earlier row wins an overlap)
export function activeSponsor(rows, now) {
  for (const r of rows) if (r.type === 'sponsor' && r.status === 'approved' && r.start <= now && now < r.end) return r;
  return null;
}
// the next moment something about the hours changes (a row starts or ends, or the clock passes a whole hour of the site's zone), so one timer is enough
export function nextChange(cfg, rows, now) {
  let t = Infinity;
  for (const r of rows) if (r.type === 'sponsor') { if (r.start > now && r.start < t) t = r.start; if (r.end > now && r.end < t) t = r.end; }
  const p = wallParts(now, cfg.timezone), toHourEdge = (60 - p.mi) * 60000 - (now % 60000);   // (up to the next full minute of the zone's hour: zones are whole-hour or half-hour offsets, so this is at most 60 min)
  const hourEdge = now + Math.max(1000, toHourEdge);
  if (hourEdge < t) t = hourEdge;
  return t;
}

// ---- the spots (flags): which cells are held or claimed now
export function flagTable(rows, now) {
  const m = new Map();
  for (const r of rows) {
    if (r.type !== 'flag') continue;
    if (r.expires != null && r.expires <= now) continue;   // (expired: ignored)
    const state = r.status === 'approved' && !(r.start != null && r.start > now) ? 'claimed' : 'held';   // (an approved spot that has not started yet is reserved)
    const cur = m.get(r.cell);
    if (!cur || (state === 'claimed' && cur.state !== 'claimed')) m.set(r.cell, { state, row: r });
  }
  return m;
}

// ---- references and the payment address
const REF_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 32 symbols without 0, O, 1, I: a byte maps onto it with no bias
export const REF_RE = { sponsor: /^NK-S-\d{6}T\d{2}-[A-Z2-9]{3}$/, flag: /^NK-F-[A-Z]{1,2}[1-9]\d{0,2}-[A-Z2-9]{3}$/ };
export function randomChars(n, fill) {
  const a = new Uint8Array(n); (fill || (b => crypto.getRandomValues(b)))(a);
  let s = ''; for (let i = 0; i < n; i++) s += REF_ALPHA[a[i] & 31];
  return s;
}
export function hourKey(startMs, tz) { const p = wallParts(startMs, tz); return String(p.y % 100).padStart(2, '0') + pad2(p.mo) + pad2(p.d) + 'T' + pad2(p.h); }
export function makeRef(type, key, fill) { return (type === 'sponsor' ? 'NK-S-' : 'NK-F-') + key + '-' + randomChars(3, fill); }
export function payUrl(cfg, type, ref) {
  const p = cfg.pay[type === 'sponsor' ? 'sponsor' : 'flag'];
  if (!p || !p.url) return '';
  if (!cfg.pay.refParam || !ref) return p.url;
  try { const u = new URL(p.url); u.searchParams.set(cfg.pay.refParam, ref); return u.href; } catch (e) { return p.url; }   // (an address the browser cannot read again is used as it is)
}

// ---- what a buyer is asked to paste into the payment note
export function sponsorDetails(cfg, d) {
  const tz = cfg.timezone;
  return ['NK15068 sponsor hour', 'Reference: ' + d.ref, 'Hour: ' + fmtDay(d.start, tz) + ', ' + fmtClock(d.start, tz) + ' to ' + fmtClock(d.end, tz), 'Message: ' + d.message, 'Name: ' + d.name,
    'Emoji: ' + (d.emoji || '(none)'), 'Colour: ' + (d.color || DEFAULT_COLOR), 'Link: ' + (d.url || '(none)')].join('\n');
}
export function spotDetails(cfg, d) {
  return ['NK15068 spot', 'Reference: ' + d.ref, 'Spot: ' + d.cell + (d.where ? ' (' + d.where + ')' : ''), 'Message: ' + d.message, 'Name: ' + d.name,
    'Emoji: ' + (d.emoji || '(none)'), 'Colour: ' + (d.color || DEFAULT_COLOR), 'Link: ' + (d.url || '(none)'), 'For: ' + cfg.pay.flag.days + ' days'].join('\n');
}
// a mail address that is safe to put in a mailto: link (one address, no spaces, no angle brackets, no quotes)
export function mailOk(v) { return typeof v === 'string' && v.length <= 80 && /^[^\s@<>"',;:\\()[\]]+@[^\s@<>"',;:\\()[\]]+\.[^\s@<>"',;:\\()[\]]+$/.test(v) ? v : ''; }
export function mailto(addr, subject, body) { return 'mailto:' + addr + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body); }
