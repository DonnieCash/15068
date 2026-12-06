// NK15068 "Your town. Your five minutes." (the "five" layer): the invitation to the five-minute takeover of the map, and the way to send an idea for one.
// Nothing is charged here. The visitor writes an idea in their own words, and the page hands the text to their own share sheet, to their mail program (only
// when the site settings name a contact address) or to their clipboard. A person reads every idea before anything is shown.
// The owner's Desk (the small back office on this site's OWN address): when config.json switches it on, the request gets one more button, "Send it to NK15068",
// which hands the idea, the name and the reference to the Desk's form (POST /desk/v1/tip). Nothing is sent before the visitor presses it, and with the switch
// off (the default) this layer sends nothing anywhere.
// The takeover itself (the map changing for five minutes) is not in this file. This layer never says that it runs today.
import * as clean from '../lib/clean.js';

export const EXAMPLES = [
  'Turn Fifth Avenue into an art exhibition.',
  'Celebrate someone\'s birthday across the town.',
  'Give visitors a tour of a local business.',
  'Tell the story of a historic building.',
  'Promote a community event.',
  'Bring attention to a family that needs help.'
];
export const LIMITS = { idea: 600, name: 60 };
const MAIL = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[A-Za-z]{2,}$/;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// the reference a visitor quotes: NK-5-<the day in New York as yymmdd>-<four characters that cannot be misread>
export function makeRef(nowMs, bytes) {
  let day = '000000';
  try { day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: '2-digit', month: '2-digit', day: '2-digit' }).format(new Date(nowMs)).replace(/\D/g, '').slice(0, 6); } catch (e) { /* the day stays 000000 */ }
  let tail = ''; for (let i = 0; i < 4; i++) tail += ABC[(bytes && bytes[i] != null ? bytes[i] : Math.floor(Math.random() * 256)) % ABC.length];
  return 'NK-5-' + day + '-' + tail;
}
// the text the visitor sends: their own words, cleaned of markup and hidden characters, a name if they gave one, the reference
export function compose(d) {
  const idea = clean.text(d && d.idea, LIMITS.idea), name = clean.text(d && d.name, LIMITS.name);
  return ['NK15068: my five minutes', 'Idea: ' + idea, 'From: ' + (name || '(no name given)'), 'Reference: ' + (d && d.ref ? d.ref : ''), 'Sent from the NK15068 map'].join('\n');
}

// the settings (config.json), checked: a wrong value falls back to the default. The Desk's address must be a path on this site (no host, no query, no "..").
export function mergeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, d = r.desk && typeof r.desk === 'object' ? r.desk : {};
  const url = typeof d.url === 'string' && d.url.length <= 80 && /^\/[A-Za-z0-9_-]+(\/[A-Za-z0-9._-]+)*$/.test(d.url) && d.url.indexOf('..') < 0 ? d.url : '/desk/v1/tip';
  return { desk: { enabled: d.enabled === true, url } };
}
// what goes to the Desk: the columns of its form. The idea and the name are the visitor's own words; no way to reach them is sent, and the last field stays
// empty (the Desk reads a filled one as a robot).
export function deskBody(d) {
  const idea = clean.text(d && d.idea, LIMITS.idea), name = clean.text(d && d.name, LIMITS.name);
  return { kind: 'idea', text: 'Idea: ' + idea + '\nFrom: ' + (name || '(no name given)'), ref: clean.text(d && d.ref, 40), item: '', contact: '', website: '' };
}
// one POST to the Desk at this site's own address. Answers { ok: true } or { ok: false, message }: a plain sentence, the Desk's own when it gave one.
export async function sendToDesk(path, body, timeoutMs = 12000) {
  const fail = 'It could not be sent just now.';
  let timer = null;
  try {
    const u = new URL(path, location.origin);
    if (u.origin !== location.origin) return { ok: false, message: fail };
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    if (ctl) timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(u.href, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined });
    let data = null; try { data = await res.json(); } catch (e) { data = null; }
    if (res.ok && data && data.ok === true) return { ok: true };
    return { ok: false, message: data && typeof data.message === 'string' && clean.text(data.message, 200) ? clean.text(data.message, 200) : fail };
  } catch (e) { return { ok: false, message: fail }; }
  finally { if (timer) clearTimeout(timer); }
}

