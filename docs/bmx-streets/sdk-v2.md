# BMX Streets "SDK V2": scale and spawn points

Status: **opened and read, not yet tried in Unity or in the game.** Research date: 2026-12-02.

## What was opened

- The "SDK V2" link on the mod.io guide "How to make MAP Bmx Streets RU/EN (Update)" (Rishawny):
  <https://mod.io/g/bmxs/r/how-to-make-map-bmx-streets-ruen>. It is a Google Drive file, `SDK-MapCreateV2.zip`,
  1,625,603,016 bytes, SHA-256 `e449394ece071862b68465a5f5125ab30db1483649a2d5a14f14ed7f692a3051`, uploaded 2025-09-12.
- Inside is a whole Unity project: `ProjectSettings/ProjectVersion.txt` reads `m_EditorVersion: 2022.3.0f1`, and
  `Packages/manifest.json` lists `com.unity.render-pipelines.high-definition` `14.0.7` (HDRP). It includes the
  author's `Library/` cache, so most of the 2.5 GB is cache.
- No file was executed. The project was read as data, then checked by four separate analyses and two independent
  verifiers each. No claim below was refuted; wording was narrowed where a verifier asked.

## What the SDK is

- A **community-assembled kit, not a Mash Games SDK.** It is Unity's stock HDRP blank template
  (`productName: My project`, `com.unity.template.hdrp-blank`), with no package, script or string from the studio.
  The developer's own route is different: their Apr 10, 2026 Steam post tells creators to use "Mash Box Content
  Creation" and the modding Discord. <https://store.steampowered.com/news/app/871540/view/493847788110482968>
- Five scripts, none with game logic. The only build step is `Assets/Editor/CreateAssetBundles.cs`: menu
  **Assets › Build AssetBundles** calls `BuildPipeline.BuildAssetBundles("Assets/StreamingAssets", None,
  BuildTarget.StandaloneWindows)`. The scene `Assets/SDK.unity` carries `assetBundleName: testmap`, so the output
  is a file `testmap` (plus manifests) in `Assets/StreamingAssets`. Windows only; no console target anywhere.
- **The shipped sample is broken.** Its three objects point at a model (`Assets/Models/untitled.fbx`, named in
  `Library/LastBuild.buildreport`) that was deleted before zipping. The scene has no light and no spawn point,
  although the author's last build (7,525,754 bytes, 2025-09-12) did include `SpawnPoint.prefab` and
  `Lighting and graphics.prefab` as inputs.

## Scale

**Proven by the files**
- No scale factor, unit setting, import preset or import script exists in the project
  (`ProjectSettings/PresetManager.asset` has no presets). The bundle build does not rescale anything.
- The sample model's import settings survive in the cache: `globalScale: 1`, `useFileScale: 1`,
  `bakeAxisConversion: 0` (Unity defaults). An OBJ the author imported got the same defaults.
- The only sized object is the spawn marker: **2 × 0.3 × 2 units**.
- The sample's scale 100 with −90° about X is a value from that FBX file, not a rule to copy.

**Inferred, not proven**
- One Unity unit is one metre (Unity convention; physics gravity is −9.81). Your OBJ is already in metres, so
  import it with defaults and leave the scale at 1: the 400 m slice becomes 800 × about 34 × 800 units.
- Unity negates X when it imports an OBJ, so east arrives as −X. This is Unity behaviour, not shown by any SDK file.

**Unknown:** the rider and bike size in the game. Only an in-game test or a published map can settle it.

## Spawn points

**Proven by the files**
- The spawn is `Assets/Prefabs/SpawnPoint.prefab`: one GameObject named **`SpawnPoint`**, tag `Untagged`,
  layer `Default` (0), scale (2, 0.3, 2), identity rotation, and one component, `DrawZoneBehaviour`.
- `DrawZoneBehaviour.cs` contains only `OnDrawGizmos`. In the editor it draws a green box, casts a ray straight down
  and moves the object so its centre sits **0.15 above the first collider below it**. It draws no facing arrow.
  It has no gameplay code.
