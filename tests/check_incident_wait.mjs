// The map's 60-minute wait for incidents and the shared feed's extra columns, run against hub/pulse/model.js. Run by tests/test_shared_feed.py; by hand: node tests/check_incident_wait.mjs .
import { pathToFileURL } from 'url';
const M = await import(pathToFileURL(process.argv[2] + '/site/live/hub/pulse/model.js'));
const F = await import(pathToFileURL(process.argv[2] + '/site/live/hub/pulse/feeds.js'));
let fails = 0; const check = (c, m) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const T0 = Date.parse('2026-12-07T12:00:00-05:00'), min = 60000;
const row = (extra = {}) => ({ id: 'i1', kind: 'incident', title: 'Crash closes lane', summary: 'Two cars; one lane is closed.', time: '2026-12-07T12:00:00-05:00',
  place: 'Fifth Avenue and 9th Street', lat: 40.57, lon: -79.76, source: 'Westmoreland County 911', verified: 'official', ...extra });
const ev = (raw, now, o = {}) => { const out = M.normaliseRow(raw, {}); if (out.drop) return { visible: false, reason: out.drop }; const r = out.item; M.evaluate(r, now, o); return r; };
let it = ev(row(), T0 + 30 * min); check(!it.visible && /60 minutes/.test(it.reason), 'official incident, 30 min after its time: held (' + it.reason + ')');
it = ev(row(), T0 + 61 * min); check(it.visible, 'official incident, 61 min after its time: shown');
it = ev(row({ reported: '2026-12-07T12:40:00-05:00' }), T0 + 61 * min); check(!it.visible, 'reported 12:40, now 13:01: held (the report time counts, not the event time)');
it = ev(row({ reported: '2026-12-07T12:40:00-05:00' }), T0 + 101 * min); check(it.visible, 'reported 12:40, now 13:41: shown');
it = ev(row({ verified: 'unverified' }), T0 + 120 * min); check(!it.visible && /official or confirmed/.test(it.reason), 'unverified incident still held after 2 hours');
it = ev({ ...row(), kind: 'event', title: 'Fridays on Fifth', summary: 'Food trucks.', time: '2026-12-07T12:00:00-05:00' }, T0 + 5 * min); check(it.visible, 'an event is not delayed');
it = ev(row(), T0 + 10 * min, { demo: true }); // a non-demo row in demo mode: still held by the wait
check(!it.visible, 'the wait applies outside demo rows');
// the shared format's extra columns pass through the model without harm
const ext = row({ v: 2, sub: 'crash', place_ref: 'junction:fifth-avenue+9th-street', town: 'New Kensington', basis: 'observed', show: 'both',
  reported: '2026-12-07T12:00:00-05:00', received: '2026-12-07T12:05:00-05:00', approved: '2026-12-07T12:10:00-05:00', approved_by: 'owner', same_as: [], story: '', also: [], media: [] });
it = ev(ext, T0 + 70 * min); check(it.visible && it.title === 'Crash closes lane', 'a row with every extra column of the shared format is read and shown');
const parsed = F.parseEvents('{ "v": 1, "updated": "2026-12-07T12:00:00-05:00", "items": [' + JSON.stringify(ext) + '] }');
check(parsed.rows.length === 1, 'parseEvents reads the versioned wrapper {v, updated, items}');
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
