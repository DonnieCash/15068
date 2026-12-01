# NK15068 Desk: the backend of the live map (specification, 2026-11-30)

The Desk is the owner's back office for the NK15068 live map: one small Cloudflare Worker with a D1 database and a KV namespace, served on the site's own address under `/desk/`. It is written fresh for NK15068. Nothing in it is copied from any client project.

What it is for:

1. The owner adds, edits and ends **live items** (a fire, a story, a score, an event, a notice) from a phone, and the map shows them within a minute. Today this means editing a JSON file and publishing the site again.
2. The owner **hides or shows** rows of the saved site board (news briefs and calendar) without a new build.
3. The owner **approves sponsor hours and map spots** and sets the **payment links**, instead of keeping a published Google Sheet.
4. Visitors send **corrections and tips privately** (today the only channel is a public GitHub form).
5. Every change is written to a **log**.

It must run where the owner cannot be asked to do much: a phone, one passphrase, plain words.

## 1. Where it runs and what it is made of

* One Worker, name `nk15068-desk`, route `nk15068.com/desk/*` (same origin as the map, so the map needs no cross-origin permission and no new content-security rule).
* Bindings: `DB` (D1 database `nk15068-desk`), `KV` (a KV namespace, for rate limits only), `ASSETS` (static files: the Desk page and the public contact page).
* Secrets and variables (never in the repository, never in a file here):
  * `DESK_KEY` (secret): the owner's passphrase, 16 characters or more. With no `DESK_KEY`, passphrase sign-in is off.
  * `ACCESS_TEAM` (variable, optional): the Cloudflare Access team name (`<team>.cloudflareaccess.com`), `ACCESS_AUD` (variable, optional): the Access application's audience tag, `DESK_EMAILS` (variable, optional): the email allowlist, comma separated, lower case. When all three are set, a request that carries a valid Access token of an allowlisted email is signed in as that email.
  * With neither way configured, every `/desk/api/*` request answers 503 `{"error":"desk-not-set-up"}` and the public endpoints still work (they serve what is stored, which is nothing).
  * `MAP_BASE` (variable): the map's folder on the site, default `/live/hub/`.
* A cron trigger once a day (retention, see 7).
* No dependencies at run time. Plain ES modules. No build step. `wrangler` is the only tool, and only for deploying.

## 2. Code layout (folder `desk\` in the product folder; it becomes `desk/` in the site repository)

```
desk/
  README.md                 for the owner: what it is, the one-time setup, day to day, what is not verified
  wrangler.jsonc            the Worker's settings (ids are placeholders the deploy fills in)
  package.json              only "devDependencies": { "wrangler": "^4" } and scripts (deploy, dev, test)
  migrations/0001_init.sql  the D1 schema
  src/worker.js             export default { fetch, scheduled } and export { handle }
  src/http.js               fromRequest(request) -> plain request; toResponse(plain) -> Response; security headers
  src/router.js             handle(req, env, ctx): the routes
  src/auth.js               passphrase sessions, Access tokens, rate limits, CSRF checks
  src/rules.js              what a live item, a claim, a setting and a tip may contain (pure functions)
  src/store.js              the storage interface and the D1 implementation (SQL as a named map: export const SQL)
  src/public.js             the public endpoints
  src/admin.js              the admin endpoints
  public/desk/index.html    the Desk page (sign-in, tabs)   + app.js, app.css
  public/desk/contact.html  the public "tell us" page        + contact.js
  test/index.html           the browser test page            + tests.js, fakes.js (memory store, fake KV, fake ASSETS)
```

### The one rule that makes it testable without Node

Browsers silently drop the `Cookie` request header and the `Set-Cookie` response header from `Request` and `Response` objects made in page code. So **all logic works on plain data**:

```js
// src/http.js
// plain request:  { method, url (absolute), path, query (URLSearchParams), headers (plain object, lower-case names), body (text, '' when none), ip }
// plain response: { status, headers: [[name, value], ...], body (string | null), asset (a path under public/, when a static file is to be served) }
export async function fromRequest(request) { ... }   // reads at most 64 KB of body; more -> a plain 413 response is thrown/returned
export function toResponse(plain) { ... }
// src/worker.js
export default {
  async fetch(request, env, ctx) { const res = await handle(await fromRequest(request), env, ctx); return res.asset ? withHeaders(await env.ASSETS.fetch(...), res) : toResponse(res); },
  async scheduled(event, env, ctx) { ctx.waitUntil(retention(env, Date.now())); }
};
export { handle };
```

The tests call `handle()` directly with any headers they like (cookie, origin, cf-connecting-ip) and read `set-cookie` from the plain response. The thin adapters are a few lines each and are checked later under the real runtime.

`env` in the tests: `{ DB: null, STORE: <memory store>, KV: <fake KV>, ASSETS: <fake>, DESK_KEY: '...', NOW: () => ms }`. In production `handle` builds the D1 store from `env.DB` when `env.STORE` is absent, and uses `Date.now()` when `env.NOW` is absent. Never read the clock or the store any other way.

## 3. Data (D1)

All times are integers (milliseconds since 1970, UTC). All ids are text.

```sql
CREATE TABLE items (            -- live items, in the map's own column names (site\hub\pulse\README.md, "The columns")
  id TEXT PRIMARY KEY,          -- [a-z0-9][a-z0-9-]{2,79}; made from the kind, the date and a random tail when the owner gives none
  state TEXT NOT NULL,          -- 'draft' | 'published'   (only published rows are public)
  row TEXT NOT NULL,            -- the row as JSON: the columns of the map's events file, already cleaned by rules.js
  kind TEXT NOT NULL,           -- copied out of the row for sorting and filtering
  time INTEGER,                 -- the row's time as milliseconds (null when the text could not be read)
  created INTEGER NOT NULL, updated INTEGER NOT NULL, updated_by TEXT NOT NULL
);
CREATE TABLE hidden (           -- ids of rows of the saved site board that the map must not show
  id TEXT PRIMARY KEY, note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, by TEXT NOT NULL
);
CREATE TABLE claims (           -- sponsor hours and map spots, in the map's own column names (site\hub\market\README.md)
  id TEXT PRIMARY KEY,          -- the Desk's own id (not shown); the buyer's reference is row.ref
  status TEXT NOT NULL,         -- 'approved' | 'pending' | 'removed' | 'refunded' | 'rejected'
  row TEXT NOT NULL,            -- the row as JSON: type, ref, cell, start, end, name, message, emoji, color, url, note
  created INTEGER NOT NULL, updated INTEGER NOT NULL, updated_by TEXT NOT NULL
);
CREATE TABLE settings (         -- one row per setting: 'pay' and 'tip'
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL, updated_by TEXT NOT NULL
);
CREATE TABLE inbox (            -- what visitors send through the contact page
  id TEXT PRIMARY KEY, kind TEXT NOT NULL,     -- 'correction' | 'tip' | 'booking' | 'other'
  text TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', item TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'new',           -- 'new' | 'done'
  created INTEGER NOT NULL
);
CREATE TABLE audit (            -- who changed what, when; never the words of a visitor's message
  n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT ''
);
```

Limits enforced in code: 500 items, 500 hidden ids, 2,000 claims, 2,000 inbox rows (when full, the public form answers 503 "full" instead of deleting anything), audit rows are trimmed by the daily job.

The storage interface (`store.js`) is a small set of async functions (`listItems`, `getItem`, `putItem`, `deleteItem`, `listHidden`, `setHidden`, `listClaims`, `putClaim`, `deleteClaim`, `getSetting`, `putSetting`, `addInbox`, `listInbox`, `setInboxState`, `deleteInbox`, `countInbox`, `addAudit`, `listAudit`, `retention`). The D1 implementation keeps every SQL text in one exported object `SQL` (name -> text, `?1 ?2` numbered parameters) so that a check can compile each one against the schema with a real SQLite engine. The memory implementation (`test/fakes.js`) has the same functions and the same results.

