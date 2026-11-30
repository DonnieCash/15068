"""The front door (/): the first address a visitor meets, a small page that forwards to the live map.

It is not the guide's frame: no masthead, section bar, footer, ads or external files. Its body is two plain links,
and a script in the head forwards at once (location.replace, so Back does not return to it):

    /?guide=...        -> front/            the guide's own front page (the map's arrow sends /?guide=1)
    /#map, /#news ...  -> map/, news/ ...   the old one-page anchors, kept (shell.LEGACY_ANCHORS)
    /#anything         -> live/hub/#anything
    /                  -> live/hub/#five    the first time in a browser (remembered under nk-seen-five), else live/hub/

A query string goes on to the map as it came. All links are relative, so the page works under any base_path. The live
map is site/live/ (placed whole, never generated); the guide's front page is /front/ (pages_home.home).
"""
from .fmt import esc
from .shell import BANNER, LEGACY_ANCHORS, site_url

SEEN_KEY = "nk-seen-five"  # listed on /privacy/ (pages_towns.LOCAL_KEYS); "Forget my settings" removes every nk- key
OG_IMAGE = "/live/hub/og/og-image.jpg"  # the map's own share picture (1200 x 630)
OG_ALT = ("A 3D map of New Kensington and Arnold, Pennsylvania, seen from above, with the Allegheny River on the left.")
LINK_MAP = "Open the live map"
LINK_GUIDE = "The guide: news, calendar, lost pets, phone numbers"

# no template engine and no braces to escape: the two %(...)s slots are filled below
FORWARD_JS = (
    '(function(){var L=location,h=L.hash,q=L.search,old={%(legacy)s},to;'
    'if(Object.prototype.hasOwnProperty.call(old,h.slice(1)))to=old[h.slice(1)];'
    'else if(/[?&]guide(=|&|$)/.test(q))to="front/"+h;'
    'else{to="live/hub/"+q+h;'
    'if(!h){try{if(!localStorage.getItem("%(key)s")){localStorage.setItem("%(key)s","1");to="live/hub/"+q+"#five"}}'
    'catch(e){}}}'
    'L.replace(to)})();'
)

STYLE = (
    ":root{color-scheme:light dark}"
    "html{background:#fff;color:#14161a}"
    "body{margin:0;font:17px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}"
    "main{max-width:34rem;margin:0 auto;padding:18vh 16px 48px}"
    "p{margin:0 0 16px}"
    "a{color:#0b5cad;text-underline-offset:3px}"
    ".go{display:inline-flex;align-items:center;min-height:48px;padding:0 20px;border-radius:999px;background:#ff6a2b;"
    "color:#111318;font-weight:700;text-decoration:none}"
    "@media (prefers-color-scheme:dark){html{background:#0c0e12;color:#f3f1ec}a{color:#ffb48f}}"
)


def forward_js():
    legacy = ",".join(f'{k}:"{v}"' for k, v in LEGACY_ANCHORS.items())
    return FORWARD_JS % {"legacy": legacy, "key": SEEN_KEY}


def front_door(D, R):
    """The whole document for /: sharing tags (title, description, the map's picture), the forwarding script, two links."""
    u = site_url(D)
    title, desc, page, img = esc(R.title), esc(R.desc), esc(u + "/"), esc(u + OG_IMAGE)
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
        '<meta name="theme-color" content="#0c0e12">',
        '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
        f"<style>{STYLE}</style>",
        f"<script>{forward_js()}</script>",
        "</head>", "<body>",
        '<main id="main">',
        f'<p><a class="go" href="live/hub/">{LINK_MAP}</a></p>',
        f'<p><a href="front/">{LINK_GUIDE}</a></p>',
        "</main>", "</body></html>", "",
    ])
    return {"document": doc}
