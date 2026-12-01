# BMX Streets custom map pipeline: research note

Status: **incomplete. Primary sources could not be opened in this session.** Research date: 2026-12-01.

## Access check

- Web search worked, but only returned links and short snippets. Snippets are leads, not verified facts.
- Opening pages failed. `curl` to `store.steampowered.com` got `CONNECT tunnel failed, response 403` from the agent proxy. A fetch agent given eight URLs (mod.io, Steam store and community pages, a Reddit mirror, Nexus Mods, a guide site, bmxunion.com) got a DNS failure (`getaddrinfo ENOTFOUND`) on every one.
- So the developer docs, Steam page, Workshop and mod.io were not read. Per the brief, nothing below is marked verified.

## Questions

### 1. Official custom-map support on PC?
**Not verified.** Search snippets say community maps are hosted on mod.io (`mod.io/g/bmxs`) and that players copy the unzipped map folder into a local maps folder. A 2024 Steam thread (`steamcommunity.com/app/871540/discussions/0/7845908402039767655`, seen only in search) says maps are on mod.io, not Steam Workshop.
- Not verified: Is mod.io an official integration, or only a file host? One snippet says in-game download "will be integrated"; is it live?

### 2. Authoring tool, engine, version, template
**Not verified.** Searches for an official map editor or Unity SDK found nothing. The MobyGames listing names a replay editor and tweak system, not a map editor.
- Not verified: Is there an official authoring tool or template? Which engine and exact version? Where is it downloaded?

### 3. Inputs: formats, scale, axes, collision, tags, spawns, lighting
**Not verified.** No source on these was opened. A guide snippet gives only a placement path, `Documents/BMX Streets/Maps`, and the folder name is spelled two ways across snippets.
- Not verified: file format and package contents; scale and axis convention; collision; grind or ride surface tags; spawn points; lighting.

### 4. Limits: size, polygons, file size, performance
**Not verified.** One snippet says some community maps are incompatible with the current version. No caps or performance advice were found.

### 5. Packaging, local testing, publishing
**Not verified.** A Steam snippet says mod maps "work in experimental" but the main map is not playable there (a user claim).
- Not verified: required package layout and manifest; local test steps; mod.io publish process.

### 6. Platforms and authoring OS
**Not verified.** A 2024 Steam commenter says mod.io also works on consoles and Steam Workshop does not; that is a guess. The Steam snippet lists Windows 8+, 6 GB RAM, GTX 950 and 30 GB storage, with no console or authoring-OS statement.
- Not verified: console support; whether authoring needs Windows.

### 7. Real-city or large community maps
**Not verified.** A 2019 BMX Union snippet reports 10,000+ PC downloads of a community map, "SIMPLE SESSION 19". It gives no build method and no real-city map was confirmed.
- Not verified: whether a real-city map exists and how it was built.

## What the owner must check on their own computer

- [ ] Is BMX Streets installed on a PC, from Steam?
- [ ] Which game version is installed? (A snippet mentions 2.0; confirm on the installed build.)
- [ ] Does a `BMX Streets` folder with a `Maps` subfolder exist under Documents? Note the exact spelling.
- [ ] Is any map or mod tool present in the game's files or menus?
- [ ] Open `mod.io/g/bmxs` in a browser. Do maps load? Is there a developer note on making maps?
- [ ] Check the Steam page and Steam news for any map-making announcement. Record the URL and date.
- [ ] Is a Windows PC available for authoring?

## Hand-off

- **Done:** Searched every question; recorded leads, each marked unverified.
- **Not done:** Opening any primary source (developer docs, Steam, Workshop, mod.io, Discord). The proxy blocks Steam and DNS fails for the other hosts. Not merged.
- **Single next step:** Allow the hosts for Steam (`store.steampowered.com`, `steamcommunity.com`), mod.io, and the developer's own docs domain in the session network settings, then re-run research so each "Not verified" item is answered from a source actually opened.
