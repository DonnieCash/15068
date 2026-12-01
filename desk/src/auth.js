// NK15068 Desk: who is asking. Passphrase sessions (a signed cookie), Cloudflare Access tokens, the counters kept in
// KV (wrong passphrases, messages from one address), the checks every write must pass, and ids that cannot be guessed.
// Nothing here stores a visitor's address: a counter's name is a keyed hash (HMAC) of the address, the day and a fixed
// word, under a key derived from the Desk's own secret, so a stored name cannot be turned back into an address by
// trying every address.
import { json, empty, notAllowed, getJson, originOf, isJson, jsonBody, NO_STORE } from './http.js';
import { mapBase } from './rules.js';

const encoder = new TextEncoder();
const COOKIE = '__Secure-desk';
const SESSION_SECONDS = 43200;
const SESSION_LABEL = 'nk15068-desk-session-v1';
const HOUR = 3600000;
const FAIL = { most: 5, windowMs: 15 * 60000, word: 'nk15068-desk-key', logged: 60 };
const COUNTER_LABEL = 'nk15068-desk-counters-v1';
export const TIP = { perHour: 5, perDay: 300, word: 'nk15068-desk-tip' };

// ---- small tools
function toB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/[+]/g, '-').replace(/[/]/g, '_').replace(/=+$/, '');
}
// bytes, or null when the text is not base64url
function fromB64url(text) {
  if (typeof text !== 'string' || !text || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4));
    return Uint8Array.from(bin, ch => ch.charCodeAt(0));
  } catch (e) { return null; }
}
const sha256 = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
// every byte is looked at, whatever the others were: how long the comparison takes says nothing about where they differ
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export const dayOf = now => new Date(now).toISOString().slice(0, 10);
// an id like "incident-20261130-k7m2p9qa": a word, the day, and letters from the system's random source (32 symbols,
// so a byte maps onto them with no bias)
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
export function randomId(word, now, length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let tail = '';
  for (const b of bytes) tail += ID_ALPHABET[b & 31];
  return word + '-' + dayOf(now).replace(/-/g, '') + '-' + tail;
}

// ---- which ways of signing in are switched on
// a passphrase shorter than 16 characters is treated as not set: a short one must never open the Desk
export function keyOf(env) {
  const k = env && typeof env.DESK_KEY === 'string' ? env.DESK_KEY : '';
  return k.length >= 16 ? k : '';
}
// Cloudflare Access: all three settings, or it is off. The team is one name ("myteam"); a pasted full address is cut down to it.
export function accessOf(env) {
  const word = v => (typeof v === 'string' ? v.trim() : '');
  const team = word(env && env.ACCESS_TEAM).toLowerCase().replace(/^https:[/][/]/, '').replace(/[/]+$/, '').replace(/\.cloudflareaccess\.com$/, '');
  const aud = word(env && env.ACCESS_AUD);
  const emails = word(env && env.DESK_EMAILS).toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(team) || !aud || !emails.length) return null;
  return { team, aud, emails, issuer: 'https://' + team + '.cloudflareaccess.com' };
}
export const ways = env => ({ key: !!keyOf(env), access: !!accessOf(env) });
export const isSetUp = env => { const w = ways(env); return w.key || w.access; };

