// NK15068 Desk tests: the two real pages (public/desk/index.html and contact.html) driven in a real browser window,
// with the Worker running INSIDE the page. Check-Desk.ps1 injects a few lines before the page's own scripts that load
// this file and put its fetch in place of the browser's:
//   a request to /desk/...            -> handle() of the Worker (a memory store, a fake KV, a cookie jar kept here)
//   the map's saved board             -> three made-up rows (the real board changes; the tests must not)
//   anything else (the map's rules)   -> the real network of the preview server
// window.__stage(name) runs one step of the walk-through with real clicks and typed values, checks what the page
// shows, checks the layout, and returns its results as JSON: [{ n, ok, note }]. Nothing here is deployed.
import { handle } from '../src/router.js';
import { plainRequest } from '../src/http.js';
import { SAY } from '../src/rules.js';
import { memoryStore, fakeKv } from './fakes.js';

const KEY = 'made-up test passphrase 2026';
const ADDRESS = '198.51.100.7';
const HOUR = 3600000;
const ch = n => String.fromCodePoint(n);
const RLO = ch(0x202E), ZWSP = ch(0x200B);
const BOARD = { imported: '2026-11-29', items: [
  { id: 'site-news-202609-made-up-brief-one-a1b2c3', kind: 'news', title: 'A made-up brief about the council', time: '2026-09-15T12:00:00-04:00', time_label: 'About Sept. 2026', source: 'Made-up Gazette' },
  { id: 'site-news-202608-made-up-brief-two-d4e5f6', kind: 'news', title: 'A second made-up brief', time: '2026-08-15T12:00:00-04:00', time_label: 'Aug. 2026', source: 'Made-up Gazette' },
  { id: 'site-event-20261205-made-up-parade-0a1b2c', kind: 'event', title: 'A made-up holiday parade', time: '2026-12-05T11:00:00-05:00', time_label: 'Sat., Dec. 5, 11 a.m.', source: 'Made-up Borough' }
] };

// ---------------------------------------------------------------- the Worker inside the page
export function install(realFetch) {
  const clock = { skew: 0 }, jar = new Map(), seen = [], logged = [];
  const noMap = new URLSearchParams(location.search).get('map') === 'none';
  const env = { STORE: memoryStore(), DESK_KEY: KEY, MAP_BASE: noMap ? '/nowhere/' : '/hub/', NOW: () => Date.now() + clock.skew, LOG: line => logged.push(String(line)) };
  env.KV = fakeKv(env.NOW);
  // The AI reader's stand-in: no network and no key. It answers by a word in the request and keeps what it was asked.
  // (a page opened with ?ai=off has none, like a Desk whose owner has set no key)
  const asked = [];
  if (new URLSearchParams(location.search).get('ai') !== 'off') env.AI_ASK = async q => {
    asked.push(q);
    if (q.user.includes('DENY-WORDS')) return { ok: true, model: 'stand-in', output: { category: 'personal_disputes', ruling: 'deny', reasons: ['It names a neighbour and calls them a thief.'], needs: [], draft: null, reply_if_no: 'Thank you for writing. This is a matter between two people, and the billboard is not the place for it.' } };
    return { ok: true, model: 'stand-in', output: { category: 'celebrations', ruling: 'allow', reasons: ['A birthday greeting for a relative, first name only.'], needs: ['Ask the sender whether the family is glad to see the name on the billboard.'], draft: { name: 'A grandson', message: 'Happy 90th birthday, Grandma Rose!', emoji: ch(0x1F355), color: '#1d6fd8' }, reply_if_no: '' } };
  };
  const desk = { env, clock, jar, seen, logged, asked, boardDown: false };

  // a browser keeps a cookie until it is told Max-Age=0
  function keepCookie(line) {
    const first = line.split(';')[0], at = first.indexOf('='), name = first.slice(0, at), value = first.slice(at + 1);
    if (!value || /;\s*Max-Age=0\b/i.test(line)) jar.delete(name); else jar.set(name, value);
  }
  const lowered = given => { const out = {}; for (const k of Object.keys(given || {})) out[k.toLowerCase()] = given[k]; return out; };
  async function toDesk(url, init) {
    const method = String(init.method || 'GET').toUpperCase(), headers = lowered(init.headers);
    // what arrives besides what the page wrote: the cookie (unless the page said "omit"), the origin on anything but
    // GET and HEAD (a browser adds it), and the visitor's address (Cloudflare adds it)
    if (init.credentials !== 'omit' && jar.size) headers.cookie = Array.from(jar, ([k, v]) => k + '=' + v).join('; ');
    if (method !== 'GET' && method !== 'HEAD') headers.origin = location.origin;
    headers['cf-connecting-ip'] = ADDRESS;
    const plain = await handle(plainRequest({ method, url: url.href, headers, body: typeof init.body === 'string' ? init.body : '' }), env, {});
    for (const [name, value] of plain.headers) if (name === 'set-cookie') keepCookie(value);
    seen.push([method, url.pathname + url.search, plain.status]);
    const noBody = plain.body == null || plain.status === 204;
    return new Response(noBody ? null : plain.body, { status: plain.status, headers: plain.headers.filter(([name]) => name !== 'set-cookie') });
  }
  desk.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const here = url.origin === location.origin;
    if (here && url.pathname.endsWith('/pulse/site-board.json')) return new Response(desk.boardDown ? 'Not found' : JSON.stringify(BOARD), { status: desk.boardDown ? 404 : 200, headers: { 'content-type': 'application/json' } });
    if (here && url.pathname.startsWith('/desk/')) return toDesk(url, init);
    return realFetch(input, init);
  };
  window.__desk = desk;
  window.__stage = name => runStage(desk, name);
  window.__stageReady = true;
  return desk;
}

