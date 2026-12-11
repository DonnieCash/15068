# The shared feed: nk15068.com and NK City show the same news

NK City is the owner's FiveM (GTA V) server. nk15068.com is its companion website. The two show the same events, in the same
colours, at the same places. The site publishes; the game reads. Nothing goes the other way: the site is static
(Cloudflare Pages) and the game never writes to it.

The full design is on the game PC (`docs\METAVERSE-LINK-2026-12-06.md`). This page is the website's half of it.

## Where it lives

| File | What | Read by |
|---|---|---|
| `site/live/hub/pulse/events.json` | events: `{"v": 1, "updated": "<ISO time>", "items": [rows]}` | the live map, and NK City every 5 minutes |
| `site/live/hub/pulse/fixtures.json` | long-lived things such as a billboard: `{"v": 1, "updated": "...", "fixtures": [rows]}` | NK City (the map does not show fixtures yet) |
| `nk15068.com/api/*` | the `nk15068-live` Cloudflare Worker, not in this repository | NK City |

The game server is not public yet. The site shows no join link and no player count, and does not look for them.

## An event row

The map's own row, unchanged: `id, kind, title, summary, time, until, status, place, lat, lon, precision, source, source_url,
verified`. `kind` is one of news, incident, sports, weather, river, event, notice, pet.

Extra columns the map ignores and the game uses:

- `v`: a correction keeps the `id` and raises `v`.
- `sub`: for an incident, fire, police, crash or medical; for a notice, roadwork or closure; for an event, crowd, meeting or game.
- `place_ref`: `town:arnold`, `street:fifth-avenue`, `junction:fifth-avenue+9th-street`, `poi:school:valley-high-school` or
  `river:natrona`. Lower case, with hyphens and the map's spelling. `lat`/`lon` win when both are given.
- `town`; `basis`: observed, estimated or simulated.
- `show`: both or map. A `game` row never goes in these files (tested).
- `reported, received, approved, approved_by`: `approved_by` is a role word such as owner, never an email address.
- `same_as, story, also`; `media`: `[{type, ref, rights: own|station|public}]`.

Times carry the Eastern offset (`2026-12-07T12:00:00-05:00`). Positions are degrees, already cut to the kind's floor: an incident at block level.

## The rules both sides keep

- Official readings (weather, river) show at once.
- An incident shows only when it is official or confirmed, and **no sooner than 60 minutes after `reported`** (or after
  `time`, when `reported` is not given). Owner's ruling, 2026-12-07; the map does this in `hub/pulse/model.js` (`INCIDENT_WAIT`).
- Never shown: a death, homicide, police shooting, suicide, sexual crime, overdose, or anything about a child or student. Nor
  medical detail, age, Mr./Mrs., a licence plate, a phone number, an email address or a house number. The map holds such rows
  by itself; `tests/test_shared_feed.py` also fails on them in the file.
- Uploads are held until the owner approves them. A late arrival goes to history and replay only, never "now".
- **Sponsorship stays on the website.** Rockstar's licence for FiveM servers bans ads and promotions inside the game, so sponsor
  hours, name spots and the sponsor car (`market/claims.json`, `car/config.json`) are not shown in NK City as sponsorship.
  Owner's ruling, 2026-12-07. A fixture never says "sponsor" (tested).
- One look: the map's `KIND_COLOR` (`hub/pulse/ui.js`) is the reference, and both sides credit "NK15068, from <source>".
  Tell NK City before a new pack changes the colours.

## A fixture row (the music billboard)

`id, v, kind: "billboard", title, credit, lat, lon, place, place_ref, town, facing` (degrees), `game {x, y, z, heading}` (optional),
`media {type: "youtube", id, rights: "artist-yes", rights_ref}, start, loop_s` (both sides play second (now - start) mod loop_s),
`on, show, basis`.

Nothing goes in before the artist's written yes (`rights_ref` points to it; tested). It is never paid and never "sponsored". When
the map gets its tap-to-play panel (youtube-nocookie), the content policy of `site/live/hub/index.html` and both privacy pages
change in the same pull request.

## Adding a row

Edit the file, run `python -m unittest discover -s tests`, and open a pull request. The owner merges it, and the site and the game pick it up within 5 minutes.
