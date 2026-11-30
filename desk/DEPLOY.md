# Putting the Desk on the site

These are the owner's steps, in order. Nothing here has been done yet: no Cloudflare resource exists, and no
passphrase or key has been set by anyone. A session never does these steps and never sees the passphrase or a key.

It takes a computer (not a phone) with **Node 20 or newer** (nodejs.org, the "LTS" installer) and about 20 minutes.

## Before you start: two things to know

1. **nk15068.com must run through Cloudflare.** The Desk is a Cloudflare Worker on `nk15068.com/desk/*`. That only
   works when the domain is in your Cloudflare account and its DNS record for the site is "Proxied" (the orange
   cloud). If the domain's DNS is somewhere else, or the record is "DNS only", step 7 fails or `/desk/` shows the
   site's "page not found". Whether this is so today was not checked from the repository; look in the Cloudflare
   dashboard under the domain, "DNS".
2. **The Desk shares the site's address.** See "A choice to weigh" at the end. You can deploy as described and decide
   later.

## The steps

Open a terminal in the `desk` folder of the repository (after this pull request is merged and you have pulled it).

1. `npm ci`
   Installs exactly the versions written in `package-lock.json` (the tool `wrangler`, and the two libraries of the
   AI reader).
2. `npx wrangler login`
   Your browser opens; sign in to your own Cloudflare account and allow it.
3. `npx wrangler d1 create nk15068-desk`
   It prints a `database_id`. If it asks whether to add it to the configuration for you, answer **no**. Open
   `wrangler.jsonc` and put the id in place of the first `<set by the owner>`.
4. `npx wrangler kv namespace create KV`
   It prints an `id`. Again answer **no** to adding it for you, and put the id in place of the second
   `<set by the owner>` in `wrangler.jsonc`.
5. `npx wrangler d1 migrations apply nk15068-desk --remote`
   Makes the tables. Answer yes. It must list `0001_init.sql` and `0002_readings.sql`.
6. `npx wrangler secret put DESK_KEY`
   Type your passphrase when it asks: **16 characters or more**, four or five words you can type on a phone. Type
   it yourself. It never goes into a file, a chat, an email or a pull request. (If wrangler asks whether to create
   the Worker first, answer yes.)
7. `npx wrangler deploy`
8. Check: open `https://nk15068.com/desk/v1/health`. It must show `{"ok":true,...}`.
   Then open `https://nk15068.com/desk/`, sign in, **reload the page** (you must still be signed in), add a draft
   on the Live tab and delete it again.

The two ids from steps 3 and 4 are not secrets. Commit the changed `wrangler.jsonc` (or tell a session to), so the
next deploy uses the same database.

Nothing a visitor sees changes with this: the map does not read the Desk until its own switches are turned on. That
is a separate pull request ("Switch the live map to the Desk"), and only after step 8 works.

**To take it down again:** `npx wrangler delete`. The site and the map are not touched by it.

**Later deploys** (after a change to the `desk` folder is merged): `npm ci`, then `npx wrangler deploy`. There is on
purpose no automatic deploy on every push: you deploy the back office by hand.

## Optional, last: the AI reader

Without this the Desk works fully, and an idea in the Inbox says "The AI reader is off on this Desk".

1. In your own Anthropic account (console.anthropic.com): **set a spending limit first** ("Limits"), then make an
   API key ("API keys").
2. `npx wrangler secret put ANTHROPIC_API_KEY`, and paste the key when it asks. You do this yourself. The key never
   goes into a file of the repository, a chat, an email, an issue or a pull request.
3. Send yourself one idea (from the map's "Your 5 minutes" once its switch is on; until then there is none in the
   Inbox to read), open the Inbox and tap **Read with AI** once. A reading can take up to a minute.
   If it says "The AI reader could not read this one", run `npx wrangler tail` in the `desk` folder, tap again and
   read the line that starts with `[desk] the AI reader failed`.
4. To switch it off: `npx wrangler secret delete ANTHROPIC_API_KEY`.

What this step has and has not been tested with is in `README.md`, "What is not verified", point 11: the file that
talks to the service was run with a stand-in in place of the network, never with a real key.

## A choice to weigh: the Desk on the site's address, or on its own

As built, the Desk page and its owner-only endpoints (`/desk/` and `/desk/api/`) live on `nk15068.com`, the same
address as the public site.

* **What that costs.** A browser treats everything on one address as one site. A script that runs on *any* page of
  nk15068.com (a compromised library, a future ad script such as AdSense, a mistake in a page) can, while you are
  signed in to the Desk in that browser, send the Desk requests as you: put an item on the map, approve a sponsor,
  read the Inbox. The Desk's own page allows no outside script at all, but it cannot protect itself from the pages
  next to it. The site today loads three.js from two CDNs and Google Fonts, and its settings have an AdSense switch.
* **The other way.** Put the Desk page and `/desk/api/` on their own name, for example `desk.nk15068.com`, and
  leave only the public endpoints (`/desk/v1/...`, which the map and the contact form use) on `nk15068.com`. Then
  nothing on the main site can act as you. The cookie is already limited to its own host and `SameSite=Strict`.
* **What the other way costs.** One more DNS name and one more route; a small change in `src/router.js` (serve the
  page and `/desk/api/` only on the Desk's own name) and its tests; and one feature of the Desk page changes: it
  loads the map's own rules from `/live/hub/` to show "how the map will read this item" and to check payment links.
  From another name it would have to fetch those across sites (the map's files are public, so that is possible, but
  the Desk's strict page rules would have to name `https://nk15068.com` as an allowed source).
* **A middle way that needs no code.** Use the Desk in a browser profile, or a private window, in which you open
  nothing else, and sign out when you are done. That removes most of the risk in practice.

Recommendation: deploy as built to try it; move the Desk to its own name **before AdSense or any other third-party
script is switched on for the site**. Ask a session for "the Desk on its own host name" when you want it.
