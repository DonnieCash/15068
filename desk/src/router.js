// NK15068 Desk: the routes. handle(req, env, ctx) takes a plain request and gives a plain response (see http.js), so
// the tests call it directly with any headers they like and read set-cookie from what comes back.
//
//   /desk/                 the Desk page            /desk/contact      the public "Tell NK15068" page
//   /desk/v1/...           the public endpoints     /desk/api/...      the admin endpoints
//
// env in production: DB (D1), KV, ASSETS, DESK_KEY, ACCESS_TEAM, ACCESS_AUD, DESK_EMAILS, MAP_BASE.
// env in the tests:  STORE (a memory store) in place of DB, NOW (a clock), FETCH (a fake network), LOG (a quiet logger).
import { json, redirect, page, staticFile, notAllowed, byteLength, MAX_BODY } from './http.js';
import { storeOf } from './store.js';
import { publicRoute } from './public.js';
import { adminRoute } from './admin.js';

// The static files, each named here: nothing under public/ is served unless this list says so. The Desk page is
// never kept by a browser; the public page and the scripts are checked again with the server on every visit.
const FILES = {
  '/desk': () => redirect('/desk/'),
  '/desk/': () => page('/desk/index.html'),
  '/desk/index.html': () => redirect('/desk/'),
  '/desk/contact': () => page('/desk/contact.html', 'no-cache'),
  '/desk/contact/': () => redirect('/desk/contact'),
  '/desk/contact.html': () => redirect('/desk/contact'),
  '/desk/app.js': () => staticFile('/desk/app.js'),
  '/desk/app.css': () => staticFile('/desk/app.css'),
  '/desk/contact.js': () => staticFile('/desk/contact.js')
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// The session cookie is marked Secure, and a browser drops such a cookie on plain http: signing in would then seem to
// do nothing. So plain http is sent to https at once, and a write over it is refused. A computer's own address (used
// while developing) is left alone: browsers treat it as safe.
const OWN_COMPUTER = /^(?:localhost|127\.0\.0\.1|\[::1\])$|\.localhost$|\.test$/;
function plainHttp(req) {
  const u = new URL(req.url);
  if (u.protocol !== 'http:' || OWN_COMPUTER.test(u.hostname)) return null;
  u.protocol = 'https:';
  return req.method === 'GET' || req.method === 'HEAD' ? redirect(u.href) : json(400, { error: 'https-only' });
}

async function route(req, env, ctx) {
  const insecure = plainHttp(req);
  if (insecure) return insecure;
  if (req.tooBig || byteLength(req.body) > MAX_BODY) return json(413, { error: 'too-big' });
  if (has(FILES, req.path)) return req.method === 'GET' || req.method === 'HEAD' ? FILES[req.path]() : notAllowed('GET, HEAD');
  // the one place that reads the clock and picks the store for a request
  const c = { req, env, ctx, now: typeof env.NOW === 'function' ? env.NOW() : Date.now(), store: storeOf(env) };
  if (req.path.startsWith('/desk/v1/')) return publicRoute(c);
  if (req.path.startsWith('/desk/api/')) return adminRoute(c);
  return json(404, { error: 'not-found' });
}
// What went wrong goes to the log as one short line, never to the visitor, and never with anything the request carried.
function report(env, e) {
  const log = env && typeof env.LOG === 'function' ? env.LOG : console.error;
  log('nk15068-desk: a request failed: ' + (e && e.message ? String(e.message).slice(0, 200) : 'unknown error'));
}

export async function handle(req, env, ctx) {
  let res;
  try { res = await route(req, env || {}, ctx); }
  catch (e) { report(env, e); res = json(500, { error: 'server' }); }
  // HEAD: the same answer as GET, without its body
  return req && req.method === 'HEAD' ? Object.assign({}, res, { body: null }) : res;
}
