// NK15068 hub: the one place where words, links, colours, times and spreadsheet rows from OUTSIDE (a buyer's text, a published sheet, a feed) are made safe before the map shows them.
// Every layer that shows outside content uses these and nothing else. Nothing here builds HTML: callers put the results in with textContent, setAttribute and canvas fillText only.

// zero-width and direction-changing characters, the soft hyphen, joiners and fillers: they hide or reorder text. Listed by number, so no invisible character sits in this file.
const HIDDEN = (() => { const R = [[0xAD, 0xAD], [0x34F, 0x34F], [0x61C, 0x61C], [0x115F, 0x1160], [0x17B4, 0x17B5], [0x180B, 0x180E], [0x200B, 0x200F], [0x202A, 0x202E], [0x2060, 0x206F], [0x3164, 0x3164], [0xFE00, 0xFE0E], [0xFEFF, 0xFEFF], [0xFFA0, 0xFFA0], [0xFFF9, 0xFFFC]]; return new RegExp('[' + R.map(([a, b]) => String.fromCharCode(a) + (b > a ? '-' + String.fromCharCode(b) : '')).join('') + ']', 'g'); })();
// eslint-disable-next-line no-control-regex
const CONTROL = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(0x1F) + String.fromCharCode(0x7F) + '-' + String.fromCharCode(0x9F) + ']', 'g');
// eslint-disable-next-line no-control-regex
const CONTROL_KEEP_BREAK = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(9) + String.fromCharCode(0xB) + '-' + String.fromCharCode(0x1F) + String.fromCharCode(0x7F) + '-' + String.fromCharCode(0x9F) + ']', 'g');

