// PART 3 of 5 (interaction): the frame around the storefront.
// Top bar, notices, hints, loading screen, and the wiring between the panel, the list view,
// the commerce step and (when there is one) the 3D view.
import { el, coarsePointer, trapTab } from '../util.js';
import { createPanel } from './panel.js';
import { createCatalog } from './catalog.js';
import { createPagePanel } from './pages.js';
import { openCommerce } from '../commerce/actions.js';

function hubBackUrl() {
  try {
    const v = new URLSearchParams(location.search).get('hub'); if (!v) return '';
    const u = new URL(v, location.href); return u.origin === location.origin ? u.href : '';
  } catch (e) { return ''; }
}

export function createShell(root, business, inventory) {
  let view = null;            // the 3D view, once it is running
  let order = inventory.products.map(p => p.id);  // walk order for Previous / Next
  let slotLabels = new Map();
  let currentId = null;
  let currentPage = null;     // the page of the business's site that is open, if any
  let credits = business.credits.slice();   // who made what (models, art), shown under "?"
  let lookCtl = null;         // { times: [{id, label}], current(), set(id) } when the space has a time of day to choose
  let returnFocus = null;     // the list card that opened the panel, so closing the panel can put the focus back on it
  const pageById = new Map(business.pages.map(p => [p.id, p]));
  const pageOrder = business.pages.map(p => p.id);

  root.classList.add('nks-root');
  root.replaceChildren();

  // ---- loading screen
  const bar = el('div', { class: 'nks-loading-bar' }, el('i'));
  const loadText = el('p', { class: 'nks-loading-text', text: 'Opening the store' });
  const listInstead = el('button', { class: 'nks-link', type: 'button', text: 'Browse the list instead', onclick: () => listOnly('chosen') });
  const loading = el('div', { class: 'nks-loading' },
    el('p', { class: 'nks-loading-name', text: business.name }),
    business.tagline ? el('p', { class: 'nks-loading-tag', text: business.tagline }) : null,
    bar, loadText, listInstead);

  // ---- stage for the 3D canvas
  const stage = el('div', { class: 'nks-stage' });
  const fade = el('div', { class: 'nks-fade' });
  const tip = el('div', { class: 'nks-tip', hidden: true });

  // ---- top bar
  // A visitor who came from the NK15068 map (the address says ?hub=<the map's address>) gets a back arrow to it; the address must be on this same site.
  const fromHub = hubBackUrl(), backUrl = fromHub || business.homeUrl;
  const listBtn = el('button', { class: 'nks-topbtn nks-listbtn', type: 'button', text: 'List', 'aria-label': 'Show all ' + business.itemNounPlural + ' as a list', onclick: () => toggleCatalog() });
  const helpBtn = el('button', { class: 'nks-topbtn nks-helpbtn', type: 'button', text: '?', 'aria-label': 'How to move around', onclick: () => showHelp() });
  // switches between walking around and the angled overview of the whole place (shown once the view says it has one)
  const viewBtn = el('button', { class: 'nks-topbtn nks-viewbtn', type: 'button', text: 'Overview', hidden: true, 'aria-pressed': 'false', onclick: () => toggleOverview() });
  // The pill over the 3D view says in one line what this page is. When a longer notice stands behind it, the pill is a button that shows it.
  const pillText = business.noticeShort || business.notice || (inventory.placeholder ? 'Sample inventory' : '');
  const top = el('header', { class: 'nks-top' },
    // (no referrer: the address of a private preview is not passed on to the page the back arrow leads to)
    backUrl ? el('a', { class: 'nks-home', href: backUrl, rel: 'noopener', referrerpolicy: 'no-referrer', 'aria-label': fromHub ? 'Back to the map' : business.homeLabel, text: '←' }) : null,
    el('div', { class: 'nks-id' },
      el('h1', { class: 'nks-name', text: business.name }),
      business.tagline ? el('p', { class: 'nks-tagline', text: business.tagline }) : null,
      // on a phone, while a panel covers the pill, this line takes the tagline's place: the name is never on screen without what this page is
      pillText ? el('p', { class: 'nks-tagline nks-tagline-note', text: pillText }) : null),
    el('div', { class: 'nks-top-actions' }, viewBtn, listBtn, helpBtn));
  const fullNotice = business.notice || '';
  // (a pill that only has the long notice to show is still a button, so what its one line cuts off can be read)
  const notice = !pillText ? null
    : fullNotice
      ? el('button', { class: 'nks-notice nks-notice-btn', type: 'button', text: pillText, 'aria-label': 'About this page: ' + pillText, onclick: () => showNotice() })
      : el('p', { class: 'nks-notice', text: pillText });
  const hint = el('p', { class: 'nks-hint', hidden: true });
  // the business's own mark on its prices ("*Fees Not Disclosed") is on every 3D price tag, so the view itself says what the mark means;
  // the business's viewNote (for example "3D cars are stand-ins") says what is not what it looks like, in the same small pill
  const marked = new Set(inventory.products.filter(p => p.priceMark).map(p => p.priceNote));
  const legendText = [marked.size === 1 ? [...marked][0] : '', business.viewNote].filter(Boolean).join(' · ');
  const legend = legendText ? el('p', { class: 'nks-legend', text: legendText }) : null;
  // the loading screen says what the page is too, so the dealer's name is never on screen without it
  if (pillText) loading.insertBefore(el('p', { class: 'nks-loading-note', text: pillText }), bar);

  root.append(...[stage, fade, top, notice, legend, hint, tip, loading].filter(Boolean));

  const panel = createPanel(root, {
    business, inventory,
    onClose: () => clear(),
    onStep: dir => step(dir),
    onAction: (product, variant) => openCommerce(root, business, product, variant)
  });
  const pagePanel = business.pages.length ? createPagePanel(root, {
    business,
    onClose: () => clear(),
    onStep: dir => stepPage(dir)
  }) : null;
  const catalog = createCatalog(root, {
    business, inventory, notice: fullNotice || pillText, pill: pillText,
    // opened from the list with the keyboard or a screen reader: remember the card, so closing the panel puts the focus back where it was
    onPick: id => { const opener = document.activeElement; if (view) catalog.hide(); select(id, { focus: true, opener }); },
    onPage: id => { const opener = document.activeElement; if (view) catalog.hide(); openPage(id, { focus: true, opener }); },
    onClose: () => catalog.hide()
  });

  // ---- selection
  function select(id, opts = {}) {
    const product = inventory.byId.get(id);
    if (!product) return false;
    currentId = id; currentPage = null;
    root.classList.remove('nks-page-open');
    if (opts.opener) returnFocus = opts.opener;
    if (pagePanel) pagePanel.close();
    const index = order.indexOf(id);
    panel.open(product, { index: Math.max(0, index), total: order.length, slotLabel: slotLabels.get(id) || '', focus: opts.focus });
    if (view) view.focus(id);
    setHash(id);
    hideHint();
    return true;
  }
  // a page of the business's own site (apply, warranty, hours...)
  function openPage(id, opts = {}) {
    const page = pageById.get(id);
    if (!page || !pagePanel) return false;
    currentPage = id; currentId = null;
    root.classList.add('nks-page-open');        // (on a phone the price legend stays in view while a page is open: the panel of a page does not explain the * on the tags)
    if (opts.opener) returnFocus = opts.opener;
    panel.close();
    pagePanel.open(page, { index: Math.max(0, pageOrder.indexOf(id)), total: pageOrder.length, focus: opts.focus });
    if (view) view.focusPage(id);
    setHash(null, id);
    hideHint();
    return true;
  }
  function clear() {
    const back = returnFocus; returnFocus = null;
    const hadPanel = panel.isOpen() || (pagePanel && pagePanel.isOpen());
    root.classList.remove('nks-page-open');
    currentId = null; currentPage = null;
    panel.close();
    if (pagePanel) pagePanel.close();
    if (view) view.clearFocus();
    setHash(null);
    // a panel that was opened from the list gives the focus back to the card it came from (or, when the list is hidden, to the List button)
    if (back && hadPanel) {
      const usable = document.contains(back) && !back.closest('[hidden]') && back.getClientRects().length;
      const target = usable ? back : (listBtn.hidden ? null : listBtn);
      if (target && target.focus) target.focus({ preventScroll: true });
    }
  }
  function step(dir) {
    if (!order.length) return;
    const i = order.indexOf(currentId);
    select(order[(i + dir + order.length) % order.length]);
  }
  function stepPage(dir) {
    if (!pageOrder.length) return;
    const i = pageOrder.indexOf(currentPage);
    openPage(pageOrder[(i + dir + pageOrder.length) % pageOrder.length]);
  }
  function setHash(id, pageId) {
    const tail = id ? '#item=' + encodeURIComponent(id) : pageId ? '#page=' + encodeURIComponent(pageId) : '';
    try { history.replaceState(null, '', location.pathname + location.search + tail); } catch (e) { /* file: pages may refuse */ }
  }
  function fromHash() {
    const m = /[#&]item=([^&]+)/.exec(location.hash), g = /[#&]page=([^&]+)/.exec(location.hash);
    // the address is typed by anyone: a broken escape in it must not throw
    const dec = s => { try { return decodeURIComponent(s); } catch (e) { return ''; } };
    if (m) select(dec(m[1]));
    else if (g) openPage(dec(g[1]));
  }

  // ---- walking around or the overview of the whole place
  function toggleOverview() {
    if (!view || !view.hasOverview) return;
    view.setMode(view.mode() === 'overview' ? 'walk' : 'overview');
  }
  function modeChanged(mode) {
    const over = mode === 'overview';
    viewBtn.textContent = over ? 'Walk' : 'Overview';
    viewBtn.setAttribute('aria-pressed', over ? 'true' : 'false');
    viewBtn.setAttribute('aria-label', over ? 'Go back to walking around' : 'See the whole place from above at an angle');
    root.classList.toggle('nks-overview', over);
    hideHint();
    showHint();
  }

  // ---- list view
  function toggleCatalog() {
    if (catalog.isOpen()) catalog.hide(); else catalog.show({ focus: !coarsePointer() });
  }
  function listOnly(reason) {
    if (view) return;
    loading.remove();
    root.classList.add('nks-no3d');
    listBtn.hidden = true; helpBtn.hidden = true; viewBtn.hidden = true;
    const why = {
      'no-webgl': 'This device cannot show the 3D store, so here is everything in it as a list.',
      'failed': 'The 3D store could not start here, so here is everything in it as a list.',
      'chosen': ''
    }[reason] || '';
    if (why) catalog.addNote(why);   // inside the list, which covers everything else
    catalog.show({ only: true });
    listOnlyMode = true;
  }
  let listOnlyMode = false;

  // ---- hints and help
  let hintTimer = 0;
  function showHint() {
    // pins are mentioned only when the space really has some (a store can have pages and no pins)
    const hasPins = view && view.info ? view.info.pages.length > 0 : business.pages.length > 0;
    const touch = coarsePointer(), tap = touch ? 'Tap' : 'Click', pins = hasPins ? ', or a round pin to open one of the business\'s pages' : '';
    const over = view && view.mode && view.mode() === 'overview';
    hint.textContent = over
      ? 'Drag to turn the place. ' + (touch ? 'Pinch' : 'Scroll') + ' to zoom. ' + tap + ' ' + article(business.itemNoun) + ' to see it' + pins + '.'
      : business.hint || ('Drag to look around. ' + tap + ' the ground to walk. ' + tap + ' ' + article(business.itemNoun) + ' to see it' + pins + '.');
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(hideHint, 9000);
  }
  function hideHint() { hint.hidden = true; }
  // a round button that steps through the times of day (the same choice as under "?"): the look is the first thing to try on a demo
  let timeBtn = null;
  const SUN = '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>';
  const TIME_ICON = {
    day: SUN,
    golden: '<path d="M5 17a7 7 0 0 1 14 0"/><path d="M2.5 17h19M12 5.5v2.6M5.2 8.6l1.8 1.8M18.8 8.6L17 10.4"/>',
    dusk: '<path d="M6.5 17a5.5 5.5 0 0 1 11 0"/><path d="M2.5 17h19M4 20.5h16"/><path d="M16.5 4.5l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7z"/>',
    night: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.3 6.3 0 0 0 10.5 10.5z"/>'
  };
  function paintTime() {
    const t = lookCtl.times.find(x => x.id === lookCtl.current()) || lookCtl.times[0];
    timeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (TIME_ICON[t.id] || SUN) + '</svg><span>' + t.label + '</span>';
    timeBtn.setAttribute('aria-label', 'Time of day: ' + t.label + '. Tap to change it.');
  }
  function addTimeButton() {
    if (timeBtn || !lookCtl || lookCtl.times.length < 2) return;
    timeBtn = el('button', { class: 'nks-timebtn', type: 'button', onclick: () => { const ids = lookCtl.times.map(t => t.id), i = ids.indexOf(lookCtl.current()); lookCtl.set(ids[(i + 1) % ids.length]); paintTime(); } });
    paintTime(); root.append(timeBtn);
  }
  // the place's name, big, for a few seconds after you arrive (a street line under it when the business gives an address)
  function zoneLine() {
    const a = business.contact && business.contact.address ? String(business.contact.address).split(',').slice(0, 2).join(',').trim() : '';
    return a || business.tagline || '';
  }
  function showZone(title, sub) {
    if (!title) return;
    const z = el('div', { class: 'nks-zone', 'aria-hidden': 'true' }, el('div', { class: 'nks-zone-title', text: title }), sub ? el('div', { class: 'nks-zone-sub', text: sub }) : null);
    root.append(z); setTimeout(() => z.remove(), 5600);
    // On a phone the hint wraps to three lines and stands where the title would: lift the title above the hint box, by its measured size
    // (on a wide screen the hint is a single low line and the title is already clear of it, so nothing moves).
    try {
      if (!hint.hidden) {
        const rr = root.getBoundingClientRect(), hr = hint.getBoundingClientRect();
        const need = rr.bottom - hr.top + 14, now = parseFloat(getComputedStyle(z).bottom) || 0;
        if (hr.height > 0 && need > now) z.style.bottom = Math.ceil(need) + 'px';
      }
    } catch (e) { /* the CSS position stands */ }
  }
  function article(noun) { return (/^[aeiou]/i.test(noun) ? 'an ' : 'a ') + noun; }

  function showHelp() {
    const close = () => { wrap.remove(); helpBtn.focus(); };
    const rows = [
      ['Look around', 'Drag with a finger or the mouse.'],
      ['Walk', 'Tap or click the ground. On a keyboard: arrow keys or W A S D.'],
      ['See ' + article(business.itemNoun), 'Tap or click it. Use the arrows in the panel to go to the next one.'],
      (view && view.info ? view.info.pages.length > 0 : business.pages.length > 0) ? ['Open a page', 'Tap or click a round pin to open one of the business\'s pages (the pins hang above the building; the name shows on the pin nearest the middle of the view).'] : null,
      view && view.hasOverview ? ['Overview', 'The Overview button at the top shows the whole place from above at an angle; the same button then says Walk. Drag to turn it, pinch or scroll to zoom.'] : null,
      ['Zoom', 'Pinch, or use the mouse wheel.'],
      ['Find something fast', 'Open the list (top right) and search.']
    ].filter(Boolean);
    const dl = el('dl', { class: 'nks-help' });
    for (const [k, v] of rows) dl.append(el('dt', { text: k }), el('dd', { text: v }));
    // the time of day, when the space has one (the choice is kept in this browser)
    if (lookCtl) {
      const group = el('div', { class: 'nks-times', role: 'group', 'aria-label': 'Time of day' });
      const paint = () => { for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.time === lookCtl.current())); };
      for (const t of lookCtl.times) group.append(el('button', { class: 'nks-chip', type: 'button', text: t.label, 'data-time': t.id, onclick: () => { lookCtl.set(t.id); paint(); if (timeBtn) paintTime(); } }));   // (the round button at the corner says the new time too)
      paint();
      dl.append(el('dt', { text: 'Time of day' }), el('dd', {}, group));
    }
    // the business's own details, when its settings give them
    const info = [business.contact.address, business.contact.hours, business.contact.phone].filter(Boolean);
    const visit = info.length ? el('div', { class: 'nks-visit' }, el('h4', { text: 'Visit ' + business.name }), info.map(t => el('p', { text: t }))) : null;
    const thanks = credits.length ? el('div', { class: 'nks-visit nks-credits' }, el('h4', { text: 'Credits' }), credits.map(t => el('p', { text: t }))) : null;
    const aboutThis = fullNotice ? el('p', { class: 'nks-dialog-notice', text: fullNotice }) : null;
    const box = el('div', { class: 'nks-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How to move around' },
      el('h3', { text: 'How to move around' }), dl, aboutThis, visit, thanks,
      el('div', { class: 'nks-dialog-actions' }, el('button', { class: 'nks-btn nks-primary', type: 'button', text: 'Got it', onclick: close })));
    const wrap = el('div', { class: 'nks-dialog-wrap', onclick: e => { if (e.target === wrap) close(); } }, box);
    wrap.addEventListener('keydown', e => trapTab(box, e));
    root.append(wrap);
    focusDialog(box);
  }
  // The focus goes to the dialog itself, not to its last button: a button at the foot of a tall dialog would scroll it to the end and
  // hide the heading and the first lines. A screen reader starts at the heading; Tab then reaches the first control.
  function focusDialog(box) {
    box.setAttribute('tabindex', '-1');
    box.focus({ preventScroll: true });
    box.scrollTop = 0;
  }

  // the longer notice behind the pill: what this page is, and what it is not
  function showNotice() {
    const prevFocus = document.activeElement;
    const close = () => { wrap.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
    const box = el('div', { class: 'nks-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'About this page' },
      el('h3', { text: 'About this page' }),
      el('p', { class: 'nks-dialog-notice', text: fullNotice }),
      el('div', { class: 'nks-dialog-actions' }, el('button', { class: 'nks-btn nks-primary', type: 'button', text: 'Got it', onclick: close })));
    const wrap = el('div', { class: 'nks-dialog-wrap', onclick: e => { if (e.target === wrap) close(); } }, box);
    wrap.addEventListener('keydown', e => trapTab(box, e));
    root.append(wrap);
    focusDialog(box);
  }

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    // Escape closes a help or notice dialog (the Ask dialog closes itself)
    const dlg = root.querySelector('.nks-dialog-wrap');
    if (dlg) { const b = dlg.querySelector('.nks-dialog-actions button'); if (b) b.click(); return; }
    if (catalog.isOpen() && !listOnlyMode) catalog.hide();
    else if (panel.isOpen() || (pagePanel && pagePanel.isOpen())) clear();
  });
  window.addEventListener('hashchange', fromHash);

  return {
    stage, tip,
    setProgress(fraction, label) {
      bar.firstChild.style.width = Math.round(Math.min(1, Math.max(0, fraction)) * 100) + '%';
      if (label) loadText.textContent = label;
    },
    // called by the 3D view when it is ready
    attachView(v, info = {}) {
      view = v;
      if (info.order && info.order.length) order = info.order.concat(order.filter(id => !info.order.includes(id)));
      if (info.slotLabels) slotLabels = info.slotLabels;
      if (info.credits && info.credits.length) credits = credits.concat(info.credits.filter(c => !credits.includes(c)));
      lookCtl = info.look || null;
      if (lookCtl) addTimeButton();
      viewBtn.hidden = !v.hasOverview;
      loading.classList.add('nks-loading-done');
      setTimeout(() => loading.remove(), 500);
      showHint();
      if (info.zone) showZone(business.name, zoneLine());   // after the hint, so the title can stand clear of the hint's box
    },
    // credits are added when the thing they credit is actually in use (for example when a real car model has replaced a stand-in)
    addCredits(list) { for (const c of Array.isArray(list) ? list : []) if (c && !credits.includes(c)) credits.push(c); },
    listOnly,
    isListOnly: () => listOnlyMode,
    fromHash,
    select, clear, openPage,
    modeChanged,
    pickedInView: id => select(id, { fromView: true }),
    pickedPageInView: id => openPage(id, { fromView: true }),
    interacted: hideHint,
    current: () => currentId,
    currentPage: () => currentPage,
    // black dip used when stepping through a door
    fadeThrough(fn) {
      fade.classList.add('nks-fade-on');
      // the black dip always ends, even if what runs behind it fails
      setTimeout(() => { try { fn(); } finally { requestAnimationFrame(() => fade.classList.remove('nks-fade-on')); } }, 180);
    },
    showTip(text, x, y) {
      if (!text) { tip.hidden = true; return; }
      tip.textContent = text; tip.hidden = false;
      tip.style.transform = 'translate(' + Math.round(x + 14) + 'px,' + Math.round(y + 14) + 'px)';
    },
    panelOpen: () => panel.isOpen() || !!(pagePanel && pagePanel.isOpen()),
    // the parts of the page that lie over the 3D view, as [left, top, right, bottom] in client pixels: the name block, the buttons,
    // the notice pill and the price legend. The 3D view fades a pin that would show through one of them.
    obstacles() {
      const out = [];
      for (const n of [top.querySelector('.nks-home'), top.querySelector('.nks-id'), top.querySelector('.nks-top-actions'), notice, legend]) {
        if (!n || n.hidden) continue;
        const r = n.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out.push([r.left, r.top, r.right, r.bottom]);
      }
      return out;
    },
    // how much of the 3D view the panel covers: on the right (wide screens) or at the bottom (phones)
    insets() {
      const open = panel.isOpen() ? panel : pagePanel && pagePanel.isOpen() ? pagePanel : null;
      if (!open) return { right: 0, bottom: 0 };
      const r = open.el.getBoundingClientRect();
      return r.width < root.clientWidth - 2 ? { right: r.width, bottom: 0 } : { right: 0, bottom: r.height };
    }
  };
}
