// NK15068 Valley sports (the "sports" layer): every Valley Vikings team of the New Kensington-Arnold School District for the school year, with its games,
// scores, record and playoff results, on a pin over Valley Jr./Sr. High School; the middle school teams on a pin over Valley Middle School; and the news
// headlines about Valley teams on a second pin over the high school (each headline links out to the news site; no story text is kept here).
// The data is one file next to this one, valley-sports-2026-27.json, made by tools/valley_sports.py (MaxPreps, the district's Arbiter schedule, TribLive).
// Every score carries the link of the page it came from. A game without a reported score says so; this layer never works one out.
// Team-level only: no player names, photos or rosters (the students are minors); a headline is shown as the news site wrote it.
import * as clean from '../lib/clean.js';
import { toLocal } from '../geo.js';

export const LIMITS = { bytes: 1500000, teams: 80, games: 70, articles: 120, notes: 12 };
// links may go to these sites only (the sources of the file); anything else is shown as plain text
const HOSTS = ['maxpreps.com', 'arbiterlive.com', 'triblive.com', 'butlereagle.com', 'cranberryeagle.com', 'post-gazette.com', 'nkasdathletics.com', 'nkasd.com', 'wpial.org', 'piaa.org'];
const SEASONS = ['Fall', 'Winter', 'Spring'];
const KINDS = ['regular', 'playoff', 'tournament', 'scrimmage'];
const STATUSES = ['final', 'scheduled', 'no result reported', 'canceled', 'postponed'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function link(v) {
  const u = clean.url(v, { max: 320 }); if (!u) return '';
  const h = clean.host(u);
  return HOSTS.some(x => h === x || h.endsWith('.' + x)) ? u : '';
}
const int = (v, hi) => (typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= hi ? v : null);
const rec = v => (typeof v === 'string' && /^\d{1,3}-\d{1,3}(-\d{1,3})?$/.test(v) ? v : '');
const srcList = a => (Array.isArray(a) ? a : []).slice(0, 6).map(s => ({ name: clean.text(s && s.name, 80), url: link(s && s.url) })).filter(s => s.name);

function game(g) {
  if (!g || !DAY.test(String(g.date))) return null;
  const result = ['W', 'L', 'T'].includes(g.result) ? g.result : '';
  const sv = g.score && typeof g.score === 'object' ? int(g.score.valley, 300) : null, so = g.score && typeof g.score === 'object' ? int(g.score.opponent, 300) : null;
  let status = STATUSES.includes(g.status) ? g.status : 'scheduled';
  const hasSplits = Array.isArray(g.splits) && g.splits.length > 0;
  if (result && status !== 'final') status = 'final';
  if (!result && !hasSplits && status === 'final') status = 'no result reported';
  return {
    date: g.date, time: /^\d\d:\d\d$/.test(String(g.time)) ? g.time : '', opponent: clean.text(g.opponent, 60) || 'TBA', home: g.home === true ? true : g.home === false ? false : null,
    venue: clean.text(g.venue, 80), kind: KINDS.includes(g.kind) ? g.kind : 'regular', result, score: result && sv !== null && so !== null ? { valley: sv, opponent: so } : null,
    status, url: link(g.url), source: clean.text(g.source, 40), confirmedBy: srcList(g.confirmedBy), note: clean.text(g.note, 120), check: clean.text(g.check, 160),
    splits: (Array.isArray(g.splits) ? g.splits : []).slice(0, 2).map(x => ({ label: clean.text(x && x.label, 10), result: ['W', 'L', 'T'].includes(x && x.result) ? x.result : '', valley: int(x && x.valley, 999), opponent: int(x && x.opponent, 999) })).filter(x => x.label && x.result && x.valley !== null && x.opponent !== null)
  };
}

// the file, read strictly: what does not fit is dropped, never guessed
export function parseSports(text) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) throw new Error('the file is too large');
  const j = JSON.parse(text);
  if (!j || j.schema !== 1 || !Array.isArray(j.teams)) throw new Error('not a sports file');
  const place = p => {
    if (!p || typeof p !== 'object') return null;
    const lon = clean.num(p.lon, -80.5, -79), lat = clean.num(p.lat, 40, 41);
    return isFinite(lon) && isFinite(lat) ? { name: clean.text(p.name, 60), address: clean.text(p.address, 80), lon, lat } : null;
  };
  const places = { high: place(j.places && j.places.high), middle: place(j.places && j.places.middle) };
  const teams = [];
  for (const t of j.teams.slice(0, LIMITS.teams)) {
    if (!t || !/^[a-z0-9-]{3,60}$/.test(String(t.id))) continue;
    const games = (Array.isArray(t.games) ? t.games : []).slice(0, LIMITS.games).map(game).filter(Boolean).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
    const r = t.record || {};
    teams.push({
      id: t.id, school: t.school === 'middle' ? 'middle' : 'high', sport: clean.text(t.sport, 30), gender: clean.text(t.gender, 10), level: clean.text(t.level, 24),
      season: SEASONS.includes(t.season) ? t.season : 'Fall',
      record: { overall: rec(r.overall), fromGames: rec(r.fromGames), conference: rec(r.conference), standing: /^\d{1,2}(st|nd|rd|th)$/.test(String(r.standing)) ? r.standing : '', league: clean.text(r.league, 30) },
      source: { name: clean.text(t.source && t.source.name, 60), url: link(t.source && t.source.url), updated: clean.text(t.source && t.source.updated, 40) },
      also: srcList(t.also),
      games,
      playoffs: (Array.isArray(t.playoffs) ? t.playoffs : []).slice(0, 6).map(p => ({ event: clean.text(p && p.event, 80), date: DAY.test(String(p && p.date)) ? p.date : '', summary: clean.text(p && p.summary, 240), sources: srcList(p && p.sources), unconfirmed: clean.text(p && p.unconfirmed, 160) })).filter(p => p.summary || p.event),
      notes: (Array.isArray(t.notes) ? t.notes : []).slice(0, LIMITS.notes).map(n => clean.text(n, 240)).filter(Boolean)
    });
  }
  const articles = (Array.isArray(j.articles) ? j.articles : []).slice(0, LIMITS.articles).map(a => ({
    date: DAY.test(String(a && a.date)) ? a.date : '', headline: clean.text(a && a.headline, 200), outlet: clean.text(a && a.outlet, 60), url: link(a && a.url),
    teams: (Array.isArray(a && a.teams) ? a.teams : []).filter(x => typeof x === 'string' && /^[a-z0-9-]{3,60}$/.test(x)).slice(0, 6), game: DAY.test(String(a && a.game)) ? a.game : '', kind: clean.text(a && a.kind, 20)
  })).filter(a => a.headline && a.url && a.date).sort((a, b) => (a.date < b.date ? 1 : -1));
  const gen = typeof j.generated === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.generated) ? j.generated : '';
  return {
    season: clean.text(j.season, 12), title: clean.text(j.title, 60), generated: gen, places, teams, articles,
    about: (Array.isArray(j.about) ? j.about : []).slice(0, 6).map(s => clean.text(s, 300)).filter(Boolean),
    sources: srcList(j.sources), missing: (Array.isArray(j.missing) ? j.missing : []).slice(0, 20).map(s => clean.text(s, 300)).filter(Boolean),
    unplaced: (Array.isArray(j.tribUnmatched) ? j.tribUnmatched : []).slice(0, 20).map(u => ({ date: DAY.test(String(u && u.date)) ? u.date : '', heading: clean.text(u && u.heading, 40), line: clean.text(u && u.line, 80), url: link(u && u.url) })).filter(u => u.date && u.line)
  };
}

