"""/economy/: where the three cities' money comes from and goes, as money clocks, side-by-side ledgers, a
"Run the city" budget game and the local economy's census figures.

Every number comes from data/research/economy.json, where each figure carries its source. The clocks only spread a
reported yearly figure across the calendar (they never forecast), and the game only rescales the city's own reported
lines; both say so on the page.
"""
import datetime as dt

from . import fmt
from .data import CORE_TOWNS, TOWN_SLUGS
from .fmt import credit_line, esc, json_script, public

TAX_KEYS = ("re", "eit")


def sec(sid, title, body, cls=""):
    c = f"sec {cls}".strip()
    return (f'<section class="{c}" id="{sid}" aria-labelledby="{sid}-h"><h2 id="{sid}-h">{title}</h2>'
            f"{body}</section>")


def money(v):
    """$1.2 million, $840,000, $512."""
    if v is None:
        return "n/a"
    a, s = abs(v), "-" if v < 0 else ""
    if a >= 1e6:
        return f"{s}${a / 1e6:.{1 if a >= 1e7 else 2}f} million"
    return f"{s}${fmt.num(round(a))}"


def dollars(v):
    return ("-" if v < 0 else "") + "$" + fmt.num(round(abs(v)))


def econ(D):
    return D.get("economy") or {}


def towns(D):
    """[(name, slug, record)] for the three core towns that have research."""
    T = econ(D).get("towns") or {}
    return [(t, TOWN_SLUGS[t], T[TOWN_SLUGS[t]]) for t in CORE_TOWNS if T.get(TOWN_SLUGS[t])]


def fin(rec):
    return rec.get("finance") or {}


def pop(rec):
    c = rec.get("census") or {}
    return c.get("population")


def year_share(today):
    a = dt.date(today.year, 1, 1)
    b = dt.date(today.year + 1, 1, 1)
    return (today - a).days / (b - a).days


def sources_of(rec):
    out = [fin(rec).get("source"), (rec.get("debt") or {}).get("source"), (rec.get("pension") or {}).get("source"),
           (rec.get("census") or {}).get("source")]
    out += [r.get("source") for r in (rec.get("rates") or {}).values()]
    out += (rec.get("pension") or {}).get("sources") or []
    out += [n.get("source") for n in rec.get("notes") or []]
    return [u for u in out if u]


# --------------------------------------------------------------------------- the clocks


def clock(title, annual_or_value, sub, ticking, today, cls=""):
    if ticking:
        now = annual_or_value * year_share(today)
        num = (f'<span class="c-num{(" " + cls) if cls else ""}" data-clock="year" data-annual="{round(annual_or_value)}">'
               f"{dollars(now)}</span>")
    else:
        num = f'<span class="c-num{(" " + cls) if cls else ""}">{dollars(annual_or_value)}</span>'
    return f'<div class="clock"><h3>{title}</h3>{num}<span class="c-sub">{sub}</span></div>'


def clocks(D, R):
    today = D["today"]
    out = []
    for t, s, rec in towns(D):
        f, p = fin(rec), pop(rec)
        cells = []
        if f.get("spending"):
            per_sec = f["spending"] / (365 * 86400)
            cells.append(clock(f"{esc(t)}: spent this year", f["spending"],
                               f"At its {f['year']} pace of {money(f['spending'])} a year, about <b>${per_sec:.2f} a second</b>"
                               + (f", or <b>{dollars(f['spending'] / p)}</b> per resident." if p else "."), True, today))
        d = rec.get("debt") or {}
        if d.get("v"):
            cells.append(clock(f"{esc(t)}: long-term debt", d["v"],
                               f"Owed at the end of {d['year']}"
                               + (f", <b>{dollars(d['v'] / p)}</b> per resident." if p else "."), False, today, "debt"))
        pn = rec.get("pension") or {}
        if pn.get("liability"):
            gap = pn["unfunded"]
            if gap > 0:
                cells.append(clock(f"{esc(t)}: pension shortfall", gap,
                                   f"Promised to retirees but not yet saved ({pn['funded_ratio']:g}% funded, valued "
                                   f"Jan. 1, {pn['year']})" + (f"; <b>{dollars(gap / p)}</b> per resident." if p else "."),
                                   False, today, "debt"))
            else:
                cells.append(clock(f"{esc(t)}: pension cushion", -gap,
                                   f"Saved beyond what is promised to retirees ({pn['funded_ratio']:g}% funded, valued "
                                   f"Jan. 1, {pn['year']}).", False, today))
        if cells:
            out.append(f'<div class="clock-grid" data-town="{esc(t)}">{"".join(cells)}</div>')
    if not out:
        return ""
    lead = ("<p>A debt clock for each city. The spending clock counts up from Jan. 1 at the pace in the city&rsquo;s "
            "latest reported year, so it shows how fast the money moves, not a live account. Debt is what the city "
            "reported owing at the end of that year; pension figures come from the state&rsquo;s latest audit of each "
            "city&rsquo;s plans.</p>")
    return sec("clocks", "The money clocks", lead + "".join(out))


