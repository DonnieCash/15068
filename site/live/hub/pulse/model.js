// NK15068 Pulse, part 1: the item model. Pure functions: no page, no network and no map in here, so every rule can be tested alone.
// What lives here: reading a row (a story, a score, an incident, a weather alert, the river, a calendar entry, a lost pet) into one safe shape, how long it stays and when it goes,
// the safety gates (what the public may see), the placing of an item on the map (incidents only ever as an area), the groups of the list and the order, and the short words for the ticker.
// Everything that comes from outside passes through lib/clean.js first. Nothing here builds HTML.
// Three kinds of time live side by side, and the page must never mix them up: what is happening NOW (an incident, a score, an alert), what is COMING (a dated event, up to 120 days),
// and what the NK15068 SITE says (news briefs and calendar entries that carry the site's own date words, never a clock time the site did not give).
import * as clean from '../lib/clean.js';
import { toLocal } from '../geo.js';

export const KINDS = ['news', 'incident', 'sports', 'weather', 'river', 'event', 'notice', 'pet'];
const PET_STATUS = ['lost', 'found', 'spotted'];
const STATUSES = ['live', 'final', 'scheduled', 'update', 'resolved'].concat(PET_STATUS);
const VERIFIED = ['official', 'confirmed', 'unverified'];
const PRECISION = ['exact', 'block', 'area'];
const NOTES = ['month', 'season', 'expected'];
const H = 3600000, DAY = 24 * H, SKEW = 5 * 60000;
export const INCIDENT_WAIT = 60 * 60000;
// ahead: how far a score or a notice may be in the future and still show; eventAhead: a dated event shows from 120 days before; petFresh: a pet listing is "new" on the ticker for 48 hours
export const LIMITS = { items: 200, rows: 1000, ahead: 36 * H, eventAhead: 120 * DAY, petFresh: 48 * H, siteLines: 6 };

// The words the page says in more than one place. One list, so a test can look for them and nothing drifts.
export const WORDS = {
  pre: 'Pre-alpha. Weather and the river are live; news, scores and incidents are added by hand and checked before they show.',
  e911: 'Not an official source or an emergency service. For an emergency call 911.',
  areaNames: 'Business and place names inside the area are hidden on the map. This report does not name any business.',
  unofficial: 'Unofficial. See the school or WPIAL for official results.',
  noFeeds: 'Live feeds are not connected yet. Pre-alpha.',
  noIncidentFeed: 'No incident feed is connected yet.',
  area: 'The ring shows the area, not the exact spot.',
  demoBanner: 'DEMO: simulated data, not real events',
  demoCard: 'DEMO: simulated, not a real event.',
  site: 'News and events from the NK15068 site show the date the site gives them. They are not live news.',
  siteTicker: 'From the NK15068 site',
  petPosted: 'Posted by a neighbour on the NK15068 board. Not verified.',
  petListing: 'For contact details open the listing.',
  outside: 'Outside the 3D map for now'
};
// what a date that is not exact means (the card says it under the date words)
export const NOTE_TEXT = {
  month: 'The site gives only the month.',
  season: 'The site gives only the season.',
  expected: 'This date follows the usual schedule, so check with the organizer before you go.'
};

