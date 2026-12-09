// NK15068 Desk tests: stand-ins for what Cloudflare provides. None of this is deployed.
//   memoryStore()   the storage interface of src/store.js, kept in memory (same functions, same results)
//   fakeKv(clock)   a KV namespace: get, put with expirationTtl, delete; expiry follows the test's own clock
//   fakeAssets()    the ASSETS binding: fetch(address) -> a Response for a file under public/
//   bridgeDb()      a D1 binding whose statements wait to be run by someone else (Check-Desk.ps1 runs them in a real
//                   SQLite engine and hands the rows back), so src/store.js itself can be tried against real SQL
import { shape, order, cap, MOST } from '../src/store.js';

// ---- storage in memory. Rows are kept the way the database keeps them (a row as JSON text) and handed back through
// the same shape functions as the D1 implementation, in the same order.
export function memoryStore() {
  const items = new Map(), hidden = new Map(), claims = new Map(), settings = new Map(), inbox = new Map(), readings = new Map();
  let audit = [], lastN = 0;
  const list = (map, kind, sorter, limit, keep = () => true) => Array.from(map.values()).filter(keep).map(shape[kind]).sort(sorter).slice(0, limit);
  const get = (map, kind, id) => (map.has(id) ? shape[kind](map.get(id)) : null);
  return {
    async listItems({ state, limit } = {}) { return list(items, 'item', order.items, cap(limit, MOST.items), r => state !== 'published' || r.state === 'published'); },
    async getItem(id) { return get(items, 'item', id); },
    async putItem({ id, state, row, kind, time, now, by }) {
      const old = items.get(id);
      items.set(id, { id, state, row: JSON.stringify(row), kind, time: time == null ? null : time, created: old ? old.created : now, updated: now, updated_by: by });
      return get(items, 'item', id);
    },
    async deleteItem(id) { return items.delete(id); },
    async countItems() { return items.size; },

    async listHidden() { return list(hidden, 'hidden', order.hidden, MOST.hidden); },
    async setHidden(ids, { now, by }) {
      for (const id of Array.from(hidden.keys())) if (!ids.includes(id)) hidden.delete(id);
      for (const id of ids) if (!hidden.has(id)) hidden.set(id, { id, note: '', at: now, by });
    },

    async listClaims({ live, limit } = {}) {
      const keep = r => !live || r.status === 'approved' || r.status === 'pending';
      return list(claims, 'claim', live ? order.claimsLive : order.claims, cap(limit, MOST.claims), keep);
    },
    async getClaim(id) { return get(claims, 'claim', id); },
    async putClaim({ id, status, row, now, by }) {
      const old = claims.get(id);
      claims.set(id, { id, status, row: JSON.stringify(row), created: old ? old.created : now, updated: now, updated_by: by });
      return get(claims, 'claim', id);
    },
    async deleteClaim(id) { return claims.delete(id); },
    async countClaims() { return claims.size; },

    async getSetting(key) { return get(settings, 'setting', key); },
    async putSetting(key, value, { now, by }) { settings.set(key, { key, value: JSON.stringify(value), updated: now, updated_by: by }); },

    async addInbox({ id, kind, text, ref, item, contact, now }) {
      if (inbox.has(id)) throw new Error('UNIQUE constraint failed: inbox.id');
      inbox.set(id, { id, kind, text, ref, item, contact, state: 'new', created: now });
    },
    async listInbox({ state, limit } = {}) {
      const keep = r => (state !== 'new' && state !== 'done') || r.state === state;
      return list(inbox, 'message', order.inbox, cap(limit, MOST.inbox), keep);
    },
    async getInbox(id) { return get(inbox, 'message', id); },
    async setInboxState(id, state) { if (!inbox.has(id)) return false; inbox.get(id).state = state; return true; },
    async deleteInbox(id) { readings.delete(id); return inbox.delete(id); },
    async countInbox() { return inbox.size; },

    async putReading({ id, result, model, now, by }) { readings.set(id, { id, result: JSON.stringify(result), model, at: now, by }); },
    async listReadings(limit) { return list(readings, 'reading', order.readings, cap(limit, MOST.readings)); },

    async addAudit({ at, who, action, target = '', detail = '' }) { audit.push({ n: ++lastN, at, who, action, target, detail }); },
    async listAudit(limit) { return audit.map(shape.audit).sort(order.audit).slice(0, cap(limit, MOST.audit)); },

    async retention({ now, by, inboxBefore, auditBefore, auditKeep, endIds }) {
      const done = { inbox: 0, audit: 0, items: 0 };
      for (const [id, r] of Array.from(inbox)) if (r.created < inboxBefore) { inbox.delete(id); done.inbox++; }
      for (const id of Array.from(readings.keys())) if (!inbox.has(id)) readings.delete(id);
      const before = audit.length;
      audit = audit.filter(r => !(r.at < auditBefore));
      // the newest auditKeep rows stay, counted from the highest number left (as the SQL does)
      const top = audit.reduce((m, r) => Math.max(m, r.n), 0);
      audit = audit.filter(r => !(r.n <= top - auditKeep));
      done.audit = before - audit.length;
      for (const id of endIds) {
        const r = items.get(id);
        if (r && r.state === 'published') { r.state = 'draft'; r.updated = now; r.updated_by = by; done.items++; }
      }
      return done;
    }
  };
}