# --------------------------------------------------------------------------- side by side


def compare(D, R):
    rows = []
    T = towns(D)
    if not T:
        return ""

    def cell(v):
        return f'<td class="num">{v}</td>'

    def row(label, fn):
        vals = [fn(rec) for _, _, rec in T]
        if all(v in (None, "", "n/a") for v in vals):
            return ""
        return f"<tr><th scope=\"row\">{label}</th>{''.join(cell(v if v not in (None, '') else 'n/a') for v in vals)}</tr>"

    def per(rec, v):
        p = pop(rec)
        return dollars(v / p) if v and p else None

    now = lambda k, unit: (lambda rec: (f"{rec['rates_now'][k]['v']:g}{unit}" if (rec.get("rates_now") or {}).get(k) else None))
    rate = lambda k, unit: (lambda rec: (f"{rec['rates'][k]['v']:g}{unit}" if (rec.get("rates") or {}).get(k) else None))
    rows = [
        row("Year of the books", lambda r: str(fin(r).get("year") or "") or None),
        row("Money in", lambda r: money(fin(r).get("revenue")) if fin(r).get("revenue") else None),
        row("Money out", lambda r: money(fin(r).get("spending")) if fin(r).get("spending") else None),
        row("Money in minus money out", lambda r: money(fin(r)["revenue"] - fin(r)["spending"])
            if fin(r).get("revenue") and fin(r).get("spending") else None),
        row("General fund, as the city reported it", lambda r: money(fin(r)["general_fund_result"])
            if fin(r).get("general_fund_result") is not None else None),
        row("Spending per resident", lambda r: per(r, fin(r).get("spending"))),
        row("Long-term debt", lambda r: money((r.get("debt") or {}).get("v")) if (r.get("debt") or {}).get("v") else None),
        row("Debt per resident", lambda r: per(r, (r.get("debt") or {}).get("v"))),
        row("Pension plans funded", lambda r: f"{r['pension']['funded_ratio']:g}%" if (r.get("pension") or {}).get("funded_ratio") else None),
        row("City property tax, 2026", now("re", " mills")),
        row("Earned income tax, city share, 2026", now("eit", "%")),
        row("Local services tax, city share, 2026", lambda r: f"${r['rates_now']['lst']['v']:g} a year"
            if (r.get("rates_now") or {}).get("lst") else None),
    ]
    head = "<tr><th scope=\"col\"></th>" + "".join(f'<th scope="col" class="num">{esc(t)}</th>' for t, _, _ in T) + "</tr>"
    srcs = [u for _, _, rec in T for u in sources_of(rec)]
    return sec("compare", "Three cities side by side",
               "<p>Each city keeps its own books and files them with the state every year. Money in and money out "
               "count the day-to-day accounts of every city fund, and leave out borrowing and money moved between a "
               "city&rsquo;s own funds, which would otherwise be counted twice. Spending more than came in is not by "
               "itself trouble: cities draw on savings and borrow for big projects. The general fund line is the "
               "main operating account&rsquo;s result as filed.</p>"
               f'<div class="dir-table-wrap"><table class="dir"><thead>{head}</thead><tbody>{"".join(rows)}</tbody></table></div>'
               + credit_line(srcs, "Sources: "))


