# The billboard desk

*For after the live map is on the site: each time the owner says "put this on the billboard". This is part D of the live-map hand-over brief (version 9, 30 November 2026), kept here so that a later session finds it without the hand-over page. This file is not part of the site and is never published.*

The owner passes on what a person sent: their words, a name, a wished hour, perhaps a code. You read it, check it against the rules, and write the row. The owner's merge is the approval. This text is kept in the repository as `docs/billboard-desk.md`, so that a later session finds it without the hand-over page.

## Steps

1. **Check it against the rules below.** If it breaks a "never" rule, open no pull request: tell the owner which rule, and give him one kind sentence he can send back. If it is an "ask the owner" case, open the pull request and say at the top of it what he should look at.

2. **Write the row** into `site/live/hub/market/claims.json`, the one file in `site/live/` that is edited by hand. Its shape is `{"updated": "", "rows": []}`: set `updated` to the present time and add one object to `rows`:

   ```json
   {"type": "sponsor", "ref": "NK-S-261130T15-K7M", "cell": "", "start": "2026-11-30T15:00:00-05:00", "end": "2026-11-30T16:00:00-05:00", "name": "up to 32 characters", "message": "up to 80 characters", "emoji": "", "color": "#1d6fd8", "url": "", "status": "approved", "note": ""}
   ```

   `ref` is NK-S-, the day as yymmdd, T and the starting hour, then three characters from A to Z and 2 to 9 that you choose. Whole clock hours in Eastern time with the offset written out (-05:00 in winter, -04:00 in summer), between 8:00 and 24:00. The hour that is running now is allowed: it shows from the deploy until the hour ends. Never overlap another approved row. `emoji` is empty or one of the 30 in `EMOJI` in `site/live/hub/market/model.js`. `color` is `#rrggbb`, by preference one of that file's `SWATCHES`. `url` is empty or an https address. Fix spelling, never the meaning; if you shortened the words to fit, say so in the pull request. Take out rows whose end is more than a day past. The file is public: no code, no email address, no phone number and no private remark goes into it, `note` included.

3. **Pull request** titled "Billboard: NAME, DAY HOUR", with the row in plain words and your reading of the rules. Do not merge. After the owner merges, the row is on the map once the site has deployed and an open map has read the file again (it reads it every two minutes): as a rule within ten minutes.

4. **To take something down:** the same way, with `"status": "removed"`.

5. **To end the Cyber Monday offer** (when the owner says so): in `site/live/hub/market/config.json` set `promo.note` and `promo.short` to `""` and `promo.code` to `false`, and change nothing else in that file. The sponsor sheet then says "Payment opens soon" again and the billboard shows the price. (That is what shows while the offers are open. While they are closed, step 7, neither the sheet nor the price is on the map, and the three values change nothing a visitor sees until the offers reopen.)

6. **The sponsor car** (when the owner says so): in `site/live/hub/car/config.json`, `"enabled": false` takes the car off the map. For a logo, put the picture file the owner gives you into `site/live/hub/car/` (PNG, JPG, WebP or SVG, a plain file name without spaces) and set `sponsor.logo` (the roof sign and the card) or `sponsor.icon` (the small mark on the name tag) to that file name. Change nothing else there. Another sponsor's name or logo goes on the car only when the owner says that sponsor has agreed.

7. **To close or reopen the offers** (when the owner says so): in `site/live/hub/market/config.json`, `"live": false` closes the market and `"live": true` opens it again. Change nothing else in that file, with one thing to look at before reopening: the Cyber Monday offer of step 5 is still written there, and it shows again the moment the market opens (its note at the top of the sponsor sheet, "Free with a code" on the billboard). If that offer is over, end it by step 5 in the same change. Closed, the map hides the two buttons at its foot ("Sponsor the hour", "Put your name on the map") and the ticker's "Sponsor this ticker" offer, the address `#sponsor` opens nothing, and the billboard reads "NK15068, New Kensington, PA" in place of the offer. Approved rows in `claims.json` still go on air, so steps 1 to 4 work as before. The switch does not touch the "5 min" button, the sponsor car, or the "About" dialog and the terms page, which still name the prices. Seen in a browser on 2026-11-30: the buttons, the offer, `#sponsor`, and an approved hour going on air while closed. Read from the code and not seen: the billboard's words, and the sponsor link on a place card going away.

   **One way in stays open while the offers are closed**, seen in a browser on 2026-11-30: an address that ends in `#spot=` and a square's name (`#spot=K9`, for example) still opens that square's sheet, with "Put your name on the map", "$1 for 30 days", "Payment opens soon" and the whole form, and its "Choose another square" button then only closes the sheet. No link on the site leads there: it takes a typed or shared address. The setting cannot close it, because `openSpot` in `site/live/hub/market/market.js` does not ask `live`; that is for the map's builder to correct in a new pack.

   **Reopened free on 2026-12-01 at the owner's word:** both prices are 0, the promo note asks for honest feedback with the message, and requests arrive by email at the address in `site/live/hub/site.json` (`contactEmail`). Ask for honest feedback, never only positive: a free hour must not depend on praise. Each email that asks for an hour becomes a row by steps 1 to 3.

   *History:* the offers were closed on 2026-11-30 with the owner's leave, because nothing could be paid on the map and it gave no address to send a request to. Reopen them when there is a payment link (`pay.sponsor.url`, `pay.flag.url` in the same file) or a contact address (`contactEmail` in `site/live/hub/site.json`). Those two are settings of the map's own build, like every file in `site/live/` that this page does not name.

## The rules

The rules are the owner's provisional launch policy, kept in the repository as `docs/five-minutes-policy.json`. Read it before every request: nine principles in the order they win, five test questions, and a ruling for each kind of request. In short:

- **The test.** Does it add something meaningful for the community? Are facts supported, and opinions marked as opinions? Is its purpose something other than to humiliate or provoke? Does it respect the dignity, privacy and safety of the people in it? Would the answer be the same for a friend, a competitor and a stranger? A "no" to the third or the fourth means no. Any other doubt means the owner decides. Payment never overrides this.
- **Welcome:** birthdays, graduations and weddings (first names only); local businesses and their offers, competitors included, by equal standards; art and music the sender has the rights to; events and sports; local history with facts that can be checked; churches and faith celebrations, without discrimination; lost pets.
- **The owner decides** (open the pull request and say at the top of it what he should look at): memorials and deaths; fundraisers and emergencies; crime and arrests, from verified sources only; complaints about a business and scam warnings; anything involving a child; health or money promises; swearing and slang; out-of-town businesses; a business that is not the sender's own; a link to a site you do not know.
- **Held for now** (tell the owner and open nothing): political and election messages; alcohol, tobacco, cannabis, gambling and weapons promotions. They wait for his policy and a lawyer's answer.
- **Never:** a personal dispute aimed at someone; hate, threats and harassment; explicit adult content; words that pretend to come from the city, the police, a school or NK15068; a made-up emergency; a private person's home address, phone number, email address or licence plate.
- **The kind no,** in the owner's words: "We appreciate your idea, but this version falls outside what NK15068 is here to preserve. You're welcome to revise it and try again."
- **Hard news that helps someone** (a house fire with a fundraiser the family confirms) is not for the billboard. Tell the owner it belongs in the map's Live list.
- **A code** is the owner's own token for a free hour. Never ask for one, check one or write one down in the repository. Whether an hour is free is his business; the row is the same.