// ---- the passphrase and its session cookie
async function keyMatches(env, given) {
  const key = keyOf(env);
  if (!key || typeof given !== 'string' || given.length > 1000) return false;
  return sameBytes(await sha256(key), await sha256(given));
}
const hmacKey = (raw, uses) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, uses);
// the signing key is derived from the passphrase, so changing DESK_KEY ends every session at once
async function sessionKey(env) {
  const master = await hmacKey(encoder.encode(keyOf(env)), ['sign']);
  return hmacKey(await crypto.subtle.sign('HMAC', master, encoder.encode(SESSION_LABEL)), ['sign', 'verify']);
}
// v1.<expiry ms>.<16 random bytes>.<HMAC-SHA256 over the first three parts>
export async function makeToken(env, now) {
  const head = 'v1.' + (Math.floor(now) + SESSION_SECONDS * 1000) + '.' + toB64url(crypto.getRandomValues(new Uint8Array(16)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await sessionKey(env), encoder.encode(head)));
  return head + '.' + toB64url(sig);
}
export async function tokenIsGood(env, token, now) {
  if (!keyOf(env) || typeof token !== 'string' || token.length > 200) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || !/^\d{13,14}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{22}$/.test(parts[2])) return false;
  const sig = fromB64url(parts[3]);
  // only the one spelling of the signature that makeToken writes is taken (base64 has spare bits in its last character)
  if (!sig || sig.length !== 32 || toB64url(sig) !== parts[3] || !(Number(parts[1]) > now)) return false;
  return crypto.subtle.verify('HMAC', await sessionKey(env), sig, encoder.encode(parts.slice(0, 3).join('.')));
}
const cookieLine = (value, maxAge) => COOKIE + '=' + value + '; Path=/desk; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge;
// every value sent under the cookie's name (another page of the site could have set a second one: any good one counts)
function cookieValues(header) {
  const out = [];
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) out.push(part.slice(i + 1).trim());
  }
  // (twenty, not five: a page of a neighbouring address that plants a handful of junk cookies must not push the real one out)
  return out.slice(0, 20);
}

// ---- Cloudflare Access (NOT verified against the real service: see the README)
// team -> { at, keys: Map(key id -> public key) }, kept for an hour
const accessKeys = new Map();
export function forgetAccessKeys() { accessKeys.clear(); }
async function loadAccessKeys(env, cfg, now) {
  const data = await getJson(env, cfg.issuer + '/cdn-cgi/access/certs');
  const keys = new Map();
  for (const jwk of (data && Array.isArray(data.keys) ? data.keys.slice(0, 10) : [])) {
    if (!jwk || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') continue;
    // only the numbers of the key are taken: what the key is "for" is decided here (RS256, verify), never by the list
    try { keys.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])); }
    catch (e) { /* a key this engine cannot read is skipped */ }
  }
  accessKeys.set(cfg.team, { at: now, keys });
  return keys;
}
async function accessKey(env, cfg, kid, now) {
  let held = accessKeys.get(cfg.team);
  if (held && (now - held.at > HOUR || now < held.at)) held = null;
  if (held && held.keys.has(kid)) return held.keys.get(kid);
  // an unknown key id right after a read is not worth another request (a flood of made-up ids must not become a flood of requests)
  if (held && now - held.at < 60000) return null;
  try { return (await loadAccessKeys(env, cfg, now)).get(kid) || null; }
  catch (e) { return null; }
}
function jwtPart(text) {
  const bytes = fromB64url(text);
  if (!bytes) return null;
  try { const v = JSON.parse(new TextDecoder().decode(bytes)); return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null; }
  catch (e) { return null; }
}
// the email a verified token is for, when every claim fits; '' otherwise
function emailFrom(claims, cfg, now) {
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== cfg.issuer || !aud.includes(cfg.aud)) return '';
  if (typeof claims.exp !== 'number' || !(claims.exp * 1000 > now)) return '';
  // a minute of grace for "not before": two well-kept clocks still differ by a little
  if (claims.nbf !== undefined && !(typeof claims.nbf === 'number' && claims.nbf * 1000 <= now + 60000)) return '';
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  return email && email.length <= 254 && cfg.emails.includes(email) ? email : '';
}
// The allowlisted email an Access token signs this request in as, or ''. A bad or missing token is simply "not
// signed in by Access": it is never an error, and the passphrase cookie may still sign the request in.
export async function accessEmail(req, env, now) {
  const cfg = accessOf(env), token = req.headers['cf-access-jwt-assertion'];
  if (!cfg || typeof token !== 'string' || !token || token.length > 8192) return '';
  const parts = token.split('.');
  if (parts.length !== 3) return '';
  const head = jwtPart(parts[0]), claims = jwtPart(parts[1]), sig = fromB64url(parts[2]);
  // the algorithm is fixed here: a token that names another one ("none", HS256) is refused before any key is looked up
  if (!head || !claims || !sig || head.alg !== 'RS256' || typeof head.kid !== 'string') return '';
  const key = await accessKey(env, cfg, head.kid, now);
  if (!key) return '';
  const good = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sig, encoder.encode(parts[0] + '.' + parts[1]));
  return good ? emailFrom(claims, cfg, now) : '';
}

