// NK15068 Desk: the only file that touches Request, Response and fetch. Everything else works on plain data:
//
//   plain request:  { method, url (absolute), path, query (URLSearchParams), headers (plain object, lower-case names),
//                     body (text, '' when none), ip, tooBig (true when the body was over the limit and was not read) }
//   plain response: { status, headers: [[name, value], ...], body (string | null), asset (a path under public/, when a
//                     static file is to be served) }
//
// Why: a browser page drops the Cookie request header and the Set-Cookie response header from Request and Response
// objects, so logic written against them could not be tested without a server. The two adapters at the end
// (fromRequest, toResponse) are a few lines each and are checked again under the real Cloudflare runtime.

export const MAX_BODY = 65536;
export const NO_STORE = 'no-store';
export const PUBLIC_CACHE = 'public, max-age=30';
const JSON_TYPE = 'application/json; charset=utf-8';

// The rule for every HTML page of the Desk: nothing from another origin, no inline script or style, never inside a frame.
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const encoder = new TextEncoder();
export const byteLength = text => encoder.encode(String(text)).length;

// ---- plain requests
// One place that turns "what arrived" into the plain request, used by the adapter below and by the tests, so both
// see the same header names, path and address.
export function plainRequest({ method, url, headers = {}, body = '', tooBig = false }) {
  const u = new URL(url), low = {};
  for (const name of Object.keys(headers)) low[name.toLowerCase()] = String(headers[name]);
  // Cloudflare sets this header itself and overwrites whatever a visitor sends, so it is the visitor's address
  const ip = (low['cf-connecting-ip'] || '').trim().slice(0, 64);
  return { method: String(method || 'GET').toUpperCase(), url: u.href, path: u.pathname, query: u.searchParams, headers: low, body: typeof body === 'string' ? body : '', ip, tooBig: tooBig === true };
}
export const originOf = req => new URL(req.url).origin;
// "application/json" and "application/json; charset=utf-8" are JSON; "text/plain" and a missing type are not
export const isJson = req => /^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '');
// the body as a JSON object, or null (a list, a number, a string and broken JSON are all "not an object")
export function jsonBody(req) {
  try { const v = JSON.parse(req.body); return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null; }
  catch (e) { return null; }
}

// ---- plain responses
export function json(status, data, cache = NO_STORE, extra = []) {
  return { status, headers: [['content-type', JSON_TYPE], ['x-content-type-options', 'nosniff'], ['cache-control', cache]].concat(extra), body: JSON.stringify(data) };
}
export function empty(status, extra = []) {
  return { status, headers: [['x-content-type-options', 'nosniff'], ['cache-control', NO_STORE]].concat(extra), body: null };
}
export const notAllowed = allow => json(405, { error: 'method-not-allowed' }, NO_STORE, [['allow', allow]]);
export const redirect = to => empty(308, [['location', to]]);
// an HTML page: the security headers of the specification, section 8
export function page(asset, cache = NO_STORE) {
  return { status: 200, headers: [['content-security-policy', CSP], ['x-frame-options', 'DENY'], ['referrer-policy', 'no-referrer'], ['x-content-type-options', 'nosniff'], ['cache-control', cache]], body: null, asset };
}
// a script or a style sheet of a page: always checked again with the server, so a new version shows at once
export function staticFile(asset) {
  return { status: 200, headers: [['x-content-type-options', 'nosniff'], ['referrer-policy', 'no-referrer'], ['cache-control', 'no-cache']], body: null, asset };
}

// ---- reading JSON from another service (only the Cloudflare Access key list uses this): a time limit, a size limit,
// no cookies, and never a redirect to somewhere else. Throws when the answer is not usable.
export async function getJson(env, address, { timeoutMs = 5000, maxBytes = 200000 } = {}) {
  const doFetch = env.FETCH || fetch;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : 0;
  try {
    const res = await doFetch(address, { method: 'GET', redirect: 'error', headers: { accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
    if (!res || !res.ok) throw new Error('answered ' + (res ? res.status : 'nothing'));
    const body = await res.text();
    if (body.length > maxBytes) throw new Error('too big');
    return JSON.parse(body);
  } finally { if (timer) clearTimeout(timer); }
}

// ---- the two adapters (not fully testable in a browser: see the README, "What is not verified")
// The body is read as a stream and given up on as soon as it passes the limit, so a huge upload is never held in memory.
async function readBody(request, max) {
  const declared = Number(request.headers.get('content-length'));
  if (declared > max) return { text: '', tooBig: true };
  if (!request.body) return { text: '', tooBig: false };
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { try { await reader.cancel(); } catch (e) { /* the sender went away: nothing to cancel */ } return { text: '', tooBig: true }; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return { text: new TextDecoder().decode(all), tooBig: false };
}
// Request -> plain request. A body over 64 KB is not read: the plain request says tooBig, and handle() answers 413.
export async function fromRequest(request) {
  const headers = {};
  request.headers.forEach((value, name) => { headers[name] = value; });
  const body = await readBody(request, MAX_BODY);
  return plainRequest({ method: request.method, url: request.url, headers, body: body.text, tooBig: body.tooBig });
}
// plain response -> Response. append (not set) keeps two cookies as two headers.
export function toResponse(plain) {
  const headers = new Headers();
  for (const [name, value] of plain.headers) headers.append(name, value);
  const noBody = plain.body == null || plain.status === 204 || plain.status === 304;
  return new Response(noBody ? null : plain.body, { status: plain.status, headers });
}
// a static file from the ASSETS binding, with the plain response's headers laid over its own (the file's type is kept)
export function withHeaders(file, plain, method = 'GET') {
  const headers = new Headers(file.headers);
  for (const [name, value] of plain.headers) headers.set(name, value);
  return new Response(method === 'HEAD' ? null : file.body, { status: file.status, headers });
}
