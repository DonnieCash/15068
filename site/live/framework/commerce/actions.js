// PART 5 of 5: the commerce step.
// What happens when a shopper presses the main button on a product. Today that is an inquiry
// (email, text message, phone) or a link out to the business's own checkout. Real checkout
// plugs in here later; nothing else in the framework has to change.
//
// business.commerce.type:
//   "demo"     shows what would be sent, sends nothing (fictional stores)
//   "inquiry"  offers the business's channels: email, sms, tel, link
//   "link"     opens the product's own buyUrl, or the first link channel
import { el, fill, money, trapTab } from '../util.js';

function values(business, product, variant) {
  const price = variant && variant.price != null ? money(variant.price, business.currency, business.locale) : 'price on request';
  const size = variant ? variant.size : '';
  return {
    business: business.name,
    name: product.title,
    brand: product.brand,
    model: product.model,
    colourway: product.colourway,
    sku: variant ? variant.sku : product.id,
    size,
    sizePart: size ? ' in ' + business.variantLabel.toLowerCase() + ' ' + size : '',
    condition: variant ? variant.condition : '',
    price,
    url: location.href.split('#')[0] + '#item=' + encodeURIComponent(product.id)
  };
}

function channelHref(ch, vals, message) {
  const enc = encodeURIComponent;
  if (ch.type === 'email' && ch.to) return 'mailto:' + ch.to + '?subject=' + enc(fill(ch.subject || '{name} ({sku})', vals)) + (message ? '&body=' + enc(message) : '');
  if (ch.type === 'sms' && ch.to) return 'sms:' + ch.to + (message ? '?&body=' + enc(message) : '');
  if (ch.type === 'tel' && ch.to) return 'tel:' + ch.to.replace(/[^\d+]/g, '');
  if (ch.type === 'link' && ch.url) {
    const filled = fill(ch.url, Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, enc(v)])));
    return /^https?:\/\//i.test(filled) ? filled : '';
  }
  return '';
}

const CHANNEL_LABEL = { email: 'Send by email', sms: 'Send a text', tel: 'Call the store', link: 'Open the store page' };

// The address behind a button for one action ({ type, to, subject, url }). Pages use this too.
export function actionHref(action, vals, message = '') { return channelHref(action, vals || {}, message); }
export const ACTION_LABEL = CHANNEL_LABEL;

// Opens the commerce step for one product. host is the storefront root element.
export function openCommerce(host, business, product, variant) {
  const c = business.commerce;
  const vals = values(business, product, variant);
  const message = fill(c.message, vals);

  if (c.type === 'link') {
    const href = (variant && variant.buyUrl) || channelHref(c.channels.find(ch => ch.type === 'link') || {}, vals, message);
    if (href) { window.open(href, '_blank', 'noopener,noreferrer'); return null; }
  }

  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else trapTab(box, e); };
  const prev = document.activeElement;

  const summary = el('div', { class: 'nks-dialog-item' },
    el('strong', { text: product.title }),
    el('span', { text: [vals.size ? business.variantLabel + ' ' + vals.size : '', vals.condition, vals.price + (variant && variant.price != null ? product.priceMark || '' : '')].filter(Boolean).join(' · ') })
  );
  const body = el('div', { class: 'nks-dialog-body' }, summary);
  // the business's own caveat on its price (for example "*Fees not disclosed") stays with the price in the dialog too
  if (product.priceNote) body.append(el('p', { class: 'nks-price-note', text: product.priceNote }));

  if (c.type === 'demo') {
    body.append(
      el('p', { class: 'nks-dialog-demo', text: 'This is a demonstration store, so nothing is sent.' }),
      el('p', { text: 'In a live storefront this button sends the request below to the business, or opens its checkout with this item filled in.' })
    );
  } else if (c.note) {
    body.append(el('p', { text: fill(c.note, vals) }));
  }
  // with a text or an email button the words are sent for you; with only a call or a link they are what to say or paste
  const sends = c.channels.some(ch => (ch.type === 'sms' || ch.type === 'email') && ch.to);
  // a heading for the text, not a form label (there is nothing to type into), tied to the text for screen readers
  body.append(el('div', { class: 'nks-dialog-label', id: 'nks-dialog-msg-label', text: c.type === 'inquiry' && !sends ? 'What to say' : 'Message' }), el('div', { class: 'nks-dialog-message', role: 'group', 'aria-labelledby': 'nks-dialog-msg-label', text: message }));
  // the number as plain text, so it can be read and dialled from any device (the buttons only work where there is a phone)
  if (c.type !== 'demo' && business.contact.phone) body.append(el('p', { class: 'nks-dialog-phone', text: 'Phone: ' + business.contact.phone }));
  // what this page is, so a message is never taken to come from the business's own website
  if (business.noticeShort || business.notice) body.append(el('p', { class: 'nks-dialog-fine', text: business.noticeShort || business.notice }));

  const actions = el('div', { class: 'nks-dialog-actions' });
  if (c.type === 'demo') {
    actions.append(el('button', { class: 'nks-btn nks-primary', type: 'button', text: 'Got it', onclick: close }));
  } else {
    for (const ch of c.channels) {
      const href = channelHref(ch, vals, message);
      if (!href) continue;
      const a = el('a', { class: 'nks-btn ' + (actions.children.length ? 'nks-ghost' : 'nks-primary'), href, text: ch.label || CHANNEL_LABEL[ch.type] });
      if (ch.type === 'link') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      actions.append(a);
    }
    // the business's own page for this item, when the stock list gives one
    if (variant && variant.buyUrl) {
      actions.append(el('a', { class: 'nks-btn ' + (actions.children.length ? 'nks-ghost' : 'nks-primary'), href: variant.buyUrl, target: '_blank', rel: 'noopener noreferrer', text: c.linkLabel || 'See it on the store’s site' }));
    }
    if (!actions.children.length) body.append(el('p', { text: 'This store has not set up a way to send requests yet.' }));
    actions.append(el('button', { class: 'nks-btn nks-ghost', type: 'button', text: 'Close', onclick: close }));
  }

  const box = el('div', { class: 'nks-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': c.label },
    el('h3', { text: c.label }), body, actions);
  const wrap = el('div', { class: 'nks-dialog-wrap', onclick: e => { if (e.target === wrap) close(); } }, box);
  host.append(wrap);
  document.addEventListener('keydown', onKey, true);
  // the focus goes to the dialog itself (a screen reader starts at its heading; Tab reaches the first button), and the dialog is not
  // scrolled down to a button at its foot, which would hide the heading and the item
  box.setAttribute('tabindex', '-1');
  box.focus({ preventScroll: true });
  box.scrollTop = 0;
  return { close };
}

// The monthly payment for a simple loan. Used by the panel's estimate for vehicles.
export function monthlyPayment(price, down, aprPercent, months) {
  const principal = Math.max(0, price - down);
  const r = aprPercent / 100 / 12;
  if (months <= 0) return principal;
  if (r === 0) return principal / months;
  return principal * r / (1 - Math.pow(1 + r, -months));
}