// plain text: normalised, control and hidden characters taken out, white space made single, cut to max CHARACTERS (not half a pair)
export function text(v, max = 80) {
  if (v == null) return '';
  let s = typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean') ? String(v) : '';
  try { s = s.normalize('NFC'); } catch (e) { /* an old engine: leave it */ }
  s = s.replace(CONTROL, ' ').replace(HIDDEN, '').replace(/\s+/g, ' ').trim();
  const cp = Array.from(s);
  return cp.length > max ? cp.slice(0, max).join('').trim() : s;
}
// text that may keep line breaks (a short note): the same, with single blank lines allowed
export function note(v, max = 280) {
  if (v == null || typeof v !== 'string') return '';
  let s = v; try { s = s.normalize('NFC'); } catch (e) { /* as above */ }
  s = s.replace(/\r\n?/g, '\n').replace(CONTROL_KEEP_BREAK, ' ').replace(HIDDEN, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const cp = Array.from(s);
  return cp.length > max ? cp.slice(0, max).join('').trim() : s;
}
// an outside link: https only, no sign-in part, a real-looking host (a dot, no address in numbers, not this machine), no more than max characters. '' when it is anything else.
export function url(v, { max = 200 } = {}) {
  if (typeof v !== 'string') return '';
  const s = v.replace(CONTROL, '').replace(HIDDEN, '').trim();
  if (!s || s.length > max) return '';
  let u; try { u = new URL(s); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  const h = u.hostname.toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) || /^[0-9.]+$/.test(h) || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.test')) return '';
  if (u.port && u.port !== '443') return '';
  return u.href;
}
// the host to show next to a link, so a visitor sees where it goes ("example.com", not the whole address)
export function host(u) { try { return new URL(u).hostname.replace(/^www\./i, ''); } catch (e) { return ''; } }
// a colour as #rrggbb (lower case); #rgb is widened; anything else gives the fallback
export function color(v, fallback = '') {
  if (typeof v !== 'string') return fallback;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  return m ? '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : fallback;
}
// black or white, whichever reads on that colour
export function textColorOn(hex) {
  const c = color(hex, '#808080'), r = parseInt(c.slice(1, 3), 16) / 255, g = parseInt(c.slice(3, 5), 16) / 255, b = parseInt(c.slice(5, 7), 16) / 255;
  const lin = x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.36 ? '#10131a' : '#ffffff';
}
// one symbol from a list the page itself offers (a visitor-supplied symbol that is not on the list gives the fallback)
export function symbol(v, allow, fallback = '') {
  const s = (typeof v === 'string' ? v : '').replace(CONTROL, '').trim();   // (not text(): that takes out the zero-width joiner some symbols are made with)
  return allow.indexOf(s) >= 0 ? s : fallback;
}
// a number inside limits (NaN and anything else give the fallback)
export function num(v, min, max, fallback = NaN) { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return isFinite(n) && n >= min && n <= max ? n : fallback; }

// ---- times. Two forms are read: ISO with an offset ("2026-11-30T15:00:00-05:00", or ...Z), and plain local wall time in the site's time zone
// ("2026-11-30 15:00", "2026-11-30 3:00 PM", "11/30/2026 3:00 PM"). The result is milliseconds since 1970, or NaN.
function zoneOffsetMs(ms, tz) {   // how far the zone's wall clock is ahead of UTC at that instant
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function wallToMs(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  let ms = guess - zoneOffsetMs(guess, tz); ms = guess - zoneOffsetMs(ms, tz);   // (twice: the offset at the answer, not at the guess, decides across a clock change)
  const back = new Date(ms), chk = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(back);
  const q = {}; for (const x of chk) q[x.type] = +x.value;
  return q.year === y && q.month === mo && q.day === d && q.hour % 24 === h && q.minute === mi ? ms : NaN;   // (a wall time that does not exist, 2:30 on a spring-forward night, is refused)
}
export function time(v, tz = 'America/New_York') {
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : NaN;
  if (typeof v !== 'string') return NaN;
  const s = v.trim();
  if (!s || s.length > 40) return NaN;
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.exec(s);
  if (m) { const off = m[7].toUpperCase() === 'Z' ? 0 : (m[7][0] === '-' ? -1 : 1) * (parseInt(m[7].slice(1, 3), 10) * 60 + parseInt(m[7].slice(-2), 10)); const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - off * 60000; return validParts(+m[1], +m[2], +m[3], +m[4], +m[5]) ? t : NaN; }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i.exec(s);
  let y, mo, d, h, mi, ap;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; h = +m[4]; mi = +m[5]; ap = m[6]; }
  else { m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ ,]+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i.exec(s); if (!m) return NaN; mo = +m[1]; d = +m[2]; y = +m[3]; h = +m[4]; mi = +m[5]; ap = m[6]; }
  if (ap) { if (h < 1 || h > 12) return NaN; h = h % 12 + (ap.toUpperCase() === 'PM' ? 12 : 0); }
  if (!validParts(y, mo, d, h, mi)) return NaN;
  try { return wallToMs(y, mo, d, h, mi, tz); } catch (e) { return NaN; }
}
function validParts(y, mo, d, h, mi) {
  if (!(y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return false;
  const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
// "Mon 3:00 PM" in the site's zone (always the zone's time, never the visitor's, so a booked hour reads the same everywhere); opts picks the parts
export function when(ms, tz = 'America/New_York', opts = { weekday: 'short', hour: 'numeric', minute: '2-digit' }) {
  if (!isFinite(ms)) return '';
  try { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: tz }, opts)).format(new Date(ms)); } catch (e) { return ''; }
}
// "5 min ago", "2 h ago", "Yesterday": for things that are happening now
export function ago(ms, now = Date.now()) {
  if (!isFinite(ms)) return '';
  const s = Math.round((now - ms) / 1000);
  if (s < -90) return 'soon';
  if (s < 90) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  if (s < 172800) return 'yesterday';
  return Math.round(s / 86400) + ' days ago';
}

