# CLAUDE.md

## What this is
NK15068: a static website + self-drawn map of ZIP 15068 (New Kensington,
Arnold, Lower Burrell, PA), built from open data.

Hosting: nk15068.com is served by Cloudflare Pages (project `nk15068`, production branch `main`, build command
`python3 scripts/build_pages.py`, output `site/`). A push to `main` deploys; every other branch gets a preview
address; nothing rebuilds on a schedule, and that build has no `--snapshot`. `.github/workflows/pages.yml` also
publishes to GitHub Pages (daily, with `--snapshot`), but the domain does not point there. Cloudflare Web Analytics is
switched on for the zone, so Cloudflare adds its script to the pages it serves (`/live/` and the map's own privacy and
terms pages refuse it by their content policy): `/privacy/` says so and has to change if that does. Without a snapshot,
every page that shows lost-pet listings asks GitHub's API when it opens; `/privacy/` says that too.

## Layout
- `site/` — the deployable site. **Pages are generated and committed**: every `index.html`, `404.html`,
  `assets/app.js`, `assets/nk.css`, `assets/pubs.js`, SVG map art, `data/search.json`, robots/sitemap/manifest
  (the full list is `site/data/build.json`). Never hand-edit a generated file.
  - `assets/css/*.css` — style sources, concatenated into `assets/nk.css` (tokens: light on `:root`, dark via media
    query + `[data-theme]`; Newsreader + Radio Canada; `--f-display/--f-body/--f-mono` stay literal font stacks
    because the canvas reads them).
  - `assets/js/*.js` — the shell (`window.NKS`) and one module per group of pages (`NKS.pages[<data-page>]`),
    concatenated into `assets/app.js`.
  - `assets/nkmap.js` — data loading/decoding + 2D canvas map (`window.NK`).
  - `assets/nk3d.js` — three.js (r128 from cdnjs, global `THREE`), only on `/map/3d/`.
  - `assets/safety.js` — chart wiring and the blotter filters (`window.NKSafety`).
  - `assets/pets.js` — lost & found board (deploy snapshot, else GitHub issues; artifact `db` in previews) + street geocoder.
  - `assets/search.js` — search shared by `/search/` and the map panel.
