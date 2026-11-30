// Small helpers shared by every part. No dependencies.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => t * t * (3 - 2 * t);

// Build a DOM node. Text always goes in as text, never as HTML.
export function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

// Keeps Tab inside a dialog: from its last control it goes on to the first, and Shift+Tab from the first goes to the last.
// Call it from the dialog's keydown handler. (The dialogs say aria-modal; this makes the keyboard agree.)
export function trapTab(box, e) {
  if (e.key !== 'Tab') return;
  const items = [...box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter(n => !n.hidden && n.getClientRects().length);
  if (!items.length) { e.preventDefault(); return; }
  const first = items[0], last = items[items.length - 1], inside = box.contains(document.activeElement);
  // (the focus may sit on the dialog itself, which comes before its first control)
  if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
}

// A trimmed plain string with control characters removed and a length cap.
export function text(v, max = 80) {
  if (v == null) return '';
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function money(v, currency = 'USD', locale = 'en-US') {
  if (v == null || !isFinite(v)) return '';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
  } catch (e) {
    return '$' + Math.round(v).toLocaleString();
  }
}

// "{name} in size {size}" + values -> text. Unknown keys become empty.
export function fill(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, (m, k) => (values[k] != null ? String(values[k]) : ''));
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const coarsePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function isColour(v) {
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
}

// Only http(s) addresses, resolved against a base. Anything else gives ''.
export function safeUrl(src, base) {
  if (typeof src !== 'string' || !src.trim()) return '';
  try {
    const u = new URL(src.trim(), base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (e) {
    return '';
  }
}

export function base64Bytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
