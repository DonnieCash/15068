/* NK15068 — /economy/ : the city money clocks and the "Run the city" budget game (owner: economy page).
   Every figure is already in the HTML as text; this makes the clocks tick and builds the game from the JSON block
   #econ-data that the page generator writes from data/research/economy.json. */
(function () {
  "use strict";
  const S = window.NKS;
  if (!S) return;
  const { $, $$, esc } = S;

  const usd = (n, d = 0) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const short = (n) => {
    const a = Math.abs(n), s = n < 0 ? "-" : "";
    if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)} million`;
    if (a >= 1e3) return `${s}$${Math.round(a / 1e3).toLocaleString("en-US")},000`;
    return `${s}$${Math.round(a)}`;
  };

  /* share of the current calendar year that has passed, in the visitor's clock */
  function yearShare(now) {
    const y = now.getFullYear(), a = new Date(y, 0, 1), b = new Date(y + 1, 0, 1);
    return (now - a) / (b - a);
  }

  /* ---------- the clocks: [data-clock="year"] counts a yearly amount up since Jan. 1 ---------- */
  function clocks() {
    const els = $$("[data-clock]");
    if (!els.length) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick() {
      const f = yearShare(new Date());
      els.forEach((el) => {
        const annual = Number(el.dataset.annual) || 0;
        el.textContent = usd(annual * f);
      });
    }
    tick();
    setInterval(tick, reduce ? 5000 : 200);
  }

  /* ---------- Run the city ---------- */
  const KIND_LABEL = { re: "property tax rate", eit: "earned income tax rate" };

  function game(data) {
    const box = $("#sim");
    if (!box || !data || !data.towns || !data.towns.length) return;
    const towns = data.towns;
    let cur = null, st = null;
    const mine = S.town && S.town();
    const first = towns.find((t) => t.name === mine) || towns[0];

    box.innerHTML = `
      <div class="picker sim-towns" role="group" aria-label="Pick a city">${towns.map((t) =>
        `<button type="button" data-slug="${esc(t.slug)}" aria-pressed="false">${esc(t.name)}</button>`).join("")}</div>
      <p class="sim-base" id="sim-base"></p>
      <div class="sim-grid">
        <div class="sim-controls">
          <h3 class="sub-h">Taxes</h3><div id="sim-tax"></div>
          <h3 class="sub-h">Spending</h3><div id="sim-exp"></div>
          <p><button type="button" class="text-btn" id="sim-reset">Start over</button></p>
        </div>
        <div class="sim-out" aria-live="polite">
          <div class="sim-ledger" id="sim-ledger"></div>
          <div class="sim-bar" aria-hidden="true"><span class="sim-bar-rev" id="sim-bar-rev"></span><span class="sim-bar-exp" id="sim-bar-exp"></span></div>
          <ul class="sim-advice" id="sim-advice"></ul>
        </div>
      </div>`;
    $("#sim-note") && ($("#sim-note").hidden = true);

    function load(t) {
      cur = t;
      st = { tax: {}, exp: {} };
      t.rev.forEach((r, i) => { if (r.tax && t.rates[r.tax]) st.tax[r.tax] = t.rates[r.tax].v; });
      t.exp.forEach((e, i) => { st.exp[i] = 0; });
      $$(".sim-towns button", box).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slug === t.slug)));
      $("#sim-base").textContent = `Starting point: ${t.name}'s ${t.year} books, ${short(t.revenue)} in and ${short(t.spending)} out` +
        (t.pop ? `, for ${t.pop.toLocaleString("en-US")} residents.` : ".");
      drawControls();
      update();
    }

    function slider(id, label, min, max, step, value, unit) {
      return `<label class="sim-slider" for="${id}"><span class="sim-lab">${esc(label)}</span>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}">
        <output for="${id}" id="${id}-o"></output></label>`;
    }

    function drawControls() {
      const t = cur;
      $("#sim-tax").innerHTML = Object.keys(st.tax).map((k) => {
        const r = t.rates[k], lo = +(r.v * 0.5).toFixed(2), hi = +(r.v * 1.5).toFixed(2), step = k === "eit" ? 0.05 : 0.01;
        return slider(`sim-t-${k}`, cap(KIND_LABEL[k]), lo, hi, step, r.v, r.unit);
      }).join("") || `<p class="sim-small">No tax rate for ${esc(t.name)} is in our research, so taxes stay fixed.</p>`;
      $("#sim-exp").innerHTML = t.exp.map((e, i) =>
        e.fixed ? `<p class="sim-small">${esc(e.k)}: ${short(e.v)} (owed to lenders; it can't be cut)</p>`
          : slider(`sim-e-${i}`, e.k, -30, 30, 1, 0, "%")).join("");
      $$("input[type=range]", box).forEach((inp) => inp.addEventListener("input", () => {
        const m = inp.id.match(/^sim-([te])-(.+)$/);
        if (m[1] === "t") st.tax[m[2]] = Number(inp.value); else st.exp[m[2]] = Number(inp.value);
        update();
      }));
    }

    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

    function update() {
      const t = cur;
      let rev = 0, taxBase = 0, taxNew = 0;
      t.rev.forEach((r) => {
        let v = r.v;
        if (r.tax && t.rates[r.tax]) {
          v = r.v * (st.tax[r.tax] / t.rates[r.tax].v);
          taxBase += r.v; taxNew += v;
        }
        rev += v;
      });
      let exp = 0;
      const expNew = t.exp.map((e, i) => { const v = e.fixed ? e.v : e.v * (1 + st.exp[i] / 100); exp += v; return v; });
      const bal = rev - exp, base = t.revenue - t.spending;

      // slider readouts
      Object.keys(st.tax).forEach((k) => {
        const o = $(`#sim-t-${k}-o`), r = t.rates[k];
        if (o) o.textContent = k === "eit" ? `${st.tax[k].toFixed(2)}%` : `${st.tax[k].toFixed(2)} mills`;
      });
      t.exp.forEach((e, i) => {
        const o = $(`#sim-e-${i}-o`);
        if (o) o.textContent = (st.exp[i] > 0 ? "+" : "") + st.exp[i] + "%";
      });

      const perRes = t.pop ? (taxNew - taxBase) / t.pop : 0;
      $("#sim-ledger").innerHTML = `
        <div class="sim-row"><span>Money in</span><b>${short(rev)}</b></div>
        <div class="sim-row"><span>Money out</span><b>${short(exp)}</b></div>
        <div class="sim-row sim-total ${bal >= 0 ? "pos" : "neg"}"><span>${bal >= 0 ? "Surplus" : "Deficit"}</span><b>${short(Math.abs(bal))}</b></div>
        ${t.pop ? `<div class="sim-row"><span>Taxes per resident, change</span><b>${perRes >= 0 ? "+" : ""}${usd(perRes)} a year</b></div>` : ""}`;
      const m = Math.max(rev, exp) || 1;
      $("#sim-bar-rev").style.width = (rev / m * 100).toFixed(1) + "%";
      $("#sim-bar-exp").style.width = (exp / m * 100).toFixed(1) + "%";

      // the advisors: plain consequences of the moves, from the city's own figures
      const adv = [];
      if (Math.abs(bal - base) < 1) adv.push(`These are ${t.name}'s ${t.year} books as reported: ${base >= 0 ? "a surplus" : "a deficit"} of ${short(Math.abs(base))}. Move a slider to see what changes.`);
      t.exp.forEach((e, i) => {
        if (e.fixed || !st.exp[i]) return;
        const d = expNew[i] - e.v;
        let line = `${e.k} ${d > 0 ? "up" : "down"} ${short(Math.abs(d))}.`;
        if (e.per && e.per.v) {
          const n = Math.abs(d) / e.per.v;
          if (n >= 0.5) line += ` At about ${short(e.per.v)} per ${e.per.unit}, that is roughly ${n.toFixed(1)} ${e.per.unit}${n.toFixed(1) === "1.0" ? "" : "s"} ${d > 0 ? "added" : "lost"}.`;
        }
        adv.push(line);
      });
      Object.keys(st.tax).forEach((k) => {
        const r = t.rates[k];
        if (st.tax[k] === r.v) return;
        const item = t.rev.find((x) => x.tax === k);
        const d = item.v * (st.tax[k] / r.v) - item.v;
        adv.push(`The ${KIND_LABEL[k]} moves from ${r.v} to ${st.tax[k].toFixed(2)}${k === "eit" ? "%" : " mills"}: about ${short(Math.abs(d))} ${d > 0 ? "more" : "less"} a year, if collections move in step.`);
      });
      if (t.debt && bal > 0) adv.push(`At this surplus, the city's ${short(t.debt)} in long-term debt would take about ${Math.ceil(t.debt / bal)} years to pay off.`);
      if (bal < 0) adv.push(`A deficit has to come from savings, borrowing or next year's tax bill.`);
      $("#sim-advice").innerHTML = adv.map((a) => `<li>${esc(a)}</li>`).join("");
    }

    box.addEventListener("click", (e) => {
      const b = e.target.closest(".sim-towns button");
      if (b) { load(towns.find((t) => t.slug === b.dataset.slug)); return; }
      if (e.target.closest("#sim-reset")) load(cur);
    });
    load(first);
  }

  S.pages.economy = () => {
    clocks();
    let data = null;
    try { data = JSON.parse(($("#econ-data") || {}).textContent || "null"); } catch (e) { data = null; }
    game(data);
  };
})();