const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---- what makes an incident row unfit to show as written (checked on the owner's words, so a slip is caught before the public sees it)
// A house number is not shown: "12 Fifth Ave" becomes "Fifth Ave" ("100 block of Fifth Ave" is a block, and stays).
const HOUSE = /\b\d{1,5}[A-Za-z]?\s+(?:(?:N|S|E|W|North|South|East|West)\.?\s+)?(?:[A-Za-z0-9'.-]+\s+){0,3}?(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Way|Ct|Court|Pl|Place|Alley|Ter|Terrace|Sq|Square|Hwy|Highway|Pike)\b\.?/gi;
export function scrubAddress(s) { return String(s || '').replace(HOUSE, m => (/\bblock\b/i.test(m) ? m : m.replace(/^\d{1,5}[A-Za-z]?\s+/, ''))).replace(/\s+/g, ' ').trim(); }
// Medical detail, a person's age, a licence plate: the item is held back (not edited), because cutting a sentence can leave a wrong one.
const MEDICAL = /\b(injur\w*|hospital\w*|transported|ambulance|paramedic\w*|ems|unresponsive|cpr|overdos\w*|fatal\w*|deceased|dead|death|died|body|bodies|victim\w*|critical condition|stabb\w*|shot|shooting|gunshot|wounded|suicid\w*|trapped)\b/i;
const PERSON = /\b(?:\d{1,3}[- ]?(?:year|yr)s?[- ]?old|aged? \d{1,3}|license plate|licence plate|plate number|tag number)\b|\b(?:mr|mrs|ms)\.\s/i;
const PLATE = /\b[A-Z]{3}[ -]?\d{4}\b/;
export function incidentHold(text) {
  const t = String(text || '');
  if (MEDICAL.test(t)) return 'held: medical detail (rewrite without it)';
  if (PERSON.test(t) || PLATE.test(t)) return 'held: personal detail or a licence plate (rewrite without it)';
  return '';
}
// A notice or an event that reads like an emergency, with no verified mark, is held too: an emergency must come in as an incident, with its source.
const EMERGENCY = /\b(fire|smoke|crash|collision|accident|shooting|explosion|gas leak|evacuat\w*|hazmat|rescue|police activity|standoff|power outage|outage|water main|road closure|closure)\b/i;

// A lost-pet listing is built from a fixed vocabulary by the pets reader; this is the second guard on every pet word the page shows: no e-mail address, no link, no angle bracket,
// and no digit that is not part of an ordinal (9th) or a route number (Route 56), so a phone number or a house number cannot get through even if the reader were changed.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// (the same two things as tests, for the rows a person typed: these carry no "g" flag, so a test does not remember where the last one stopped)
const HAS_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/, HAS_PHONE = /(?:\(\d{3}\)\s*|\b\d{3}[-.\s])\d{3}[-.\s]\d{4}\b/;
const LINKISH = /\b(?:https?:\/\/|www\.)\S+/gi;
const ORDINAL = /^\d+(?:st|nd|rd|th)[.,;:)]*$/i;
const ROUTE_WORD = /^(?:route|rte|pa|sr|us|i)$/i;
export function petText(s, max) {
  const t = clean.text(s, 600).replace(EMAIL, ' ').replace(LINKISH, ' ').replace(/[<>]/g, ' ');
  const toks = t.split(' '), out = [];
  for (let i = 0; i < toks.length; i++) {
    let w = toks[i]; const prev = i > 0 ? toks[i - 1].replace(/[^A-Za-z]/g, '') : '';
    if (/\d/.test(w) && !ORDINAL.test(w) && !ROUTE_WORD.test(prev)) { w = w.replace(/\d+/g, ''); if (!/[A-Za-z]/.test(w)) continue; }
    if (w) out.push(w);
  }
  return clean.text(out.join(' '), max);
}

// ---- one row -> one item (or the reason it was dropped). o: { now, tz, demo (true only for rows of the demo file), feed, trusted (the weather and river adapters), site (the site's own adapters: they keep the extra fields) }
// what a weather or river reading may carry besides the item's own fields: each key has one type, and a value of another type is dropped
const EXTRA_TEXT = ['severity', 'certainty', 'urgency', 'event', 'areaDesc', 'onset', 'ends', 'expires', 'effective', 'sender', 'feed', 'site', 'siteName', 'trend'];
const EXTRA_NUM = ['readAt', 'flowCfs', 'gageFt', 'changePct', 'changeFt', 'since', 'gx', 'gy', 'distKm', 'flowAt', 'gageAt'];
const EXTRA_BOOL = ['high', 'outsideMap'];
function cleanExtra(x) {
  const out = {};
  if (!x || typeof x !== 'object') return out;
  for (const k of EXTRA_TEXT.concat(EXTRA_NUM, EXTRA_BOOL, ['page'])) {
    const v = x[k];
    if (EXTRA_NUM.includes(k)) { if (typeof v === 'number' && isFinite(v)) out[k] = v; }
    else if (EXTRA_BOOL.includes(k)) { if (typeof v === 'boolean') out[k] = v; }
    else if (typeof v === 'string') out[k] = k === 'page' ? clean.url(v, { max: 300 }) : clean.text(v, 240);
  }
  return out;
}
function localDay(ms, tz) { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms))) p[x.type] = +x.value; return p; }
const dayKey = (ms, tz) => { try { const d = localDay(ms, tz); return d.year * 10000 + d.month * 100 + d.day; } catch (e) { return Math.floor(ms / DAY); /* a zone the browser does not know: UTC days */ } };
function defaultUntil(kind, status, time, tz) {
  switch (kind) {
    case 'incident': return time + 6 * H;
    case 'sports': return status === 'final' ? time + 12 * H : time + 4 * H;
    case 'news': return time + 36 * H;
    case 'weather': return time + 6 * H;        // (an alert from the weather service always brings its own end; a hand-entered one with no end lasts 6 hours)
    case 'river': return time + 3 * H;
    case 'pet': return time + 30 * DAY;         // (the pets reader brings its own end: a listing is on the map for 30 days)
    case 'event': { try { const d = localDay(time, tz), end = clean.wallToMs(d.year, d.month, d.day, 23, 59, tz) + 59000; return Math.max(end, time + 2 * H); } catch (e) { return time + 12 * H; /* a zone the browser does not know: the event lasts 12 hours */ } }
    default: return time + 24 * H;              // notice
  }
}
export function normaliseRow(raw, o = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { drop: 'not a row' };
  const tz = o.tz || 'America/New_York', site = o.site === true;
  const kind = clean.text(raw.kind, 16).toLowerCase();
  if (!KINDS.includes(kind)) return { drop: 'unknown kind' };
  if (o.feed === 'site' && kind !== 'news' && kind !== 'event') return { drop: 'a row of the site board is a brief or an event' };   // (the importer already refuses the rest; the page does too, so an edited board file cannot bring in an incident or a score)
  const isPet = kind === 'pet', pt = (s, n) => (isPet ? petText(s, n) : clean.text(s, n));
  let title = pt(raw.title, 120);
  if (!title) return { drop: 'no title' };
  const time = clean.time(raw.time, tz);
  if (!isFinite(time)) return { drop: 'no usable time' };
  const source = clean.text(raw.source, 60);
  if (kind === 'news' && !source) return { drop: 'a story needs a source' };
  // a river reading comes from the gauge feed only (a row typed by hand would be printed with the gauge's name on it). A weather note may be typed by hand:
  // the page then prints who said it, or "added by hand", and never the weather service's name in its place.
  if (!o.trusted && kind === 'river') return { drop: 'a river reading comes from the gauge feed only' };
  let status = clean.text(raw.status, 12).toLowerCase(); if (!STATUSES.includes(status) || (PET_STATUS.includes(status) && !isPet)) status = '';
  let verified = clean.text(raw.verified, 12).toLowerCase(); if (!VERIFIED.includes(verified)) verified = 'unverified';
  let until = clean.time(raw.until, tz); if (!isFinite(until) || until <= time) until = defaultUntil(kind, status, time, tz);
  if (kind === 'incident') until = Math.min(until, time + 24 * H);   // (an incident is never kept more than a day by a typo in its end: it is edited or entered again)
  let summary = kind === 'sports' ? '' : pt(raw.summary, 280);   // (a score is shown from its own fields only, so a student's name typed here can never reach the page)
  let place = pt(raw.place, 100); const venue = clean.text(raw.venue, 60);
  let held = '';
  if (kind === 'incident') {
    held = incidentHold(title + ' ' + summary + ' ' + place);
    if (!held && !source) held = 'held: an incident needs a source (who said it)';
    title = scrubAddress(title); summary = scrubAddress(summary); place = scrubAddress(place);
  } else if ((kind === 'notice' || kind === 'event') && verified === 'unverified' && EMERGENCY.test(title + ' ' + summary)) held = 'held: reads like an emergency but is not marked verified (add it as an incident with its source)';
  else if (site && !isPet) place = scrubAddress(place);   // (a label for a place never carries a house number)
  // a row a person typed (the events file, the sheet, the Desk) with a phone number or an email address in its words is held: a way to reach someone belongs behind
  // the link to the source, not on a public map. (The site's own board is checked when it is imported; a pet listing has its own, stricter filter.)
  if (!held && !site && !o.trusted && !isPet && (HAS_EMAIL.test(title + ' ' + summary + ' ' + venue + ' ' + source + ' ' + place) || HAS_PHONE.test(title + ' ' + summary + ' ' + venue + ' ' + source + ' ' + place))) held = 'held: the words hold a phone number or an email address (link to the source instead)';
  let precision = clean.text(raw.precision, 8).toLowerCase(); if (!PRECISION.includes(precision)) precision = '';
  precision = kind === 'incident' ? 'block' : (isPet ? 'block' : (precision || (kind === 'news' ? 'area' : 'exact')));
  const score = v => { const n = clean.num(v, 0, 999); return Number.isInteger(n) ? n : NaN; };
  // the extra fields of the site's own adapters (the news briefs and calendar of nk15068.com, and its pets board): kept for those adapters only, each one cleaned and cut
  const note = site ? clean.text(raw.precision_note, 10).toLowerCase() : '';
  const animal = site && isPet ? clean.text(raw.animal, 8).toLowerCase() : '';
  const placeKind = site && isPet ? clean.text(raw.place_kind, 10).toLowerCase() : '';
  const item = {
    id: clean.text(raw.id, 60) || (kind + '-' + time.toString(36) + '-' + hash(title).toString(36)),
    kind, title, summary, time, until, gone: 0, status, place, venue, reported: kind === 'incident' ? clean.time(raw.reported, tz) : NaN,
    lat: clean.num(raw.lat, 39.5, 41.5), lon: clean.num(raw.lon, -80.7, -78.8), x: clean.num(raw.x, -20000, 20000), y: clean.num(raw.y, -20000, 20000), precision,
    source, source_url: clean.url(raw.source_url, { max: 300 }), verified,
    sport: kind === 'sports' ? clean.text(raw.sport, 24) : '', home: kind === 'sports' ? clean.text(raw.home, 40) : '', away: kind === 'sports' ? clean.text(raw.away, 40) : '',
    home_score: kind === 'sports' ? score(raw.home_score) : NaN, away_score: kind === 'sports' ? score(raw.away_score) : NaN, period: kind === 'sports' ? clean.text(raw.period, 24) : '',
    demo: o.demo === true, feed: clean.text(o.feed || '', 12), extra: o.trusted ? cleanExtra(raw.extra) : {},
    time_label: site ? pt(raw.time_label, 120) : '', precision_note: NOTES.includes(note) ? note : '', place_via: site ? clean.text(raw.place_via, 16).toLowerCase() : '',
    site_url: site ? clean.url(raw.site_url, { max: 300 }) : '', town: site ? pt(raw.town, 40) : '',
    towns: site && Array.isArray(raw.towns) ? raw.towns.slice(0, 5).map(t => pt(t, 40)).filter(Boolean) : [], outside_map: site && raw.outside_map === true,
    animal: ['dog', 'cat', 'other'].includes(animal) ? animal : '', place_kind: ['corner', 'stretch', 'street', 'place', 'none'].includes(placeKind) ? placeKind : '', place_note: site && isPet ? petText(raw.place_note, 200) : '',
    stale: site && isPet && raw.stale === true, as_of: site && isPet ? clean.text(raw.as_of, 40) : '',   // (a listing read from an old saved copy of the board says so on its card)
    held, px: NaN, py: NaN, where: '', ring: 0, placed: false, outside: false, placeNote: '', phase: '', visible: false, reason: '', group: '', state: '', evalAt: NaN
  };
  item.gone = Math.max(time + 24 * H, until + H);
  if (site && kind === 'news') item.gone = until;   // a brief of the site is dropped the moment its own "until" passes (the board fades out by itself if nobody refreshes it)
  return { item };
}
// many rows: at most LIMITS.rows are read, bad ones are counted by reason, a repeated id keeps the first
export function normaliseRows(rows, o = {}) {
  const items = [], seen = new Set(), dropped = {}; let read = 0, tooMany = 0;
  const list = Array.isArray(rows) ? rows : [];
  for (const r of list) {
    if (read >= LIMITS.rows) { tooMany = list.length - read; break; }
    read++;
    const out = normaliseRow(r, o);
    if (out.drop) { dropped[out.drop] = (dropped[out.drop] || 0) + 1; continue; }
    if (seen.has(out.item.id)) { dropped['repeated id'] = (dropped['repeated id'] || 0) + 1; continue; }
    seen.add(out.item.id); items.push(out.item);
  }
  return { items, dropped, read, tooMany };
}
// several lists into one (a repeated id keeps the first list's row), newest first, at most LIMITS.items.
// When there are more than that, what is cut is chosen with care, so that a flood of rows from one source (a wrong time in every row, or a source that was taken over)
// cannot push everything else off the map: the weather service's and the river gauge's own rows are never cut, and rows that cannot be shown at this hour (long over,
// or dated more than 120 days ahead) go first. "now" is the shared clock; without it the newest are kept, as before.
export function mergeItems(lists, now) {
  const seen = new Set(), all = [];
  for (const l of lists) for (const it of l) { if (seen.has(it.id)) continue; seen.add(it.id); all.push(it); }
  all.sort((a, b) => b.time - a.time);
  if (all.length <= LIMITS.items) return { items: all, cut: 0 };
  const rank = it => (it.feed === 'nws' || it.feed === 'usgs' ? 0 : (isFinite(now) && (now >= it.gone || it.time - now > LIMITS.eventAhead) ? 2 : 1));
  const keep = new Set(all.slice().sort((a, b) => (rank(a) - rank(b)) || (b.time - a.time)).slice(0, LIMITS.items));
  return { items: all.filter(it => keep.has(it)), cut: all.length - LIMITS.items };
}

