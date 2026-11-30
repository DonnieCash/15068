// NK15068 Desk: storage. One small interface with two implementations that give the same results: the D1 one in this
// file, and the memory one the tests use (desk/test/fakes.js). Every SQL text lives in the one object SQL (name -> text,
// numbered parameters ?1 ?2 ...), so a check can compile each of them against migrations/0001_init.sql with a real
// SQLite engine. Nothing outside this file writes SQL.
//
// The interface (every function is async):
//   listItems({ state, limit })   newest time first, rows without a time last; state 'published' gives only those
//   getItem(id)  putItem({ id, state, row, kind, time, now, by })  deleteItem(id) -> true when a row went  countItems()
//   listHidden()  setHidden(ids, { now, by })   (ids that stay hidden keep who hid them and when)
//   listClaims({ live, limit })   newest first; live: only approved and pending, OLDEST first (on the map the earlier row wins)
//   getClaim(id)  putClaim({ id, status, row, now, by })  deleteClaim(id)  countClaims()
//   getSetting(key)  putSetting(key, value, { now, by })
//   addInbox({ id, kind, text, ref, item, contact, now })  listInbox({ state, limit })  setInboxState(id, state)
//   deleteInbox(id)  countInbox()  getInbox(id)
//   putReading({ id, result, model, now, by })  listReadings(limit)   (what the AI reader said about a message; it goes when the message goes)
//   addAudit({ at, who, action, target, detail })  listAudit(limit)
//   retention({ now, by, inboxBefore, auditBefore, auditKeep, endIds }) -> { inbox, audit, items }
// Times are milliseconds, ids are text, a row is kept as JSON text and handed back as an object.

const ITEM = 'id, state, "row", kind, time, created, updated, updated_by';
const CLAIM = 'id, status, "row", created, updated, updated_by';
const MESSAGE = 'id, kind, "text", ref, item, contact, state, created';
const ITEM_ORDER = ' ORDER BY (time IS NULL), time DESC, updated DESC, id LIMIT ?1';

export const SQL = {
  itemsAll: 'SELECT ' + ITEM + ' FROM items' + ITEM_ORDER,
  itemsPublished: 'SELECT ' + ITEM + ' FROM items WHERE state = \'published\'' + ITEM_ORDER,
  itemGet: 'SELECT ' + ITEM + ' FROM items WHERE id = ?1',
  itemPut: 'INSERT INTO items (' + ITEM + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(id) DO UPDATE SET state = excluded.state, "row" = excluded."row", kind = excluded.kind, time = excluded.time, updated = excluded.updated, updated_by = excluded.updated_by',
  itemDelete: 'DELETE FROM items WHERE id = ?1',
  itemCount: 'SELECT COUNT(*) AS n FROM items',
  itemsToDraft: 'UPDATE items SET state = \'draft\', updated = ?2, updated_by = ?3 WHERE state = \'published\' AND id IN (SELECT value FROM json_each(?1))',
  hiddenAll: 'SELECT id, note, at, "by" FROM hidden ORDER BY id LIMIT ?1',
  hiddenDrop: 'DELETE FROM hidden WHERE id NOT IN (SELECT value FROM json_each(?1))',
  hiddenAdd: 'INSERT OR IGNORE INTO hidden (id, note, at, "by") SELECT value, \'\', ?2, ?3 FROM json_each(?1)',
  claimsAll: 'SELECT ' + CLAIM + ' FROM claims ORDER BY created DESC, id LIMIT ?1',
  claimsLive: 'SELECT ' + CLAIM + ' FROM claims WHERE status IN (\'approved\', \'pending\') ORDER BY created, id LIMIT ?1',
  claimGet: 'SELECT ' + CLAIM + ' FROM claims WHERE id = ?1',
  claimPut: 'INSERT INTO claims (' + CLAIM + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET status = excluded.status, "row" = excluded."row", updated = excluded.updated, updated_by = excluded.updated_by',
  claimDelete: 'DELETE FROM claims WHERE id = ?1',
  claimCount: 'SELECT COUNT(*) AS n FROM claims',
  settingGet: 'SELECT "key", value, updated, updated_by FROM settings WHERE "key" = ?1',
  settingPut: 'INSERT INTO settings ("key", value, updated, updated_by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT("key") DO UPDATE SET value = excluded.value, updated = excluded.updated, updated_by = excluded.updated_by',
  inboxAdd: 'INSERT INTO inbox (' + MESSAGE + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6, \'new\', ?7)',
  inboxGet: 'SELECT ' + MESSAGE + ' FROM inbox WHERE id = ?1',
  inboxAll: 'SELECT ' + MESSAGE + ' FROM inbox ORDER BY created DESC, id LIMIT ?1',
  inboxByState: 'SELECT ' + MESSAGE + ' FROM inbox WHERE state = ?1 ORDER BY created DESC, id LIMIT ?2',
  inboxState: 'UPDATE inbox SET state = ?2 WHERE id = ?1',
  inboxDelete: 'DELETE FROM inbox WHERE id = ?1',
  inboxCount: 'SELECT COUNT(*) AS n FROM inbox',
  inboxOld: 'DELETE FROM inbox WHERE created < ?1',
  readingPut: 'INSERT INTO readings (id, result, model, at, "by") VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(id) DO UPDATE SET result = excluded.result, model = excluded.model, at = excluded.at, "by" = excluded."by"',
  readingsAll: 'SELECT id, result, model, at, "by" FROM readings ORDER BY at DESC, id LIMIT ?1',
  readingDelete: 'DELETE FROM readings WHERE id = ?1',
  readingsOrphans: 'DELETE FROM readings WHERE id NOT IN (SELECT id FROM inbox)',
  auditAdd: 'INSERT INTO audit (at, who, action, target, detail) VALUES (?1, ?2, ?3, ?4, ?5)',
  auditList: 'SELECT n, at, who, action, target, detail FROM audit ORDER BY n DESC LIMIT ?1',
  auditOld: 'DELETE FROM audit WHERE at < ?1',
  auditCap: 'DELETE FROM audit WHERE n <= (SELECT MAX(n) FROM audit) - ?1'
};

