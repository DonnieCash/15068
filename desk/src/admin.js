// NK15068 Desk: the admin endpoints (/desk/api/*, JSON in and out) and the daily clean-up.
// Every request here must be signed in (auth.js: guard), every write must carry the page's own header and origin,
// every answer says "no-store", and every write leaves one row in the log: who, what, which record, and a short
// detail that never holds a visitor's words or the passphrase.
import { json, empty, notAllowed, isJson, jsonBody } from './http.js';
import { guard, randomId, isSetUp, sessionRoute, takeTurn, dayOf } from './auth.js';
import { storeOf } from './store.js';
import { readIdea, AI } from './ai.js';
import { checkItem, checkClaim, checkSettings, checkHide, checkInboxState, settingsFrom, itemEnd, text, SAY, ITEM_ID, LIMITS, EMOJI, EMOJI_NAMES, SWATCHES } from './rules.js';

const DAY = 86400000;
const KEEP = { inboxDays: 90, auditDays: 365, auditRows: 20000, endedDays: 30 };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const own = (o, k) => (has(o, k) ? o[k] : undefined);
const invalid = problems => json(400, { error: 'invalid', problems });
const notFound = () => json(404, { error: 'not-found' });
const full = () => json(409, { error: 'full' });
// a short quoted piece of the owner's own words for the log
const quote = words => '"' + text(words, 60) + '"';
const audit = (c, action, target, detail) => c.store.addAudit({ at: c.now, who: c.who, action, target, detail: text(detail, 200) });

// an id nobody has yet (the day and eight random letters: a clash is a freak, so three tries are plenty)
async function freshId(c, word, exists) {
  for (let i = 0; i < 3; i++) {
    const id = randomId(word, c.now);
    if (!(await exists(id))) return id;
  }
  throw new Error('no free id');
}

// ---- live items
// what the page gets for one item; "problems" are the Desk's own findings, worked out again each time (some depend on the clock)
function viewItem(item, now) {
  const chk = checkItem(item.row, { now, id: item.id });
  return { id: item.id, state: item.state, row: item.row, updated: item.updated, updated_by: item.updated_by, problems: chk.fatal.concat(chk.problems) };
}
async function listItems(c) {
  return json(200, { items: (await c.store.listItems({})).map(i => viewItem(i, c.now)) });
}
async function putItem(c) {
  const state = own(c.body, 'state'), isNew = c.id === 'new';
  if (state !== 'draft' && state !== 'published') return invalid(['Choose "draft" or "published".']);
  const chk = checkItem(own(c.body, 'row'), { now: c.now, id: isNew ? undefined : c.id });
  if (chk.fatal.length) return invalid(chk.fatal);
  const id = isNew ? await freshId(c, chk.kind, x => c.store.getItem(x)) : c.id;
  const old = isNew ? null : await c.store.getItem(id);
  if (!old && (await c.store.countItems()) >= LIMITS.items) return full();
  const item = await c.store.putItem({ id, state, row: chk.row, kind: chk.kind, time: chk.time, now: c.now, by: c.who });
  await audit(c, 'item.put', id, chk.kind + ', ' + state + ', ' + quote(chk.row.title));
  return json(200, viewItem(item, c.now));
}
async function deleteItem(c) {
  const old = await c.store.getItem(c.id);
  if (!old || !(await c.store.deleteItem(c.id))) return notFound();
  await audit(c, 'item.delete', c.id, old.kind + ', ' + old.state + ', ' + quote(old.row.title));
  return empty(204);
}

// ---- the hide list
async function getHide(c) {
  return json(200, { ids: (await c.store.listHidden()).map(h => h.id) });
}
async function putHide(c) {
  const chk = checkHide(c.body);
  if (chk.fatal.length) return invalid(chk.fatal);
  await c.store.setHidden(chk.ids, { now: c.now, by: c.who });
  await audit(c, 'hide.put', '', chk.ids.length + ' hidden');
  return getHide(c);
}

