// PART 2 of 5: the inventory.
// Reads inventory.json and turns its rows into products. Nothing here knows about 3D.
//
// The file shape is the one the first store build settled on, unchanged:
//   { "placeholder": true|false,
//     "items": [ { sku, name, brand, model, colourway, size, condition, price, image, slot } ] }
// Optional extras per row: images[], thumbs[], features[], description, priceNote, specs, status, group, display, buyUrl.
//
// Rows that share a group (or the same brand + model + colourway + slot) become one product
// with several variants, for example one shoe in five sizes. A row on its own is one product.
//
// Rules carried over from that build: only known fields are kept, text is trimmed and capped,
// "$220" is read as 220, no price means "price on request", a repeated sku is dropped and
// reported, and placeholder: true marks everything as sample stock.
import { text, safeUrl } from '../util.js';

const SKU = /^[A-Za-z0-9._-]{1,40}$/;
const STATUSES = ['available', 'reserved', 'sold'];

export async function loadInventory(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('This storefront has no inventory file (' + res.status + ').');
  return normalizeInventory(await res.json(), url);
}

export function normalizeInventory(raw, baseUrl) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const rows = Array.isArray(raw.items) ? raw.items : [];
  const issues = [];
  const seen = new Set();
  const groups = new Map();

  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const sku = text(r.sku, 40);
    if (!SKU.test(sku)) { issues.push('row skipped: bad or missing sku "' + sku + '"'); continue; }
    if (seen.has(sku)) { issues.push('row skipped: sku ' + sku + ' appears twice'); continue; }
    seen.add(sku);

    const brand = text(r.brand, 40), model = text(r.model, 60), name = text(r.name, 80);
    const colourway = text(r.colourway != null ? r.colourway : r.colorway, 60);
    const slot = text(r.slot, 24);
    const variant = {
      sku,
      size: text(r.size, 12),
      condition: text(r.condition, 24),
      price: parsePrice(r.price),
      status: STATUSES.includes(r.status) ? r.status : 'available',
      buyUrl: safeUrl(r.buyUrl, baseUrl)
    };
    const key = text(r.group, 60) || [brand, model || name, colourway, slot].join('|');
    let p = groups.get(key);
    if (!p) {
      p = {
        id: sku, slot, brand, model, colourway,
        title: name || (brand + ' ' + model).trim() || sku,
        description: '', priceNote: '', images: [], thumbs: [], thumb: '', features: [], specs: [], display: null, variants: []
      };
      groups.set(key, p);
    }
    p.variants.push(variant);
    // photos, each with an optional small version (thumbs[i] goes with images[i]) for the panel's strip
    const addPhoto = (src, small) => {
      const u = safeUrl(src, baseUrl);
      if (u && !p.images.includes(u) && p.images.length < 30) { p.images.push(u); p.thumbs.push(safeUrl(small, baseUrl)); }
    };
    addPhoto(r.image, '');
    (Array.isArray(r.images) ? r.images : []).forEach((src, i) => addPhoto(src, Array.isArray(r.thumbs) ? r.thumbs[i] : ''));
    if (!p.features.length && Array.isArray(r.features)) p.features = r.features.slice(0, 80).map(f => text(f, 90)).filter(Boolean);
    if (!p.priceNote) p.priceNote = text(r.priceNote, 80);   // a note under the price, as the business shows it, for example "*Fees not disclosed"
    if (!p.thumb) p.thumb = safeUrl(r.thumb, baseUrl);   // a small picture for the 3D cards and the list, so big photos are not loaded for them
    if (!p.description) p.description = text(r.description, 600);
    if (!p.specs.length) p.specs = readSpecs(r.specs);
    if (!p.display && r.display && typeof r.display === 'object') p.display = readDisplay(r.display);
  }

  const products = [];
  for (const p of groups.values()) {
    p.variants.sort(bySize);
    const prices = p.variants.filter(v => v.price != null && v.status !== 'sold').map(v => v.price);
    p.priceMin = prices.length ? Math.min(...prices) : null;
    p.priceMax = prices.length ? Math.max(...prices) : null;
    p.available = p.variants.some(v => v.status === 'available');
    // what to show where only a price fits (a 3D tag, a list card): the price, "Reserved" or "Sold"
    p.state = p.available ? 'available' : p.variants.some(v => v.status === 'reserved') ? 'reserved' : 'sold';
    // a note that starts with "*" (for example "*Fees not disclosed") belongs to every price the business shows: the mark goes with the price wherever it is shown alone
    p.priceMark = /^\*/.test(p.priceNote) ? '*' : '';
    products.push(p);
  }
  if (issues.length) console.warn('[nks] inventory notes:\n  ' + issues.join('\n  '));
  return { placeholder: raw.placeholder === true, products, issues, byId: new Map(products.map(p => [p.id, p])) };
}

// A number from 0 to 10,000,000, or null ("price on request").
function parsePrice(v) {
  if (typeof v === 'string') v = v.replace(/[$,\s]/g, '');
  if (v === '' || v == null) return null;
  const n = Number(v);
  return isFinite(n) && n >= 0 && n <= 1e7 ? n : null;
}

// specs can be { "Mileage": "48,200 mi" } or [ ["Mileage", "48,200 mi"] ] or [ {label, value} ].
function readSpecs(s) {
  const out = [];
  const push = (k, v) => { k = text(k, 40); v = text(v, 120); if (k && v && out.length < 24) out.push([k, v]); };
  if (Array.isArray(s)) for (const e of s) { if (Array.isArray(e)) push(e[0], e[1]); else if (e && typeof e === 'object') push(e.label, e.value); }
  else if (s && typeof s === 'object') for (const k of Object.keys(s)) push(k, s[k]);
  return out;
}

// How the product shows in the space. Only plain values are kept.
function readDisplay(d) {
  const out = {};
  for (const k of Object.keys(d).slice(0, 12)) {
    const v = d[k];
    if (typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = text(v, 40);
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function bySize(a, b) {
  const x = parseFloat(a.size), y = parseFloat(b.size);
  if (isFinite(x) && isFinite(y) && x !== y) return x - y;
  return String(a.size).localeCompare(String(b.size));
}
