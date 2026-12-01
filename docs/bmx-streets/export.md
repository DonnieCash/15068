# Mesh export for game engines

`scripts/export_mesh.py` turns the map data the site already ships (`site/data/`) into a Wavefront OBJ + MTL
that a game engine can import. One geometry export for BMX Streets or any other game or viewer. Python standard
library only; `build_pages.py` does not import it. Nothing is fetched.

## Run it

```bash
python scripts/export_mesh.py --out build/mesh                               # downtown New Kensington, 400 m
python scripts/export_mesh.py --center -79.7651,40.5658 --radius 400 --out build/mesh
python scripts/export_mesh.py --center auto --out build/mesh                 # recompute the centre from places.json
python scripts/export_mesh.py --out build/mesh --preview-svg top.svg         # also draw a top view
python -m unittest tests.test_export_mesh
```

Writes `nk15068.obj`, `nk15068.mtl` and a `README.md` (conventions + Unity line) into `--out`. `build/` is gitignored;
the mesh is never committed. Options: `--ground-cell` (default 10 m), `--name`, `--data`.

**Default centre:** lon,lat -79.7651, 40.5658 (world x -3390.9 m, y 353.8 m; 236.1 m above sea level), the densest
cluster of places on 5th Avenue: 28 places within 100 m, the 900 block. `--center auto` finds it again from the data.

## Conventions

Metres, Y up, right-handed. +X east, +Z south (so -Z is north). Origin at the centre, ground height 0 there. Triangles
are counter-clockwise seen from outside and `vn` normals point outward. Objects `ground`, `roads`, `buildings`;
`buildings` has groups `buildings_walls` and `buildings_roofs`. Flat-colour materials only.

**Unity:** import with Scale Factor 1 and Convert Units off. Unity negates X on OBJ import, so the map arrives unmirrored
but turned 180 degrees about Y (east = -X); set the instance's Y rotation to 180 to put east on +X. *This is from
Unity's documented behaviour; it has not been tried in Unity yet. Confirm on the first import.*

## How it is built

- **ground:** the 30 m terrain heights resampled bilinearly onto a 10 m grid, two triangles per cell, clipped to the
  radius. Ground height is exactly the surface that is written (`Ground.height`).
- **roads:** the data has a class rank per road but no width, so ribbons use class widths (motorway 14 m, primary 12,
  secondary 10, tertiary 8, residential 7, service 4.5, track 3, path 1.8). Each ribbon is clipped along the ground's
  triangle edges, so every piece lies in one ground plane and sits exactly 3 to 6.5 cm above it (higher class sits
  higher, so crossings do not z-fight). No road dips into the ground and none floats. Bridges ride a straight deck
  between their end heights.
- **buildings:** footprints wholly inside the radius, extruded to the data's height. Flat roof at (highest ground under
  the footprint + height); walls from 0.2 m below the lowest ground under it. Roofs are ear-clipped (holes supported,
  tested). Buildings the radius cuts through are left out.

## Default export (radius 400 m)

| | |
|---|---|
| triangles | ground 10,632 · roads 18,803 · building walls 2,942 · building roofs 965 · **total 33,342** |
| objects | 1 ground · 178 road polylines · 253 buildings (32 cut by the edge left out, 0 unusable) |
| vertices | 26,160 shared; 4,951 degenerate triangles dropped while building |
| bounding box (m) | x -400.0..400.0 · y -5.52..28.25 · z -400.0..400.0 |
| file | `nk15068.obj` 2.02 MB (about 2 s to build) |

Checked by the tests: the ground is closed except along the radius edge, every normal agrees with its winding, roofs
and ground face up, every coordinate is inside the radius, no triangle under 1e-5 m2.
Check image: [downtown-top-view.svg](downtown-top-view.svg) (orthographic top view, north up).

## Known to be missing for riding

- **Curbs and kerb height:** roads are flat 3 to 6.5 cm ribbons on the ground; there is no kerb, gutter or sidewalk
  step, and sidewalks are not in the data. Foot paths are 1.8 m ribbons.
- **Stairs, ramps, rails, walls, fences, bollards, trees, poles:** none. Stairs (`steps`) draw as a flat path.
- **Roof shapes:** every roof is flat at one height. No pitch, parapets or overhangs. Heights marked estimated in the
  source (`est`, about a quarter of buildings) are not distinguished in the mesh.
- **Textures and UVs:** none; flat colours, no `vt`. Surface type (asphalt, brick, grass) is not in the data.
- **Ground detail:** the source heights are 30 m cells with 0.1 m steps, so the ground is smooth and real hills are
  right but road crowns, driveways and small drops are absent.
- **Bridges and tunnels:** bridge decks are straight ribbons with nothing below; tunnels, culverts and underpasses are
  not represented (the data keeps only a bridge flag). Roads cross water on the ground.
- **Building bases:** buildings have walls and a roof but no floor, and sit on the lowest point of their footprint.
  Roads can pass through footprints that the data overlaps.
- **Overlaps:** ribbons overlap at junctions (coplanar, same height); the road layer is not a merged surface.
- **Widths:** road widths are by class, not measured.
- **Edge:** the area is a 72-sided polygon just inside the radius; buildings crossing it are dropped, not cut.
- **Other layers:** water, rail, parks and land use are not exported.