// ---- when an item is on: its phase, whether the public may see it, and which group of the list it belongs to
// Groups: now (what is happening or open now), today (later today, or a story entered by hand), coming (a dated event, up to 120 days ahead), site (the site's news briefs, with their own age words), earlier.
const SEV = { extreme: 4, severe: 3, moderate: 2, minor: 1, unknown: 0 };
export const sevRank = it => (it.extra && it.extra.severity ? (SEV[String(it.extra.severity).toLowerCase()] || 0) : -1);   // (-1: a hand-entered alert has no severity)
function sportsState(it, now) { if (it.status === 'final') return 'final'; if (it.status === 'scheduled' || it.status === '') return now < it.time ? 'scheduled' : (now >= it.until ? 'ended' : 'live'); return now >= it.until ? 'ended' : 'live'; }
// A brief the site dates by its month only is stored on the 15th at noon. It is "from this month" from the first of that month, not from the 15th (a December brief is not "in the future" on December 3).
function startOf(it, tz) {
  if (it.kind === 'news' && it.precision_note === 'month') { try { const d = localDay(it.time, tz), s = clean.wallToMs(d.year, d.month, 1, 0, 0, tz); if (isFinite(s)) return s; } catch (e) { /* a zone the browser does not know: the stored time is used */ } }
  if (it.kind === 'news' && it.precision_note === 'season') return it.time - 46 * DAY;
  return it.time;
}
// where a dated event sits: an event of the site's board is always "coming" (never today, never now: the board is what the site says, not what is happening), a date that is only a month,
// a season or a usual schedule is "coming" too (the site does not say which day), an event on today's date that was entered by hand is "today", a later date is "coming"
function eventGroup(it, now, tz) {
  if (it.feed === 'site') return 'coming';
  if (it.status === 'live' || it.status === 'update') return 'now';
  if (it.precision_note) return 'coming';
  if (it.phase === 'active') return 'today';
  return dayKey(it.time, tz) === dayKey(now, tz) ? 'today' : 'coming';
}
export function evaluate(it, now, o = {}) {
  const tz = o.tz || 'America/New_York', start = startOf(it, tz);
  let phase;
  if (now >= it.gone) phase = 'gone';
  else if (it.status === 'resolved' || now >= it.until) phase = 'earlier';
  else if (start > now + SKEW) phase = 'upcoming';
  else phase = 'active';
  it.phase = phase; it.visible = true; it.reason = ''; it.group = ''; it.evalAt = now;
  it.state = it.kind === 'sports' ? sportsState(it, now) : '';
  if (it.held) { it.visible = false; it.reason = it.held; }
  else if (it.demo && !o.demo) { it.visible = false; it.reason = 'a demo item outside demo mode'; }
  else if (it.kind === 'incident' && it.verified === 'unverified' && !(it.demo && o.demo)) { it.visible = false; it.reason = 'held: an incident is shown only when it is official or confirmed'; }
  // (the owner's rule of 2026-12-07, the same as NK City's: an incident shows no sooner than 60 minutes after it was reported, or after its time when no report time is given)
  else if (it.kind === 'incident' && !(it.demo && o.demo) && now < (isFinite(it.reported) ? it.reported : it.time) + INCIDENT_WAIT) { it.visible = false; it.reason = 'held: an incident shows 60 minutes after it was reported'; }
  else if (phase === 'gone') { it.visible = false; it.reason = 'expired'; }
  else if (phase === 'upcoming' && (it.kind === 'news' || it.kind === 'incident' || it.kind === 'river' || it.kind === 'pet')) { it.visible = false; it.reason = 'held: its time is in the future'; }
  else if (phase === 'upcoming' && it.kind === 'event' && start - now > LIMITS.eventAhead) { it.visible = false; it.reason = 'not yet: it starts more than 120 days from now'; }
  else if (phase === 'upcoming' && it.kind !== 'event' && start - now > LIMITS.ahead) { it.visible = false; it.reason = 'not yet: it starts more than 36 hours from now'; }
  if (!it.visible) return it;
  if (phase === 'earlier') it.group = 'earlier';
  else if (it.kind === 'pet') it.group = 'now';   // (an open listing: how old it is, the card says)
  else if (it.kind === 'news' && it.feed === 'site') it.group = 'site';
  else if (it.kind === 'event') it.group = eventGroup(it, now, tz);
  else if (phase === 'upcoming') it.group = 'today';
  else it.group = (it.kind === 'incident' || it.kind === 'weather' || it.kind === 'river' || it.kind === 'notice' || it.state === 'live' || it.status === 'live' || it.status === 'update') ? 'now' : 'today';
  return it;
}
export const filterOf = it => (it.kind === 'news' || it.kind === 'notice' ? 'news' : it.kind === 'event' ? 'event' : it.kind === 'incident' ? 'incident' : it.kind === 'sports' ? 'sports' : it.kind === 'pet' ? 'pet' : 'weather');   // (the river is a water report: it sits under Weather)
const CLASS_RANK = { weather: 0, incident: 1, sports: 2, pet: 3, notice: 4, event: 4, news: 3, river: 5 };
function listRank(it) { return it.kind === 'sports' ? (it.state === 'live' ? 2 : 2.5) : CLASS_RANK[it.kind]; }
// the list: visible items in their groups, each group in order of how much it matters, then newest first (a game that has not started: soonest first; what is coming: soonest first)
export function groupItems(items) {
  const g = { now: [], today: [], coming: [], site: [], earlier: [] };
  for (const it of items) if (it.visible && g[it.group]) g[it.group].push(it);
  const cmp = (a, b) => (listRank(a) - listRank(b)) || (a.state === 'scheduled' && b.state === 'scheduled' ? a.time - b.time : b.time - a.time);
  for (const k in g) g[k].sort(k === 'coming' ? (a, b) => (a.time - b.time) || (a.title < b.title ? -1 : 1) : cmp);
  return g;
}
// the ticker carries only what is current: weather alerts of moderate severity or more, incidents, live scores, other scores, stories entered by hand, notices, events on today's date
// or within 36 hours, new pet listings (under 48 hours), and the river only when it is high. A brief of the site is never current: it has its own list below.
export function tickerList(items, now) {
  const rows = [];
  for (const it of items) {
    if (!it.visible || it.group === 'earlier' || it.feed === 'site') continue;   // (a row of the site's board is never current: it has its own lines)
    const n = now != null ? now : it.evalAt;
    let r;
    if (it.kind === 'weather') { if (sevRank(it) >= 0 && sevRank(it) < 2) continue; r = 0; }
    else if (it.kind === 'incident') r = 1;
    else if (it.kind === 'sports') r = it.state === 'live' ? 2 : 3;
    else if (it.kind === 'news') r = 4;
    else if (it.kind === 'notice') r = 5;
    else if (it.kind === 'event') {
      if (it.precision_note) continue;   // (a month, a season or a usual schedule is never "today" or "soon")
      if (!(it.group === 'today' || it.group === 'now' || (it.phase === 'upcoming' && it.time - n <= LIMITS.ahead))) continue;
      r = 5;
    }
    else if (it.kind === 'pet') { if (!(n - it.time < LIMITS.petFresh)) continue; r = 5.5; }
    else if (it.kind === 'river') { if (!(it.extra && it.extra.high)) continue; r = 6; }
    else continue;
    rows.push({ it, r });
  }
  rows.sort((a, b) => (a.r - b.r) || (a.r === 0 ? sevRank(b.it) - sevRank(a.it) : 0) || (a.it.kind === 'event' && b.it.kind === 'event' ? a.it.time - b.it.time : b.it.time - a.it.time));
  return rows.map(x => x.it);
}
// when nothing is current: at most six lines "From the NK15068 site", the next three events and then the newest briefs, each with the site's own date words
export function siteLines(items, max = LIMITS.siteLines) {
  const ok = it => it.visible && it.feed === 'site' && it.group !== 'earlier';
  const ev = items.filter(it => ok(it) && it.kind === 'event').sort((a, b) => a.time - b.time).slice(0, 3);
  const st = items.filter(it => ok(it) && it.kind === 'news').sort((a, b) => b.time - a.time);
  return ev.concat(st.slice(0, Math.max(0, max - ev.length))).slice(0, max);
}

