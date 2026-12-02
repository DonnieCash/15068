# BMX Streets custom map pipeline: research note

Status: **partly verified.** Research date: 2026-12-01; SDK opened 2026-12-02 (see [sdk-v2.md](sdk-v2.md)). Sources opened in this session are cited beside each answer. Most sources are community guides from 2024 to 2026 by map makers, not developer documentation. No official map guide was found.

## Answers

### 1. Official custom-map support on PC?
- Steam lists "Mod Support" among the key features; there is no Steam Workshop. Developer and publisher: Mash Games; release date Apr 4, 2024. <https://store.steampowered.com/app/871540/>
- Players say maps are on mod.io, not Steam, and that they copy the downloaded folder into the game's maps folder. <https://steamcommunity.com/app/871540/discussions/0/7845908402039767655>
- mod.io is the hub for maps and mods: "Upload and share community content for BMX Streets." <https://mod.io/g/bmxs>
- In-game download is live: the developer's Apr 10, 2026 post says maps "via the "Community Content" menu directly in-game", and points creators to "Mash Box Content Creation" and the modding Discord. <https://store.steampowered.com/news/app/871540/view/493847788110482968>

### 2. Authoring tool, engine, version, template
- Unity **"2022.3.0f1"** ("version 2022.3.0f1 is required"). The guide is by Rishawny, updated for "SDK V2", listed Sep 12, 2025. <https://mod.io/g/bmxs/r/how-to-make-map-bmx-streets-ruen>
- Template: import the SDK through Unity Hub ("ADD SDK V2"). It opens a base map you can delete or replace. Lighting is set on the "Sky and Fog Volume" object. Same guide.
- The console guide calls the SDK "MASHBOX SDK". <https://mod.io/g/bmxs/r/how-to-put-ur-map-on-console-for-dummies>
- Opened: the guide's "SDK V2" is a community-built Unity 2022.3.0f1 HDRP project, not a Mash Games SDK. Details: [sdk-v2.md](sdk-v2.md).

### 3. Build output, scale, collision, tags, spawns, lighting
- Build: in Unity, "Build AssetBundles" on the scene. Copy the output file "testmap" from `StreamingAssets` into the game's custom maps folder. Same guide.
- Console build: the exporter's "Publish Map" window has three checkboxes, "PC, PLAYSTATION, XBOX"; ticking all three publishes to each. <https://mod.io/g/bmxs/r/how-to-put-ur-map-on-console-for-dummies> (community claim)
- Folder: `Documents\BMX Streets\Maps`. The Steam guide gives `C:\Users\<name>\OneDrive\Documents\BMX Streets\Maps`. In game, pause and open "Carte" to list maps. <https://steamcommunity.com/sharedfiles/filedetails/?id=3215469269>, <https://steamcommunity.com/sharedfiles/filedetails/?id=3216861844>
- Grinds: one map maker says grinds "wont work on most rails" because they "do not want to add colliders to everything." This is one author's remark, not a spec. <https://mod.io/g/bmxs/m/university-mappie>
- From the SDK: no scale factor (1 unit = 1 m is inferred); the spawn is an object named `SpawnPoint` (2 × 0.3 × 2, untagged); no tags, layers or grind markup at all. [sdk-v2.md](sdk-v2.md)

### 4. Size and performance limits
- Mod.io file sizes (the uploaded zip, not in-game memory): The Alley Original 1.54 GB (free PC version); Shred Cavern 717.6 MB; Fireside Dome V2 560.4 MB. <https://mod.io/g/bmxs>
- No cap was found. Not verified: size limits, polygon or performance guidance.

### 5. Packaging, local testing, publishing
- Uploads are one zip per platform, named like `mod_6342230_windows_8_20260903_.zip`. <https://mod.io/g/bmxs/m/the-alley>
- Local test (community guide): compile, copy, launch the menu, and load the map. Same guide as Q2.
- Selling a map needs the Partner Program: "3 mods created and listed" (maps or gear), then approval by the team. Free uploads are not described as needing it. <https://mod.io/g/bmxs/r/marketplace-partner-program>
- A premium mod must "work on all the dedicated platforms" once approved. Mash Games approves what can be sold. <https://mod.io/g/bmxs/r/premium-mods-content-guidelines>, <https://mod.io/g/bmxs/r/mash-marketplace-faq>
- Not verified: the required package layout or manifest; the mod.io upload steps for a free map.

### 6. Platforms and authoring OS
- mod.io lists **Windows, XBOX Series X/S and PlayStation 5** for BMX Streets. <https://mod.io/g/bmxs>
- Console maps must be built with the SDK. The Alley's author says the free PC version "wont work" on console "due to not being built using the sdk." <https://mod.io/g/bmxs/m/the-alley>
- Authoring: every guide uses Windows paths and Unity Hub on Windows. Mac authoring was not confirmed.

### 7. Large community maps (evidence of feasible size)
- **The Alley** (a recreation of Adrenaline Alley, Corby, England): "3 packed warehouses interlinked with 2 outdoor sections"; Windows build 249.54 MB, Xbox build 256.01 MB. <https://mod.io/g/bmxs/m/the-alley>
- **Shred Cavern**, a large underground map, 717.6 MB. <https://mod.io/g/bmxs>
- Build method for these is only partly known: The Alley's author says it was built with the SDK.

## Not verified
- The official "Mash Box Content Creation" tool (only named; its Discord is blocked).
- How the game reads `SpawnPoint` (name? rotation? several?), the rider's size in units, size caps, package layout.
- Whether this Windows-only community SDK still loads in the current game, and whether macOS can author.

## Still blocked
Attempted or linked from opened pages; not reachable from this session:
- `discord.gg`: linked from the Russian modding guide.
- `melonwiki.xyz`: the MelonLoader download, linked from the modding guide.
- `bmxunion.com`: the 2019 BMX Union article.
- `g-2835.modapi.io`: mod.io's map download host, needed to inspect a published map.

## What the owner must check on their own computer
- [ ] Is BMX Streets installed from Steam on a Windows PC?
- [ ] Does `Documents\BMX Streets\Maps` exist? Note the exact spelling and whether OneDrive redirects it.
- [ ] Unity Hub with Unity **2022.3.0f1** installed (only if authoring).
- [ ] SDK V2 (linked from the guide, 1.5 GB) unzipped; open it in Unity 2022.3.0f1 with HDRP.
- [ ] Test builds: spawn turned 90°, raised 2 m, doubled; a 1 m cube beside the bike ([sdk-v2.md](sdk-v2.md)).
- [ ] Search the game's files for `SpawnPoint` and `DrawZoneBehaviour`; join the modding Discord for Mash Box.

## Hand-off
- **Verified now:** platforms, the in-game Community Content menu, engine version, the community SDK's build steps, spawn object and (lack of) scale settings, the install folder, upload zips, map sizes.
- **Not verified:** the items under "Not verified" above.
- **Single next step:** one test build of the New Kensington mesh with a `SpawnPoint` on 5th Avenue, ridden in the game.
