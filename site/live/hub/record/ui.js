// NK15068 Record, part 3: the sheet. Two lists (the police blotter and the serious crashes), each with its filters, and one card for each entry.
// All words go in as text; every link is checked by lib/clean.js first; nothing here builds HTML. The sheet says on every screen that this is the site's record and not live.
import * as clean from '../lib/clean.js';
import { icon, markerName } from './layer.js';
import { CAT_LABEL } from './data.js';

const DOT = ' ' + String.fromCharCode(0xb7) + ' ';
// (own keys only: a link that names "constructor" as a list must find nothing here)
export const SECTIONS = Object.assign(Object.create(null), { blotter: { label: 'Police blotter', type: 'incident', back: 'Police blotter' }, crashes: { label: 'Serious crashes', type: 'crash', back: 'Serious crashes' } });
export const WORDS = {
  notLive: 'Not live',
  e911: 'Not an emergency service and not an official record. For an emergency call 911.',
  // (whose promise it is: the site writes the summaries; the map shows them as they are and cannot read them for names)
  blotterLead: 'Incidents as the NK15068 site lists them. The site writes these summaries without naming a suspect, a victim or a line officer; tell us if you find a name. An arrest or a charge is not a conviction.',
  blotterAbout: 'They are a sample, not every police call. A location is rounded to its block, an intersection or a named place. An incident known only by its street or by a named place is listed without a pin.',
  blotterCard: 'A report by a news outlet, a notice from the police or a prosecutor, or a public database, as the NK15068 site summarises it: not an official record, and not live. An arrest or a charge is not a conviction.',
  blotterMarker: 'The marker stands on the middle of the block or on the intersection, never on an address.',
  blotterPlace: 'The place is named only to say where it happened. The report is not about the place or the people who run it.',
  crashLead: 'Crashes that killed or seriously injured someone, as police reported them to PennDOT and as the NK15068 site lists them.',
  crashCard: 'From PennDOT crash data (police-reported fatal and suspected-serious-injury crashes), as the NK15068 site lists it. Not live.',
  crashMarker: 'The marker stands where the record places the crash.',
  quiet: 'While this list is open, business names and sponsors\' names and messages are hidden on the map. A sponsor\'s square and a live incident stay.',
  formPublic: 'That form is public on GitHub and needs a free account: do not put a name, a phone number or an address in it.',
  reading: 'Reading the record of the NK15068 site...',
  failed: 'The record of the NK15068 site could not be read just now.'
};
const pinShort = r => (r.pin ? '' : r.outside ? 'outside the 3D map' : r.type === 'incident' && r.precision === 'place' && isFinite(r.px) ? 'named place, no pin' : r.type === 'incident' && r.precision === 'street' && isFinite(r.px) ? 'street only, no pin' : 'no pin');
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// d: { data() -> the parsed record or null, status() -> { state: 'idle' | 'loading' | 'ok' | 'error', readAt }, all(section), rows(section), filters(), setFilters(patch),
//      now(), tz, site, onSelect(id | ''), onSection(key), onOpen(), onClosed(), flyTo(row), backToLive (a function, or null), retry(), opener() }
export function makeUi(ext, d) {
  const el = ext.el;
  let body = null, open = false, view = 'list', section = 'blotter', openId = '', spot = null, opener = null, lastSig = '';
  const tz = () => d.tz || 'America/New_York';
  const clock = ms => clean.when(ms, tz(), { hour: 'numeric', minute: '2-digit' }) + (tz() === 'America/New_York' ? ' ET' : '');
  const link = (href, label, cls) => el('a', { class: cls || 'rec-link', href, target: '_blank', rel: 'noopener noreferrer' }, label);
  // a page of the NK15068 site itself (the site's address comes from the map's settings; with none, no link is made)
  const sitePage = (path, hash) => { const base = clean.url(d.site && d.site.domain, { max: 120 }); if (!base) return ''; try { const u = new URL(path, base); if (hash) u.hash = hash; return u.href; } catch (e) { return ''; } };
  const siteHost = () => clean.host(clean.url(d.site && d.site.domain, { max: 120 })) || 'the NK15068 site';
  const backBtn = (label, fn) => { const b = el('button', { class: 'rec-back', type: 'button' }, el('span', { class: 'rec-back-arrow', 'aria-hidden': 'true', text: String.fromCharCode(0x2039) }), el('span', { text: label })); b.addEventListener('click', fn); return b; };
  const head = sub => el('p', { class: 'hub-eyebrow' }, sub + ' ', el('span', { class: 'rec-tag', text: WORDS.notLive }));
  function chip(label, pressed, fn, key) { const c = el('button', { class: 'rec-f', type: 'button', text: label, 'aria-pressed': pressed ? 'true' : 'false', 'data-key': key || '' }); c.addEventListener('click', fn); return c; }
  function correction(r) {
    const href = clean.reportHref(d.site, 'Correction: record ' + r.id, 'Entry: ' + markerName(r) + ' (' + r.id + ')\n\nWhat is wrong:\n');
    // (the site's public correction form is the only way in until the site has its own contact page: the card says that it is public, right where the link is)
    let publicForm = false; try { publicForm = !!href && href.indexOf('https:') === 0 && new URL(href).host !== location.host; } catch (e) { publicForm = false; }
    if (href) return el('p', { class: 'rec-fine' }, el('a', Object.assign({ class: 'rec-link', href, text: 'Report a mistake in this entry' }, href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})), publicForm ? ' ' + WORDS.formPublic : '');
    return el('p', { class: 'rec-fine', text: 'Wrong or out of date? The contact address for corrections is not set up yet.' });
  }

  // ---- the list
  function tabs() {
    // (only the lists the owner has switched on; with one list there is nothing to choose and no row of tabs)
    const keys = d.sections ? d.sections() : Object.keys(SECTIONS);
    if (keys.length < 2) return null;
    const g = el('div', { class: 'rec-tabs', role: 'group', 'aria-label': 'Which record' });
    for (const key of keys) g.append(chip(SECTIONS[key].label, key === section, () => { if (key !== section) d.onSection(key); }, 'section-' + key));
    return g;
  }
  function filterBar() {
    const f = d.filters(), all = d.all(section), bar = el('div', { class: 'rec-filters' });
    if (section === 'blotter') {
      const win = el('div', { class: 'rec-frow', role: 'group', 'aria-label': 'How far back' });
      win.append(chip('Last ' + (f.monthsDefault % 12 === 0 ? plural(f.monthsDefault / 12, 'year', 'years') : f.monthsDefault + ' months'), f.months > 0, () => d.setFilters({ months: f.monthsDefault }), 'win-recent'),
        chip('All years', f.months === 0, () => d.setFilters({ months: 0 }), 'win-all'));
      const inWin = d.rows(section, { cat: '' }), cats = el('div', { class: 'rec-frow', role: 'group', 'aria-label': 'Kind of incident' });
      cats.append(chip('All ' + inWin.length, !f.cat, () => d.setFilters({ cat: '' }), 'cat-all'));
      for (const c of Object.keys(CAT_LABEL)) cats.append(chip(CAT_LABEL[c] + ' ' + inWin.filter(r => r.cat === c).length, f.cat === c, () => d.setFilters({ cat: c }), 'cat-' + c));
      bar.append(win, cats);
    } else {
      const yrs = all.length ? [Math.min(...all.map(r => r.yr)), Math.max(...all.map(r => r.yr))] : null;
      const win = el('div', { class: 'rec-frow', role: 'group', 'aria-label': 'How far back' });
      win.append(chip(yrs ? f.sinceDefault + ' to ' + yrs[1] : 'Recent years', f.sinceYear > 0, () => d.setFilters({ sinceYear: f.sinceDefault }), 'win-recent'),
        chip(yrs ? 'All years, ' + yrs[0] + ' to ' + yrs[1] : 'All years', f.sinceYear === 0, () => d.setFilters({ sinceYear: 0 }), 'win-all'),
        chip('Fatal only', !!f.fatalOnly, () => d.setFilters({ fatalOnly: !f.fatalOnly }), 'fatal'));
      bar.append(win);
    }
    return bar;
  }
  function row(r) {
    const title = r.type === 'crash' ? r.kindLabel + DOT + r.col : r.kindLabel + DOT + r.label;
    const meta = [r.dateText, r.town, r.type === 'crash' ? r.near : '', pinShort(r)].filter(Boolean).join(DOT);
    const b = el('button', { class: 'hub-row rec-row', type: 'button', 'data-id': r.id, 'aria-label': title + ', ' + meta },
      el('span', { class: 'hub-row-dot rec-kind rec-kind-' + r.type + (r.type === 'crash' && r.fatal > 0 ? ' rec-kind-fatal' : '') }, icon(r.type, 18)),
      el('span', { class: 'hub-row-text' }, el('b', { text: title }), el('small', { text: meta })));
    b.addEventListener('click', () => openItem(r.id, { fly: true }));
    return b;
  }
  function results() {
    let rows = d.rows(section); if (spot) rows = rows.filter(r => spot.ids.has(r.id));
    const out = []; let year = 0;
    for (const r of rows) { if (r.yr !== year) { year = r.yr; out.push(el('h3', { class: 'rec-year', text: String(year) })); } out.push(row(r)); }
    if (!rows.length) out.push(el('p', { class: 'rec-empty', text: spot ? 'Nothing at this spot matches the filters.' : 'No entries match these filters.' }));
    return out;
  }
  function statusLine() {
    const rec = d.data(), st = d.status();
    return el('p', { class: 'rec-fine rec-status', text: 'The site\'s record' + (rec && rec.generated ? ' is dated ' + rec.generated : ' gives no date') + '.' + (st.readAt ? ' Read here at ' + clock(st.readAt) + '.' : '') });
  }
  function blotterFoot(rec) {
    const all = d.all('blotter'), towns = new Map(); let y0 = Infinity;
    for (const r of all) { towns.set(r.town, (towns.get(r.town) || 0) + 1); y0 = Math.min(y0, r.yr); }
    const counts = [...towns.entries()].filter(e => e[0]).sort((a, b) => b[1] - a[1]).map(e => e[1] + ' in ' + e[0]).join(', ');
    const full = sitePage('crime/blotter/'), figures = sitePage('crime/');
    return [
      el('h3', { class: 'rec-year', text: 'About this list' }),
      el('p', { class: 'rec-fine', text: plural(all.length, 'incident', 'incidents') + (isFinite(y0) ? ' since ' + y0 : '') + (counts ? ' (' + counts + ')' : '') + '. ' + WORDS.blotterAbout }),
      rec.info.incidentsHeld ? el('p', { class: 'rec-fine', text: plural(rec.info.incidentsHeld, 'entry', 'entries') + ' of the site\'s record ' + (rec.info.incidentsHeld === 1 ? 'is' : 'are') + ' not shown here: the words hold what looks like ' + [...new Set(rec.info.held)].join(' or ') + '.' }) : null,
      statusLine(),
      full ? el('p', { class: 'rec-fine' }, link(full, 'The full police blotter on ' + siteHost())) : null,
      figures ? el('p', { class: 'rec-fine' }, link(figures, 'Crime figures by year on ' + siteHost())) : null
    ];
  }
  function crashFoot(rec) {
    const page = sitePage('crashes/'), yrs = rec.crashYears, out = [el('h3', { class: 'rec-year', text: 'About this list' })];
    if (rec.crashTotals.length) {
      const t = el('table', { class: 'rec-table' }, el('caption', { text: 'Totals' + (yrs ? ' for ' + yrs[0] + ' to ' + yrs[1] : '') + ', summed from PennDOT\'s yearly counts' + (rec.crashSource.unmapped ? ' (they include ' + plural(rec.crashSource.unmapped, 'crash', 'crashes') + ' with no recorded location)' : '') }),
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Town' }), el('th', { scope: 'col', text: 'Crashes' }), el('th', { scope: 'col', text: 'Killed' }), el('th', { scope: 'col', text: 'Seriously injured' }))));
      const tb = el('tbody', {});
      for (const x of rec.crashTotals.slice(0, 8)) tb.append(el('tr', {}, el('th', { scope: 'row', text: x.town }), el('td', { text: String(x.crashes) }), el('td', { text: String(x.fatal) }), el('td', { text: String(x.serious) })));
      t.append(tb); out.push(t);
    }
    if (rec.crashSource.notes) out.push(el('p', { class: 'rec-fine', text: rec.crashSource.notes }));
    out.push(statusLine());
    if (page) out.push(el('p', { class: 'rec-fine' }, link(page, 'The crash page on ' + siteHost())));
    if (rec.crashSource.url) out.push(el('p', { class: 'rec-fine' }, link(rec.crashSource.url, 'The data the site used (' + (clean.host(rec.crashSource.url) || 'source') + ')')));
    return out;
  }
  function buildList() {
    const S = SECTIONS[section], rec = d.data(), st = d.status(), out = [];
    // (the word "Live" does not stand over a list that is not live: the button says Back, and says where to for a screen reader)
    if (d.backToLive) { const b = backBtn('Back', d.backToLive); b.setAttribute('aria-label', 'Back to the Live list'); out.push(b); }
    out.push(head('From the NK15068 site'), el('h2', { class: 'hub-card-title', id: 'rec-title', 'data-autofocus': '', text: S.label }), tabs());
    if (!rec) {
      if (st.state === 'error') {
        const again = el('button', { class: 'nks-btn rec-again', type: 'button', text: 'Try again' }); again.addEventListener('click', () => d.retry());
        const page = sitePage(section === 'blotter' ? 'crime/blotter/' : 'crashes/');
        out.push(el('p', { class: 'rec-empty', role: 'status', text: WORDS.failed }), el('p', {}, again), page ? el('p', { class: 'rec-fine' }, link(page, 'It is on ' + siteHost())) : null);
      } else out.push(el('p', { class: 'rec-empty', role: 'status', text: WORDS.reading }));
      out.push(el('p', { class: 'rec-911', text: WORDS.e911 }));
      return out.filter(Boolean);
    }
    out.push(el('p', { class: 'rec-lead', text: section === 'blotter' ? WORDS.blotterLead : WORDS.crashLead }));
    if (spot) {
      const clear = el('button', { class: 'rec-spot-clear', type: 'button', text: 'Show everything' }); clear.addEventListener('click', () => { spot = null; showList(); });
      out.push(el('div', { class: 'rec-spot', role: 'note' }, el('span', { text: 'Showing ' + spot.label }), clear));
    } else out.push(filterBar());
    out.push(el('div', { class: 'rec-results' }, ...results()), el('p', { class: 'rec-fine', text: WORDS.quiet }), ...(section === 'blotter' ? blotterFoot(rec) : crashFoot(rec)), el('p', { class: 'rec-911', text: WORDS.e911 }));
    return out.filter(Boolean);
  }

  // ---- one card
  function buildDetail(r) {
    const rec = d.data(), S = SECTIONS[section], out = [backBtn(spot ? 'Back to ' + spot.label : S.back, () => showList(openId))];
    const where = (r.type === 'crash' ? (r.near ? r.near.charAt(0).toUpperCase() + r.near.slice(1) : '') : r.label);
    const noPin = r.pin ? null : el('p', { class: 'rec-fine rec-nopin', text: 'No marker on the map: ' + r.pinNote + '.' });
    if (r.type === 'incident') {
      const page = sitePage('crime/blotter/', 'inc-' + r.siteId);
      out.push(head('Police blotter' + DOT + r.catLabel), el('h2', { class: 'hub-card-title', text: r.kindLabel }),
        el('p', { class: 'rec-where', text: [where, r.town].filter(Boolean).join(', ') }), el('p', { class: 'rec-when', text: r.dateText }), noPin,
        r.summary ? el('p', { class: 'rec-summary', text: r.summary }) : null,
        r.cut ? el('p', { class: 'rec-fine rec-nopin', text: 'This entry is long: read it on the site.' }) : null,
        r.precision === 'place' ? el('p', { class: 'rec-fine', text: WORDS.blotterPlace }) : null,
        r.src ? el('p', { class: 'rec-source', text: 'Source: ' + r.srcName }) : el('p', { class: 'rec-source rec-muted', text: 'The record gives no link to the source.' }),
        r.src ? el('p', {}, link(r.src, 'Read at ' + (clean.host(r.src) || 'the source'), 'nks-btn rec-readbtn')) : null,
        page ? el('p', { class: 'rec-fine' }, link(page, 'This entry on ' + siteHost())) : null,
        el('p', { class: 'rec-fine', text: WORDS.blotterCard + (r.pin ? ' ' + WORDS.blotterMarker : '') + (rec && rec.generated ? ' The site\'s record is dated ' + rec.generated + '.' : '') }), correction(r));
    } else {
      const page = sitePage('crashes/');
      out.push(head('PennDOT crash record'), el('h2', { class: 'hub-card-title', text: r.kindLabel }),
        el('p', { class: 'rec-where', text: [where, r.town].filter(Boolean).join(', ') }), el('p', { class: 'rec-when', text: r.dateText }), noPin,
        el('dl', { class: 'rec-facts' }, el('dt', { text: 'Collision' }), el('dd', { text: r.col }), el('dt', { text: 'Killed' }), el('dd', { text: String(r.fatal) }), el('dt', { text: 'Seriously injured' }), el('dd', { text: String(r.serious) })),
        el('p', { class: 'rec-source', text: 'Source: PennDOT crash data, police-reported' }),
        page ? el('p', {}, link(page, 'The crash page on ' + siteHost(), 'nks-btn rec-readbtn')) : null,
        r.near ? el('p', { class: 'rec-fine', text: 'The street names are the nearest ones on this map. The record gives a point, not a street.' }) : null,
        el('p', { class: 'rec-fine', text: WORDS.crashCard + (r.pin ? ' ' + WORDS.crashMarker : '') + (rec && rec.generated ? ' The site\'s record is dated ' + rec.generated + '.' : '') }), correction(r));
    }
    out.push(el('p', { class: 'rec-911 rec-911-small', text: WORDS.e911 }));
    return out.filter(Boolean);
  }

  // ---- opening, switching, closing
  function mount(nodes, focusSel) {
    const fresh = !body || !body.isConnected || !ext.sheetOpen();
    if (fresh) { const a = document.activeElement; opener = a && a !== document.body && a !== ext.canvas ? a : (d.opener ? d.opener() : null); body = el('div', { class: 'rec-sheet' }); }
    body.replaceChildren(...nodes);
    // (the sheet's own name follows the list it shows, also after a switch from one list to the other)
    const named = body.closest('.hub-sheet'); if (named) named.setAttribute('aria-label', SECTIONS[section].label + ', the record of the NK15068 site');
    if (fresh) {
      open = true;
      ext.openSheet(body, { label: SECTIONS[section].label + ', the record of the NK15068 site', onClose: closed });
      const sh = body.closest('.hub-sheet'); if (sh) sh.classList.add('rec-open');
      d.onOpen();
    } else {
      body.scrollTop = 0;
      const f = focusSel ? body.querySelector(focusSel) : null, h = f || body.querySelector('h2');
      if (h) { if (!h.hasAttribute('tabindex') && h.tagName !== 'BUTTON') h.tabIndex = -1; try { h.focus({ preventScroll: false }); } catch (e) { /* the focus stays where it was */ } }
    }
  }
  const sigOf = () => { const st = d.status(), rec = d.data(), f = d.filters(); return [section, view, openId, spot ? spot.label : '', st.state, rec ? rec.generatedSort + ':' + rec.incidents.length + ':' + rec.crashes.length : '-', f.months, f.cat, f.sinceYear, f.fatalOnly ? 1 : 0].join('|'); };
  function showList(focusId) {
    view = 'list'; openId = ''; d.onSelect(spot ? spot.id : '');
    mount(buildList(), focusId ? '[data-id="' + CSS.escape(focusId) + '"]' : null); lastSig = sigOf();
    ext.hash.set('record', section);
  }
  function openItem(id, o = {}) {
    const r = d.all(section).find(x => x.id === id) || d.all(section === 'blotter' ? 'crashes' : 'blotter').find(x => x.id === id);
    if (!r) return false;
    if (SECTIONS[section].type !== r.type) { section = r.type === 'crash' ? 'crashes' : 'blotter'; d.onSection(section, { quiet: true }); }
    // (an entry the filters leave out, reached by a link: the filters are taken off, so its marker is on the map)
    if (!d.rows(section).some(x => x.id === id)) d.setFilters({ months: 0, cat: '', sinceYear: 0, fatalOnly: false }, { quiet: true });
    view = 'detail'; openId = id;
    mount(buildDetail(r)); lastSig = sigOf();
    d.onSelect(id); ext.hash.set('record', id);
    if (o.fly !== false && r.pin) d.flyTo(r);
    return true;
  }
  function openSpot(e) {
    // (entries that share one spot, or markers that stood too close to tell apart at this zoom: the map then moves in, which parts them)
    spot = { id: e.id, ids: new Set(e.items.map(i => i.id)), label: plural(e.items.length, 'entry', 'entries') + (e.joined ? ' around here' : ' at this spot') };
    showList(); if (e.items[0]) d.flyTo(e.items[0]);
    return true;
  }
  function closed() {
    const was = open; open = false; body = null; spot = null; view = 'list'; openId = '';
    const sh = document.querySelector('.hub-sheet.rec-open'); if (sh) sh.classList.remove('rec-open');
    ext.hash.set('record', null); d.onClosed();
    if (!was) return;
    const back = opener && opener.isConnected && opener.getClientRects().length > 0 ? opener : (d.opener ? d.opener() : null);
    // (the map's own Escape handling moves the focus to the picture right after a sheet closes: this runs after that, so what opened the sheet gets the focus back)
    Promise.resolve().then(() => { if (!ext.sheetOpen() && back && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } });
  }
  return {
    open(key) { if (SECTIONS[key]) section = key; spot = null; showList(); },
    openItem, openSpot,
    setSection(key) { if (SECTIONS[key]) section = key; },
    // the data arrived, failed, or a filter changed: the open view is built again only when what it shows has changed
    refresh() {
      if (!open || !body || !body.isConnected || !ext.sheetOpen()) return;
      if (sigOf() === lastSig) return;
      // what had the focus keeps it after the view is built again (the title, a filter chip that was pressed, a row), so a keyboard or screen-reader visitor stays where they were
      const keep = document.activeElement, mine = !!keep && body.contains(keep);
      const sel = !mine ? '' : keep.tagName === 'H2' ? 'h2' : keep.getAttribute('data-key') ? '[data-key="' + CSS.escape(keep.getAttribute('data-key')) + '"]' : keep.getAttribute('data-id') ? '[data-id="' + CSS.escape(keep.getAttribute('data-id')) + '"]' : '';
      const r = view === 'detail' ? d.all(section).find(x => x.id === openId) : null;
      if (r) body.replaceChildren(...buildDetail(r)); else { view = 'list'; openId = ''; body.replaceChildren(...buildList()); }
      lastSig = sigOf();
      const again = sel ? body.querySelector(sel) : null;
      if (again) { if (again.tagName === 'H2') again.tabIndex = -1; try { again.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } }
    },
    close() { if (open && ext.sheetOpen()) ext.closeSheet(); },
    isOpen: () => open && !!body && body.isConnected && ext.sheetOpen(),
    section: () => section,
    state: () => ({ open: open && ext.sheetOpen(), view, section, openId, spot: spot ? spot.label : '', spotIds: spot ? [...spot.ids] : [] })
  };
}
