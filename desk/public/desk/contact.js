// NK15068 Desk: the public "Tell NK15068" page. One form, one request to this site's own /desk/v1/tip.
// What a visitor types, and what a link put into the address bar, is only ever shown with textContent and sent as
// plain text: the Desk cleans it again before it is stored.
//
// The address may carry ?title= (what the map's "Report a mistake" link sends: a subject line of up to 120
// characters, such as "Correction: <id of the item>") and ?item=. They say what the message is about:
//   the item (shown as "About: ...", 120 characters)  = ?item= when it is there, else ?title=
//   the Reference box (40 characters)                 = a booking reference found in either (NK-S-... or NK-F-...),
//                                                       and then the choice jumps to "About a sponsor booking";
//                                                       else ?title= when ?item= is there too and the title fits
// A subject line of 120 characters does not fit a reference of 40, so a title that stands alone goes to the item.

const $ = id => document.getElementById(id);
const BOOKING_REF = /\bNK-[SF]-[A-Z0-9][A-Z0-9-]{2,30}\b/;

// one value from the address bar as plain words: no control characters, single spaces, a bounded length
function fromAddress(name, max) {
  const raw = new URLSearchParams(location.search).get(name) || '';
  const plain = Array.from(raw).map(ch => (ch < ' ' || ch === String.fromCharCode(127) ? ' ' : ch)).join('');
  return Array.from(plain.replace(/\s+/g, ' ').trim()).slice(0, max).join('');
}
function prefill() {
  const title = fromAddress('title', 120), item = fromAddress('item', 120), about = item || title;
  $('item').value = about;
  $('about').textContent = about ? 'About: ' + about : '';
  $('about').hidden = !about;
  const booking = BOOKING_REF.exec(title + ' ' + item);
  if (booking) { $('ref').value = booking[0].slice(0, 40); $('k-booking').checked = true; }
  else if (item && title && Array.from(title).length <= 40) $('ref').value = title;
}
const chosenKind = () => { const on = document.querySelector('input[name="kind"]:checked'); return on ? on.value : ''; };
function problem(words, focusId) {
  $('problem').textContent = words || '';
  $('result').textContent = '';
  if (words && focusId) $(focusId).focus();
}
function thanks() {
  $('tell').hidden = true;
  $('thanks').hidden = false;
  $('result').textContent = 'Your message was sent. Thank you.';
  $('thanks').focus();
}
function again() {
  $('text').value = ''; $('contact').value = '';
  $('thanks').hidden = true;
  $('tell').hidden = false;
  $('result').textContent = '';
  $('text').focus();
}
// what to say when the Desk refuses: its own plain sentence when it sent one, else what to do next
function refusal(res, data) {
  if (data && typeof data.message === 'string' && data.message) return data.message.slice(0, 300);
  if (!res) return 'The message could not be sent. Check your connection and try again.';
  return 'The message could not be sent (answer ' + res.status + '). Please try again in a minute.';
}
async function send(ev) {
  ev.preventDefault();
  if (Array.from($('text').value.trim()).length < 10) { problem('Please write at least 10 characters.', 'text'); return; }
  const body = { kind: chosenKind(), text: $('text').value, ref: $('ref').value.trim(), item: $('item').value, contact: $('contact').value.trim(), website: $('website').value };
  problem('');
  $('send').disabled = true;
  $('result').textContent = 'Sending...';
  let res = null, data = null;
  try {
    res = await fetch('/desk/v1/tip', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store' });
    data = await res.json();
  } catch (e) { data = null; }
  $('send').disabled = false;
  if (res && res.ok && data && data.ok === true) { thanks(); return; }
  problem(refusal(res, data), 'text');
}

$('tell').addEventListener('submit', send);
// a complaint about the message goes away as soon as the message is being changed
$('text').addEventListener('input', () => { $('problem').textContent = ''; });
$('again').addEventListener('click', again);
prefill();
