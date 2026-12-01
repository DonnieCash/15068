# NK15068 Desk

The Desk is the back office of the NK15068 live map. It is one small program (a Cloudflare Worker with a small
database) that runs on the site's own address under `/desk/`. It was written fresh for NK15068; nothing in it comes
from another project.

With it you can, from a phone, with one passphrase:

1. **Put something on the map and take it off again** (a fire, a story, a score, an event, a notice). The map shows
   it within a minute. No file to edit, no new build.
2. **Hide or show rows of the saved site board** (the news briefs and calendar entries).
3. **Approve sponsor hours and map spots**, and set the three links (sponsor hour, map spot, tip jar).
4. **Read what visitors send you privately** through the page "Tell NK15068".
5. **See a log** of every change.

Status on 2026-11-30: built and tested on the build PC in its own browser, then run on a computer with Node under
Cloudflare's own local runtime (`wrangler dev`). **It has never been deployed to Cloudflare.** Read "What is not
verified" before the first deploy. The owner's steps are in `DEPLOY.md`.

## What is in this folder

| File | What it is |
|---|---|
| `README.md` | this file |
| `DEPLOY.md` | the owner's steps for the first deploy, and one choice to weigh (the Desk on its own host name) |
| `package-lock.json` | the exact versions `npm ci` installs |
| `wrangler.jsonc` | the Worker's settings (two ids are placeholders, see below) |
| `package.json` | names the tool `wrangler`, three commands, and the two libraries the AI reader needs (`@anthropic-ai/sdk`, `zod`) |
| `.gitignore` | keeps `node_modules`, wrangler's own folder and a local passphrase file out of the repository |
| `migrations/0001_init.sql` | the six tables of the database |
| `migrations/0002_readings.sql` | one more table: what the AI reader said about an idea |
| `src/worker.js` | the two entry points: a request, and the daily clean-up |
| `src/http.js` | the only file that touches requests and responses; the security headers |
| `src/router.js` | which address goes where |
| `src/auth.js` | the passphrase, the session cookie, Cloudflare Access, the counters for wrong tries |
| `src/rules.js` | what an item, a claim, a link and a message may contain, in plain sentences |
| `src/store.js` | the database: every SQL text, in one named list |
| `src/public.js` | the two files the map reads, the health answer, the visitors' form |
| `src/admin.js` | everything behind the sign-in, and the daily clean-up |
| `src/policy.js` | the owner's rules for what may be shown on the billboard, word for word (provisional, 2026-11-30) |
| `src/ai.js` | the AI reader: the text it is given, and the fixed rules that settle its answer. No key and no network code |
| `src/ai-client.js` | the one file that talks to the AI service (Anthropic's SDK). Loaded only when a key is set |
| `public/desk/index.html`, `app.js`, `app.css` | the Desk page |
| `public/desk/contact.html`, `contact.js` | the public page "Tell NK15068" |
| `test/` | the tests (not deployed): `index.html`, `tests.js`, `fakes.js`, `harness.js` |

## One-time setup

You need a computer with Node (version 20 or newer) and the site's address (`nk15068.com`) running through
Cloudflare. `DEPLOY.md` has the same steps with more words. Steps 1 and "Trying it on your own computer" were run
on 2026-11-30 (wrangler 4.169.1); steps 2 to 9 need the owner's Cloudflare account and were not run.

1. In this folder: `npm ci` (it installs `wrangler` and the two libraries of the AI reader in exactly the versions
   of `package-lock.json`: `@anthropic-ai/sdk` 1.15.0 and `zod` 4.6.7, nothing else).
2. `npx wrangler login` (your own Cloudflare account, in the browser).
3. Make the database: `npx wrangler d1 create nk15068-desk`. It prints a `database_id`. Put it into `wrangler.jsonc`
   in place of the first `<set by the owner>`.
4. Make the counters: `npx wrangler kv namespace create KV`. It prints an `id`. Put it into `wrangler.jsonc` in
   place of the second `<set by the owner>`.
5. Make the tables: `npx wrangler d1 migrations apply nk15068-desk --remote`.
6. Set the passphrase: `npx wrangler secret put DESK_KEY`, then type it. **16 characters or more**: four or five
   words you can type on a phone are fine. It is never written into a file. A shorter one is treated as "not set".
7. `npx wrangler deploy`.
8. Check it: open `https://nk15068.com/desk/v1/health`. It must answer `{"ok":true,...}`. Then open
   `https://nk15068.com/desk/` and sign in.
9. Tell the map to read the Desk (the map's own settings: `pulse/config.json`, `feeds.desk.enabled`, and
   `market/config.json`, `desk.enabled`), and point the map's "Report a mistake" link at
   `https://nk15068.com/desk/contact` (`contactUrl` in the map's `site.json`).

If the page says **"The Desk is not set up yet"**, step 6 is missing (or the passphrase is shorter than 16
characters). The Desk works over `https` only: plain `http` is sent on to `https`.

### Trying it on your own computer first (recommended before step 7)

1. Make a file named `.dev.vars` in this folder with one line: `DESK_KEY=<a passphrase of 16 characters or more>`.
   It stays on your computer (`.gitignore` keeps it out of the repository).
2. `npx wrangler d1 migrations apply nk15068-desk --local`, then `npx wrangler dev`.
3. Open `http://localhost:8787/desk/`, sign in, add a draft, reload the page (you must still be signed in), send a
   message from `http://localhost:8787/desk/contact` and find it in the Inbox. That walks through most of "What is
   not verified" below without touching the live site.

### Optional: Cloudflare Access instead of (or beside) the passphrase

With Cloudflare Access each person signs in as themselves. Set all three values as secrets (so no email address sits
in a file): `npx wrangler secret put ACCESS_TEAM` (your team name, the part before `.cloudflareaccess.com`),
`ACCESS_AUD` (the "audience tag" of the Access application that protects `/desk/`), `DESK_EMAILS` (the email
addresses that may use the Desk, lower case, with commas between them). With all three set, a visitor whom Access let
in and whose email is on the list is signed in under that email, and the log shows it. **This path is not verified
against the real service.**

### Optional: the AI reader (it sorts the ideas for the billboard)

Without this the Desk works exactly as before, and an idea in the Inbox says "The AI reader is off on this Desk".

1. Make an API key in your own Anthropic account (console.anthropic.com, "API keys"). Give it a spending limit there.
2. In this folder: `npx wrangler secret put ANTHROPIC_API_KEY`, then paste the key when it asks. **You type it into
   Cloudflare yourself. It never goes into a file of the repository, a chat, an email or an issue.** To try it on
   your own computer first, add the line `ANTHROPIC_API_KEY=...` to `.dev.vars` (that file stays on your computer).
3. Open the Inbox, find an idea, tap **Read with AI**. A reading takes up to a minute.
4. To switch it off again: `npx wrangler secret delete ANTHROPIC_API_KEY`. If you think someone saw the key, delete
   it in the Anthropic Console too and make a new one.

What it does. When you tap **Read with AI** on an idea, the Desk sends the words of that one idea (and the name the
sender wrote with it) to Anthropic's Claude, together with your rules from `src/policy.js`. It never sends the
sender's reference or the way to reach them, and it never reads a correction, a tip or a booking message. It does
not read anything by itself: only when you tap.

What comes back, under the idea: **may be shown**, **look closer** or **no**; the kind of request; what the reader
saw; what to check first; drafted words for the billboard (32 characters for the name, 80 for the message); and a
kind sentence you could send back with a no. **Use this draft** copies the draft into the Sponsors form, on Hold.
Nothing goes on the map until you approve it there, as with every other entry.

What the Desk itself guarantees, whatever the model answers: the ruling is never milder than your policy gives that
kind of request (a kind the policy does not know is "look closer"); a "no" has no draft; and a draft that holds a
phone number, an email address, a street address or a link is dropped.

What it costs. The model is `claude-opus-5-5` (set in `src/ai.js`): a few cents a reading. The Desk stops at 200
readings a day (`maxReads` in `src/ai.js`). A smaller model costs far less; change the one name there.

To change the rules, change `src/policy.js` and deploy again. The reader has no other source of rules.

## Day to day

Open `https://nk15068.com/desk/` and type the passphrase. You stay signed in for 12 hours on that phone.

**Live.** Tap **Add**, choose what it is, fill in the fields, then **Put on the map** (or **Save as draft** to
finish later). Under every item the page lists what the Desk found in plain words ("An incident needs a source...")
and how the map itself will read it ("The map: shown, under Now." or "held back", with the map's reason).
A problem does not stop you from saving, but it tells you what the map will do.
On an item that is on the map: **End it now** (it moves to "Earlier" on the map at once) and **Take it off** (back to
a draft). **Delete** asks once.

The times are Eastern time, whatever your phone is set to.

For an incident the map itself insists on: a source, the mark "official" or "confirmed", two cross streets or a place
name (a street name alone is not placed), and no medical or personal detail. The Desk tells you beforehand.

**Site board.** Every row of the saved board has a switch "Show on the map". Switch it off and the map stops showing
that row within a minute. If the board cannot be read, the page says so and still lists what you have hidden.

**Sponsors.** When a payment comes in, tap **Add from a payment** and copy the buyer's details in. It starts on
**Hold**: the hour or the square is reserved and none of the words show. **Approve** puts it on the map.
**Remove** and **Refunded** take it off but keep it in your list; **Delete** erases it. Your note is never shown to
anyone. Below the list are the three links: **empty means the map says "Opens soon"**. The map uses a payment link only
when its site is on the map's own list of payment sites (`market/config.json`, `desk.payHosts`); the form tells you
when a link you saved is not, because the map would then keep saying "Opens soon".

**Inbox.** What visitors sent through "Tell NK15068": what it is about, when, their words, and how to reach them if
they said. **Done** when you have dealt with it, **Delete** when you want it gone. Messages are deleted by themselves
after 90 days. A message of the kind **An idea for the billboard** comes from the map's "Your 5 minutes" form (when
the map's switch `five/config.json`, `desk.enabled`, is on). With an AI key set it has one more button, **Read with
AI** (see "the AI reader" above). The reader advises; you decide.

**Log.** The last 100 changes: who, what, when. It never holds a visitor's words or the passphrase.

**Sign out** when you hand the phone to someone. If you forget, the session ends by itself after 12 hours.

### When something goes wrong

* **"That passphrase is not right."** After 5 wrong tries from one connection the Desk waits 15 minutes before it
  takes another try, even a right one.
* **You think someone knows the passphrase.** Run step 6 again with a new one. Every session ends at once.
* **An item does not show on the map.** Read the lines under the item on the Live tab: they say why.
* **The page says the Desk could not be reached.** Check the connection, then `https://nk15068.com/desk/v1/health`.

## What visitors can do

* Read two files the map needs: `/desk/v1/events.json` (what is on the map, and which board rows are hidden) and
  `/desk/v1/claims.json` (approved sponsors and spots, reserved hours and squares without any words, the three
  links). **Everything in them is public.** Drafts, your notes, the inbox and the log are never in them.
* Send you a message at `/desk/contact`: at most 5 an hour from one connection and 300 a day in all. The Desk does
  not store the sender's address; it stores the message and, only if they give one, a way to reach them. The
  counters that keep these limits (and the limit on wrong passphrases) are named by a keyed hash: an HMAC of the
  address, the day and a fixed word, under a key derived from `DESK_KEY`. Without the passphrase a stored name cannot
  be turned back into an address by trying every address. An IPv6 address is counted as its network (/64).

## What the Desk keeps, and for how long

* Messages: 90 days, then deleted. A full inbox (2,000 messages) refuses new ones instead of deleting old ones.
* What the AI reader said about an idea: as long as the idea itself. It is deleted with its message. The log notes
  that an idea was read, the ruling and the kind of request, never a word of the idea.
* The log: 365 days (and never more than 20,000 rows).
* An item that ended more than 30 days ago goes back to "draft" by itself: off the public file, still yours.
* The clean-up runs once a day and writes one line into the log.

## The tests

On a computer with Node (done on 2026-11-30, in Chromium): serve this folder, and the map's folder as `/hub/`, with
any static file server, and open `test/index.html`. It runs the logic tests (rules, sign-in, routes, the AI reader's
texts and rules) and lists them: 108 tests, all passed, with the changes of 2026-11-30 (keyed counters, the cap on
logged wrong tries, the reader's stricter draft filter). The walk-through of the two pages (`test/harness.js`) needs
the build PC's own script, which is not in this folder, and was not run again; in its place the real pages were
walked through under `wrangler dev` (see "What is not verified").

Originally everything was tested on the build PC in its own Microsoft Edge, without Node:

```
(start a preview server on port 8766, see the first lines of tools\Check-Desk.ps1.txt)
Copy-Item tools\Cdp.ps1.txt run\desk\Cdp.ps1; Copy-Item tools\Check-Desk.ps1.txt run\desk\Check-Desk.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File run\desk\Check-Desk.ps1 -Out lab\out\suites\desk
```

It runs the rules against hostile input, feeds the Desk's two public files to the map's own readers, signs in and
out (wrong key, tampered and expired tokens, the sixth wrong try), makes and checks Cloudflare Access tokens with a
key generated in the page, walks through every admin route, moves the clock for the clean-up, compiles every SQL text
with a real SQLite engine and runs the storage code through it, and then walks through both pages on a phone-sized
and a desktop-sized window (layout, button sizes, colours, console). The results and one picture of every state are
in `lab\out\suites\desk\` (`check-results.txt`). The last run on the build PC (2026-11-30, with the AI reader) had
792 checks: all passed. `-Phases logic` or `-Phases pages` runs one half only. In these tests a stand-in answers in
place of the AI service (`AI_ASK` in the test's settings): no key is used and nothing leaves the PC.

## What is not verified

**Observed on 2026-11-30 under Cloudflare's local runtime** (`wrangler dev`, wrangler 4.169.1, a local D1 and KV, a
throwaway passphrase, a real Chromium): `wrangler deploy --dry-run` bundles the Worker with the SDK and `zod`
(about 2.2 MB, 360 KB compressed); both migrations apply; the health answer; both public JSON files; the Desk page
with its styles and its security headers, and the three redirects; a wrong passphrase, then sign-in, the cookie set
(`HttpOnly`, `Secure`, `SameSite=Strict`, path `/desk`) and **accepted again after a reload**; an item published
and found in `events.json`; a message from the contact page and an idea posted to `/desk/v1/tip`, both in the
Inbox; the sentence "The AI reader is off on this Desk"; `PUT /desk/api/readings/<id>` answering 503 `no-key`; the
links form saving and warning about a payment site that is not on the map's list; the log; sign-out. One thing the
local runtime rejected: without `"dev": { "upstream_protocol": "https" }` in `wrangler.jsonc` every local request
arrived as plain http for nk15068.com and was redirected to itself. That line is now there; it changes nothing on
Cloudflare. The local runtime is the same engine as Cloudflare's but not Cloudflare: its KV has no one-write-a-second
rule, nothing is cached at the edge, and no route or DNS is involved.

Still to check on the first deploy:

1. **The two adapters in `src/http.js`** (a real request in, a real response out). A browser page cannot carry
   `Cookie` and `Set-Cookie` through them, so the cookie's round trip was tested on plain data only.
   Seen working under the local runtime (above). First thing to try on the real site: sign in and reload the page;
   you must still be signed in.
2. **`wrangler.jsonc`.** wrangler 4.169.1 accepts every setting (dry run and local run), and the `assets` block
   serves the pages as meant. Not exercised, because they only exist on Cloudflare: the two routes, `run_worker_first`, `html_handling: "none"`, `keep_vars`, the compatibility date, the daily
   trigger. If `/desk/` shows a page without styles or loops, look at the `assets` block first.
3. **`export { handle }` in `src/worker.js`.** wrangler 4.169.1 bundles and runs it without complaint. If a deploy
   ever complains about that extra export, delete that one line (nothing else uses it).
4. **D1.** Every SQL text compiles and runs in SQLite 3.53 on the build PC, and the storage code was run through
   that engine; under the local runtime's D1 the walk-through above wrote and read items, messages, settings and the
   log. The remote D1 itself was not used. D1's own answers (`meta.changes`, `first()`, `batch()`, `json_each` with a bound list) are used as
   documented, not as observed.
5. **KV.** The counters were tested against a stand-in. Real KV takes up to a minute to agree between places, so
   the limits (5 wrong tries, 5 messages an hour, 300 a day) are approximate, on the safe side.
6. **Cloudflare Access**: the real token, the real key list and its rotation, and the sign-out address.
7. **Time zones on Cloudflare.** The time reader needs `Intl.DateTimeFormat` with `America/New_York`.
8. **A real phone, a password manager, a screen reader.** The pages were checked in Edge at 360 x 780 and
   1280 x 800, in light and dark, by program, not by hand on a device.
9. **Cloudflare's own limits.** The heaviest answer (the full list of 500 items, each checked again) took about
   9 ms of work in the test browser; the free plan allows roughly 10 ms per request. With tens of items this is far
   away; with hundreds, watch the Worker's errors.
10. **The daily trigger** and the delayed clearing of the wrong-try counter (both use `waitUntil`).
11. **The AI reader against the real service.** No key was used and no request has ever gone to Anthropic. What
    was done on 2026-11-30: `src/ai-client.js` was read against the installed SDK (1.15.0) and run under Node with a
    stand-in in place of the network. The request it builds was looked at (model `claude-opus-5-5`, the policy text
    marked for caching, `output_config` with effort `medium` and the JSON shape), and so were its answers to a good
    reply, a refusal, a cut-off reply, a malformed reply and the errors 400, 401, 429, 500 and 529. One thing
    differed and was corrected: the SDK's `messages.parse` throws on a cut-off reply before its reason can be read,
    so the file now calls `messages.create` with the same shape and parses the reply itself; a cut-off reply says
    "did not finish" again, as designed. `wrangler` bundles the SDK and `zod` for a Worker. Not observed: the real
    call and its answer, that the service accepts this exact shape for this model, how long a reading takes on
    Cloudflare, and the SDK inside the Workers runtime on a live request. First thing to try after setting the key:
    one idea, **Read with AI**. If the page says "The AI reader could not read this one", look at the Worker's log
    (`npx wrangler tail`). When the service declines a request (it can, for a harmful one), the page says "Read it
    yourself": by the owner's design no second model is asked.
12. **The security review of 2026-11-30** (an independent read of `src/` and `public/`, no high finding). Fixed
    with tests: the counters' names are keyed (HMAC); an IPv6 address counts as its /64; the log keeps at most 60
    wrong passphrase tries a day, so a flood cannot push your own rows out; the AI reader's daily limit refuses
    when the counters are missing instead of reading without a limit; a message cannot close the "this is data"
    fence of the reader's request with its own line of dashes; a draft with a bare site name ("shop.com"), ten
    spaced digits or "name at mail dot com" is dropped; twenty cookies of the Desk's name are looked at, not five.
    **Known and left as they are:** wrong tries are limited per address only, so many addresses can keep guessing
    (the 16-character minimum is the defence; a limit for everyone together would let a stranger lock you out);
    a few addresses can use up the 300 messages of a day or fill the Inbox, and there is no "delete all"; a copied
    session cookie stays good for up to 12 hours unless you change the passphrase; someone on your own network
    address can use up your five tries for 15 minutes; `GET /desk/api/session` tells anyone which sign-in ways are
    on; and "Use this draft" copies the sender's own reference into the Sponsors form, so look at it before you
    approve.

One thing to know rather than to check: the Desk lives on the same address as the map (so the map needs no extra
permission to read it). That also means **a script that runs on any page of nk15068.com can act as you while you are
signed in.** Keep third-party scripts off the site, and sign out when you are done. `DEPLOY.md` ("A choice to
weigh") sets out what moving the Desk to its own host name would give and cost.

## Not in version 1

* Taking payments or checking them: you still see the payment at the provider and approve by hand.
* The map's booking form sending its request to the Desk by itself (the endpoint and the inbox kind "booking" are
  ready for it).
* Reading the site's news and calendar automatically (the saved board is still made by the importer on the build PC).
* Sending email.
* The AI reader deciding anything, reading by itself when an idea arrives, or answering the sender: it advises the
  owner, on a tap, and that is all.
* The five-minute takeover of the whole map. The reader drafts words for the billboard only.
* More than one person with their own passphrase (Cloudflare Access gives each person their own sign-in).

## Choices made while building (where the specification was silent)

* A row that cannot be stored is refused with the reasons (never cut or guessed): a kind outside the list, no title,
  words that are too long, a link that is not https, a number out of range, a column the Desk does not know.
  Everything else is a "problem": saved, and explained.
* A time is stored in one form, the Eastern wall clock with its offset (`2026-11-30T15:04:00-05:00`). The map reads
  it as it is.
* The public files stay under the size the map agrees to read: if the rows ever grew past that, the newest rows
  that fit are sent.
* "Sign out" clears the cookie on that phone. To end every session everywhere, change the passphrase.
* The page asks the Desk where the map lives (`MAP_BASE`) and for the 30 symbols and eight colours of the map's own
  picker, so there is one list of each.