// ---- CSV (RFC 4180: quotes, doubled quotes, commas and line breaks inside quotes, CRLF, a leading byte-order mark). The first row names the columns (lower case, trimmed);
// a row comes back as an object. Limits: rows, columns and characters, so a huge or hostile file cannot hang the page.
export function parseCsv(input, { maxRows = 2000, maxCols = 40, maxChars = 600000 } = {}) {
  if (typeof input !== 'string') return [];
  if (input.length > maxChars) throw new Error('the table is too big');
  let s = input.charCodeAt(0) === 0xFEFF ? input.slice(1) : input;   // (a leading byte-order mark)
  const rows = []; let row = [], cell = '', q = false, i = 0;
  const endCell = () => { if (row.length < maxCols) row.push(cell); cell = ''; };
  const endRow = () => { endCell(); if (row.some(c => c.trim() !== '')) rows.push(row); row = []; if (rows.length > maxRows + 1) throw new Error('the table has too many rows'); };
  while (i < s.length) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += ch; i++; continue; }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === ',') { endCell(); i++; continue; }
    if (ch === '\r') { endRow(); i += s[i + 1] === '\n' ? 2 : 1; continue; }
    if (ch === '\n') { endRow(); i++; continue; }
    cell += ch; i++;
  }
  if (cell !== '' || row.length) endRow();
  if (!rows.length) return [];
  const head = rows[0].map(h => text(h, 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, ''));
  return rows.slice(1).map(r => { const o = {}; head.forEach((h, k) => { if (h && !(h in o)) o[h] = r[k] != null ? r[k] : ''; }); return o; });
}

// ---- fetching: only https, only hosts the caller lists (or this site), no cookies, no referrer, a time limit and a size limit.
export async function fetchText(address, { timeoutMs = 8000, allow = [], maxBytes = 600000, accept = '*/*' } = {}) {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  const u = new URL(address, base);
  const same = u.origin === new URL(base).origin;
  if (!same) {
    if (u.protocol !== 'https:') throw new Error('only https');
    if (!allow.some(h => u.hostname === h || (h.startsWith('*.') && u.hostname.endsWith(h.slice(1))))) throw new Error('that host is not on the list');
  }
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : 0;
  try {
    const r = await fetch(u.href, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', headers: { Accept: accept }, signal: ctl ? ctl.signal : undefined });
    if (!r.ok) throw new Error('answered ' + r.status);
    const len = Number(r.headers.get('content-length')); if (len && len > maxBytes) throw new Error('too big');
    // the answer is read piece by piece and given up on as soon as it passes the limit: one that hides its size, or unpacks into something huge, is never held whole
    const reader = r.body && typeof r.body.getReader === 'function' && typeof TextDecoder !== 'undefined' ? r.body.getReader() : null;
    if (!reader) { const whole = await r.text(); if (whole.length > maxBytes) throw new Error('too big'); return whole; }
    const dec = new TextDecoder(); let t = '', n = 0;
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      n += part.value.byteLength;
      if (n > maxBytes) { try { await reader.cancel(); } catch (e) { /* the sender went away: nothing to cancel */ } throw new Error('too big'); }
      t += dec.decode(part.value, { stream: true });
    }
    return t + dec.decode();
  } finally { if (timer) clearTimeout(timer); }
}
export async function fetchJson(address, opts = {}) { return JSON.parse(await fetchText(address, Object.assign({ accept: 'application/json' }, opts))); }

// ---- where a visitor can tell the site about a mistake: a mailto when the site has a contact email, else a link to its public correction form (the site's own
// GitHub issue form, with the subject filled in as the title); null when it has neither (the caller then shows no link rather than a dead one)
export function reportHref(site, subject = '', body = '') {
  const email = site && typeof site.contactEmail === 'string' ? site.contactEmail.trim() : '';
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return 'mailto:' + email + '?subject=' + encodeURIComponent(text(subject, 120)) + (body ? '&body=' + encodeURIComponent(note(body, 600)) : '');
  const u = url(site && site.contactUrl, { max: 300 });
  if (!u) return null;
  try { const x = new URL(u); if (subject) x.searchParams.set('title', text(subject, 120)); return x.href; } catch (e) { return null; }
}