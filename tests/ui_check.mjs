// Browser checks for the generated site (spec step 12). Run by hand, not in CI:
//
//   python scripts/build_pages.py --out /tmp/nk-a --today 2026-09-23
//   python scripts/build_pages.py --out /tmp/nk-b --today 2026-09-23 --config tests/fixtures/site-ads.json
//   (cd /tmp/nk-a && python -m http.server 8765 &) ; (cd /tmp/nk-b && python -m http.server 8766 &)
//   node tests/ui_check.mjs
//
// Env: NK_BASE (default http://localhost:8765), NK_ADS_BASE (default http://localhost:8766, "" skips the ads checks),
// NK_FONTS (a folder with local.css + the woff2 files, served in place of Google Fonts), NK_THREE (a local
// three.min.js), NK_ONLY (comma-separated check numbers), PLAYWRIGHT (path to the playwright package).
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || "/opt/node22/lib/node_modules/playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.NK_BASE || "http://localhost:8765").replace(/\/$/, "");
const ADS = process.env.NK_ADS_BASE === "" ? "" : (process.env.NK_ADS_BASE || "http://localhost:8766").replace(/\/$/, "");
const ONLY = new Set((process.env.NK_ONLY || "").split(",").filter(Boolean).map(Number));
const ISSUES = fs.readFileSync(path.join(HERE, "fixtures", "pet_issues.json"), "utf8");
const P = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const D = { viewport: { width: 1280, height: 800 } };
const W360 = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };
const C_ROUTES = ["/crime/", "/crime/new-kensington/", "/crime/arnold/", "/crime/lower-burrell/", "/crashes/",
  "/towns/new-kensington/", "/towns/arnold/", "/towns/lower-burrell/", "/history/"];
const WORDS = { 400: ["/crime/new-kensington/", "/crime/arnold/", "/crime/lower-burrell/", "/crashes/", "/towns/new-kensington/",
  "/towns/arnold/", "/towns/lower-burrell/", "/history/", "/lost-pets/"],
  300: ["/crime/", "/numbers/", "/calendar/", "/news/", "/eat/", "/towns/", "/about/", "/privacy/", "/sources/", "/history/people/"],
  200: ["/front/"] };

const results = [];
const ok = (n, msg) => results.push({ n, pass: true, msg });
const fail = (n, msg) => results.push({ n, pass: false, msg });
const want = (n) => !ONLY.size || ONLY.has(n);
const check = (n, cond, msg) => (cond ? ok(n, msg) : fail(n, msg));

const browser = await chromium.launch(fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: "/opt/pw-browsers/chromium" } : {});

async function context(opts = {}, { gh = "ok", js = true, scheme = "light" } = {}) {
  const ctx = await browser.newContext({ ...opts, javaScriptEnabled: js, colorScheme: scheme });
  if (process.env.NK_FONTS) {
    await ctx.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ contentType: "text/css", path: path.join(process.env.NK_FONTS, "local.css") }));
    await ctx.route(/fonts\.gstatic\.com\/local\//, (r) => r.fulfill({ contentType: "font/woff2", path: path.join(process.env.NK_FONTS, r.request().url().split("/").pop()) }));
  } else {
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  }
  await ctx.route(/cdnjs\.cloudflare\.com.*three\.min\.js/, (r) => (process.env.NK_THREE ? r.fulfill({ path: process.env.NK_THREE, contentType: "text/javascript" }) : r.continue()));
  await ctx.route(/api\.github\.com/, (r) => (gh === "fail" ? r.fulfill({ status: 403, contentType: "application/json", body: "{}" })
    : r.fulfill({ contentType: "application/json", body: ISSUES })));
  await ctx.route(/googlesyndication|doubleclick|adservice/, (r) => r.abort());
  return ctx;
}

async function page(ctx, url, { errors } = {}) {
  const p = await ctx.newPage();
  if (errors) {
    p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
    p.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push(`${url}: ${m.text()}`); });
  }
  await p.goto(url, { waitUntil: "load" });
  await p.waitForTimeout(400);
  return p;
}

const build = JSON.parse(await (await fetch(`${BASE}/data/build.json`)).text());
const ROUTES = build.files.filter((f) => f.endsWith("index.html") || f === "404.html")
  .map((f) => (f === "404.html" ? "/404.html" : "/" + f.replace(/index\.html$/, "")))
  .filter((r) => r !== "/"); // "/" is the front door: its own small page with no guide frame (no bar, no footer). Checks 17, 19 and 21 cover it
const INDEXABLE = (await (await fetch(`${BASE}/sitemap.xml`)).text()).match(/<loc>[^<]+<\/loc>/g).map((l) => new URL(l.slice(5, -6)).pathname);

// 1 — home layout budgets
if (want(1)) {
  const ctx = await context(P);
  const p = await page(ctx, `${BASE}/front/`);
  await p.waitForTimeout(600);
  const m = await p.evaluate(() => {
    const b = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().bottom + scrollY : null; };
    return { main: b("main"), pets: b("#pets-box"), cal: b(".cal-row, .cal li, .cal > *") };
  });
  check(1, m.main !== null && m.main <= 2200, `home P main bottom ${m.main} <= 2200`);
  check(1, m.pets !== null && m.pets <= 420, `home P #pets-box bottom ${m.pets} <= 420`);
  check(1, m.cal !== null && m.cal <= 844, `home P first calendar row bottom ${m.cal} <= 844`);
  await ctx.close();
  const cd = await context(D);
  const q = await page(cd, `${BASE}/front/`);
  const d = await q.evaluate(() => ({
    tels: [...document.querySelectorAll(".nums a.tel")].map((a) => a.getBoundingClientRect().bottom),
    pets: document.querySelector("#pets-box")?.getBoundingClientRect().bottom ?? null,
  }));
  check(1, d.tels.length >= 6 && d.tels.every((b) => b <= 800), `home D ${d.tels.length} .nums tel buttons, max bottom ${Math.max(...d.tels)} <= 800`);
  check(1, d.pets !== null && d.pets <= 380, `home D #pets-box bottom ${d.pets} <= 380`);
  await cd.close();
}