def five_years(D, R):
    T = [(t, s, rec) for t, s, rec in towns(D) if rec.get("history")]
    if not T:
        return ""
    out = []
    for t, s, rec in T:
        h = rec["history"]
        rows = "".join(
            f'<tr><th scope="row">{y["year"]}</th><td class="num">{money(y["revenue"])}</td>'
            f'<td class="num">{money(y["spending"])}</td><td class="num">{money(y["revenue"] - y["spending"])}</td>'
            f'<td class="num">{money(y["debt"]) if y.get("debt") is not None else "n/a"}</td></tr>' for y in h)
        first, last = h[0], h[-1]
        ch = (last["spending"] - first["spending"]) / first["spending"] * 100 if first["spending"] else 0
        lead = (f"<p>{esc(t)} spent {money(last['spending'])} in {last['year']}, "
                f"{'up' if ch >= 0 else 'down'} {abs(ch):.0f}% from {money(first['spending'])} in {first['year']}. "
                + (f"Its long-term debt went from {money(first['debt'])} to {money(last['debt'])}.</p>"
                   if first.get("debt") is not None and last.get("debt") is not None else "</p>"))
        out.append(f'<h3 class="sub-h">{esc(t)}</h3>{lead}<div class="dir-table-wrap"><table class="dir"><thead><tr>'
                   '<th scope="col">Year</th><th scope="col" class="num">Money in</th><th scope="col" class="num">Money out</th>'
                   '<th scope="col" class="num">In minus out</th><th scope="col" class="num">Debt at year end</th></tr></thead>'
                   f"<tbody>{rows}</tbody></table></div>")
    srcs = [y.get("source") for _, _, rec in T for y in rec["history"]]
    return sec("years", "Five years of books", "".join(out) + credit_line(srcs, "Source: "))


# --------------------------------------------------------------------------- where it comes from and goes


def mix(items, total, label):
    items = [i for i in items if i.get("v")]
    if not items or not total:
        return ""
    bar = "".join(f'<span class="c{n % 8}" style="width:{i["v"] / total * 100:.2f}%" title="{esc(i["k"])}"></span>'
                  for n, i in enumerate(items))
    key = "".join(f'<li><i class="c{n % 8}"></i>{esc(i["k"])}: {money(i["v"])} ({i["v"] / total * 100:.0f}%)</li>'
                  for n, i in enumerate(items))
    return (f'<div class="mix"><p class="mix-h">{label}</p><div class="mix-bar" role="img" aria-label="{esc(label)}">{bar}</div>'
            f'<ul class="mix-key">{key}</ul></div>')


def ledgers(D, R):
    out = []
    for t, s, rec in towns(D):
        f = fin(rec)
        if not (f.get("revenue_items") or f.get("spending_items")):
            continue
        body = (mix(f.get("revenue_items") or [], sum(i["v"] for i in f.get("revenue_items") or []),
                    f"Where {t}&rsquo;s money came from, {f['year']}")
                + mix(f.get("spending_items") or [], sum(i["v"] for i in f.get("spending_items") or []),
                      f"Where it went, {f['year']}"))
        notes = "".join(f"<p>{public(n['text'])}</p>" for n in rec.get("notes") or [])
        out.append(f'<h3 class="sub-h" id="ledger-{s}">{esc(t)}</h3>{body}{notes}'
                   + credit_line([f.get("source")] + [n.get("source") for n in rec.get("notes") or []], "Sources: "))
    if not out:
        return ""
    return sec("ledgers", "Where the money comes from and goes", "".join(out))


# --------------------------------------------------------------------------- Run the city


def game_data(D):
    out = []
    for t, s, rec in towns(D):
        f = fin(rec)
        if not (f.get("revenue_items") and f.get("spending_items")):
            continue
        rates = {k: {"v": v["v"], "unit": v.get("unit", "")} for k, v in (rec.get("rates") or {}).items()
                 if k in TAX_KEYS and v.get("v") and any(i.get("tax") == k for i in f["revenue_items"])}
        out.append({
            "slug": s, "name": t, "year": f["year"], "pop": pop(rec),
            "revenue": sum(i["v"] for i in f["revenue_items"]), "spending": sum(i["v"] for i in f["spending_items"]),
            "debt": (rec.get("debt") or {}).get("v"),
            "rates": rates,
            "rev": [{"k": i["k"], "v": i["v"], "tax": i.get("tax") if i.get("tax") in rates else None}
                    for i in f["revenue_items"]],
            "exp": [{"k": i["k"], "v": i["v"], "fixed": bool(i.get("fixed")), "per": i.get("per")}
                    for i in f["spending_items"]],
        })
    return out


def game(D, R):
    data = game_data(D)
    if not data:
        return ""
    body = ("<p>Sit in the mayor&rsquo;s chair. Pick a city, move the tax rates and the department budgets, and see "
            "whether the books balance. The game starts from the city&rsquo;s own reported year and rescales its lines: "
            "a tax line moves in step with its rate, a department moves by the share you set. Real budgets are messier "
            "(people move, collections lag, contracts bind), so treat it as a way to see the trade-offs, not a forecast.</p>"
            '<div class="sim-wrap"><div id="sim"><p class="sim-small" id="sim-note">The game needs JavaScript. '
            "The figures it starts from are in the tables above.</p></div></div>"
            f'<script type="application/json" id="econ-data">{json_script({"towns": data})}</script>')
    return sec("run", "Run the city", body)