// ---- words
const zoneTag = tz => (tz === 'America/New_York' ? ' ET' : '');
export const clock = (ms, tz = 'America/New_York') => clean.when(ms, tz, { hour: 'numeric', minute: '2-digit' }) + zoneTag(tz);
export const dayClock = (ms, tz = 'America/New_York') => clean.when(ms, tz, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + zoneTag(tz);
// "3 min ago" for what is recent, "Sun 3:12 PM ET" for the rest (and for what has not happened yet)
export function age(ms, now, tz = 'America/New_York') { if (!isFinite(ms)) return ''; if (ms > now + 90000 || now - ms >= 86400000) return dayClock(ms, tz); return clean.ago(ms, now); }
// the time of a story or an event in words: the site's own words when it gave some ("About Sept. 2026", "Tues., Dec. 8, 7 p.m. (expected)"), never a clock time it did not give
export function whenWords(it, now, tz = 'America/New_York') { if (it.time_label && (it.kind === 'news' || it.kind === 'event')) return it.time_label; return age(it.time, now, tz); }
export function scoreText(it) { return isFinite(it.home_score) && isFinite(it.away_score) ? it.home_score + '-' + it.away_score : ''; }
export function scoreLine(it) {
  if (it.home && it.away && isFinite(it.home_score) && isFinite(it.away_score)) return it.home + ' ' + it.home_score + ', ' + it.away + ' ' + it.away_score;
  if (it.home && it.away) return it.away + ' at ' + it.home;
  return it.title;
}
export const displayTitle = it => (it.kind === 'sports' && it.home && it.away ? scoreLine(it) : it.title);   // (a score shows its teams and numbers, not free text)
const num = n => (isFinite(n) ? Math.round(n).toLocaleString('en-US') : '');
export function tickerText(it, now, tz = 'America/New_York') {
  const d = it.demo ? 'DEMO: ' : '';
  switch (it.kind) {
    case 'weather': return d + it.title + (it.until ? ', until ' + dayClock(it.until, tz) : '') + ' (' + (it.source || (it.feed === 'nws' ? 'National Weather Service' : 'added by hand')) + ')';
    // (the age comes FIRST for an incident and a story: on a phone the end of the line is cut, and a fire from five hours ago must not read like one from five minutes ago)
    case 'incident': return d + age(it.time, now, tz) + ': ' + it.title + (it.where ? ', ' + it.where : '');
    case 'sports': return d + (it.state === 'live' ? 'Live: ' : it.state === 'final' ? 'Final: ' : it.state === 'scheduled' ? dayClock(it.time, tz) + ': ' : '') + scoreLine(it) + (it.state === 'live' && it.period ? ' (' + it.period + ')' : '');
    case 'news': return d + (it.time_label ? '' : age(it.time, now, tz) + ': ') + it.title + ' (' + it.source + ')';
    case 'event': return d + it.title + ', ' + whenWords(it, now, tz);
    case 'pet': return d + it.title + ', ' + age(it.time, now, tz) + ' (neighbour post)';
    case 'river': return d + (it.extra.siteName || 'River') + ': ' + (it.extra.flowCfs != null ? num(it.extra.flowCfs) + ' cfs' : it.extra.gageFt != null ? it.extra.gageFt.toFixed(1) + ' ft' : '') + (it.extra.trend ? ', ' + it.extra.trend : '') + ' (USGS)';
    default: return d + it.title;
  }
}
// a line of the site's board on the ticker: it says where it comes from and ENDS with the date words the site gave it
export const siteLineParts = (it, now, tz = 'America/New_York') => ({ tag: WORDS.siteTicker + ': ', main: it.title, tail: ', ' + whenWords(it, now, tz) });
export function siteLineText(it, now, tz) { const p = siteLineParts(it, now, tz); return p.tag + p.main + p.tail; }

// ---- streets: the pieces of the map's street data, to snap an incident to a block and to say where it is when no names service is there
const ABBR = [[/\bAvenue\b/g, 'Ave'], [/\bStreet\b/g, 'St'], [/\bRoad\b/g, 'Rd'], [/\bDrive\b/g, 'Dr'], [/\bBoulevard\b/g, 'Blvd'], [/\bPlace\b/g, 'Pl'], [/\bCourt\b/g, 'Ct'], [/\bLane\b/g, 'Ln'], [/\bTerrace\b/g, 'Ter'], [/\bHighway\b/g, 'Hwy']];
export const abbr = name => ABBR.reduce((s, [re, to]) => s.replace(re, to), String(name || ''));
function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy; let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)); }
export function makeStreets(roadList) {
  const pieces = [];
  for (const r of roadList || []) {
    if (!r || typeof r.name !== 'string' || !r.name || !Array.isArray(r.line) || r.line.length < 2) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0; const cum = [0];
    for (let i = 0; i < r.line.length; i++) { const p = r.line[i]; if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; if (i) { len += Math.hypot(p[0] - r.line[i - 1][0], p[1] - r.line[i - 1][1]); cum.push(len); } }
    pieces.push({ name: r.name, cls: r.cls | 0, line: r.line, x0, y0, x1, y1, len, cum });
  }
  const distTo = (pc, x, y) => { let d = Infinity; for (let i = 1; i < pc.line.length; i++) { const q = segDist(x, y, pc.line[i - 1][0], pc.line[i - 1][1], pc.line[i][0], pc.line[i][1]); if (q < d) d = q; } return d; };
  const nearest = (x, y, maxD = 400, skipName = null) => {
    let best = null, bd = maxD;
    for (const pc of pieces) { if (skipName && pc.name === skipName) continue; if (x < pc.x0 - bd || x > pc.x1 + bd || y < pc.y0 - bd || y > pc.y1 + bd) continue; const d = distTo(pc, x, y); if (d < bd) { bd = d; best = pc; } }
    return best ? { piece: best, name: best.name, dist: bd } : null;
  };
  const at = (pc, s) => { let i = 1; while (i < pc.cum.length - 1 && pc.cum[i] < s) i++; const a = pc.line[i - 1], b = pc.line[i], seg = pc.cum[i] - pc.cum[i - 1] || 1, f = Math.min(1, Math.max(0, (s - pc.cum[i - 1]) / seg)); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  // the middle of a piece; a piece longer than 300 m (a long road with no cross street in the data) is cut into blocks of about 150 m, and the middle of the block that holds the spot is used
  function middleFor(pc, x, y) {
    if (pc.len <= 300) return at(pc, pc.len / 2);
    const n = Math.ceil(pc.len / 150), step = pc.len / n; let bestS = 0, bd = Infinity;
    for (let s = 0; s <= pc.len; s += 5) { const p = at(pc, s), d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; bestS = s; } }
    const k = Math.min(n - 1, Math.floor(bestS / step)); return at(pc, (k + 0.5) * step);
  }
  // snap: the middle of the block of the named street nearest to a spot (the spot itself is never kept)
  function snap(x, y, maxD = 400) { const n = nearest(x, y, maxD); if (!n) return null; const m = middleFor(n.piece, x, y); return { x: m[0], y: m[1], name: n.name, dist: n.dist }; }
  function describe(x, y) {
    const a = nearest(x, y, 60); if (!a) return 'in New Kensington';
    const b = nearest(x, y, 45, a.name);
    return b ? 'near ' + abbr(a.name) + ' and ' + abbr(b.name) : 'near ' + abbr(a.name);
  }
  return { count: pieces.length, nearest, snap, describe };
}

