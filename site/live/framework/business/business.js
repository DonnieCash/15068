// PART 4 of 5: the business configuration.
// One file, business.json, says who the business is, how it looks, which environment and
// inventory it uses, and what its commerce step does. Nothing here knows about 3D.
import { text, isColour, safeUrl } from '../util.js';

const DEFAULTS = {
  accent: '#ff6a2b',   // buttons, prices, highlights
  ink: '#111318',      // text on light surfaces
  paper: '#f6f4ef',    // panel background
  night: '#0c0e12'     // bars over the 3D view
};

export async function loadBusiness(baseUrl) {
  const url = new URL('business.json', baseUrl);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('This storefront has no business.json (' + res.status + ').');
  return normalizeBusiness(await res.json(), baseUrl);
}

export function normalizeBusiness(raw, baseUrl) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const brandIn = raw.brand && typeof raw.brand === 'object' ? raw.brand : {};
  const brand = {};
  for (const k of Object.keys(DEFAULTS)) brand[k] = isColour(brandIn[k]) ? brandIn[k].trim() : DEFAULTS[k];
  const c = raw.commerce && typeof raw.commerce === 'object' ? raw.commerce : {};
  const contactIn = raw.contact && typeof raw.contact === 'object' ? raw.contact : {};
  const fin = c.finance && typeof c.finance === 'object' ? c.finance : null;
  // the day the stock and prices were read, so notices can say it ("{asOf}" in the notice texts becomes "Nov 28, 2026")
  const asOf = asOfText(raw.asOf);
  if (raw.asOf && !asOf) console.warn('[nks] business.json "asOf" is not a real date (write it as YYYY-MM-DD): ' + raw.asOf);
  const dated = (v, max) => text(fillAsOf(v == null ? '' : String(v), asOf), max);
  return {
    id: text(raw.id, 40) || 'store',
    name: text(raw.name, 60) || 'Storefront',
    tagline: text(raw.tagline, 80),
    fictional: raw.fictional === true,
    // notice: the full sentence about what this page is and is not (shown in the list, the "?" dialog and when the pill is tapped).
    // noticeShort: the one-line version for the pill over the 3D view. titleNote: added to the browser tab's title.
    // sourceNote: a small line under every price ("As listed on the dealer's website on {asOf}").
    notice: dated(raw.notice, 360),
    noticeShort: dated(raw.noticeShort, 90),
    // viewNote: a few words shown in the small pill under the notice over the 3D view, for what is not what it looks like (for example "3D cars are stand-ins")
    viewNote: dated(raw.viewNote, 60),
    titleNote: dated(raw.titleNote, 60),
    sourceNote: dated(raw.sourceNote, 140),
    asOf,
    itemNoun: text(raw.itemNoun, 20) || 'item',
    itemNounPlural: text(raw.itemNounPlural, 24) || (text(raw.itemNoun, 20) || 'item') + 's',
    variantLabel: text(raw.variantLabel, 20) || 'Size',
    currency: text(raw.currency, 3) || 'USD',
    locale: text(raw.locale, 12) || 'en-US',
    brand,
    // ?env=name.json picks another space file from the same folder (for trying a new version of a space beside the live one)
    environmentUrl: safeUrl((() => { try { const e = new URLSearchParams(location.search).get('env'); if (e && /^[\w.-]+\.json$/.test(e) && !e.includes('..')) return e; } catch (err) { /* no address bar: the setting */ } return raw.environment || 'environment.json'; })(), baseUrl),
    inventoryUrl: safeUrl(raw.inventory || 'inventory.json', baseUrl),
    homeUrl: safeUrl(raw.home || '', baseUrl),
    homeLabel: text(raw.homeLabel, 30) || 'Back',
    hint: text(raw.hint, 120),
    contact: {
      address: text(contactIn.address, 120),
      phone: text(contactIn.phone, 30),
      email: text(contactIn.email, 80),
      hours: text(contactIn.hours, 120)
    },
    commerce: {
      type: ['demo', 'inquiry', 'link'].includes(c.type) ? c.type : 'demo',
      label: text(c.label, 40) || 'Ask about this item',
      linkLabel: text(c.linkLabel, 40),
      message: text(c.message, 400) || 'Hello, I am interested in {name}{sizePart} ({sku}), listed at {price}. Is it still available?',
      note: dated(c.note, 240),
      channels: Array.isArray(c.channels) ? c.channels.slice(0, 4).map(normalizeChannel).filter(Boolean) : [],
      finance: fin ? {
        apr: num(fin.apr, 0, 40, 7.9),
        termMonths: num(fin.termMonths, 6, 96, 60),
        downPayment: num(fin.downPayment, 0, 1e6, 1000),
        note: text(fin.note, 240) || 'Estimate only. Not an offer of credit.'
      } : null
    },
    pages: Array.isArray(raw.pages) ? raw.pages.slice(0, 24).map(p => normalizePage(p, baseUrl, asOf)).filter(Boolean) : [],
    credits: Array.isArray(raw.credits) ? raw.credits.map(s => text(s, 160)).filter(Boolean).slice(0, 8) : [],
    nkdrivePlaceId: text(raw.nkdrive_place_id, 60) || null,
    baseUrl: String(baseUrl)
  };
}

