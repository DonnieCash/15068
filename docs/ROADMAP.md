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
2. First-visit fixes from `docs/ux/first-visit-brief.md` (top three only).
3. Five-person test, write down results.
4. Announce.

## Open decisions waiting on the owner (as of 2026-12-01)
- Open pull requests on this repository: merge or close each one. Nothing new is stacked on an unmerged branch.
- The economy system for the live map: merge now, or look at the preview first.
- deadstock-and-dandies domains: remove them in Cloudflare, or build a "closed" switch.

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
