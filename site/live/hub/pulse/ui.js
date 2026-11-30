// NK15068 Pulse, part 4: the sheet ("Live in New Kensington"): the list with its filters and feed lines, and one card for each kind of item.
// Also the small icons every part of this layer shares. All words go in as text; every link is made by lib/clean.js first; nothing here builds HTML.
// The list has five groups: Now, Today, Coming up (dated events), From the site (the briefs of the NK15068 site, each with its own date words) and Earlier.
import * as clean from '../lib/clean.js';
import { WORDS, NOTE_TEXT, groupItems, filterOf, displayTitle, scoreLine, scoreText, clock, dayClock, age, whenWords } from './model.js';

const NS = 'http://www.w3.org/2000/svg';
const DOT = ' ' + String.fromCharCode(0xb7) + ' ';   // (a middle dot between the parts of a line; made from its number so this file stays plain ASCII)
// icons are drawn on a 24 x 24 grid with a line, like the map's own; each is a few path strings (made one node at a time, never from markup)
const ICONS = {
  incident: ['M12 3s5 4.2 5 9a5 5 0 01-10 0c0-2 1-3.5 2-4.5 0 1.5.8 2.5 1.8 2.5C10.2 8.5 12 6 12 3z'],
  news: ['M5 5h11v14H7a2 2 0 01-2-2V5z', 'M16 9h3v8a2 2 0 01-2 2', 'M8 9h5M8 12h5M8 15h3'],
  sports: ['M12 4a8 8 0 100 16 8 8 0 000-16z', 'M12 4v16M4 12h16', 'M6.3 6.3c3 2.6 3 8.8 0 11.4M17.7 6.3c-3 2.6-3 8.8 0 11.4'],
  weather: ['M7 18a4 4 0 010-8 5.5 5.5 0 0110.6 1.2A3.4 3.4 0 0117 18H7z'],
  river: ['M3 8c2 0 2-2 4.5-2S10 8 12 8s2.5-2 4.5-2S19 8 21 8', 'M3 13c2 0 2-2 4.5-2S10 13 12 13s2.5-2 4.5-2S19 13 21 13', 'M3 18c2 0 2-2 4.5-2S10 18 12 18s2.5-2 4.5-2S19 18 21 18'],
  event: ['M5 6h14v13H5z', 'M5 10h14M9 4v4M15 4v4'],
  notice: ['M6 16v-5a6 6 0 0112 0v5l1.5 2h-15L6 16z', 'M10 20a2 2 0 004 0'],
  pet: ['M12 12.6c-2.5 0-4.8 2.2-4.8 4.5 0 1.5 1.1 2.4 2.6 2.4.8 0 1.3-.3 2.2-.3s1.4.3 2.2.3c1.5 0 2.6-.9 2.6-2.4 0-2.3-2.3-4.5-4.8-4.5z', 'M4.7 10.8a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0z', 'M8 6.8a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0z', 'M12.8 6.8a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0z', 'M16.1 10.8a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0z'],
  stack: ['M12 4l8 4-8 4-8-4 8-4z', 'M4 12l8 4 8-4', 'M4 16l8 4 8-4'],
  live: ['M12 9.6a2.4 2.4 0 100 4.8 2.4 2.4 0 000-4.8z', 'M7.2 7.2a6.8 6.8 0 000 9.6M16.8 7.2a6.8 6.8 0 010 9.6M4.4 4.4a10.8 10.8 0 000 15.2M19.6 4.4a10.8 10.8 0 010 15.2'],
  back: ['M15 5l-7 7 7 7'],
  out: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5H5V6h5']
};
export function icon(name, size = 20) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.9'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  for (const d of ICONS[name] || ICONS.live) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); }
  return s;
}
export const KIND_COLOR = { incident: '#ff4d3d', weather: '#6aa6ff', sports: '#3ecf6b', news: '#e6ebf5', river: '#2cc3c3', event: '#ffd24a', notice: '#b7a6ff', pet: '#ff8fb8' };
const kindOf = it => it.kind;
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
export const kindLabel = it => ({ incident: 'Fire and safety', news: 'News', sports: it.sport ? it.sport : 'Sports', weather: 'Weather alert', river: 'River reading', event: 'Event', notice: 'Notice', pet: (it.status ? cap(it.status) + ' ' + (it.animal === 'dog' || it.animal === 'cat' ? it.animal : 'pet') : 'Pet listing') }[it.kind] || 'Item');
const verifiedLabel = it => ({ official: 'Official source', confirmed: 'Confirmed', unverified: 'Not verified' }[it.verified] || '');
const stateLabel = it => ({ live: 'Live', final: 'Final', scheduled: 'Scheduled', ended: 'Last update' }[it.state] || '');
const FILTERS = [['all', 'All'], ['news', 'News'], ['event', 'Events'], ['incident', 'Fire and safety'], ['sports', 'Sports'], ['weather', 'Weather'], ['pet', 'Pets']];
const GROUPS = [['now', 'Now'], ['today', 'Today'], ['coming', 'Coming up'], ['site', 'From the site'], ['earlier', 'Earlier']];
const validEmail = s => typeof s === 'string' && s.length <= 120 && /^[^\s@<>"'()\\]+@[^\s@<>"'()\\]+\.[^\s@<>"'()\\]+$/.test(s);
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// d: { items(), feeds(), statements(), now(), tz, site, demo, onSelect(id | null), flyTo(item), getLiveButton() }
export function makeUi(ext, d) {
  const el = ext.el;
  let body = null, open = false, view = 'list', filter = 'all', openId = '', opener = null, lastRowId = '', refs = null, listSig = '', detailSig = '', spot = null;
  // other layers may add a section among the chips of the list (the record of the site: its police blotter, its crashes). A section is not a filter:
  // its chip hands the sheet over to the layer that added it, which shows its own list. At most four, each with a short name.
  const sections = [];
  const tz = () => d.tz || 'America/New_York';
  const now = () => d.now();
  const byId = id => d.items().find(x => x.id === id && x.visible);
  const link = (href, label, cls) => el('a', { class: cls || 'pulse-link', href, target: '_blank', rel: 'noopener noreferrer' }, label, el('span', { class: 'pulse-ext' }, icon('out', 14)));
  const demoChip = () => el('p', { class: 'pulse-demo-chip', role: 'note', text: WORDS.demoCard });
  // "2026-09-23" -> "September 23, 2026" (the site's own dates, in words)
  const dayWords = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); if (!m) return ''; return clean.when(Date.UTC(+m[1], +m[2] - 1, +m[3], 12), 'UTC', { month: 'long', day: 'numeric', year: 'numeric' }); };

  // ---- the lines about the feeds, and what each is allowed to say about itself
  function feedLines() {
    const feeds = d.feeds(), t = tz(), lines = [];
    const f = id => feeds.find(x => x.name === id) || { enabled: false, health: 'off', lastRead: null, info: {}, count: 0 };
    const net = (label, x) => {
      if (!x.enabled) return { state: 'off', text: label + ': not connected' };
      if (x.health === 'ok') return { state: 'ok', text: label + ': connected, read ' + clock(x.lastRead, t) };
      if (x.health === 'error') return { state: 'bad', text: label + ': could not be read just now' + (x.lastRead ? ' (last read ' + clock(x.lastRead, t) + ')' : '') };
      return { state: 'wait', text: label + ': connecting' };
    };
    lines.push(net('National Weather Service', f('nws')), net('USGS river gauge', f('usgs')));
    // (what a person entered: the events file, the published sheet and the owner's Desk are one line; the Desk gets a line of its own only when it does not answer)
    const dk = f('desk'), hand = [f('json'), f('sheet'), dk].filter(x => x.enabled && x.health === 'ok');
    const count = d.items().filter(x => x.visible && (x.feed === 'json' || x.feed === 'sheet' || x.feed === 'desk')).length;   // (only what the public can see: a held item is not counted)
    // (a file that holds nothing is NOT shown as a green "0 on file": that reads as "no incidents". Nothing entered says so, grey, and says it is not a safety check.)
    lines.push(hand.length && count > 0 ? { state: 'ok', text: 'Added by hand (stories, scores, incidents): ' + count + ' on file, read ' + clock(Math.max(...hand.map(x => x.lastRead)), t) }
      : hand.length ? { state: 'off', text: 'Added by hand (stories, scores, incidents): nothing entered. This is not a safety check. In an emergency call 911.' }
        : { state: 'off', text: 'Added by hand (stories, scores, incidents): not connected' });
    if (dk.enabled && dk.health === 'error') lines.push({ state: 'bad', text: 'NK15068 Desk: could not be read just now' + (dk.lastRead ? ' (last read ' + clock(dk.lastRead, t) + '); what it gave then is still shown' : '') });
    // the site's own news briefs and calendar: the saved board (the importer's file), read when the page opened and again now and then
    const s = f('site'), sl = 'NK15068 news and calendar';
    if (!s.enabled) lines.push({ state: 'off', text: sl + ': not connected' });
    else if (s.health === 'ok') {
      const i = s.info || {}, saved = i.imported ? clean.when(clean.time(i.imported), t, { month: 'short', day: 'numeric' }) : '';
      lines.push({ state: 'ok', text: sl + ': ' + plural(s.count, 'item', 'items') + ' on file, read ' + clock(s.lastRead, t) + (saved ? ', saved board of ' + saved : '') });
    }
    else if (s.health === 'error') lines.push({ state: 'bad', text: sl + ': not reachable' + (s.lastRead ? ' (last read ' + clock(s.lastRead, t) + ')' : '') });
    else lines.push({ state: 'wait', text: sl + ': connecting' });
    // the lost-and-found pets board (the GitHub list is a fallback that is off unless the owner turns it on; with no board address and the list off there is nothing to read)
    const p = f('pets'), pl = 'NK15068 lost and found board', fb = ' GitHub fallback is ' + (p.api ? 'on' : 'off') + '.';
    if (!p.enabled) lines.push({ state: 'off', text: pl + ': not connected' + (p.configured ? ' yet (no board address is set).' + fb : '') });
    else if (p.health === 'ok') lines.push({ state: 'ok', text: pl + ': ' + plural(p.count, 'listing', 'listings') + ', read ' + clock(p.lastRead, t) + '.' + fb });
    else if (p.health === 'error') lines.push({ state: 'bad', text: pl + ': not reachable.' + fb });
    else lines.push({ state: 'wait', text: pl + ': connecting' });
    return lines;
  }
  // what the sheet says about the age of the site's board (read from the feed's own information, never made up)
  function siteNote() {
    const s = d.feeds().find(x => x.name === 'site'), i = (s && s.info) || {}, bits = [];
    if (i.siteUpdated) bits.push('the news pages say updated ' + dayWords(i.siteUpdated));
    if (i.calendarAsOf) bits.push('the calendar says as of ' + dayWords(i.calendarAsOf));
    if (!bits.length && i.contentAsOf) bits.push('the site\'s content is as of ' + dayWords(i.contentAsOf));
    return 'Briefs and calendar entries as the NK15068 site gives them' + (bits.length ? ' (' + bits.join(', ') + ')' : '') + '. Each shows the date the site gives it. ' + 'They are not live news.';
  }
  const groupNote = key => (key === 'site' ? siteNote() : key === 'coming' ? 'Dated events, up to 120 days ahead. A date marked expected follows a usual schedule: check with the organizer before you go.' : '');

  // ---- the list
  // one line under a title: what it is, when (the site's own words where it gave some), where
  function metaOf(it) {
    const t = tz(), n = now();
    const place = it.outside ? (it.town ? it.town + DOT : '') + WORDS.outside : it.placed ? it.where : (it.kind === 'weather' ? '' : (it.placeNote ? 'location not placed' : ''));
    return [kindLabel(it), it.kind === 'sports' && stateLabel(it) ? stateLabel(it) : '', whenWords(it, n, t), place].filter(Boolean).join(DOT);
  }
  function row(it) {
    const left = el('span', { class: 'hub-row-dot pulse-kind pulse-kind-' + it.kind }, icon(kindOf(it), 18));
    const sc = it.kind === 'sports' ? scoreText(it) : '';
    const meta = metaOf(it);
    const text = el('span', { class: 'hub-row-text' }, el('b', { text: displayTitle(it) }), el('small', { text: meta, 'data-age': it.id }), it.demo ? el('small', { class: 'pulse-demo-tag', text: 'DEMO' }) : null);
    const b = el('button', { class: 'hub-row pulse-row', type: 'button', 'data-id': it.id, 'aria-label': (it.demo ? 'DEMO: ' : '') + displayTitle(it) + ', ' + meta }, left, text, sc ? el('span', { class: 'pulse-rowscore', text: sc }) : null);
    b.addEventListener('click', () => openItem(it.id, { fly: true }));
    return b;
  }
  function resultsNodes() {
    const items = d.items().filter(x => x.visible && (filter === 'all' || filterOf(x) === filter) && (!spot || spot.ids.has(x.id)));
    const g = groupItems(items), out = [], st = d.statements();
    for (const [key, label] of GROUPS) {
      if (!g[key].length) continue;
      out.push(el('h3', { class: 'pulse-group', text: label }));
      const note = groupNote(key); if (note) out.push(el('p', { class: 'pulse-groupnote', text: note }));
      out.push(...g[key].map(row));
    }
    const weatherStatement = !spot && (filter === 'all' || filter === 'weather') && st.weather ? el('p', { class: 'pulse-status-line', text: st.weather }) : null;
    if (!items.length) {
      const empty = [];
      if (filter === 'incident') empty.push(el('p', { class: 'pulse-empty', text: WORDS.noIncidentFeed }), el('p', { class: 'pulse-fine', text: 'Incidents are added by hand, only after an official source confirms them, and they show as an area, never a point. This list can be late or incomplete.' }));
      else if (filter === 'news') empty.push(el('p', { class: 'pulse-empty', text: 'No stories have been added yet.' }), el('p', { class: 'pulse-fine', text: 'Stories are added by hand: a headline, the name of the publisher and a link. We do not copy articles or pictures, and we do not read news sites automatically.' }));
      else if (filter === 'event') empty.push(el('p', { class: 'pulse-empty', text: 'No events have been added yet.' }), el('p', { class: 'pulse-fine', text: 'Events come from the NK15068 calendar and from rows added by hand. An event shows up to 120 days before it starts.' }));
      else if (filter === 'sports') empty.push(el('p', { class: 'pulse-empty', text: 'No scores have been added yet.' }), el('p', { class: 'pulse-fine', text: 'Scores are added by hand and are unofficial.' }));
      else if (filter === 'weather') { if (!weatherStatement) empty.push(el('p', { class: 'pulse-empty', text: 'The weather feed is not connected yet.' })); }
      else if (filter === 'pet') {
        const p = d.feeds().find(x => x.name === 'pets');
        empty.push(el('p', { class: 'pulse-empty', text: p && p.enabled && p.health === 'ok' ? 'The NK15068 pets board gave no listings when it was read at ' + clock(p.lastRead, tz()) + '.' : 'The pets board is not connected yet.' }),
          el('p', { class: 'pulse-fine', text: 'Listings are posted by neighbours on the site\'s own lost and found board and are not verified. This map reads that board; it may be late or incomplete.' }));
      }
      else if (spot) empty.push(el('p', { class: 'pulse-empty', text: 'Nothing at this spot is in the list right now.' }));
      else {
        empty.push(el('p', { class: 'pulse-empty', text: 'No items have been added yet.' }));
        if (!d.feeds().some(x => x.network && x.enabled && x.health === 'ok')) empty.push(el('p', { class: 'pulse-fine', text: WORDS.noFeeds }));
        empty.push(el('p', { class: 'pulse-empty', text: WORDS.noIncidentFeed }));
      }
      out.push(...empty);
    }
    if (weatherStatement) out.unshift(weatherStatement);
    return out;
  }
  const sigOf = () => filter + '|' + (spot ? spot.label : '') + '|' + d.items().filter(x => x.visible).map(x => [x.id, x.group, x.title, x.state, x.home_score, x.away_score, x.where, x.outside ? 1 : 0, x.time_label].join('~')).join('|') + '|' + (d.statements().weather || '') + '|' + d.feeds().map(x => x.health + x.lastRead + x.count).join(',');
  function buildList() {
    refs = { feeds: el('ul', { class: 'pulse-feeds' }), note: el('p', { class: 'pulse-note' }), chips: new Map(), results: el('div', { class: 'pulse-results' }) };
    const chips = el('div', { class: 'pulse-filters', role: 'group', 'aria-label': 'Show' });
    for (const [key, label] of FILTERS) {
      const c = el('button', { class: 'pulse-f', type: 'button', text: label, 'aria-pressed': key === filter ? 'true' : 'false', 'data-filter': key });
      c.addEventListener('click', () => { filter = key; paintChips(); paintResults(true); });
      refs.chips.set(key, c); chips.append(c);
    }
    for (const s of sections) chips.append(sectionChip(s));
    refs.chipsRow = chips;
    paintFeeds(); paintNote(); paintResults(true);
    let spotBar = null;
    if (spot) {
      const clear = el('button', { class: 'pulse-spot-clear', type: 'button', text: 'Show everything' });
      clear.addEventListener('click', () => { spot = null; showList(); });
      spotBar = el('div', { class: 'pulse-spot', role: 'note' }, el('span', { class: 'pulse-spot-text', text: 'Showing ' + spot.label }), clear);
    }
    // the list of one spot (a tap on a marker with a count) shows its bar and its items first: the feed lines and the chips are for the whole list ("Show everything" brings them back)
    return [
      el('p', { class: 'hub-eyebrow' }, 'Live ', el('span', { class: 'pulse-pre', text: d.preview || 'Pre-alpha' })),
      el('h2', { class: 'hub-card-title', id: 'pulse-title', text: 'Live in New Kensington', 'data-autofocus': '' }),
      d.demo ? el('p', { class: 'pulse-demo-chip', role: 'note', text: WORDS.demoBanner }) : null,
      spot ? null : refs.note,
      spot ? null : refs.feeds, spotBar, spot ? null : chips, refs.results,
      el('p', { class: 'pulse-911', text: WORDS.e911 })
    ].filter(Boolean);
  }
  // The sentence under the title says what is live RIGHT NOW. It follows the feed lines below it, so a feed that is off or failing is never called live
  // (when both are connected it is exactly WORDS.pre). It is painted again whenever the feed lines are.
  function preText() {
    const feeds = d.feeds();
    const st = id => { const x = feeds.find(y => y.name === id); return !x || !x.enabled ? 'off' : x.health === 'ok' ? 'live' : x.health === 'error' ? 'down' : 'wait'; };
    const w = st('nws'), r = st('usgs');
    if (w === 'live' && r === 'live') return WORDS.pre;
    const word = { live: 'live', off: 'not connected yet', down: 'not answering just now', wait: 'connecting' };
    return 'Pre-alpha. ' + (w === r ? 'Weather and the river are ' + word[w] : 'Weather is ' + word[w] + ' and the river is ' + word[r]) + '; news, scores and incidents are added by hand and checked before they show.';
  }
  function paintNote() { if (refs && refs.note) refs.note.textContent = preText(); }
  function paintFeeds() { refs.feeds.replaceChildren(...feedLines().map(l => el('li', { class: 'pulse-feed pulse-feed-' + l.state }, el('i', { class: 'pulse-fdot', 'aria-hidden': 'true' }), el('span', { text: l.text })))); }
  function paintChips() { for (const [k, c] of refs.chips) c.setAttribute('aria-pressed', k === filter ? 'true' : 'false'); }
  function paintResults(force) {
    const sig = sigOf();
    // the same rows as before: only the ages ("3 min ago") are brought up to date, in place, so a list the visitor is scrolling does not jump
    if (!force && sig === listSig) { for (const e of refs.results.querySelectorAll('[data-age]')) { const it = byId(e.getAttribute('data-age')); if (it) e.textContent = metaOf(it); } return; }
    listSig = sig; refs.results.replaceChildren(...resultsNodes());
  }

  // ---- one card for each kind
  const fact = (k, v) => (v ? [el('dt', { text: k }), el('dd', { text: v })] : []);
  function correction(it) {
    // a mail link when the site has a contact address, else the site's own public correction form (clean.reportHref); neither: plain words
    const href = clean.reportHref(d.site, 'Correction: ' + it.id, 'Item: ' + displayTitle(it) + ' (' + it.id + ')\n\nWhat is wrong:\n');
    if (href) return el('p', { class: 'pulse-fine' }, el('a', Object.assign({ class: 'pulse-link', href, text: 'Report a mistake in this item' }, href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})));
    return el('p', { class: 'pulse-fine', text: 'Wrong or out of date? The contact address for corrections is not set up yet.' });
  }
  function sourceLine(it) {
    const t = tz();
    const bits = [it.source ? 'Source: ' + it.source : '', 'time: ' + dayClock(it.time, t)].filter(Boolean);
    const url = it.source_url;
    return [el('p', { class: 'pulse-source', text: bits.join(', ') }), url ? el('p', { class: 'pulse-fine' }, link(url, 'Open ' + (clean.host(url) || 'the source'))) : null];
  }
  // the link to the item on the NK15068 site itself ("On nk15068.com")
  const siteLink = it => (it.site_url ? el('p', { class: 'pulse-fine' }, link(it.site_url, 'On ' + (clean.host(it.site_url) || 'the site'))) : null);
  function detailNodes(it) {
    const t = tz(), n = now(), out = [], fromSite = it.feed === 'site' || it.feed === 'pets';
    // (a card of the saved site board says no "Confirmed": the board only means the site publishes it, and an "expected" date is not confirmed)
    const head = [el('p', { class: 'hub-eyebrow' }, kindLabel(it), it.verified && it.kind !== 'sports' && it.kind !== 'news' && it.feed !== 'site' ? DOT + verifiedLabel(it) : '', it.demo ? el('span', { class: 'pulse-demo-tag pulse-demo-inline', text: 'DEMO' }) : null)];
    // where it is, in words: an incident always says "near ..." and the size of its area; a story says the area it is about; a score has its venue in the facts, so the words are left out when they are only "in New Kensington";
    // an item the 3D map does not cover says so plainly (and has no pin)
    const generic = !it.where || it.where === 'in New Kensington';
    const siteWhere = () => (it.place_via === 'town' ? 'About ' + (it.town || 'the town') + ' (no street or place was named)' : (it.where + (it.town && it.where.indexOf(it.town) < 0 ? ', ' + it.town : '')));
    const place = it.outside ? el('p', { class: 'pulse-where pulse-muted', text: (it.town ? it.town + '. ' : '') + WORDS.outside + '.' })
      : it.placed ? (it.kind === 'incident' ? el('p', { class: 'pulse-where', text: (it.where || 'in New Kensington') + ' ' + DOT.trim() + ' an area about ' + Math.round(it.ring * 2) + ' m across' })
        : fromSite && it.kind !== 'pet' ? el('p', { class: 'pulse-where', text: siteWhere() }) : (generic ? null : el('p', { class: 'pulse-where', text: (it.kind === 'news' ? 'About the area ' : '') + it.where + (fromSite && it.town && it.where.indexOf(it.town) < 0 ? ', ' + it.town : '') })))
      : (it.kind === 'weather' || it.kind === 'river' ? null : el('p', { class: 'pulse-where pulse-muted', text: 'Location not placed' + (it.placeNote ? ' (' + it.placeNote.replace(/^location not placed \(|\)$/g, '') + ')' : '') }));
    switch (it.kind) {
      case 'incident': {
        // the status word is the owner's ("live", "update"): it is said only while the item is still current. After that the card says it is an earlier report that was not updated, or "resolved".
        const sw = it.status ? ({ live: 'live', update: 'update', resolved: 'resolved', final: 'final', scheduled: 'scheduled' }[it.status] || '') : '';
        const words = it.status === 'resolved' || it.status === 'final' ? sw : it.phase === 'active' ? sw : 'an earlier report, not updated';
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }), it.demo ? demoChip() : null, place,
          el('p', { class: 'pulse-source' }, 'Reported ' + clock(it.time, t) + ' (', el('span', { 'data-live-age': '' }, age(it.time, n, t)), ')' + (words ? ', ' + words : '')),
          it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null, ...sourceLine(it),
          el('p', { class: 'pulse-911', text: WORDS.e911 }), el('p', { class: 'pulse-fine', text: WORDS.area }), it.placed ? el('p', { class: 'pulse-fine', text: WORDS.areaNames }) : null, correction(it));
        break;
      }
      case 'sports': {
        const live = it.state === 'live', has = isFinite(it.home_score) && isFinite(it.away_score);
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.home && it.away ? it.away + ' at ' + it.home : it.title }), it.demo ? demoChip() : null,
          el('p', { class: 'pulse-state' + (live ? ' pulse-state-live' : ''), text: [stateLabel(it), it.period].filter(Boolean).join(DOT) }),
          has ? el('div', { class: 'pulse-score', role: 'group', 'aria-label': scoreLine(it) }, el('div', {}, el('span', { class: 'pulse-team', text: it.home }), el('b', { class: 'pulse-pts', text: String(it.home_score) })), el('div', {}, el('span', { class: 'pulse-team', text: it.away }), el('b', { class: 'pulse-pts', text: String(it.away_score) }))) : el('p', { class: 'pulse-muted', text: 'No score has been entered yet.' }),
          el('dl', { class: 'pulse-facts' }, ...fact('Where', it.venue), ...fact('Time', dayClock(it.time, t)), ...fact('Source', it.source)), place,
          it.source_url ? el('p', { class: 'pulse-fine' }, link(it.source_url, 'Open ' + (clean.host(it.source_url) || 'the source'))) : null,
          el('p', { class: 'pulse-fine pulse-strong', text: WORDS.unofficial }), correction(it));
        break;
      }
      case 'news':
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }), it.demo ? demoChip() : null,
          el('p', { class: 'pulse-source', text: it.source + ', ' + whenWords(it, n, t) }), place,
          it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null,
          it.source_url ? el('p', {}, link(it.source_url, 'Read at ' + (clean.host(it.source_url) || it.source), 'nks-btn pulse-readbtn')) : el('p', { class: 'pulse-muted', text: 'No link was given for this story.' }),
          siteLink(it),
          el('p', { class: 'pulse-fine', text: 'A headline, a short summary and a link. The story belongs to ' + it.source + '.' }), it.feed === 'site' ? el('p', { class: 'pulse-fine', text: WORDS.site }) : null, correction(it));
        break;
      case 'event':
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }), it.demo ? demoChip() : null,
          el('p', { class: 'pulse-when', text: whenWords(it, n, t) }), NOTE_TEXT[it.precision_note] ? el('p', { class: 'pulse-fine', text: NOTE_TEXT[it.precision_note] }) : null, place,
          it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null,
          it.source ? el('p', { class: 'pulse-source', text: 'Source: ' + it.source }) : null,
          it.source_url ? el('p', {}, link(it.source_url, 'Read at ' + (clean.host(it.source_url) || it.source || 'the source'), 'nks-btn pulse-readbtn')) : null,
          siteLink(it), it.feed === 'site' ? el('p', { class: 'pulse-fine', text: WORDS.site }) : null, correction(it));
        break;
      case 'pet':
        // a neighbour's listing: a pin on a block, never a ring, never a 911 line. Its words were built from a fixed vocabulary; nothing typed by the poster is shown.
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }),
          el('p', { class: 'pulse-source', text: 'Posted ' + age(it.time, n, t) + (it.town ? DOT + it.town : '') }),
          it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null, place,
          it.place_note ? el('p', { class: 'pulse-fine', text: it.place_note }) : null,
          el('p', { class: 'pulse-fine pulse-strong', text: WORDS.petPosted }),
          it.stale ? el('p', { class: 'pulse-fine', text: 'This listing comes from an older saved copy of the board' + (it.as_of ? ' (' + it.as_of + ')' : '') + '. It may have been closed since.' }) : null,
          it.source_url ? el('p', {}, link(it.source_url, 'Open the listing on ' + (clean.host(it.source_url) || 'the site'), 'nks-btn pulse-readbtn')) : el('p', { class: 'pulse-muted', text: 'The link to the listing is not available.' }),
          el('p', { class: 'pulse-fine', text: WORDS.petListing }), correction(it));
        break;
      case 'weather': {
        const x = it.extra || {};
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }), it.demo ? demoChip() : null,
          it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null,
          el('dl', { class: 'pulse-facts' }, ...fact('Severity', x.severity), ...fact('Certainty', x.certainty), ...fact('Urgency', x.urgency), ...fact('In effect', dayClock(it.time, t) + (isFinite(it.until) ? ' until ' + dayClock(it.until, t) : '')), ...fact('Area', x.areaDesc && x.areaDesc.length > 110 ? x.areaDesc.slice(0, 107) + '...' : x.areaDesc), ...fact('Issued by', x.sender)),
          el('p', { class: 'pulse-source', text: 'Source: ' + it.source + (x.readAt ? ', read ' + clock(x.readAt, t) : ', ' + dayClock(it.time, t)) }),
          it.source_url ? el('p', {}, link(it.source_url, it.feed === 'nws' ? 'National Weather Service forecast for New Kensington' : 'Open ' + (clean.host(it.source_url) || 'the source'), 'nks-btn pulse-readbtn')) : null,
          el('p', { class: 'pulse-fine', text: 'An alert covers an area, so it has no pin. For an emergency call 911.' }), correction(it));
        break;
      }
      case 'river': {
        const x = it.extra || {};
        const chg = isFinite(x.changePct) ? (x.changePct >= 0 ? 'up ' : 'down ') + Math.abs(x.changePct).toFixed(1) + '% in flow' : (isFinite(x.changeFt) ? (x.changeFt >= 0 ? 'up ' : 'down ') + Math.abs(x.changeFt).toFixed(1) + ' ft' : '');
        out.push(...head, el('h2', { class: 'hub-card-title', text: x.siteName || it.title }), it.demo ? demoChip() : null,
          el('div', { class: 'pulse-score pulse-river', role: 'group', 'aria-label': 'River reading' },
            x.flowCfs != null ? el('div', {}, el('span', { class: 'pulse-team', text: 'Flow' }), el('b', { class: 'pulse-pts', text: Math.round(x.flowCfs).toLocaleString('en-US') + ' cfs' })) : null,
            x.gageFt != null ? el('div', {}, el('span', { class: 'pulse-team', text: 'Gage height' }), el('b', { class: 'pulse-pts', text: x.gageFt.toFixed(1) + ' ft' })) : null),
          x.trend ? el('p', { class: 'pulse-state', text: x.trend.charAt(0).toUpperCase() + x.trend.slice(1) + (chg ? ': ' + chg : '') + (isFinite(x.since) ? ' since ' + clock(x.since, t) : '') }) : null,
          el('p', { class: 'pulse-source', text: 'Reading taken ' + clock(Math.max(x.flowAt || 0, x.gageAt || 0, it.time), t) + (x.readAt ? ', read ' + clock(x.readAt, t) : '') + '. Source: ' + it.source }),
          it.source_url ? el('p', {}, link(it.source_url, it.feed === 'usgs' ? 'USGS page for this gauge' : 'Open ' + (clean.host(it.source_url) || 'the source'), 'nks-btn pulse-readbtn')) : null,
          x.outsideMap ? el('p', { class: 'pulse-fine', text: 'The gauge is about ' + (x.distKm != null ? Math.round(x.distKm) + ' km' : 'a few km') + ' from the middle of this map and outside it, so it has no pin.' }) : place,
          el('p', { class: 'pulse-fine', text: 'Provisional data. Not a flood warning: for those, see the National Weather Service.' }), correction(it));
        break;
      }
      default:
        out.push(...head, el('h2', { class: 'hub-card-title', text: it.title }), it.demo ? demoChip() : null, place, it.summary ? el('p', { class: 'pulse-summary', text: it.summary }) : null, ...sourceLine(it), correction(it));
    }
    return out.filter(Boolean);
  }
  const itemSig = it => [it.id, it.title, it.summary, it.state, it.home_score, it.away_score, it.period, it.where, it.phase, it.until, it.outside ? 1 : 0, it.time_label].join('~');
  function buildDetail(it) {
    const back = el('button', { class: 'pulse-back', type: 'button' }, icon('back', 18), el('span', { text: spot ? 'Back to ' + spot.label : 'All live items' }));
    back.addEventListener('click', () => showList(openId));   // (the focus goes to the row of the item that was open, so a keyboard visitor is where they were)
    return [back, ...detailNodes(it), it.kind === 'incident' || it.kind === 'weather' || it.kind === 'pet' ? null : el('p', { class: 'pulse-911 pulse-911-small', text: WORDS.e911 })].filter(Boolean);
  }

  // ---- opening, switching, closing
  function ensureOpen() {
    if (open && body && body.isConnected && ext.sheetOpen()) return false;
    const a = document.activeElement; opener = a && a !== document.body ? a : d.getLiveButton();
    body = el('div', { class: 'pulse-sheet' });
    open = true; return true;
  }
  function mount(nodes, focusSel) {
    const fresh = !body.isConnected || !ext.sheetOpen();
    body.replaceChildren(...nodes);
    if (fresh) {
      ext.openSheet(body, { label: 'Live in New Kensington', onClose: closed });
      // while this sheet is open the panel itself does not scroll, this body does: so the map's close button (a round button in the panel's corner) stays in view
      const sh = body.closest('.hub-sheet'); if (sh) sh.classList.add('pulse-open');
      const lb = d.getLiveButton(); if (lb) lb.setAttribute('aria-expanded', 'true');
    } else {
      body.scrollTop = 0;
      const f = focusSel ? body.querySelector(focusSel) : null, h = f || body.querySelector('h2');
      if (h) { if (!h.hasAttribute('tabindex') && h.tagName !== 'BUTTON') h.tabIndex = -1; try { h.focus({ preventScroll: false }); } catch (e) { /* the focus stays where it was */ } }
    }
    // a card (or the list of one spot) is about a place on the map: on a phone its sheet is kept lower, so the place stays in view above it (the sheet's body scrolls)
    const sheetEl = body.closest('.hub-sheet'); if (sheetEl) sheetEl.classList.toggle('pulse-short', view === 'detail' || !!spot);
  }
  function showList(focusId) {
    view = 'list'; openId = ''; d.onSelect(spot ? spot.id : null);
    ensureOpen(); mount(buildList(), focusId ? '[data-id="' + CSS.escape(focusId) + '"]' : null);
    ext.hash.set('live', '1');
  }
  function openItem(id, o = {}) {
    const it = byId(id); if (!it) return false;
    if (view === 'list' && body && body.isConnected) lastRowId = id;
    view = 'detail'; openId = id; detailSig = itemSig(it);
    ensureOpen(); mount(buildDetail(it)); d.onSelect(id); ext.hash.set('live', id);
    if (o.fly !== false && it.placed && it.kind !== 'weather') d.flyTo(it);
    return true;
  }
  // a tap on a marker that stands for several items: the list, showing only what is at that spot (a chip says so and takes the filter off)
  function openSpot(c) {
    const ids = new Set((c.items || []).map(i => i.id));
    spot = { id: c.id, ids, label: c.label || (ids.size + ' items at this spot') };
    showList();
    if (c.items && c.items[0] && isFinite(c.px) && isFinite(c.py)) d.flyTo({ kind: c.items[0].kind, px: c.px, py: c.py });
    return true;
  }
  function closed() {
    const wasOpen = open; open = false; body = null; refs = null; listSig = ''; spot = null; d.onSelect(null);
    const sh = document.querySelector('.hub-sheet.pulse-open'); if (sh) sh.classList.remove('pulse-open');
    ext.hash.set('live', null);
    const lb = d.getLiveButton(); if (lb) lb.setAttribute('aria-expanded', 'false');
    if (!wasOpen) return;
    const back = opener && opener.isConnected && opener.getClientRects().length > 0 ? opener : lb;   // (a pin that has gone, or is not drawn now, cannot take the focus)
    // the map's own Escape handling moves the focus to the picture right after the sheet closes: this runs after that, so the button that opened the sheet gets the focus back
    Promise.resolve().then(() => { if (!ext.sheetOpen() && back && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } });
  }
  function openList(o = {}) { if (open && body && body.isConnected && ext.sheetOpen() && view === 'list' && !o.force) return; showList(o.focusId); }
  function toggle() { if (open && ext.sheetOpen()) { ext.closeSheet(); } else showList(); }
  function refresh() {
    if (!open || !body || !body.isConnected || !ext.sheetOpen()) return;
    if (view === 'list' && refs) { paintFeeds(); paintNote(); paintResults(false); return; }
    if (view === 'detail') {
      const it = byId(openId); if (!it) { showList(); return; }
      if (itemSig(it) !== detailSig) { detailSig = itemSig(it); const keep = document.activeElement; const had = body.contains(keep); body.replaceChildren(...buildDetail(it)); if (had) { const h = body.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } } }
      else for (const s of body.querySelectorAll('[data-live-age]')) s.textContent = age(it.time, now(), tz());   // (an open card keeps its "(20 min ago)" up to date in place, without a rebuild that would move the scroll or the focus)
    }
  }
  function close() { if (ext.sheetOpen() && open) ext.closeSheet(); }
  function addSection(s) {
    const key = s && typeof s.key === 'string' && /^[a-z]{2,16}$/.test(s.key) ? s.key : '', label = clean.text(s && s.label, 28);
    if (!key || !label || typeof s.open !== 'function' || sections.length >= 4 || sections.some(x => x.key === key)) return false;
    sections.push({ key, label, open: s.open });
    // (the list is up already: the new chip joins the row that is there. The list is not built again, so a visitor who is reading or tabbing through it is not thrown back to the top.)
    if (open && view === 'list' && refs && refs.chipsRow && refs.chipsRow.isConnected) refs.chipsRow.append(sectionChip(sections[sections.length - 1]));
    return true;
  }
  function sectionChip(s) {
    const c = el('button', { class: 'pulse-f pulse-f-section', type: 'button', text: s.label, 'data-section': s.key });
    c.addEventListener('click', () => { try { s.open(); } catch (e) { console.warn('[pulse] a section did not open', e); } });
    return c;
  }
  return { addSection, sections: () => sections.map(s => ({ key: s.key, label: s.label })), openList, openItem, openSpot, toggle, refresh, close, isOpen: () => open && !!body && body.isConnected && ext.sheetOpen(), state: () => ({ open: open && ext.sheetOpen(), view, filter, openId, spot: spot ? spot.label : '', spotIds: spot ? [...spot.ids] : [] }), setFilter: k => { if (refs && FILTERS.some(f => f[0] === k)) { filter = k; paintChips(); paintResults(true); } else filter = k; } };
}
