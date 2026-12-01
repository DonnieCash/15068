# NK One World: roadmap

Written 2026-12-01 at the owner's request. This file is the plan of record. A session that wants to do something
not on it adds it under "Parked" instead of starting it.

## The one idea
Every project becomes part of one world: New Kensington (ZIP 15068) as a place people can enter. nk15068.com and its
live map (`/live/hub/`) is the front door and the only thing strangers are sent to. Everything else is a feed into
that world, another way to view it, or it is separate and stays out.

## Release 1 (nothing new starts until this ships)
A stranger opens nk15068.com on a phone and, inside 60 seconds and with no explanation, understands what it is and
does one thing worth coming back for. Done means: five people who have never seen it tried it, and what they did and
said is written down in `docs/ux/`.

Order of work:
1. Close the open decisions below (they block everything).
2. First-visit fixes from `docs/ux/first-visit-brief.md` (top three only): pull requests #16, #17 and #18, in the
   order under "Merge order" below.
3. Five-person test, write down results.
4. Announce.

## Open decisions waiting on the owner (as of 2026-12-01)
- deadstock-and-dandies domains: remove them in Cloudflare, or build a "closed" switch.
- Every open pull request listed below: merge or close each one.

### Merge order
1. #14 (this roadmap) first.
2. #12 (first-visit brief) any time. The brief, `docs/ux/first-visit-brief.md`, is not on `main` until it merges.
3. The three Release 1 changes, in this order: #16 (change 2: dates), then #17 (change 3: first screen cut to two
   or three actions, and a "who runs this" line), then #18 (change 1: a first screen at `/`). They are stacked:
   #16 targets `main`, #17 targets #16's branch, #18 targets #17's. After each one lands, retarget the next at
   `main`.
4. After #18 merges, the line in `CLAUDE.md`'s Layout that says `/` forwards to the live map needs one corrected
   sentence.

### Still open, owner decides: merge or close
- #15 Mesh export for game engines (downtown NK)
- #13 BMX Streets map pipeline: research note
- #10 Free billboard hours for honest feedback, by email; FMG's own words on the sponsor car
- #9 Live map update
- #7 Add the Desk (back office of the live map): code only, not deployed
- #3 GTA IV adapter: tested foundation for one NK section (adapters/gtaiv)
- #2 Spider-Man 2 adapter: parsers, CI, world research, NK manifest, reversible stage workflow

## Tiers (PROPOSED from repository names; the owner confirms or corrects)
- Core (the world itself): 15068 (site and live map), NKDrive-Core, CitySample.
- Feeds (capture and data that go into the world): nk15068-field, nk-3d-scan-map, photogrammetry-map-tool,
  geospatial-photo-capture, multicam-capture, multi-iphone-scene-engine, part107-spatial.
- Views (other ways into the same world): nk-visionos-tabletop, nk-stylized-web-twin, livingmap-3d-viewer,
  nk15068-livingmap, nk-1911-map-prototypes, the GTA V town, the Unreal export, the BMX Streets map.
- Separate (not part of the world, no time until Release 1 ships): deadstock-and-dandies, life-archive, mac-tools,
  gamepad-midi-piano, dayoubwatch, fields-mobility-group, portfolio-site, nodes.

A View only gets work when it reuses the Core geometry export unchanged. If it needs its own copy of the town, it
is parked.

## Parked (good ideas, not now)
- (add here, one line each, with the date)
