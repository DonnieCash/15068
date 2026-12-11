// NK15068 city money on the map (the "econ" layer): a pin at each city hall and a "City money" button, both opening a card with the city's money clock,
// its books and "Run the city", a budget game. The numbers are the ones the NK15068 guide publishes in /data/economy.json (each city's annual financial
// report to the state, its tax rates, its pension audits): the map reads that file from the site itself, only when a visitor opens the card.
// The clock only spreads the city's last reported year across the calendar, and the game only rescales the city's own reported lines; the card says so.
// This layer is kept in the site's own repository (CLAUDE.md, "site/live/"), not in the map's pack: a new pack must carry hub/econ/ and its line in places.live.json.
import * as clean from '../lib/clean.js';

export const DEFAULTS = { enabled: true, dataUrl: '../../../data/economy.json', guideUrl: '../../../economy/', halls: [] };
export const LIMITS = { bytes: 400000, towns: 6, lines: 14 };
const SLUG = /^[a-z][a-z-]{1,40}$/;
const money = v => (typeof v === 'number' && isFinite(v) && Math.abs(v) <= 1e11 ? v : null);
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const usd = n => (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
const short = n => { const a = Math.abs(n), s = n < 0 ? '-' : ''; return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)} million` : `${s}$${Math.round(a).toLocaleString('en-US')}`; };
const NAMES = { 'new-kensington': 'New Kensington', arnold: 'Arnold', 'lower-burrell': 'Lower Burrell' };

// the site's file, read strictly: a town needs its year, its lines and totals that add up; anything else is dropped, nothing is worked out but sums
export function parseEconomy(text) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) throw new Error('the file is too large');
  const j = JSON.parse(text), towns = [];
  for (const [slug, t] of Object.entries(j && j.towns && typeof j.towns === 'object' ? j.towns : {}).slice(0, LIMITS.towns)) {
    if (!SLUG.test(slug) || !t || !t.finance) continue;
    const f = t.finance, year = Math.floor(clean.num(f.year, 1990, 2100));
    const line = (i, extra) => (i && money(i.v) !== null && i.v >= 0 ? Object.assign({ k: clean.text(i.k, 48), v: i.v }, extra(i)) : null);
    const rev = (Array.isArray(f.revenue_items) ? f.revenue_items : []).slice(0, LIMITS.lines).map(i => line(i, x => ({ tax: x.tax === 're' || x.tax === 'eit' ? x.tax : null }))).filter(Boolean);
    const exp = (Array.isArray(f.spending_items) ? f.spending_items : []).slice(0, LIMITS.lines).map(i => line(i, x => ({ fixed: x.fixed === true,
      per: x.per && money(x.per.v) && x.per.v > 0 && /^[a-z ]{2,20}$/.test(x.per.unit) ? { v: x.per.v, unit: x.per.unit } : null }))).filter(Boolean);
    if (!isFinite(year) || !rev.length || !exp.length) continue;
    const revenue = rev.reduce((s, i) => s + i.v, 0), spending = exp.reduce((s, i) => s + i.v, 0);
    if (Math.abs(revenue - (money(f.revenue) || 0)) > 10 || Math.abs(spending - (money(f.spending) || 0)) > 10) continue;
    const rates = {};
    for (const k of ['re', 'eit']) { const r = t.rates && t.rates[k]; const v = r && clean.num(r.v, 0.01, 200); if (isFinite(v) && rev.some(i => i.tax === k)) rates[k] = v; }
    rev.forEach(i => { if (i.tax && !(i.tax in rates)) i.tax = null; });
    const pn = t.pension || {}, c = t.census || {};
    towns.push({ slug, name: NAMES[slug] || clean.text(slug.replace(/-/g, ' '), 40), year, revenue, spending, rev, exp, rates,
      gf: money(f.general_fund_result), debt: money(t.debt && t.debt.v), debtYear: Math.floor(clean.num(t.debt && t.debt.year, 1990, 2100, year)),
      pension: money(pn.liability) && money(pn.assets) !== null ? { gap: pn.liability - pn.assets, ratio: clean.num(pn.funded_ratio, 0, 1000), year: Math.floor(clean.num(pn.year, 1990, 2100)) } : null,
      pop: (() => { const p = clean.num(c.population, 1, 10000000); return isFinite(p) ? Math.round(p) : null; })() });
  }
  return { compiled: /^\d{4}-\d{2}-\d{2}$/.test(String(j && j.about && j.about.compiled)) ? String(j.about.compiled) : '', towns };
}

export function mergeConfig(raw, extent) {
  const r = raw && typeof raw === 'object' ? raw : {};
  // (the world hands its extent as x0, x1, y0, y1 in data metres)
  const known = extent && [extent.x0, extent.x1, extent.y0, extent.y1].every(n => typeof n === 'number' && isFinite(n));
  const inMap = (x, y) => !known || (x >= extent.x0 && x <= extent.x1 && y >= extent.y0 && y <= extent.y1);
  const halls = (Array.isArray(r.halls) ? r.halls : DEFAULTS.halls).map(h => ({ slug: clean.text(h && h.slug, 40), x: clean.num(h && h.x, -100000, 100000), y: clean.num(h && h.y, -100000, 100000) }))
    .filter(h => SLUG.test(h.slug) && isFinite(h.x) && isFinite(h.y) && inMap(h.x, h.y)).slice(0, 6);
  const rel = (v, d) => (typeof v === 'string' && /^(\.\.\/){0,4}[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/?$/.test(v) ? v : d);
  return { enabled: r.enabled !== false, dataUrl: rel(r.dataUrl, DEFAULTS.dataUrl), guideUrl: rel(r.guideUrl, DEFAULTS.guideUrl), halls };
}

// "Run the city": the city's own lines, a tax line moved in step with its rate, a department moved by the share set; debt payments stay as they are
export function play(t, st) {
  let rev = 0, taxBase = 0, taxNew = 0, exp = 0;
  for (const r of t.rev) { let v = r.v; if (r.tax) { v = r.v * (st.tax[r.tax] / t.rates[r.tax]); taxBase += r.v; taxNew += v; } rev += v; }
  const expNew = t.exp.map((e, i) => { const v = e.fixed ? e.v : e.v * (1 + (st.exp[i] || 0) / 100); exp += v; return v; });
  return { rev, exp, bal: rev - exp, perRes: t.pop ? (taxNew - taxBase) / t.pop : 0, expNew };
}

export async function init(ext) {
  const el = ext.el;
  ext.loadCss(new URL('econ.css', import.meta.url).href);
  let raw = null;
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) raw = await r.json(); } catch (e) { /* no settings: the layer does not start */ }
  if (!raw) { ext.api.econ = { state: () => ({ enabled: false, reason: 'no settings' }) }; return; }
  const cfg = mergeConfig(raw, ext.world && ext.world.extent);
  if (!cfg.enabled) { ext.api.econ = { state: () => ({ enabled: false, reason: 'switched off' }) }; return; }
  let dataHref = '';
  try { const u = new URL(cfg.dataUrl, import.meta.url); if (u.origin === location.origin && /\.json$/.test(u.pathname) && !u.username && !u.password) dataHref = u.origin + u.pathname; } catch (e) { dataHref = ''; }
  const guideHref = new URL(cfg.guideUrl, import.meta.url).href;

  let data = null, status = { state: 'idle', error: '' }, loading = null, fed = false, isOpen = false, current = 0, st = null, timer = 0, opener = null, repainting = false, focused = false;

  function load() {
    if (loading) return loading;
    if (fed || data) return Promise.resolve();
    if (!dataHref) { status = { state: 'error', error: 'no address' }; return Promise.resolve(); }
    status = { state: 'loading', error: '' };
    loading = clean.fetchText(dataHref, { timeoutMs: 9000, allow: [], maxBytes: LIMITS.bytes, accept: 'application/json' })
      .then(t => take(t), e => { status = { state: 'error', error: clean.text(e && e.message ? e.message : String(e), 120) }; })
      .then(() => { loading = null; });
    return loading;
  }
  function take(text) {
    try { const d = parseEconomy(text); if (!d.towns.length) throw new Error('no city with its books'); data = d; status = { state: 'ok', error: '' }; }
    catch (e) { data = null; status = { state: 'error', error: clean.text(e && e.message ? e.message : String(e), 120) }; }
  }

  // ---- the way in: a button in the top bar, and a pin at each city hall on the map
  const topBtn = el('button', { class: 'nks-topbtn ec-topbtn', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'City money: the money clocks and Run the city' },
    el('span', { class: 'ec-top-long', text: 'City money' }), el('span', { class: 'ec-top-short', text: '$' }));
  topBtn.addEventListener('click', () => { if (isOpen) ext.closeSheet(); else open('', topBtn); });
  ext.dom.topActions.insertBefore(topBtn, ext.dom.topActions.firstChild);

  const host = el('div', { class: 'ec-pins' }); ext.root.append(host);
  const pins = cfg.halls.map(h => {
    const icon = ext.svg('pin', 22); icon.innerHTML = '<path d="M4 10l8-5 8 5"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8M4 20h16"/>';
    const label = 'City money: ' + (NAMES[h.slug] || h.slug);
    const b = el('button', { class: 'ec-pin', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': label, title: label }, icon);
    b.hidden = true; b.addEventListener('click', () => open(h.slug, b));
    host.append(b);
    return { h, b, rect: [0, 0, 0, 0], shown: false };
  });
  const chrome = [ext.root.querySelector('.nks-top'), ext.dom && ext.dom.top, ext.dom && ext.dom.bottom, ext.dom && ext.dom.controls, ext.dom && ext.dom.credit, ext.root.querySelector('.nks-timebtn'), ext.root.querySelector('.nks-hint'), ext.root.querySelector('.hub-clockchip')].filter(Boolean);
  const MOVING = '.pulse-pins button, .rec-pins button, .cv-pins button, .hub-pins button, .mk-chip, .hub-sheet:not([hidden]), .hub-card:not([hidden]), .hub-list:not([hidden]), .nks-dialog';
  ext.onFrame((camera, W, H) => {
    const out = [];
    const blockers = chrome.concat(Array.from(ext.root.querySelectorAll(MOVING))).map(n => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? [b.left - 4, b.top - 4, b.right + 4, b.bottom + 4] : null; }).filter(Boolean);
    for (const p of pins) {
      const q = ext.project(p.h.x, p.h.y, ext.ground(p.h.x, p.h.y) + 16);
      let ok = q.z < 1; const r = p.rect; r[0] = q.x - 22; r[1] = q.y - 44; r[2] = q.x + 22; r[3] = q.y;
      if (ok) ok = r[0] >= 4 && r[2] <= W - 4 && r[1] >= 4 && r[3] <= H - 4;
      for (let i = 0; ok && i < blockers.length; i++) if (hit(r, blockers[i])) ok = false;
      for (let i = 0; ok && i < out.length; i++) if (hit(r, out[i])) ok = false;
      if (ok) { p.b.style.transform = 'translate(' + r[0].toFixed(1) + 'px,' + r[1].toFixed(1) + 'px)'; out.push(r); }
      p.shown = ok; p.b.hidden = !ok;
    }
    return out.length ? out : null;
  });

  // ---- the card
  const yearShare = ms => { const d = new Date(ms), y = d.getFullYear(), a = new Date(y, 0, 1).getTime(), b = new Date(y + 1, 0, 1).getTime(); return (ms - a) / (b - a); };
  function town() { return data.towns[Math.min(current, data.towns.length - 1)]; }
  function fresh(t) { st = { slug: t.slug, tax: Object.assign({}, t.rates), exp: t.exp.map(() => 0) }; }

  function slider(id, label, min, max, step, value, onInput) {
    const out = el('output', { class: 'ec-out', for: id });
    const inp = el('input', { type: 'range', id, min: String(min), max: String(max), step: String(step), value: String(value) });
    inp.addEventListener('input', () => onInput(Number(inp.value)));
    return { node: el('label', { class: 'ec-slider', for: id }, el('span', { text: label }), out, inp), out };
  }

  function body() {
    const title = el('h2', { class: 'hub-card-title', tabindex: '-1', text: 'City money' });
    if (!data) {
      if (status.state !== 'error') return [title, el('p', { class: 'ec-lead', role: 'status', text: 'Reading the cities\' books...' })];
      const again = el('button', { class: 'ec-btn', type: 'button', text: 'Try again' });
      again.addEventListener('click', () => { status = { state: 'idle', error: '' }; show(); });
      return [title, el('p', { class: 'ec-lead', role: 'alert', text: 'The cities\' books could not be read just now.' }),
        el('div', { class: 'ec-actions' }, again, el('a', { class: 'ec-btn ec-btn-line', href: guideHref, text: 'Open City money in the guide' }))];
    }
    const t = town();
    if (!st || st.slug !== t.slug) fresh(t);
    const tabs = data.towns.length > 1 ? el('div', { class: 'ec-tabs', role: 'group', 'aria-label': 'City' }, ...data.towns.map((g, i) => {
      const b = el('button', { class: 'ec-tab', type: 'button', 'aria-pressed': i === current ? 'true' : 'false', text: g.name });
      b.addEventListener('click', () => { current = i; fresh(g); repaint(true); const h = cfg.halls.find(x => x.slug === g.slug); if (h) ext.flyToData({ x: h.x, y: h.y, dist: 650, heading: 0, pitch: 55 }, 1200); });
      return b;
    })) : null;

    // the clock
    const perSec = t.spending / (365 * 86400);
    const clockNum = el('p', { class: 'ec-clock', 'aria-live': 'off' });
    const tick = () => { clockNum.textContent = usd(t.spending * yearShare(ext.now())); };
    tick(); clearInterval(timer); timer = setInterval(tick, ext.reduced ? 5000 : 200);
    const facts = [
      ['Money in, ' + t.year, short(t.revenue)], ['Money out, ' + t.year, short(t.spending)],
      t.debt !== null ? ['Long-term debt, end of ' + t.debtYear, short(t.debt) + (t.pop ? ' (' + usd(t.debt / t.pop) + ' a resident)' : '')] : null,
      t.pension ? [t.pension.gap > 0 ? 'Pension shortfall, ' + t.pension.year : 'Pension cushion, ' + t.pension.year, short(Math.abs(t.pension.gap)) + (isFinite(t.pension.ratio) ? ' (' + t.pension.ratio + '% funded)' : '')] : null
    ].filter(Boolean);

    // the game
    const ledger = el('div', { class: 'ec-ledger', 'aria-live': 'polite' }), advice = el('ul', { class: 'ec-advice' });
    const barIn = el('span', { class: 'ec-bar-in' }), barOut = el('span', { class: 'ec-bar-out' });
    const outs = { tax: {}, exp: [] };
    const taxSliders = Object.keys(t.rates).map(k => {
      const base = t.rates[k], step = k === 'eit' ? 0.05 : 0.01, lo = Math.round(base * 0.5 / step) * step, hi = Math.round(base * 1.5 / step) * step;
      const s = slider('ec-t-' + k, k === 're' ? 'Property tax rate' : 'Earned income tax rate', lo.toFixed(2), hi.toFixed(2), step, st.tax[k], v => { st.tax[k] = v; update(); });
      outs.tax[k] = s.out; return s.node;
    });
    const expSliders = t.exp.map((e, i) => {
      if (e.fixed) { outs.exp.push(null); return el('p', { class: 'ec-fine', text: e.k + ': ' + short(e.v) + ', owed to lenders; it can\'t be cut.' }); }
      const s = slider('ec-e-' + i, e.k, -30, 30, 1, st.exp[i], v => { st.exp[i] = v; update(); });
      outs.exp.push(s.out); return s.node;
    });
    const reset = el('button', { class: 'ec-btn ec-btn-line', type: 'button', text: 'Start over' });
    reset.addEventListener('click', () => { fresh(t); repaint(true); });

    function update() {
      const r = play(t, st), base = t.revenue - t.spending;
      for (const k in outs.tax) outs.tax[k].textContent = k === 'eit' ? st.tax[k].toFixed(2) + '%' : st.tax[k].toFixed(2) + ' mills';
      outs.exp.forEach((o, i) => { if (o) o.textContent = (st.exp[i] > 0 ? '+' : '') + st.exp[i] + '%'; });
      ledger.replaceChildren(
        el('div', { class: 'ec-row' }, el('span', { text: 'Money in' }), el('b', { text: short(r.rev) })),
        el('div', { class: 'ec-row' }, el('span', { text: 'Money out' }), el('b', { text: short(r.exp) })),
        el('div', { class: 'ec-row ec-total ' + (r.bal >= 0 ? 'ec-pos' : 'ec-neg') }, el('span', { text: r.bal >= 0 ? 'Surplus' : 'Deficit' }), el('b', { text: short(Math.abs(r.bal)) })),
        t.pop ? el('div', { class: 'ec-row' }, el('span', { text: 'Taxes per resident, change' }), el('b', { text: (r.perRes >= 0 ? '+' : '') + usd(r.perRes) + ' a year' })) : null);
      const m = Math.max(r.rev, r.exp) || 1; barIn.style.width = (r.rev / m * 100).toFixed(1) + '%'; barOut.style.width = (r.exp / m * 100).toFixed(1) + '%';
      const lines = [];
      if (Math.abs(r.bal - base) < 1) lines.push(`These are ${t.name}'s ${t.year} books as reported: ${base >= 0 ? 'a surplus' : 'a deficit'} of ${short(Math.abs(base))}. Move a slider to see what changes.`);
      t.exp.forEach((e, i) => {
        if (e.fixed || !st.exp[i]) return;
        const d = r.expNew[i] - e.v; let s = `${e.k} ${d > 0 ? 'up' : 'down'} ${short(Math.abs(d))}.`;
        if (e.per) { const n = Math.abs(d) / e.per.v; if (n >= 0.5) s += ` At about ${short(e.per.v)} per ${e.per.unit}, roughly ${n.toFixed(1)} ${e.per.unit}${n.toFixed(1) === '1.0' ? '' : 's'} ${d > 0 ? 'added' : 'lost'}.`; }
        lines.push(s);
      });
      for (const k in t.rates) {
        if (st.tax[k] === t.rates[k]) continue;
        const item = t.rev.find(x => x.tax === k), d = item.v * (st.tax[k] / t.rates[k]) - item.v;
        lines.push(`The ${k === 're' ? 'property tax rate' : 'earned income tax rate'} goes from ${t.rates[k]} to ${st.tax[k].toFixed(2)}${k === 'eit' ? '%' : ' mills'}: about ${short(Math.abs(d))} ${d > 0 ? 'more' : 'less'} a year, if collections move in step.`);
      }
      if (t.debt && r.bal > 0) lines.push(`At this surplus, the ${short(t.debt)} in long-term debt would take about ${Math.ceil(t.debt / r.bal)} years to pay off.`);
      if (r.bal < 0) lines.push('A deficit has to come from savings, borrowing or next year\'s tax bill.');
      advice.replaceChildren(...lines.map(s => el('li', { text: s })));
    }
    update();

    return [
      title, tabs,
      el('p', { class: 'ec-label', text: t.name + ', spent so far this year' }), clockNum,
      el('p', { class: 'ec-fine', text: `At its ${t.year} pace of ${short(t.spending)} a year: about $${perSec.toFixed(2)} a second${t.pop ? ', ' + usd(t.spending / t.pop) + ' a resident' : ''}. The clock spreads that reported year across the calendar; it is not a live account.` }),
      el('dl', { class: 'ec-facts' }, ...facts.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v })))),
      el('h3', { class: 'ec-h', text: 'Run the city' }),
      el('p', { class: 'ec-lead', text: 'Move the tax rates and the department budgets and see whether the books balance. It starts from the city\'s own reported year: a way to see the trade-offs, not a forecast.' }),
      ledger, el('div', { class: 'ec-bars', 'aria-hidden': 'true' }, barIn, barOut), advice,
      taxSliders.length ? el('p', { class: 'ec-label', text: 'Taxes' }) : null, ...taxSliders,
      el('p', { class: 'ec-label', text: 'Spending' }), ...expSliders,
      el('div', { class: 'ec-actions' }, reset, el('a', { class: 'ec-btn', href: guideHref, text: 'All three cities, five years, and the sources' })),
      el('p', { class: 'ec-fine', text: 'Source: each city\'s annual financial report to the Pennsylvania Department of Community and Economic Development, the state\'s tax register and its pension audits, as the NK15068 guide publishes them' + (data.compiled ? ' (compiled ' + data.compiled + ')' : '') + '. Money in and out leave out borrowing and money moved between a city\'s own funds.' })
    ];
  }

  function setFocus(on) { if (on === focused) return; focused = on; if (ext.bus && typeof ext.bus.emit === 'function') ext.bus.emit('map:focus', on ? 'record' : null); }
  function paint(keepFocus) {
    ext.openSheet([el('p', { class: 'hub-eyebrow', text: 'The site\'s record' })].concat(body()), { label: 'City money', focus: keepFocus ? false : undefined, onClose: closed });
    if (keepFocus) { const b = ext.root.querySelector('.hub-sheet .ec-tab[aria-pressed="true"]'); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } }
  }
  function repaint(keepFocus) { repainting = true; try { paint(keepFocus); } finally { repainting = false; } }
  function closed() {
    if (repainting) return;
    isOpen = false; clearInterval(timer); timer = 0; ext.hash.set('money', null); setFocus(false);
    const o = opener; opener = null; if (o && !o.hidden) { try { o.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } }
  }
  function show() { if (!data) load().then(() => { if (isOpen) repaint(false); }); repaint(false); }
  function open(slug, from) {
    opener = from || null; isOpen = true; ext.hash.set('money', '1');
    const pick = () => { if (slug && data) { const i = data.towns.findIndex(g => g.slug === slug); if (i >= 0) current = i; } };
    pick(); show(); setFocus(true);
    if (slug && !data) (loading || Promise.resolve()).then(() => { if (isOpen && data) { pick(); repaint(false); } });
  }

  // Not in the Live list since 2026-12-11: the list holds four sections (pulse/ui.js) and they go to the police blotter,
  // crashes, crime numbers and Valley sports. City money keeps its own ways in: the top-bar button and the city hall pins.

  const api = {
    open: slug => open(typeof slug === 'string' ? slug : '', null), close: () => { if (isOpen) ext.closeSheet(); }, isOpen: () => isOpen,
    state: () => ({ enabled: true, open: isOpen, status: Object.assign({}, status), dataUrl: dataHref, guideUrl: guideHref, current, towns: data ? data.towns.map(t => t.slug) : [], game: st ? JSON.parse(JSON.stringify(st)) : null }),
    pins: () => pins.map(p => ({ slug: p.h.slug, x: p.h.x, y: p.h.y, shown: p.shown }))
  };
  if (ext.localHost) api.setData = text => { fed = true; take(String(text)); return !!data; };
  ext.api.econ = api;

  const asked = () => { const v = ext.hash.get('money'); return v !== null && v !== undefined; };
  if (asked()) open('', null);
  addEventListener('hashchange', () => { if (asked() && !isOpen) open('', null); });
}
