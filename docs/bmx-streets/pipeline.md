# BMX Streets custom map pipeline: research note

Status: **partly verified.** Research date: 2026-12-01. Sources opened in this session are cited beside each answer. Mod.io pages are JavaScript apps, so they were read in headless Chromium. Steam pages were read with `curl`.

Most sources are community guides from 2024 to 2026 by map makers, not developer documentation. No official map guide was found.

## Answers

### 1. Official custom-map support on PC?
- Steam lists "Mod Support" among the key features; there is no Steam Workshop. Developer and publisher: Mash Games; release date Apr 4, 2024. <https://store.steampowered.com/app/871540/>
- Players say maps are on mod.io, not Steam, and that they copy the downloaded folder into the game's maps folder. <https://steamcommunity.com/app/871540/discussions/0/7845908402039767655>
- mod.io is the hub for maps and mods: "Upload and share community content for BMX Streets." <https://mod.io/g/bmxs>
- Partly verified: the mod.io FAQ says premium mods "can easily buy … directly in-game", and mentions a modding section with maps. It is undated. <https://mod.io/g/bmxs/r/mash-marketplace-faq>
- Older: a May 2024 Steam guide says mod.io was "still not" in the game, so players used MelonLoader DLL mods. <https://steamcommunity.com/sharedfiles/filedetails/?id=3251301985> (The comments say it is out of date.)

### 2. Authoring tool, engine, version, template
- Unity **"2022.3.0f1"** ("version 2022.3.0f1 is required"). The guide is by Rishawny, updated for "SDK V2", listed Sep 12, 2025. <https://mod.io/g/bmxs/r/how-to-make-map-bmx-streets-ruen>
- Template: import the SDK through Unity Hub ("ADD SDK V2"). It opens a base map you can delete or replace. Lighting is set on the "Sky and Fog Volume" object. Same guide.
- The console guide calls the SDK "MASHBOX SDK". <https://mod.io/g/bmxs/r/how-to-put-ur-map-on-console-for-dummies>
- Not verified: the SDK file itself (it is an attachment on the guide page, not opened).

### 3. Build output, scale, collision, tags, spawns, lighting
- Build: in Unity, "Build AssetBundles" on the scene. Copy the output file "testmap" from `StreamingAssets` into the game's custom maps folder. Same guide.
- Console build: the exporter's "Publish Map" window has three checkboxes, "PC, PLAYSTATION, XBOX"; ticking all three publishes to each. <https://mod.io/g/bmxs/r/how-to-put-ur-map-on-console-for-dummies> (community claim)
- Folder: `Documents\BMX Streets\Maps`. The Steam guide gives `C:\Users\<name>\OneDrive\Documents\BMX Streets\Maps`. In game, pause and open "Carte" to list maps. <https://steamcommunity.com/sharedfiles/filedetails/?id=3215469269>, <https://steamcommunity.com/sharedfiles/filedetails/?id=3216861844>
- Grinds: one map maker says grinds "wont work on most rails" because they "do not want to add colliders to everything." This is one author's remark, not a spec. <https://mod.io/g/bmxs/m/university-mappie>
- Not verified: scale and axes, collision setup, grind or ride tags, spawn points, lighting limits.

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
- Official developer documentation or an SDK download page.
- Scale, axes, collision, tags, spawns, size caps, and the exact package layout.
- Whether authoring works on macOS.
- Whether console players can install any community map in-game, as opposed to the console build route above.
- Whether the in-game mod.io download is live in the current build.

## Still blocked
Attempted or linked from opened pages; not reachable from this session:
- `discord.gg`: linked from the Russian modding guide.
- `melonwiki.xyz`: the MelonLoader download, linked from the modding guide.
- `bmxunion.com`: the 2019 BMX Union article.

## What the owner must check on their own computer
- [ ] Is BMX Streets installed from Steam on a Windows PC?
- [ ] Does `Documents\BMX Streets\Maps` exist? Note the exact spelling and whether OneDrive redirects it.
- [ ] Unity Hub with Unity **2022.3.0f1** installed (only if authoring).
- [ ] Open <https://mod.io/g/bmxs/r/how-to-make-map-bmx-streets-ruen> while signed in. Download the attached SDK V2 and record its file list.
- [ ] Does the installed game show the "Carte" map list and any mod.io content in-game?

## Hand-off
- **Verified now:** platforms (mod.io, Steam), engine version, the template and build steps, the install folder, per-platform upload zips, and sizes of named community maps.
- **Not verified:** the items under "Not verified" above.
- **Single next step:** download the SDK V2 attached to the mod.io guide and read its sample scene for scale, spawn, collision and grind-tag settings.
