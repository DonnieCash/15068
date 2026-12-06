# What published BMX Streets maps contain

Research date: 2026-12-03. Two free maps were downloaded from mod.io and read as data with UnityPy; nothing in
them was run. Both Windows builds came from the mod.io download links on their pages.

| Map | Page | File | Bytes |
|---|---|---|---|
| Jaycee Skatepark by s4shko (PC, Xbox, PS5) | <https://mod.io/g/bmxs/m/jaycee-skatepark-by-s4shko> | `mod_6564656_windows_3_20261130_.zip` | 249,563,803 |
| Skate 3's University District (PC, Xbox) | <https://mod.io/g/bmxs/m/university-mappie> | `mod_6171465_windows_10_20260630.zip` | 116,996,837 |

## Built with the official MashBox SDK, not the community SDK V2

- Both bundles say Unity **`2022.3.62f2`** in their header. The community SDK V2 is `2022.3.0f1`.
- Both scenes were exported from `Assets/__MashBoxMapExportTemp/<map name>_<id>/…unity`, and their scripts come from
  an assembly named **`MashBoxSDK`** (`MashBoxSDK.Maps.*`). This is the developer's tool. The Apr 10, 2026 Steam post
  names it "Mash Box Content Creation" and points creators to the modding Discord
  (<https://store.steampowered.com/news/app/871540/view/493847788110482968>). It is not on any public page found.
  "Mash Box" on Steam (<https://store.steampowered.com/app/3062380/Mash_Box/>) is a free sandbox game, not the SDK.

## Package layout

Each zip is one folder holding:
- `<name>.bundle`: the Unity asset bundle, whose name is the map name (e.g. `skate_3_university_district`);
- `<name>.manifest`: Unity's bundle manifest;
- `<name>.png`: a thumbnail;
- `manifest.json`: `{"maps": {"<name>": {"version": 1, "filename": "<name>.bundle", "size": <bytes>}}}`;
- `version_log.json`: `{"versions": {"<name>": 1}}`;
- `<name>_Challenges.json` (University District only): challenge names and item names.

## Spawn

- Each map has exactly one root object named **`[MashBox] Spawn Location`** with the component
  **`MashBoxSDK.Maps.MBSpawnLocation`**. Its fields are `Player: 0` and `Team: -1`, and its scale is 1.
- Jaycee's spawn is at (6.27, 0.097, −4.42), facing +Z. University District's is at (−342.45, 140.10, −728.93),
  turned to face (−0.966, 0, 0.259).
- Inferred: the rotation sets the rider's facing (one author turned it; nothing proves the game uses it).
- Neither map has an object named `SpawnPoint` or the community SDK's `DrawZoneBehaviour`. So the community SDK's
  marker is not what current maps use, and a map built with it may not set the start at all (untested).

## Grinds and collision

- Jaycee puts its grind colliders on **custom tags**: tag ID `20013` on rail colliders (under `RAILGRINDCOLLISION`),
  tag `20030` on layer `12` for ledges and hubbas (under `LEDGEGRINDCOLLISION`), and tag `20031` on two very large
  objects (layers 12 and 16), probably boundaries. A tag ID of 20000 + n is the n-th custom tag in the MashBox project, whose
  names are not stored in the bundle.
- University District has no custom tags or layers at all (every object is tag 0, layer 0). Its author writes that
  "grinds wont work on most rails". Together these show that **grinding needs the MashBox tags**: plain colliders
  are rideable, not grindable.
- Collision is ordinary Unity colliders: 145 `MeshCollider` and 9 `BoxCollider` in Jaycee, 49 `MeshCollider` in
  University District.

## Scale

- Jaycee's rail and ledge colliders top out at 0.3 to 0.65 units, and a hubba is 0.56 high. Real ones are about that
  many metres high, so **1 unit ≈ 1 metre** holds in play. The author scaled the park's root by 1.21; the reason
  is not stated.
- University District's colliders span about **1,535 × 303 × 2,206 units**. A map that size is published and
  played, so the 800 × 800 m New Kensington slice is well within what works.

## What this changes for New Kensington

- Use the MashBox SDK if you can get it from the Discord: it gives the real spawn component, the grind tags and the
  exporter that writes the folder above (and console builds).
- With only the community SDK, the try-it script ([`unity/NK15068MapSetup.cs`](unity/NK15068MapSetup.cs)) now moves
  the town so the middle of 5th Avenue is at 0,0,0, in case the game ignores the community marker. It also writes
  the published folder layout.