- No custom tags or layers are defined, and the sample colliders have no physic material.
- Nothing defines grind rails, coping or surface types. The marker therefore needs a collider under it, or the
  snap does nothing.

**Inferred, not proven**
- The game can only recognise the marker by the name `SpawnPoint` (or the class name `DrawZoneBehaviour`). Keep both.

**Unknown**
- Whether BMX Streets reads it at all, whether rotation sets the rider's facing, whether the 0.15 offset matters,
  and whether several or none are allowed. A Steam thread reports riders "spawning under the map" in some mod.io
  maps (<https://steamcommunity.com/app/871540/discussions/0/594026244919567417/>), so placement matters.

## For the New Kensington mesh

The default export (400 m around the 900 block of 5th Avenue, from `scripts/export_mesh.py` on branch
`claude/mesh-export-bmx`) has its **origin inside a building footprint**, so do not leave a spawn at 0, 0, 0.
Computed from the export's own data:

| | OBJ (x east, y up, z south) | Unity, as imported (X negated) |
|---|---|---|
| 5th Avenue, nearest street point (15.6 m from origin, 7.3 m from a wall) | −15.42, −0.074, 2.62 | 15.42, 0.08, 2.62 |
| 5th Avenue, mid-block (47 m from other roads) | −24.84, −0.123, −52.79 | 24.84, 0.03, −52.79 |

The Unity heights are road surface + 0.15. 5th Avenue runs at compass bearing 170.4° / 350.4°. Place the marker
over the road in the editor and let the gizmo drop it; trust the editor over these numbers if they differ.

Map-making steps:
1. Import the OBJ with defaults (scale 1) and tick **Generate Colliders**. The project default is off, and the
   author turned it on for the sample.
2. Delete the broken sample objects. Drag in `SpawnPoint.prefab` and `Lighting and graphics.prefab`, keep their
   names, and put the spawn over a street.
3. Keep the scene's bundle name `testmap`, save, run **Assets › Build AssetBundles**, and copy `testmap` to
   `Documents\BMX Streets\Maps`.

## Update 2026-12-03: published maps

Two published maps were opened ([published-maps.md](published-maps.md)). Both were built with the official
MashBox SDK in Unity 2022.3.62f2, and both use a `[MashBox] Spawn Location` object with an `MBSpawnLocation`
component, not this SDK's `SpawnPoint`. Grinding needs MashBox's custom tags, which this SDK lacks. Treat this
SDK as a fallback; the open questions above about `SpawnPoint` matter only on that route.

## Try it

[`unity/NK15068MapSetup.cs`](unity/NK15068MapSetup.cs) goes at `Assets/Editor/`, with the exported `nk15068.obj`,
`.mtl` and an optional `nk15068.png` in `Assets/NK15068/`. **NK15068 › 1. Set up New Kensington map** imports the
mesh at scale 1 with colliders and moves it so the middle of 5th Avenue is at 0,0,0. It then adds a
`[MashBox] Spawn Location` there, facing along the street, if the MashBox SDK is in the project, and the community
`SpawnPoint` if this SDK's prefab is. In this SDK it also adds the lighting prefab and sets the bundle name
`nk15068`. **NK15068 › 2. Build map and copy to BMX Streets** (this SDK only) builds the bundle and writes
`Documents\BMX Streets\Maps\NK15068\` in the published layout. With the MashBox SDK, use its own exporter
instead. [`unity/build-nk15068.bat`](unity/build-nk15068.bat) does both without opening the editor: it copies the files
into the SDK (default `C:\BMX\SDK-MapCreateV2`) and runs Unity 2022.3.0f1 in batch mode with
`-executeMethod NK15068MapSetup.BatchSetupAndBuild`, logging to `nk15068-build.log`. The script compiles against stand-ins for the Unity API but has not been run in Unity yet.
