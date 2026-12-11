// NK15068 legal pages: fills the two blanks (the operator's name and the contact) from the site's own settings file (../site.json).
// With scripts off, or when the file is missing or a value is empty, the blanks keep the words printed in them ("see the About dialog on the map").
// The words go through the shared cleaner first and are put in as text; the link is built with the page's own functions, never from HTML text.
// A contact EMAIL becomes a mail link; with none, the address in site.json ("contactUrl", https) becomes the link: the site's public correction form, or the site's own
// private contact page.
import { text, url } from '../lib/clean.js';

// one address, no spaces, no quotes or brackets, a dot in the part after the @ (a plain test; the mail program does the real one)
const EMAIL = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[A-Za-z]{2,}$/;
// a US phone number as people write it: digits, spaces, dots, dashes, brackets, an optional leading +
const PHONE = /^\+?[0-9 ().-]{10,20}$/;

async function main() {
  let site = {};
  try {
    const r = await fetch(new URL('../site.json', import.meta.url), { cache: 'no-store' });
    if (r.ok) site = await r.json();
  } catch (e) { /* no settings file: the printed words stay */ }
  const operator = text(site && site.operator, 120), email = text(site && site.contactEmail, 120), form = url(site && site.contactUrl, { max: 300 });
  if (operator) for (const s of document.querySelectorAll('[data-site="operator"]')) s.textContent = operator;
  if (EMAIL.test(email)) {
    for (const s of document.querySelectorAll('[data-site="contactEmail"]')) {
      const a = document.createElement('a'); a.href = 'mailto:' + email; a.textContent = email;
      s.replaceChildren(a);
    }
    // the warning about the public correction form does not apply when there is an email address
    for (const s of document.querySelectorAll('[data-site="formWarning"]')) s.remove();
  } else if (form) {
    // the site's OWN contact page (the same address as this page: the owner's Desk, /desk/contact) is private, so the warning about a public form does not apply;
    // any other address is taken to be the public correction form, and the warning stays
    let own = false; try { own = new URL(form).host === location.host; } catch (e) { own = false; }
    for (const s of document.querySelectorAll('[data-site="contactEmail"]')) {
      const a = document.createElement('a'); a.href = form; a.textContent = own ? 'the NK15068 contact page' : 'the correction form on the NK15068 GitHub page';
      if (!own) { a.rel = 'noopener noreferrer'; a.target = '_blank'; }
      s.replaceChildren(a);
    }
    if (own) for (const s of document.querySelectorAll('[data-site="formWarning"]')) s.remove();
  }
  // the business phone (site.json "contactPhone", for example 724-777-2212): added after the contact as " or call <number>", a tel: link; nothing when it is empty
  const phone = text(site && site.contactPhone, 24), digits = phone.replace(/\D/g, '');
  if (PHONE.test(phone) && (digits.length === 10 || (digits.length === 11 && digits[0] === '1'))) {
    for (const s of document.querySelectorAll('[data-site="contactEmail"]')) {
      const a = document.createElement('a'); a.href = 'tel:+' + (digits.length === 10 ? '1' + digits : digits); a.textContent = phone;
      s.append(' or call ', a);
    }
  }
}
main();