function normalizeChannel(ch) {
  if (!ch || typeof ch !== 'object') return null;
  const type = ['email', 'sms', 'tel', 'link'].includes(ch.type) ? ch.type : null;
  if (!type) return null;
  return {
    type,
    label: text(ch.label, 40),
    to: text(ch.to, 120),
    subject: text(ch.subject, 120),
    message: text(ch.message, 300),
    url: text(ch.url, 300)
  };
}

// A page of the business's own site that lives in the space as a thing you can tap
// (the door, the window, the sign): what it says, and what you can do from it.
// Every part is optional except id and title. Text only: nothing here collects a visitor's details.
const PAGE_ICONS = ['info', 'doc', 'shield', 'phone', 'clock', 'search', 'card', 'pin', 'car', 'dollar'];
function normalizePage(p, baseUrl, asOf = '') {
  if (!p || typeof p !== 'object') return null;
  const id = text(p.id, 40).replace(/[^A-Za-z0-9._-]/g, '');
  if (!id) return null;
  const dated = (s, max) => text(fillAsOf(s == null ? '' : String(s), asOf), max);   // "{asOf}" becomes the day the business's details were read
  const lines = (v, n, max) => (Array.isArray(v) ? v.slice(0, n).map(s => dated(s, max)).filter(Boolean) : []);
  return {
    id,
    title: text(p.title, 60) || id,
    icon: PAGE_ICONS.includes(p.icon) ? p.icon : 'info',
    summary: dated(p.summary, 160),
    body: lines(p.body, 8, 500),
    list: lines(p.list, 16, 260),
    facts: Array.isArray(p.facts) ? p.facts.slice(0, 12).map(f => (Array.isArray(f) ? [dated(f[0], 40), dated(f[1], 120)] : null)).filter(f => f && f[0] && f[1]) : [],
    image: safeUrl(p.image, baseUrl),
    imageAlt: text(p.imageAlt, 240),   // what the picture shows, for a screen reader (the title is used when it is left out)
    actions: Array.isArray(p.actions) ? p.actions.slice(0, 5).map(normalizeChannel).filter(Boolean) : []
  };
}

function num(v, lo, hi, dflt) {
  const n = Number(v);
  return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

// "2026-11-28" -> "Nov 28, 2026". Anything else, and any date that does not exist (2026-02-31), gives "".
function asOfText(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v.trim() : '');
  if (!m) return '';
  const y = +m[1], mo = +m[2], da = +m[3], d = new Date(Date.UTC(y, mo - 1, da));
  if (isNaN(d.getTime()) || d.getUTCFullYear() !== y || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== da) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// "{asOf}" in a text becomes the date. With no valid date the token and the little word before it ("on", "as of", "from")
// are left out, so a sentence never reads "as listed on ." with a hole in it.
function fillAsOf(s, asOf) {
  return asOf ? s.replace(/\{asOf\}/g, asOf) : s.replace(/\s*(?:\b(?:on|as of|from)\s+)?\{asOf\}/gi, '');
}

// Puts the business's colours and name on the page.
export function applyBranding(business, root) {
  const s = root.style;
  s.setProperty('--nks-accent', business.brand.accent);
  s.setProperty('--nks-ink', business.brand.ink);
  s.setProperty('--nks-paper', business.brand.paper);
  s.setProperty('--nks-night', business.brand.night);
  s.setProperty('--nks-on-accent', readableOn(business.brand.accent));
  // a preview says so in the tab's title too, so a saved or shared tab does not pass for the business's own site
  document.title = business.titleNote ? business.name + ' - ' + business.titleNote : business.tagline ? business.name + ' - ' + business.tagline : business.name;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = business.brand.night;
}

// Black or white, whichever reads better on the given colour.
function readableOn(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.4 ? '#111318' : '#ffffff';
}
