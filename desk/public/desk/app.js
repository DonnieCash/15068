// NK15068 Desk: the owner's page. One passphrase, five tabs (Live, Site board, Sponsors, Inbox, Log).
// It talks only to this site's own /desk/api/ and reads two files of the map (its rules and the saved board).
// Every word that comes from the store, from the owner or from a visitor is put on the page with textContent, and
// every attribute with setAttribute after a check: this file never builds HTML from text.
// Times are shown and typed on the Eastern clock, whatever the phone's own zone is.

const TZ = 'America/New_York';
const HIDE_ID = /^[a-z0-9][a-z0-9-]{2,119}$/;
const HEX = /^#[0-9a-f]{6}$/;
const TABS = ['live', 'board', 'sponsors', 'inbox', 'log'];
const state = { session: null, tab: 'live', map: null, items: [], hide: [], board: null, claims: [], choices: null, editItem: null, editClaim: null, linksTyped: false, readings: {}, aiReady: false };

// ---------------------------------------------------------------- small tools
const $ = id => document.getElementById(id);
// an element with attributes and children; "text" goes in as textContent, never as markup
function el(tag, attrs = {}, kids = []) {
  const node = document.createElement(tag);
  for (const name of Object.keys(attrs)) {
    const v = attrs[name];
    if (v == null || v === false) continue;
    if (name === 'text') node.textContent = String(v);
    else if (name === 'class') node.className = String(v);
    else node.setAttribute(name, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid) node.appendChild(kid);
  return node;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
function fill(node, kids) { clear(node); for (const kid of kids) if (kid) node.appendChild(kid); }
function button(label, cls, onClick) {
  const b = el('button', { type: 'button', class: cls, text: label });
  b.addEventListener('click', () => onClick(b));
  return b;
}
const clip = (v, max) => { const s = typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''); return s.length > max ? s.slice(0, max) : s; };
// the one line under the title that says what just happened ("good") or what went wrong ("bad")
function say(words, tone) {
  const s = $('status');
  s.textContent = words || '';
  s.className = 'status' + (tone ? ' ' + tone : '');
}
// a button cannot be pressed twice while its request is on the way
async function busy(btn, promise) {
  if (btn) btn.disabled = true;
  try { return await promise; } finally { if (btn) btn.disabled = false; }
}
function showProblems(id, list) {
  fill($(id), (list || []).map(words => el('li', { text: words })));
}
// a list from the Desk as the page expects it: only records, each with a row that is an object (never null)
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const records = list => (Array.isArray(list) ? list : []).filter(isRecord).map(r => Object.assign({}, r, { row: isRecord(r.row) ? r.row : {} }));

// ---------------------------------------------------------------- times, on the Eastern clock
const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const whenFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// what a date-and-time field wants: 2026-11-30T15:04
function wallClock(ms) {
  const p = {};
  for (const x of partsFmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return p.year + '-' + p.month + '-' + p.day + 'T' + (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
}
// The Desk stores a time as the Eastern wall clock with its offset (2026-11-30T15:04:00-05:00): the first 16
// characters are the field's value. Words the Desk could not read as a time give an empty field.
const fieldTime = stored => (typeof stored === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(stored) ? stored.slice(0, 16) : '');
const when = stored => { const ms = typeof stored === 'number' ? stored : Date.parse(stored); return isFinite(ms) ? whenFmt.format(new Date(ms)) + ' ET' : clip(stored, 40); };
// a time field into a row: empty takes the column out; an unchanged field keeps the stored words exactly
function setTime(row, col, typed, before) {
  if (!typed) delete row[col];
  else row[col] = before && fieldTime(before[col]) === typed ? before[col] : typed;
}

// ---------------------------------------------------------------- talking to the Desk
const WHY = {
  0: 'The Desk could not be reached. Check your connection and try again.',
  401: 'Your session has ended. Sign in again.',
  403: 'The Desk refused that. Reload this page and try again.',
  404: 'That is not there any more. It may have been deleted already.',
  409: 'The list is full. Delete something you no longer need, then try again.',
  413: 'That is too much text. Shorten it and try again.',
  429: 'Too many tries. Wait a few minutes and try again.',
  500: 'Something went wrong on the Desk. Try again in a minute.',
  503: 'The Desk is not ready. Try again in a minute.'
};
const explain = r => WHY[r.status] || 'That did not work (answer ' + r.status + '). Try again in a minute.';
// One request. Never throws: { ok, status (0 when the Desk could not be reached), data }.
// A 401 from anything but the sign-in itself brings the sign-in back; the page behind it keeps what was typed.
async function api(method, path, body) {
  const headers = {};
  if (method !== 'GET') headers['x-desk-request'] = '1';
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res;
  try { res = await fetch('/desk/api/' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' }); }
  catch (e) { return { ok: false, status: 0, data: null }; }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.status === 401 && path !== 'session') showGate('Your session has ended. Sign in again: what you typed is still here.');
  return { ok: res.ok, status: res.status, data };
}

// ---------------------------------------------------------------- signing in and out
function showOnly(id) {
  for (const x of ['loading', 'setup', 'gate', 'app']) $(x).hidden = x !== id;
}
function showGate(note) {
  const keyWay = !state.session || !state.session.ways || state.session.ways.key !== false;
  showOnly('gate');
  $('gate-note').textContent = note || '';
  $('gate-form').hidden = !keyWay;
  $('gate-access').hidden = keyWay;
  $('signout').hidden = true;
  $('who').textContent = '';
  if (keyWay) $('key').focus();
}
function gateProblem(r) {
  const left = r.data && typeof r.data.left === 'number' ? r.data.left : -1;
  const wait = r.data && typeof r.data.retryAfter === 'number' ? Math.max(1, Math.ceil(r.data.retryAfter / 60)) : 15;
  if (r.status === 401) return 'That passphrase is not right. ' + (left > 0 ? 'Tries left: ' + left + '.' : 'That was the last try for now. Wait 15 minutes.');
  if (r.status === 429) return 'Too many wrong tries. Wait ' + wait + (wait === 1 ? ' minute' : ' minutes') + ', then try again.';
  if (r.status === 403 && r.data && r.data.error === 'key-off') return 'This Desk does not take a passphrase. Open it from your Cloudflare Access sign-in.';
  return explain(r);
}
async function signIn(ev) {
  ev.preventDefault();
  const key = $('key').value;
  if (!key) { $('gate-problem').textContent = 'Type the passphrase first.'; $('key').focus(); return; }
  const r = await busy($('gate-go'), api('POST', 'session', { key }));
  if (r.status !== 204) { $('gate-problem').textContent = gateProblem(r); $('key').select(); return; }
  $('key').value = '';
  $('gate-problem').textContent = '';
  await start();
}
// everything the Desk showed leaves the page (a shared phone must not keep the inbox on screen after "Sign out")
function wipe() {
  for (const id of ['items', 'board', 'board-gone', 'claims', 'inbox', 'log', 'item-problems', 'claim-problems', 'links-problems']) clear($(id));
  for (const id of ['item-form', 'claim-form', 'links-form', 'gate-form']) $(id).reset();
  closeItemForm(); closeClaimForm();
  Object.assign(state, { items: [], hide: [], board: null, claims: [], editItem: null, editClaim: null, linksTyped: false, tab: 'live', readings: {}, aiReady: false });
}
async function signOut() {
  // an Access sign-in is ended by Cloudflare's own page; the Desk's cookie has nothing to do with it
  if (state.session && state.session.via === 'access') { location.assign('/cdn-cgi/access/logout'); return; }
  await busy($('signout'), api('DELETE', 'session'));
  wipe();
  say('');
  showGate('You are signed out.');
}
// asks the Desk who this is and shows the right thing: the set-up note, the sign-in, or the tabs
async function start() {
  const r = await api('GET', 'session');
  if (r.status === 503 && r.data && r.data.error === 'desk-not-set-up') { showOnly('setup'); return; }
  if (!r.ok || !r.data) { showOnly('gate'); $('gate-form').hidden = true; $('gate-access').hidden = true; $('gate-note').textContent = explain(r); return; }
  state.session = r.data;
  if (!r.data.signedIn) { showGate(''); return; }
  showOnly('app');
  $('who').textContent = 'Signed in as ' + (r.data.who === 'owner' ? 'the owner' : clip(r.data.who, 80));
  $('signout').hidden = false;
  say('');
  loadMapRules();
  showTab(state.tab, false);
}

// ---------------------------------------------------------------- the map's own files (same site, read only)
// The folder of the map, as the Desk's settings give it. Only a plain path of this same site is taken.
function mapUrl(file) {
  const base = state.session && typeof state.session.mapBase === 'string' && /^[/](?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*[/])*$/.test(state.session.mapBase) ? state.session.mapBase : '/live/hub/';
  return new URL(base + file, location.origin).href;
}
const GROUPS = { now: 'Now', today: 'Today', coming: 'Coming up', site: 'From the site', earlier: 'Earlier' };
// the map's own rules, loaded once; when they cannot be loaded the page says so and shows only the Desk's findings
async function loadMapRules() {
  if (state.map) return;
  try {
    const m = await import(mapUrl('pulse/model.js'));
    state.map = typeof m.normaliseRows === 'function' && typeof m.evaluate === 'function' ? m : null;
  } catch (e) { state.map = null; }
  $('map-note').textContent = state.map ? 'Under each item: what the Desk found, and how the map itself will read it.' : 'The map\'s own check is not available here. Only the Desk\'s own findings are shown.';
  if (state.map && state.items.length) renderItems();
}
// how the map will read one item, in the map's own words: { tone, words }, or null when the rules are not loaded
function mapVerdict(item) {
  if (!state.map) return null;
  try {
    const now = Date.now(), lead = item.state === 'published' ? 'The map: ' : 'If you put it on the map: ';
    const out = state.map.normaliseRows([Object.assign({}, item.row, { id: item.id })], { now, tz: TZ, feed: 'desk' });
    if (!out.items.length) return { tone: 'held', words: lead + 'dropped. Its reason: ' + clip(Object.keys(out.dropped || {})[0] || 'not a usable row', 120) + '.' };
    const it = state.map.evaluate(out.items[0], now, { tz: TZ });
    if (it.visible) return { tone: 'good', words: lead + 'shown' + (GROUPS[it.group] ? ', under ' + GROUPS[it.group] : '') + '.' };
    return { tone: 'held', words: lead + 'held back. Its reason: ' + clip(String(it.reason || 'none given').replace(/^held: /, ''), 160) + '.' };
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- tabs
const LOADERS = { live: loadItems, board: loadBoard, sponsors: loadSponsors, inbox: loadInbox, log: loadLog };
function showTab(name, focus) {
  state.tab = name;
  for (const t of TABS) {
    const on = t === name, tab = $('tab-' + t);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.tabIndex = on ? 0 : -1;
    $('panel-' + t).hidden = !on;
  }
  if (focus) $('tab-' + name).focus();
  say('');
  LOADERS[name]();
}
// left and right arrows move along the tabs, as a keyboard user expects of a tab list
function tabKeys(ev) {
  const at = TABS.indexOf(state.tab), step = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  ev.preventDefault();
  showTab(TABS[(at + step + TABS.length) % TABS.length], true);
}
// "Delete" asks once, in the page (a phone's own pop-up question is easy to tap through): the buttons of a card are
// swapped for the question and two answers, and "No" puts the buttons back.
function askDelete(row, question, onYes) {
  const before = Array.from(row.childNodes);
  const no = button('No, keep it', '', () => fill(row, before));
  fill(row, [el('p', { class: 'problem', text: question }), button('Yes, delete', 'danger', b => busy(b, onYes())), no]);
  no.focus();
}

// ---------------------------------------------------------------- Live: the items
const KIND_WORDS = { incident: 'Incident', news: 'News', sports: 'Score', event: 'Event', notice: 'Notice', weather: 'Weather' };
const ITEM_FIELDS = [['title', 'f-title'], ['summary', 'f-summary'], ['place', 'f-place'], ['source', 'f-source'], ['source_url', 'f-link'], ['verified', 'f-verified'], ['status', 'f-status'], ['lat', 'f-lat'], ['lon', 'f-lon'], ['sport', 'f-sport'], ['home', 'f-home'], ['home_score', 'f-home-score'], ['away', 'f-away'], ['away_score', 'f-away-score'], ['period', 'f-period'], ['venue', 'f-venue']];
// Draft, On the map, or Ended (published, and resolved or past its end)
function itemState(item) {
  if (item.state !== 'published') return { words: 'Draft', cls: '', ended: false, draft: true };
  const until = Date.parse(item.row.until), ended = item.row.status === 'resolved' || (isFinite(until) && until <= Date.now());
  return ended ? { words: 'Ended', cls: 'off', ended: true, draft: false } : { words: 'On the map', cls: 'on', ended: false, draft: false };
}
function itemMeta(row) {
  const bits = [];
  if (row.time) bits.push(when(row.time));
  if (row.kind === 'sports' && row.home && row.away) bits.push(clip(row.home, 40) + (row.home_score != null ? ' ' + row.home_score : '') + ', ' + clip(row.away, 40) + (row.away_score != null ? ' ' + row.away_score : ''));
  if (row.place) bits.push(clip(row.place, 100));
  if (row.source) bits.push('Source: ' + clip(row.source, 60));
  if (row.verified) bits.push(clip(row.verified, 12));
  if (row.source_url) bits.push('Link: ' + clip(row.source_url, 300));
  return bits.join(' | ');
}
async function saveItem(item, stateWord, row, done, btn) {
  const r = await busy(btn, api('PUT', 'items/' + item.id, { state: stateWord, row }));
  if (r.ok) { say(done, 'good'); await loadItems(); return; }
  if (r.status !== 401) say(r.status === 400 && r.data && r.data.problems ? r.data.problems[0] : explain(r), 'bad');
}
async function deleteItem(item) {
  const r = await api('DELETE', 'items/' + item.id);
  if (r.ok || r.status === 404) { say('Deleted.', 'good'); await loadItems(); return; }
  if (r.status !== 401) say(explain(r), 'bad');
}
function itemButtons(item, st) {
  const row = el('div', { class: 'row' });
  // "now" is read at the tap, not when the list was drawn
  const endNow = () => Object.assign({}, item.row, { status: 'resolved', until: new Date().toISOString() });
  fill(row, [
    button('Edit', '', () => openItemForm(item)),
    st.draft ? button('Put on the map', 'primary', b => saveItem(item, 'published', item.row, 'It is on the map. The map shows it within a minute.', b)) : null,
    !st.draft && !st.ended ? button('End it now', '', b => saveItem(item, 'published', endNow(), 'Ended. The map moves it to Earlier within a minute.', b)) : null,
    !st.draft ? button('Take it off', '', b => saveItem(item, 'draft', item.row, 'Taken off the map. It is a draft again.', b)) : null,
    button('Delete', 'danger', () => askDelete(row, 'Delete "' + clip(item.row.title, 60) + '" for good?', () => deleteItem(item)))
  ]);
  return row;
}
function itemCard(item) {
  const row = item.row || {}, st = itemState(item), verdict = mapVerdict(item);
  return el('li', { 'data-id': item.id }, [
    el('p', { class: 'chips' }, [el('span', { class: 'chip', text: KIND_WORDS[row.kind] || clip(row.kind, 16) }), el('span', { class: 'chip ' + st.cls, text: st.words })]),
    el('h3', { text: clip(row.title, 120) }),
    el('p', { class: 'meta', text: itemMeta(row) }),
    row.summary ? el('p', { text: clip(row.summary, 280) }) : null,
    el('ul', { class: 'problems' }, (item.problems || []).map(p => el('li', { text: p }))),
    verdict ? el('p', { class: 'verdict ' + verdict.tone, text: verdict.words }) : null,
    itemButtons(item, st)
  ]);
}
function renderItems() {
  $('items-note').textContent = state.items.length ? '' : 'Nothing here yet. Tap Add to make the first item.';
  fill($('items'), state.items.map(itemCard));
}
async function loadItems() {
  const r = await api('GET', 'items');
  if (!r.ok || !r.data) { if (r.status !== 401) $('items-note').textContent = explain(r); return; }
  state.items = records(r.data.items);
  renderItems();
}
// only the fields the chosen kind needs are shown; a hidden field is not sent
function showKindFields() {
  const kind = $('f-kind').value;
  for (const box of document.querySelectorAll('#item-form [data-kinds]')) box.hidden = !box.getAttribute('data-kinds').split(' ').includes(kind);
}
function openItemForm(item) {
  const row = item ? item.row : { kind: 'incident' };
  state.editItem = item || null;
  $('item-form-title').textContent = item ? 'Change this item' : 'New item';
  $('f-kind').value = KIND_WORDS[row.kind] ? row.kind : 'incident';
  for (const [col, id] of ITEM_FIELDS) $(id).value = row[col] == null ? '' : String(row[col]);
  $('f-time').value = item ? fieldTime(row.time) : wallClock(Date.now());
  $('f-until').value = fieldTime(row.until);
  $('f-more').open = !!(row.until || row.status || row.lat != null || row.lon != null);
  showProblems('item-problems', []);
  showKindFields();
  $('item-form').hidden = false;
  $('item-add').hidden = true;
  $('item-form').scrollIntoView({ block: 'start' });
  $('f-title').focus();
}
function closeItemForm() {
  state.editItem = null;
  $('item-form').hidden = true;
  $('item-add').hidden = false;
}
// the row the form describes: what the item had before (columns the form does not show are kept), then the fields
function readItemForm() {
  const before = state.editItem ? state.editItem.row : null, row = Object.assign({}, before || {}, { kind: $('f-kind').value });
  for (const [col, id] of ITEM_FIELDS) {
    const node = $(id), v = node.closest('[data-kinds][hidden]') ? '' : node.value.trim();
    if (v === '') delete row[col]; else row[col] = v;
  }
  setTime(row, 'time', $('f-time').value, before);
  setTime(row, 'until', $('f-until').value, before);
  return row;
}
async function submitItem(stateWord, btn) {
  const id = state.editItem ? state.editItem.id : 'new';
  const r = await busy(btn, api('PUT', 'items/' + id, { state: stateWord, row: readItemForm() }));
  if (r.status === 400 && r.data && Array.isArray(r.data.problems)) { showProblems('item-problems', r.data.problems); return; }
  if (!r.ok) { if (r.status !== 401) showProblems('item-problems', [explain(r)]); return; }
  closeItemForm();
  say(stateWord === 'published' ? 'Saved. The map shows it within a minute.' : 'Saved as a draft. It is not on the map.', 'good');
  await loadItems();
}

// ---------------------------------------------------------------- Site board: show or hide the saved rows
// the saved board of the site, as the map reads it; null when it cannot be read here
async function readBoard() {
  try {
    const res = await fetch(mapUrl('pulse/site-board.json'), { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return null;
    const j = await res.json();
    if (!j || !Array.isArray(j.items)) return null;
    return j.items.filter(r => r && typeof r === 'object' && typeof r.id === 'string' && HIDE_ID.test(r.id)).slice(0, 500);
  } catch (e) { return null; }
}
async function setHidden(id, hideIt, input) {
  const ids = hideIt ? state.hide.filter(x => x !== id).concat(id) : state.hide.filter(x => x !== id);
  const r = await busy(input, api('PUT', 'hide', { ids }));
  if (r.ok && r.data && Array.isArray(r.data.ids)) {
    state.hide = r.data.ids;
    say(hideIt ? 'Hidden. The map stops showing it within a minute.' : 'Shown again. The map shows it within a minute.', 'good');
    return true;
  }
  if (input) input.checked = !hideIt;
  if (r.status !== 401) say(r.status === 400 ? 'At most 500 rows can be hidden. Show one again first.' : explain(r), 'bad');
  return false;
}
function boardRow(r) {
  const input = el('input', { type: 'checkbox', role: 'switch', id: 'show-' + r.id });
  input.checked = !state.hide.includes(r.id);
  input.addEventListener('change', () => setHidden(r.id, !input.checked, input));
  return el('li', { 'data-id': r.id }, [
    el('p', { class: 'chips' }, [el('span', { class: 'chip', text: r.kind === 'event' ? 'Event' : 'News' })]),
    el('h3', { text: clip(r.title, 120) }),
    el('p', { class: 'meta', text: clip(r.time_label, 80) || when(r.time) }),
    el('label', { class: 'switch', for: 'show-' + r.id }, [input, el('span', { text: 'Show on the map' })])
  ]);
}
function goneRow(id) {
  return el('li', { 'data-id': id }, [
    el('p', { class: 'meta', text: id }),
    el('div', { class: 'row' }, [button('Show it again', '', async b => { if (await setHidden(id, false, b)) renderBoard(); })])
  ]);
}
function renderBoard() {
  const rows = state.board || [], known = rows.map(r => r.id), gone = state.hide.filter(id => !known.includes(id));
  $('board-note').textContent = state.board ? (rows.length ? '' : 'The saved board is empty.') : 'The saved board could not be read here. The rows you have hidden are listed below, so you can show them again.';
  fill($('board'), rows.map(boardRow));
  $('board-gone-title').hidden = !gone.length;
  fill($('board-gone'), gone.map(goneRow));
}
async function loadBoard() {
  const r = await api('GET', 'hide');
  if (!r.ok || !r.data) { if (r.status !== 401) $('board-note').textContent = explain(r); return; }
  state.hide = Array.isArray(r.data.ids) ? r.data.ids : [];
  state.board = await readBoard();
  renderBoard();
}

// ---------------------------------------------------------------- Sponsors: the claims and the three links
const TYPE_WORDS = { sponsor: 'Sponsor hour', flag: 'Map spot' };
const STATUS_WORDS = { approved: 'On the map', pending: 'Held: reserved, nothing shown', removed: 'Removed', refunded: 'Refunded', rejected: 'Rejected' };
const CLAIM_FIELDS = [['ref', 'c-ref'], ['cell', 'c-cell'], ['name', 'c-name'], ['message', 'c-message'], ['emoji', 'c-emoji'], ['url', 'c-url'], ['note', 'c-note']];
// a small square of the claim's colour (an SVG attribute, so no style is written into the page)
function swatch(hex) {
  if (!HEX.test(hex || '')) return null;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  svg.setAttribute('class', 'swatch'); svg.setAttribute('viewBox', '0 0 18 18'); svg.setAttribute('aria-hidden', 'true');
  rect.setAttribute('width', '18'); rect.setAttribute('height', '18'); rect.setAttribute('fill', hex);
  svg.appendChild(rect);
  return svg;
}
function claimMeta(row) {
  const bits = [];
  if (row.ref) bits.push('Reference ' + clip(row.ref, 40));
  if (row.cell) bits.push('Square ' + clip(row.cell, 6));
  if (row.start) bits.push(when(row.start) + (row.end ? ' to ' + when(row.end) : ''));
  else if (row.end) bits.push('Until ' + when(row.end));
  return bits.join(' | ');
}
async function setClaim(claim, status, btn) {
  const r = await busy(btn, api('PUT', 'claims/' + claim.id, { status, row: claim.row }));
  if (r.ok) { say(status === 'approved' ? 'Approved. The map shows it within about two minutes.' : 'Saved: ' + STATUS_WORDS[status] + '.', 'good'); await loadClaims(); return; }
  if (r.status !== 401) say(r.status === 400 && r.data && r.data.problems ? r.data.problems[0] + ' Tap Edit to fix it.' : explain(r), 'bad');
}
async function deleteClaim(claim) {
  const r = await api('DELETE', 'claims/' + claim.id);
  if (r.ok || r.status === 404) { say('Deleted.', 'good'); await loadClaims(); return; }
  if (r.status !== 401) say(explain(r), 'bad');
}
function claimButtons(claim) {
  const row = el('div', { class: 'row' }), is = s => claim.status === s;
  fill(row, [
    is('approved') ? null : button('Approve', 'primary', b => setClaim(claim, 'approved', b)),
    is('pending') ? null : button('Hold', '', b => setClaim(claim, 'pending', b)),
    is('removed') ? null : button('Remove', '', b => setClaim(claim, 'removed', b)),
    is('refunded') ? null : button('Refunded', '', b => setClaim(claim, 'refunded', b)),
    button('Edit', '', () => openClaimForm(claim)),
    button('Delete', 'danger', () => askDelete(row, 'Delete this entry for good? "Remove" keeps it in the list.', () => deleteClaim(claim)))
  ]);
  return row;
}
function claimCard(claim) {
  const row = claim.row || {};
  return el('li', { 'data-id': claim.id }, [
    el('p', { class: 'chips' }, [el('span', { class: 'chip', text: TYPE_WORDS[row.type] || clip(row.type, 12) }), el('span', { class: 'chip ' + (claim.status === 'approved' ? 'on' : ''), text: STATUS_WORDS[claim.status] || clip(claim.status, 16) })]),
    el('h3', {}, [swatch(row.color), document.createTextNode((row.emoji ? clip(row.emoji, 4) + ' ' : '') + (clip(row.name, 32) || 'No name yet'))]),
    row.message ? el('p', { text: clip(row.message, 80) }) : null,
    el('p', { class: 'meta', text: claimMeta(row) }),
    row.url ? el('p', { class: 'meta', text: 'Link: ' + clip(row.url, 200) }) : null,
    row.note ? el('p', { class: 'meta words', text: 'Your note: ' + clip(row.note, 280) }) : null,
    claimButtons(claim)
  ]);
}
function renderClaims() {
  $('claims-note').textContent = state.claims.length ? '' : 'No sponsor hours or spots yet.';
  fill($('claims'), state.claims.map(claimCard));
}
// the 30 symbols and the eight colours come from the Desk (the map's own lists), once
function fillChoices(choices) {
  if (state.choices || !isRecord(choices)) return;
  state.choices = choices;
  const list = v => (Array.isArray(v) ? v : []).filter(isRecord);
  for (const e of list(choices.emoji)) if (typeof e.char === 'string') $('c-emoji').appendChild(el('option', { value: e.char, text: e.char + '  ' + clip(e.name, 24) }));
  for (const c of list(choices.colors)) if (HEX.test(c.hex)) $('c-color').appendChild(el('option', { value: c.hex, text: clip(c.name, 24) }));
  $('c-color').appendChild(el('option', { value: 'other', text: 'Another colour' }));
}
async function loadClaims() {
  const r = await api('GET', 'claims');
  if (!r.ok || !r.data) { if (r.status !== 401) $('claims-note').textContent = explain(r); return; }
  fillChoices(r.data.choices);
  state.claims = records(r.data.claims);
  renderClaims();
}
async function loadLinks() {
  if (state.linksTyped) return;
  const r = await api('GET', 'settings'), d = r.data;
  if (!r.ok || !d || !d.pay || !d.pay.sponsor || !d.pay.flag || !d.tip) return;
  $('l-sponsor').value = clip(d.pay.sponsor.url, 400); $('l-flag').value = clip(d.pay.flag.url, 400); $('l-tip').value = clip(d.tip.url, 400);
}
// The map uses a payment link the Desk gives only when the link's site is on the map's own list of payment sites
// (market/config.json, desk.payHosts). A link to another site is saved all the same, but the map keeps saying "Opens
// soon": so the form says which link that is (the tip jar is not held to the list). null: the list could not be read here, and then nothing is claimed.
async function payHosts() {
  try {
    const res = await fetch(mapUrl('market/config.json'), { cache: 'no-store', credentials: 'omit' });
    const cfg = res.ok ? await res.json() : null, list = cfg && cfg.desk && Array.isArray(cfg.desk.payHosts) ? cfg.desk.payHosts : null;
    return list ? list.filter(h => typeof h === 'string').map(h => h.toLowerCase()).slice(0, 30) : null;
  } catch (e) { return null; }
}
async function linkWarnings() {
  const typed = [['The payment page for a sponsor hour', $('l-sponsor').value.trim()], ['The payment page for a map spot', $('l-flag').value.trim()]].filter(x => x[1]);
  if (!typed.length) return [];
  const hosts = await payHosts();
  if (!hosts) return ['The map\'s list of payment sites could not be read here, so these links were not checked against it. The map uses a link only when its site is on that list.'];
  const out = [];
  for (const [what, address] of typed) {
    let host = '';
    try { host = new URL(address).hostname.toLowerCase(); } catch (e) { host = ''; }
    if (host && hosts.indexOf(host) < 0) out.push(what + ' is on ' + clip(host, 80) + ', which is not on the map\'s list of payment sites. The map will not use this link and keeps saying "Opens soon". The list: ' + hosts.join(', ') + '.');
  }
  return out;
}
async function loadSponsors() { await loadClaims(); await loadLinks(); if (!state.linksTyped) showProblems('links-problems', await linkWarnings()); }
async function saveLinks(ev) {
  ev.preventDefault();
  const body = { pay: { sponsor: { url: $('l-sponsor').value.trim() }, flag: { url: $('l-flag').value.trim() } }, tip: { url: $('l-tip').value.trim() } };
  const r = await busy($('links-save'), api('PUT', 'settings', body));
  if (r.status === 400 && r.data && Array.isArray(r.data.problems)) { showProblems('links-problems', r.data.problems); return; }
  if (!r.ok) { if (r.status !== 401) showProblems('links-problems', [explain(r)]); return; }
  state.linksTyped = false;
  const warnings = await linkWarnings();
  showProblems('links-problems', warnings);
  if (warnings.length) say('The links are saved, but the map will not use every one of them. Read the note above the button.', 'bad');
  else say('The links are saved. The map uses them within about two minutes.', 'good');
}
function showTypeFields() {
  const type = $('c-type').value;
  for (const box of document.querySelectorAll('#claim-form [data-types]')) box.hidden = box.getAttribute('data-types') !== type;
  $('c-message').maxLength = type === 'sponsor' ? 80 : 60;
  $('c-color-other-box').hidden = $('c-color').value !== 'other';
}
function openClaimForm(claim) {
  const row = claim ? claim.row : { type: 'sponsor' };
  state.editClaim = claim || null;
  $('claim-form-title').textContent = claim ? 'Change this entry' : 'From a payment';
  $('c-type').value = row.type === 'flag' ? 'flag' : 'sponsor';
  $('c-status').value = claim && STATUS_WORDS[claim.status] ? claim.status : 'pending';
  for (const [col, id] of CLAIM_FIELDS) $(id).value = row[col] == null ? '' : String(row[col]);
  $('c-start').value = fieldTime(row.start); $('c-end').value = fieldTime(row.end);
  const listed = Array.from($('c-color').options).some(o => o.value === (row.color || ''));
  $('c-color').value = listed ? (row.color || '') : 'other';
  $('c-color-other').value = listed ? '' : clip(row.color, 7);
  showProblems('claim-problems', []);
  showTypeFields();
  $('claim-form').hidden = false;
  $('claim-add').hidden = true;
  $('claim-form').scrollIntoView({ block: 'start' });
  $('c-ref').focus();
}
function closeClaimForm() {
  state.editClaim = null;
  $('claim-form').hidden = true;
  $('claim-add').hidden = false;
}
function readClaimForm() {
  const before = state.editClaim ? state.editClaim.row : null, type = $('c-type').value, row = { type };
  for (const [col, id] of CLAIM_FIELDS) {
    const node = $(id), v = node.closest('[data-types][hidden]') ? '' : node.value.trim();
    if (v !== '') row[col] = v;
  }
  const color = $('c-color').value === 'other' ? $('c-color-other').value.trim() : $('c-color').value;
  if (color) row.color = color;
  setTime(row, 'start', $('c-start').value, before);
  setTime(row, 'end', $('c-end').value, before);
  return row;
}
async function submitClaim(btn) {
  const id = state.editClaim ? state.editClaim.id : 'new';
  const r = await busy(btn, api('PUT', 'claims/' + id, { status: $('c-status').value, row: readClaimForm() }));
  if (r.status === 400 && r.data && Array.isArray(r.data.problems)) { showProblems('claim-problems', r.data.problems); return; }
  if (!r.ok) { if (r.status !== 401) showProblems('claim-problems', [explain(r)]); return; }
  closeClaimForm();
  say('Saved: ' + (STATUS_WORDS[r.data.status] || 'done') + '.', 'good');
  await loadClaims();
}

// ---------------------------------------------------------------- Inbox: what visitors sent
const TIP_WORDS = { correction: 'A correction', tip: 'A tip', booking: 'About a sponsor booking', idea: 'An idea for the billboard', other: 'Something else' };

// ---- the AI reader: what it said about an idea, and the way from its draft to the Sponsors form. It reads only when asked, and it advises:
// nothing it says puts anything on the map.
const RULING_WORDS = { allow: 'The reader: may be shown', review: 'The reader: look closer', deny: 'The reader: no' };
async function readIdea(m, btn) {
  say('The AI reader is reading. This can take up to a minute.');
  const r = await busy(btn, api('PUT', 'readings/' + m.id, {}));
  if (r.ok && isRecord(r.data)) { say('Read. It advises; you decide.', 'good'); await loadInbox(); return; }
  if (r.status !== 401) say(r.data && typeof r.data.message === 'string' ? clip(r.data.message, 200) : explain(r), 'bad');
}
async function useDraft(m, d) {
  showTab('sponsors');
  // (the symbols and colours of the form come with the list of claims: wait for them when this tab was never opened)
  if (!state.choices) await loadClaims();
  openClaimForm(null);
  $('claim-form-title').textContent = 'From an idea';
  $('c-ref').value = clip(m.ref, 40); $('c-name').value = clip(d.name, 32); $('c-message').value = clip(d.message, 80);
  $('c-emoji').value = clip(d.emoji, 8);
  const listed = Array.from($('c-color').options).some(o => o.value === (d.color || ''));
  $('c-color').value = listed ? (d.color || '') : '';
  $('c-note').value = 'From the idea ' + clip(m.id, 60) + ' in the inbox';
  showTypeFields();
  say('The draft is in the form. Set the hour, then hold or approve it.', 'good');
}
function readingBlock(m) {
  const rec = state.readings[m.id], res = rec && isRecord(rec.result) ? rec.result : null;
  if (!res) return null;
  const lines = (title, list) => (Array.isArray(list) && list.length ? el('div', {}, [el('p', { class: 'meta', text: title }), el('ul', { class: 'reading-list' }, list.map(s => el('li', { text: clip(s, 240) })))]) : null);
  const d = isRecord(res.draft) ? res.draft : null;
  return el('div', { class: 'reading' }, [
    el('p', { class: 'chips' }, [el('span', { class: 'chip ' + (res.ruling === 'allow' ? 'on' : 'off'), text: RULING_WORDS[res.ruling] || RULING_WORDS.review }), el('span', { class: 'chip', text: clip(res.label, 80) })]),
    lines('What it saw', res.reasons), lines('Check first', res.needs), lines('Notes', res.notes),
    d ? el('p', { class: 'words', text: 'Draft for the billboard: ' + (d.emoji ? clip(d.emoji, 8) + ' ' : '') + clip(d.message, 80) + ' (from ' + clip(d.name, 32) + ')' }) : null,
    d ? el('div', { class: 'row' }, [button('Use this draft', 'primary', () => useDraft(m, d))]) : null,
    res.ruling !== 'allow' && res.reply ? el('p', { class: 'meta', text: 'A kind no you could send: ' + clip(res.reply, 300) }) : null,
    el('p', { class: 'meta', text: 'Read by the AI reader, ' + when(rec.at) + '. It advises; you decide.' })
  ]);
}
async function setMessage(m, stateWord, btn) {
  const r = await busy(btn, api('PUT', 'inbox/' + m.id, { state: stateWord }));
  if (r.ok) { say(stateWord === 'done' ? 'Marked as done.' : 'Marked as new again.', 'good'); await loadInbox(); return; }
  if (r.status !== 401) say(explain(r), 'bad');
}
async function deleteMessage(m) {
  const r = await api('DELETE', 'inbox/' + m.id);
  if (r.ok || r.status === 404) { say('Deleted.', 'good'); await loadInbox(); return; }
  if (r.status !== 401) say(explain(r), 'bad');
}
function messageCard(m) {
  const row = el('div', { class: 'row' }), done = m.state === 'done';
  fill(row, [
    m.kind === 'idea' && state.aiReady ? button(state.readings[m.id] ? 'Read again with AI' : 'Read with AI', '', b => readIdea(m, b)) : null,
    done ? button('Not done', '', b => setMessage(m, 'new', b)) : button('Done', 'primary', b => setMessage(m, 'done', b)),
    button('Delete', 'danger', () => askDelete(row, 'Delete this message for good?', () => deleteMessage(m)))
  ]);
  return el('li', { 'data-id': m.id }, [
    el('p', { class: 'chips' }, [el('span', { class: 'chip', text: TIP_WORDS[m.kind] || clip(m.kind, 16) }), el('span', { class: 'chip ' + (done ? 'off' : 'on'), text: done ? 'Done' : 'New' })]),
    el('p', { class: 'meta', text: when(m.created) }),
    m.ref ? el('p', { class: 'meta', text: 'Reference: ' + clip(m.ref, 40) }) : null,
    m.item ? el('p', { class: 'meta', text: 'About: ' + clip(m.item, 120) }) : null,
    el('p', { class: 'words', text: clip(m.text, 2000) }),
    m.contact ? el('p', { class: 'meta', text: 'How to reach them: ' + clip(m.contact, 120) }) : null,
    m.kind === 'idea' ? readingBlock(m) : null,
    m.kind === 'idea' && !state.aiReady ? el('p', { class: 'meta', text: 'The AI reader is off on this Desk: no key is set. Read this one yourself.' }) : null,
    row
  ]);
}
async function loadInbox() {
  const r = await api('GET', 'inbox?state=all');
  if (!r.ok || !r.data) { if (r.status !== 401) $('inbox-note').textContent = explain(r); return; }
  const list = (Array.isArray(r.data.messages) ? r.data.messages : []).filter(isRecord);
  // what the AI reader said so far (only when there is an idea to show it for)
  state.readings = {}; state.aiReady = false;
  if (list.some(m => m.kind === 'idea')) {
    const rr = await api('GET', 'readings');
    if (rr.ok && isRecord(rr.data)) {
      state.aiReady = rr.data.ready === true;
      for (const x of (Array.isArray(rr.data.readings) ? rr.data.readings : []).filter(isRecord)) if (typeof x.id === 'string') state.readings[x.id] = x;
    }
  }
  // new messages first; within each group the newest first (the order the Desk sends)
  const sorted = list.filter(m => m.state !== 'done').concat(list.filter(m => m.state === 'done'));
  $('inbox-note').textContent = sorted.length ? '' : 'No messages.';
  fill($('inbox'), sorted.map(messageCard));
}

// ---------------------------------------------------------------- Log: the last 100 changes
const ACTION_WORDS = {
  'item.put': 'Saved a live item', 'item.delete': 'Deleted a live item', 'hide.put': 'Changed what the site board shows',
  'claim.put': 'Saved a sponsor hour or a spot', 'claim.delete': 'Deleted a sponsor hour or a spot', 'settings.put': 'Changed the links',
  'inbox.state': 'Marked a message', 'inbox.delete': 'Deleted a message', 'reading.put': 'The AI reader read an idea', 'reading.fail': 'The AI reader could not read an idea', 'session.start': 'Signed in', 'session.fail': 'A wrong passphrase was tried',
  retention: 'Daily clean-up'
};
function logRow(r) {
  const what = Object.prototype.hasOwnProperty.call(ACTION_WORDS, r.action) ? ACTION_WORDS[r.action] : clip(r.action, 40);
  return el('li', {}, [
    el('p', { text: what + (r.detail ? ': ' + clip(r.detail, 200) : '') }),
    el('p', { class: 'meta', text: when(r.at) + ' | ' + (r.who === 'owner' ? 'the owner' : r.who === 'desk' ? 'the Desk itself' : clip(r.who, 80)) + (r.target ? ' | ' + clip(r.target, 80) : '') })
  ]);
}
async function loadLog() {
  const r = await api('GET', 'audit?limit=100');
  if (!r.ok || !r.data) { if (r.status !== 401) $('log-note').textContent = explain(r); return; }
  const rows = (Array.isArray(r.data.rows) ? r.data.rows : []).filter(isRecord);
  $('log-note').textContent = rows.length ? '' : 'Nothing has been changed yet.';
  fill($('log'), rows.map(logRow));
}

// ---------------------------------------------------------------- start
function wire() {
  $('gate-form').addEventListener('submit', signIn);
  $('signout').addEventListener('click', signOut);
  $('setup-again').addEventListener('click', start);
  for (const t of TABS) $('tab-' + t).addEventListener('click', () => showTab(t, false));
  document.querySelector('.tabs').addEventListener('keydown', tabKeys);
  $('item-add').addEventListener('click', () => openItemForm(null));
  $('item-close').addEventListener('click', closeItemForm);
  // another kind is another set of rules: what was said about the old one no longer applies
  $('f-kind').addEventListener('change', () => { showKindFields(); showProblems('item-problems', []); });
  $('item-publish').addEventListener('click', () => submitItem('published', $('item-publish')));
  $('item-draft').addEventListener('click', () => submitItem('draft', $('item-draft')));
  $('item-form').addEventListener('submit', ev => ev.preventDefault());
  $('claim-add').addEventListener('click', () => openClaimForm(null));
  $('claim-close').addEventListener('click', closeClaimForm);
  $('c-type').addEventListener('change', () => { showTypeFields(); showProblems('claim-problems', []); });
  $('c-color').addEventListener('change', showTypeFields);
  $('claim-save').addEventListener('click', () => submitClaim($('claim-save')));
  $('claim-form').addEventListener('submit', ev => ev.preventDefault());
  $('links-form').addEventListener('submit', saveLinks);
  $('links-form').addEventListener('input', () => { state.linksTyped = true; });
}
wire();
start();