export async function init(ext) {
  const el = ext.el;
  ext.loadCss(new URL('five.css', import.meta.url).href);
  let isOpen = false, last = null, sent = 0;
  let raw = null;
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) raw = await r.json(); } catch (e) { /* no settings: the Desk stays off */ }
  let cfg = mergeConfig(raw);

  const topBtn = el('button', { class: 'nks-topbtn fv-topbtn', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'Your town. Your five minutes. What would you do with five minutes?' },
    el('span', { class: 'fv-top-long', text: 'Your 5 minutes' }), el('span', { class: 'fv-top-short', text: '5 min' }));
  topBtn.addEventListener('click', () => { if (isOpen) ext.closeSheet(); else open(); });
  ext.dom.topActions.insertBefore(topBtn, ext.dom.topActions.firstChild);

  async function open() {
    const site = await ext.site();
    const mail = site && typeof site.contactEmail === 'string' && MAIL.test(site.contactEmail) && site.contactEmail.length <= 120 ? site.contactEmail : '';
    const rel = s => (typeof s === 'string' && /^[\w./-]+\.html$/.test(s) && !s.includes('..') && !s.startsWith('/') ? s : '');

    const idea = el('textarea', { class: 'fv-area', rows: 4, maxlength: String(LIMITS.idea), placeholder: 'Make the whole town celebrate my grandmother\'s birthday...' });
    const name = el('input', { class: 'fv-input', type: 'text', maxlength: String(LIMITS.name), autocomplete: 'off' });
    const err = el('p', { class: 'fv-err', role: 'alert', hidden: true });
    const sendHost = el('div', { class: 'fv-send', hidden: true });
    const chips = el('ul', { class: 'fv-chips', 'aria-label': 'Ideas to start from' }, ...EXAMPLES.map(t => {
      const b = el('button', { class: 'fv-chip', type: 'button', text: t });
      b.addEventListener('click', () => { idea.value = t; err.hidden = true; idea.focus(); });
      return el('li', {}, b);
    }));

    function claim() {
      const words = clean.text(idea.value, LIMITS.idea);
      if (words.length < 3) { err.textContent = 'Write a few words first: what should New Kensington see?'; err.hidden = false; idea.focus(); return; }
      err.hidden = true;
      let bytes = null; try { bytes = crypto.getRandomValues(new Uint8Array(4)); } catch (e) { /* the reference falls back to Math.random */ }
      const ref = makeRef(ext.now(), bytes), text = compose({ idea: words, name: name.value, ref });
      const mine = { ref, text, sent: false }, desk = cfg.desk.enabled;
      last = mine;
      const out = el('textarea', { class: 'fv-out', readonly: true, rows: 6, 'aria-label': 'Your request, ready to send' }); out.value = text;
      const status = el('p', { class: 'fv-status', role: 'status', 'aria-live': 'polite' });
      const yourself = 'Send your request to NK15068 yourself' + (mail ? ', by email or' : ',') + ' the way you found this map: a message to the page or the person that shared it. Keep your reference.';
      const fineSend = el('p', { class: 'fv-fine', text: desk
        ? 'Nothing has been sent yet. "Send it to NK15068" hands your idea, the name you gave and your reference to NK15068. It is kept for 90 days and seen only by the site\'s owner; an AI service may read it first to sort it. Or s' + yourself.slice(1)
        : 'This page has sent nothing and saved nothing. ' + yourself });
      // (with the Desk as the first way, the visitor's own ways step back to plain buttons)
      const way = desk ? 'fv-btn fv-btn-line' : 'fv-btn fv-btn-go';
      const copyBtn = el('button', { class: 'fv-btn fv-btn-line', type: 'button', text: 'Copy it' });
      copyBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); status.textContent = 'Copied. Paste it into a message to NK15068.'; }
        catch (e) { out.focus(); out.select(); status.textContent = 'Your browser would not copy for you. Copy the text in the box by hand.'; }
      });
      const buttons = [];
      if (desk) {
        const sendBtn = el('button', { class: 'fv-btn fv-btn-go fv-desk', type: 'button', text: 'Send it to NK15068' });
        sendBtn.addEventListener('click', async () => {
          if (sendBtn.disabled) return;
          sendBtn.disabled = true; status.textContent = 'Sending...';
          const r = await sendToDesk(cfg.desk.url, deskBody({ idea: words, name: name.value, ref }));
          if (r.ok) {
            sent += 1; mine.sent = true; sendBtn.textContent = 'Sent';
            status.textContent = 'Sent to NK15068. A person reads every idea. Keep your reference: ' + ref + '.';
            fineSend.textContent = 'Your idea, the name you gave and your reference were sent to NK15068. They are kept for 90 days and seen only by the site\'s owner; an AI service may read the idea first to sort it.';
          } else { sendBtn.disabled = false; status.textContent = r.message + ' You can still share or copy it.'; }
        });
        buttons.push(sendBtn);
      }
      if (typeof navigator.share === 'function') {
        const shareBtn = el('button', { class: way, type: 'button', text: 'Share it' });
        shareBtn.addEventListener('click', () => {
          try { navigator.share({ title: 'My five minutes on NK15068', text }).then(() => { status.textContent = 'Handed to your phone. Choose NK15068 there.'; }, e => { if (!e || e.name !== 'AbortError') status.textContent = 'Your phone would not share it. Copy it instead.'; }); }
          catch (e) { status.textContent = 'Your phone would not share it. Copy it instead.'; }
        });
        buttons.push(shareBtn);
      }
      if (mail) buttons.push(el('a', { class: way, href: 'mailto:' + mail + '?subject=' + encodeURIComponent('NK15068 my five minutes ' + ref) + '&body=' + encodeURIComponent(text), text: 'Send by email' }));
      buttons.push(copyBtn);
      // (with the Desk on, the button that sends comes right under the reference, so that it is on the screen without scrolling; the text that is sent follows)
      const actions = el('div', { class: 'fv-actions' }, ...buttons);
      sendHost.replaceChildren(
        el('h3', { class: 'fv-h3', tabindex: '-1', text: desk ? 'Your request is ready' : 'Send it to NK15068' }),
        el('p', { class: 'fv-label', text: 'Your reference' }), el('p', { class: 'fv-ref', text: ref }),
        ...(desk ? [actions, status, out] : [out, actions, status]), fineSend);
      sendHost.hidden = false;
      const h = sendHost.querySelector('h3'); try { h.focus({ preventScroll: false }); } catch (e) { /* the focus stays where it was */ }
      if (typeof h.scrollIntoView === 'function') { try { h.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not every browser takes the option */ } }
    }

    const claimBtn = el('button', { class: 'fv-btn fv-btn-go fv-claim', type: 'button', text: 'Claim your five minutes' });
    claimBtn.addEventListener('click', claim);
    const exploreBtn = el('button', { class: 'fv-btn fv-btn-line fv-explore', type: 'button', text: 'Explore the town' });
    exploreBtn.addEventListener('click', () => ext.closeSheet());
    const links = [rel(site && site.terms) ? el('a', { href: rel(site.terms), target: '_blank', rel: 'noopener', text: 'Terms' }) : null, rel(site && site.privacy) ? el('a', { href: rel(site.privacy), target: '_blank', rel: 'noopener', text: 'Privacy' }) : null].filter(Boolean);
    const fine = el('p', { class: 'fv-fine' }, 'What visitors make here is their own. It is not an official statement and it is not news. NK15068 is not run by the cities.');
    links.forEach(a => { fine.append(' ', a); });

    ext.openSheet([
      el('p', { class: 'hub-eyebrow', text: 'New Kensington, PA' }),
      el('h2', { class: 'hub-card-title fv-title', tabindex: '-1', text: 'What would you do with five minutes?' }),
      el('p', { class: 'fv-lead' }, el('b', { text: 'Your town. Your five minutes.' }), ' For $5, tell us what you want New Kensington to see, and for five minutes this map becomes your canvas.'),
      el('label', { class: 'fv-label' }, el('span', { text: 'Tell us in your own words' }), idea),
      el('p', { class: 'fv-hint', text: 'Leave out phone numbers and home addresses.' }),
      el('p', { class: 'fv-label', text: 'Or start from one of these' }),
      chips,
      el('label', { class: 'fv-label' }, el('span', { text: 'Your name or business (if you like)' }), name),
      err,
      el('div', { class: 'fv-actions' }, claimBtn, exploreBtn),
      sendHost,
      el('ol', { class: 'fv-how', 'aria-label': 'How it works right now' },
        el('li', { text: 'Write your idea and send it to us. It costs nothing to ask.' }),
        el('li', { text: 'A person reads every idea. Nothing goes up by itself.' }),
        el('li', { text: 'Launch day: a good idea earns a code for a free hour on the town billboard.' }),
        el('li', { text: 'The five-minute takeover of the whole map opens next. It will be $5, paid only after your idea is approved.' })),
      fine
    ], { label: 'Your town. Your five minutes.', onClose: () => { isOpen = false; topBtn.setAttribute('aria-expanded', 'false'); ext.hash.set('five', null); try { topBtn.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } });
    isOpen = true; topBtn.setAttribute('aria-expanded', 'true'); ext.hash.set('five', '1');
  }

  // what the layer offers to the other layers and to the tests
  const api = ext.api.five = { open: () => open(), close: () => { if (isOpen) ext.closeSheet(); }, isOpen: () => isOpen, examples: () => EXAMPLES.slice(), last: () => (last ? Object.assign({}, last) : null),
    state: () => ({ desk: cfg.desk.enabled, url: cfg.desk.url, sent }) };
  // (on this PC only, a test may switch the settings: the next request is prepared with them)
  if (ext.localHost) api.setConfig = patch => { cfg = mergeConfig(Object.assign({}, raw || {}, patch && typeof patch === 'object' ? patch : {})); return api.state(); };

  // a link that opens the invitation: #five
  const wanted = () => { const v = ext.hash.get('five'); return v !== null && v !== undefined; };
  if (wanted()) open();
  addEventListener('hashchange', () => { if (wanted() && !isOpen) open(); });
}