// ---- placing an item on the map. ctx: { geocode(text) -> {x, y} | null (may be absent), streets (makeStreets), describe(x, y) -> words (may be absent), extent {x0,x1,y0,y1},
//      edge (metres inside the extent that the site's items must keep clear of: the town fades into haze there) }
// An incident is never a point: it is moved to the middle of the nearest named block, drawn as a ring of 120 to 150 m, and described as "near A and B" from that block.
// What the site's own adapters bring (a brief, a calendar entry, a pet) is already placed at the right grain by the importer or the reader: a spot given by them is kept as it is, never moved.
// A row of the site's board that says outside_map has no spot at all: it is listed with its town and the plain words "Outside the 3D map for now", and has no pin.
export function placeItem(it, ctx) {
  it.px = NaN; it.py = NaN; it.where = ''; it.ring = 0; it.placed = false; it.placeNote = ''; it.outside = false;
  const site = it.feed === 'site' || it.feed === 'pets', town = site ? it.town : '', townWords = town ? 'in ' + town : '';
  const outside = () => { it.outside = true; it.where = townWords; it.placeNote = WORDS.outside.charAt(0).toLowerCase() + WORDS.outside.slice(1); return it; };
  if (site && it.outside_map) return outside();
  let pos = null, explicit = false;
  if (isFinite(it.x) && isFinite(it.y)) { pos = [it.x, it.y]; explicit = site; }
  else if (isFinite(it.lat) && isFinite(it.lon)) { const p = toLocal(it.lon, it.lat); pos = [p.x, p.y]; explicit = site; }
  else {
    const text = (it.kind === 'sports' && it.venue) ? it.venue : it.place;
    if (!text) { it.placeNote = 'location not placed (no place given)'; return it; }
    if (!ctx.geocode) { it.placeNote = 'location not placed (the place names are not ready)'; return it; }
    let g = null; try { g = ctx.geocode(text); } catch (e) { g = null; /* a names service that fails leaves the item unplaced, in the list */ }
    if (!g && it.kind === 'sports' && it.venue && it.place) { try { g = ctx.geocode(it.place); } catch (e) { g = null; /* the same: unplaced */ } }
    if (!g || !isFinite(g.x) || !isFinite(g.y)) { it.placeNote = 'location not placed (that place was not found)'; return it; }
    // an incident needs a real place or two cross streets: a street name alone, or "123 Fifth Avenue" with no place at that address, finds the middle of ONE piece of the street, which can be hundreds of metres from the spot
    if (it.kind === 'incident' && g.source === 'street') { it.placeNote = 'location not placed (a street name alone is not enough: give two cross streets or a place)'; return it; }
    pos = [g.x, g.y]; if (site) { explicit = true; if (it.kind !== 'pet') it.precision = g.source === 'place' ? 'exact' : 'block'; }
  }
  const e = ctx.extent, edge = site ? (ctx.edge || 0) : 0;
  if (e && (pos[0] < e.x0 + edge || pos[0] > e.x1 - edge || pos[1] < e.y0 + edge || pos[1] > e.y1 - edge)) { if (site) return outside(); it.placeNote = 'location not placed (outside this map)'; return it; }
  if (!explicit && (it.kind === 'incident' || it.precision === 'block')) {
    const s = ctx.streets ? ctx.streets.snap(pos[0], pos[1], 400) : null;
    if (!s) { it.placeNote = 'location not placed (no named street near it)'; return it; }
    pos = [s.x, s.y];
  } else if (!explicit && it.precision === 'area') pos = [Math.floor(pos[0] / 250) * 250 + 125, Math.floor(pos[1] / 250) * 250 + 125];   // (the middle of a 250 m square: a story is about an area)
  if (it.kind === 'incident') it.ring = 120 + (hash(it.id) % 31);
  it.px = pos[0]; it.py = pos[1]; it.placed = true;
  const words = ctx.describe ? (() => { try { return ctx.describe(pos[0], pos[1]); } catch (err) { return ''; /* the map's own street names give the words instead */ } })() : '';
  let where = words || (ctx.streets ? ctx.streets.describe(pos[0], pos[1]) : '');
  // a brief or an event of the site is about a town, a stretch or a named place: it says that (its own place words, without a house number), never "near" the street the pin happens to be beside
  if (site && it.kind !== 'pet') where = (it.place_via === 'town' || it.precision === 'area') ? (townWords || scrubAddress(it.place) || 'in New Kensington') : (it.place ? scrubAddress(it.place) : where);
  // a pet listing's own words (its title) name the two streets by the site's official names; the map's street names may differ a little for the same corner, so the words here are only the town
  if (it.kind === 'pet') where = townWords || '';
  it.where = where;
  return it;
}

