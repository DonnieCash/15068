// NK15068 Pulse, part 5: the "Live" button in the top bar, the ticker strip under it (the live items in turn, a status dot, "1 of 5"),
// the sponsor chip (what the sponsors layer says is on air, or its offer) and the demo banner. All words go in as text.
// The strip has two modes. Normally it turns through what is current (an alert, a verified incident, a live score, an event today, a new pet listing). When nothing is current it turns
// through at most six lines "From the NK15068 site" (the next events, then the newest briefs), each ending with the date words the site itself gave; the dot stays amber then.
import * as clean from '../lib/clean.js';
import { icon, KIND_COLOR } from './ui.js';
import { WORDS, tickerText, siteLineParts } from './model.js';

// o: { onOpen(itemId | null), onLive(), now(), tz, rotateMs (7000), demo }
export function makeTicker(ext, o) {
  const el = ext.el, rotateMs = o.rotateMs || 7000, tz = () => o.tz || 'America/New_York';
  // ---- the Live button: first among the top buttons. At a very narrow width it keeps only its icon (the name stays for screen readers).
  const liveBtn = el('button', { class: 'nks-topbtn pulse-livebtn', type: 'button', 'aria-label': 'Live in New Kensington', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('live', 20), el('span', { class: 'pulse-livetext', text: 'Live' }));
  liveBtn.addEventListener('click', () => o.onLive());
  ext.dom.topActions.insertBefore(liveBtn, ext.dom.topActions.firstChild);

  // ---- the strip
  const dot = el('span', { class: 'pulse-dot pulse-dot-amber', 'aria-hidden': 'true' });
  const ico = el('span', { class: 'pulse-ico', 'aria-hidden': 'true' }), text = el('span', { class: 'pulse-text' }), count = el('span', { class: 'pulse-count' });
  const main = el('button', { class: 'pulse-main', type: 'button' }, ico, text, count);
  const strip = el('div', { class: 'pulse-strip', role: 'region', 'aria-label': 'Live ticker' }, dot, main);
  const slot = el('div', { class: 'pulse-chipslot' });
  const sr = el('div', { class: 'pulse-sr', role: 'status', 'aria-live': 'polite' });
  const wrap = el('div', { class: 'pulse-top' }, strip, slot, sr);
  ext.dom.top.append(wrap);
  // the demo banner is its own element on the map, above everything of this layer, with no way to close it
  let banner = null;
  if (o.demo) { banner = el('p', { class: 'pulse-demo-banner', role: 'note', text: WORDS.demoBanner }); ext.root.append(banner); ext.root.classList.add('pulse-demo-on'); }

  let list = [], idx = 0, emptyText = WORDS.noFeeds, dotState = 'amber', timer = 0, hover = false, focused = false, touchUntil = 0, lastSaid = -1e9, pending = '', sayTimer = 0, sponsor = null, offer = null, chip = null, siteMode = false;
  const stamp = () => performance.now();
  let lastKey = null;
  function say(msg, key) {   // a polite announcement, at most one every 10 seconds (the latest wins), and only when the item shown is another one (its age ticking over says nothing new)
    if (key === lastKey && !sayTimer) return;
    lastKey = key; pending = msg; if (sayTimer) return;
    const wait = Math.max(0, lastSaid + 10000 - stamp());
    sayTimer = setTimeout(() => { sayTimer = 0; lastSaid = stamp(); sr.textContent = pending; }, wait);
  }
  function render(quiet) {
    const n = o.now(), t = tz();
    if (!list.length) {
      ico.replaceChildren(icon('live', 18)); ico.style.color = '#ffd98a'; text.textContent = emptyText; text.classList.remove('pulse-text-site'); count.textContent = '';
      main.setAttribute('aria-label', emptyText + ' Open the live list.'); return;
    }
    if (idx >= list.length) idx = 0;
    const it = list[idx];
    let words;
    if (siteMode) {
      // three parts in one line: the tag (hidden on a narrow phone), the headline (cut with "..." when it is long), and the date words, which are always kept
      const p = siteLineParts(it, n, t); words = p.tag + p.main + p.tail;
      text.replaceChildren(el('span', { class: 'pulse-text-tag', text: p.tag }), el('span', { class: 'pulse-text-main', text: p.main }), el('span', { class: 'pulse-text-tail', text: p.tail }));
      text.classList.add('pulse-text-site');
    } else { words = tickerText(it, n, t); text.textContent = words; text.classList.remove('pulse-text-site'); }
    ico.replaceChildren(icon(it.kind, 18)); ico.style.color = KIND_COLOR[it.kind] || '#fff';
    count.textContent = (idx + 1) + ' of ' + list.length;
    main.setAttribute('aria-label', words + '. ' + (idx + 1) + ' of ' + list.length + '. Open the live list at this item.');
    // the strip turning by itself is not announced (a screen reader would read a new headline every ten seconds for as long as the page is open); a new or changed item, or one the visitor chose, still is
    if (quiet) lastKey = it.id; else say(words, it.id);
  }
  function tick() {
    if (list.length < 2 || document.hidden || hover || focused || stamp() < touchUntil) return;
    idx = (idx + 1) % list.length; render(true);
  }
  function arm() {
    // (a visitor who asked for less motion sees the first item and the count, and no rotation; a timer that is already running is left alone, so new items do not restart the turn)
    if (ext.reduced || list.length < 2) { clearInterval(timer); timer = 0; return; }
    if (!timer) timer = setInterval(tick, rotateMs);
  }
  main.addEventListener('click', () => o.onOpen(list.length ? list[idx].id : null));
  strip.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover = true; });
  strip.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hover = false; });
  strip.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') touchUntil = stamp() + 10000; });
  strip.addEventListener('focusin', () => { focused = true; });
  strip.addEventListener('focusout', () => { focused = false; });

  // ---- the chip on the right: the sponsor on air, else the offer to become it
  function paintChip() {
    chip = null;
    if (sponsor) {
      const col = clean.color(sponsor.color, '#ff6a2b'), href = clean.url(typeof sponsor.url === 'string' ? sponsor.url : '', { max: 300 });
      const b = el('button', { class: 'pulse-chip pulse-chip-sponsor', type: 'button', style: { borderColor: col }, 'aria-label': 'Sponsored: ' + [sponsor.name, sponsor.message].filter(Boolean).join(', ') + '. Open the sponsor card.' },
        el('span', { class: 'pulse-chip-label', text: 'Sponsored' }), sponsor.emoji ? el('span', { class: 'pulse-chip-emoji', text: sponsor.emoji, 'aria-hidden': 'true' }) : null,
        el('span', { class: 'pulse-chip-name', text: sponsor.name || '' }), el('span', { class: 'pulse-chip-msg', text: sponsor.message || '' }));
      b.addEventListener('click', () => {
        const nodes = [el('p', { class: 'pulse-sponsor-msg', text: (sponsor.emoji ? sponsor.emoji + ' ' : '') + (sponsor.message || '') }), sponsor.name ? el('p', { text: 'From ' + sponsor.name }) : null,
          isFinite(sponsor.end) ? el('p', { class: 'nks-dialog-fine', text: 'On the ticker until ' + clean.when(sponsor.end, tz(), { hour: 'numeric', minute: '2-digit' }) + (tz() === 'America/New_York' ? ' ET' : '') + '.' }) : null,
          href ? el('p', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: 'Open ' + (clean.host(href) || 'the link') })) : null,
          el('p', { class: 'nks-dialog-fine', text: 'A sponsored placement, shown for an hour. It is not an endorsement by NK15068 or the town, and the businesses on this map are not affiliated with each other.' })];
        ext.dialogNode('Sponsored message', nodes.filter(Boolean), { closeLabel: 'Close' });
      });
      chip = b;
    } else if (offer && typeof offer.open === 'function') {
      const price = clean.num(offer.price, 0, 100000, NaN);
      const label = 'Sponsor this ticker' + (price === 0 ? ' for free' : isFinite(price) ? ', $' + (Number.isInteger(price) ? price : price.toFixed(2)) + ' an hour' : '');
      const b = el('button', { class: 'pulse-chip pulse-chip-offer', type: 'button' }, el('span', { class: 'pulse-chip-msg', text: label }));
      b.addEventListener('click', () => { try { offer.open(); } catch (e) { console.warn('[pulse] the sponsor offer did not open', e); } });
      chip = b;
    }
    slot.replaceChildren(...(chip ? [chip] : []));
    ext.invalidate();
  }
  // the places on the screen this layer covers, for the street names to keep clear of (measured when the layout changes, not in every picture)
  const rect = [0, 0, 0, 0];   // (one array, filled in again: the picture hook hands it to the map every time)
  const measure = () => {
    const r = wrap.getBoundingClientRect(), b = banner ? banner.getBoundingClientRect() : null;
    if (!r.width) { rect[0] = rect[1] = rect[2] = rect[3] = 0; return; }
    rect[0] = r.left - 4; rect[1] = Math.min(r.top, b ? b.top : r.top) - 4; rect[2] = r.right + 4; rect[3] = r.bottom + 4;
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { measure(); ext.invalidate(); }).observe(wrap);
  // another layer has asked for the map (the record of the site, while its list is open): the sponsor's message and the offer step back until it lets go.
  // A paid message beside a report of the police blotter would do the sponsor no good, and would read as if the two belonged together.
  if (ext.bus && typeof ext.bus.on === 'function') ext.bus.on('map:focus', f => { slot.classList.toggle('pulse-chipslot-off', typeof f === 'string' && f !== ''); measure(); ext.invalidate(); });
  render();   // (the first words, before any item is known: the strip is never empty)

  return {
    wrap, strip, liveBtn, banner,
    // opts.site: the list is the site's board lines (nothing current exists), not live items
    setList(items, empty, opts) { const keep = list[idx] && list[idx].id; list = items; siteMode = !!(opts && opts.site && items.length); emptyText = empty || WORDS.noFeeds; const k = keep ? list.findIndex(x => x.id === keep) : -1; idx = k >= 0 ? k : 0; render(); arm(); measure(); },
    setDot(s) { dotState = s === 'green' ? 'green' : 'amber'; dot.className = 'pulse-dot pulse-dot-' + dotState; strip.setAttribute('data-feeds', dotState === 'green' ? 'connected' : 'not connected'); },
    setSponsor(p) { sponsor = p && typeof p === 'object' ? p : null; paintChip(); measure(); },
    setOffer(p) { offer = p && typeof p === 'object' ? p : null; if (!sponsor) paintChip(); measure(); },
    rect: () => rect,
    show(id) { const k = list.findIndex(x => x.id === id); if (k >= 0) { idx = k; render(); } },
    state: () => ({ index: idx, count: list.length, ids: list.map(x => x.id), text: text.textContent, dot: dotState, rotating: !!timer, rotateMs, chip: chip ? (sponsor ? 'sponsor' : 'offer') : null, chipText: chip ? chip.textContent : '', hover, focused, paused: hover || focused || stamp() < touchUntil, banner: !!banner, empty: !list.length, site: siteMode }),
    tick
  };
}