export async function whoIs(req, env, now) {
  const email = await accessEmail(req, env, now);
  if (email) return { signedIn: true, who: email, via: 'access' };
  for (const token of cookieValues(req.headers.cookie)) {
    if (await tokenIsGood(env, token, now)) return { signedIn: true, who: 'owner', via: 'key' };
  }
  return { signedIn: false, who: '', via: '' };
}

// ---- the checks a write must pass
export const sameOrigin = req => req.headers.origin === originOf(req);
// the page's own header AND the page's own origin: a form or a script on another site can send neither
export const writeAllowed = req => req.headers['x-desk-request'] === '1' && sameOrigin(req);
// For an admin route: { who } for a signed-in request, or { refuse: a plain response }.
export async function guard(c) {
  const who = await whoIs(c.req, c.env, c.now);
  if (!who.signedIn) return { refuse: json(401, { error: 'sign-in' }) };
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !writeAllowed(c.req)) return { refuse: json(403, { error: 'bad-origin' }) };
  return { who: who.who };
}

// ---- counters in KV
// The address a counter is kept for. An IPv6 address counts as its network (the first 64 bits): one household or one
// rented server holds a whole such network, and could otherwise take a fresh address for every try.
export function counterAddress(address) {
  const a = String(address || '').trim().toLowerCase();
  if (!a) return 'unknown';
  if (a.split(':').length < 3 || !/^[0-9a-f:.]+$/.test(a)) return a;
  const [head, tail] = a.split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const groups = a.includes('::') ? left.concat(new Array(Math.max(0, 8 - left.length - right.length)).fill('0'), right) : left;
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
// The secret the counters' names are keyed with: the passphrase when one is set; on a Desk that is opened by Cloudflare
// Access alone, the Access audience tag (also a secret of this Desk). With neither there is no secret to key with, and
// the fixed label alone is used: such a Desk is "not set up" and takes no sign-in anyway.
function counterSecret(env) {
  const cfg = accessOf(env);
  return keyOf(env) || (cfg ? cfg.aud : '') || COUNTER_LABEL;
}
// the name of one address's counter: the first 16 hex characters of HMAC-SHA256, under a key derived from the Desk's
// secret, of the address (an IPv6 address as its /64), the UTC day and a fixed word
export async function bucket(env, prefix, address, now, word) {
  const master = await hmacKey(encoder.encode(counterSecret(env)), ['sign']);
  const key = await hmacKey(await crypto.subtle.sign('HMAC', master, encoder.encode(COUNTER_LABEL)), ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(counterAddress(address) + '|' + dayOf(now) + '|' + word)));
  return prefix + hex(mac).slice(0, 16);
}
// the open window of a counter: { n (tries so far), t (when the window opened) }; n is 0 when none is open
// (null: the counter could not be read at all. A value that is there but damaged counts as "no window open": a broken
// counter must not lock the owner out for a day.)
async function readWindow(kv, key, now, windowMs) {
  let raw = null, v = null;
  try { raw = await kv.get(key); } catch (e) { return null; }
  try { v = JSON.parse(raw); } catch (e) { v = null; }
  if (!v || typeof v.n !== 'number' || typeof v.t !== 'number' || now - v.t >= windowMs || now < v.t) return { n: 0, t: now };
  return { n: v.n, t: v.t };
}
// One try against a limit. The try is counted BEFORE the work it guards, and a counter that cannot be read or written
// counts as "over": KV refuses a second write to one key within a second, so two requests in the same second cannot
// both slip under the limit. Returns { ok: true, used } or { ok: false, retryAfter (seconds), busy (the counter failed) }.
export async function takeTurn(kv, key, now, most, windowMs) {
  const w = await readWindow(kv, key, now, windowMs);
  if (!w) return { ok: false, retryAfter: 60, busy: true };
  if (w.n >= most) return { ok: false, retryAfter: Math.max(1, Math.ceil((w.t + windowMs - now) / 1000)), busy: false };
  try { await kv.put(key, JSON.stringify({ n: w.n + 1, t: w.t }), { expirationTtl: 86400 }); }
  catch (e) { return { ok: false, retryAfter: 2, busy: true }; }
  return { ok: true, used: w.n + 1 };
}