// ---- one database row -> what the rest of the Desk sees. Both implementations use these, so they cannot drift apart.
// a row's JSON read back: anything that is not an object (a damaged cell) becomes an empty row instead of an error
const parse = json => { try { const v = JSON.parse(json); return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
export const shape = {
  item: r => ({ id: r.id, state: r.state, row: parse(r.row), kind: r.kind, time: r.time == null ? null : Number(r.time), created: Number(r.created), updated: Number(r.updated), updated_by: r.updated_by }),
  hidden: r => ({ id: r.id, note: r.note, at: Number(r.at), by: r.by }),
  claim: r => ({ id: r.id, status: r.status, row: parse(r.row), created: Number(r.created), updated: Number(r.updated), updated_by: r.updated_by }),
  setting: r => ({ key: r.key, value: parse(r.value), updated: Number(r.updated), updated_by: r.updated_by }),
  message: r => ({ id: r.id, kind: r.kind, text: r.text, ref: r.ref, item: r.item, contact: r.contact, state: r.state, created: Number(r.created) }),
  audit: r => ({ n: Number(r.n), at: Number(r.at), who: r.who, action: r.action, target: r.target, detail: r.detail }),
  reading: r => ({ id: r.id, result: parse(r.result), model: r.model, at: Number(r.at), by: r.by })
};
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// the same orders as the ORDER BY texts above, for the memory implementation
export const order = {
  items: (a, b) => ((a.time == null) - (b.time == null)) || (b.time - a.time) || (b.updated - a.updated) || byId(a, b),
  hidden: byId,
  claims: (a, b) => (b.created - a.created) || byId(a, b),
  claimsLive: (a, b) => (a.created - b.created) || byId(a, b),
  inbox: (a, b) => (b.created - a.created) || byId(a, b),
  audit: (a, b) => b.n - a.n,
  readings: (a, b) => (b.at - a.at) || byId(a, b)
};
// how many rows a list may ever hand back, whatever the caller asks for
export const cap = (limit, most) => { const n = Math.floor(Number(limit)); return n >= 1 && n <= most ? n : most; };
export const MOST = { items: 500, hidden: 500, claims: 2000, inbox: 200, audit: 500, readings: 200 };

// The store of a request: the one the tests hand in (env.STORE), else D1 (env.DB), else none. Nothing reads storage any other way.
export const storeOf = env => (env && env.STORE) || (env && env.DB ? d1Store(env.DB) : null);

// ---- the D1 implementation. db is the D1 binding: prepare(sql).bind(...).first() / .all() / .run(), and batch([...]).
export function d1Store(db) {
  const stmt = (sql, args) => (args.length ? db.prepare(sql).bind(...args) : db.prepare(sql));
  const all = async (sql, ...args) => { const r = await stmt(sql, args).all(); return (r && r.results) || []; };
  const first = (sql, ...args) => stmt(sql, args).first();
  // how many rows a write changed
  const run = async (sql, ...args) => { const r = await stmt(sql, args).run(); return (r && r.meta && Number(r.meta.changes)) || 0; };
  const one = async (kind, sql, ...args) => { const r = await first(sql, ...args); return r ? shape[kind](r) : null; };
  const count = async sql => { const r = await first(sql); return r ? Number(r.n) : 0; };

  return {
    async listItems({ state, limit } = {}) { return (await all(state === 'published' ? SQL.itemsPublished : SQL.itemsAll, cap(limit, MOST.items))).map(shape.item); },
    getItem: id => one('item', SQL.itemGet, id),
    async putItem({ id, state, row, kind, time, now, by }) {
      await run(SQL.itemPut, id, state, JSON.stringify(row), kind, time == null ? null : time, now, now, by);
      return one('item', SQL.itemGet, id);
    },
    async deleteItem(id) { return (await run(SQL.itemDelete, id)) > 0; },
    countItems: () => count(SQL.itemCount),

    async listHidden() { return (await all(SQL.hiddenAll, MOST.hidden)).map(shape.hidden); },
    // both statements in one batch (D1 runs a batch as one transaction): the list is never seen half replaced
    async setHidden(ids, { now, by }) {
      const list = JSON.stringify(ids);
      await db.batch([db.prepare(SQL.hiddenDrop).bind(list), db.prepare(SQL.hiddenAdd).bind(list, now, by)]);
    },

    async listClaims({ live, limit } = {}) { return (await all(live ? SQL.claimsLive : SQL.claimsAll, cap(limit, MOST.claims))).map(shape.claim); },
    getClaim: id => one('claim', SQL.claimGet, id),
    async putClaim({ id, status, row, now, by }) {
      await run(SQL.claimPut, id, status, JSON.stringify(row), now, now, by);
      return one('claim', SQL.claimGet, id);
    },
    async deleteClaim(id) { return (await run(SQL.claimDelete, id)) > 0; },
    countClaims: () => count(SQL.claimCount),

    getSetting: key => one('setting', SQL.settingGet, key),
    async putSetting(key, value, { now, by }) { await run(SQL.settingPut, key, JSON.stringify(value), now, by); },

    async addInbox({ id, kind, text, ref, item, contact, now }) { await run(SQL.inboxAdd, id, kind, text, ref, item, contact, now); },
    async listInbox({ state, limit } = {}) {
      const n = cap(limit, MOST.inbox);
      const rows = state === 'new' || state === 'done' ? await all(SQL.inboxByState, state, n) : await all(SQL.inboxAll, n);
      return rows.map(shape.message);
    },
    getInbox: id => one('message', SQL.inboxGet, id),
    async setInboxState(id, state) { return (await run(SQL.inboxState, id, state)) > 0; },
    // (a message takes the AI reader's reading of it along when it goes)
    async deleteInbox(id) { const gone = (await run(SQL.inboxDelete, id)) > 0; await run(SQL.readingDelete, id); return gone; },
    countInbox: () => count(SQL.inboxCount),

    async putReading({ id, result, model, now, by }) { await run(SQL.readingPut, id, JSON.stringify(result), model, now, by); },
    async listReadings(limit) { return (await all(SQL.readingsAll, cap(limit, MOST.readings))).map(shape.reading); },

    async addAudit({ at, who, action, target = '', detail = '' }) { await run(SQL.auditAdd, at, who, action, target, detail); },
    async listAudit(limit) { return (await all(SQL.auditList, cap(limit, MOST.audit))).map(shape.audit); },

    // the daily clean-up: old messages and old log rows go, and the items named in endIds go back to draft
    async retention({ now, by, inboxBefore, auditBefore, auditKeep, endIds }) {
      const inbox = await run(SQL.inboxOld, inboxBefore);
      await run(SQL.readingsOrphans);   // (a reading does not outlive its message)
      const audit = (await run(SQL.auditOld, auditBefore)) + (await run(SQL.auditCap, auditKeep));
      const items = endIds.length ? await run(SQL.itemsToDraft, JSON.stringify(endIds), now, by) : 0;
      return { inbox, audit, items };
    }
  };
}
