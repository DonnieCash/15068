// PART 3 of 5 (interaction): the list view.
// Every product as a card, with a search box. It is the way in for people who would rather
// not walk around, for screen readers and keyboards, and it is the whole storefront on a
// device that cannot show 3D.
import { el, money } from '../util.js';

export function createCatalog(host, { business, inventory, notice = '', pill = '', onPick, onPage, onClose }) {
  const fmt = v => money(v, business.currency, business.locale);
  const search = el('input', { class: 'nks-search', type: 'search', placeholder: 'Search ' + business.itemNounPlural, 'aria-label': 'Search ' + business.itemNounPlural, autocomplete: 'off' });
  const grid = el('div', { class: 'nks-grid' });
  const empty = el('p', { class: 'nks-grid-empty', text: 'Nothing matches that search.', hidden: true });
  const head = el('div', { class: 'nks-catalog-head' },
    el('h2', { text: inventory.products.length + ' ' + (inventory.products.length === 1 ? business.itemNoun : business.itemNounPlural) }),
    search,
    el('button', { class: 'nks-catalog-close nks-btn nks-ghost', type: 'button', text: 'Back to the store', onclick: () => onClose && onClose() }),
    // the one-line version of the notice stays with the search box as the list scrolls (the full notice below scrolls away)
    pill ? el('p', { class: 'nks-catalog-pill', text: pill }) : null);
  const sample = el('p', { class: 'nks-sample', text: 'Sample inventory. Not real stock.', hidden: !inventory.placeholder });
  // the full notice at the top of the list (the one-line version stays pinned in the head above); other notes (why the list shows instead of 3D) are added under it
  const notes = el('div', { class: 'nks-catalog-notes' }, notice ? el('p', { class: 'nks-catalog-notice', text: notice }) : null);
  // the business's own mark on its prices (for example "*Fees not disclosed") is explained once here, since the cards show prices alone
  const marked = new Set(inventory.products.filter(p => p.priceMark).map(p => p.priceNote));
  const markNote = marked.size === 1 ? el('p', { class: 'nks-catalog-reason', text: [...marked][0] }) : null;
  if (markNote) notes.append(markNote);
  // the pages of the business's own site (apply, warranty, hours...): the same places the pins mark in the 3D view
  const pageRows = business.pages.map(p => {
    const row = el('button', { class: 'nks-pagerow', type: 'button', onclick: () => onPage && onPage(p.id) },
      el('span', { class: 'nks-pagerow-title', text: p.title }),
      p.summary ? el('span', { class: 'nks-pagerow-sum', text: p.summary }) : null);
    return { row, hay: [p.title, p.summary, ...p.body, ...p.list].join(' ').toLowerCase() };
  });
  const pagesBox = business.pages.length
    ? el('section', { class: 'nks-pages', 'aria-label': 'Pages of ' + business.name },
      el('h3', { class: 'nks-pages-head', text: 'More from ' + business.name }),
      el('div', { class: 'nks-pages-grid' }, pageRows.map(r => r.row)))
    : null;
  // the vehicles come first (the heading says how many there are, and on a phone the first card must be on the first screen); the pages of the business follow
  const box = el('section', { class: 'nks-catalog', 'aria-label': 'All ' + business.itemNounPlural, hidden: true }, head, notes, sample, grid, pagesBox, empty);
  host.append(box);

  const cards = inventory.products.map(p => {
    const img = (p.thumb || p.images[0])
      ? el('img', { src: p.thumb || p.images[0], alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' })
      : el('span', { class: 'nks-card-noimg', text: 'No photo yet' });
    // a small picture that will not load is tried once more with the first full-size photo; a photo that cannot be loaded at all says so, instead of leaving a blank box
    if (img.tagName === 'IMG') img.addEventListener('error', () => {
      const full = p.images[0];
      if (full && !img.dataset.retried && img.getAttribute('src') !== full) { img.dataset.retried = '1'; img.src = full; return; }
      img.replaceWith(el('span', { class: 'nks-card-noimg', text: 'Photo unavailable' }));
    });
    let priceText = 'Price on request';
    if (p.priceMin != null) priceText = p.priceMin === p.priceMax ? fmt(p.priceMin) : 'From ' + fmt(p.priceMin);
    const sizes = p.variants.filter(v => v.size && v.status !== 'sold').map(v => v.size);
    const card = el('button', { class: 'nks-card', type: 'button', onclick: () => onPick(p.id) },
      el('span', { class: 'nks-card-photo' }, img),
      p.brand ? el('span', { class: 'nks-card-brand', text: p.brand }) : null,
      el('span', { class: 'nks-card-title', text: p.title }),
      p.colourway ? el('span', { class: 'nks-card-sizes', text: p.colourway }) : null,
      sizes.length > 1 ? el('span', { class: 'nks-card-sizes', text: business.variantLabel + ' ' + sizes.join(', ') }) : null,
      el('span', { class: 'nks-card-price', text: p.state === 'available' ? priceText + (p.priceMin != null ? p.priceMark : '') : p.state === 'reserved' ? 'Reserved' : 'Sold' }));
    const hay = [p.title, p.brand, p.model, p.colourway, p.description, ...p.specs.map(s => s[1]), ...p.variants.map(v => v.size + ' ' + v.condition)].join(' ').toLowerCase();
    grid.append(card);
    return { card, hay };
  });

  search.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const c of cards) { const ok = words.every(w => c.hay.includes(w)); c.card.hidden = !ok; if (ok) shown++; }
    let pagesShown = 0;
    for (const r of pageRows) { const ok = words.every(w => r.hay.includes(w)); r.row.hidden = !ok; if (ok) pagesShown++; }
    if (pagesBox) pagesBox.hidden = pagesShown === 0;
    empty.hidden = shown + pagesShown > 0;
  });

  return {
    el: box,
    show(opts = {}) {
      box.hidden = false;
      box.classList.toggle('nks-catalog-only', !!opts.only);
      host.classList.add('nks-catalog-open');
      if (opts.focus) search.focus({ preventScroll: true });
    },
    hide() { box.hidden = true; host.classList.remove('nks-catalog-open'); },
    isOpen: () => !box.hidden,
    // a plain line under the notice, for example why the list is shown instead of the 3D view
    // (it goes above the explanation of the price mark: why the list is shown matters more)
    addNote(text) { notes.insertBefore(el('p', { class: 'nks-catalog-reason', text }), markNote); }
  };
}