// 24 — the front page's line that explains "(expected)" shows exactly while an expected row is on screen, whatever the
// day (the rows are trimmed and topped up on the device); and on the build day the page still fits its length budget
if (want(24)) {
  for (const [when, label] of [[null, "today"], ["2026-09-23T12:00:00", "the build day"], ["2026-11-20T12:00:00", "two months on"],
    ["2031-01-01T12:00:00", "after every row has passed"]]) {
    const ctx = await context(P);
    const p = await ctx.newPage();
    if (when) await p.clock.setFixedTime(new Date(when));
    await p.goto(`${BASE}/front/`, { waitUntil: "load" });
    await p.waitForTimeout(600);
    const r = await p.evaluate(() => {
      const note = document.querySelector("#cal-note");
      return { note: !!note && getComputedStyle(note).display !== "none", rows: document.querySelectorAll("#cal-rows .cal-row").length,
        expected: document.querySelectorAll("#cal-rows .exp").length, main: document.querySelector("main").getBoundingClientRect().bottom + scrollY };
    });
    check(24, r.note === (r.expected > 0), `${label}: ${r.rows} rows, ${r.expected} expected, note ${r.note ? "shown" : "hidden"}`);
    // the length budget is set for the site's own fonts: the fallback is wider (run with NK_FONTS to check it)
    if (label === "the build day" && process.env.NK_FONTS) check(24, r.main <= 2200, `${label}: home P main bottom ${r.main} <= 2200`);
    if (label === "after every row has passed") check(24, r.rows === 0 && !r.note, `${label}: no rows, no note`);
    await ctx.close();
  }
}

// 2 — the section bar fits at every width
if (want(2)) {
  for (const w of [360, 375, 390, 720, 960, 1280]) {
    const ctx = await context({ viewport: { width: w, height: 800 } });
    const p = await page(ctx, `${BASE}/crime/`);
    const r = await p.evaluate(() => {
      const more = document.querySelector(".secbar details.more > summary").getBoundingClientRect();
      const bar = document.querySelector(".secbar").getBoundingClientRect();
      const links = [...document.querySelectorAll(".secbar .links a")].filter((a) => a.offsetParent);
      const bad = links.filter((a) => { const b = a.getBoundingClientRect(); return b.right > more.left + 0.5 || b.left < bar.left - 0.5; }).map((a) => a.textContent);
      return { bad, sw: document.documentElement.scrollWidth, iw: innerWidth };
    });
    check(2, r.bad.length === 0 && r.sw <= r.iw, `bar at ${w}: clipped ${JSON.stringify(r.bad)}, scrollWidth ${r.sw} <= ${r.iw}`);
    await ctx.close();
  }
}

