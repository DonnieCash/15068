"""Share cards (the og: tags a message app or Facebook builds a link preview from) and the "Send this page" control
on /crime/, /lost-pets/ and /numbers/.

The control opens the phone's own share sheet, or copies the page's address where there is none (00-shell.js,
wireSharePage; shell.share_bar). It loads no other site's script, stores nothing and sends nothing to us, so the
privacy page needs no entry for it. Its behaviour in a browser is check 22 of tests/ui_check.mjs (run by hand).

Run with the other page tests: python -m unittest tests.test_pages_share
"""
import datetime
import html
import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from pagebuild import ROOT, build, files, html_of, parse  # noqa: E402
from test_pages import GENERATED  # noqa: E402

from nkpages import data as ND  # noqa: E402
from nkpages import routes as NR  # noqa: E402
from nkpages import sentences as S  # noqa: E402
from nkpages import shell  # noqa: E402

needs_site = unittest.skipUnless(GENERATED, "site/ has not been generated yet (run scripts/build_pages.py)")
SITE = "https://nk15068.com"
SHARE_PAGES = ["/crime/", "/lost-pets/", "/numbers/"]
DEFAULT_IMAGE = SITE + "/img/og-15068.png"
BAR = re.compile(r'<p class="sharebar no-print" hidden><button type="button" class="linkbtn" data-share-page '
                 r'data-title="([^"]+)" data-text="([^"]+)" data-url="([^"]+)">Send this page</button> '
                 r'<span class="share-msg" role="status"></span></p>')


def meta(t, attr, name):
    m = re.search(rf'<meta {attr}="{re.escape(name)}" content="([^"]*)"', t)
    return html.unescape(m.group(1)) if m else None


def load_D():
    cfg = json.loads((ROOT / "data/site.json").read_text())
    return ND.load(cfg, datetime.date(2026, 9, 23))


@needs_site
class Cards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = build("default")
        cls.D = load_D()
        cls.route = {r.path: r for r in NR.resolve(cls.D)}

    def test_the_three_pages_have_a_complete_card(self):
        for p in SHARE_PAGES:
            t = html_of(self.out, p)
            with self.subTest(page=p):
                self.assertTrue(meta(t, "property", "og:title"))
                d = meta(t, "property", "og:description")
                self.assertTrue(50 <= len(d) <= 300, len(d))
                self.assertEqual(meta(t, "property", "og:url"), SITE + p)
                self.assertIn(f'<link rel="canonical" href="{SITE + p}">', t)
                self.assertEqual(meta(t, "property", "og:image"), DEFAULT_IMAGE)
                self.assertEqual(meta(t, "name", "twitter:card"), "summary_large_image")

    def test_the_default_picture_carries_its_size_and_words(self):
        """Facebook shows a picture on the first share only when the page gives its size."""
        self.assertTrue((ROOT / "site/img/og-15068.png").exists())
        png = (ROOT / "site/img/og-15068.png").read_bytes()[16:24]
        self.assertEqual((int.from_bytes(png[:4], "big"), int.from_bytes(png[4:], "big")), shell.OG_IMAGE_SIZE)
        for p in SHARE_PAGES + ["/front/", "/crime/arnold/", "/about/"]:
            t = html_of(self.out, p)
            with self.subTest(page=p):
                self.assertEqual(meta(t, "property", "og:image:width"), "1200")
                self.assertEqual(meta(t, "property", "og:image:height"), "630")
                self.assertEqual(meta(t, "property", "og:image:alt"), shell.OG_IMAGE_ALT)
        for name in ("New Kensington", "Arnold", "Lower Burrell", "NK15068"):
            self.assertIn(name, shell.OG_IMAGE_ALT)

    def test_a_page_with_its_own_picture_claims_no_size(self):
        """A pet's photo (a listing page of the deploy build) is whatever the poster attached: no size, no words."""
        r = NR.by_path(NR.resolve(self.D), "/numbers/")
        own = shell.page_html(self.D, r, {"body": "<p>x</p>", "og_image": "https://example.org/pet.jpg"})
        self.assertEqual(meta(own, "property", "og:image"), "https://example.org/pet.jpg")
        self.assertIsNone(meta(own, "property", "og:image:width"))
        self.assertIsNone(meta(own, "property", "og:image:height"))
        self.assertIsNone(meta(own, "property", "og:image:alt"))
        plain = shell.page_html(self.D, r, {"body": "<p>x</p>"})
        self.assertEqual(meta(plain, "property", "og:image"), DEFAULT_IMAGE)
        self.assertEqual(meta(plain, "property", "og:image:width"), "1200")
        # and a page may give the card its own line without changing the search description
        said = shell.page_html(self.D, r, {"body": "<p>x</p>", "og_description": "A line for the card."})
        self.assertEqual(meta(said, "property", "og:description"), "A line for the card.")
        self.assertEqual(meta(said, "name", "description"), r.desc)

    def test_crime_card_asks_the_question_and_gives_the_answer(self):
        t = html_of(self.out, "/crime/")
        r = self.route["/crime/"]
        rows = S.home_crime_rows(self.D)
        self.assertTrue(rows)
        self.assertEqual(meta(t, "property", "og:title"), r.h1)
        self.assertEqual(parse(t).h1, [r.h1])
        d = meta(t, "property", "og:description")
        head = S.home_crime_headline(rows)
        self.assertTrue(d.startswith(head + ", according to each police department's reports to the FBI."), d)
        # the page's own caution travels with the answer exactly when the page prints it
        small = any(S.small_numbers(self.D, town) for town in ND.CORE_TOWNS)
        self.assertEqual(S.SMALL_NOTE in d, small)
        self.assertEqual(S.SMALL_NOTE in " ".join(parse(t).main_text), small)
        # the search description stays the route's own (and inside the length the head test allows)
        self.assertEqual(meta(t, "name", "description"), r.desc)
        self.assertNotEqual(meta(t, "name", "description"), d)

    def test_crime_card_prints_nothing_the_page_does_not(self):
        """The card is built from sentences the site already shows: no names, no addresses, no incident."""
        d = meta(html_of(self.out, "/crime/"), "property", "og:description")
        front = " ".join(parse(html_of(self.out, "/front/")).main_text)
        self.assertIn(S.home_crime_headline(S.home_crime_rows(self.D)), " ".join(front.split()))
        self.assertNotRegex(d, r"\d{3}-\d{3}-\d{4}|\b\d+ block\b|(?i:\b(?:street|avenue|road)\b)")

    def test_lost_pets_card_leads_with_the_number(self):
        t = html_of(self.out, "/lost-pets/")
        name, number = shell.SHELTER
        for d in (meta(t, "property", "og:description"), meta(t, "name", "description")):
            self.assertTrue(d.startswith(f"{name}: {number}."), d)
        # the same number the page itself tells people to call
        self.assertIn(shell.fmt.tel(number)[0][1], t)

    def test_other_pages_keep_their_route_description(self):
        for p in ("/numbers/", "/crime/arnold/", "/front/", "/calendar/"):
            t = html_of(self.out, p)
            self.assertEqual(meta(t, "property", "og:description"), meta(t, "name", "description"), p)
            self.assertEqual(meta(t, "name", "description"), self.route[p].desc, p)


