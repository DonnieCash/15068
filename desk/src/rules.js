// NK15068 Desk: what a live item, a claim, a setting, a hide list and a visitor's message may contain.
// Pure functions: no network, no storage and no clock in here (the caller passes "now"), so every rule can be tested alone.
// The map cleans and judges every row again (site/hub/pulse/model.js, site/hub/market/model.js). The checks here exist to give
// the owner a clear answer in plain words, and to keep anything unsafe out of the database. They are not the last line of defence.

// ====================================================================================================================
// Part 1. Cleaning. COPIED from the map's own file site/hub/lib/clean.js (text, note, url, color, symbol, num, time and
// the helpers time needs), because the Worker cannot import the site's files at run time. Keep the two in step: the
// test page (desk/test/tests.js, group "copies") compares these copies with the originals on many inputs.
// ====================================================================================================================

// zero-width and direction-changing characters, the soft hyphen, joiners and fillers: they hide or reorder text. Listed by number, so no invisible character sits in this file.
const HIDDEN = (() => { const R = [[0xAD, 0xAD], [0x34F, 0x34F], [0x61C, 0x61C], [0x115F, 0x1160], [0x17B4, 0x17B5], [0x180B, 0x180E], [0x200B, 0x200F], [0x202A, 0x202E], [0x2060, 0x206F], [0x3164, 0x3164], [0xFE00, 0xFE0E], [0xFEFF, 0xFEFF], [0xFFA0, 0xFFA0], [0xFFF9, 0xFFFC]]; return new RegExp('[' + R.map(([a, b]) => String.fromCharCode(a) + (b > a ? '-' + String.fromCharCode(b) : '')).join('') + ']', 'g'); })();
const CONTROL = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(0x1F) + String.fromCharCode(0x7F) + '-' + String.fromCharCode(0x9F) + ']', 'g');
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
// a colour as #rrggbb (lower case); #rgb is widened; anything else gives the fallback
export function color(v, fallback = '') {
  if (typeof v !== 'string') return fallback;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  return m ? '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : fallback;
}
// one symbol from a list the page itself offers (a symbol that is not on the list gives the fallback)
export function symbol(v, allow, fallback = '') {
  const s = (typeof v === 'string' ? v : '').replace(CONTROL, '').trim();
  return allow.indexOf(s) >= 0 ? s : fallback;
}
// a number inside limits (NaN and anything else give the fallback)
export function num(v, min, max, fallback = NaN) { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return isFinite(n) && n >= min && n <= max ? n : fallback; }

