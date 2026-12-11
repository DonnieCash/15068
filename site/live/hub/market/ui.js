// NK15068 sponsors and spots, part 4: what a visitor touches. The two buttons at the foot of the map, the "tap a square" chip, the sheets (sponsor the hour, put your name on the map,
// a spot that is taken) and the About dialog. Every word that came from outside goes in as text; nothing here is built from a string of markup.
// The money never passes through here: the review step shows a reference code and sends the buyer to the owner's own payment page in a new tab.
import * as clean from '../lib/clean.js';
import * as M from './model.js';
import { drawFace } from './layer3d.js';

const MID = String.fromCharCode(0xB7), NS = 'http://www.w3.org/2000/svg';

export function makeUi(env) {
  const ext = env.ext, el = ext.el, cfg = () => env.cfg();
  let uid = 0, openId = 0, current = null;   // current: what is open now ({ kind, ... }); openId tells a closing sheet whether it is still the current one

  // ---- small helpers
  const icon = (paths, size = 20) => {
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  };
  const ICON_CLOCK = ['M12 3a9 9 0 100 18 9 9 0 000-18z', 'M12 7.5V12l3 2'], ICON_FLAG = ['M5 21V4', 'M5 4h12l-2.5 4L17 12H5'];
  const priceS = () => M.money(cfg().pay.sponsor.price), priceF = () => M.money(cfg().pay.flag.price);
  const tz = () => cfg().timezone;
  const saleLine = () => (cfg().sale.label ? el('span', { class: 'mk-sale', text: cfg().sale.label }) : null);
  const field = (label, control, hint) => { const id = 'mk-f' + (++uid); control.id = id; return el('div', { class: 'mk-field' }, el('label', { class: 'mk-label', for: id, text: label }), control, hint ? el('p', { class: 'mk-hint', text: hint }) : null); };
  const scrollSheetTop = () => { const s = ext.root.querySelector('.hub-sheet'); if (s) s.scrollTop = 0; };
  const restoreFocus = opener => { try { if (opener && opener.isConnected && opener !== document.body && opener.getClientRects().length) opener.focus({ preventScroll: true }); else ext.canvas.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it is */ } };

  // ---- the foot of the map: two buttons, and (while choosing a square) a chip in their place
  const btnSponsor = el('button', { class: 'mk-bbtn mk-bbtn-main', type: 'button' }, icon(ICON_CLOCK), el('span', { class: 'mk-t mk-t-long' }), el('span', { class: 'mk-t mk-t-short' }), el('b', { class: 'mk-price' }));
  const btnSpot = el('button', { class: 'mk-bbtn mk-bbtn-alt', type: 'button' }, icon(ICON_FLAG), el('span', { class: 'mk-t mk-t-long' }), el('span', { class: 'mk-t mk-t-short' }), el('b', { class: 'mk-price' }));
  const bar = el('div', { class: 'mk-bar', role: 'group', 'aria-label': 'Sponsor the ticker, or put your name on the map' }, btnSponsor, btnSpot);
  const chipText = el('span', { class: 'mk-chip-t' }), chipSub = el('span', { class: 'mk-chip-s' });
  const chipClose = el('button', { class: 'mk-chip-x', type: 'button', 'aria-label': 'Close, back to the map', text: 'Close' });
  const chip = el('div', { class: 'mk-chip', role: 'status', 'aria-live': 'polite', hidden: true }, el('span', { class: 'mk-chip-w' }, chipText, chipSub), chipClose);
  ext.dom.bottom.append(bar, chip);
  function paintBar() {
    const s = priceS(), f = priceF();
    btnSponsor.setAttribute('aria-label', 'Sponsor the hour, ' + s); btnSpot.setAttribute('aria-label', 'Put your name on the map, ' + f);
    btnSponsor.querySelector('.mk-t-long').textContent = 'Sponsor the hour'; btnSponsor.querySelector('.mk-t-short').textContent = 'Sponsor'; btnSponsor.querySelector('.mk-price').textContent = s;
    btnSpot.querySelector('.mk-t-long').textContent = 'Put your name on the map'; btnSpot.querySelector('.mk-t-short').textContent = 'Your name'; btnSpot.querySelector('.mk-price').textContent = f;
  }
  paintBar();
  btnSponsor.addEventListener('click', () => env.openSponsor());
  btnSpot.addEventListener('click', () => env.enterClaim());
  chipClose.addEventListener('click', () => env.exitClaim());
  let chipTimer = 0;
  function paintChip(msg) {
    const st = env.stats(); chipText.textContent = msg || 'Tap a square';
    chipSub.textContent = st.flagsClaimed > 0 ? st.flagsClaimed + ' of ' + st.claimable + ' spots claimed' : 'Be the first. ' + st.claimable + ' spots are open.';
  }
  function showBar(live, claim) {
    bar.hidden = !live || claim; chip.hidden = !claim;
    if (claim) paintChip();
    if (!claim) { clearTimeout(chipTimer); }
  }
  function flashChip(msg) { paintChip(msg); clearTimeout(chipTimer); chipTimer = setTimeout(() => paintChip(), 3200); }
  const barRects = () => { const out = []; for (const n of [bar, chip]) if (!n.hidden) { const r = n.getBoundingClientRect(), s = ext.stage.getBoundingClientRect(); if (r.width > 0) out.push([r.left - s.left - 4, r.top - s.top - 4, r.right - s.left + 4, r.bottom - s.top + 4]); } return out; };

  // ---- sheets: a sheet opens through the map's third panel; the focus goes to its h2 and comes back to what opened it
  function openShell(kind, nodes, label, extra) {
    const opener = document.activeElement, id = ++openId;
    current = Object.assign({ kind, id }, extra || {});
    ext.openSheet(nodes, {
      label,
      // (the focus goes back a moment later: the map's own Escape handling puts it on the picture right after the sheet closes, and this must win)
      onClose: () => { if (openId !== id) return; current = null; env.sheetClosed(kind); setTimeout(() => restoreFocus(opener), 0); }
    });
    // a tap on a phone is followed by the browser's own mouse events, which move the focus onto the picture a moment after the sheet opened: the title takes it back
    const title = ext.root.querySelector('.hub-sheet h2');
    if (title) for (const ms of [80, 300]) setTimeout(() => { if (current && current.id === id && ext.sheetOpen() && title.isConnected && (document.activeElement === ext.canvas || document.activeElement === document.body)) { try { title.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it is */ } } }, ms);
    return id;
  }
  const isOpen = () => !!current && ext.sheetOpen();
  function closeAll() { if (current && ext.sheetOpen()) ext.closeSheet(); current = null; }

  // ---- the preview (the same drawing as the billboard's face, and a strip like the ticker's chip)
  function previewBlock(kind) {
    const cv = el('canvas', { class: 'mk-prev-board', width: 1024, height: 384, role: 'img', 'aria-label': 'Preview of the billboard' });
    const tag = el('span', { class: 'mk-prev-tag', text: 'Sponsored' }), pe = el('span', { class: 'mk-prev-e' }), pn = el('b', { class: 'mk-prev-n' }), pm = el('span', { class: 'mk-prev-m' });
    const strip = el('div', { class: 'mk-prev-strip' }, tag, pe, pn, pm);
    const pill = el('div', { class: 'mk-prev-pill' }, el('span', { class: 'mk-pill-e' }), el('span', { class: 'mk-pill-t' }));
    const root = el('div', { class: 'mk-prev', 'aria-label': 'Preview' }, el('p', { class: 'mk-label', text: kind === 'sponsor' ? 'How it will look (a preview)' : 'How your name will look (a preview)' }),
      kind === 'sponsor' ? el('p', { class: 'mk-prev-cap', text: 'On the ticker' }) : el('p', { class: 'mk-prev-cap', text: 'On the map' }), kind === 'sponsor' ? strip : pill,
      kind === 'sponsor' ? el('p', { class: 'mk-prev-cap', text: 'On the billboard' }) : null, kind === 'sponsor' ? cv : null);
    let raf = 0;
    const paint = d => {
      const color = clean.color(d.color, M.DEFAULT_COLOR), fg = clean.textColorOn(color);
      if (kind === 'sponsor') {
        strip.style.background = color; strip.style.color = fg; pe.textContent = d.emoji || ''; pe.hidden = !d.emoji; pn.textContent = d.name || 'Your name'; pm.textContent = d.message || 'Your message here';
        cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { try { drawFace(cv.getContext('2d'), 1024, 384, { idle: false, color, name: d.name || 'Your name', message: d.message || 'Your message here', emoji: d.emoji, endText: d.endText }); } catch (e) { /* the picture stays as it was */ } });
      } else {
        pill.style.setProperty('--mk-c', color); pill.querySelector('.mk-pill-e').textContent = d.emoji || M.EMOJI[0]; pill.querySelector('.mk-pill-t').textContent = d.name || 'Your name';
      }
    };
    return { root, paint };
  }

  // ---- a group of choices that works as one radio group: swatches and emoji
  function radioGroup(label, items, value, onPick, cls) {
    const box = el('div', { class: 'mk-radios ' + (cls || ''), role: 'radiogroup', 'aria-label': label }), btns = [];
    items.forEach((it, i) => {
      const b = el('button', { class: 'mk-radio', type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': it.label, tabindex: '-1', 'data-value': it.value }, it.node || it.text || '');
      if (it.bg) b.style.setProperty('--sw', it.bg);
      b.addEventListener('click', () => pick(i)); btns.push(b); box.append(b);
    });
    function pick(i, quiet) {
      btns.forEach((b, k) => { b.setAttribute('aria-checked', k === i ? 'true' : 'false'); b.tabIndex = k === i ? 0 : -1; });
      if (!quiet) onPick(items[i].value);
    }
    box.addEventListener('keydown', ev => {   // arrow keys move through the group (a radio group's own keyboard rule)
      const i = btns.indexOf(document.activeElement); if (i < 0) return;
      const cols = cls === 'mk-emoji' ? 6 : 4; let n = -1;   // (the same number of columns as the style sheet lays them out in)
      if (ev.key === 'ArrowRight') n = (i + 1) % btns.length; else if (ev.key === 'ArrowLeft') n = (i + btns.length - 1) % btns.length;
      else if (ev.key === 'ArrowDown') n = Math.min(btns.length - 1, i + cols); else if (ev.key === 'ArrowUp') n = Math.max(0, i - cols);
      if (n >= 0) { ev.preventDefault(); pick(n); btns[n].focus(); }
    });
    const start = Math.max(0, items.findIndex(it => it.value === value)); pick(start, true);
    return { box, set: v => pick(Math.max(0, items.findIndex(it => it.value === v)), true) };
  }
  const swatchItems = () => M.SWATCHES.map(([hex, name]) => ({ value: hex, label: name, bg: hex, node: el('i', { class: 'mk-sw' }) }));
  const emojiItems = withNone => (withNone ? [{ value: '', label: 'No emoji', node: el('span', { class: 'mk-none', text: 'None' }) }] : []).concat(M.EMOJI.map((e, i) => ({ value: e, label: M.EMOJI_NAMES[i], node: el('span', { class: 'mk-e', text: e }) })));

  // ---- the money step: what you are buying, the reference, the text to paste, and the way to the owner's payment page. Never anything that looks like a payment.
  async function reviewBlock(kind, d, back) {
    const site = await ext.site(), conf = cfg(), type = kind === 'sponsor' ? 'sponsor' : 'flag', price = type === 'sponsor' ? priceS() : priceF();
    const details = kind === 'sponsor' ? M.sponsorDetails(conf, d) : M.spotDetails(conf, d), url = M.payUrl(conf, type, d.ref), mail = M.mailOk(site && site.contactEmail);
    const ask = mail ? null : clean.reportHref(site, 'NK15068 ' + (kind === 'sponsor' ? 'sponsor hour' : 'spot') + ' ' + d.ref);   // (no email: the site's public correction form, for a question)
    const rows = kind === 'sponsor'
      ? [['What', 'One sponsor hour'], ['When', M.fmtDay(d.start, tz()) + ', ' + M.fmtClock(d.start, tz()) + ' to ' + M.fmtClock(d.end, tz())], ['Message', d.message], ['Name', d.name]]
      : [['What', 'A spot on the map, ' + conf.pay.flag.days + ' days'], ['Square', d.cell + (d.where ? ', ' + d.where : '')], ['Name', d.name], ['Message', d.message || '(none)']];
    if (d.url) rows.push(['Link', clean.host(d.url)]);
    // an offer the owner announced ("free with a code"): only for a sponsor hour, and only while there is no payment link to send the buyer to
    const promoCode = type === 'sponsor' && !url && !!(conf.promo && conf.promo.code);
    // free (price 0, no payment link): the request goes by email, with a line for the sender's honest feedback on the map
    const free = !url && conf.pay[type].price === 0;
    rows.push(['Price', price + (promoCode ? '  ' + MID + '  free with a code' : '') + (conf.sale.label ? '  ' + MID + '  ' + conf.sale.label : '')]);
    const status = el('p', { class: 'mk-copied', role: 'status', 'aria-live': 'polite' });
    const copyBtn = el('button', { class: 'mk-btn mk-btn-line', type: 'button', text: 'Copy details' });
    const area = el('textarea', { class: 'mk-copy-area', readonly: true, rows: 7, hidden: true, 'aria-label': 'The details to copy' }); area.value = details;
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(details); status.textContent = free ? 'Copied. Paste it into your email to NK15068.' : promoCode ? 'Copied. Send it to NK15068 with your code.' : 'Copied. Paste it into the note on the payment page.'; copyBtn.textContent = 'Copied'; setTimeout(() => { copyBtn.textContent = 'Copy details'; }, 2500); }
      catch (e) { area.hidden = false; area.focus(); area.select(); status.textContent = 'Your browser would not copy for you. Copy the text in the box by hand.'; }   // (no clipboard: the text is shown, selected)
    });
    let pay;
    if (url) pay = el('a', { class: 'mk-btn mk-btn-pay', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Pay ' + price });
    else if (mail) pay = el('a', { class: 'mk-btn mk-btn-pay', href: M.mailto(mail, 'NK15068 ' + (kind === 'sponsor' ? 'sponsor hour' : 'spot') + ' ' + d.ref, free ? details + '\n\nMy honest feedback on the map:\n' : details), text: free ? 'Send by email' : 'Request by email' });
    else pay = el('button', { class: 'mk-btn mk-btn-pay', type: 'button', disabled: true, text: 'Opens soon' });
    const host = url ? clean.host(url) : '';
    const root = el('div', { class: 'mk-review' },
      el('h3', { class: 'mk-h3', tabindex: '-1', text: free ? 'Review, then send it' : promoCode ? 'Review, then send it with your code' : 'Review, then pay' }),
      el('dl', { class: 'mk-dl' }, ...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
      el('p', { class: 'mk-label', text: 'Your reference' }), el('p', { class: 'mk-ref', text: d.ref }),
      url ? el('p', { class: 'mk-paynote' }, 'You will pay on ', el('b', { text: host }), ' (outside this site). We never see your card.')
        : el('p', { class: 'mk-paynote', text: free && mail ? 'It is free. The button opens an email with your details; add a few words of honest feedback on the map and send it. We read every request before it goes up. Nothing is paid here.' : promoCode ? 'Have a code? Copy your details and send them to NK15068 with your code' + (mail ? ' (the button opens an email)' : '') + '. Nothing is paid here, and nothing has been saved.' : mail ? 'Payment is not open yet. You can ask for it by email and we will reply with how to pay. Nothing has been paid.' : 'Payment opens soon. Nothing has been paid and nothing has been saved.' }),
      el('div', { class: 'mk-actions' }, copyBtn, pay), status, area,
      el('p', { class: 'mk-fine', text: url ? 'On the payment page, paste the details into the note, so we know what to put up. ' + conf.fulfilment : conf.fulfilment }),
      mail ? el('p', { class: 'mk-fine' }, 'Questions? ', el('a', { href: 'mailto:' + mail, text: mail })) : (ask ? el('p', { class: 'mk-fine' }, 'Questions? ', el('a', { href: ask, target: '_blank', rel: 'noopener noreferrer', text: 'Ask on the site\'s correction form' })) : null),
      el('div', { class: 'mk-actions' }, el('button', { class: 'mk-btn mk-btn-line', type: 'button', text: 'Back and edit', onclick: back })));
    return { root, details, url, mail };
  }

  // ---- shared form pieces (the sponsor sheet and the spot sheet)
  function formParts(kind, S) {
    const maxMsg = kind === 'sponsor' ? 80 : 60;
    const msg = el('textarea', { class: 'mk-input', rows: 2, maxlength: maxMsg, autocomplete: 'off', placeholder: kind === 'sponsor' ? 'What should it say?' : 'A few words (optional)' });
    const name = el('input', { class: 'mk-input', type: 'text', maxlength: 32, autocomplete: 'organization', placeholder: 'Your name or business' });
    const link = el('input', { class: 'mk-input', type: 'url', inputmode: 'url', maxlength: 200, autocomplete: 'url', placeholder: 'https://', autocapitalize: 'none', spellcheck: 'false' });
    msg.value = S.message || ''; name.value = S.name || ''; link.value = S.url || '';
    const count = el('span', { class: 'mk-count', 'aria-hidden': 'true' });
    const paintCount = () => { count.textContent = Array.from(msg.value).length + '/' + maxMsg; };
    const err = el('p', { class: 'mk-err', role: 'alert', hidden: true });
    const sw = radioGroup('Colour', swatchItems(), S.color, v => { S.color = v; S.changed(); }, 'mk-swatches');
    const em = radioGroup('Emoji', emojiItems(kind === 'sponsor'), S.emoji, v => { S.emoji = v; S.changed(); }, 'mk-emoji');
    for (const [n, k] of [[msg, 'message'], [name, 'name'], [link, 'url']]) n.addEventListener('input', () => { S[k] = n.value; if (k === 'message') paintCount(); n.removeAttribute('aria-invalid'); S.changed(); });
    paintCount();
    const nodes = [
      field(kind === 'sponsor' ? 'What should it say? (up to 80 characters)' : 'A few words, if you like (up to 60)', msg), el('div', { class: 'mk-counts' }, count),
      field('Your name or business (up to 32 characters)', name), field('Link (optional, https only)', link),
      el('div', { class: 'mk-field' }, el('span', { class: 'mk-label', text: 'Colour' }), sw.box), el('div', { class: 'mk-field' }, el('span', { class: 'mk-label', text: 'Emoji' }), em.box)
    ];
    // what the buyer typed, made safe, or the reasons it is not good enough yet
    function read() {
      const out = { message: clean.text(msg.value, maxMsg), name: clean.text(name.value, 32), url: '', color: clean.color(S.color, M.DEFAULT_COLOR), emoji: clean.symbol(S.emoji, M.EMOJI, ''), errors: [] };
      const raw = clean.text(link.value, 200);
      if (raw) { out.url = clean.url(raw); if (!out.url) out.errors.push([link, 'That link must start with https:// and look like a web address.']); }
      if (!out.name) out.errors.push([name, 'Add your name or business name.']);
      if (kind === 'sponsor' && !out.message) out.errors.push([msg, 'Write what it should say.']);
      return out;
    }
    return { nodes, read, err, msg, name, link };
  }
  function showErrors(parts, errors, extra) {
    const all = (extra || []).concat(errors);
    parts.err.hidden = all.length === 0; parts.err.textContent = all.map(e => e[1]).join(' ');
    for (const [n] of all) if (n && n.setAttribute) n.setAttribute('aria-invalid', 'true');
    const first = all.find(e => e[0]); if (first && first[0].focus) { try { first[0].focus({ preventScroll: false }); } catch (e) { /* the message above still says what to fix */ } }
  }

  // ================================================================================================================ the sponsor sheet
  function openSponsor(prefill) {
    const conf = cfg(), pf = prefill && typeof prefill === 'object' ? prefill : {};
    const S = { day: '', slot: null, message: clean.text(pf.message, 80), name: clean.text(pf.name, 32), url: clean.url(pf.url || ''), color: clean.color(pf.color, M.DEFAULT_COLOR), emoji: clean.symbol(pf.emoji, M.EMOJI, ''), ref: '', changed: () => { paintPrev(); } };
    const days = M.dayList(conf, env.now()); S.day = days[0];
    const dayBox = el('div', { class: 'mk-days', role: 'group', 'aria-label': 'Day' }), hourBox = el('div', { class: 'mk-hours', role: 'group', 'aria-label': 'Hours' });
    const hourNote = el('p', { class: 'mk-hint', text: 'All times are Eastern (' + M.fmtClock(env.now(), tz()).split(' ').pop() + '), the same for everyone.' });
    function paintDays() {
      dayBox.replaceChildren(...days.map(iso => {
        const [y, mo, d] = iso.split('-').map(Number), noon = clean.wallToMs(y, mo, d, 12, 0, tz());   // (noon of that day: a time that exists on every day, to name the day by)
        const b = el('button', { class: 'mk-day', type: 'button', 'aria-pressed': iso === S.day ? 'true' : 'false', 'aria-label': M.fmtDay(noon, tz()), text: M.fmtDayShort(noon, tz()) });
        b.addEventListener('click', () => { S.day = iso; S.slot = null; paintDays(); paintHours(); S.changed(); });
        return b;
      }));
    }
    const LABEL = { open: 'Open', booked: 'Booked', onair: 'On air', held: 'Held', soon: 'Too soon', past: 'Passed' };
    function paintHours() {
      const slots = env.hours(S.day);
      if (S.slot && !slots.some(s => s.start === S.slot.start && s.state === 'open')) S.slot = null;   // (the hour was taken, or has become too soon, while the sheet was open)
      hourBox.replaceChildren(...slots.map(s => {
        const ok = s.state === 'open', on = !!S.slot && S.slot.start === s.start;
        const b = el('button', { class: 'mk-hour mk-hour-' + s.state + (on ? ' mk-hour-on' : ''), type: 'button', 'aria-pressed': ok ? (on ? 'true' : 'false') : null, disabled: ok ? null : true,
          'aria-label': M.fmtClock(s.start, tz()) + ' to ' + M.fmtClock(s.end, tz()) + ', ' + LABEL[s.state].toLowerCase() }, el('span', { class: 'mk-hour-t', text: M.fmtHourOnly(s.start, tz()) }), el('span', { class: 'mk-hour-s', text: LABEL[s.state] }));
        if (ok) b.addEventListener('click', () => { S.slot = { start: s.start, end: s.end }; S.ref = ''; paintHours(); S.changed(); });
        return b;
      }));
      if (!slots.length) hourBox.append(el('p', { class: 'mk-hint', text: 'No hours on this day.' }));
    }
    const form = formParts('sponsor', S), prev = previewBlock('sponsor');
    function paintPrev() { prev.paint({ color: S.color, name: clean.text(S.name, 32), message: clean.text(S.message, 80), emoji: S.emoji, endText: S.slot ? 'Until ' + M.fmtClock(S.slot.end, tz()) : '' }); }
    const hourErr = el('p', { class: 'mk-err', role: 'alert', hidden: true });
    const go = el('button', { class: 'mk-btn mk-btn-go', type: 'button', text: 'Continue' });
    const formView = el('div', { class: 'mk-form' }, soonNote('sponsor'),
      el('p', { class: 'mk-lead' }, priceS() + ' for one hour on the ticker and on the billboard. ', saleLine(), ' Every hour is reviewed before it goes live.'),
      el('p', { class: 'mk-label', text: 'Day' }), dayBox, el('p', { class: 'mk-label', text: 'Hour' }), hourBox, hourNote, hourErr, ...form.nodes, form.err, prev.root, go,
      el('p', { class: 'mk-fine', text: 'An advertising placement for one hour. Not affiliated with, or endorsed by, the town or any business on the map. NK15068 is a pre-alpha map and makes no promise about how many people will see this.' }));
    const reviewHost = el('div', { class: 'mk-review-host', hidden: true });
    const showForm = () => { reviewHost.hidden = true; formView.hidden = false; reviewHost.replaceChildren(); title.focus(); };
    go.addEventListener('click', async () => {
      const d = form.read();
      hourErr.hidden = true; hourErr.textContent = '';
      let hourProblem = '';
      if (!S.slot) hourProblem = 'Pick an hour first.';
      else if (!env.hours(S.day).some(s => s.start === S.slot.start && s.state === 'open')) { S.slot = null; paintHours(); hourProblem = 'That hour was just taken or is too soon. Pick another.'; }
      if (hourProblem) { hourErr.hidden = false; hourErr.textContent = hourProblem; }
      showErrors(form, d.errors);
      if (hourProblem || d.errors.length) { if (hourProblem && !d.errors.length) { const b = hourBox.querySelector('button:not([disabled])'); if (b) b.focus(); } return; }
      if (!S.ref) S.ref = M.makeRef('sponsor', M.hourKey(S.slot.start, tz()));
      const rv = await reviewBlock('sponsor', { ref: S.ref, start: S.slot.start, end: S.slot.end, message: d.message, name: d.name, url: d.url, emoji: d.emoji, color: d.color }, showForm);
      reviewHost.replaceChildren(rv.root); reviewHost.hidden = false; formView.hidden = true; scrollSheetTop(); rv.root.querySelector('h3').focus();
    });
    const title = el('h2', { class: 'hub-card-title mk-h2', tabindex: '-1', text: 'Sponsor the hour' });
    paintDays(); paintHours(); paintPrev();
    const id = openShell('sponsor', [title, formView, reviewHost], 'Sponsor the hour', { rebuild: () => { paintHours(); } });
    env.sheetOpened('sponsor', '');
    return id;
  }

  // while the owner has set no payment link for a product, the top of its sheet says so, before anyone fills in the form (the review step says it again, and its button reads "Opens soon")
  function soonNote(type) {
    const p = cfg().pay && cfg().pay[type], promo = type === 'sponsor' && cfg().promo && cfg().promo.note;
    if (promo) return el('p', { class: 'mk-soon mk-promo', role: 'note', text: promo });   // (the owner's own sentence about an offer, for example a free hour with a code)
    return p && p.url ? null : el('p', { class: 'mk-soon', role: 'note', text: 'Payment opens soon. You can try the form, but you cannot pay yet.' });
  }

  // ================================================================================================================ a spot (a flag on a square)
  function openSpot(cellId, info, where) {
    const conf = cfg(), id = cellId;
    if (!info || !info.claimable) return openNote('Spot ' + id, 'This square is not available: it is water, empty land, or too near the edge of the map.', id);
    if (info.state === 'claimed') return openCard(id, info, where);
    if (info.state === 'held') return openNote('Spot ' + id + ' is reserved', 'Someone has reserved this square and it is waiting for review. Pick another square.', id);
    const S = { message: '', name: '', url: '', color: M.DEFAULT_COLOR, emoji: M.EMOJI[0], ref: '', changed: () => paintPrev() };
    const form = formParts('flag', S), prev = previewBlock('flag');
    function paintPrev() { prev.paint({ color: S.color, name: clean.text(S.name, 32), message: clean.text(S.message, 60), emoji: S.emoji }); }
    const title = el('h2', { class: 'hub-card-title mk-h2', tabindex: '-1', text: 'Spot ' + id });
    const go = el('button', { class: 'mk-btn mk-btn-go', type: 'button', text: 'Continue' }), again = el('button', { class: 'mk-btn mk-btn-line', type: 'button', text: 'Choose another square', onclick: () => env.chooseAnother() });
    const facts = [where || '', conf.grid.size + ' m square', 'available', priceF() + ' for ' + conf.pay.flag.days + ' days'].filter(Boolean).join('  ' + MID + '  ');
    const formView = el('div', { class: 'mk-form' }, soonNote('flag'),
      el('p', { class: 'mk-eyebrow', text: 'Put your name on the map' }), el('p', { class: 'mk-lead' }, facts, saleLine() ? ' ' : '', saleLine()),
      el('p', { class: 'mk-fine', text: 'A flag with your name and a symbol over this square, for ' + conf.pay.flag.days + ' days. An advertising placement: it does not give you any land, building or right. Reviewed before it goes live. NK15068 is a pre-alpha map and makes no promise about how many people will see this.' }),
      ...form.nodes, form.err, prev.root, go, again);
    const reviewHost = el('div', { class: 'mk-review-host', hidden: true });
    const showForm = () => { reviewHost.hidden = true; formView.hidden = false; reviewHost.replaceChildren(); title.focus(); };
    go.addEventListener('click', async () => {
      const d = form.read(); showErrors(form, d.errors);
      if (d.errors.length) return;
      if (!env.cellInfo(id) || env.cellInfo(id).state !== 'free') { showErrors(form, [], [[null, 'That square was just taken. Choose another.']]); return; }
      if (!S.ref) S.ref = M.makeRef('flag', id);
      const rv = await reviewBlock('flag', { ref: S.ref, cell: id, where, message: d.message, name: d.name, url: d.url, emoji: d.emoji, color: d.color }, showForm);
      reviewHost.replaceChildren(rv.root); reviewHost.hidden = false; formView.hidden = true; scrollSheetTop(); rv.root.querySelector('h3').focus();
    });
    paintPrev();
    const oid = openShell('spot', [title, formView, reviewHost], 'Spot ' + id, { cell: id });
    env.sheetOpened('spot', id);
    return oid;
  }
  // a short note in a sheet (a square that cannot be bought, or is reserved)
  function openNote(heading, text, cellId) {
    const title = el('h2', { class: 'hub-card-title mk-h2', tabindex: '-1', text: heading });
    const oid = openShell('note', [title, el('p', { class: 'mk-lead', text }), el('div', { class: 'mk-actions' }, el('button', { class: 'mk-btn mk-btn-line', type: 'button', text: 'Choose another square', onclick: () => env.chooseAnother() }))], heading, { cell: cellId });
    env.sheetOpened('note', cellId || ''); return oid;
  }
  // a square that is taken: who, what, until when, and the way to the link (its host shown), and the way to take another square
  async function openCard(cellId, info, where) {
    const row = info.row, site = await ext.site(), rep = clean.reportHref(site, 'Report spot ' + cellId, 'I want to report spot ' + cellId + ' on NK15068.\n\nWhat is wrong:\n');
    const title = el('h2', { class: 'hub-card-title mk-h2', tabindex: '-1' }, row.emoji ? el('span', { class: 'mk-card-e', text: row.emoji + ' ' }) : null, row.name || 'Spot ' + cellId);
    const until = row.expires != null ? 'Claimed until ' + M.fmtDate(row.expires, tz()) : 'Claimed';
    const node = el('div', { class: 'mk-card' },
      el('p', { class: 'mk-eyebrow', text: 'Spot ' + cellId + (where ? '  ' + MID + '  ' + where : '') }),
      row.message ? el('p', { class: 'mk-card-m', text: row.message }) : null, el('p', { class: 'mk-card-u', text: until }),
      row.url ? el('p', { class: 'mk-card-l' }, el('a', { href: row.url, target: '_blank', rel: 'noopener noreferrer nofollow', text: clean.host(row.url) }), el('span', { class: 'mk-hint', text: ' (opens another site)' })) : null,
      el('div', { class: 'mk-actions' }, el('button', { class: 'mk-btn mk-btn-go', type: 'button', text: 'Put your name on the map', onclick: () => env.chooseAnother(true) })),
      el('p', { class: 'mk-fine', text: 'An advertising placement. It is not affiliated with, or endorsed by, the town or any business on the map.' }),
      rep ? el('p', { class: 'mk-fine' }, el('a', Object.assign({ href: rep, text: 'Report this spot' }, rep.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {}))) : null);
    const oid = openShell('card', [title, node], 'Spot ' + cellId, { cell: cellId });
    env.sheetOpened('card', cellId); return oid;
  }
  // a square that is reserved but not yet shown
  function openReserved(cellId) { return openNote('Spot ' + cellId + ' is reserved', 'This square is reserved and waiting for review.', cellId); }

  // ================================================================================================================ About
  async function openAbout() {
    const site = await ext.site(), mail = M.mailOk(site && site.contactEmail), conf = cfg(), rep = mail ? null : clean.reportHref(site, 'NK15068 map: a question or a correction');
    const tip = site && site.tip && clean.url(site.tip.url || '') ? site.tip : null;
    const rel = p => (typeof p === 'string' && /^[\w./-]+\.html?$/.test(p) && !p.includes('..') && !p.startsWith('/') ? p : '');
    const links = [rel(site && site.terms) ? el('a', { href: rel(site.terms), target: '_blank', rel: 'noopener', text: 'Terms' }) : null, rel(site && site.privacy) ? el('a', { href: rel(site.privacy), target: '_blank', rel: 'noopener', text: 'Privacy' }) : null].filter(Boolean);
    const nodes = [
      el('span', { class: 'nks-dialog-label', text: 'What this is' }), el('p', { text: (site && site.operator ? 'Published by ' + clean.text(site.operator, 120) + '. ' : '') + 'A pre-alpha 3D map of New Kensington and Arnold made from open data. It is not official: not the city, a school, a fire company, a news publisher or an emergency service. In an emergency call 911.' }),
      el('span', { class: 'nks-dialog-label', text: 'What a sponsor hour is' }), el('p', { text: 'One hour of your message on the ticker and on the billboard on the map (' + priceS() + '). It is advertising, reviewed by us before it shows, and it can be removed.' }),
      el('span', { class: 'nks-dialog-label', text: 'What a spot is' }), el('p', { text: 'A flag with your name over a ' + conf.grid.size + ' m square of the map (' + priceF() + ' for ' + conf.pay.flag.days + ' days). It is advertising, reviewed by us before it shows, and it can be removed.' }),
      el('span', { class: 'nks-dialog-label', text: 'What they are not' }), el('p', { text: 'They are advertising placements. They are not ownership of land, buildings, businesses or anything real. The sponsors and businesses shown are not affiliated with each other, and are not endorsed by the town.' }),
      el('span', { class: 'nks-dialog-label', text: 'Payments' }), el('p', { text: 'You pay on the payment provider\'s own page, in another tab. This site never sees your card.' }),
      links.length ? el('p', {}, ...links.flatMap((l, i) => (i ? [' ' + MID + ' ', l] : [l]))) : null,
      mail ? el('p', {}, 'Contact: ', el('a', { href: 'mailto:' + mail, text: mail })) : (rep ? el('p', {}, 'Questions or corrections: ', el('a', { href: rep, target: '_blank', rel: 'noopener noreferrer', text: 'the site\'s correction form' })) : null),
      // (the business phone, site.json "contactPhone": a tel: link, only when it is a whole US number)
      (() => { const p = clean.text(site && site.contactPhone, 24), d = p.replace(/\D/g, ''); const ok = /^\+?[0-9 ().-]{10,20}$/.test(p) && (d.length === 10 || (d.length === 11 && d[0] === '1'));
        return ok ? el('p', {}, 'Call: ', el('a', { href: 'tel:+' + (d.length === 10 ? '1' + d : d), text: p })) : null; })(),
      tip ? el('p', {}, el('a', { href: clean.url(tip.url), target: '_blank', rel: 'noopener noreferrer', text: clean.text(tip.label, 40) || 'Support the map' })) : null,
      el('p', {}, el('button', { class: 'hub-linkbtn hub-linkbtn-dark', type: 'button', text: 'Map data credit', onclick: () => ext.creditDialog() }))
    ].filter(Boolean);
    return ext.dialogNode('About sponsors and spots', nodes);
  }

  return { bar, chip, showBar, flashChip, paintChip, paintBar, barRects, openSponsor, openSpot, openCard, openNote, openReserved, openAbout, closeAll, isOpen, current: () => current, refresh: () => { if (current && current.rebuild) current.rebuild(); }, btnSponsor, btnSpot };
}
