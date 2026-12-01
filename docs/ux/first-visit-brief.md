# First-visit UX brief

Date: 2026-12-01. Scope: what a stranger meets, and what to change.

**Status.** This brief was written first and changed no site file. Its changes were then built as draft pull requests #16 to #22 (listed in section 5). Nothing is merged. Three things in the first version were wrong and are corrected below: how the page dates work, the step counter on the post form, and the size of the crime-sources change.

## 1. Audience (assumptions, not data)

- **A1.** Most visitors are residents of New Kensington, Arnold and Lower Burrell, on a phone, on mobile data.
- **A2.** Most arrive with one errand: a lost or found pet, a phone number, a meeting date, or "is crime going up?".
- **A3.** Many arrive from a Facebook link. Pew found 52% of U.S. adults at least sometimes get news from online forums such as Facebook groups (2024), and a majority get local news from neighbors, family and friends ([Pew](https://www.pewresearch.org/journalism/2024/05/07/sources-of-local-news/), [fact sheet](https://www.pewresearch.org/journalism/fact-sheet/local-news/)).
- **A4.** They have never heard of this site and will give it a few seconds. Nobody has told us otherwise yet; the hallway test (section 6) is how to check.

## 2. A first visit today

Method: local server, Playwright Chromium, 390x844 touch viewport, screenshot at about 0.7 s and at 5.7 s. Files are in `docs/ux/shots/`, about 360 KB. The sandbox blocks CDNs, so the 3D result below is partly an artifact of that.

| Page | What a newcomer sees | Can they tell what it is for? | First obvious action |
|---|---|---|---|
| `/` (forwards to `/live/hub/`) | A near-black screen: "Opening the map... If nothing appears within a minute, your connection or browser may be blocking the 3D library." One link: "Go to the NK15068 guide." | No. The tab title says "New Kensington in 3D (pre-alpha)". | The only link on screen is the escape hatch. |
| `/front/` | Masthead, "Updated Saturday, Oct. 3, 2026", a six-item red nav (Lost pets, Call, Calendar, Crime, Map, More), a lost-pets box, a search box, then "This week in 15068". | Mostly. "New Kensington, Arnold, Lower Burrell" is clear. No sentence says what the site is. | Tap the nav, or use the lost-pets box. |
| `/lost-pets/` | "Lost or found a pet in 15068?", two big buttons ("I lost a pet", "I found a pet"), then tap-to-call numbers. | Yes, immediately. This is the best page of the four. | "I lost a pet", or tap a Call button. |
| `/map/` | A full-screen 2D map of Arnold with a search box and Filter and Layers buttons. It loaded fully offline and drew in under a second. | Partly. No heading is visible, and New Kensington is cut off at the right edge. | Pan, or type in the search box. |

Not design faults:
- **3D never loaded.** The three.js module from cdn.jsdelivr.net failed (`ERR_TUNNEL_CONNECTION_FAILED`). On a real phone it probably loads; this run cannot show what the 3D scene looks like, or how long it takes on mobile data.
- **Pet board.** The board said "No open listings right now" with no GitHub access in the sandbox. Treat that as unverified.

Problems that are in the page:
- **Nothing useful before the map loads.** The live map shows only "Opening the map..." until its 3D library arrives. I could not watch it arrive, so I do not know how long a real phone waits. The point stands for slow connections.
- **Dates (corrected).** `/front/` shows two. "Updated Oct. 3, 2026" in the top bar is the newest data date; it does not depend on the build day, so the live site says the same until the data is refreshed. "As of Saturday, Oct. 3" under "This week" is the build day, and the rows under it are trimmed in the browser to today. Neither is false, but on Dec. 1 "Updated Oct. 3" reads as "untouched for two months". The "(expected)" council dates were also unexplained (fixed in #16).

## 3. The psychology that applies

Each line is: finding, then what it means here. I left out anything I could not verify with a source.

1. **First impressions are fast.** People judged a web page's visual appeal in 50 ms, and those ratings matched ratings from longer viewing (r = .97); the study measured appeal, not usefulness ([Lindgaard et al. 2006](https://tandfonline.com/doi/abs/10.1080/01449290500330448), [Nature coverage](https://www.nature.com/news/2006/060109/full/news060109-13.html)). A dark empty screen with a warning is the first impression here, so the first screen must already look like a finished local guide.
2. **More options mean slower decisions (Hick's law).** Decision time rises with the number of choices ([NN/g](https://www.nngroup.com/videos/hicks-law-long-menus/), [IxDF](https://ixdf.org/literature/article/the-hick-hyman-law-an-argument-against-complexity-in-user-interface-design)). `/front/` shows a nav, a search box, a pets box, dates and numbers at once; the first screen should lead with two or three answers, not everything.
3. **Visible progress helps people finish.** Giving people a head start raised persistence ([Nunes & Drèze 2006](https://econpapers.repec.org/RePEc:oup:jconrs:v:32:y:2006:i:4:p:504-512)); the goal-gradient effect shows people speed up near a goal ([Kivetz et al. 2006](https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal)). I first applied this to the "post a pet" form as a step counter. That was wrong: the form is one short screen and its later steps happen on GitHub, so a counter would be progress nobody measured. What does apply: pre-fill what we can, and never fake progress.
4. **Behavior needs motivation, ability and a prompt together (Fogg).** If a behavior does not happen, one of the three is missing ([Stanford Behavior Design](https://behaviordesign.stanford.edu/resources/fogg-behavior-model)). A resident with a lost dog has high motivation, so the work is ability (fewer taps to a phone number) and the prompt (a clear button on the first screen).
5. **Habit loops have ethical limits.** Eyal's trigger-action-reward-investment loop comes with a "would I use it myself" test; critics doubt that a habit helps the user ([Adobe interview](https://blog.adobe.com/en/publish/2017/03/01/the-morality-of-manipulation-nir-eyal-on-creating-habit-forming-products-that-do-good), [Axbom critique](https://axbom.com/nir-eyal-habit-danger/)). Our only "habit" should be a useful weekly page people choose to return to, with no streaks, no badges and no pushed return.
6. **Local identity travels through people.** Neighbors, friends and Facebook groups are how most people get local news (see A3, [Pew](https://www.pewresearch.org/journalism/2024/05/07/sources-of-local-news/)). The site should be easy to share into a Facebook group (good link preview, a "send this page" button) rather than try to build a feed. I found no source I could verify on "social proof" as such, so I make no claim about it.
7. **Trust comes from design quality, disclosure, current content, and links to the outside web.** Those are Nielsen's four trust factors ([NN/g](https://www.nngroup.com/alertbox/990307.html)), and a way to reach a real person is a transparency signal ([NN/g About Us research](https://www.nngroup.com/articles/about-us-information-on-websites/)). Crime pages need a named source and a date on screen, and the whole site needs a plain "who runs this, how to reach them" line. Stanford's credibility guidelines say the same ([Stanford](https://credibility.stanford.edu/guidelines)).
8. **3D and map-first entry points lose errand-driven people.** Nielsen argued that 3D navigation is often confusing and the flying and zooming controls get in the way of the real task ([NN/g, 1998](https://www.nngroup.com/articles/2d-is-better-than-3d/)). That article is old and about abstract information spaces, but it fits a visitor who wants a phone number, not a model of the town.

## 4. Verdict on the front door

**`/` should not forward straight into the 3D map for a first-time visitor.**

- **Section 2:** the first thing seen is a blank dark screen with a warning, and the only link is the way out. Even if three.js loads, we have not verified how fast it loads on mobile data.
- **Section 3, points 1, 2, 4, 8:** the first impression is a loading message; the visitor with an errand has no obvious answer; and a 3D scene is the heaviest possible first action for someone who wants a number.
- **What is good:** the map is the most distinctive thing built here and the best reason to return and to share.

**Alternative:** make `/` the guide's front page, trimmed to one screen: a one-line statement of what the site is, three big answer buttons (Lost or found a pet, Phone numbers, Is crime going up?), the search box, then "this week". Put the 3D map one tap below as a clearly labeled "Explore the town in 3D" card, with the 2D `/map/` as its fallback. Keep `/?guide` and old anchors working. Do not remove the live map from the site.

## 5. Ranked changes (max 10)

Size: S under a day, M a few days, L a week or more. "Live-map builder" means the change goes to whoever builds `site/live/`, not to this repository.

The pull requests are drafts and form one chain; merge in this order: #16, #17, #18, #19, #20, #21, #22. Each description says what to look at first.

**Release 1**

1. **`/` is a first screen, not a forward.** One line on what the site is, three errand buttons, search, and the map offered below ("this week" stays one tap away on `/front/`). Principles: first impression, Hick's law, Fogg (ability). Files: `scripts/nkpages/pages_front.py`. **M. Built: #18.** It reverses the 2026-11-30 decision to forward to the live map.
2. **Honest dates.** The front page says what "(expected)" means. Principle: trust. Files: `scripts/nkpages/pages_home.py`, `site/assets/css/40-home.css`. **S. Built: #16.** Open, and yours: the top bar's "Updated" date reads as stale between data refreshes.
3. **Three errands on a phone, and who runs this.** The phone bar keeps Lost pets, Call and Crime; Calendar and Map move under More. The front page says "An independent guide to ZIP 15068 · About · Contact". Principles: Hick's law, trust. Files: `scripts/nkpages/shell.py`, `site/assets/css/00-base.css`. **S. Built: #17.** No publisher name shows until `owner_name` in `data/site.json` is set.

**Later**

4. **Share cards that answer, and "Send this page".** The `/crime/` card asks the question and answers it; the `/lost-pets/` card leads with the shelter's number; a small control on pets, numbers and crime opens the share sheet or copies the link. Principle: local identity travels through people. Files: `scripts/nkpages/shell.py`, three page modules, `site/assets/js/00-shell.js`. **S. Built: #20.**
5. **Post form: no step counter** (section 3, point 3). Built instead: the form says up front that the board needs a free GitHub account, and picks the town this phone already chose. Principle: Fogg (ability). Files: `scripts/nkpages/pages_pets.py`, `site/assets/js/30-pets.js`, one line of `/privacy/`. **S. Built: #22.**
6. **Source and date on every crime answer.** Almost every figure already had its agency, year and link; five small gaps are closed. Principle: trust. Files: `scripts/nkpages/pages_crime.py`, `sentences.py`, `pages_towns.py`. **S, not M. Built: #19.**
7. **`/map/` opens on a labeled overview.** All three towns fit the first view; on phones the title is visible and a line says "Tap a place for details." Principle: first impression, ability. Files: `site/assets/js/60-map.js`, `scripts/nkpages/pages_map.py`, `site/assets/css/60-map.css`. **S. Built: #21.** The desktop first view changes too.
8. **Live map: show something within a second, and fall back.** A skeleton instead of the blank "Opening the map..." screen, a visible 2D fallback after a few seconds, and no "pre-alpha" in the public title. **Live-map builder. M. Not built.**
9. **Measure the first screen.** No code: I found no documented way to record a button tap in Cloudflare Web Analytics ([its FAQ](https://developers.cloudflare.com/web-analytics/faq/) allows only its own beacon). Compare page views of `/lost-pets/`, `/numbers/` and `/crime/` with `/` before and after #18. **S. Yours, in the Cloudflare dashboard.**
10. **Run the hallway test and rewrite from what we see.** Section 6. **S. Not done.**

## 6. Hallway test (five people, five tasks)

Recruit five locals who have not seen the site, ideally on their own phones. Hand them the phone on the home page, say nothing about the site, and ask them to think aloud. Write down times and where they hesitate. Do not help for the first 30 seconds of any task.

| # | Task | Watch for | Pass |
|---|---|---|---|
| 1 | "What is this site?" (after 5 seconds, screen turned away) | Do they say "local guide" or similar? | 4 of 5 describe it as a local guide for the three towns |
| 2 | "Your neighbor's dog is loose. Find who to call." | Hunting through the nav, or tapping the map | 5 of 5 reach a call button in under 20 seconds |
| 3 | "When does Arnold council next meet?" | Do they trust the date shown? Do they notice "(expected)"? | 4 of 5 find it in under 30 seconds and say they would trust it |
| 4 | "A friend asked whether crime is going up here. What do you tell them?" | Do they find the source and year? Do they feel it is balanced? | 4 of 5 give an answer and name where it came from |
| 5 | "Find your street on the map." | Do they find the search box? Do they get lost in 3D? | 4 of 5 find their street in under 30 seconds |

Also ask: "Would you send this to a neighbor? Which page?" and "Who runs this?" If fewer than 3 of 5 pass tasks 1 and 2, fix those before Release 1 goes out.
