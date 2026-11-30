// NK15068 the numbers at their place (the "civic" layer): the site's own crime numbers, shown at the police stations they belong to.
// The numbers are the ones the NK15068 site publishes in its file /data/safety.json (FBI Uniform Crime Reporting counts by department and year). The map reads that
// file from the site itself, and only when a visitor opens the card. It shows the counts as they are and works out nothing new from them.
// While the card is open the map is in "record mode" (the bus message map:focus): sponsors' names and messages, the sponsor car and the names of businesses step back.
import * as clean from '../lib/clean.js';

export const DEFAULTS = { enabled: true, dataUrl: '../../../data/safety.json', crimeUrl: '../../crime/', years: 6,
  stations: [{ agency: 'New Kensington Police Department', x: -461.1, y: 98.1 }, { agency: 'Arnold Police Department', x: -505.1, y: 1408.4 }] };
export const LIMITS = { bytes: 1500000, agencies: 8 };
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const count = v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 10000000 && Math.floor(v) === v ? v : null);
const NAME = /^[A-Za-z][A-Za-z .'-]{2,79}$/;

// the site's file, read strictly: a department needs a plain name and at least one year in which it reported all twelve months; a number that is not a whole
// number of a sensible size drops its year. Nothing is worked out here: the counts are the site's own.
export function parseCrime(text, maxYears = 6) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) throw new Error('the file is too large');
  const j = JSON.parse(text);
  const fbi = j && j.fbi && Array.isArray(j.fbi.agencies) ? j.fbi.agencies : [], pol = j && j.policing && Array.isArray(j.policing.agencies) ? j.policing.agencies : [];
  const agencies = [];
  for (const a of fbi.slice(0, LIMITS.agencies)) {
    const name = clean.text(a && a.agency, 80); if (!NAME.test(name)) continue;
    const years = [];
    for (const y of Array.isArray(a.years) ? a.years : []) {
      if (!y || y.months_reported !== 12) continue;
      const year = count(y.year), violent = count(y.violent), property = count(y.property);
      if (year === null || year < 1990 || year > 2100 || violent === null || property === null) continue;
      years.push({ year, violent, property, population: count(y.population) });
    }
    if (!years.length) continue;
    years.sort((p, q) => p.year - q.year);
    const p = pol.find(x => x && clean.text(x.name, 80) === name) || {}, officers = count(p.officers), officersYear = count(p.officers_year);
    agencies.push({ name, municipality: clean.text(a.municipality, 40) || name, covers: clean.text(p.covers, 80), address: clean.text(p.address, 80),
      officers: officers !== null && officers <= 5000 ? officers : null, officersYear: officersYear !== null && officersYear >= 1990 && officersYear <= 2100 ? officersYear : null,
      years: years.slice(-Math.max(1, maxYears)), firstYear: years[0].year, lastYear: years[years.length - 1].year });
  }
  return { generated: /^\d{4}-\d{2}-\d{2}$/.test(String(j && j.generated)) ? String(j.generated) : '', agencies };
}

export function mergeConfig(raw, extent) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const known = extent && [extent.x0, extent.yTop, extent.w, extent.h].every(n => typeof n === 'number' && isFinite(n));
  const inMap = (x, y) => !known || (x >= extent.x0 && x <= extent.x0 + extent.w && y <= extent.yTop && y >= extent.yTop - extent.h);
  const stations = (Array.isArray(r.stations) ? r.stations : DEFAULTS.stations).map(s => ({ agency: clean.text(s && s.agency, 80), x: clean.num(s && s.x, -100000, 100000), y: clean.num(s && s.y, -100000, 100000) }))
    .filter(s => NAME.test(s.agency) && isFinite(s.x) && isFinite(s.y) && inMap(s.x, s.y)).slice(0, 6);
  const crimeUrl = typeof r.crimeUrl === 'string' && /^(\.\.\/){0,4}[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/?$/.test(r.crimeUrl) ? r.crimeUrl : DEFAULTS.crimeUrl;
  return { enabled: r.enabled !== false, dataUrl: typeof r.dataUrl === 'string' ? r.dataUrl : DEFAULTS.dataUrl, crimeUrl, years: Math.floor(clean.num(r.years, 1, 12, DEFAULTS.years)), stations };
}