// ---- claims (sponsor hours and map spots)
// the 30 symbols and the eight colours of the map's own picker, so the page's form offers exactly what the map accepts
const CHOICES = { emoji: EMOJI.map((char, i) => ({ char, name: EMOJI_NAMES[i] })), colors: SWATCHES.map(([hex, name]) => ({ hex, name })) };
const viewClaim = x => ({ id: x.id, status: x.status, row: x.row, created: x.created, updated: x.updated, updated_by: x.updated_by });
async function listClaims(c) {
  return json(200, { claims: (await c.store.listClaims({})).map(viewClaim), choices: CHOICES });
}
async function putClaim(c) {
  const chk = checkClaim(own(c.body, 'status'), own(c.body, 'row')), isNew = c.id === 'new';
  if (chk.fatal.length) return invalid(chk.fatal);
  const id = isNew ? await freshId(c, 'claim', x => c.store.getClaim(x)) : c.id;
  const old = isNew ? null : await c.store.getClaim(id);
  if (!old && (await c.store.countClaims()) >= LIMITS.claims) return full();
  const claim = await c.store.putClaim({ id, status: chk.status, row: chk.row, now: c.now, by: c.who });
  await audit(c, 'claim.put', id, chk.row.type + ', ' + chk.status + ', ' + (chk.row.ref || 'no reference'));
  return json(200, viewClaim(claim));
}
async function deleteClaim(c) {
  const old = await c.store.getClaim(c.id);
  if (!old || !(await c.store.deleteClaim(c.id))) return notFound();
  await audit(c, 'claim.delete', c.id, text(old.row.type, 12) + ', ' + old.status + ', ' + (text(old.row.ref, 40) || 'no reference'));
  return empty(204);
}

// ---- the three links
async function readSettings(c) {
  const pay = await c.store.getSetting('pay'), tip = await c.store.getSetting('tip');
  return settingsFrom(pay && pay.value, tip && tip.value);
}
async function getSettings(c) {
  return json(200, await readSettings(c));
}
async function putSettings(c) {
  const chk = checkSettings(c.body), set = u => (u ? 'set' : 'empty');
  if (chk.fatal.length) return invalid(chk.fatal);
  await c.store.putSetting('pay', chk.value.pay, { now: c.now, by: c.who });
  await c.store.putSetting('tip', chk.value.tip, { now: c.now, by: c.who });
  await audit(c, 'settings.put', '', 'sponsor link ' + set(chk.value.pay.sponsor.url) + ', spot link ' + set(chk.value.pay.flag.url) + ', tip link ' + set(chk.value.tip.url));
  return json(200, chk.value);
}

// ---- the inbox. The log gets the id and the new state, never a word of the message.
async function listInbox(c) {
  const state = c.req.query.get('state') || 'new';
  if (state !== 'new' && state !== 'done' && state !== 'all') return json(400, { error: 'bad-request' });
  return json(200, { messages: await c.store.listInbox({ state, limit: 200 }) });
}
async function putInboxState(c) {
  const state = checkInboxState(own(c.body, 'state'));
  if (!state) return invalid([SAY.inboxState]);
  if (!(await c.store.setInboxState(c.id, state))) return notFound();
  await audit(c, 'inbox.state', c.id, state);
  return json(200, { id: c.id, state });
}
async function deleteInbox(c) {
  if (!(await c.store.deleteInbox(c.id))) return notFound();
  await audit(c, 'inbox.delete', c.id, '');
  return empty(204);
}

// ---- the AI reader: what it said about the ideas in the inbox. It reads one idea when the owner asks for it, never by itself, and only
// an idea (a correction or a tip may hold private matters and is never handed to it). The key is the Worker secret ANTHROPIC_API_KEY, set
// by the owner; without it everything else works and a reading says plainly that no key is set. The log gets the ruling and the kind of
// request, never a word of the message.
const AI_SORRY = {
  'no-key': 'The AI key is not set on this Desk, so nothing was read. It is the secret ANTHROPIC_API_KEY, which only the owner sets.',
  refused: 'The AI service declined to read this one. Read it yourself.',
  key: 'The AI service did not take the key. Check the secret ANTHROPIC_API_KEY.',
  busy: 'The AI service is busy. Try again in a minute.',
  cut: 'The AI reader did not finish its answer. Try again.',
  failed: 'The AI reader could not read this one just now. Try again in a minute.',
  many: 'The AI reader has done its readings for today (' + AI.maxReads + '). It reads again tomorrow.',
  wait: 'The Desk could not count this reading just now, so nothing was read. Try again in a few seconds.',
  kind: 'Only an idea is handed to the AI reader.'
};
const aiReady = env => typeof env.AI_ASK === 'function' || (typeof env.ANTHROPIC_API_KEY === 'string' && env.ANTHROPIC_API_KEY.length >= 20);
// the function that reaches the model: the tests hand one in (AI_ASK); otherwise the file with the SDK is loaded now, and only now
async function askOf(env) {
  if (typeof env.AI_ASK === 'function') return env.AI_ASK;
  if (!aiReady(env)) return null;
  const m = await import('./ai-client.js');
  return m.makeAsk(env.ANTHROPIC_API_KEY);
}
async function listReadings(c) {
  return json(200, { ready: aiReady(c.env), readings: await c.store.listReadings(200) });
}
async function putReading(c) {
  const m = await c.store.getInbox(c.id);
  if (!m) return notFound();
  if (m.kind !== 'idea') return json(400, { error: 'not-an-idea', message: AI_SORRY.kind });
  if (!aiReady(c.env)) return json(503, { error: 'no-key', message: AI_SORRY['no-key'] });
  // without the counters the daily limit could not be kept, so nothing is read (as with the sign-in and the form)
  if (!c.env.KV) return json(503, { error: 'try-later', message: AI_SORRY.wait });
  const turn = await takeTurn(c.env.KV, 'ai:' + dayOf(c.now), c.now, AI.maxReads, DAY);
  // (busy: the counter could not be read or written, as when two readings are asked for within one second. Nothing was read.)
  if (!turn.ok) return turn.busy ? json(503, { error: 'try-later', message: AI_SORRY.wait }) : json(429, { error: 'too-many', message: AI_SORRY.many });
  // (a client file that cannot be loaded leaves a function that answers "failed": the owner gets the plain sentence, not a bare 500)
  let ask = null;
  try { ask = await askOf(c.env); } catch (e) { ask = async () => ({ ok: false, problem: 'failed' }); }
  const r = await readIdea({ ask, words: m.text });
  if (!r.ok) {
    await audit(c, 'reading.fail', c.id, r.problem);
    return json(r.problem === 'busy' ? 503 : 502, { error: r.problem, message: AI_SORRY[r.problem] || AI_SORRY.failed });
  }
  await c.store.putReading({ id: c.id, result: r.reading, model: r.model, now: c.now, by: c.who });
  await audit(c, 'reading.put', c.id, r.reading.ruling + ', ' + r.reading.category);
  return json(200, { id: c.id, result: r.reading, model: r.model, at: c.now, by: c.who });
}

