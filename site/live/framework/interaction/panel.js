// PART 3 of 5 (interaction): the product panel.
// Photo, name, price, sizes or other variants, condition, details, and the main action.
// It is plain HTML and works the same with or without the 3D view.
import { el, money, clamp } from '../util.js';
import { monthlyPayment } from '../commerce/actions.js';

export function createPanel(host, { business, inventory, onClose, onStep, onAction }) {
  let product = null, variant = null, imageIndex = 0, slotLabel = '';
  const fmt = v => money(v, business.currency, business.locale);

  // photos may be linked from the business's own site: send no referrer with the request
  const photo = el('img', { class: 'nks-photo-img', alt: '', referrerpolicy: 'no-referrer' });
  const photoEmpty = el('div', { class: 'nks-photo-empty', text: 'No photo yet' });
  const thumbs = el('div', { class: 'nks-thumbs' });
  const photoBox = el('div', { class: 'nks-photo' }, photo, photoEmpty);
  const sample = el('p', { class: 'nks-sample', text: 'Sample inventory. Not real stock.' });
  const brand = el('p', { class: 'nks-brand' });
  const title = el('h2', { class: 'nks-title', id: 'nks-panel-title', tabindex: '-1' });
  const sub = el('p', { class: 'nks-sub' });
  const price = el('span', { class: 'nks-price' });
  const cond = el('span', { class: 'nks-cond' });
  const status = el('span', { class: 'nks-status' });
  const priceNote = el('p', { class: 'nks-price-note' });                 // for example "*Fees not disclosed", as the business shows it
  const source = el('p', { class: 'nks-source', text: business.sourceNote, hidden: !business.sourceNote });   // where and when the price was read
  const sizesLabel = el('p', { class: 'nks-label' });
  const sizes = el('div', { class: 'nks-sizes', role: 'radiogroup' });
  const finance = el('div', { class: 'nks-finance' });
  const specs = el('dl', { class: 'nks-specs' });
  const desc = el('p', { class: 'nks-desc' });
  const features = el('details', { class: 'nks-features' });
  const act = el('button', { class: 'nks-btn nks-primary nks-act', type: 'button', onclick: () => product && onAction(product, variant) });
  // "Copy link" makes no sense on a page that is only open on this computer (a preview), so it is left out there
  const onlyHere = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(location.hostname) || location.protocol === 'file:';
  const share = el('button', { class: 'nks-btn nks-ghost', type: 'button', text: 'Copy link', hidden: onlyHere, onclick: copyLink });
  const count = el('span', { class: 'nks-count' });
  const prev = el('button', { class: 'nks-step', type: 'button', 'aria-label': 'Previous ' + business.itemNoun, onclick: () => onStep(-1) }, '‹');
  const next = el('button', { class: 'nks-step', type: 'button', 'aria-label': 'Next ' + business.itemNoun, onclick: () => onStep(1) }, '›');
  const closeBtn = el('button', { class: 'nks-panel-close', type: 'button', 'aria-label': 'Close', onclick: () => onClose() }, '×');

  const scroll = el('div', { class: 'nks-panel-scroll' },
    photoBox, thumbs, sample, brand, title, sub,
    el('div', { class: 'nks-price-row' }, price, cond, status), priceNote, source,
    sizesLabel, sizes, finance, specs, features, desc);
  // what this page is, in the part of the panel that never scrolls (on a phone the pill over the view is hidden while a panel is open)
  const footNote = business.noticeShort || business.notice
    ? el('p', { class: 'nks-source nks-foot-note', text: business.noticeShort || business.notice })
    : null;
  const foot = el('div', { class: 'nks-panel-foot' }, footNote,
    el('div', { class: 'nks-panel-actions' }, act, share),
    el('div', { class: 'nks-panel-nav' }, prev, count, next));
  const panel = el('aside', { class: 'nks-panel', role: 'dialog', 'aria-labelledby': 'nks-panel-title', hidden: true }, closeBtn, scroll, foot);
  host.append(panel);

  // a photo that will not load says so (the box stays, so the layout does not jump)
  photo.addEventListener('error', () => { photo.hidden = true; photoBox.classList.remove('nks-photo-tall'); photoEmpty.textContent = 'Photo unavailable'; photoEmpty.hidden = false; });
  // a photo taken upright (a phone held in portrait) gets a taller frame so it is not shrunk to a stripe
  photo.addEventListener('load', () => { photo.hidden = false; photoEmpty.hidden = true; photoBox.classList.toggle('nks-photo-tall', photo.naturalHeight > photo.naturalWidth * 1.1); });

  function copyLink() {
    const url = location.href.split('#')[0] + '#item=' + encodeURIComponent(product.id);
    const done = ok => { share.textContent = ok ? 'Link copied' : 'Copy failed'; setTimeout(() => { share.textContent = 'Copy link'; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => done(true), () => done(false));
    else done(false);
  }

  function showImage(i) {
    imageIndex = clamp(i, 0, Math.max(0, product.images.length - 1));
    const src = product.images[imageIndex];
    if (src) { photoEmpty.hidden = true; photo.hidden = false; photo.src = src; photo.alt = product.title; }
    else { photo.removeAttribute('src'); photo.hidden = true; photoBox.classList.remove('nks-photo-tall'); photoEmpty.textContent = 'No photo yet'; photoEmpty.hidden = false; }
    [...thumbs.children].forEach((t, k) => t.setAttribute('aria-current', k === imageIndex ? 'true' : 'false'));
  }

  function renderVariant() {
    const v = variant;
    price.textContent = v && v.price != null ? fmt(v.price) + (product ? product.priceMark : '') : 'Price on request';
    cond.textContent = v && v.condition ? v.condition : '';
    cond.hidden = !cond.textContent;
    const st = v ? v.status : 'available';
    status.textContent = st === 'sold' ? 'Sold' : st === 'reserved' ? 'Reserved' : '';
    status.hidden = !status.textContent;
    act.disabled = st === 'sold';
    act.textContent = st === 'sold' ? 'Sold' : business.commerce.label;
    [...sizes.children].forEach(b => b.setAttribute('aria-checked', b.dataset.sku === (v && v.sku) ? 'true' : 'false'));
    renderFinance();
    renderSpecs();
  }

  function renderFinance() {
    finance.replaceChildren();
    const f = business.commerce.finance, v = variant;
    finance.hidden = !(f && v && v.price != null && v.price >= 2000 && v.status !== 'sold');
    if (finance.hidden) return;
    let down = Math.min(f.downPayment, v.price), term = f.termMonths;
    const out = el('strong', { class: 'nks-finance-amount' });
    const line = el('span', { class: 'nks-finance-line' });
    const update = () => {
      out.textContent = fmt(Math.round(monthlyPayment(v.price, down, f.apr, term))) + ' / month';
      line.textContent = 'with ' + fmt(down) + ' down, ' + term + ' months at ' + f.apr + '% APR';
    };
    const downIn = el('input', { type: 'range', min: '0', max: String(Math.round(v.price * 0.5 / 100) * 100), step: '100', value: String(down), 'aria-label': 'Down payment' });
    downIn.addEventListener('input', () => { down = Number(downIn.value); update(); });
    const termIn = el('select', { 'aria-label': 'Loan term in months' });
    for (const m of [36, 48, 60, 72]) termIn.append(el('option', { value: String(m), text: m + ' mo', selected: m === term }));
    termIn.addEventListener('change', () => { term = Number(termIn.value); update(); });
    update();
    finance.append(
      el('p', { class: 'nks-label', text: 'Estimated payment' }),
      el('div', { class: 'nks-finance-top' }, out, termIn),
      line, downIn,
      el('p', { class: 'nks-fineprint', text: f.note }));
  }

  function renderSpecs() {
    specs.replaceChildren();
    const rows = product.specs.slice();
    if (product.colourway && !rows.some(r => /colou?r/i.test(r[0]))) rows.push(['Colour', product.colourway]);
    if (slotLabel) rows.push(['Where', slotLabel]);
    rows.push([product.specs.length ? 'Stock no.' : 'SKU', variant ? variant.sku : product.id]);
    for (const [k, val] of rows) specs.append(el('dt', { text: k }), el('dd', { text: val }));
  }

  function open(p, info = {}) {
    product = p;
    slotLabel = info.slotLabel || '';
    variant = p.variants.find(v => v.status === 'available') || p.variants[0] || null;
    sample.hidden = !inventory.placeholder;
    priceNote.textContent = p.priceNote; priceNote.hidden = !p.priceNote;
    brand.textContent = p.brand; brand.hidden = !p.brand;
    title.textContent = p.title;
    sub.textContent = p.colourway; sub.hidden = !p.colourway;
    desc.textContent = p.description; desc.hidden = !p.description;
    features.replaceChildren(el('summary', { text: 'Features (' + p.features.length + ')' }), el('ul', {}, p.features.map(f => el('li', { text: f }))));
    features.hidden = !p.features.length; features.open = false;

    thumbs.replaceChildren();
    if (p.images.length > 1) p.images.forEach((src, i) => {
      const im = el('img', { src: p.thumbs[i] || src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      const b = el('button', { class: 'nks-thumb', type: 'button', 'aria-label': 'Photo ' + (i + 1), onclick: () => showImage(i) }, im);
      // a thumbnail that will not load is tried once more with the full-size photo, then shows a plain tile
      im.addEventListener('error', () => {
        if (!im.dataset.retried && im.getAttribute('src') !== src) { im.dataset.retried = '1'; im.src = src; return; }
        b.classList.add('nks-thumb-broken');
      });
      thumbs.append(b);
    });
    thumbs.hidden = p.images.length < 2;
    showImage(0);

    sizes.replaceChildren();
    const showChips = p.variants.length > 1 || (p.variants[0] && p.variants[0].size);
    sizesLabel.hidden = sizes.hidden = !showChips;
    if (showChips) {
      sizesLabel.textContent = business.variantLabel;
      sizes.setAttribute('aria-label', business.variantLabel);
      for (const v of p.variants) {
        const b = el('button', { class: 'nks-chip', type: 'button', role: 'radio', 'data-sku': v.sku, text: v.size || v.sku, disabled: v.status === 'sold' });
        b.addEventListener('click', () => { variant = v; renderVariant(); });
        sizes.append(b);
      }
    }
    renderVariant();
    count.textContent = info.total > 1 ? (info.index + 1) + ' of ' + info.total : '';
    prev.hidden = next.hidden = !(info.total > 1);
    panel.hidden = false;
    scroll.scrollTop = 0;
    host.classList.add('nks-panel-open');
    if (info.focus) title.focus({ preventScroll: true });
  }

  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    host.classList.remove('nks-panel-open');
    product = null;
  }

  return { el: panel, open, close, isOpen: () => !panel.hidden, current: () => product };
}