@needs_site
class SendThisPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = build("default")

    def test_one_control_on_each_of_the_three_pages_and_nowhere_else(self):
        with_bar = sorted("/" + str(f.parent.relative_to(self.out)).strip(".") + "/"
                          for f in files(self.out) if "data-share-page" in f.read_text(encoding="utf-8"))
        self.assertEqual([p.replace("//", "/") for p in with_bar], sorted(SHARE_PAGES))
        for p in SHARE_PAGES:
            t = html_of(self.out, p)
            self.assertEqual(t.count("data-share-page"), 1, p)
            self.assertEqual(len(BAR.findall(t)), 1, p)

    def test_it_passes_on_the_pages_own_address_and_words(self):
        for p in SHARE_PAGES:
            t = html_of(self.out, p)
            title, text, url = (html.unescape(x) for x in BAR.search(t).groups())
            with self.subTest(page=p):
                self.assertEqual(url, SITE + p)  # the canonical address: no ?fbclid, no preview host
                self.assertEqual(title, meta(t, "property", "og:title"))
                self.assertEqual(text, meta(t, "property", "og:description"))

    def test_hidden_until_the_script_wires_it(self):
        """Without scripts there is no dead button: the whole bar is hidden in the HTML, and print leaves it out."""
        for p in SHARE_PAGES:
            t = html_of(self.out, p)
            self.assertNotIn("Send this page", " ".join(parse(t).main_text), p)
        css = (self.out / "assets/nk.css").read_text(encoding="utf-8")
        self.assertRegex(css, r"@media print \{[^}]*\.no-print[^}]*\{ display: none !important; \}")

    def test_it_never_sits_above_the_numbers_people_came_for(self):
        """After every keep-above block (911, the police lines, the Call now card)."""
        for p in SHARE_PAGES:
            t = html_of(self.out, p)
            main = t[t.index("<main"):t.index("</main>")]
            self.assertGreater(main.index("data-share-page"), main.rindex("data-keep-above"), p)
            self.assertGreater(main.index("data-share-page"), main.index('href="tel:'), p)

    def test_the_script_uses_only_the_browser(self):
        js = (self.out / "assets/app.js").read_text(encoding="utf-8")
        m = re.search(r"function wireSharePage\(\) \{.*?\n  \}\n", js, re.S)
        self.assertTrue(m, "wireSharePage is in app.js")
        body = m.group(0)
        self.assertIn("navigator.share", body)
        self.assertIn("copy(url)", body)
        for word in ("fetch(", "XMLHttpRequest", "sendBeacon", "localStorage", "sessionStorage", "local.set", "session.set",
                     "document.cookie", "http://", "https://"):
            if word in ("http://", "https://"):
                # the only addresses in it are the two prefixes it strips to show the page's own address
                self.assertLessEqual(body.count(word), 1, word)
                continue
            self.assertNotIn(word, body, word)
        self.assertIn("wireSharePage();", js)

    def test_no_other_sites_share_widgets_anywhere(self):
        needles = ("connect.facebook", "facebook.com/sharer", "facebook.com/plugins", "fbq(", "platform.twitter.com",
                   "twitter.com/intent", "addthis", "sharethis", "addtoany")
        for f in files(self.out, "**/*"):
            if not f.is_file() or f.suffix not in (".html", ".js", ".css") or "live" in f.relative_to(self.out).parts:
                continue
            t = f.read_text(encoding="utf-8", errors="replace").lower()
            for n in needles:
                self.assertNotIn(n, t, f"{f.relative_to(self.out)}: {n}")


if __name__ == "__main__":
    unittest.main()