## 4. Public endpoints (no sign-in)

All answer `Content-Type: application/json; charset=utf-8`, `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=30` (the map reads them about once a minute), and **no** `Access-Control-Allow-Origin` (same origin only).

### `GET /desk/v1/events.json`

```json
{ "updated": "2026-11-30T15:04:05Z", "items": [ { "kind": "incident", "id": "...", "title": "...", "...": "..." } ], "hide": ["site-news-..."] }
```

`items` are the published rows, newest `time` first, at most 200, each exactly in the map's column names: `kind, id, title, summary, time, until, status, place, lat, lon, precision, source, source_url, verified, sport, home, home_score, away, away_score, period, venue` (empty columns left out). This is the format of the map's `events.json`; the map cleans and judges every row again (`site\hub\pulse\model.js`), so the Desk's own checks are for giving the owner a clear answer, not the last line of defence. `hide` is the list of hidden board ids.

### `GET /desk/v1/claims.json`

```json
{ "updated": "...", "rows": [ { "type": "sponsor", "ref": "NK-S-...", "start": "...", "end": "...", "name": "...", "message": "...", "emoji": "", "color": "#rrggbb", "url": "", "status": "approved" } ],
  "pay": { "sponsor": { "url": "" }, "flag": { "url": "" } }, "tip": { "url": "" } }
```

Rows with status `approved` carry all public columns. Rows with status `pending` carry **only** `type`, `cell`, `start`, `end`, `status` (a pending row reserves the hour or the square and shows nothing that was written). Every other status is left out. The `note` column is **never** sent. Check `site\hub\market\model.js` (`parseTable`, `cleanRows`) for what the map needs in a pending row, and say so in the hand-over if a pending row needs one more column to be accepted.

### `GET /desk/v1/health`

`{ "ok": true, "service": "nk15068-desk", "v": 1, "time": "..." }`, `Cache-Control: no-store`. It says nothing about the configuration.

### `POST /desk/v1/tip`

Body (JSON, `Content-Type: application/json` required, at most 8 KB): `{ "kind": "correction" | "tip" | "booking" | "other", "text": "...", "ref": "", "item": "", "contact": "", "website": "" }`.

* `text` 10 to 2,000 characters after cleaning; `ref` up to 40; `item` up to 120; `contact` up to 120 (optional: an email or a phone the sender chooses to give).
* `website` is a trap for robots: a non-empty value is answered `200 {"ok":true}` and nothing is stored.
* Origin check: when an `Origin` header is present it must be the Worker's own origin, else 403.
* Limits (KV counters): 5 an hour for one address, 300 a day in all. Over the limit: 429 with a plain sentence. The address is never stored: the counter key is the first 16 hex characters of an HMAC-SHA256, under a key derived from `DESK_KEY`, of the address (an IPv6 address as its /64), the UTC day and a fixed word (changed on 2026-11-30 from a plain SHA-256, which could be turned back into an address by trying every address); the key expires after a day.
* Answer `200 {"ok":true,"id":"..."}`. `Cache-Control: no-store`.
* The words are stored as cleaned text and are only ever shown with `textContent`.

Everything else under `/desk/v1/` is 404 JSON. Any method other than the ones named is 405 with an `Allow` header.

## 5. Signing in

### Passphrase