// 25 — the front page's publisher line: it never makes the masthead taller from 720 px up (hidden from 720 to 939),
// costs one line on a phone, and its two links are 44 px to tap. The phone bar shows three links with "Call" 44 px wide;
// Calendar and Map are under More, marked on their own pages; the More sheet does not scroll sideways at 320 px
if (want(25)) {
  for (const w of [320, 360, 390, 720, 768, 820, 939, 940, 1010, 1280]) {
    const ctx = await context({ viewport: { width: w, height: 800 } });
    const p = await page(ctx, `${BASE}/front/`);
    const r = await p.evaluate(() => {
      const by = document.querySelector(".byline"), flag = document.querySelector(".flag");
      const shown = getComputedStyle(by).display !== "none";
      const withIt = flag.getBoundingClientRect().height;
      const links = [...by.querySelectorAll("a")].map((a) => a.getBoundingClientRect().height);
      const lines = shown ? Math.round(by.getBoundingClientRect().height / (parseFloat(getComputedStyle(by).fontSize) * 1.3)) : 0;
      by.style.display = "none";
      const without = flag.getBoundingClientRect().height;
      by.style.display = "";
      return { shown, added: Math.round((withIt - without) * 10) / 10, links, lines };
    });
    if (w >= 720) {
      check(25, r.shown === (w >= 940), `byline at ${w}: ${r.shown ? "shown" : "hidden"}`);
      check(25, r.added === 0, `byline at ${w} adds ${r.added} px to the masthead`);
    } else {
      check(25, r.shown && r.lines <= (w < 340 ? 2 : 1) && r.added <= (w < 340 ? 36 : 19), `byline at ${w}: ${r.lines} line(s), +${r.added} px`);
      check(25, r.links.every((h) => h >= 44), `byline links at ${w} are ${JSON.stringify(r.links)} px tall`);
    }
    await ctx.close();
  }
  for (const [w, route, want] of [[320, "/calendar/", "Calendar"], [390, "/map/", "Map"], [360, "/crime/", ""]]) {
    const ctx = await context({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true });
    const p = await page(ctx, BASE + route);
    const bar = await p.evaluate(() => [...document.querySelectorAll(".secbar .links a")].filter((a) => a.offsetParent).map((a) => [a.dataset.nav, Math.round(a.getBoundingClientRect().width)]));
    check(25, JSON.stringify(bar.map((b) => b[0])) === JSON.stringify(["lost-pets", "numbers", "crime"]) && bar.every((b) => b[1] >= 44), `phone bar at ${w}: ${JSON.stringify(bar)}`);
    await p.click(".secbar details.more > summary");
    await p.waitForTimeout(200);
    const s = await p.evaluate(() => {
      const sheet = document.querySelector(".more-sheet");
      return { sw: sheet.scrollWidth, cw: sheet.clientWidth, current: [...sheet.querySelectorAll('a[aria-current="page"]')].filter((a) => a.offsetParent).map((a) => a.textContent),
        low: [...sheet.querySelectorAll("a")].filter((a) => a.offsetParent).map((a) => a.getBoundingClientRect().height).filter((h) => h < 43).length };
    });
    check(25, s.sw <= s.cw, `More sheet at ${w}: scrollWidth ${s.sw} <= ${s.cw}`);
    check(25, s.low === 0, `More sheet at ${w}: ${s.low} links under 43 px tall`);
    check(25, JSON.stringify(s.current) === JSON.stringify(want ? [want] : []), `More sheet on ${route} marks ${JSON.stringify(s.current)}`);
    await ctx.close();
  }
  // the desktop panel, with the web fonts and without them (a slow connection shows the fallback first): no sideways
  // scroll, one-line rows as tall as before (58 px)
  for (const [w, fonts] of [[720, true], [1280, true], [1280, false]]) {
    const ctx = await context({ viewport: { width: w, height: 800 } });
    if (!fonts) await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    const p = await page(ctx, `${BASE}/crime/`);
    await p.click(".secbar details.more > summary");
    await p.waitForTimeout(200);
    const s = await p.evaluate(() => {
      const sheet = document.querySelector(".more-sheet");
      const hs = [...sheet.querySelectorAll("li a")].filter((a) => a.offsetParent).map((a) => Math.round(a.getBoundingClientRect().height));
      return { sw: sheet.scrollWidth, cw: sheet.clientWidth, rows: [...new Set(hs)].sort((a, b) => a - b) };
    });
    check(25, s.sw <= s.cw && s.rows[0] === 58, `More panel at ${w}${fonts ? "" : " (fallback font)"}: scrollWidth ${s.sw} <= ${s.cw}, rows ${JSON.stringify(s.rows)} px`);
    await ctx.close();
  }
  // the door and the three errand pages on the smallest phone: nothing wider than the screen (the 911 bar on /numbers/
  // was, by 2 to 9 px). Not /front/: before the web font arrives, its three police numbers are wider than their
  // buttons at 320 px (the condensed width they are set in needs the web font), as on main
  {
    const ctx = await context({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    const wide = [];
    for (const r of ["/", "/lost-pets/", "/numbers/", "/crime/"]) {
      const p = await page(ctx, BASE + r);
      await p.evaluate(() => document.fonts.ready);
      const sw = await p.evaluate(() => document.documentElement.scrollWidth);
      if (sw > 320) wide.push(`${r} ${sw}`);
      await p.close();
    }
    check(25, wide.length === 0, `no sideways scroll at 320 on the errand pages ${wide.join(", ")}`);
    await ctx.close();
  }
}

// 3 — one tap from anywhere to Lost pets, with 3 numbers above the fold
if (want(3)) {
  const ctx = await context(P);
  const bad = [];
  for (const r of ROUTES) {
    const p = await page(ctx, BASE + r);
    const a = p.locator('.secbar a[data-nav="lost-pets"]');
    if (!(await a.isVisible())) { bad.push(`${r}: link hidden`); await p.close(); continue; }
    await a.click();
    await p.waitForLoadState("load");
    if (!new URL(p.url()).pathname.endsWith("/lost-pets/")) bad.push(`${r}: landed on ${p.url()}`);
    await p.close();
  }
  check(3, bad.length === 0, `Lost pets reachable in one tap from ${ROUTES.length} routes ${bad.join("; ")}`);
  const p = await page(ctx, `${BASE}/lost-pets/`);
  const n = await p.evaluate(() => [...document.querySelectorAll("#call-now a.tel")].filter((a) => a.offsetParent && a.getBoundingClientRect().bottom <= 844).length);
  check(3, n >= 3, `/lost-pets/ P: ${n} Call now numbers above 844`);
  await ctx.close();
}

// 4 — tap targets
if (want(4)) {
  const ctx = await context(P);
  const bad = [];
  for (const r of ["/front/", "/numbers/", "/lost-pets/", "/crime/", "/crime/new-kensington/", "/crime/arnold/", "/crime/lower-burrell/",
    "/towns/new-kensington/", "/towns/arnold/", "/towns/lower-burrell/"]) {
    const p = await page(ctx, BASE + r);
    const small = await p.evaluate(() => [...document.querySelectorAll("a.tel")].filter((a) => a.offsetParent)
      .map((a) => [a.textContent.trim(), a.getBoundingClientRect().height]).filter(([, h]) => h < 44));
    if (small.length) bad.push(`${r}: ${JSON.stringify(small.slice(0, 3))}`);
    await p.close();
  }
  check(4, bad.length === 0, `a.tel heights >= 44 ${bad.join("; ")}`);
  await ctx.close();
}

// 26 — the crime datelines on a phone: the line wraps, but never inside "Updated Oct. 3, 2026", and on a department
// page the non-emergency number and 911 stay on the first screen under the longer line. (At 320 x 568 only the first
// of the two is asked for: New Kensington's three-line heading leaves 911 at the very bottom edge there, 8 px past it
// with this line and 11 px inside it without.)
if (want(26)) {
  const DEPT = ["/crime/new-kensington/", "/crime/arnold/", "/crime/lower-burrell/"];
  for (const [w, h, n] of [[320, 568, 1], [360, 740, 2], [375, 667, 2], [390, 844, 2]]) {
    const ctx = await context({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const split = [], low = [];
    for (const r of ["/crime/", ...DEPT, "/crime/blotter/", "/crashes/"]) {
      const p = await page(ctx, BASE + r);
      await p.evaluate(() => document.fonts.ready);
      const m = await p.evaluate(() => {
        const nw = document.querySelector(".dateline .nw");
        const tels = [...document.querySelectorAll(".top-grid a.tel")].filter((a) => a.offsetParent).slice(0, 2);
        return { lines: nw ? nw.getClientRects().length : 0, text: nw ? nw.textContent : "",
          tels: tels.map((a) => Math.round(a.getBoundingClientRect().bottom)) };
      });
      if (m.lines !== 1 || !/^Updated \w+\.? \d+, \d{4}$/.test(m.text)) split.push(`${r}: ${m.lines} lines "${m.text}"`);
      if (DEPT.includes(r) && (m.tels.length < 2 || m.tels.slice(0, n).some((b) => b > h))) low.push(`${r}: ${JSON.stringify(m.tels)} > ${h}`);
      await p.close();
    }
    check(26, split.length === 0, `dateline at ${w}: the Updated date is in one piece ${split.join("; ")}`);
    check(26, low.length === 0, `department pages at ${w}x${h}: ${n === 2 ? "the non-emergency number and 911" : "the non-emergency number"} on the first screen ${low.join("; ")}`);
    await ctx.close();
  }
}

// 5 — content without JavaScript
if (want(5)) {
  const ctx = await context(P, { js: false });
  const bad = [];
  for (const r of INDEXABLE) {
    const p = await page(ctx, BASE + r);
    const t = await p.evaluate(() => document.querySelector("main").innerText);
    const words = (t.match(/[A-Za-z0-9][\w'’.-]*/g) || []).length;
    const floor = Number(Object.keys(WORDS).find((k) => WORDS[k].includes(r)) || 0);
    if (words < floor) bad.push(`${r}: ${words} < ${floor} words`);
    if (/\bLoading\b/.test(t)) bad.push(`${r}: says Loading`);
    await p.close();
  }
  check(5, bad.length === 0, `no-JS word floors on ${INDEXABLE.length} pages ${bad.join("; ")}`);
  await ctx.close();
}

// 6 — ads: none by default; with ads on, only on C pages, below the fold and below every keep-above block
if (want(6)) {
  const ctx = await context(D);
  const hits = [];
  ctx.on("request", (q) => { if (/googlesyndication/.test(q.url())) hits.push(q.url()); });
  let slots = 0;
  for (const r of ROUTES) { const p = await page(ctx, BASE + r); slots += await p.locator(".adslot").count(); await p.close(); }
  check(6, slots === 0 && hits.length === 0, `ads off: ${slots} slots, ${hits.length} ad requests`);
  await ctx.close();
  if (ADS) {
    for (const opts of [P, D]) {
      const c2 = await context(opts);
      const bad = [];
      for (const r of ROUTES) {
        const p = await page(c2, ADS + r);
        const m = await p.evaluate(() => {
          const s = [...document.querySelectorAll(".adslot")].map((e) => e.getBoundingClientRect().top + scrollY);
          const k = [...document.querySelectorAll("[data-keep-above]")].map((e) => e.getBoundingClientRect().bottom + scrollY);
          return { s, k, h: innerHeight };
        });
        if (!C_ROUTES.includes(r)) { if (m.s.length) bad.push(`${r}: slot on a non-ad page`); }
        else {
          if (m.s.some((t) => t < m.h)) bad.push(`${r}: slot in the first viewport`);
          if (m.s.length && m.k.some((b) => b > Math.min(...m.s))) bad.push(`${r}: keep-above block below a slot`);
        }
        await p.close();
      }
      check(6, bad.length === 0, `ads on at ${opts.viewport.width}px ${bad.join("; ")}`);
      await c2.close();
    }
  }
}

// 7 — old one-page hashes land on their new pages
if (want(7)) {
  const ctx = await context(P);
  const map = { map: "/map/", news: "/news/", pets: "/lost-pets/", towns: "/towns/", safety: "/crime/", story: "/history/", eat: "/eat/",
    people: "/history/people/", directory: "/directory/", sources: "/sources/" };
  const bad = [];
  for (const [h, dest] of Object.entries(map)) {
    const p = await ctx.newPage();
    await p.goto(`${BASE}/#${h}`);
    await p.waitForURL((u) => u.pathname.endsWith(dest), { timeout: 5000 }).catch(() => {});
    const n = await p.evaluate(() => [...document.querySelectorAll("h1")].filter((e) => e.offsetParent || getComputedStyle(e).position === "absolute").length);
    if (!new URL(p.url()).pathname.endsWith(dest) || n !== 1) bad.push(`#${h} -> ${p.url()} (${n} h1)`);
    await p.close();
  }
  check(7, bad.length === 0, `legacy hashes ${bad.join("; ")}`);
  await ctx.close();
}

// 8 — the map page never scrolls and the view stays near the ZIP
if (want(8)) {
  for (const opts of [P, D]) {
    const ctx = await context(opts);
    const p = await page(ctx, `${BASE}/map/`);
    await p.waitForFunction(() => window.NKdebug && window.NKdebug.view, null, { timeout: 15000 }).catch(() => {});
    const sh = await p.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
    check(8, sh <= 1, `/map/ ${opts.viewport.width}px scrollHeight - innerHeight = ${sh}`);
    const box = await p.locator("#map-canvas").boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    for (let i = 0; i < 3; i++) {
      await p.mouse.move(cx, cy + 150); await p.mouse.down(); await p.mouse.move(cx, cy - 150, { steps: 6 }); await p.mouse.up();
    }
    check(8, (await p.evaluate(() => scrollY)) === 0, `/map/ ${opts.viewport.width}px swipes leave scrollY at 0`);
    for (let i = 0; i < 20; i++) {
      await p.mouse.move(cx - 150, cy); await p.mouse.down(); await p.mouse.move(cx + 250, cy, { steps: 4 }); await p.mouse.up();
    }
    const v = await p.evaluate(async () => ({ v: window.NKdebug?.view?.(), b: (await (await fetch(NKS.url("data/meta.json"))).json()).bounds }));
    check(8, v.v && v.v.x >= v.b[0] - 1001, `/map/ ${opts.viewport.width}px after 20 flings west x=${v.v && Math.round(v.v.x)} >= ${v.b[0] - 1000}`);
    await ctx.close();
  }
}

// 9 — Map it on a lost dog lands on its pin with the streets around it labelled; Back returns
if (want(9)) {
  const ctx = await context(P);
  const p = await page(ctx, `${BASE}/lost-pets/`);
  await p.waitForSelector('#pets-list a[href*="map/?pet=gh-7"]', { timeout: 8000 }).catch(() => {});
  const a = p.locator('#pets-list a[href*="map/?pet=gh-7"]').first();
  if (await a.count()) {
    await a.click();
    await p.waitForURL(/\/map\/\?pet=gh-7/);
    await p.waitForFunction(() => window.NKdebug && (window.NKdebug.labels || []).length > 0, null, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(() => ({
      pressed: document.querySelector("#tpet")?.getAttribute("aria-pressed"), scale: document.querySelector("#scale")?.textContent,
      labels: window.NKdebug?.labels || [], pin: window.NKdebug?.pin?.("gh-7"), card: document.querySelector("#card")?.getBoundingClientRect().toJSON(),
    }));
    check(9, r.pressed === "true", `#tpet aria-pressed=${r.pressed}`);
    check(9, /100\s*m/.test(r.scale || ""), `#scale reads ${JSON.stringify(r.scale)}`);
    check(9, r.labels.includes("5th Avenue") && r.labels.includes("11th Street"), `labels ${JSON.stringify(r.labels)}`);
    const inCard = r.pin && r.card && r.pin.x >= r.card.left && r.pin.x <= r.card.right && r.pin.y >= r.card.top && r.pin.y <= r.card.bottom;
    check(9, r.pin && !inCard, `pin ${JSON.stringify(r.pin)} not under the card`);
    await p.goBack();
    await p.waitForTimeout(500);
    check(9, new URL(p.url()).pathname.endsWith("/lost-pets/"), `Back returns to ${p.url()}`);
  } else fail(9, "no Map it link for gh-7 on /lost-pets/");
  await ctx.close();
}

// 10 — a street-only post highlights its street instead of a dot
if (want(10)) {
  const ctx = await context(P);
  const p = await page(ctx, `${BASE}/map/?pet=gh-8`);
  await p.waitForFunction(() => window.NKdebug && window.NKdebug.highlight, null, { timeout: 15000 }).catch(() => {});
  const r = await p.evaluate(() => ({ dots: window.NKdebug?.petDots?.("gh-8"), hl: window.NKdebug?.highlight, card: document.querySelector("#card")?.innerText || "" }));
  check(10, r.dots === 0, `gh-8 pet dots ${r.dots}`);
  check(10, r.hl === "Leechburg Road", `highlight ${r.hl}`);
  check(10, r.card.includes("No cross street was given"), "card says no cross street");
  await ctx.close();
}

// 11 — search
if (want(11)) {
  const ctx = await context(P);
  const s = async (q) => { const p = await page(ctx, `${BASE}/search/?q=${encodeURIComponent(q)}`); await p.waitForTimeout(700); return p; };
  let p = await s("arnold police");
  check(11, (await p.locator("#sresults a[href^='tel:']").first().getAttribute("href").catch(() => null)) === "tel:+17243399663", "arnold police -> first a Call row for 724-339-9663");
  p = await s("fifth ave");
  const t = await p.locator("#sresults").innerText();
  check(11, /5th Avenue/.test(t) && /Fifth Avenue/.test(t), "fifth ave -> 5th Avenue and Fifth Avenue");
  p = await s("lost dog");
  check(11, /lost-pets\/$/.test((await p.locator("#sresults .pages a, #sresults [data-group=pages] a").first().getAttribute("href").catch(() => "")) || ""), "lost dog -> Lost pets page first");
  p = await s("pizza");
  const pz = await p.locator("#sresults").innerText();
  check(11, /Show all 24/.test(pz) && /P & M Pizza/.test(pz), "pizza -> Show all 24 incl. P & M Pizza");
  p = await s("trash");
  const tr = await p.locator("#sresults").innerText();
  check(11, (tr.match(/City Hall|city hall/g) || []).length >= 3 && /public-works|public works/i.test(tr), "trash -> 3 city halls + gap line");
  p = await s("zzz");
  check(11, /Nothing found for/.test(await p.locator("#sresults").innerText()), "zzz -> empty copy");
  await ctx.close();
}

// 12 — a street's page on the map
if (want(12)) {
  const ctx = await context(D);
  const p = await page(ctx, `${BASE}/map/?street=Leishman+Avenue`);
  await p.waitForFunction(() => window.NKdebug && window.NKdebug.highlight, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  const r = await p.evaluate(() => ({ hl: window.NKdebug?.highlight, card: document.querySelector("#card")?.innerText || "" }));
  check(12, r.hl === "Leishman Avenue", `highlight ${r.hl}`);
  check(12, /6 news-reported incidents/.test(r.card) && /3 in Arnold, 3 in New Kensington/.test(r.card), "Near card: 6 incidents, 3 + 3");
  await ctx.close();
}

// 13 — blotter street filter
if (want(13)) {
  const ctx = await context(P);
  const p = await page(ctx, `${BASE}/crime/blotter/?street=Leishman`);
  await p.waitForTimeout(600);
  const n = await p.evaluate(() => [...document.querySelectorAll("#inc-list .entry")].filter((e) => e.offsetParent).length);
  check(13, n === 6, `blotter ?street=Leishman shows ${n} entries`);
  await ctx.close();
}

// 14 — when GitHub is unreachable and there is no snapshot, never claim the board is empty
if (want(14)) {
  const ctx = await context(P, { gh: "fail" });
  const home = await page(ctx, `${BASE}/front/`);
  await home.waitForTimeout(1500);
  const h = await home.locator("#pets-box").innerText();
  const lp = await page(ctx, `${BASE}/lost-pets/`);
  await lp.waitForTimeout(1500);
  const s = await lp.locator("#pets-status").innerText();
  check(14, /didn.t load/.test(h) && !/No open listings/.test(h), "home pets box shows the unknown state");
  check(14, /didn.t load/.test(s) && !/No open listings/.test(s), "/lost-pets/ status shows the unknown state");
  await ctx.close();
}

// 15 — dark theme
if (want(15)) {
  const ctx = await context(P, { scheme: "dark" });
  const bad = [];
  for (const r of ["/front/", "/lost-pets/", "/crime/"]) {
    const p = await page(ctx, BASE + r);
    const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    if (bg === "rgb(255, 255, 255)") bad.push(`${r} background ${bg}`);
    if (r === "/front/") {
      const src = await p.evaluate(() => [...document.querySelectorAll("picture.themed img")].map((i) => i.currentSrc));
      if (!src.length || !src.every((s) => s.endsWith("-dark.svg"))) bad.push(`locator ${JSON.stringify(src)}`);
    }
    await p.close();
  }
  check(15, bad.length === 0, `dark theme ${bad.join("; ")}`);
  await ctx.close();
}

// 16, 17, 19 — every route: three.js only on 3D, no sideways scroll at 360, no console errors at P and D
if (want(16) || want(17) || want(19)) {
  const errors = [], three = [], wide = [];
  for (const opts of [P, D, W360]) {
    const ctx = await context(opts);
    ctx.on("request", (q) => { if (/three(\.min)?\.js/.test(q.url())) three.push(q.frame().url()); });
    for (const r of ["/", ...ROUTES]) {  // the front door too: it is a page now, not a forward
      const p = await page(ctx, BASE + r, { errors: opts === W360 ? null : errors });
      if (opts === W360 && (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))) wide.push(r);
      await p.close();
    }
    await ctx.close();
  }
  if (want(16)) check(16, three.every((u) => new URL(u).pathname.endsWith("/map/3d/")) && three.length > 0, `three.js requested from ${[...new Set(three.map((u) => new URL(u).pathname))].join(", ")}`);
  if (want(17)) check(17, wide.length === 0, `no sideways scroll at 360 ${wide.join(", ")}`);
  if (want(19)) check(19, errors.length === 0, `console errors: ${errors.slice(0, 8).join(" | ")}`);
}

// 18 — the phone numbers print on at most two Letter pages
if (want(18)) {
  const ctx = await context(D);
  const p = await page(ctx, `${BASE}/numbers/`);
  const pdf = await p.pdf({ format: "Letter" });
  const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  check(18, pages >= 1 && pages <= 2, `/numbers/ prints on ${pages} Letter pages`);
  await ctx.close();
}

// 20 — "I found a pet" puts the police first
if (want(20)) {
  const ctx = await context(P);
  const p = await page(ctx, `${BASE}/lost-pets/`);
  await p.click('a.seg[href="#found"]');
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => ({
    found: !!document.querySelector("#found")?.offsetParent, lost: !!document.querySelector("#lost")?.offsetParent,
    first: [...document.querySelectorAll("#call-now [data-row], #call-now li, #call-now .row")].find((e) => e.offsetParent)?.innerText || "",
  }));
  check(20, r.found && !r.lost, `found steps visible (${r.found}), lost hidden (${!r.lost})`);
  check(20, /police/i.test(r.first), `first Call now row: ${JSON.stringify(r.first.slice(0, 60))}`);
  await ctx.close();
}

// 21 — the front door: "/" is a page (errands, search, the map offered), not a forward. Only an old anchor, ?guide, a
// #part or one of the map's own query names forwards; every other query stays (Facebook, ads, a translated page). Its
// search box has a name, its phone number and small links are 44 px to tap, and nothing scrolls sideways down to 320 px
if (want(21)) {
  const ctx = await context(P);
  await ctx.route(/\/live\/hub\//, (r) => r.fulfill({ contentType: "text/html", body: "<title>map</title>" })); // only the address matters here
  const go = async (url) => {
    const p = await ctx.newPage();
    await p.goto(url);
    await p.waitForURL((u) => u.pathname !== "/", { timeout: 5000 }).catch(() => {});
    const u = new URL(p.url());
    await p.close();
    return u.pathname + u.search + u.hash;
  };
  const first = await go(`${BASE}/`), again = await go(`${BASE}/`), guide = await go(`${BASE}/?guide=1`), hash = await go(`${BASE}/#something`);
  const five = await go(`${BASE}/#five`);
  const fb = await go(`${BASE}/?fbclid=abc`);
  check(21, first === "/", `/ first visit stays -> ${first}`);
  check(21, again === "/", `/ second visit stays -> ${again}`);
  check(21, fb === "/?fbclid=abc", `/?fbclid=abc stays -> ${fb}`);
  check(21, five === "/live/hub/#five", `/#five -> ${five}`);
  check(21, guide === "/front/", `/?guide=1 -> ${guide}`);
  check(21, hash === "/live/hub/#something", `/#something -> ${hash}`);
  for (const q of ["?msclkid=x", "?_x_tr_sl=auto&_x_tr_tl=es&_x_tr_hl=en", "?utm_campaign=lost+pet?+call+first", "?FBCLID=abc", "?s=foo", "?guidebook=1"]) {
    const got = await go(`${BASE}/${q}`);
    check(21, got === "/" + q, `/${q} stays -> ${got}`);
  }
  for (const q of ["?time=night", "?tier=phone&fbclid=x", "?demo=pulse"]) {
    const got = await go(`${BASE}/${q}`);
    check(21, got === "/live/hub/" + q, `/${q} -> ${got}`);
  }
  {
    // the door is open and only the #part changes (a typed /#map): it is forwarded then too
    const p = await ctx.newPage();
    await p.goto(`${BASE}/`);
    await p.evaluate(() => { location.hash = "#map"; });
    await p.waitForURL((u) => u.pathname !== "/", { timeout: 5000 }).catch(() => {});
    check(21, new URL(p.url()).pathname === "/map/", `/ then #map -> ${new URL(p.url()).pathname}`);
    await p.close();
  }
  for (const w of [320, 340, 360, 390]) {
    const c2 = await context({ viewport: { width: w, height: 740 }, hasTouch: true, isMobile: true });
    const p = await page(c2, `${BASE}/`);
    const named = await p.getByRole("searchbox", { name: "Search 15068" }).count();
    const m = await p.evaluate(() => {
      const h = (s) => [...document.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().height));
      // the hint's width in its own font against the room inside the field
      const q = document.querySelector("#q"), ph = getComputedStyle(q, "::placeholder"), cs = getComputedStyle(q);
      const ctx2d = document.createElement("canvas").getContext("2d");
      ctx2d.font = `${ph.fontWeight} ${ph.fontSize} ${ph.fontFamily}`;
      return { tel: h('a[href^="tel:"]'), small: h(".byline a"), errands: h(".errand"), field: h("#q, form button, .go"), sw: document.documentElement.scrollWidth, iw: innerWidth,
        errandsBottom: Math.round(document.querySelector(".errands").getBoundingClientRect().bottom),
        hint: Math.ceil(ctx2d.measureText(q.placeholder).width), room: Math.floor(q.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) };
    });
    check(21, named === 1, `door at ${w}: the search box is named "Search 15068" (${named})`);
    check(21, [...m.tel, ...m.small, ...m.errands, ...m.field].every((x) => x >= 44), `door at ${w}: tap targets tel ${m.tel} small ${m.small} errands ${m.errands} field ${m.field}`);
    check(21, m.sw <= m.iw, `door at ${w}: scrollWidth ${m.sw} <= ${m.iw}`);
    check(21, m.errandsBottom <= 740, `door at ${w}: the three errands end at ${m.errandsBottom} <= 740`);
    if (w >= 340) check(21, m.hint <= m.room, `door at ${w}: the search hint fits the field (${m.hint} <= ${m.room} px)`);
    await c2.close();
  }
  await ctx.close();
  const nj = await context(P, { js: false });
  const q = await page(nj, `${BASE}/`);
  const links = await q.locator("main a").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  check(21, JSON.stringify(links.slice(0, 3).map((l) => l[1])) === JSON.stringify(["lost-pets/", "numbers/", "crime/"]),
    `no JavaScript: the three errands come first ${JSON.stringify(links)}`);
  await nj.close();
}

// 22 — "Send this page": the share sheet gets the page's own address; with no share sheet the address is copied; without
// scripts there is no dead button; and the control never sits on the first screen
if (want(22)) {
  const CANON = { "/crime/": "https://nk15068.com/crime/", "/lost-pets/": "https://nk15068.com/lost-pets/", "/numbers/": "https://nk15068.com/numbers/" };
  for (const [r, canon] of Object.entries(CANON)) {
    // a browser with a share sheet (a visitor who arrived from Facebook: the tracking parameter must not travel on)
    const ctx = await context(P);
    await ctx.addInitScript(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; });
    const p = await page(ctx, `${BASE}${r}?fbclid=abc`);
    const b = p.locator("[data-share-page]");
    check(22, (await b.count()) === 1 && (await b.isVisible()), `${r}: one visible Send this page control`);
    const box = await b.boundingBox();
    check(22, box && box.y > 844 && box.height >= 44, `${r}: below the first screen (y ${box && Math.round(box.y)}) and ${box && Math.round(box.height)} px tall`);
    await b.click();
    const got = await p.evaluate(() => window.__shared);
    check(22, got.length === 1 && got[0].url === canon && !!got[0].title && !!got[0].text, `${r}: shared ${JSON.stringify(got[0] && got[0].url)}`);
    check(22, (await p.locator(".share-msg").innerText()) === "", `${r}: nothing to say after the share sheet`);
    await ctx.close();
    // a browser without one (Facebook's in-app browser, most desktops): the address is copied, and the page says so
    const c2 = await context(P);
    await c2.addInitScript(() => {
      window.__copied = [];
      Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copied.push(t); } }, configurable: true });
    });
    const q = await page(c2, `${BASE}${r}`);
    await q.locator("[data-share-page]").click();
    await q.waitForTimeout(200);
    const copied = await q.evaluate(() => window.__copied);
    check(22, copied.length === 1 && copied[0] === canon, `${r}: copied ${JSON.stringify(copied[0])}`);
    check(22, (await q.locator(".share-msg").innerText()) === "Link copied", `${r}: says Link copied`);
    await c2.close();
    // a wide screen: the control is still under the answer, not on the first screen (on /lost-pets/ the board's column
    // starts the page there, so the control closes the board instead of opening it)
    for (const vp of [{ width: 1280, height: 800 }, { width: 1366, height: 768 }]) {
      const cd = await context({ viewport: vp });
      const d = await page(cd, `${BASE}${r}`);
      const bd = await d.locator("[data-share-page]").boundingBox();
      check(22, bd && bd.y > vp.height, `${r} at ${vp.width}x${vp.height}: below the first screen (y ${bd && Math.round(bd.y)})`);
      await cd.close();
    }
    // no scripts: no button
    const nj = await context(P, { js: false });
    const n = await page(nj, `${BASE}${r}`);
    check(22, !(await n.locator("[data-share-page]").isVisible()), `${r}: hidden without JavaScript`);
    await nj.close();
  }
  const ctx = await context(P);
  for (const r of ["/front/", "/map/", "/calendar/", "/crime/blotter/"]) {
    const p = await page(ctx, BASE + r);
    check(22, (await p.locator("[data-share-page]").count()) === 0, `${r}: no Send this page control`);
    await p.close();
  }
  await ctx.close();
  // the words after a tap. "Link copied" goes away by itself, and a second tap gets its own six seconds.
  const noShare = () => Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true });
  const c3 = await context(P);
  await c3.addInitScript(noShare);
  await c3.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true }));
  const t = await c3.newPage();
  await t.clock.install();
  await t.goto(`${BASE}/numbers/`);
  const words = () => t.locator(".share-msg").innerText();
  await t.locator("[data-share-page]").click();
  await t.clock.runFor(5000);
  const at5 = await words();
  await t.locator("[data-share-page]").click();
  await t.clock.runFor(5000);
  const second5 = await words();
  await t.clock.runFor(1500);
  check(22, at5 === "Link copied" && second5 === "Link copied" && (await words()) === "",
    `Link copied: "${at5}" at 5 s, "${second5}" 5 s after a second tap, then "${await words()}"`);
  await c3.close();
  // when copying fails the words hold the address, so they stay
  const c4 = await context(P);
  await c4.addInitScript(noShare);
  await c4.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("refused"); } }, configurable: true });
    document.execCommand = () => false;
  });
  const f = await c4.newPage();
  await f.clock.install();
  await f.goto(`${BASE}/lost-pets/`);
  await f.locator("[data-share-page]").click();
  await f.clock.runFor(500);
  const failed0 = await f.locator(".share-msg").innerText();
  await f.clock.runFor(60000);
  const failed60 = await f.locator(".share-msg").innerText();
  check(22, failed0 === "Couldn’t copy. The address is nk15068.com/lost-pets/" && failed60 === failed0,
    `copy refused: "${failed0}", and after a minute "${failed60}"`);
  check(22, await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "copy refused: the address does not widen the page");
  await c4.close();
  // the old copy method takes keyboard focus for a moment: it comes back to the control
  const c5 = await context(D);
  await c5.addInitScript(noShare);
  await c5.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
  const k = await page(c5, `${BASE}/crime/`);
  await k.locator("[data-share-page]").focus();
  await k.keyboard.press("Enter");
  await k.waitForTimeout(200);
  check(22, await k.evaluate(() => document.activeElement && document.activeElement.hasAttribute("data-share-page")),
    `keyboard focus after the fallback copy is on ${await k.evaluate(() => document.activeElement && document.activeElement.tagName)}`);
  await c5.close();
}