// ---- times. Two forms are read: ISO with an offset ("2026-11-30T15:00:00-05:00", or ...Z), and plain local wall time in the site's time zone
// ("2026-11-30 15:00", "2026-11-30 3:00 PM", "11/30/2026 3:00 PM"). The result is milliseconds since 1970, or NaN.
// The one change from the original: the two clocks of a zone are made once and kept (the original makes them on every
// call). Making one costs far more than using it, a Worker has little CPU time, and the list of items reads many times.
const zoneClocks = new Map();
function zoneClock(tz, exact) {
  const key = tz + (exact ? '|exact' : '|check');
  if (!zoneClocks.has(key)) {
    zoneClocks.set(key, new Intl.DateTimeFormat('en-US', exact
      ? { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }
      : { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  }
  return zoneClocks.get(key);
}
// how far the zone's wall clock is ahead of UTC at that instant
function zoneOffsetMs(ms, tz) {
  const p = {}; for (const x of zoneClock(tz, true).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function wallToMs(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  // twice: the offset at the answer, not at the guess, decides across a clock change
  let ms = guess - zoneOffsetMs(guess, tz); ms = guess - zoneOffsetMs(ms, tz);
  const back = new Date(ms), chk = zoneClock(tz, false).formatToParts(back);
  const q = {}; for (const x of chk) q[x.type] = +x.value;
  // a wall time that does not exist (2:30 on a spring-forward night) is refused
  return q.year === y && q.month === mo && q.day === d && q.hour % 24 === h && q.minute === mi ? ms : NaN;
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

// ====================================================================================================================
// Part 2. The map's own lists, COPIED so the Desk says beforehand what the map will do.
// ====================================================================================================================

// From site/hub/pulse/model.js: KINDS without "river" (the gauge feed) and "pet" (the pets board), then STATUSES without
// the three pet words, VERIFIED and PRECISION as they stand.
export const KINDS = ['news', 'incident', 'sports', 'weather', 'event', 'notice'];
export const STATUSES = ['live', 'final', 'scheduled', 'update', 'resolved'];
export const VERIFIED = ['official', 'confirmed', 'unverified'];
export const PRECISION = ['exact', 'block', 'area'];

// From site/hub/pulse/model.js, the held-back word lists: the constants MEDICAL, PERSON and PLATE (used by its exported
// incidentHold) and EMERGENCY (used inside normaliseRow). An incident with a MEDICAL, PERSON or PLATE match is held back
// by the map; a notice or an event with an EMERGENCY match and no verified mark is held back too.
const MEDICAL = /\b(injur\w*|hospital\w*|transported|ambulance|paramedic\w*|ems|unresponsive|cpr|overdos\w*|fatal\w*|deceased|dead|death|died|body|bodies|victim\w*|critical condition|stabb\w*|shot|shooting|gunshot|wounded|suicid\w*|trapped)\b/i;
const PERSON = /\b(?:\d{1,3}[- ]?(?:year|yr)s?[- ]?old|aged? \d{1,3}|license plate|licence plate|plate number|tag number)\b|\b(?:mr|mrs|ms)\.\s/i;
const PLATE = /\b[A-Z]{3}[ -]?\d{4}\b/;
const EMERGENCY = /\b(fire|smoke|crash|collision|accident|shooting|explosion|gas leak|evacuat\w*|hazmat|rescue|police activity|standoff|power outage|outage|water main|road closure|closure)\b/i;

// Why the map would hold an incident's words back: { kind: 'medical' | 'personal' | '', word: what was found }.
// Same tests, in the same order, as incidentHold in site/hub/pulse/model.js.
export function incidentHold(words) {
  const t = String(words || '');
  let m = MEDICAL.exec(t);
  if (m) return { kind: 'medical', word: m[0] };
  m = PERSON.exec(t) || PLATE.exec(t);
  if (m) return { kind: 'personal', word: m[0].trim() };
  return { kind: '', word: '' };
}
export const readsLikeEmergency = words => EMERGENCY.test(String(words || ''));

// From site/hub/market/model.js: EMOJI_TABLE (the 30 symbols a buyer may pick, by number, with the name a screen reader
// says), SWATCHES (the eight colours of the picker) and CELL_RE (the name of a 200 m square).
const EMOJI_TABLE = [
  [0x1F6A9, 'flag'], [0x2B50, 'star'], [0x1F355, 'pizza'], [0x2615, 'coffee'], [0x1F354, 'burger'], [0x1F36A, 'cookie'], [0x1F366, 'ice cream'], [0x1F3E0, 'house'],
  [0x1F527, 'wrench'], [0x1F697, 'car'], [0x1F6B2, 'bicycle'], [0x1F4DA, 'books'], [0x1F3A8, 'paint palette'], [0x1F3B5, 'music note'], [0x26BD, 'soccer ball'], [0x1F3C8, 'football'],
  [0x1F3C0, 'basketball'], [0x26BE, 'baseball'], [0x1F338, 'blossom'], [0x1F333, 'tree'], [0x1F436, 'dog'], [0x1F431, 'cat'], [0x1F4A1, 'light bulb'], [0x2728, 'sparkles'],
  [0x1F389, 'party popper'], [0x1F499, 'blue heart'], [0x1F680, 'rocket'], [0x1F3AE, 'video game'], [0x1F4F7, 'camera'], [0x1F488, 'barber pole']
];
export const EMOJI = EMOJI_TABLE.map(([c]) => String.fromCodePoint(c));
export const EMOJI_NAMES = EMOJI_TABLE.map(([, n]) => n);
export const SWATCHES = [['#ff6a2b', 'Orange'], ['#e63946', 'Red'], ['#f4b400', 'Gold'], ['#2a9d8f', 'Teal'], ['#1d6fd8', 'Blue'], ['#7b4fd1', 'Purple'], ['#d6479b', 'Pink'], ['#2b2f3a', 'Charcoal']];
export const CELL_RE = /^[A-Z]{1,2}[1-9]\d{0,2}$/;
// a spreadsheet shows a date-time with seconds ("11/30/2026 15:00:00"); the time reader wants minutes, so seconds written
// after the minutes are dropped first (aTime in site/hub/market/model.js; a time with an offset is not touched)
// (only a short text is looked at: no time is longer than 40 characters, and the pattern must never be run over pages of text)
const sheetTime = (v, tz) => time(typeof v === 'string' && v.length <= 60 ? v.trim().replace(/^(\S+[ T,]+\s*\d{1,2}:\d{2}):\d{2}(\s*[AP]M)?$/i, '$1$2') : v, tz);

// ====================================================================================================================
// Part 3. The Desk's own rules.
// ====================================================================================================================

export const TZ = 'America/New_York';
const HOUR = 3600000, DAY = 24 * HOUR, SKEW = 5 * 60000;
// the years the time reader accepts (2000 to 2100), as milliseconds: a number outside is not a usable time
const FIRST_MS = Date.UTC(2000, 0, 1), LAST_MS = Date.UTC(2101, 0, 1);

export const ITEM_ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
export const HIDE_ID = /^[a-z0-9][a-z0-9-]{2,119}$/;
export const LIMITS = { items: 500, hidden: 500, claims: 2000, inbox: 2000, publicItems: 200 };
// the columns of the map's events file that the Desk keeps, in the map's order
export const ITEM_COLUMNS = ['kind', 'id', 'title', 'summary', 'time', 'until', 'status', 'place', 'lat', 'lon', 'precision', 'source', 'source_url', 'verified', 'sport', 'home', 'home_score', 'away', 'away_score', 'period', 'venue'];
export const CLAIM_COLUMNS = ['type', 'ref', 'cell', 'start', 'end', 'name', 'message', 'emoji', 'color', 'url', 'note'];
export const CLAIM_STATUSES = ['approved', 'pending', 'removed', 'refunded', 'rejected'];
// (idea: what a visitor would put on the town billboard, sent from the map's "your five minutes" form)
export const TIP_KINDS = ['correction', 'tip', 'booking', 'idea', 'other'];
const TIP_COLUMNS = ['kind', 'text', 'ref', 'item', 'contact', 'website'];
const SCORE_COLUMNS = ['sport', 'home', 'home_score', 'away', 'away_score', 'period', 'venue'];

// Every sentence the Desk says about a row, in one place, so a test can look for each one and nothing drifts.
// A sentence about a published item says what the map will do with it.
export const SAY = {
  notRow: 'This is not a row. Send the columns as one object.',
  unknownColumn: name => 'The Desk does not keep a column called "' + name + '". Take it out.',
  notText: label => label + ' must be plain words or a number.',
  tooLong: (label, n, max) => label + ' is too long: ' + n + ' characters, and the most is ' + max + '. Shorten it.',
  choice: (label, list) => label + ' must be one of: ' + list.join(', ') + ' (or empty).',
  badNumber: (label, min, max, whole) => label + ' must be a ' + (whole ? 'whole ' : '') + 'number from ' + min + ' to ' + max + '.',
  kind: 'Choose what it is: news, incident, sports, weather, event or notice.',
  noTitle: 'Give it a title (up to 120 characters).',
  idMismatch: 'Leave the id out of the row: the address of the request names it.',
  badLink: label => label + ' must be empty or a full https address, like https://example.com/page.',
  scoreOnly: label => label + ' is only for a score (kind: sports). Take it out or change the kind.',
  noTime: 'It has no time. The map will drop this row. Write the time like 2026-11-30 3:00 PM (Eastern time).',
  timeUnreadable: 'The time could not be read. The map will drop this row. Write it like 2026-11-30 3:00 PM (Eastern time).',
  untilUnreadable: 'The end time could not be read. The map will ignore it and use its usual length.',
  untilBeforeTime: 'The end is not after the start. The map will ignore the end and use its usual length.',
  future: 'The time is in the future. The map holds back a story or an incident until its time comes.',
  newsSource: 'A story needs a source (the name of who said it). The map drops a story without a source.',
  incidentSource: 'An incident needs a source (who said it). The map holds back an incident without one.',
  incidentVerified: 'Mark it official or confirmed. The map holds back an incident that is not official or confirmed.',
  medical: word => 'The map holds back an incident with medical or personal detail. Medical detail found: "' + word + '". Write it again without that.',
  personal: word => 'The map holds back an incident with medical or personal detail. Personal detail found: "' + word + '" (an age, Mr. or Mrs., or a licence plate). Write it again without that.',
  noPlace: 'It has no place. The map will list it as "Location not placed". Give two cross streets (Fifth Avenue and 9th Street) or a place name, or a position.',
  streetAlone: 'The place looks like one street, and a street name alone is not placed. Give two cross streets (Fifth Avenue and 9th Street) or a place name, or a position.',
  halfPosition: 'Give both lat and lon, or neither. The map uses a position only when it has both.',
  emergency: 'This reads like an emergency. The map holds back a notice or an event like that unless it is marked official or confirmed. Better: add it as an incident with its source.',
  scoreSummary: 'The map does not show the summary of a score. Use the teams and the numbers.',
  halfScore: 'Give both numbers or neither. The map shows a score only when it has both.',
  teams: 'Give both teams. Without them the map shows only the title.',
  longId: 'The map reads only the first 60 characters of an id. Use a shorter one.',
  claimType: 'Choose what was bought: sponsor (an hour) or flag (a map spot).',
  claimStatus: 'The status must be one of: approved, pending, removed, refunded, rejected.',
  claimRef: 'A reference has only letters, numbers, - and _ (up to 40 characters).',
  sponsorTimes: 'A sponsor hour needs a start and an end, like 2026-11-30 3:00 PM and 2026-11-30 4:00 PM (Eastern time).',
  sponsorOrder: 'The end of the hour must be after its start.',
  sponsorLong: 'A sponsor booking is at most 24 hours long. The map drops a longer one.',
  sponsorCell: 'A sponsor hour has no square. Leave the square empty.',
  flagCell: 'A map spot needs its square, like K12.',
  flagTime: 'A time of this spot could not be read. Write it like 2026-11-30 3:00 PM (Eastern time), or leave it empty.',
  flagOrder: 'The end of the spot must be after its start.',
  claimEmoji: 'Pick one of the 30 symbols, or none.',
  claimColor: 'The colour must be empty or like #ff6a2b.',
  claimWords: 'An approved hour needs a name or a message. The map shows nothing for an hour without words.',
  settingsShape: 'Send the three links: pay.sponsor.url, pay.flag.url and tip.url.',
  hideShape: 'Send the hidden ids as a list: { "ids": [ ... ] }.',
  hideMany: 'At most 500 rows can be hidden.',
  hideId: 'An id in the list is not the id of a board row.',
  tipKind: 'Choose what your message is about.',
  tipShort: 'Please write at least 10 characters.',
  tipLong: n => 'Your message is too long: ' + n + ' characters, and the most is 2,000. Please shorten it.',
  tipWords: 'The message must be plain words.',
  inboxState: 'The state must be "done" or "new".'
};

const has = Object.prototype.hasOwnProperty;
// only a value the row itself carries is read: never one inherited from Object (constructor, toString, ...)
const own = (o, k) => (has.call(o, k) ? o[k] : undefined);
const isRow = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWords = v => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
const empty = v => v == null || (typeof v === 'string' && v.trim() === '');
const count = s => Array.from(s).length;

function unknownColumns(raw, allowed, fatal) {
  const extra = Object.keys(raw).filter(k => !allowed.includes(k)).slice(0, 5);
  for (const k of extra) fatal.push(SAY.unknownColumn(text(k, 40)));
}
// cleaned words of one column; a wrong type or too many characters is refused (never cut silently)
function readWords(raw, key, label, max, fatal) {
  const v = own(raw, key);
  if (v == null) return '';
  if (!isWords(v)) { fatal.push(SAY.notText(label)); return ''; }
  const s = text(v, 100000), n = count(s);
  if (n > max) { fatal.push(SAY.tooLong(label, n, max)); return ''; }
  return s;
}
function readChoice(raw, key, label, list, fatal) {
  const s = readWords(raw, key, label, 24, fatal).toLowerCase();
  if (s && !list.includes(s)) { fatal.push(SAY.choice(label, list)); return ''; }
  return s;
}
// a number, or null when the column is empty; a value that is there but unusable is refused
function readNumber(raw, key, label, min, max, whole, fatal) {
  const v = own(raw, key);
  if (empty(v)) return null;
  const n = (typeof v === 'number' || typeof v === 'string') ? num(v, min, max) : NaN;
  if (!isFinite(n) || (whole && !Number.isInteger(n))) { fatal.push(SAY.badNumber(label, min, max, whole)); return null; }
  return n;
}
function readLink(raw, key, label, max, fatal) {
  const v = own(raw, key);
  if (empty(v)) return '';
  const u = url(v, { max });
  if (!u) fatal.push(SAY.badLink(label));
  return u;
}

// The zone's wall clock with its offset: "2026-11-30T15:04:00-05:00". The map reads this form as it is, it cannot be
// misread in another zone, and its first 16 characters are what a date-and-time field of a form wants.
export function isoInZone(ms, tz = TZ) {
  const off = zoneOffsetMs(ms, tz), d = new Date(Math.floor(ms / 1000) * 1000 + off), p = n => String(n).padStart(2, '0');
  const a = Math.abs(off) / 60000;
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + 'T' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds())
    + (off < 0 ? '-' : '+') + p(Math.floor(a / 60)) + ':' + p(a % 60);
}
// One time column: { words (what is stored), ms (null when empty or unreadable), bad (there, but unreadable) }.
// A readable time is stored in the one form above; an unreadable one keeps the owner's words so a draft loses nothing.
function readWhen(raw, key, label, tz, fatal, reader = time) {
  const v = own(raw, key);
  if (empty(v)) return { words: '', ms: null, bad: false };
  if (typeof v !== 'string' && typeof v !== 'number') { fatal.push(SAY.notText(label)); return { words: '', ms: null, bad: true }; }
  const ms = reader(v, tz);
  if (isFinite(ms) && ms >= FIRST_MS && ms < LAST_MS) return { words: isoInZone(ms, tz), ms, bad: false };
  return { words: text(v, 40), ms: null, bad: true };
}
// the columns in the given order, empty ones left out
function pack(values, columns) {
  const row = {};
  for (const k of columns) { const v = values[k]; if (v != null && v !== '') row[k] = v; }
  return row;
}

// ---- a live item
function readItemWords(raw, fatal) {
  const v = {};
  v.kind = readWords(raw, 'kind', 'The kind', 24, fatal).toLowerCase();
  if (!KINDS.includes(v.kind)) { fatal.push(SAY.kind); v.kind = ''; }
  v.title = readWords(raw, 'title', 'The title', 120, fatal);
  if (!v.title && !fatal.some(f => f.startsWith('The title'))) fatal.push(SAY.noTitle);
  v.summary = readWords(raw, 'summary', 'The summary', 280, fatal);
  v.place = readWords(raw, 'place', 'The place', 100, fatal);
  v.source = readWords(raw, 'source', 'The source', 60, fatal);
  v.source_url = readLink(raw, 'source_url', 'The link', 300, fatal);
  v.status = readChoice(raw, 'status', 'The status', STATUSES, fatal);
  v.verified = readChoice(raw, 'verified', 'The verified mark', VERIFIED, fatal);
  v.precision = readChoice(raw, 'precision', 'The precision', PRECISION, fatal);
  return v;
}
function readScore(raw, v, fatal) {
  if (v.kind !== 'sports') {
    // a team or a number on a story is a slip: the map would drop it without a word
    for (const k of SCORE_COLUMNS) if (!empty(own(raw, k))) fatal.push(SAY.scoreOnly('The column "' + k + '"'));
    return;
  }
  v.sport = readWords(raw, 'sport', 'The sport', 24, fatal);
  v.home = readWords(raw, 'home', 'The home team', 40, fatal);
  v.away = readWords(raw, 'away', 'The away team', 40, fatal);
  v.period = readWords(raw, 'period', 'The period', 24, fatal);
  v.venue = readWords(raw, 'venue', 'The venue', 60, fatal);
  v.home_score = readNumber(raw, 'home_score', 'The home score', 0, 999, true, fatal);
  v.away_score = readNumber(raw, 'away_score', 'The away score', 0, 999, true, fatal);
}
const STREET_END = /\b(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Way|Ct|Court|Pl|Place|Alley|Ter|Terrace|Sq|Square|Hwy|Highway|Pike)\.?$/i;
const CROSS = /\s(?:and|at)\s|&/i;
function incidentProblems(v, p) {
  if (!v.source) p.push(SAY.incidentSource);
  if (v.verified !== 'official' && v.verified !== 'confirmed') p.push(SAY.incidentVerified);
  const hold = incidentHold(v.title + ' ' + v.summary + ' ' + v.place);
  if (hold.kind === 'medical') p.push(SAY.medical(hold.word));
  if (hold.kind === 'personal') p.push(SAY.personal(hold.word));
  if (v.lat != null && v.lon != null) return;
  if (!v.place) p.push(SAY.noPlace);
  else if (STREET_END.test(v.place) && !CROSS.test(v.place)) p.push(SAY.streetAlone);
}
function scoreProblems(v, p) {
  if (v.summary) p.push(SAY.scoreSummary);
  if ((v.home_score == null) !== (v.away_score == null)) p.push(SAY.halfScore);
  if (!v.home || !v.away) p.push(SAY.teams);
}
// what the map will do with a row that can be stored: each sentence names the consequence
function judgeItem(v, t, now) {
  const p = [];
  if (t.time.bad) p.push(SAY.timeUnreadable); else if (t.time.ms == null) p.push(SAY.noTime);
  if (t.until.bad) p.push(SAY.untilUnreadable);
  else if (t.until.ms != null && t.time.ms != null && t.until.ms <= t.time.ms) p.push(SAY.untilBeforeTime);
  if (v.kind === 'news' && !v.source) p.push(SAY.newsSource);
  if (v.kind === 'incident') incidentProblems(v, p);
  if (v.kind === 'sports') scoreProblems(v, p);
  const marked = v.verified === 'official' || v.verified === 'confirmed';
  if ((v.kind === 'notice' || v.kind === 'event') && !marked && readsLikeEmergency(v.title + ' ' + v.summary)) p.push(SAY.emergency);
  if ((v.kind === 'news' || v.kind === 'incident') && t.time.ms != null && isFinite(now) && t.time.ms > now + SKEW) p.push(SAY.future);
  if ((v.lat == null) !== (v.lon == null)) p.push(SAY.halfPosition);
  return p;
}
// A row for the items table. o: { now (ms), tz, id (the id in the address, when one is known) }.
// Returns { row (cleaned, without its id), kind, time, until (ms or null), fatal (it cannot be stored), problems (it can) }.
export function checkItem(raw, o = {}) {
  const tz = o.tz || TZ, fatal = [];
  if (!isRow(raw)) return { row: {}, kind: '', time: null, until: null, fatal: [SAY.notRow], problems: [] };
  unknownColumns(raw, ITEM_COLUMNS, fatal);
  const rowId = own(raw, 'id');
  if (!empty(rowId) && rowId !== o.id) fatal.push(SAY.idMismatch);
  const v = readItemWords(raw, fatal);
  const t = { time: readWhen(raw, 'time', 'The time', tz, fatal), until: readWhen(raw, 'until', 'The end time', tz, fatal) };
  v.time = t.time.words; v.until = t.until.words;
  v.lat = readNumber(raw, 'lat', 'The latitude (lat)', 39.5, 41.5, false, fatal);
  v.lon = readNumber(raw, 'lon', 'The longitude (lon)', -80.7, -78.8, false, fatal);
  readScore(raw, v, fatal);
  const problems = fatal.length ? [] : judgeItem(v, t, o.now);
  if (!fatal.length && typeof o.id === 'string' && o.id.length > 60) problems.push(SAY.longId);
  return { row: pack(v, ITEM_COLUMNS.filter(k => k !== 'id')), kind: v.kind, time: t.time.ms, until: t.until.ms, fatal, problems };
}
// the row as the map's events file carries it: the map's column names in the map's order, empty columns left out
export function publicItem(id, row) {
  return pack(Object.assign({}, isRow(row) ? row : {}, { id }), ITEM_COLUMNS);
}
// when a published item stops being current, for the daily clean-up: its end, or 30 days after its time (null: no time at all)
export function itemEnd(row, tz = TZ) {
  const r = isRow(row) ? row : {}, until = time(own(r, 'until'), tz), start = time(own(r, 'time'), tz);
  if (isFinite(until)) return until;
  return isFinite(start) ? start + 30 * DAY : null;
}

// ---- a claim (a sponsor hour or a map spot)
function sponsorTimes(v, s, e, fatal) {
  if (v.cell) fatal.push(SAY.sponsorCell);
  if (s.ms == null || e.ms == null) { fatal.push(SAY.sponsorTimes); return; }
  if (e.ms <= s.ms) fatal.push(SAY.sponsorOrder);
  else if (e.ms - s.ms > DAY) fatal.push(SAY.sponsorLong);
}
function flagTimes(v, s, e, fatal) {
  v.cell = v.cell.replace(/\s+/g, '').toUpperCase();
  if (!CELL_RE.test(v.cell)) fatal.push(SAY.flagCell);
  if (s.bad || e.bad) fatal.push(SAY.flagTime);
  else if (s.ms != null && e.ms != null && e.ms <= s.ms) fatal.push(SAY.flagOrder);
}
function readClaimLook(raw, v, fatal) {
  const emoji = own(raw, 'emoji'), col = own(raw, 'color');
  v.emoji = empty(emoji) ? '' : symbol(emoji, EMOJI, '');
  if (!empty(emoji) && !v.emoji) fatal.push(SAY.claimEmoji);
  v.color = empty(col) ? '' : color(col, '');
  if (!empty(col) && !v.color) fatal.push(SAY.claimColor);
  v.url = readLink(raw, 'url', 'The link', 200, fatal);
}
function readClaimNote(raw, fatal) {
  const v = own(raw, 'note');
  if (v == null) return '';
  if (typeof v !== 'string') { fatal.push(SAY.notText('The note')); return ''; }
  const s = note(v, 100000), n = count(s);
  if (n > 280) { fatal.push(SAY.tooLong('The note', n, 280)); return ''; }
  return s;
}
// A row for the claims table. Returns { status, row (cleaned), fatal }. A claim has no "draft": what the map would drop
// without a word is refused here, so "approved" never means "invisible".
export function checkClaim(rawStatus, raw, o = {}) {
  const tz = o.tz || TZ, fatal = [];
  const status = typeof rawStatus === 'string' ? text(rawStatus, 16).toLowerCase() : '';
  if (!CLAIM_STATUSES.includes(status)) fatal.push(SAY.claimStatus);
  if (!isRow(raw)) return { status, row: {}, fatal: fatal.concat(SAY.notRow) };
  unknownColumns(raw, CLAIM_COLUMNS, fatal);
  const v = {};
  v.type = readWords(raw, 'type', 'The type', 12, fatal).toLowerCase();
  if (v.type !== 'sponsor' && v.type !== 'flag') { fatal.push(SAY.claimType); return { status, row: {}, fatal }; }
  v.ref = readWords(raw, 'ref', 'The reference', 40, fatal);
  if (/[^A-Za-z0-9_-]/.test(v.ref)) fatal.push(SAY.claimRef);
  v.cell = readWords(raw, 'cell', 'The square', 6, fatal);
  const s = readWhen(raw, 'start', 'The start', tz, fatal, sheetTime), e = readWhen(raw, 'end', 'The end', tz, fatal, sheetTime);
  v.start = s.words; v.end = e.words;
  if (v.type === 'sponsor') sponsorTimes(v, s, e, fatal); else flagTimes(v, s, e, fatal);
  v.name = readWords(raw, 'name', 'The name', 32, fatal);
  v.message = readWords(raw, 'message', 'The message', v.type === 'sponsor' ? 80 : 60, fatal);
  readClaimLook(raw, v, fatal);
  v.note = readClaimNote(raw, fatal);
  if (v.type === 'sponsor' && status === 'approved' && !v.name && !v.message) fatal.push(SAY.claimWords);
  return { status, row: pack(v, CLAIM_COLUMNS), fatal };
}
// What the public file carries for one claim, or null. An approved row carries every public column. A pending row only
// reserves its hour or its square: type, cell, start, end, status and none of the words. The note is never sent.
export function publicClaim(status, row) {
  const r = isRow(row) ? row : {}, s = k => (typeof own(r, k) === 'string' ? own(r, k) : '');
  if (status === 'pending') return { type: s('type'), cell: s('cell'), start: s('start'), end: s('end'), status };
  if (status !== 'approved') return null;
  return { type: s('type'), ref: s('ref'), cell: s('cell'), start: s('start'), end: s('end'), name: s('name'), message: s('message'), emoji: s('emoji'), color: s('color'), url: s('url'), status };
}

// ---- the settings: the three links
export const EMPTY_SETTINGS = () => ({ pay: { sponsor: { url: '' }, flag: { url: '' } }, tip: { url: '' } });
function readSettingLink(holder, label, fatal) {
  const v = isRow(holder) ? own(holder, 'url') : undefined;
  if (typeof v !== 'string') { fatal.push(SAY.settingsShape); return ''; }
  unknownColumns(holder, ['url'], fatal);
  if (v.trim() === '') return '';
  const u = url(v, { max: 400 });
  if (!u) fatal.push(SAY.badLink(label));
  return u;
}
// The three links, all of them, every time: a link that is left out is not guessed to be "keep the old one".
export function checkSettings(raw) {
  const fatal = [], value = EMPTY_SETTINGS();
  if (!isRow(raw) || !isRow(own(raw, 'pay')) || !isRow(own(raw, 'tip'))) return { value, fatal: [SAY.settingsShape] };
  const pay = own(raw, 'pay');
  unknownColumns(raw, ['pay', 'tip'], fatal);
  unknownColumns(pay, ['sponsor', 'flag'], fatal);
  value.pay.sponsor.url = readSettingLink(own(pay, 'sponsor'), 'The sponsor hour link', fatal);
  value.pay.flag.url = readSettingLink(own(pay, 'flag'), 'The map spot link', fatal);
  value.tip.url = readSettingLink(own(raw, 'tip'), 'The tip jar link', fatal);
  return { value, fatal: Array.from(new Set(fatal)) };
}
// a stored setting read back: whatever is in the database, only a clean https link (or nothing) ever leaves
export function settingsFrom(pay, tip) {
  const link = holder => (isRow(holder) ? url(own(holder, 'url'), { max: 400 }) : '');
  const p = isRow(pay) ? pay : {};
  return { pay: { sponsor: { url: link(own(p, 'sponsor')) }, flag: { url: link(own(p, 'flag')) } }, tip: { url: link(tip) } };
}

// ---- where the map lives on the site (the MAP_BASE variable): a folder of this same site, like /live/hub/. Anything
// else (another site's address, a path with "..", a missing slash at either end) gives the default, never an import
// from somewhere unexpected.
export const DEFAULT_MAP_BASE = '/live/hub/';
export function mapBase(v) {
  return typeof v === 'string' && v.length <= 120 && /^[/](?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*[/])*$/.test(v) ? v : DEFAULT_MAP_BASE;
}

// ---- the hide list: ids of rows of the saved site board
export function checkHide(raw) {
  const list = isRow(raw) ? own(raw, 'ids') : undefined;
  if (!Array.isArray(list)) return { ids: [], fatal: [SAY.hideShape] };
  if (list.length > LIMITS.hidden) return { ids: [], fatal: [SAY.hideMany] };
  if (!list.every(id => typeof id === 'string' && HIDE_ID.test(id))) return { ids: [], fatal: [SAY.hideId] };
  return { ids: Array.from(new Set(list)), fatal: [] };
}

// ---- a visitor's message. Returns { trap (a robot filled the hidden field: store nothing), row, fatal }.
export function checkTip(raw) {
  if (!isRow(raw)) return { trap: false, row: {}, fatal: [SAY.notRow] };
  const web = own(raw, 'website');
  if (!(web == null || web === '')) return { trap: true, row: {}, fatal: [] };
  const fatal = [], row = {};
  unknownColumns(raw, TIP_COLUMNS, fatal);
  row.kind = typeof own(raw, 'kind') === 'string' ? own(raw, 'kind') : '';
  if (!TIP_KINDS.includes(row.kind)) fatal.push(SAY.tipKind);
  const words = own(raw, 'text');
  if (typeof words !== 'string') fatal.push(words == null ? SAY.tipShort : SAY.tipWords);
  row.text = note(words, 100000);
  const n = count(row.text);
  if (typeof words === 'string' && n < 10) fatal.push(SAY.tipShort);
  if (n > 2000) { fatal.push(SAY.tipLong(n)); row.text = ''; }
  row.ref = readWords(raw, 'ref', 'The reference', 40, fatal);
  row.item = readWords(raw, 'item', 'The item', 120, fatal);
  row.contact = readWords(raw, 'contact', 'The contact', 120, fatal);
  return { trap: false, row, fatal };
}
export const checkInboxState = v => (v === 'done' || v === 'new' ? v : '');