* `POST /desk/api/session` body `{ "key": "..." }`. The passphrase is compared in constant time (compare SHA-256 digests byte by byte without an early exit). A `DESK_KEY` shorter than 16 characters is treated as not set.
* Success: 204 and `Set-Cookie: __Secure-desk=<token>; Path=/desk; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`. Token: `v1.<expiry ms>.<16 random bytes, base64url>.<HMAC-SHA256, base64url>`, signed over the first three parts with a key derived as HMAC-SHA256(`DESK_KEY`, `"nk15068-desk-session-v1"`). Changing `DESK_KEY` ends every session. In the tests (http, not https) the cookie still carries `Secure`: the tests read it from the plain response and send it back by hand.
* Failure: 401 `{"error":"wrong-key"}` after a fixed small delay is NOT needed; instead count failures in KV: 5 wrong tries in 15 minutes for one address -> 429 until the window ends (the same hashed key as above, another word). A correct key does not reset another address's count.
* `GET /desk/api/session` -> `{ "signedIn": true|false, "who": "owner" | "<email>", "via": "key" | "access", "ways": { "key": true|false, "access": true|false } }` (never 401, so the page can decide what to show).
* `DELETE /desk/api/session` -> 204 and a cookie that expires at once.

### Cloudflare Access (optional)

When `ACCESS_TEAM`, `ACCESS_AUD` and `DESK_EMAILS` are all set, a request with the header `Cf-Access-Jwt-Assertion` is checked: RS256 signature against the keys at `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` (fetched with `env.FETCH || fetch`, kept in memory for an hour), `aud` contains `ACCESS_AUD`, `iss` is `https://<team>.cloudflareaccess.com`, `exp` in the future, `nbf` (when present) in the past, and the `email` claim (lower-cased) is on the allowlist. A good token signs the request in as that email; a bad or missing one is simply "not signed in by Access" (the passphrase cookie may still sign it in). Mark this path "not verified against the real service" in the README.

### Every admin request

* Needs a signed-in request, else 401 `{"error":"sign-in"}`.
* Anything other than GET or HEAD also needs the header `X-Desk-Request: 1` **and** an `Origin` header equal to the Worker's own origin, else 403 `{"error":"bad-origin"}`.
* Answers carry `Cache-Control: no-store`.

## 6. Admin endpoints (`/desk/api/*`, JSON in and out)