// the season that is on: Fall from August to November, Winter from December to February, Spring from March to July
export function seasonOn(ms) {
  const m = Number(new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric' }));
  return m >= 8 && m <= 11 ? 'Fall' : m === 12 || m <= 2 ? 'Winter' : 'Spring';
}
export const teamName = t => (t.gender && t.gender !== 'Coed' && !(t.sport === 'Football' && t.gender === 'Boys') ? t.gender + ' ' : '') + t.sport.toLowerCase() + (t.level && t.level !== 'Varsity' ? ', ' + (t.level === 'JV' ? 'JV' : t.level.toLowerCase()) : '');
export function recordText(t) {
  const r = t.record, o = r.fromGames || r.overall;
  if (!o) return '';
  return o + (r.conference ? ', section ' + r.conference + (r.standing ? ' (' + r.standing + ')' : '') : '');
}
const dayText = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const timeText = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' a.m.' : ' p.m.'); };
const resultText = g => g.status === 'final' && !g.result && g.splits.length ? g.splits.map(x => x.label + ' ' + x.result + ' ' + x.valley + '-' + x.opponent).join(', ') : g.status === 'final' ? (g.result + (g.score ? ' ' + g.score.valley + '-' + g.score.opponent : '')) : g.status === 'canceled' ? 'Canceled' : g.status === 'postponed' ? 'Postponed' : g.status === 'no result reported' ? 'No score reported' : timeText(g.time) || 'Scheduled';