// ---------------------------------------------------------------- tools of the walk-through
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const ascii = s => String(s).replace(/[^ -~]/g, '?').slice(0, 300);
// waits for something on the page to become true (a busy PC can be slow: ten seconds before giving up)
async function until(test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (test()) return true; } catch (e) { /* not there yet */ } await sleep(40); }
  return false;
}
// on the page for a visitor: it has a box, and no folded "More" (or hidden parent) keeps it from being drawn
const shown = node => !!node && node.getClientRects().length > 0 && (typeof node.checkVisibility !== 'function' || node.checkVisibility());
function type(id, value) {
  const node = $(id);
  node.focus();
  node.value = value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
  node.dispatchEvent(new Event('change', { bubbles: true }));
}
const card = (listId, words) => Array.from($(listId).children).find(li => li.textContent.includes(words));
const buttonOf = (node, label) => (node ? Array.from(node.querySelectorAll('button')).find(b => b.textContent === label) : null);
const chips = node => (node ? Array.from(node.querySelectorAll('.chip')).map(c => c.textContent) : []);
const problemsOf = node => (node ? Array.from(node.querySelectorAll('.problems li')).map(li => li.textContent) : []);
// a request the way a page would make it, through the Worker in this page
async function ask(desk, method, path, body) {
  const init = { method, headers: {} };
  if (method !== 'GET') init.headers['x-desk-request'] = '1';
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  const res = await desk.fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  return { status: res.status, data };
}
// the Eastern wall clock some hours from now, as a date-and-time field wants it
function fieldClock(hoursFromNow) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(new Date(Date.now() + hoursFromNow * HOUR))) p[x.type] = x.value;
  return p.year + '-' + p.month + '-' + p.day + 'T' + (p.hour === '24' ? '00' : p.hour) + ':00';
}