- `site/live/` — the live map. NOT generated: placed as a whole folder from a separate build (see its MANIFEST.txt).
  Never run the page generator on it and never hand-edit a file in it, with one standing exception:
  `site/live/hub/market/claims.json`, the rows of approved sponsor hours and spots, is edited by the rules in
  `docs/billboard-desk.md` (which also says how the three `promo` values in `site/live/hub/market/config.json` end the
  Cyber Monday offer, how `live` in that file closes and reopens the offers, and how `site/live/hub/car/config.json`
  switches the sponsor car). Replace the whole folder from a
  new build, and put the current claims.json back when you do. Settings corrected by hand on 2026-11-30 with the
  owner's leave (each file then differs from its MANIFEST.txt line; a new pack must carry the same value, or it is put
  back like claims.json; `tests/test_live_map.py` fails when one is lost): `crimeUrl` in
  `site/live/hub/civic/config.json` is `../../../crime/` (the pack's `../../crime/` is resolved against
  `hub/civic/civic.js` and led to `/live/crime/`, which does not exist; `civic.js` holds the same wrong value as its
  default). On 2026-12-01, at the owner's word, the offers reopened free: in `site/live/hub/market/config.json`
  `live` is `true`, both prices are `0` and `promo` carries the free-for-feedback offer; `contactEmail` in
  `site/live/hub/site.json` is where requests go by email. Since 2026-12-10 (the owner's decision D162) it is set by
  hand to the site's own address, `hello@nk15068.com` (never a personal address); a new pack must keep it. The same
  day `contactPhone` (724-777-2212, NK15068's business line) was added after it, with the lines that show it in
  `legal/legal.js` ("or call", a tel: link) and `market/ui.js` ("Call:" in the About box); the map's builder has the
  same lines in the pack's source, so the next pack carries them. Map code changed by hand that day for
  it (the map's builder has to take these into the next pack): `market/model.js` writes a price of 0 as "Free",
  `market/market.js`, `market/ui.js` and `pulse/ticker.js` word the free offer and add a feedback line to the email,
  `five/five.js` and `legal/terms.html` drop the $5 and $1 prices, `legal/privacy.html` says requests come by email,
  and `car/car.js`, `car/car.css` and `car/config.json` show the car sponsor's own line and sentence (`tagline`,
  `blurb`).
  On 2026-12-07, at the owner's word, for the shared feed with NK City, the owner's FiveM server (`docs/shared-feed.md`):
  `hub/pulse/events.json` carries `"v": 1`; `hub/pulse/fixtures.json` is new; in `hub/pulse/config.json` the `nws` and
  `usgs` feeds are `"enabled": true` (weather and river); and `hub/pulse/model.js` holds an incident until 60 minutes
  after it was reported (`INCIDENT_WAIT`, the `reported` field). `tests/test_shared_feed.py` fails when one is lost.
  Sponsorship never goes to the game (Rockstar's FiveM licence bans in-game ads).
  Known wrong inside the pack on 2026-11-30 and waiting for its builder (say so to whoever builds it; do not correct
  them by hand): `hub/legal/privacy.html` says twice that GitHub Pages serves the site (Cloudflare Pages does);
  `civic.js` keeps the dead crime address as its built-in default; and with the offers closed, an address ending in
  `#spot=<square>` still opens that square's $1 form (`openSpot` in `hub/market/market.js` does not ask `live`).
  `build_pages.py` does not know the folder and leaves it alone.
  Second standing exception (the owner's rule change of 2026-11-30): the city money layer is built and kept in THIS
  repository, not in the map's pack. It is the folder `site/live/hub/econ/` (econ.js, econ.css, config.json) and the
  one entry `"econ/econ.js"` in the `extensions` list of `site/live/hub/places.live.json`. Edit them here like any
  other source. When a new pack replaces `site/live/`, put the folder and that entry back, as with claims.json
  (`tests/test_live_map.py` fails when either is lost), and tell the map's builder so the next pack carries them. The
  layer reads `site/data/economy.json` (the guide publishes it from `data/research/economy.json`: `about.compiled`;
  of each `towns.<slug>`: finance {year, revenue, spending, general_fund_result, revenue_items [k, v, tax],
  spending_items [k, v, fixed, per]}, debt {v, year}, pension {assets, liability, funded_ratio, year}, rates {re, eit},
  census {population}) and links to `/economy/`; keep that shape or change both together.
  At run time it reads `site/data/safety.json` for its police blotter and crash lists (`generated`; of `incidents`: d,
  k, c, t, lat, lon, p, l, s, src; of `crashes`: points with yr, mo, t, lat, lon, f, s, col, and stats, source, notes,
  unmapped) and for the crime numbers at the police stations (`fbi.agencies`: agency, municipality, and of `years`:
  year, months_reported, population, violent, property; `policing.agencies`: name, covers, address, officers,
  officers_year). Its crime card links to `/crime/`. If that file's shape changes, tell the map's builder: the lists
  would drop rows or say the record could not be read.
  Third standing exception (the owner's decision D162 of 2026-12-10): the Valley sports layer is kept in THIS
  repository, not in the map's pack. It is the folder `site/live/hub/sports/` (sports.js, sports.css, config.json,
  valley-sports-2026-27.json, MANIFEST.txt) and the one entry `"sports/sports.js"` at the end of the `extensions`
  list of `site/live/hub/places.live.json`. Edit them here like any other source. When a new pack replaces
  `site/live/`, put the folder and that entry back, as with claims.json and econ (`tests/test_live_map.py` fails when
  either is lost), and tell the map's builder so the next pack carries them. The data file is rebuilt by
  `valley_sports.py` (kept on the Windows PC in C:\Users\Public\NKSpatial\tools, with valley-sports-manual.json)
  from public pages only: MaxPreps, the district's Arbiter schedule (school id 24264) and TribLive. Never type a
  score by hand: a score that is not in a source goes in the manual file with its source link, or it is left out.
  Students are minors: team scores, and article headlines with links only (no article text, photos or personal
  details). Since 2026-12-11 the generator also leaves out headlines that name a student: athlete-of-the-week items
  always, and the URLs in `articleExclude` of the manual file; it prints CHECK for any other headline that may name a
  person, for a person to decide. The map's "Live" list holds 4 sections (hub/pulse/ui.js). Since 2026-12-11 they are the police blotter,
  crashes, crime numbers and Valley sports: econ.js no longer adds "City money" there (it keeps its top-bar button
  and city hall pins), and `tests/test_live_map.py` fails if the layers ask for more than 4. No guide page links into
  the map (`tests/test_pages.py`), so About and What's new name the layer in plain text.
- `/` forwards to the live map (`scripts/nkpages/pages_front.py`); the guide's front page is `/front/`.
- `scripts/build_pages.py` + `scripts/nkpages/` — the page generator (stdlib only; must not import build_data or
  build_safety): `routes.py` (every page), `shell.py` (head, masthead, bar, footer, ad slots), `fmt.py` (escaping,
  AP dates, credits, tel links, `public()`), one `pages_*.py` per group of pages, plus sentences, charts, calendar,
  pets, mapsvg, search, changelog.
- `scripts/snapshot_pets.py` — CI only: open pet issues → `site/data/pets-board.json` (gitignored).
- `scripts/` pipeline — `fetch_overture.py`, `fetch_terrain.py`, `build_data.py`, `fetch_crime.py`
  (FBI UCR → research/crime/fbi.json), `build_safety.py` (geocodes incidents to hundred-blocks → site/data/safety.json).
- `data/site.json` — site config (URL, owner, contact, ads switch). `data/changelog.json` + `data/build_digest.json` — What's new.
- `data/research/` — hand-curated, sourced JSON (history.json, civic.json, pets.json, economy.json, crime/).
  economy.json feeds `/economy/` and the map's city money layer; it is rebuilt from the state's filings, not typed by hand.
- `data/raw/` — gitignored raw pulls (except the ZCTA boundary).

## Commands
```bash
python scripts/build_pages.py           # after any change to research, data, templates, css or js
python scripts/build_pages.py --check   # CI: committed site/ must match a fresh build
python scripts/build_pages.py --log     # after a data refresh: record a What's new entry, then rebuild
python -m unittest discover -s tests
cd site && python -m http.server 8000
node tests/ui_check.mjs                 # browser checks, by hand (see the file header)
```

## Conventions
- Every researched fact carries a `source` URL; never add unsourced claims. Research text reaches HTML only
  through `fmt.public()`; internal notes (`_meta`, `note`, "verify" remarks) are never printed.
- Crime/police data: never publish names of private people or line officers,
  exact house numbers, individual sexual-offense incidents (FBI totals may
  include them), or juvenile-identifying details.
  Incidents are rounded to the hundred-block (tests enforce it).
- Keep the site dependency-free apart from three.js (on `/map/3d/` from cdnjs, and on the live map `/live/hub/` from
  cdn.jsdelivr.net) + Google Fonts. The one exception is the AdSense script, and only once `adsense_client` is set in
  `data/site.json`.
- Ads: only on the nine ad-eligible routes in `routes.py` (`ads="C"`), server-rendered, after every
  `data-keep-above` block and at least 250 words in. Never on the front page, pets, numbers, calendar, map or trust pages.
- Exception: the live map at /live/hub/ (the folder `site/live/`) shows one paid sponsor line at a time (the "sponsor of
  the hour"), paid name flags on the map and one sponsor car. They are advertising placements, reviewed by the owner
  before they show; they do not use AdSense, they set no cookies, and they appear nowhere else on the site. No other
  map page gets ads.
- Design: no eyebrow labels over headings (datelines go under the H1); credit outlets by name; AP dates;
  no arrows except ›; maroon (`--press`/`--bar`) is page chrome only, never in charts or map layers.
- Links between pages are relative to page depth (`shell.rel`); JS fetches through `NKS.url()`.
- Pets board: never store or show house numbers; issue-form labels must match `field("…")` in pets.js (tested).
  The board snapshot and `/lost-pets/gh-N/` pages are built at deploy only and never committed.
- World coords: metres, x east / y south, origin in `build_data.py` (LON0/LAT0).
- Network note for cloud sessions: Overture's S3 bucket, raw.githubusercontent.com
  and the AWS terrain bucket are reachable; Overpass/Wikipedia/census.gov are not.
