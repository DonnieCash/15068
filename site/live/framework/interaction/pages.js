// PART 3 of 5 (interaction): a page of the business's own site.
// Apply, financing, warranty, hours, contact and so on are things you can walk up to in the space
// (a pin on the door, the window, the sign). Tapping one opens this panel, in the same place as the
// product panel. It only shows words and gives buttons that open the business's own page or start
// a call, a text or an email: it never collects what a visitor types, and it never takes a payment.
import { el, fill } from '../util.js';
import { actionHref, ACTION_LABEL } from '../commerce/actions.js';

export function createPagePanel(host, { business, onClose, onStep }) {
  let page = null;

  const photo = el('img', { class: 'nks-photo-img', alt: '', referrerpolicy: 'no-referrer' });
  const photoBox = el('div', { class: 'nks-photo nks-page-photo' }, photo);
  const kicker = el('p', { class: 'nks-brand' });
  const title = el('h2', { class: 'nks-title', id: 'nks-page-title', tabindex: '-1' });
  const summary = el('p', { class: 'nks-sub' });
  const body = el('div', { class: 'nks-page-body' });
  const list = el('ul', { class: 'nks-page-list' });
  const facts = el('dl', { class: 'nks-specs' });
  const more = el('div', { class: 'nks-page-more' });
  // what this page is, in the part of the panel that never scrolls (the pill over the view is hidden while a panel covers a phone)
  const footNote = business.noticeShort || business.notice
    ? el('p', { class: 'nks-source nks-foot-note', text: business.noticeShort || business.notice })
    : null;
  const act = el('div', { class: 'nks-panel-actions' });
  const count = el('span', { class: 'nks-count' });
  const prev = el('button', { class: 'nks-step', type: 'button', 'aria-label': 'Previous page', onclick: () => onStep(-1) }, '‹');
  const next = el('button', { class: 'nks-step', type: 'button', 'aria-label': 'Next page', onclick: () => onStep(1) }, '›');
  const closeBtn = el('button', { class: 'nks-panel-close', type: 'button', 'aria-label': 'Close', onclick: () => onClose() }, '×');

  const scroll = el('div', { class: 'nks-panel-scroll' }, photoBox, kicker, title, summary, body, list, facts, more);
  const foot = el('div', { class: 'nks-panel-foot' }, footNote, act, el('div', { class: 'nks-panel-nav' }, prev, count, next));
  const panel = el('aside', { class: 'nks-panel nks-page-panel', role: 'dialog', 'aria-labelledby': 'nks-page-title', hidden: true }, closeBtn, scroll, foot);
  host.append(panel);

  photo.addEventListener('error', () => { photoBox.hidden = true; });
  photo.addEventListener('load', () => { photoBox.hidden = false; photoBox.classList.toggle('nks-photo-tall', photo.naturalHeight > photo.naturalWidth * 1.1); });

  // one button for one action of the page: a link, a call, a text or an email
  function button(a, primary) {
    const vals = { business: business.name, page: page.title, url: location.href.split('#')[0] + '#page=' + encodeURIComponent(page.id) };
    // an email with no subject of its own gets "<business>: <page>" (the stock default is made for products and would be empty here)
    const href = actionHref(a.type === 'email' && !a.subject ? { ...a, subject: '{business}: {page}' } : a, vals, fill(a.message, vals));
    if (!href) return null;
    const node = el('a', { class: 'nks-btn ' + (primary ? 'nks-primary' : 'nks-ghost'), href, text: a.label || ACTION_LABEL[a.type] });
    if (a.type === 'link') { node.target = '_blank'; node.rel = 'noopener noreferrer'; }
    return node;
  }

  function open(p, info = {}) {
    page = p;
    kicker.textContent = business.name; kicker.hidden = false;
    title.textContent = p.title;
    summary.textContent = p.summary; summary.hidden = !p.summary;

    if (p.image) { photo.src = p.image; photo.alt = p.imageAlt || p.title; photoBox.hidden = false; } else { photo.removeAttribute('src'); photoBox.hidden = true; }

    body.replaceChildren(...p.body.map(t => el('p', { text: t })));
    body.hidden = !p.body.length;
    list.replaceChildren(...p.list.map(t => el('li', { text: t })));
    list.hidden = !p.list.length;
    facts.replaceChildren();
    for (const [k, v] of p.facts) facts.append(el('dt', { text: k }), el('dd', { text: v }));
    facts.hidden = !p.facts.length;

    // the first two buttons stay in view at the bottom; any others sit under the text
    act.replaceChildren(); more.replaceChildren();
    p.actions.forEach((a, i) => {
      const b = button(a, i === 0);
      if (!b) return;
      if (act.children.length < 2) act.append(b); else more.append(b);
    });
    act.hidden = !act.children.length;
    more.hidden = !more.children.length;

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
    page = null;
  }

  return { el: panel, open, close, isOpen: () => !panel.hidden, current: () => page };
}