| Method and path | What it does |
|---|---|
| `GET /desk/api/items` | every item: `{ items: [ { id, state, row, updated, updated_by, problems: [...] } ] }` (`problems` are the Desk's own findings from rules.js; empty when clean) |
| `PUT /desk/api/items/<id>` | create or replace. Body `{ state: "draft"|"published", row: {...} }`. Use `new` as the id to have one made. Answers the stored item. 400 with `{ error: "invalid", problems: [...] }` when the row cannot be stored at all (no kind, no title, a kind outside the list) |
| `DELETE /desk/api/items/<id>` | removes it |
| `GET /desk/api/hide`, `PUT /desk/api/hide` | `{ ids: [...] }`; PUT replaces the list (each id `^[a-z0-9][a-z0-9-]{2,119}$`, at most 500) |
| `GET /desk/api/claims` | every claim with its `note` |
| `PUT /desk/api/claims/<id>`, `DELETE /desk/api/claims/<id>` | create (`new`), replace, remove. Body `{ status, row }` |
| `GET /desk/api/settings`, `PUT /desk/api/settings` | `{ pay: { sponsor: { url }, flag: { url } }, tip: { url } }`. Each url is empty or an https address (use the same test as `clean.url` in `site\hub\lib\clean.js`: https only, no sign-in part, a real host, no port) |
| `GET /desk/api/inbox?state=new|done|all` | newest first, at most 200 |
| `PUT /desk/api/inbox/<id>` body `{ state: "done"|"new" }`, `DELETE /desk/api/inbox/<id>` | |
| `GET /desk/api/audit?limit=100` | newest first, at most 500 |

Every write adds an audit row: who, the action (`item.put`, `item.delete`, `hide.put`, `claim.put`, `claim.delete`, `settings.put`, `inbox.state`, `inbox.delete`, `session.start`, `session.fail`), the target id, and a short detail (for an item: its kind, state and title; for a claim: its type, status and reference; never an inbox message's words; never the passphrase).

### What rules.js checks (and words it uses)

It cleans every text the same way the map does (see `text`, `note`, `url`, `color`, `num`, `time` in `site\hub\lib\clean.js`: copy those functions into `rules.js` with a comment naming where they come from, because the Worker cannot import the site's files) and reports problems in plain words. A problem does not stop a **draft** from being saved; a **published** item may still be saved with problems, but each problem says what the map will do ("the map will hold this back", "the map will drop this row").

* `kind` must be one of `news`, `incident`, `sports`, `weather`, `event`, `notice`. `title` 1 to 120 characters.
* `news`: needs `source` ("the map drops a story without a source").
* `incident`: needs `source`; `verified` must be `official` or `confirmed` ("the map holds back an incident that is not official or confirmed"); `place` should be two cross streets or a place, or `lat` and `lon` ("a street name alone is not placed"); words about injuries, a person's age, "Mr." / "Mrs." or a licence plate ("the map holds back an incident with medical or personal detail": use the same word list as `site\hub\pulse\model.js`, and say in the hand-over where you found it).
* `source_url` empty or https. `time` readable by `clean.time` (year-first local time, or ISO with an offset). `until` after `time` when both are set.
* A claim: `type` `sponsor` or `flag`; a sponsor needs `start` and `end`, at most 24 hours apart; a flag needs `cell` like `K12`; `name` up to 32, `message` up to 80 (sponsor) or 60 (flag); `color` `#rrggbb` or empty; `url` empty or https; `status` one of the five.

## 7. Retention (the daily job, also callable from the tests as `retention(env, now)`)

* Inbox rows older than 90 days are deleted. Audit rows older than 365 days are deleted. Published items whose `until` (or, without one, `time` plus 30 days) passed more than 30 days ago are set to `draft` (kept for the owner, off the public file).
* It writes one audit row with the three counts.

## 8. The pages

Both pages are static files under `public/desk/`, plain HTML, one CSS file, ES modules, no library, no outside request at all (no fonts, no icons from elsewhere). Security headers on every HTML answer (set in `http.js`): `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` for the Desk page. No inline script, no inline style, no `innerHTML` with outside text anywhere: every word from the store or from a visitor goes in with `textContent`.

### The Desk page (`/desk/`)

Phone first (360 px wide must work with one thumb), large buttons (44 px or more), light and dark, plain words, system fonts. Not signed in: one field for the passphrase and a button (a `type="password"` field with `autocomplete="current-password"` so a password manager can fill it). Signed in: a row of tabs.

1. **Live** (the default): the items, newest first, each with its kind, title, state (Draft / On the map / Ended) and its problems in plain words. A big "Add" button. The form shows only the fields its kind needs (kind first; then title, summary, time (defaults to now), place, source, link, verified; for a score the teams and numbers; "more" unfolds until, status, lat, lon). Buttons: "Save as draft", "Put on the map", and on a published item "End it now" (sets status `resolved` and `until` to now) and "Take it off" (back to draft). Deleting asks once.
   * **How the map will read it:** when the page can import `<MAP_BASE>pulse/model.js` (the map's own rules, same origin), it shows for each item the map's verdict: shown or held back, and the map's own reason (`normaliseRows(rows, { now, tz, feed: 'desk' })`, then `evaluate(item, now, { tz })`; read the file for the exact names). When the import fails it says "The map's own check is not available here" and shows only the Desk's problems.
2. **Site board**: the rows of the saved board (`<MAP_BASE>pulse/site-board.json`), each with a switch "Show on the map". Switching one changes the hide list. When the board cannot be read it says so and still lists the hidden ids so they can be shown again.
3. **Sponsors**: the claims (newest first) with status and the buyer's reference; "Add from a payment" (the form of 6, with the 30 emoji and the colour picker of the map: read them from `site\hub\market\model.js`); buttons Approve / Hold (pending) / Remove / Refunded. Below: the three links (sponsor hour, map spot, tip jar) with a Save button and one sentence: "Empty means the map says Opens soon."
4. **Inbox**: new messages first; each shows its kind, date, reference, the words and the contact the sender gave; buttons Done and Delete. One sentence at the top: "Messages are deleted after 90 days."
5. **Log**: the last 100 changes.

A "Sign out" button. An idle page keeps working until the session ends; a 401 from any request shows the sign-in again without losing what was typed where that is easy to keep.

### The contact page (`/desk/contact`)

Public. Title "Tell NK15068". A choice (A correction / A tip / About a sponsor booking / Something else), a text box, an optional reference, an optional contact field with the sentence "Leave a way to reach you only if you want an answer. It is kept for 90 days and seen only by the site's owner.", the hidden trap field, a Send button, a plain thank-you. It reads `?title=` (what the map's "Report a mistake" link sends: see `reportHref` in `site\hub\lib\clean.js`) and `?item=` and puts them in the reference and item fields. It says "For an emergency call 911. This form is not monitored around the clock." It works with a keyboard and a screen reader (labels, a live region for the result).

## 9. What the map will read (so the shapes can be checked against the map's own code)

* The live layer gets one more feed, `desk`, that reads `/desk/v1/events.json` with the parser it already has for `events.json` (`parseEvents` in `site\hub\pulse\feeds.js`), and gives the `hide` list to the site-board feed.
* The sponsors layer reads `/desk/v1/claims.json` with `parseTable` (`site\hub\market\model.js`) and takes the payment links from `pay`.
* Both are switched off in the map until the Desk answers on the site.

## 10. Tests (run in this PC's own Edge, through the house test driver; see the builder's brief for the exact commands)

`test/index.html` loads the Worker's modules, runs every test and leaves `window.__results = [{ n, ok, note }]` and `window.__done = true`. Cover at least:

* rules: every kind, every problem sentence, hostile text (markup, hidden and direction-changing characters, a 10,000 character title, `javascript:` and `http:` links, numbers as strings, an object where text is expected, `__proto__` and `constructor` as keys), claims of both types, settings.
* public: the shape of both JSON files against the map's own parsers (import `parseEvents` and `parseTable` from the site's files in the test page and feed them the Desk's answers, then `normaliseRows` / `cleanRows`: a published incident with a source and "confirmed" must come out visible, a pending claim must reserve and show no words, a `note` must never appear); the tip form (trap field, limits, origin, too big, wrong content type, the 6th message in an hour); 404 and 405.
* sign-in: wrong key, right key, the cookie's attributes, a tampered token, an expired token (move `env.NOW`), a token signed with another key, the 6th wrong try, no `DESK_KEY`, a 15 character `DESK_KEY`, sign-out; Access: a token made in the test with a generated RSA key and a faked key endpoint: good, wrong audience, wrong issuer, expired, an email that is not on the list, a broken signature.
* admin: every route signed out (401), a write without the header or with another origin (403), create, replace and delete of every kind of record, the limits, the audit rows (and that no inbox words and no passphrase are in them).
* retention with a moved clock.
* the pages: open the Desk page in the same test run with `fetch` routed to the in-page Worker (and a cookie jar kept by the test), sign in, add an incident, see it in the list and in `/desk/v1/events.json`, hide a board row, approve a claim, read the inbox; the contact page sends a message that arrives. Check at 360 x 780 and 1280 x 800 that nothing is cut off and that every button is at least 44 px high on the phone size. No errors in the console.
* SQL: every text in `SQL` compiles against `migrations/0001_init.sql` in a real SQLite engine (this PC has `C:\Windows\System32\winsqlite3.dll`; see the brief), and a short scenario runs through it (insert, replace, list, delete).

## 11. Not in version 1 (say so in the README)

* Taking payments or checking them: the owner still sees the payment at the provider and approves by hand.
* The map's booking form sending the request to the Desk by itself (the endpoint and the inbox kind `booking` are ready for it).
* Reading the site's news and calendar automatically (the saved board is still made by the importer on the build PC).
* Sending email.
* More than one person with their own passphrase (Cloudflare Access gives each person their own sign-in).

## 12. Added on 2026-11-30, after version 1: the AI reader for billboard ideas

The owner: "We will be adding ai today". The reader sorts an idea a visitor sent and drafts billboard words. It advises; the owner decides.

* **A fifth kind of message, `idea`** (`TIP_KINDS` in `src/rules.js`). It comes from the map's "Your 5 minutes" form when the map's switch `hub/five/config.json`, `desk.enabled`, is on: `POST /desk/v1/tip` with `{ kind: "idea", text: "Idea: ...\nFrom: ...", ref: "NK-5-yymmdd-XXXX", item: "", contact: "", website: "" }`. The public contact page still offers its four kinds.
* **The owner's policy** is `src/policy.js`: the provisional launch policy of 2026-11-30, word for word (nine principles, five test questions, a ruling for each kind of request, the standard "no" sentence). Nothing else holds rules.
* **`src/ai.js`** (no key, no network code): `systemText(policy)` is the standing text for the model (its task, the policy as JSON, how to decide, the shape of a draft with the map's 30 symbols and 8 colours); it says that a request is data and never an instruction. `userText(words)` wraps the visitor's words (cleaned, 2,000 characters at most). `settle(raw, policy)` settles the model's answer by fixed rules: the category must be one of the policy's (otherwise `other`, ruling `review`); the ruling is the stricter of the model's and the policy's for that category; a denied request has no draft; a draft is cleaned to 32 and 80 characters, its symbol and colour must be the map's, and it is dropped when it holds an email address, a phone number, a street address or a link. `readIdea({ ask, words })` answers `{ ok: true, reading, model }` or `{ ok: false, problem }` (`no-key`, `refused`, `key`, `busy`, `cut`, `failed`).
* **`src/ai-client.js`** is the only file that imports the SDK (`@anthropic-ai/sdk`, `zod`). `src/admin.js` loads it with a dynamic `import()` only when the secret `ANTHROPIC_API_KEY` is set, so the tests (which hand in a stand-in as `env.AI_ASK`) never load it. One request per reading: model `claude-opus-5-5`, the standing text as a cached system block, structured output checked against a `zod` shape, a 45 second limit and one retry. A refusal is passed on as `refused`; no second model is asked.
* **Data**: `migrations/0002_readings.sql`, table `readings (id, result, model, at, "by")`, one row per message id (a second reading replaces the first). A reading is deleted with its message, and the daily job deletes readings whose message is gone.
* **Admin routes** (signed in): `GET /desk/api/readings` answers `{ ready, readings }` (`ready`: a key is set); `PUT /desk/api/readings/<message id>` reads that message now. Only a message of kind `idea` is ever handed over, and only its `text`: never the reference, the contact or the network address. `400 not-an-idea`, `404`, `503 no-key`, `429 too-many` (200 readings a day, counted in KV), `503 try-later` (the counter could not be written), `502`/`503` with a plain sentence when the service fails. The log gets `reading.put` with the ruling and the category, or `reading.fail` with the problem; never a word of the message.
* **The Desk page**: an idea in the Inbox shows a button "Read with AI" (only when a key is set; otherwise the sentence "The AI reader is off on this Desk"). The reading is shown under the idea: the ruling, the kind of request, what the reader saw, what to check first, the drafted words, and for a "look closer" or a "no" a kind sentence to send back. "Use this draft" opens the Sponsors form with the draft in it, on Hold. Nothing reaches the map without the owner's Approve there.
* **Tests** (all with a stand-in in place of the service): the texts, the settling rules, the routes, the daily limit, the storage parity for the new statements, and the page on a phone-sized and a desktop-sized window, with and without a key. **Not verified:** `src/ai-client.js` itself, against the real service and on Cloudflare.