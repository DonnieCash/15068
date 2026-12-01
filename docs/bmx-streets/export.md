# Mesh export for game engines

`scripts/export_mesh.py` turns the map data the site already ships (`site/data/`) into a Wavefront OBJ + MTL
that a game engine can import. One geometry export for BMX Streets or any other game or viewer. Python standard
library only; `build_pages.py` does not import it. Nothing is fetched.

## Run it

```bash
python scripts/export_mesh.py --out build/mesh                                # downtown New Kensington, 400 m
python scripts/export_mesh.py --center -79.76523,40.56576 --radius 400 --out build/mesh
python scripts/export_mesh.py --center auto --out build/mesh                  # find the centre again from places.json
python scripts/export_mesh.py --out build/mesh --preview-svg top.svg          # also draw a top view
python -m unittest tests.test_export_mesh
```

Writes `nk15068.obj`, `nk15068.mtl` and a `README.md` (conventions, Unity line, credit) into `--out`. `build/` is
gitignored; the mesh is never committed. Other options: `--ground-cell` (default 10 m), `--name`, `--data`.
A centre outside the data, or a radius or cell that makes no sense, is refused with a message.

**Default centre:** lon,lat -79.76523, 40.56576 (world x -3401.9 m, y 358.3 m; 236.0 m above sea level): the middle
of the densest cluster of places on 5th Avenue, the 28 places within 100 m of 932 5th Ave. `--center auto` works it
out again from `places.json`; with the data of 2026-10-03 that is the default to within a metre, and a data refresh
can move it.

## Conventions

Metres, Y up, right-handed. +X east, +Z south (so -Z is north). Origin at the centre, ground height 0 there. Triangles
are counter-clockwise seen from outside and `vn` normals point outward. Objects `ground`, `roads`, `buildings`;
`buildings` has groups `buildings_walls` and `buildings_roofs`. Flat-colour materials only. The OBJ and MTL are plain
ASCII with Unix line ends.

**Unity:** import with Scale Factor 1 and Convert Units off. Unity is left-handed and is reported to negate X when it
imports an OBJ: the map then looks right (not mirrored) with east on -X and north on -Z, turned 180 degrees about Y
from "east = +X, north = +Z"; set the object's Y rotation to 180 if you want that. *This has not been tried in Unity,
and we found no Unity document that states it. Check on the first import:* seen from above with north up, the mesh
must match the check image below, not its mirror image.

## How it is built

- **ground:** the 30 m terrain heights resampled onto a 10 m grid, two triangles per cell, clipped to the radius.
  Everything else is placed on exactly this surface.
- **roads:** the data has a class rank per road but no width, so ribbons use class widths (motorway 14 m, primary 12,
  secondary 10, tertiary 8, residential 7, service 4.5, track 3, path 1.8). Each ribbon is cut along the ground's
  triangle edges, so every piece lies in one ground plane, exactly 3 to 6.5 cm above it (a higher class sits higher,
  so crossings do not z-fight). Off the bridge decks, no road dips into the ground and none floats.
- **bridges:** the data's bridge flag covers a whole road segment, often hundreds of metres with a short bridge
  somewhere in it. So a flagged road rides a deck only where a bridge footprint is mapped (17 in the data, among them
  the New Kensington, Tarentum and Turnpike bridges); everywhere else it follows the ground. A deck is straight from
  where the road enters the footprint to where it leaves; a bridge mapped as several roads stays straight through
  the joints. The surface is never below the ground.
- **buildings:** footprints wholly inside the radius. The data measures height from a building's lowest point, so the
  flat roof is at (lowest ground under the footprint + height) and never less than 1 m above the highest ground
  under it; walls start 0.2 m below the lowest ground. Roofs are ear-clipped. A footprint the radius cuts through
  is left out, not cut.
- Vertices closer than 1 mm are one vertex, and triangles under 10 mm2 or thinner than 0.1 mm are dropped, so
  there are no needle triangles.

## Default export (radius 400 m, data of 2026-10-03)

| | |
|---|---|
| triangles | ground 10,620 · roads 19,156 · building walls 2,946 · building roofs 971 · **total 33,693** |
| objects | 1 ground · 176 road polylines (2 on the New Kensington Bridge deck) · 251 buildings (26 cut by the edge left out, 0 unusable) |
| vertices | 26,374 shared |
| bounding box (m) | x -400.0..400.0 · y -5.62..27.18 · z -400.0..400.0 |
| file | `nk15068.obj` 2.04 MB, under a second to build |

Larger areas work the same way: 1,500 m is about 337,000 triangles (22 MB, 6 s) and 2,500 m about 746,000
(51 MB, 14 s).

Checked by the tests, on synthetic cases and on a real 90 m export read back from the file: the ground is closed except
along the radius edge; every normal agrees with its winding; ground, roads and roofs face up and walls face out;
every coordinate is inside the radius; roads sit on the written ground and bridge decks never under it; ground,
building corners and road centrelines are where the data files put them; no needle or zero-area triangles; the
triangulator handles holes, repeated points and rays through vertices (seeded random polygons).
Check image: [downtown-top-view.svg](downtown-top-view.svg) (orthographic top view, north up).

## Known to be missing for riding

- **Curbs and kerb height:** roads are flat ribbons 3 to 6.5 cm above the ground; there is no kerb, gutter or
  sidewalk step. A sidewalk exists only where the source maps it as a foot path, and then it is a 1.8 m ribbon
  flush with the ground like any other path.
- **Stairs, ramps, rails, walls, fences, bollards, trees, poles:** none. Stairs (`steps`) draw as a flat path.
- **Roof shapes:** every roof is flat at one height. No pitch, parapets or overhangs. A third of the downtown
  heights (86 of 251) are estimates in the source (`est`); the mesh does not mark them.
- **Courtyards and split buildings:** the site data keeps one outer ring per building, so a courtyard is roofed over
  and extra parts of a multi-part building are missing. (The triangulator takes holes; none reach it.)
- **Textures and UVs:** none; flat colours, no `vt`. Surface type (asphalt, brick, grass) is not in the data.
- **Ground detail:** the source heights are 30 m cells with 0.1 m steps, so real hills are right but road crowns,
  driveways, retaining walls and small drops are absent. Roads tilt sideways with the hill they cross.
- **Bridges:** a deck is a bare ribbon: no piers, abutment walls or railings, nothing underneath, and its two ends
  are simply at ground level. Flagged roads with no mapped footprint (67 of 86 in the data) follow the ground, so a
  small creek bridge dips with the terrain. Carrying the source's bridge ranges into `roads.json` would fix that.
- **Tunnels, culverts, underpasses:** not in the data.
- **Water, rail, parks, land use:** not exported; the river is low ground.
- **Building bases:** buildings have walls and a roof but no floor. Roads can pass through footprints where the
  data overlaps them.
- **Overlaps:** ribbons overlap at junctions and bends (same class in one plane, classes 5 mm apart per rank);
  the road layer is not one merged surface.
- **Edge:** the area is a 72-sided polygon just inside the radius.

## Credit

Wherever the mesh is published or shipped, show: *Map data © OpenStreetMap contributors, Overture Maps Foundation.
Terrain: Terrain Tiles on AWS (USGS 3DEP / SRTM).* The OpenStreetMap-derived layers are under the ODbL. The written
README.md carries the same line.