// ---- pins that share a spot: the site's briefs and events (and a neighbour's pet listings) that only know their town all sit at its city hall. One marker per spot and kind-group
// shows how many there are; a single item keeps its own pin. Incidents, scores and the rest are never gathered: each keeps its own.
export const pinGroup = it => (it.kind === 'news' || it.kind === 'event' || it.kind === 'notice' ? 'board' : it.kind === 'pet' ? 'pet' : '');
const PLURAL = { news: ['story', 'stories'], event: ['event', 'events'], notice: ['notice', 'notices'], pet: ['pet listing', 'pet listings'] };
export function spotLabel(c) {
  const kinds = [...new Set(c.items.map(i => i.kind))], n = c.items.length;
  const noun = kinds.length === 1 ? PLURAL[kinds[0]][n === 1 ? 0 : 1] : (n === 1 ? 'item' : 'items');
  const towns = [...new Set(c.items.map(i => i.town).filter(Boolean))];
  const where = towns.length === 1 ? ' in ' + towns[0] : '';
  return n + ' ' + noun + (where || ' at this spot');
}
export function clusterPins(items, radius = 20) {
  const out = [], seeds = [];
  const order = items.slice().sort((a, b) => (a.px - b.px) || (a.py - b.py) || (a.id < b.id ? -1 : 1));
  for (const it of order) {
    const g = pinGroup(it);
    if (!g) { out.push({ id: it.id, group: '', items: [it], px: it.px, py: it.py, count: 1 }); continue; }
    let c = null; for (const s of seeds) if (s.group === g && Math.hypot(s.px - it.px, s.py - it.py) <= radius) { c = s; break; }
    if (!c) { c = { id: '', group: g, items: [], px: it.px, py: it.py, count: 0 }; seeds.push(c); out.push(c); }
    c.items.push(it); c.count++;
  }
  for (const c of out) {
    if (c.id) continue;
    if (c.count === 1) { c.id = c.items[0].id; continue; }
    c.items.sort((a, b) => (a.kind === 'event' && b.kind === 'event' ? a.time - b.time : b.time - a.time));
    c.id = 'cluster:' + c.group + ':' + Math.round(c.px) + ':' + Math.round(c.py); c.label = spotLabel(c);
  }
  return out;
}