export async function init(ext) {
  const el = ext.el;
  ext.loadCss(new URL('sports.css', import.meta.url).href);
  let cfgRaw = null;
  try { const r = await fetch(new URL('config.json', import.meta.url), { cache: 'no-store' }); if (r.ok) cfgRaw = await r.json(); } catch (e) { /* no settings: the layer does not start */ }
  if (!cfgRaw || cfgRaw.enabled === false) { ext.api.sports = { state: () => ({ enabled: false, reason: cfgRaw ? 'switched off' : 'no settings' }) }; return; }
  const file = typeof cfgRaw.data === 'string' && /^[a-z0-9-]+\.json$/.test(cfgRaw.data) ? cfgRaw.data : 'valley-sports-2026-27.json';
  const dataHref = new URL(file, import.meta.url).href;

  let data = null, status = { state: 'idle', readAt: 0, error: '' }, loading = null, fed = false;
  let isOpen = false, view = { school: 'high', tab: 'scores', season: seasonOn(ext.now()), sched: 'all' }, opener = null, repainting = false, focused = false;
  const openTeams = new Set();

  function load() {
    if (loading) return loading;
    if (fed || (data && ext.now() - status.readAt < 1800000)) return Promise.resolve();
    status = Object.assign({}, status, { state: 'loading' });
    loading = clean.fetchText(dataHref, { timeoutMs: 9000, allow: [], maxBytes: LIMITS.bytes, accept: 'application/json' })
      .then(t => take(t), e => { status = { state: 'error', readAt: 0, error: clean.text(e && e.message ? e.message : String(e), 120) }; })
      .then(() => { loading = null; placePins(); });
    return loading;
  }
  function take(text) {
    try { const d = parseSports(text); if (!d.teams.length) throw new Error('no teams'); data = d; status = { state: 'ok', readAt: ext.now(), error: '' }; }
    catch (e) { data = null; status = { state: 'error', readAt: 0, error: clean.text(e && e.message ? e.message : String(e), 120) }; }
  }

  // ---- the pins: scores over each school, the headlines beside the high school's
  const host = el('div', { class: 'vs-pins' }); ext.root.append(host);
  const ICON = {
    scores: '<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.6 3M17 6h2.5a2.5 2.5 0 0 1-2.6 3"/><path d="M12 13v4M8.5 20h7M10 17h4"/>',
    news: '<path d="M5 5h11v14H6.5A1.5 1.5 0 0 1 5 17.5z"/><path d="M16 9h3v8.5a1.5 1.5 0 0 1-3 0"/><path d="M8 8.5h5M8 11.5h5M8 14.5h3"/>'
  };
  const defs = [{ key: 'high-scores', school: 'high', tab: 'scores', icon: 'scores', text: 'Valley scores', dx: -2, label: 'Valley Vikings scores, Valley Jr./Sr. High School' },
    { key: 'high-news', school: 'high', tab: 'news', icon: 'news', text: 'News', dx: 1, label: 'News about Valley teams' },
    { key: 'middle-scores', school: 'middle', tab: 'scores', icon: 'scores', text: 'Middle school', dx: 0, label: 'Valley Middle School teams' }];
  const pins = defs.map(d => {
    const icon = ext.svg('pin', 20); icon.innerHTML = ICON[d.icon];
    const b = el('button', { class: 'vs-pin vs-pin-' + d.icon, type: 'button', 'aria-haspopup': 'dialog', 'aria-label': d.label, title: d.label }, icon, el('span', { class: 'vs-pin-text', text: d.text }));
    b.hidden = true; b.addEventListener('click', () => open(d.school, d.tab, b));
    host.append(b);
    return { d, b, x: NaN, y: NaN, w: 0, rect: [0, 0, 0, 0], shown: false };
  });
  const ex = ext.world && ext.world.extent;
  const inMap = (x, y) => !ex || !isFinite(ex.x0) || (x >= ex.x0 && x <= ex.x1 && y >= ex.y0 && y <= ex.y1);
  function placePins() {
    const pl = (data && data.places) || {};
    for (const p of pins) {
      const s = pl[p.d.school] || (p.d.school === 'high' ? { lon: -79.756234, lat: 40.567254 } : { lon: -79.7608817, lat: 40.5775669 });
      const q = toLocal(s.lon, s.lat); p.x = q.x; p.y = q.y; p.ok = inMap(q.x, q.y);
    }
    ext.invalidate();
  }
  placePins();
  const chrome = [ext.root.querySelector('.nks-top'), ext.dom && ext.dom.top, ext.dom && ext.dom.bottom, ext.dom && ext.dom.controls, ext.dom && ext.dom.credit, ext.root.querySelector('.nks-timebtn'), ext.root.querySelector('.nks-hint'), ext.root.querySelector('.hub-clockchip')].filter(Boolean);
  const MOVING = '.pulse-pins button, .rec-pins button, .cv-pin:not([hidden]), .hub-pins button, .mk-chip, .hub-sheet:not([hidden]), .hub-card:not([hidden]), .hub-list:not([hidden]), .nks-dialog';
  ext.onFrame((camera, W, H) => {
    const out = [];
    const blockers = chrome.concat(Array.from(ext.root.querySelectorAll(MOVING))).map(n => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? [b.left - 4, b.top - 4, b.right + 4, b.bottom + 4] : null; }).filter(Boolean);
    for (const p of pins) {
      let ok = !!p.ok;
      if (ok) {
        if (!p.w) { p.b.hidden = false; p.w = Math.ceil(p.b.offsetWidth) || 120; p.b.hidden = !p.shown; }
        const q = ext.project(p.x, p.y, ext.ground(p.x, p.y) + 20);
        ok = q.z < 1;
        // the two pins over the high school stand side by side, the scores to the left of the spot and the news to the right
        const left = p.d.dx < 0 ? q.x - p.w - 3 : p.d.dx > 0 ? q.x + 3 : q.x - p.w / 2;
        const r = p.rect; r[0] = left; r[1] = q.y - 44; r[2] = left + p.w; r[3] = q.y;
        if (ok) ok = r[0] >= 4 && r[2] <= W - 4 && r[1] >= 4 && r[3] <= H - 4;
        for (let i = 0; ok && i < blockers.length; i++) if (hit(r, blockers[i])) ok = false;
        for (let i = 0; ok && i < out.length; i++) if (hit(r, out[i])) ok = false;
        if (ok) { p.b.style.transform = 'translate(' + r[0].toFixed(1) + 'px,' + r[1].toFixed(1) + 'px)'; out.push(r.slice()); }
      }
      p.shown = ok; p.b.hidden = !ok;
    }
    return out.length ? out : null;
  });

  // ---- the card
  function setFocus(on) { if (on === focused) return; focused = on; if (ext.bus && typeof ext.bus.emit === 'function') ext.bus.emit('map:focus', on ? 'record' : null); }
  const a = (href, text, cls) => href ? el('a', { class: cls || 'vs-link', href, target: '_blank', rel: 'noopener noreferrer', text }) : el('span', { class: (cls || 'vs-link') + ' vs-nolink', text });
  const srcName = s => s.name.replace(/ \(district schedule\)/, '').replace(/^TribLive scores page$/, 'TribLive');

  function gameRow(t, g) {
    const res = el('span', { class: 'vs-res vs-res-' + (g.status === 'final' ? (g.result || 'T') : g.status === 'scheduled' ? 'next' : 'none'), text: resultText(g) });
    const where = (g.home === true ? 'vs ' : g.home === false ? 'at ' : 'against ') + g.opponent;
    const tags = [g.kind === 'playoff' ? 'Playoff' : g.kind === 'tournament' ? 'Tournament' : g.kind === 'scrimmage' ? 'Scrimmage' : ''].filter(Boolean);
    const story = data.articles.find(x => x.game === g.date && x.teams.includes(t.id));
    const meta = [];
    if (g.url) meta.push(a(g.url, g.source ? srcName({ name: g.source }) : clean.host(g.url)));
    if (g.confirmedBy.length) meta.push(el('span', { class: 'vs-ok', text: 'also ' + g.confirmedBy.map(srcName).filter((v, i, s) => s.indexOf(v) === i).join(', ') }));
    if (story) meta.push(a(story.url, 'Story: ' + story.outlet.replace(/ \(.*\)$/, ''), 'vs-link vs-story'));
    if (g.note) meta.push(el('span', { class: 'vs-note-s', text: g.note }));
    if (g.check) meta.push(el('span', { class: 'vs-check', text: 'Sources differ: ' + g.check }));
    return el('li', { class: 'vs-game' + (g.kind === 'playoff' ? ' vs-game-playoff' : '') },
      el('span', { class: 'vs-date', text: dayText(g.date) }),
      el('span', { class: 'vs-opp' }, el('span', { text: where }), tags.length ? el('span', { class: 'vs-tag', text: tags.join(' ') }) : null),
      res,
      meta.length ? el('span', { class: 'vs-meta' }, ...meta) : null);
  }
  function teamBlock(t) {
    const finals = t.games.filter(g => g.status === 'final').length;
    const sumRec = recordText(t);
    const det = el('details', { class: 'vs-team', 'data-team': t.id });
    if (openTeams.has(t.id)) det.open = true;
    det.addEventListener('toggle', () => { if (det.open) openTeams.add(t.id); else openTeams.delete(t.id); });
    const po = t.playoffs[0];
    det.append(el('summary', { class: 'vs-sum' },
      el('span', { class: 'vs-sum-name', text: teamName(t).replace(/^./, c => c.toUpperCase()) }),
      el('span', { class: 'vs-sum-rec', text: sumRec || (finals ? finals + (finals === 1 ? ' result' : ' results') : t.games.some(g => g.status === 'scheduled') ? 'Schedule' : 'No scores') }),
      po ? el('span', { class: 'vs-sum-po', text: po.event.replace(/^WPIAL /, 'WPIAL ').replace(/, /, ': ') }) : null));
    const body = [];
    for (const p of t.playoffs) body.push(el('p', { class: 'vs-po' }, el('strong', { text: p.event + (p.date ? ', ' + dayText(p.date) : '') + '. ' }), document.createTextNode(p.summary + ' '),
      ...p.sources.map((s, i) => el('span', {}, i ? ' · ' : 'Sources: ', a(s.url, s.name))), p.unconfirmed ? el('span', { class: 'vs-check', text: ' ' + p.unconfirmed }) : null));
    for (const n of t.notes) body.push(el('p', { class: 'vs-tnote', text: n }));
    if (!finals) body.push(el('p', { class: 'vs-tnote', text: t.school === 'middle' ? 'Schedule from the district\'s Arbiter calendar. No scores have been published for this team.' : 'No scores have been published for this team yet.' }));
    body.push(el('ol', { class: 'vs-games' }, ...t.games.map(g => gameRow(t, g))));
    const src = [t.source].concat(t.also).filter(s => s && s.name);
    body.push(el('p', { class: 'vs-fine' }, document.createTextNode('Schedule: '), ...src.map((s, i) => el('span', {}, i ? ' · ' : '', a(s.url, s.name))), t.source.updated ? document.createTextNode(' (MaxPreps updated ' + t.source.updated + ')') : null));
    det.append(el('div', { class: 'vs-team-body' }, ...body));
    return det;
  }
  function latest(teams) {
    const all = [];
    for (const t of teams) for (const g of t.games) all.push({ t, g });
    const today = new Date(ext.now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const done = all.filter(x => x.g.status === 'final').sort((p, q) => (p.g.date < q.g.date ? 1 : -1)).slice(0, 6);
    const next = all.filter(x => x.g.status === 'scheduled' && x.g.date >= today).sort((p, q) => (p.g.date + p.g.time < q.g.date + q.g.time ? -1 : 1)).slice(0, 5);
    const line = x => el('li', { class: 'vs-line' }, el('span', { class: 'vs-date', text: dayText(x.g.date) }), el('span', { class: 'vs-opp', text: teamName(x.t).replace(/^./, c => c.toUpperCase()) + ' ' + (x.g.home === true ? 'vs ' : x.g.home === false ? 'at ' : 'against ') + x.g.opponent }),
      el('span', { class: 'vs-res vs-res-' + (x.g.status === 'final' ? (x.g.result || 'T') : 'next'), text: resultText(x.g) }));
    return [done.length ? el('h3', { class: 'vs-h3', text: 'Latest results' }) : null, done.length ? el('ol', { class: 'vs-lines' }, ...done.map(line)) : null,
      next.length ? el('h3', { class: 'vs-h3', text: 'Coming up' }) : null, next.length ? el('ol', { class: 'vs-lines' }, ...next.map(line)) : null];
  }
  // the whole calendar: every game of every team, by day. Games still to come first; the season so far folds away below.
  const weekday = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  function schedRow(x) {
    const g = x.g, where = (g.home === true ? 'vs ' : g.home === false ? 'at ' : 'against ') + g.opponent;
    const kind = g.kind === 'playoff' ? ' (playoff)' : g.kind === 'tournament' ? ' (tournament)' : g.kind === 'scrimmage' ? ' (scrimmage)' : '';
    const src = g.url ? a(g.url, g.source ? srcName({ name: g.source }) : clean.host(g.url), 'vs-link vs-src') : x.t.source && x.t.source.url ? a(x.t.source.url, srcName(x.t.source), 'vs-link vs-src') : null;
    return el('li', { class: 'vs-sline' + (g.status === 'canceled' || g.status === 'postponed' ? ' vs-sline-off' : '') },
      el('span', { class: 'vs-opp' }, el('strong', { text: teamName(x.t).replace(/^./, c => c.toUpperCase()) }), document.createTextNode(' ' + where + kind)),
      el('span', { class: 'vs-res vs-res-' + (g.status === 'final' ? (g.result || 'T') : g.status === 'scheduled' ? 'next' : 'none'), text: resultText(g) }),
      src ? el('span', { class: 'vs-meta' }, src) : null);
  }
  function byDay(list) {
    const out = [];
    let day = '', ol = null;
    for (const x of list) {
      if (x.g.date !== day) { day = x.g.date; ol = el('ol', { class: 'vs-sday-list' }); out.push(el('h3', { class: 'vs-sday', text: weekday(day) }), ol); }
      ol.append(schedRow(x));
    }
    return out;
  }
  function schedule(out, made) {
    const all = [];
    for (const t of data.teams) if (view.sched === 'all' || t.school === view.sched) for (const g of t.games) all.push({ t, g });
    const key = x => x.g.date + ' ' + (x.g.time || '99:99') + ' ' + teamName(x.t);
    all.sort((p, q) => (key(p) < key(q) ? -1 : 1));
    const today = new Date(ext.now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const next = all.filter(x => x.g.date >= today), past = all.filter(x => x.g.date < today);
    const count = s => data.teams.filter(t => s === 'all' || t.school === s).reduce((n, t) => n + t.games.length, 0);
    out.push(el('p', { class: 'vs-lead', text: 'Every game on the 2026-27 calendar, by day, for all ' + data.teams.length + ' teams. Times are Eastern. Each game links to the schedule it came from; check there before you go, because times change. As of ' + made + '.' }));
    out.push(el('div', { class: 'vs-chips', role: 'group', 'aria-label': 'School' }, ...[['all', 'Both schools'], ['high', 'High school'], ['middle', 'Middle school']].map(([s, label]) => {
      const b = el('button', { class: 'vs-chip', type: 'button', 'data-sched': s, 'aria-pressed': view.sched === s ? 'true' : 'false', text: label + ' (' + count(s) + ')' });
      b.addEventListener('click', () => { view.sched = s; repaint(true, '.vs-chip[data-sched="' + s + '"]'); });
      return b;
    })));
    out.push(el('h3', { class: 'vs-h3', text: next.length ? 'Coming up (' + next.length + ' games)' : 'No more games on the calendar this school year' }));
    out.push(...byDay(next));
    if (past.length) out.push(el('details', { class: 'vs-more vs-past' }, el('summary', { text: 'Earlier this season (' + past.length + ' games, with results)' }), ...byDay(past.slice().reverse())));
  }
  function body() {
    const place = view.tab === 'schedule' ? 'Schedule: every team' : view.school === 'middle' ? 'Valley Middle School' : 'Valley Jr./Sr. High School';
    const head = [el('p', { class: 'hub-eyebrow', text: 'Valley Vikings · ' + ((data && data.season) || '2026-27') }), el('h2', { class: 'hub-card-title', tabindex: '-1', text: place })];
    if (!data) {
      if (status.state !== 'error') return head.concat(el('p', { class: 'vs-lead', role: 'status', text: 'Reading the scores...' }));
      const again = el('button', { class: 'vs-btn', type: 'button', text: 'Try again' });
      again.addEventListener('click', () => { status = { state: 'idle', readAt: 0, error: '' }; show(); });
      return head.concat(el('p', { class: 'vs-lead', role: 'alert', text: 'The scores could not be read just now.' }), el('div', { class: 'vs-actions' }, again));
    }
    const tabs = el('div', { class: 'vs-tabs', role: 'group', 'aria-label': 'Show' }, ...[['high', 'scores', 'High school'], ['middle', 'scores', 'Middle school'], ['high', 'schedule', 'Schedule'], ['high', 'news', 'News (' + data.articles.length + ')']].map(([s, tb, label]) => {
      const b = el('button', { class: 'vs-tab', type: 'button', 'aria-pressed': view.tab === tb && (tb !== 'scores' || view.school === s) ? 'true' : 'false', text: label });
      b.addEventListener('click', () => { view.tab = tb; if (tb === 'scores') view.school = s; ext.hash.set('sports', tb === 'scores' ? s : tb); repaint(true, '.vs-tab[aria-pressed="true"]'); if (tb === 'scores') fly(s); });
      return b;
    }));
    const out = head.concat(tabs);
    const made = data.generated ? new Date(data.generated).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    if (view.tab === 'news') {
      out.push(el('p', { class: 'vs-lead', text: 'News about Valley teams this school year. Each headline opens the news site\'s own page.' }));
      out.push(el('ol', { class: 'vs-news' }, ...data.articles.map(x => el('li', { class: 'vs-news-item' }, a(x.url, x.headline, 'vs-news-link'), el('span', { class: 'vs-news-meta', text: dayText(x.date) + ', ' + x.date.slice(0, 4) + ' · ' + x.outlet })))));
      out.push(el('p', { class: 'vs-fine', text: 'Headlines and links only; the stories belong to the news sites. List as of ' + made + '.' }));
      return out;
    }
    if (view.tab === 'schedule') { schedule(out, made); return out; }
    const teams = data.teams.filter(t => t.school === view.school);
    const has = s => teams.some(t => t.season === s);
    if (!has(view.season)) view.season = SEASONS.find(has) || view.season;
    out.push(el('p', { class: 'vs-lead', text: (view.school === 'middle' ? 'Middle school teams (' : 'Every team, varsity to freshman (') + teams.length + '). Tap a team for its games; each score links to where it came from. As of ' + made + '.' }));
    out.push(...latest(teams));
    out.push(el('div', { class: 'vs-chips', role: 'group', 'aria-label': 'Season' }, ...SEASONS.filter(has).map(s => {
      const b = el('button', { class: 'vs-chip', type: 'button', 'aria-pressed': s === view.season ? 'true' : 'false', text: s + ' (' + teams.filter(t => t.season === s).length + ')' });
      b.addEventListener('click', () => { view.season = s; repaint(true, '.vs-chip[aria-pressed="true"]'); });
      return b;
    })));
    out.push(el('div', { class: 'vs-teams' }, ...teams.filter(t => t.season === view.season).map(teamBlock)));
    const more = el('details', { class: 'vs-more' }, el('summary', { text: 'Sources, and what is missing' }),
      ...data.about.map(s => el('p', { class: 'vs-fine', text: s })),
      el('ul', { class: 'vs-srcs' }, ...data.sources.map(s => el('li', {}, a(s.url, s.name)))),
      el('h3', { class: 'vs-h3', text: 'Not found or not confirmed' }),
      el('ul', { class: 'vs-missing' }, ...data.missing.map(s => el('li', { text: s }))),
      data.unplaced.length ? el('h3', { class: 'vs-h3', text: 'Valley scores TribLive printed that could not be put on a team' }) : null,
      data.unplaced.length ? el('ul', { class: 'vs-missing' }, ...data.unplaced.map(u => el('li', {}, document.createTextNode(dayText(u.date) + ' (' + (u.heading || 'sport not stated') + '): ' + u.line + ' '), a(u.url, 'TribLive')))) : null);
    out.push(more);
    return out;
  }
  function paint(keepFocus, sel) {
    ext.openSheet(body(), { label: 'Valley sports', focus: keepFocus ? false : undefined, onClose: closed });
    if (keepFocus && sel) { const t = ext.root.querySelector('.hub-sheet ' + sel); if (t) { try { t.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } } }
  }
  function repaint(keepFocus, sel) { repainting = true; try { paint(keepFocus, sel); } finally { repainting = false; } }
  function closed() {
    if (repainting) return;
    isOpen = false; ext.hash.set('sports', null);
    const o = opener; opener = null; if (o && !o.hidden) { try { o.focus({ preventScroll: true }); } catch (e) { /* the focus stays where it was */ } }
    setTimeout(() => {
      if (isOpen) return;
      let other = false;
      try { other = !!((ext.api.record && ext.api.record.state && ext.api.record.state().open) || (ext.api.civic && ext.api.civic.isOpen && ext.api.civic.isOpen())); } catch (e) { other = false; }
      if (other) { focused = false; return; }
      setFocus(false);
    }, 0);
  }
  function show() {
    if (!data) load().then(() => { if (isOpen) repaint(false); });
    repaint(false);
  }
  function fly(school) {
    const p = pins.find(q => q.d.school === school);
    if (p && isFinite(p.x)) ext.flyToData({ x: p.x, y: p.y, dist: 900, heading: 0, pitch: 55 }, 1200);
  }
  function open(school, tab, from, flyThere) {
    opener = from || null;
    view.school = school === 'middle' ? 'middle' : 'high'; view.tab = tab === 'news' || tab === 'schedule' ? tab : 'scores';
    isOpen = true; ext.hash.set('sports', view.tab === 'scores' ? view.school : view.tab);
    show();
    focused = false; setFocus(true);
    if (flyThere) fly(view.school);
  }

  const pulse = ext.api.pulse;
  if (pulse && typeof pulse.addSection === 'function') pulse.addSection({ key: 'sports', label: 'Valley sports', open: () => open('high', 'scores', null, true) });

  const api = {
    open: (school, tab) => open(school || 'high', tab || 'scores', null, true), close: () => { if (isOpen) ext.closeSheet(); }, isOpen: () => isOpen,
    state: () => ({ enabled: true, open: isOpen, view: Object.assign({}, view), status: Object.assign({}, status), dataUrl: dataHref, teams: data ? data.teams.length : 0, articles: data ? data.articles.length : 0, generated: data ? data.generated : '' }),
    pins: () => pins.map(p => ({ key: p.d.key, x: p.x, y: p.y, shown: p.shown, rect: p.rect.slice() }))
  };
  if (ext.localHost) api.setData = text => { fed = true; take(String(text)); placePins(); return !!data; };
  ext.api.sports = api;

  // read the file now (it is small), so the pins know their places and the card opens at once
  load();
  // a link that opens the card: #sports, #sports=middle, #sports=schedule, #sports=news
  const asked = () => { const v = ext.hash.get('sports'); return v === null || v === undefined ? null : v; };
  const fromHash = () => {
    const v = asked(); if (v === null) return;
    const school = v === 'middle' ? 'middle' : 'high', tab = v === 'news' || v === 'schedule' ? v : 'scores';
    if (!isOpen) { open(school, tab, null, true); return; }
    // the card is open already: a changed link switches the view in place (no new focus trap, no re-open)
    if ((tab === 'scores' ? school : tab) === (view.tab === 'scores' ? view.school : view.tab)) return;
    const moved = tab === 'scores' && school !== view.school;
    if (tab === 'scores') view.school = school;
    view.tab = tab;
    repaint(false);
    if (moved) fly(school);
  };
  fromHash();
  addEventListener('hashchange', fromHash);
}
