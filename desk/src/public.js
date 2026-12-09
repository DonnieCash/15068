// NK15068 Desk: the public endpoints (no sign-in). Two files the map reads about once a minute, a health answer, and
// the form visitors use to send a correction or a tip privately.
//   GET  /desk/v1/events.json   the published live items and the hidden board ids, in the map's own column names
//   GET  /desk/v1/claims.json   sponsor hours and map spots (approved: all public columns; pending: no words), the three links
//   GET  /desk/v1/health        says only that the Worker answers
//   POST /desk/v1/tip           a visitor's message, into the inbox
// No answer carries Access-Control-Allow-Origin: these are for the site's own pages only.
import { json, notAllowed, isJson, jsonBody, byteLength, PUBLIC_CACHE, NO_STORE } from './http.js';
import { publicItem, publicClaim, settingsFrom, checkTip, LIMITS } from './rules.js';
import { bucket, takeTurn, sameOrigin, randomId, dayOf, TIP } from './auth.js';

const HOUR = 3600000, DAY = 24 * HOUR, MAX_TIP_BYTES = 8192;
// The map refuses an answer that is too big (600,000 bytes for the events, 1,500,000 for the claims) and would then
// show nothing new at all. So each file stays well under its limit: only the rows that fit are sent, first rows first.
const MAX_EVENTS_BYTES = 500000, MAX_CLAIMS_BYTES = 1400000;
function fitting(rows, budget) {
  const out = [];
  let used = 0;
  for (const row of rows) {
    used += byteLength(JSON.stringify(row)) + 1;
    if (used > budget) break;
    out.push(row);
  }
  return out;
}
// "2026-11-30T15:04:05Z": when this answer was made (the store is read on every request, so that is how fresh it is)
const stamp = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';

async function eventsFile(c) {
  const items = await c.store.listItems({ state: 'published', limit: LIMITS.publicItems });
  const hide = (await c.store.listHidden()).map(h => h.id);
  const rows = fitting(items.map(i => publicItem(i.id, i.row)), MAX_EVENTS_BYTES - byteLength(JSON.stringify(hide)));
  return json(200, { updated: stamp(c.now), items: rows, hide }, PUBLIC_CACHE);
}
async function claimsFile(c) {
  const claims = await c.store.listClaims({ live: true });
  const pay = await c.store.getSetting('pay'), tip = await c.store.getSetting('tip');
  const links = settingsFrom(pay && pay.value, tip && tip.value);
  const rows = fitting(claims.map(x => publicClaim(x.status, x.row)).filter(Boolean), MAX_CLAIMS_BYTES);
  return json(200, { updated: stamp(c.now), rows, pay: links.pay, tip: links.tip }, PUBLIC_CACHE);
}
// nothing about the configuration: not which sign-in is on, not whether the database is there
const health = c => json(200, { ok: true, service: 'nk15068-desk', v: 1, time: stamp(c.now) });

// ---- the form. Every refusal carries a plain sentence the page can show as it is.
const SORRY = {
  origin: 'This form only works from the NK15068 site itself.',
  type: 'The message must be sent as JSON (Content-Type: application/json).',
  big: 'That message is too big. Please shorten it and send it again.',
  json: 'The message could not be read. Please send it again from the form.',
  hour: 'You have sent several messages in the last hour. Please try again later.',
  day: 'Many messages have come in today. Please try again tomorrow.',
  busy: 'Too many messages at this moment. Please wait a minute and send it again.',
  full: 'The inbox is full right now. Please try again in a few days.',
  off: 'Messages cannot be taken right now. Please try again later.'
};
const sorry = (status, error, message, retryAfter) => json(status, { error, message }, NO_STORE, retryAfter ? [['retry-after', String(retryAfter)]] : []);

// 5 an hour for one address, 300 a day in all. Returns a refusal, or null when this message may be stored.
async function overLimit(c) {
  const mine = await takeTurn(c.env.KV, await bucket(c.env, 't:', c.req.ip, c.now, TIP.word), c.now, TIP.perHour, HOUR);
  if (!mine.ok) return sorry(429, 'too-many', mine.busy ? SORRY.busy : SORRY.hour, mine.retryAfter);
  const all = await takeTurn(c.env.KV, 'ta:' + dayOf(c.now), c.now, TIP.perDay, DAY);
  if (!all.ok) return sorry(429, 'too-many', all.busy ? SORRY.busy : SORRY.day, all.retryAfter);
  return null;
}
async function tip(c) {
  const { req, env, now, store } = c;
  // an Origin header, when the browser sends one, must be this site's own
  if (req.headers.origin !== undefined && !sameOrigin(req)) return sorry(403, 'bad-origin', SORRY.origin);
  if (!isJson(req)) return sorry(415, 'json-only', SORRY.type);
  if (byteLength(req.body) > MAX_TIP_BYTES) return sorry(413, 'too-big', SORRY.big);
  const body = jsonBody(req);
  if (!body) return sorry(400, 'bad-json', SORRY.json);
  const t = checkTip(body);
  // a robot filled the hidden field: it is told all is well, and nothing is stored or counted
  if (t.trap) return json(200, { ok: true });
  if (t.fatal.length) return json(400, { error: 'invalid', message: t.fatal[0], problems: t.fatal });
  if (!env.KV) return sorry(503, 'try-later', SORRY.off);
  // full means full: nothing older is deleted to make room
  if ((await store.countInbox()) >= LIMITS.inbox) return sorry(503, 'full', SORRY.full);
  const refused = await overLimit(c);
  if (refused) return refused;
  const id = randomId('msg', now, 12);
  await store.addInbox({ id, kind: t.row.kind, text: t.row.text, ref: t.row.ref, item: t.row.item, contact: t.row.contact, now });
  return json(200, { ok: true, id });
}

// path -> { method, run, needsStore }. Everything else under /desk/v1/ is 404; another method is 405 with Allow.
const ROUTES = {
  '/desk/v1/events.json': { method: 'GET', run: eventsFile, needsStore: true },
  '/desk/v1/claims.json': { method: 'GET', run: claimsFile, needsStore: true },
  '/desk/v1/health': { method: 'GET', run: health, needsStore: false },
  '/desk/v1/tip': { method: 'POST', run: tip, needsStore: true }
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export async function publicRoute(c) {
  const route = has(ROUTES, c.req.path) ? ROUTES[c.req.path] : null;
  if (!route) return json(404, { error: 'not-found' });
  // HEAD is GET without the body (the router takes the body off)
  const method = c.req.method === 'HEAD' ? 'GET' : c.req.method;
  if (method !== route.method) return notAllowed(route.method === 'GET' ? 'GET, HEAD' : 'POST');
  if (route.needsStore && !c.store) return json(503, { error: 'desk-not-set-up' });
  return route.run(c);
}
