"""The front door (/): the first address a visitor meets. A small, self-contained page that answers "what is this?"
and puts the three most common errands one tap away, with the live map offered below them.

Not the guide's frame: no masthead, section bar, footer, ads or external files; one inline style and one inline script.
The script forwards only the addresses that mean something else:

    /#map, /#news ...  -> map/, news/ ...   the old one-page anchors, kept (shell.LEGACY_ANCHORS)
    /?guide=...        -> front/            the guide's own front page (the map's arrow sends /?guide=1)
    /#anything         -> live/hub/#anything   (so /#five still opens the map's five-minute invitation)
    /?time=night ...   -> live/hub/?time=night  a query that carries one of the map's own names (MAP_QUERY)
    /                  -> stays: the page below, and so does every other query

Only the map's own query names forward. Everything else stays: a link shared on Facebook arrives as /?fbclid=...,
an ad click as ?gclid or ?msclkid, a newsletter as ?utm_source, a translated page as ?_x_tr_sl, and there is no end
to that list, so it is not written down here. None of them may send a first-time visitor into the 3D map.
The same rule runs again when only the #part changes while the page is open (a typed /#map).
(History: from 2026-11-30 to 2026-12-01 every visit forwarded to the live map; a first-visit review found that the
map's first screen is a blank "Opening the map..." message for a visitor who came for an errand.)
The page keeps nothing on the device and opens nothing on the map by itself. All links are relative, so the page
works under any base_path. The live map is site/live/ (placed whole, never generated); the guide's front page is
/front/ (pages_home.home).
"""
from .fmt import esc, tel
from .shell import BANNER, LEGACY_ANCHORS, SHELTER, site_url

OG_IMAGE = "/live/hub/og/og-image.jpg"  # the map's own share picture (1200 x 630)
OG_ALT = ("A 3D map of New Kensington and Arnold, Pennsylvania, seen from above, with the Allegheny River on the left.")
PURPOSE = ("A free local guide to New Kensington, Arnold and Lower Burrell: lost pets, phone numbers, "
           "what's coming up and plain answers on crime.")
# (label, address, one line under it) the three errands people come for, one tap each
ERRANDS = [("Lost or found a pet?", "lost-pets/", "Who to call first, and a free board for neighbors' posts"),
           ("Phone numbers", "numbers/", "City halls, police non-emergency, the library, schools, animal help"),
           ("Is crime going up?", "crime/", "Each police department's FBI figures in plain words")]
LINK_MAP = "Open the live map"
# what the map itself says it covers (site/live/hub/index.html): it ends partway into Lower Burrell
LINK_MAP_NOTE = "A 3D map of New Kensington and Arnold."
LINK_GUIDE = "The whole guide: this week, news, calendar, history"
SEARCH_LABEL = "Search 15068"
# the hint fits the field from 340 px up (148 px of text at 15 px in a 154 px field; tests/ui_check.mjs, check 21):
# "place" covers a business, a park or a school alike
SEARCH_HINT = "Street, place or topic"

# The query names the live map reads on the live site: tier, time and at in site/live/hub/hub.js, demo in
# hub/pulse/pulse.js (its other names work on localhost only). tests/test_pages_front.py checks each is still read
# there. When the map's builder adds a name, add it here, or a link that carries it will stop at this page.
MAP_QUERY = ("tier", "time", "at", "demo")

# no template engine and no braces to escape: the %(legacy)s and %(map)s slots are filled below. It forwards an old
# anchor, ?guide, any other #part, or a query with one of the map's own names, at load and again on a #part change.
FORWARD_JS = (
    '(function(){var old={%(legacy)s},map={%(map)s};'
    'function own(o,k){return Object.prototype.hasOwnProperty.call(o,k)}'
    'function go(){var L=location,h=L.hash,q=L.search,p=q.slice(1).split("&"),i,k,g=0,m=0,to;'
    'for(i=0;i<p.length;i++){k=p[i].split("=")[0];if(k==="guide")g=1;else if(own(map,k))m=1}'
    'if(own(old,h.slice(1)))to=old[h.slice(1)];'
    'else if(g)to="front/"+h;'
    'else if(h.length>1||m)to="live/hub/"+q+h;'
    'if(to)L.replace(to)}'
    'go();if(typeof addEventListener==="function")addEventListener("hashchange",go)})();'
)