export async function init(ext) {
  const el = ext.el;
  ext.loadCss(new URL('civic.css', import.meta.url).href);
  let raw = null;
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) raw = await r.json(); } catch (e) { /* no settings: the layer does not start */ }
  if (!raw) { ext.api.civic = { state: () => ({ enabled: false, reason: 'no settings' }) }; return; }
  const cfg = mergeConfig(raw, ext.world && ext.world.extent);
  if (!cfg.enabled) { ext.api.civic = { state: () => ({ enabled: false, reason: 'switched off' }) }; return; }
  let dataHref = '';
  try { const u = new URL(cfg.dataUrl, import.meta.url); if (u.origin === location.origin && /\.json$/.test(u.pathname) && !u.username && !u.password) dataHref = u.origin + u.pathname; } catch (e) { dataHref = ''; }
  const crimeHref = new URL(cfg.crimeUrl, import.meta.url).href;

  let data = null, status = { state: 'idle', readAt: 0, error: '' }, loading = null, isOpen = false, current = 0, focused = false, opener = null, wanted = '', repainting = false, fed = false;

  function load() {
    if (loading) return loading;
    if (fed) return Promise.resolve();   // (a test has handed the layer its file: nothing is asked of the network)
    if (data && ext.now() - status.readAt < 3600000) return Promise.resolve();
    if (!dataHref) { status = { state: 'error', readAt: 0, error: 'no address' }; return Promise.resolve(); }
    status = Object.assign({}, status, { state: 'loading' });
    loading = clean.fetchText(dataHref, { timeoutMs: 9000, allow: [], maxBytes: LIMITS.bytes, accept: 'application/json' })
      .then(t => { take(t); }, e => { status = { state: 'error', readAt: 0, error: clean.text(e && e.message ? e.message : String(e), 120) }; })
      .then(() => { loading = null; });
    return loading;
  }
  function take(text) {
    try { const d = parseCrime(text, cfg.years); if (!d.agencies.length) throw new Error('no department with a full year'); data = d; status = { state: 'ok', readAt: ext.now(), error: '' }; }
    catch (e) { data = null; status = { state: 'error', readAt: 0, error: clean.text(e && e.message ? e.message : String(e), 120) }; }
  }

  // ---- the pins: one at each police station that is on the map
  const host = el('div', { class: 'cv-pins' }); ext.root.append(host);
  const pins = cfg.stations.map(s => {
    const icon = ext.svg('pin', 22); icon.innerHTML = '<path d="M12 3l7 3v5c0 4.6-3 8.3-7 10-4-1.7-7-5.4-7-10V6z"/><path d="M9.5 14.5v-2M12 14.5v-5M14.5 14.5v-3.5"/>';
    const b = el('button', { class: 'cv-pin', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'Crime numbers: ' + s.agency, title: 'Crime numbers: ' + s.agency }, icon);
    b.hidden = true; b.addEventListener('click', () => open(s.agency, b));
    host.append(b);
    return { s, b, rect: [0, 0, 0, 0], shown: false };
  });
  // A pin may stand over the name of a street or a business (the station's own name is right there), but never on a button, another layer's pin or an open panel.
  const chrome = [ext.root.querySelector('.nks-top'), ext.dom && ext.dom.top, ext.dom && ext.dom.bottom, ext.dom && ext.dom.controls, ext.dom && ext.dom.credit, ext.root.querySelector('.nks-timebtn'), ext.root.querySelector('.nks-hint'), ext.root.querySelector('.hub-clockchip')].filter(Boolean);
  const MOVING = '.pulse-pins button, .rec-pins button, .hub-pins button, .mk-chip, .hub-sheet:not([hidden]), .hub-card:not([hidden]), .hub-list:not([hidden]), .nks-dialog';
  ext.onFrame((camera, W, H) => {
    const out = [];
    const blockers = chrome.concat(Array.from(ext.root.querySelectorAll(MOVING))).map(n => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? [b.left - 4, b.top - 4, b.right + 4, b.bottom + 4] : null; }).filter(Boolean);
    for (const p of pins) {
      const q = ext.project(p.s.x, p.s.y, ext.ground(p.s.x, p.s.y) + 16);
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
  const fmt = n => (n === null || n === undefined ? '' : n.toLocaleString('en-US'));
  function setFocus(on) { if (on === focused) return; focused = on; if (ext.bus && typeof ext.bus.emit === 'function') ext.bus.emit('map:focus', on ? 'record' : null); }
  function body() {
    if (status.state === 'loading' || (status.state === 'idle' && !data)) return [el('h2', { class: 'hub-card-title', tabindex: '-1', text: 'Crime numbers' }), el('p', { class: 'cv-lead', role: 'status', text: 'Reading the site\'s numbers...' })];
    if (!data) {
      const again = el('button', { class: 'cv-btn', type: 'button', text: 'Try again' });
      again.addEventListener('click', () => { status = { state: 'idle', readAt: 0, error: '' }; show(); });
      return [el('h2', { class: 'hub-card-title', tabindex: '-1', text: 'Crime numbers' }), el('p', { class: 'cv-lead', role: 'alert', text: 'The site\'s crime numbers could not be read just now.' }),
        el('div', { class: 'cv-actions' }, again, el('a', { class: 'cv-btn cv-btn-line', href: crimeHref, text: 'Open the Crime page of NK15068' }))];
    }
    const a = data.agencies[Math.min(current, data.agencies.length - 1)];
    const tabs = data.agencies.length > 1 ? el('div', { class: 'cv-tabs', role: 'group', 'aria-label': 'Department' }, ...data.agencies.map((g, i) => {
      const t = el('button', { class: 'cv-tab', type: 'button', 'aria-pressed': i === current ? 'true' : 'false', text: g.municipality });
      t.addEventListener('click', () => { current = i; repaint(true); const st = cfg.stations.find(s => s.agency === g.name); if (st) ext.flyToData({ x: st.x, y: st.y, dist: 700, heading: 0, pitch: 55 }, 1200); });
      return t;
    })) : null;
    const onMap = cfg.stations.some(s => s.agency === a.name);
    const rows = a.years.slice().reverse().map(y => el('tr', {}, el('th', { scope: 'row', text: String(y.year) }), el('td', { text: fmt(y.violent) }), el('td', { text: fmt(y.property) }), el('td', { text: fmt(y.population) })));
    return [
      el('h2', { class: 'hub-card-title', tabindex: '-1', text: a.name }),
      el('p', { class: 'cv-sub', text: [a.covers ? 'Covers the ' + a.covers.replace(/^the /i, '') + '.' : '', a.address, onMap ? '' : 'Its station is outside or at the edge of this map.'].filter(Boolean).join(' ') }),
      tabs,
      el('p', { class: 'cv-lead', text: 'Crimes this department reported to the FBI, by year.' }),
      el('table', { class: 'cv-table' }, el('caption', { text: 'Reported crimes, ' + a.years[0].year + ' to ' + a.lastYear }),
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Year' }), el('th', { scope: 'col', text: 'Violent' }), el('th', { scope: 'col', text: 'Property' }), el('th', { scope: 'col', text: 'Residents' }))),
        el('tbody', {}, ...rows)),
      el('p', { class: 'cv-note', text: 'Violent crimes are murder, rape, robbery and aggravated assault. Property crimes are burglary, theft and vehicle theft. A year is listed only when the department reported all twelve months.' }),
      el('p', { class: 'cv-note', text: 'These are reports to the police, not convictions. In a small town a few cases move the numbers a lot.' }),
      a.officers !== null ? el('p', { class: 'cv-note', text: 'Officers: ' + fmt(a.officers) + (a.officersYear ? ' (' + a.officersYear + ')' : '') + '.' }) : null,
      el('div', { class: 'cv-actions' }, el('a', { class: 'cv-btn', href: crimeHref, text: 'Every year since ' + a.firstYear + ', and the sources' })),
      el('p', { class: 'cv-fine', text: 'Source: FBI Uniform Crime Reporting data, as the NK15068 site publishes it' + (data.generated ? ' (its file of ' + data.generated + ')' : '') + '. While this card is open, sponsors and the names of businesses are hidden on the map.' })
    ];
  }
  function paint(keepFocus) {
    ext.openSheet([el('p', { class: 'hub-eyebrow', text: 'The site\'s record' })].concat(body()), { label: 'Crime numbers', focus: keepFocus ? false : undefined, onClose: closed });
    if (keepFocus) { const t = ext.root.querySelector('.hub-sheet .cv-tab[aria-pressed="true"]'); if (t) { try { t.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } }
  }
  // (openSheet closes the sheet that is there before it puts up the new one: when that sheet is this card being drawn again, nothing has been closed)
  function repaint(keepFocus) { repainting = true; try { paint(keepFocus); } finally { repainting = false; } }
  function closed() {
    if (repainting) return;
    isOpen = false; ext.hash.set('crime', null);
    const o = opener; opener = null; if (o && !o.hidden) { try { o.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } }
    // the map leaves record mode, unless the site's other record (the blotter or the crash list) has just taken the sheet over: then it keeps the mode for itself
    setTimeout(() => { if (isOpen) return; let other = false; try { other = !!(ext.api.record && ext.api.record.state && ext.api.record.state().open); } catch (e) { other = false; } if (other) { focused = false; return; } setFocus(false); }, 0);
  }
  function show() {
    if (!data || ext.now() - status.readAt >= 3600000) load().then(() => { if (isOpen) repaint(false); });
    repaint(false);
  }
  function open(agency, from) {
    opener = from || null; wanted = '';
    if (agency) { const i = data ? data.agencies.findIndex(g => g.name === agency) : -1; if (i >= 0) current = i; else wanted = agency; }
    isOpen = true; ext.hash.set('crime', '1');
    show();
    focused = false; setFocus(true);   // (after the sheet is up: a list of the record that was open has just let go of the mode)
    if (wanted) (loading || Promise.resolve()).then(() => { if (data && wanted && isOpen) { const i = data.agencies.findIndex(g => g.name === wanted); wanted = ''; if (i >= 0 && i !== current) { current = i; repaint(false); } } });
  }

  // the way in from the Live list: one more button among its chips (the live layer offers "addSection")
  const pulse = ext.api.pulse;
  if (pulse && typeof pulse.addSection === 'function') pulse.addSection({ key: 'crime', label: 'Crime numbers', open: () => open('', null) });

  const api = {
    open: agency => open(typeof agency === 'string' ? agency : '', null), close: () => { if (isOpen) ext.closeSheet(); }, isOpen: () => isOpen,
    state: () => ({ enabled: true, open: isOpen, status: Object.assign({}, status), dataUrl: dataHref, crimeUrl: crimeHref, current, agencies: data ? data.agencies.map(g => ({ name: g.name, years: g.years.map(y => y.year), firstYear: g.firstYear })) : [], generated: data ? data.generated : '' }),
    pins: () => pins.map(p => ({ agency: p.s.agency, x: p.s.x, y: p.s.y, shown: p.shown, rect: p.rect.slice() }))
  };
  // for the tests, and only on a computer's own address: hand the layer a file as text
  if (ext.localHost) api.setData = text => { fed = true; take(String(text)); return !!data; };
  ext.api.civic = api;

  // a link that opens the card: #crime
  const asked = () => { const v = ext.hash.get('crime'); return v !== null && v !== undefined; };
  if (asked()) open('', null);
  addEventListener('hashchange', () => { if (asked() && !isOpen) open('', null); });
}