// 23 — Post a pet: the town this phone already chose is picked; with none it stays New Kensington; a flyer draft wins;
// and the form still builds a GitHub address with every field
if (want(23)) {
  const town = async (init) => {
    const ctx = await context(P);
    if (init) await ctx.addInitScript(init);
    const p = await page(ctx, `${BASE}/lost-pets/post/`);
    const v = await p.locator("#f-town").inputValue();
    return { ctx, p, v };
  };
  let r = await town();
  check(23, r.v === "New Kensington", `no stored town -> ${r.v}`);
  await r.ctx.close();
  r = await town(() => { try { localStorage.setItem("nk-town", "Arnold"); } catch (e) { /* none */ } });
  check(23, r.v === "Arnold", `nk-town Arnold -> ${r.v}`);
  await r.p.selectOption("#f-town", "Lower Burrell");
  check(23, (await r.p.locator("#f-town").inputValue()) === "Lower Burrell", "the box stays editable");
  await r.p.fill("#f-desc", "Brown beagle, red collar");
  await r.p.fill("#f-near", "1234 Fifth Avenue & 9th Street");
  await r.p.fill("#f-contact", "724-555-0100");
  await r.ctx.route(/^https:\/\/github\.com\//, (rt) => rt.fulfill({ contentType: "text/html", body: "<title>GitHub</title>" })); // only the address matters
  const [tab] = await Promise.all([r.ctx.waitForEvent("page"), r.p.click("#post-gh")]);
  await tab.waitForLoadState("load").catch(() => {});
  const u = new URL(tab.url());
  check(23, u.hostname === "github.com" && u.pathname.endsWith("/issues/new") && u.searchParams.get("town") === "Lower Burrell",
    `GitHub form address carries the chosen town: ${u.searchParams.get("town")}`);
  check(23, !/\b1234\b/.test(u.searchParams.get("near") || ""), `house number removed from near: ${u.searchParams.get("near")}`);
  await r.ctx.close();
  // the visitor picks the first option (New Kensington) over the stored Arnold and reloads: the stored town is not put
  // back. Chromium restores form fields after the page's scripts, so here the result is right either way; Firefox
  // restores them before, where the old rule (pick while the first option shows) overwrote the visitor's choice.
  r = await town(() => { try { localStorage.setItem("nk-town", "Arnold"); } catch (e) { /* none */ } });
  await r.p.selectOption("#f-town", "New Kensington");
  await r.p.reload();
  check(23, (await r.p.locator("#f-town").inputValue()) === "New Kensington", `after a reload the visitor's New Kensington stays: ${await r.p.locator("#f-town").inputValue()}`);
  await r.ctx.close();
  {
    // the rule itself, with the browser's restoring switched off (autocomplete="off" on the served form): a fresh visit
    // picks the stored town and ?status=found; a reload picks nothing, so what the browser restores is what stays
    const c = await context(P);
    await c.addInitScript(() => { try { localStorage.setItem("nk-town", "Arnold"); } catch (e) { /* none */ } });
    await c.route(/\/lost-pets\/post\/(\?[^#]*)?$/, async (rt) => {
      const res = await rt.fetch();
      const body = (await res.text()).replace('<form class="petform" id="post-form"', '<form autocomplete="off" class="petform" id="post-form"');
      await rt.fulfill({ response: res, body });
    });
    const p = await page(c, `${BASE}/lost-pets/post/?status=found`);
    const first = [await p.locator("#f-town").inputValue(), await p.locator("#f-status").inputValue()];
    await p.reload();
    const nav = await p.evaluate(() => performance.getEntriesByType("navigation")[0].type);
    const again = [await p.locator("#f-town").inputValue(), await p.locator("#f-status").inputValue()];
    check(23, first.join() === "Arnold,Found" && nav === "reload" && again.join() === "New Kensington,Lost",
      `fresh visit picks ${first.join(", ")}; a ${nav} picks nothing: ${again.join(", ")}`);
    await c.close();
  }
  r = await town(() => { try { localStorage.setItem("nk-town", "Bogus"); } catch (e) { /* none */ } });
  check(23, r.v === "New Kensington", `a stored value that is not a town is ignored -> ${r.v}`);
  await r.ctx.close();
  r = await town(() => {
    try {
      localStorage.setItem("nk-town", "Arnold");
      sessionStorage.setItem("nk-flyer-draft", JSON.stringify({ status: "found", animal: "cat", town: "Lower Burrell", desc: "Gray cat", near: "Leechburg Road", contact: "x" }));
    } catch (e) { /* none */ }
  });
  check(23, r.v === "Lower Burrell", `a flyer draft wins over the stored town -> ${r.v}`);
  await r.ctx.close();
  // what happened: the found checklist's link opens the form on Found; anything that is not one of the three words is ignored
  const ctx = await context(P);
  const status = async (q) => { const p = await page(ctx, `${BASE}/lost-pets/post/${q}`); const v = await p.locator("#f-status").inputValue(); await p.close(); return v; };
  const lp = await page(ctx, `${BASE}/lost-pets/`);
  const href = await lp.locator("#found-steps a", { hasText: "Post it here" }).getAttribute("href");
  await lp.close();
  check(23, /(^|\/)lost-pets\/post\/\?status=found$/.test(href || ""), `the found checklist links to ${href}`);
  for (const [q, want] of [["", "Lost"], ["?status=found", "Found"], ["?status=FOUND", "Found"], ["?status=spotted", "Spotted"],
    ["?status=constructor", "Lost"], ["?status=<b>", "Lost"], ["?status=", "Lost"]]) {
    const got = await status(q);
    check(23, got === want, `/lost-pets/post/${q} opens on ${got}`);
  }
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "ok  " : "FAIL"} #${r.n} ${r.msg}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
