// NK15068 "Your town. Your five minutes." (the "five" layer): the invitation to the five-minute takeover of the map, and the way to send an idea for one.
// Nothing is charged here and nothing is sent to this site: the visitor writes an idea in their own words, and the page hands the text to their own share sheet,
// to their mail program (only when the site settings name a contact address) or to their clipboard. A person reads every idea before anything is shown.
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

export async function init(ext) {
  const el = ext.el;
  ext.loadCss(new URL('five.css', import.meta.url).href);
  let isOpen = false, last = null;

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
      last = { ref, text };
      const out = el('textarea', { class: 'fv-out', readonly: true, rows: 6, 'aria-label': 'Your request, ready to send' }); out.value = text;
      const status = el('p', { class: 'fv-status', role: 'status', 'aria-live': 'polite' });
      const copyBtn = el('button', { class: 'fv-btn fv-btn-line', type: 'button', text: 'Copy it' });
      copyBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); status.textContent = 'Copied. Paste it into a message to NK15068.'; }
        catch (e) { out.focus(); out.select(); status.textContent = 'Your browser would not copy for you. Copy the text in the box by hand.'; }
      });
      const buttons = [];
      if (typeof navigator.share === 'function') {
        const shareBtn = el('button', { class: 'fv-btn fv-btn-go', type: 'button', text: 'Share it' });
        shareBtn.addEventListener('click', () => {
          try { navigator.share({ title: 'My five minutes on NK15068', text }).then(() => { status.textContent = 'Handed to your phone. Choose NK15068 there.'; }, e => { if (!e || e.name !== 'AbortError') status.textContent = 'Your phone would not share it. Copy it instead.'; }); }
          catch (e) { status.textContent = 'Your phone would not share it. Copy it instead.'; }
        });
        buttons.push(shareBtn);
      }
      if (mail) buttons.push(el('a', { class: 'fv-btn fv-btn-go', href: 'mailto:' + mail + '?subject=' + encodeURIComponent('NK15068 my five minutes ' + ref) + '&body=' + encodeURIComponent(text), text: 'Send by email' }));
      buttons.push(copyBtn);
      sendHost.replaceChildren(
        el('h3', { class: 'fv-h3', tabindex: '-1', text: 'Send it to NK15068' }),
        el('p', { class: 'fv-label', text: 'Your reference' }), el('p', { class: 'fv-ref', text: ref }),
        out, el('div', { class: 'fv-actions' }, ...buttons), status,
        el('p', { class: 'fv-fine', text: 'This page has sent nothing and saved nothing. Send your request to NK15068 yourself' + (mail ? ', by email or' : ',') + ' the way you found this map: a message to the page or the person that shared it. Keep your reference.' }));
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
      el('p', { class: 'fv-lead' }, el('b', { text: 'Your town. Your five minutes.' }), ' Tell us what you want New Kensington to see, and for five minutes this map becomes your canvas.'),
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
        el('li', { text: 'Right now an hour on the town billboard is free: send your message with your honest feedback on the map.' }),
        el('li', { text: 'The five-minute takeover of the whole map opens next. It is free for now, and every idea is read before it shows.' })),
      fine
    ], { label: 'Your town. Your five minutes.', onClose: () => { isOpen = false; topBtn.setAttribute('aria-expanded', 'false'); ext.hash.set('five', null); try { topBtn.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } });
    isOpen = true; topBtn.setAttribute('aria-expanded', 'true'); ext.hash.set('five', '1');
  }

  // what the layer offers to the other layers and to the tests
  ext.api.five = { open: () => open(), close: () => { if (isOpen) ext.closeSheet(); }, isOpen: () => isOpen, examples: () => EXAMPLES.slice(), last: () => (last ? Object.assign({}, last) : null) };

  // a link that opens the invitation: #five
  const wanted = () => { const v = ext.hash.get('five'); return v !== null && v !== undefined; };
  if (wanted()) open();
  addEventListener('hashchange', () => { if (wanted() && !isOpen) open(); });
}