// ---- the log
async function listAudit(c) {
  const asked = Number(c.req.query.get('limit') || 100);
  const limit = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, 500) : 100;
  return json(200, { rows: await c.store.listAudit(limit) });
}

// ---- the routes: /desk/api/<name> (all) and /desk/api/<name>/<id> (one)
const ROUTES = {
  items: { all: { GET: listItems }, one: { PUT: putItem, DELETE: deleteItem } },
  hide: { all: { GET: getHide, PUT: putHide } },
  claims: { all: { GET: listClaims }, one: { PUT: putClaim, DELETE: deleteClaim } },
  settings: { all: { GET: getSettings, PUT: putSettings } },
  inbox: { all: { GET: listInbox }, one: { PUT: putInboxState, DELETE: deleteInbox } },
  readings: { all: { GET: listReadings }, one: { PUT: putReading } },
  audit: { all: { GET: listAudit } }
};
const allowOf = methods => Object.keys(methods).map(m => (m === 'GET' ? 'GET, HEAD' : m)).join(', ');

export async function adminRoute(c) {
  // with no way to sign in (or no database) nothing here can work: say so plainly instead of asking for a passphrase
  if (!isSetUp(c.env) || !c.store) return json(503, { error: 'desk-not-set-up' });
  const parts = c.req.path.slice('/desk/api/'.length).split('/');
  if (parts.length === 1 && parts[0] === 'session') return sessionRoute(c);
  const route = has(ROUTES, parts[0]) ? ROUTES[parts[0]] : null;
  const methods = route && (parts.length === 1 ? route.all : parts.length === 2 ? route.one : null);
  if (!methods) return notFound();
  const method = c.req.method === 'HEAD' ? 'GET' : c.req.method;
  if (!has(methods, method)) return notAllowed(allowOf(methods));
  const g = await guard(c);
  if (g.refuse) return g.refuse;
  if (parts.length === 2 && !ITEM_ID.test(parts[1])) return json(400, { error: 'bad-id' });
  const body = method === 'PUT' ? (isJson(c.req) ? jsonBody(c.req) : null) : null;
  if (method === 'PUT' && !body) return json(400, { error: 'bad-json' });
  return methods[method](Object.assign({}, c, { who: g.who, id: parts[1], body }));
}

// ---- the daily clean-up (the cron trigger; the tests call it with a moved clock)
// Messages older than 90 days and log rows older than 365 days are deleted. A published item that ended more than 30
// days ago goes back to draft: kept for the owner, off the public file. One log row records the three counts.
export async function retention(env, now) {
  const store = storeOf(env);
  if (!store) return null;
  const published = await store.listItems({ state: 'published' });
  const ended = i => { const end = itemEnd(i.row); return end != null && end + KEEP.endedDays * DAY < now; };
  const done = await store.retention({
    now, by: 'desk', inboxBefore: now - KEEP.inboxDays * DAY, auditBefore: now - KEEP.auditDays * DAY, auditKeep: KEEP.auditRows,
    endIds: published.filter(ended).map(i => i.id)
  });
  await store.addAudit({ at: now, who: 'desk', action: 'retention', target: '', detail: 'messages deleted: ' + done.inbox + ', log rows deleted: ' + done.audit + ', items back to draft: ' + done.items });
  return done;
}