// ---- KV. strict: a second write to one key within a second is refused, as the real service does.
export function fakeKv(clock, { strict = false } = {}) {
  const data = new Map();
  const live = key => {
    const e = data.get(key);
    if (e && e.expires && clock() >= e.expires) { data.delete(key); return null; }
    return e || null;
  };
  return {
    async get(key) { const e = live(key); return e ? e.value : null; },
    async put(key, value, opts = {}) {
      const ttl = opts.expirationTtl, old = data.get(key);
      if (ttl !== undefined && !(ttl >= 60)) throw new Error('KV PUT failed: 400 Invalid expiration_ttl');
      if (strict && old && clock() - old.wrote < 1000) throw new Error('KV PUT failed: 429 Too Many Requests');
      data.set(key, { value: String(value), expires: ttl ? clock() + ttl * 1000 : 0, wrote: clock() });
    },
    async delete(key) {
      const old = data.get(key);
      if (strict && old && clock() - old.wrote < 1000) throw new Error('KV DELETE failed: 429 Too Many Requests');
      data.delete(key);
    },
    keys: () => Array.from(data.keys()).filter(k => live(k)),
    values: () => Array.from(data.values()).map(e => e.value)
  };
}

// ---- ASSETS. files: path -> { type, body }. mode 'auto' imitates the default "html_handling" of Cloudflare, where a
// request for /desk/index.html is answered with a redirect to /desk/ (and /desk/contact.html with one to /desk/contact).
export function fakeAssets(files, mode = 'none') {
  const asked = [];
  const answer = path => {
    if (mode === 'auto' && path.endsWith('/index.html')) return new Response(null, { status: 307, headers: { location: path.slice(0, -'index.html'.length) } });
    if (mode === 'auto' && path.endsWith('.html')) return new Response(null, { status: 307, headers: { location: path.slice(0, -'.html'.length) } });
    const real = mode !== 'auto' ? path : path.endsWith('/') ? path + 'index.html' : files[path] ? path : path + '.html';
    const f = files[real];
    return f ? new Response(f.body, { status: 200, headers: { 'content-type': f.type, etag: '"test"' } }) : new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  };
  return { asked, async fetch(address) { const path = new URL(String(address.url || address)).pathname; asked.push(path); return answer(path); } };
}

// ---- a D1 binding that hands every statement to someone outside the page. take() gives the next waiting request
// ({ id, mode: 'all' | 'run' | 'batch', sql, params } or, for a batch, { id, mode, list: [{ sql, params }] });
// give(id, result) answers it with { results: [...], changes: n } (or { error: '...' }).
export function bridgeDb() {
  const queue = [], waiting = new Map();
  let seq = 0;
  const ask = request => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); queue.push(Object.assign({ id }, request)); });
  const d1Result = r => ({ success: true, results: r.results || [], meta: { changes: r.changes || 0 } });
  const stmt = (sql, params) => ({
    sql, params,
    bind: (...next) => stmt(sql, next),
    all: async () => d1Result(await ask({ mode: 'all', sql, params })),
    run: async () => d1Result(await ask({ mode: 'run', sql, params })),
    first: async () => { const r = await ask({ mode: 'all', sql, params }); return (r.results && r.results[0]) || null; }
  });
  return {
    prepare: sql => stmt(sql, []),
    batch: async list => (await ask({ mode: 'batch', list: list.map(s => ({ sql: s.sql, params: s.params })) })).list.map(d1Result),
    take: () => queue.shift() || null,
    give(id, result) {
      const w = waiting.get(id);
      if (!w) return false;
      waiting.delete(id);
      if (result && result.error) w.reject(new Error(String(result.error))); else w.resolve(result || {});
      return true;
    }
  };
}