# --------------------------------------------------------------------------- the local economy


CENSUS_ROWS = (
    ("population", "Residents", lambda v: fmt.num(v)),
    ("median_income", "Median household income", lambda v: "$" + fmt.num(v)),
    ("per_capita_income", "Income per person", lambda v: "$" + fmt.num(v)),
    ("poverty", "Living below the poverty line", lambda v: f"{v:g}%"),
    ("unemployment", "Unemployment rate", lambda v: f"{v:g}%"),
    ("home_value", "Median home value", lambda v: "$" + fmt.num(v)),
    ("owner_share", "Homes lived in by their owners", lambda v: f"{v:g}%"),
    ("vacancy", "Homes standing empty", lambda v: f"{v:g}%"),
)


def economy_table(D, R):
    T = [(t, s, rec.get("census") or {}) for t, s, rec in towns(D) if rec.get("census")]
    if not T:
        return ""
    rows = []
    for k, label, f in CENSUS_ROWS:
        if not any(c.get(k) is not None for _, _, c in T):
            continue
        rows.append(f'<tr><th scope="row">{label}</th>'
                    + "".join(f'<td class="num">{f(c[k]) if c.get(k) is not None else "n/a"}</td>' for _, _, c in T) + "</tr>")
    head = "<tr><th scope=\"col\"></th>" + "".join(f'<th scope="col" class="num">{esc(t)}</th>' for t, _, _ in T) + "</tr>"
    yrs = sorted({c.get("year_label") or str(c.get("year")) for _, _, c in T if c.get("year")})
    lead = ("<p>The budget only makes sense next to the people paying for it. These are the Census Bureau&rsquo;s "
            "American Community Survey estimates"
            + (f" ({esc(', '.join(yrs))})" if yrs else "")
            + ", which average five years of samples and carry margins of error in small cities.</p>")
    return sec("people", "The local economy",
               lead + f'<div class="dir-table-wrap"><table class="dir"><thead>{head}</thead><tbody>{"".join(rows)}</tbody></table></div>'
               + credit_line([u for _, _, c in T for u in (c.get("sources") or [c.get("source")])], "Source: "))


# --------------------------------------------------------------------------- the page


def method(D, R):
    E = econ(D)
    return sec("how", "How these numbers work",
               "<p>City figures come from the reports each city files with the state every year and from its own "
               "budget documents; tax rates from the state&rsquo;s tax register and the cities&rsquo; ordinances; "
               "pension figures from the state&rsquo;s municipal pension reports; and people and income from the Census "
               "Bureau. Each table names its source. Where a figure could not be found from a public record, the page says "
               "n/a rather than guessing.</p>"
               + ("<p>None of the three cities is on the state&rsquo;s list of financially distressed municipalities "
                  "(Act 47), now or in the past.</p>" + credit_line([D["economy"]["towns"][s].get("distress", {}).get("source")
                                                                     for _, s, _ in towns(D)][:1])
                  if towns(D) and all((r.get("distress") or {}).get("act47") is False for _, _, r in towns(D)) else "")
               + "<p>School districts and Westmoreland County tax the same homes separately; their budgets are not in these "
               "city figures. Most of a typical property tax bill in 15068 goes to the school district.</p>"
               f'<p>See a wrong number? <a href="{esc(R.root)}contact/">Tell us</a> and we&rsquo;ll correct it.</p>')


def economy(D, R):
    E = econ(D)
    compiled = (E.get("_meta") or {}).get("compiled")
    deck = ("<p class=\"deck\">Three cities, three sets of books. How much New Kensington, Arnold and Lower Burrell "
            "take in, spend and owe, counted out as money clocks, laid side by side, and handed to you to balance.</p>")
    dl = f'<p class="dateline">Figures compiled {fmt.ap_date(compiled)}</p>' if compiled else ""
    body = (f"<h1>{esc(R.h1)}</h1>{dl}{deck}"
            + clocks(D, R) + compare(D, R) + five_years(D, R) + ledgers(D, R) + game(D, R) + economy_table(D, R) + method(D, R))
    return {"body": f'<div class="page econ-page">{body}</div>', "crumbs": [("City money", None)]}