STYLE = (
    ":root{color-scheme:light dark}"
    "html{background:#fff;color:#14161a}"
    "body{margin:0;font:17px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}"
    "main{max-width:34rem;margin:0 auto;padding:28px 16px 48px}"
    "h1{font:800 34px/1.1 Georgia,'Times New Roman',serif;margin:0 0 8px;letter-spacing:-.01em}"
    "p{margin:0 0 14px}.lede{font-size:18px}"
    "a{color:#0b5cad;text-underline-offset:3px}"
    ".errands{display:grid;gap:10px;margin:18px 0}"
    ".errand{display:block;min-height:48px;padding:12px 16px;border:2px solid #14161a;border-radius:10px;"
    "color:inherit;text-decoration:none}.errand b{display:block;font-size:19px}"
    ".errand span{display:block;font-size:14.5px;opacity:.78}"
    # the shelter's number is the page's one call action: a 48 px button, not a word in a sentence
    ".call{font-size:16px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}"
    ".call a{display:inline-flex;align-items:center;min-height:48px;padding:0 16px;border:2px solid #14161a;"
    "border-radius:10px;color:inherit;font-weight:700;font-size:18px;text-decoration:none;white-space:nowrap}"
    "form{margin:0 0 22px}label{display:block;font-weight:700;font-size:15px;margin:0 0 6px}"
    ".row{display:flex;gap:8px}"
    "input{flex:1;min-width:0;font:inherit;min-height:48px;padding:0 12px;"
    "border:2px solid #14161a;border-radius:10px;background:transparent;color:inherit}"
    # typed text stays 17 px (an iPhone zooms into a field under 16 px); only the hint is smaller, so it fits
    "input::placeholder{font-size:15px}"
    "button{font:inherit;font-weight:700;min-height:48px;padding:0 18px;border-radius:10px;border:0;background:#14161a;color:#fff}"
    ".go{display:inline-flex;align-items:center;min-height:48px;padding:0 20px;border-radius:999px;background:#ff6a2b;"
    "color:#111318;font-weight:700;text-decoration:none}"
    # the padding makes About and Contact 44 px to tap; the equal negative margin keeps the line where it was
    ".byline{font-size:13px;opacity:.75;margin-top:26px}"
    ".byline a{color:inherit;display:inline-block;padding:14px 3px;margin:-14px -3px}"
    "@media (prefers-color-scheme:dark){html{background:#0c0e12;color:#f3f1ec}a{color:#ffb48f}"
    ".errand,.call a,input{border-color:#f3f1ec}button{background:#f3f1ec;color:#0c0e12}}"
)


def forward_js():
    legacy = ",".join(f'{k}:"{v}"' for k, v in LEGACY_ANCHORS.items())
    return FORWARD_JS % {"legacy": legacy, "map": ",".join(f"{k}:1" for k in MAP_QUERY)}


def front_door(D, R):
    """The whole document for /: sharing tags (title, description, the map's picture), the forwarding script, the errands."""
    u = site_url(D)
    title, desc, page, img = esc(R.title), esc(R.desc), esc(u + "/"), esc(u + OG_IMAGE)
    owner = (D["cfg"].get("owner_name") or "").strip()
    who = f"Published by {esc(owner)}" if owner else "An independent guide to ZIP 15068"  # as shell.byline says it
    doc = "\n".join([
        BANNER, "<!doctype html>",
        f'<html lang="en" data-page="{R.page}">', "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{title}</title>",
        f'<meta name="description" content="{desc}">',
        f'<link rel="canonical" href="{page}">',
        '<meta property="og:type" content="website"><meta property="og:site_name" content="NK15068">',
        f'<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}">',
        f'<meta property="og:url" content="{page}">',
        f'<meta property="og:image" content="{img}"><meta property="og:image:width" content="1200">'
        f'<meta property="og:image:height" content="630"><meta property="og:image:alt" content="{esc(OG_ALT)}">',
        '<meta name="twitter:card" content="summary_large_image">',
        # the browser's own bar matches the page: white by day, the dark ground by night
        '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">'
        '<meta name="theme-color" content="#0c0e12" media="(prefers-color-scheme: dark)">',
        '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
        f"<style>{STYLE}</style>",
        f"<script>{forward_js()}</script>",
        "</head>", "<body>",
        '<main id="main">',
        "<h1>NK15068</h1>",
        f'<p class="lede">{esc(PURPOSE)}</p>',
        '<nav class="errands" aria-label="Most asked">'
        + "".join(f'<a class="errand" href="{href}"><b>{esc(label)}</b><span>{esc(note)}</span></a>'
                  for label, href, note in ERRANDS) + "</nav>",
        f'<p class="call"><span>Lost a pet? Call {esc(SHELTER[0])}:</span> '
        f'<a href="{tel(SHELTER[1])[0][1]}">{esc(SHELTER[1])}</a></p>',
        # a label people can see: a hidden one leaves the box without a name in Chromium, and the hint is cut short
        f'<form role="search" action="search/" method="get"><label for="q">{esc(SEARCH_LABEL)}</label>'
        f'<span class="row"><input id="q" name="q" type="search" placeholder="{esc(SEARCH_HINT)}" autocomplete="off">'
        '<button type="submit">Search</button></span></form>',
        f'<p><a class="go" href="live/hub/">{LINK_MAP}</a></p><p>{esc(LINK_MAP_NOTE)}</p>',
        f'<p><a href="front/">{LINK_GUIDE}</a></p>',
        f'<p class="byline">{who} · <a href="about/">About</a> · <a href="contact/">Contact</a></p>',
        "</main>", "</body></html>", "",
    ])
    return {"document": doc}