// ---------------------------------------------------------------- the layout: nothing cut off, nothing too small for a thumb, every word readable
// a computed colour ("rgb(1, 2, 3)" or "rgba(1, 2, 3, 0.5)") as numbers
function rgb(words) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/.exec(words || '');
  return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
}
function luminance(c) {
  const f = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
// the colour behind an element: its own background, or the nearest one behind it that is not see-through
function behind(node) {
  for (let n = node; n && n.nodeType === 1; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c && c.a > 0.99) return c; }
  return { r: 255, g: 255, b: 255, a: 1 };
}
function contrast(node) {
  const ink = rgb(getComputedStyle(node).color);
  if (!ink) return 21;
  const a = luminance(ink), b = luminance(behind(node));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const hasWords = n => (n.matches('input, select, textarea') ? !!n.value : Array.from(n.childNodes).some(k => k.nodeType === 3 && k.textContent.trim() !== ''));
function layout(out, where) {
  const wide = window.innerWidth, phone = wide < 700, bad = [], small = [], faint = [];
  const dark = matchMedia('(prefers-color-scheme: dark)').matches, page = getComputedStyle(document.body).backgroundColor;
  const name = n => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + ' "' + ascii(n.textContent || n.value || '').slice(0, 30) + '"';
  for (const n of document.querySelectorAll('h1, h2, h3, p, li, label, legend, button, input, select, textarea, summary, a, span, .chip')) {
    if (!shown(n) || n.closest('.trap')) continue;
    const r = n.getBoundingClientRect();
    if (r.left < -0.5 || r.right > wide + 0.5) bad.push(name(n) + ' reaches from ' + Math.round(r.left) + ' to ' + Math.round(r.right));
    if (n.matches('button, .chip') && n.scrollWidth > n.clientWidth + 1) bad.push(name(n) + ' has its words cut');
    if (!n.disabled && hasWords(n) && contrast(n) < 4.5) faint.push(name(n) + ' has a contrast of ' + contrast(n).toFixed(1));
  }
  for (const n of document.querySelectorAll('button, select, textarea, summary, input')) {
    if (!shown(n) || n.closest('.trap') || n.type === 'hidden') continue;
    // a tick box or a round choice is tapped through its whole label
    const target = n.type === 'checkbox' || n.type === 'radio' ? (n.closest('label') || n) : n;
    const h = target.getBoundingClientRect().height;
    if (h < 44) small.push(name(n) + ' is ' + Math.round(h) + ' px high');
  }
  const side = document.documentElement.scrollWidth;
  out.push({ n: where + ': layout: the page does not scroll sideways at ' + wide + ' px', ok: side <= wide, note: side <= wide ? '' : 'the page is ' + side + ' px wide' });
  out.push({ n: where + ': layout: nothing is cut off at ' + wide + ' px', ok: !bad.length, note: ascii(bad.slice(0, 4).join('; ')) });
  out.push({ n: where + ': layout: every button and field is at least 44 px high' + (phone ? ' (phone)' : ''), ok: !small.length, note: ascii(small.slice(0, 4).join('; ')) });
  const wanted = dark ? 'rgb(15, 18, 24)' : 'rgb(244, 245, 248)';
  out.push({ n: where + ': layout: the ' + (dark ? 'dark' : 'light') + ' colours of the device are used', ok: page === wanted, note: 'the page is ' + page });
  out.push({ n: where + ': layout: every word has a contrast of 4.5 to 1 or more', ok: !faint.length, note: ascii(faint.slice(0, 4).join('; ')) });
}

// ---------------------------------------------------------------- the stages of the Desk page
const DESK = {
  async gate(d, ok) {
    ok('the sign-in is shown first', await until(() => shown($('gate'))) && !shown($('app')) && !shown($('loading')));
    const key = $('key');
    ok('one field for the passphrase, hidden as it is typed, ready for a password manager', key.type === 'password' && key.autocomplete === 'current-password' && !!document.querySelector('label[for="key"]'));
    ok('the field has the focus', document.activeElement === key);
    ok('no tabs and no sign-out before signing in', !shown($('tab-live')) && !shown($('signout')));
    $('gate-go').click();
    ok('an empty passphrase is caught on the page', await until(() => $('gate-problem').textContent === 'Type the passphrase first.') && d.seen.filter(s => s[0] === 'POST').length === 0);
    type('key', 'not the right passphrase');
    $('gate-go').click();
    ok('a wrong passphrase says so, and how many tries are left', await until(() => $('gate-problem').textContent === 'That passphrase is not right. Tries left: 4.'), $('gate-problem').textContent);
    ok('still signed out, and no cookie', shown($('gate')) && d.jar.size === 0);
    type('key', KEY);
  },
  async signin(d, ok) {
    if (shown($('gate'))) $('gate-go').click();
    ok('the right passphrase opens the Desk', await until(() => shown($('app')) && !shown($('gate'))));
    ok('the browser got the session cookie', d.jar.has('__Secure-desk') && /^v1\./.test(d.jar.get('__Secure-desk')));
    ok('the page says who is signed in, and offers Sign out', $('who').textContent === 'Signed in as the owner' && shown($('signout')));
    ok('the passphrase is gone from the field', $('key').value === '');
    ok('five tabs, Live first', Array.from(document.querySelectorAll('[role="tab"]')).map(t => t.textContent).join('|') === 'Live|Site board|Sponsors|Inbox|Log' && $('tab-live').getAttribute('aria-selected') === 'true' && shown($('panel-live')));
    ok('a big Add button', shown($('item-add')) && $('item-add').getBoundingClientRect().height >= 44);
    ok('the map\'s own rules were loaded from the site', await until(() => $('map-note').textContent.includes('how the map itself will read it')), $('map-note').textContent);
    ok('an empty list says what to do', await until(() => $('items-note').textContent === 'Nothing here yet. Tap Add to make the first item.'));
  },
  async add(d, ok) {
    $('item-add').click();
    ok('Add opens the form', shown($('item-form')) && !shown($('item-add')));
    ok('the kind comes first and the time is now, on the Eastern clock', $('f-kind').value === 'incident' && $('f-time').value === fieldClock(0).slice(0, 14) + $('f-time').value.slice(14) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test($('f-time').value), $('f-time').value);
    ok('an incident shows no score fields', !shown($('f-home')) && shown($('f-summary')) && shown($('f-place')));
    type('f-kind', 'sports');
    ok('a score shows the teams and the numbers, and no summary or place', shown($('f-home')) && shown($('f-away-score')) && !shown($('f-summary')) && !shown($('f-place')));
    type('f-kind', 'incident');
    ok('"More" keeps until, status, lat and lon folded away', !$('f-more').open && !shown($('f-until')));
    type('f-title', 'Structure fire'); type('f-summary', 'Crews are on scene.'); type('f-place', 'Fifth Avenue and 9th Street');
    type('f-source', 'Fire company post'); type('f-link', 'https://example.com/post'); type('f-verified', 'confirmed');
  },
  async publish(d, ok) {
    $('item-publish').click();
    ok('the incident is in the list', await until(() => card('items', 'Structure fire')));
    const li = card('items', 'Structure fire');
    ok('with its kind and its state', chips(li).join('|') === 'Incident|On the map', chips(li).join('|'));
    ok('with no problems', problemsOf(li).length === 0, problemsOf(li).join(' / '));
    ok('and the map\'s own verdict: shown', li.querySelector('.verdict') && li.querySelector('.verdict').textContent === 'The map: shown, under Now.', li.querySelector('.verdict') ? li.querySelector('.verdict').textContent : 'no verdict');
    ok('the form closed and the page says it is saved', !shown($('item-form')) && shown($('item-add')) && $('status').textContent === 'Saved. The map shows it within a minute.');
    const file = await ask(d, 'GET', '/desk/v1/events.json');
    const row = file.data.items[0] || {};
    ok('it is in /desk/v1/events.json, in the map\'s columns', file.status === 200 && file.data.items.length === 1 && row.kind === 'incident' && row.title === 'Structure fire' && row.verified === 'confirmed' && row.source === 'Fire company post' && row.place === 'Fifth Avenue and 9th Street' && /^incident-\d{8}-[a-z2-7]{8}$/.test(row.id), JSON.stringify(row));
    const feeds = await import('/hub/pulse/feeds.js'), model = await import('/hub/pulse/model.js');
    const items = model.normaliseRows(feeds.parseEvents(JSON.stringify(file.data)).rows, { now: Date.now(), tz: 'America/New_York', feed: 'desk' }).items;
    ok('and the map\'s own code reads it as visible', items.length === 1 && model.evaluate(items[0], Date.now(), { tz: 'America/New_York' }).visible === true);
  },
  async problems(d, ok) {
    $('item-add').click();
    type('f-title', 'Crash, driver injured'); type('f-place', 'Fifth Avenue');
    $('item-draft').click();
    ok('a draft with problems is saved', await until(() => card('items', 'Crash, driver injured')));
    const li = card('items', 'Crash, driver injured'), said = problemsOf(li);
    ok('it is a draft', chips(li).join('|') === 'Incident|Draft');
    ok('its problems are listed in plain words', said.includes(SAY.incidentSource) && said.includes(SAY.incidentVerified) && said.includes(SAY.medical('injured')) && said.includes(SAY.streetAlone), said.join(' / '));
    ok('and the map\'s own verdict: held back, with the map\'s reason', li.querySelector('.verdict') && li.querySelector('.verdict').textContent === 'If you put it on the map: held back. Its reason: medical detail (rewrite without it).', li.querySelector('.verdict') ? li.querySelector('.verdict').textContent : 'no verdict');
    ok('a draft is not in the public file', (await ask(d, 'GET', '/desk/v1/events.json')).data.items.length === 1);
    $('item-add').click();
    type('f-kind', 'notice');
    $('item-publish').click();
    ok('a row that cannot be stored keeps the form open and says why', await until(() => problemsOf($('item-form')).includes(SAY.noTitle)) && shown($('item-form')), problemsOf($('item-form')).join(' / '));
    type('f-title', '<img src=x onerror=alert(1)><b>bold</b>' + RLO + 'gnp.exe' + ZWSP);
    $('item-draft').click();
    ok('markup typed as a title is shown as plain words', await until(() => card('items', '<img src=x')) && card('items', '<img src=x').querySelector('h3').textContent === '<img src=x onerror=alert(1)><b>bold</b>gnp.exe');
    ok('and makes no element on the page', !$('items').querySelector('img, b, script'));
  },
  async change(d, ok) {
    buttonOf(card('items', 'Structure fire'), 'Edit').click();
    ok('Edit fills the form with the item', shown($('item-form')) && $('f-title').value === 'Structure fire' && $('f-place').value === 'Fifth Avenue and 9th Street' && $('f-verified').value === 'confirmed' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test($('f-time').value) && $('item-form-title').textContent === 'Change this item');
    type('f-summary', 'The fire is out. Crews are leaving.');
    $('item-publish').click();
    ok('the change is saved', await until(() => card('items', 'The fire is out. Crews are leaving.')));
    buttonOf(card('items', 'Structure fire'), 'End it now').click();
    ok('"End it now" marks it Ended', await until(() => chips(card('items', 'Structure fire')).join('|') === 'Incident|Ended'));
    const ended = (await ask(d, 'GET', '/desk/v1/events.json')).data.items[0] || {};
    ok('with status resolved and its end set to now', ended.status === 'resolved' && Math.abs(Date.parse(ended.until) - Date.now()) < 60000, JSON.stringify(ended));
    buttonOf(card('items', 'Structure fire'), 'Take it off').click();
    ok('"Take it off" makes it a draft again', await until(() => chips(card('items', 'Structure fire')).join('|') === 'Incident|Draft'));
    ok('and it leaves the public file', (await ask(d, 'GET', '/desk/v1/events.json')).data.items.length === 0);
    const crash = card('items', 'Crash, driver injured');
    buttonOf(crash, 'Delete').click();
    ok('Delete asks once', crash.textContent.includes('Delete "Crash, driver injured" for good?') && !!buttonOf(crash, 'Yes, delete') && document.activeElement === buttonOf(crash, 'No, keep it'));
    buttonOf(crash, 'No, keep it').click();
    ok('"No" keeps it', !!buttonOf(crash, 'Delete') && !!card('items', 'Crash, driver injured'));
    buttonOf(crash, 'Delete').click();
    buttonOf(crash, 'Yes, delete').click();
    ok('"Yes" deletes it', await until(() => !card('items', 'Crash, driver injured')) && (await d.env.STORE.countItems()) === 2);
    buttonOf(card('items', 'Structure fire'), 'Put on the map').click();
    ok('a draft goes back on the map from its card', await until(() => (chips(card('items', 'Structure fire'))[1] || '') !== 'Draft'));
  },
  async board(d, ok) {
    $('tab-board').click();
    ok('the Site board tab lists the rows of the saved board', await until(() => $('board').children.length === 3) && $('tab-board').getAttribute('aria-selected') === 'true' && !shown($('panel-live')));
    const second = card('board', 'A second made-up brief'), box = second.querySelector('input[type="checkbox"]');
    ok('each row has a switch "Show on the map", on', Array.from($('board').querySelectorAll('input[type="checkbox"]')).every(i => i.checked && i.getAttribute('role') === 'switch') && second.querySelector('label').textContent === 'Show on the map');
    box.click();
    ok('switching one off hides it', await until(() => $('status').textContent.startsWith('Hidden.')) && !box.checked);
    ok('the hide list has its id', JSON.stringify((await ask(d, 'GET', '/desk/api/hide')).data) === '{"ids":["site-news-202608-made-up-brief-two-d4e5f6"]}');
    ok('and the public file tells the map', JSON.stringify((await ask(d, 'GET', '/desk/v1/events.json')).data.hide) === '["site-news-202608-made-up-brief-two-d4e5f6"]');
    box.click();
    ok('switching it on shows it again', await until(() => $('status').textContent.startsWith('Shown again.')) && (await ask(d, 'GET', '/desk/api/hide')).data.ids.length === 0);
    box.click();
    await until(() => $('status').textContent.startsWith('Hidden.'));
    d.boardDown = true;
    $('tab-board').click();
    ok('a board that cannot be read is said plainly', await until(() => $('board-note').textContent.startsWith('The saved board could not be read here.')) && $('board').children.length === 0);
    ok('and the hidden ids are still listed', await until(() => shown($('board-gone-title')) && !!card('board-gone', 'site-news-202608-made-up-brief-two-d4e5f6')));
  },
  async board2(d, ok) {
    buttonOf(card('board-gone', 'site-news-202608-made-up-brief-two-d4e5f6'), 'Show it again').click();
    ok('so they can be shown again', await until(() => $('board-gone').children.length === 0 && !shown($('board-gone-title'))) && (await ask(d, 'GET', '/desk/api/hide')).data.ids.length === 0);
    d.boardDown = false;
    $('tab-board').click();
    ok('the board is back', await until(() => $('board').children.length === 3 && $('board-note').textContent === ''));
  },
  async sponsors(d, ok) {
    $('tab-sponsors').click();
    ok('the form offers the map\'s 30 symbols and eight colours', await until(() => $('c-emoji').options.length === 31 && $('c-color').options.length === 10), $('c-emoji').options.length + ' and ' + $('c-color').options.length);
    ok('with no claims yet the page says so', $('claims-note').textContent === 'No sponsor hours or spots yet.');
    $('claim-add').click();
    ok('"Add from a payment" opens the form: a sponsor hour, on hold', shown($('claim-form')) && $('c-type').value === 'sponsor' && $('c-status').value === 'pending' && !shown($('c-cell')));
    type('c-type', 'flag');
    ok('a map spot asks for its square and takes a message of 60', shown($('c-cell')) && $('c-message').maxLength === 60);
    $('claim-save').click();
    ok('a spot without a square is refused in plain words', await until(() => problemsOf($('claim-form')).includes(SAY.flagCell)), problemsOf($('claim-form')).join(' / '));
    type('c-type', 'sponsor');
    type('c-ref', 'NK-S-261201T17-K7M'); type('c-start', fieldClock(26)); type('c-end', fieldClock(27));
    type('c-name', 'Corner Bakery'); type('c-message', 'Fresh bread every morning');
    type('c-emoji', $('c-emoji').options[3].value); type('c-color', '#1d6fd8'); type('c-url', 'https://example.com/bakery'); type('c-note', 'PRIVATE-NOTE paid in cash');
  },
  async approve(d, ok) {
    $('claim-save').click();
    ok('the claim is in the list, on hold, with the buyer\'s reference', await until(() => card('claims', 'Corner Bakery')) && chips(card('claims', 'Corner Bakery')).join('|') === 'Sponsor hour|Held: reserved, nothing shown' && card('claims', 'Corner Bakery').textContent.includes('Reference NK-S-261201T17-K7M'));
    const held = (await ask(d, 'GET', '/desk/v1/claims.json')).data.rows;
    ok('held: the public file reserves the hour and shows no words', held.length === 1 && Object.keys(held[0]).join(',') === 'type,cell,start,end,status' && held[0].status === 'pending' && !JSON.stringify(held).includes('Bakery'), JSON.stringify(held));
    buttonOf(card('claims', 'Corner Bakery'), 'Approve').click();
    ok('Approve puts it on the map', await until(() => chips(card('claims', 'Corner Bakery'))[1] === 'On the map') && $('status').textContent.startsWith('Approved.'));
    const file = (await ask(d, 'GET', '/desk/v1/claims.json')).data, row = file.rows[0] || {};
    ok('approved: the public file has the words, the symbol, the colour and the link', row.status === 'approved' && row.name === 'Corner Bakery' && row.message === 'Fresh bread every morning' && row.emoji === ch(0x1F355) && row.color === '#1d6fd8' && row.url === 'https://example.com/bakery' && row.ref === 'NK-S-261201T17-K7M', JSON.stringify(row));
    ok('and never the note', !JSON.stringify(file).includes('PRIVATE-NOTE') && card('claims', 'Corner Bakery').textContent.includes('Your note: PRIVATE-NOTE paid in cash'));
    const market = await import('/hub/market/model.js');
    const cleaned = market.cleanRows(market.parseTable(JSON.stringify(file)), market.mergeConfig({}));
    ok('the map\'s own table reader takes the row', cleaned.rows.length === 1 && cleaned.dropped === 0 && cleaned.rows[0].name === 'Corner Bakery');
    ok('the card offers Hold, Remove, Refunded, Edit and Delete', ['Hold', 'Remove', 'Refunded', 'Edit', 'Delete'].every(l => !!buttonOf(card('claims', 'Corner Bakery'), l)) && !buttonOf(card('claims', 'Corner Bakery'), 'Approve'));
    buttonOf(card('claims', 'Corner Bakery'), 'Refunded').click();
    ok('Refunded takes it off the public file', await until(() => chips(card('claims', 'Corner Bakery'))[1] === 'Refunded') && (await ask(d, 'GET', '/desk/v1/claims.json')).data.rows.length === 0);
    buttonOf(card('claims', 'Corner Bakery'), 'Approve').click();
    await until(() => chips(card('claims', 'Corner Bakery'))[1] === 'On the map');
  },
  async links(d, ok) {
    ok('the three links, a Save button and the sentence about empty links', shown($('l-sponsor')) && shown($('l-flag')) && shown($('l-tip')) && shown($('links-save')) && $('links-form').textContent.includes('Empty means the map says Opens soon.'));
    type('l-sponsor', 'https://example.com/pay/hour'); type('l-tip', 'http://example.com/tip');
    $('links-save').click();
    ok('a link that is not https is refused in plain words', await until(() => problemsOf($('links-form')).includes(SAY.badLink('The tip jar link'))), problemsOf($('links-form')).join(' / '));
    type('l-tip', '');
    $('links-save').click();
    ok('the links are saved', await until(() => $('status').textContent.startsWith('The links are saved.')) && problemsOf($('links-form')).length === 0);
    ok('and the public file carries them', JSON.stringify((await ask(d, 'GET', '/desk/v1/claims.json')).data.pay) === '{"sponsor":{"url":"https://example.com/pay/hour"},"flag":{"url":""}}');
  },
  async inbox(d, ok) {
    const sent = await d.fetch('/desk/v1/tip', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'correction', text: 'INBOX-WORDS the bakery moved.\n<script>alert(1)</script>', ref: 'NK-F-K12-P4Q', item: 'Correction: made-up-item-1', contact: 'ask at the counter', website: '' }) });
    ok('a visitor\'s message arrives', sent.status === 200);
    $('tab-inbox').click();
    ok('the Inbox shows it', await until(() => card('inbox', 'INBOX-WORDS')));
    const li = card('inbox', 'INBOX-WORDS'), words = li.textContent;
    ok('with its kind, date, reference, what it is about, the words and the contact', chips(li).join('|') === 'A correction|New' && words.includes('Reference: NK-F-K12-P4Q') && words.includes('About: Correction: made-up-item-1') && words.includes('How to reach them: ask at the counter') && / ET$/.test(li.querySelector('.meta').textContent), ascii(words));
    ok('the words are shown as words, line by line, and make no element', li.querySelector('.words').textContent === 'INBOX-WORDS the bakery moved.\n<script>alert(1)</script>' && !$('inbox').querySelector('script'));
    ok('the sentence about 90 days is at the top', $('panel-inbox').textContent.includes('Messages are deleted after 90 days.'));
    buttonOf(li, 'Done').click();
    ok('Done marks it', await until(() => chips(card('inbox', 'INBOX-WORDS'))[1] === 'Done') && !!buttonOf(card('inbox', 'INBOX-WORDS'), 'Not done'));
  },
  async inbox2(d, ok) {
    const li = card('inbox', 'INBOX-WORDS');
    buttonOf(li, 'Delete').click();
    ok('Delete asks once', li.textContent.includes('Delete this message for good?'));
    buttonOf(li, 'Yes, delete').click();
    ok('and deletes it', await until(() => !card('inbox', 'INBOX-WORDS') && $('inbox-note').textContent === 'No messages.') && (await d.env.STORE.countInbox()) === 0);
  },
  // an idea for the billboard, and the AI reader (a stand-in answers here: no key, no network)
  async idea(d, ok) {
    const send = words => d.fetch('/desk/v1/tip', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'idea', text: words, ref: 'NK-5-261130-K7M2', item: '', contact: 'CONTACT-WORDS at the diner', website: '' }) });
    ok('a visitor\'s idea arrives', (await send('Idea: IDEA-WORDS Make the whole town wish my grandmother Rose a happy 90th birthday\nFrom: A grandson')).status === 200);
    $('tab-inbox').click();
    ok('the Inbox shows it as an idea for the billboard', await until(() => card('inbox', 'IDEA-WORDS')) && chips(card('inbox', 'IDEA-WORDS')).join('|') === 'An idea for the billboard|New', chips(card('inbox', 'IDEA-WORDS')).join('|'));
    ok('with a button for the AI reader, and nothing read by itself', !!buttonOf(card('inbox', 'IDEA-WORDS'), 'Read with AI') && d.asked.length === 0 && !$('inbox').querySelector('.reading'));
    buttonOf(card('inbox', 'IDEA-WORDS'), 'Read with AI').click();
    ok('one tap and the reading is under the idea', await until(() => card('inbox', 'IDEA-WORDS') && card('inbox', 'IDEA-WORDS').querySelector('.reading')) && $('status').textContent === 'Read. It advises; you decide.', $('status').textContent);
    const block = card('inbox', 'IDEA-WORDS').querySelector('.reading'), words = block ? block.textContent : '';
    ok('it says "may be shown" and names the kind of request', chips(block)[0] === 'The reader: may be shown' && chips(block).length === 2 && chips(block)[1].length > 2, chips(block).join('|'));
    ok('with what the reader saw, what to check first and the drafted words', words.includes('A birthday greeting for a relative, first name only.') && words.includes('Ask the sender whether the family is glad') && words.includes('Draft for the billboard: ' + ch(0x1F355) + ' Happy 90th birthday, Grandma Rose! (from A grandson)') && words.includes('It advises; you decide.'), words);
    const q = d.asked[0] || { user: '', system: '' };
    ok('the reader was handed the idea, and not the reference or the way to reach the sender', d.asked.length === 1 && q.user.includes('IDEA-WORDS') && !q.user.includes('NK-5-261130-K7M2') && !q.user.includes('CONTACT-WORDS') && !q.system.includes('IDEA-WORDS') && !q.system.includes('CONTACT-WORDS'));
    ok('the button now offers a second reading', !!buttonOf(card('inbox', 'IDEA-WORDS'), 'Read again with AI'));
    const before = JSON.stringify((await ask(d, 'GET', '/desk/v1/claims.json')).data.rows), claims = (await ask(d, 'GET', '/desk/api/claims')).data.claims.length;
    buttonOf(block, 'Use this draft').click();
    ok('"Use this draft" opens the Sponsors form with the draft in it, on hold', await until(() => shown($('claim-form')) && $('c-message').value === 'Happy 90th birthday, Grandma Rose!') && $('tab-sponsors').getAttribute('aria-selected') === 'true' && $('claim-form-title').textContent === 'From an idea' && $('c-type').value === 'sponsor' && $('c-status').value === 'pending', $('claim-form-title').textContent + ' / ' + $('c-message').value);
    ok('with the sender\'s reference, the name, the symbol, the colour and a note of where it came from', $('c-ref').value === 'NK-5-261130-K7M2' && $('c-name').value === 'A grandson' && $('c-emoji').value === ch(0x1F355) && $('c-color').value === '#1d6fd8' && /^From the idea msg-[a-z0-9-]+ in the inbox$/.test($('c-note').value), [$('c-ref').value, $('c-name').value, $('c-color').value, $('c-note').value].join(' / '));
    ok('nothing went on the map by that: no claim was made and the public file is as it was', JSON.stringify((await ask(d, 'GET', '/desk/v1/claims.json')).data.rows) === before && (await ask(d, 'GET', '/desk/api/claims')).data.claims.length === claims);
    $('claim-close').click();
    // a request the owner's policy says no to
    await send('Idea: DENY-WORDS Tell everyone that my neighbour on the corner is a thief');
    $('tab-inbox').click();
    ok('a second idea arrives', await until(() => card('inbox', 'DENY-WORDS') && buttonOf(card('inbox', 'DENY-WORDS'), 'Read with AI')));
    buttonOf(card('inbox', 'DENY-WORDS'), 'Read with AI').click();
    ok('it is read too', await until(() => card('inbox', 'DENY-WORDS') && card('inbox', 'DENY-WORDS').querySelector('.reading')));
    const no = card('inbox', 'DENY-WORDS').querySelector('.reading');
    ok('a request the policy says no to: the reading says no, offers no draft and gives a kind sentence to send back', chips(no)[0] === 'The reader: no' && !buttonOf(no, 'Use this draft') && !no.textContent.includes('Draft for the billboard') && no.textContent.includes('A kind no you could send: Thank you for writing.'), no.textContent);
    ok('the first reading is still shown', !!card('inbox', 'IDEA-WORDS').querySelector('.reading') && $('inbox').querySelectorAll('.reading').length === 2);
  },
  async idea2(d, ok) {
    const rows = (await ask(d, 'GET', '/desk/api/audit?limit=60')).data.rows, said = JSON.stringify(rows);
    ok('the log has both readings with the ruling and the kind of request, and no word of an idea', rows.filter(r => r.action === 'reading.put').length === 2 && said.includes('allow, celebrations') && said.includes('deny, personal_disputes') && !said.includes('IDEA-WORDS') && !said.includes('DENY-WORDS') && !said.includes('grandmother') && !said.includes('CONTACT-WORDS'));
    for (const words of ['IDEA-WORDS', 'DENY-WORDS']) {
      const li = card('inbox', words);
      buttonOf(li, 'Delete').click();
      buttonOf(li, 'Yes, delete').click();
      await until(() => !card('inbox', words));
    }
    ok('deleting an idea deletes its reading with it', await until(() => $('inbox-note').textContent === 'No messages.') && (await d.env.STORE.countInbox()) === 0 && (await d.env.STORE.listReadings(10)).length === 0);
  },
  // a Desk with no AI key (the page was opened with ?ai=off): an idea is shown, and the page says the reader is off
  async noai(d, ok) {
    await until(() => shown($('gate')));
    type('key', KEY);
    $('gate-go').click();
    await until(() => shown($('app')));
    await d.fetch('/desk/v1/tip', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'idea', text: 'Idea: NOKEY-WORDS a thank-you to the snow plough crews', ref: '', item: '', contact: '', website: '' }) });
    $('tab-inbox').click();
    ok('with no key the idea is still shown', await until(() => card('inbox', 'NOKEY-WORDS')));
    const li = card('inbox', 'NOKEY-WORDS');
    ok('the page says the reader is off, and offers no button for it', li.textContent.includes('The AI reader is off on this Desk: no key is set. Read this one yourself.') && !buttonOf(li, 'Read with AI') && !!buttonOf(li, 'Done') && !!buttonOf(li, 'Delete'));
    const r = await ask(d, 'PUT', '/desk/api/readings/' + li.getAttribute('data-id'), {});
    ok('and the Desk itself refuses a reading in a plain sentence', r.status === 503 && r.data.error === 'no-key' && /ANTHROPIC_API_KEY/.test(r.data.message));
  },
  async log(d, ok) {
    $('tab-log').click();
    ok('the Log lists the changes, newest first', await until(() => $('log').children.length >= 15) && $('log').children[0].textContent.includes('Deleted a message'), $('log').children.length + ' rows');
    const all = $('log').textContent;
    ok('in plain words, with who did it', all.includes('Signed in') && all.includes('Saved a live item: incident, published, "Structure fire"') && all.includes('the owner') && all.includes('A wrong passphrase was tried') && all.includes('The AI reader read an idea'));
    ok('with no words of a message and no passphrase', !all.includes('INBOX-WORDS') && !all.includes('bakery moved') && !all.includes('IDEA-WORDS') && !all.includes('DENY-WORDS') && !all.includes('grandmother') && !all.includes(KEY) && !all.includes('not the right passphrase') && !all.includes('PRIVATE-NOTE') && !all.includes(ADDRESS));
    ok('nothing went wrong inside the Worker', d.logged.length === 0, d.logged.join(' / '));
  },
  async expire(d, ok) {
    $('tab-live').click();
    await until(() => shown($('item-add')));
    $('item-add').click();
    type('f-title', 'Typed before the session ended'); type('f-summary', 'These words must survive the sign-in.');
    d.clock.skew = 13 * HOUR;
    $('tab-inbox').click();
    ok('when the session has ended, the sign-in comes back', await until(() => shown($('gate')) && !shown($('app'))) && $('gate-note').textContent === 'Your session has ended. Sign in again: what you typed is still here.');
    type('key', KEY);
    $('gate-go').click();
    ok('signing in again brings the Desk back', await until(() => shown($('app')) && !shown($('gate'))));
    $('tab-live').click();
    ok('and what was typed is still there', await until(() => shown($('item-form'))) && $('f-title').value === 'Typed before the session ended' && $('f-summary').value === 'These words must survive the sign-in.');
  },
  async signout(d, ok) {
    $('item-close').click();
    $('signout').click();
    ok('Sign out shows the sign-in again', await until(() => shown($('gate')) && !shown($('app'))) && $('gate-note').textContent === 'You are signed out.');
    ok('the cookie is gone', d.jar.size === 0);
    ok('nothing of the Desk is left on the page', $('items').children.length === 0 && $('inbox').children.length === 0 && $('log').children.length === 0 && $('claims').children.length === 0 && $('f-title').value === '' && $('who').textContent === '');
    ok('and the Desk answers 401 again', (await ask(d, 'GET', '/desk/api/items')).status === 401);
  },
  // a Desk whose map is not there (the page was opened with ?map=none)
  async nomap(d, ok) {
    await until(() => shown($('gate')));
    type('key', KEY);
    $('gate-go').click();
    await until(() => shown($('app')));
    ok('without the map\'s rules the page says so', await until(() => $('map-note').textContent === 'The map\'s own check is not available here. Only the Desk\'s own findings are shown.'), $('map-note').textContent);
    await ask(d, 'PUT', '/desk/api/items/new', { state: 'draft', row: { kind: 'incident', title: 'Smoke reported', time: fieldClock(-1) } });
    $('tab-live').click();
    ok('the Desk\'s own problems are still shown', await until(() => card('items', 'Smoke reported')) && problemsOf(card('items', 'Smoke reported')).includes(SAY.incidentVerified));
    ok('and no verdict of the map', !card('items', 'Smoke reported').querySelector('.verdict'));
  }
};