// ---- /desk/api/session
// After a right passphrase this address's own count is cleared (another address's wrong tries stay counted). The try
// was counted a moment ago, and KV refuses a second write to one key within a second: so on Cloudflare the clearing
// waits just over a second, after the answer has gone out. Where nothing can wait (the tests), it is done at once.
function clearCount(c, counter) {
  const clear = async () => { try { await c.env.KV.delete(counter); } catch (e) { /* the count simply ends with its window */ } };
  if (!c.ctx || typeof c.ctx.waitUntil !== 'function') return clear();
  // (env.SLEEP: the tests' own way of letting time pass, like env.NOW)
  const sleep = typeof c.env.SLEEP === 'function' ? c.env.SLEEP : ms => new Promise(done => setTimeout(done, ms));
  c.ctx.waitUntil(Promise.resolve(sleep(1100)).then(clear));
  return null;
}
async function signIn(c) {
  const { req, env, now, store } = c;
  if (!keyOf(env)) return json(403, { error: 'key-off' });
  if (!env.KV) return json(503, { error: 'try-later' });
  const body = isJson(req) ? jsonBody(req) : null;
  if (!body || typeof body.key !== 'string') return json(400, { error: 'bad-request' });
  const counter = await bucket(env, 'f:', req.ip, now, FAIL.word);
  const turn = await takeTurn(env.KV, counter, now, FAIL.most, FAIL.windowMs);
  // a counter that cannot be read or written is not "too many wrong tries": the Desk says it is not ready, and takes no passphrase
  if (!turn.ok && turn.busy) return json(503, { error: 'try-later' }, NO_STORE, [['retry-after', String(turn.retryAfter)]]);
  if (!turn.ok) return json(429, { error: 'too-many-tries', retryAfter: turn.retryAfter }, NO_STORE, [['retry-after', String(turn.retryAfter)]]);
  if (!(await keyMatches(env, body.key))) {
    // The log keeps at most 60 wrong tries a day: a flood of them from many addresses must not push the owner's own
    // rows out of the log. (A try that cannot be counted here is simply not logged; it was refused all the same.)
    const logged = await takeTurn(env.KV, 'fl:' + dayOf(now), now, FAIL.logged, 86400000);
    if (logged.ok) await store.addAudit({ at: now, who: 'visitor', action: 'session.fail', target: '', detail: 'wrong passphrase, try ' + turn.used + ' of ' + FAIL.most + (logged.used === FAIL.logged ? ' (further wrong tries are not logged today)' : '') });
    return json(401, { error: 'wrong-key', left: FAIL.most - turn.used });
  }
  await clearCount(c, counter);
  await store.addAudit({ at: now, who: 'owner', action: 'session.start', target: '', detail: 'passphrase' });
  return empty(204, [['set-cookie', cookieLine(await makeToken(env, now), SESSION_SECONDS)]]);
}
// GET never answers 401, so the page can decide what to show. mapBase tells the page where the map's own rules live.
export async function sessionRoute(c) {
  const { req, env, now } = c;
  if (req.method === 'GET' || req.method === 'HEAD') {
    const who = await whoIs(req, env, now);
    return json(200, { signedIn: who.signedIn, who: who.who, via: who.via, ways: ways(env), mapBase: mapBase(env.MAP_BASE) });
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') return notAllowed('GET, HEAD, POST, DELETE');
  if (!writeAllowed(req)) return json(403, { error: 'bad-origin' });
  if (req.method === 'DELETE') return empty(204, [['set-cookie', cookieLine('', 0)]]);
  return signIn(c);
}