// ---------------------------------------------------------------- the stages of the public page
const CONTACT = {
  async open(d, ok) {
    ok('the title is "Tell NK15068"', document.title === 'Tell NK15068' && document.querySelector('h1').textContent === 'Tell NK15068');
    ok('four choices, "A correction" first', Array.from(document.querySelectorAll('input[name="kind"]')).map(i => i.value + (i.checked ? '*' : '')).join('|') === 'correction*|tip|booking|other' && Array.from(document.querySelectorAll('.choice span')).map(s => s.textContent).join('|') === 'A correction|A tip|About a sponsor booking|Something else');
    ok('what the map\'s "Report a mistake" link sent is shown and will be sent along', $('about').textContent === 'About: Correction: made-up-item-1' && shown($('about')) && $('item').value === 'Correction: made-up-item-1');
    ok('the emergency sentence', document.body.textContent.includes('For an emergency call 911. This form is not monitored around the clock.'));
    ok('the sentence about leaving a contact', $('contact-hint').textContent === 'Leave a way to reach you only if you want an answer. It is kept for 90 days and seen only by the site\'s owner.' && $('contact').getAttribute('aria-describedby') === 'contact-hint');
    const trap = $('website'), r = trap.getBoundingClientRect();
    ok('the trap field is off the screen and out of the tab order', r.right < 0 && trap.tabIndex === -1 && trap.closest('[aria-hidden="true"]') !== null);
    ok('every field has a label, and the result has a live region', ['text', 'ref', 'contact'].every(id => !!document.querySelector('label[for="' + id + '"]')) && $('result').getAttribute('role') === 'status' && $('problem').getAttribute('role') === 'alert');
    type('text', 'too short');
    $('send').click();
    ok('a message that is too short is caught on the page', await until(() => $('problem').textContent === 'Please write at least 10 characters.') && document.activeElement === $('text') && d.seen.length === 0);
    type('text', 'The bakery on the corner moved last month.\nIt is on Fourth now.'); type('contact', 'ask at the counter');
  },
  async send(d, ok) {
    $('send').click();
    ok('Send shows a plain thank-you', await until(() => shown($('thanks'))) && !shown($('tell')) && $('result').textContent === 'Your message was sent. Thank you.' && document.activeElement === $('thanks'));
    const got = await d.env.STORE.listInbox({ state: 'all' });
    ok('the message arrived in the Desk\'s inbox', got.length === 1 && got[0].kind === 'correction' && got[0].text === 'The bakery on the corner moved last month.\nIt is on Fourth now.' && got[0].item === 'Correction: made-up-item-1' && got[0].contact === 'ask at the counter' && got[0].ref === '' && got[0].state === 'new', JSON.stringify(got));
    ok('one request, to the site\'s own endpoint', JSON.stringify(d.seen) === '[["POST","/desk/v1/tip",200]]', JSON.stringify(d.seen));
    ok('no cookie was set and the visitor\'s address is not in what was stored', d.jar.size === 0 && !JSON.stringify(got).includes(ADDRESS));
  },
  async again(d, ok) {
    $('again').click();
    ok('"Send another message" brings the empty form back', shown($('tell')) && !shown($('thanks')) && $('text').value === '' && document.activeElement === $('text'));
    $('website').value = 'https://spam.example';
    type('text', 'I am a robot and I fill in every field I find.');
    $('send').click();
    ok('a robot that fills the hidden field is thanked', await until(() => shown($('thanks'))));
    ok('and nothing of it is stored', (await d.env.STORE.countInbox()) === 1);
    $('again').click();
    $('website').value = '';
    d.env.KV = null;
    type('text', 'These words must stay in the box when sending fails.');
    $('send').click();
    ok('a refusal is said in a plain sentence, and the words stay in the box', await until(() => $('problem').textContent === 'Messages cannot be taken right now. Please try again later.') && shown($('tell')) && $('text').value === 'These words must stay in the box when sending fails.' && !$('send').disabled);
  },
  // opened with ?title=NK15068 sponsor hour NK-S-261130T15-K7M
  async booking(d, ok) {
    ok('a booking reference in the link fills the Reference box and picks "About a sponsor booking"', $('ref').value === 'NK-S-261130T15-K7M' && $('k-booking').checked && $('about').textContent === 'About: NK15068 sponsor hour NK-S-261130T15-K7M');
  },
  // opened with ?title=Report spot K12&item=spot-K12
  async both(d, ok) {
    ok('a title and an item together: the item is what it is about, the title goes into the Reference box', $('about').textContent === 'About: spot-K12' && $('item').value === 'spot-K12' && $('ref').value === 'Report spot K12' && $('k-correction').checked);
    type('text', 'The flag on this square shows the wrong name.');
    $('send').click();
    await until(() => shown($('thanks')));
    const got = await d.env.STORE.listInbox({ state: 'all' });
    ok('both arrive with the message', got.length === 1 && got[0].ref === 'Report spot K12' && got[0].item === 'spot-K12' && got[0].kind === 'correction', JSON.stringify(got));
  },
  // opened with ?title= holding markup and then 500 more characters
  async hostile(d, ok) {
    const markup = '<img src=x onerror=alert(1)><script>alert(2)</script>', kept = markup + 'x'.repeat(120 - markup.length);
    ok('markup in the link is shown as plain words, cut to 120 characters', $('about').textContent === 'About: ' + kept && $('item').value === kept, ascii($('about').textContent));
    ok('and makes no element on the page', !document.querySelector('main img, main script') && document.querySelectorAll('script').length === 1);
    ok('no reference is guessed from it', $('ref').value === '' && $('k-correction').checked);
  }
};

async function runStage(desk, name) {
  const out = [], page = location.pathname.endsWith('contact.html') ? 'contact' : 'desk', stages = page === 'contact' ? CONTACT : DESK;
  const where = page + ' ' + name;
  const ok = (what, cond, note) => out.push({ n: where + ': ' + what, ok: !!cond, note: cond ? '' : ascii(note || '') });
  try {
    if (!Object.prototype.hasOwnProperty.call(stages, name)) throw new Error('no stage called ' + name);
    await stages[name](desk, ok);
  } catch (e) { out.push({ n: where + ': the stage ran to its end', ok: false, note: ascii(e && e.message ? e.message : e) }); }
  await sleep(120);
  layout(out, where);
  return JSON.stringify(out);
}
