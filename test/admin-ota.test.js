// Airbnb / Booking.com calendar checks for the portal: quotes, manual bookings and owner blocks. The platform feed is a synthetic stub.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const B = require('../api/_lib/booking');
const admin = require('../api/admin');

const FEED = 'https://ota.example.test/synthetic.ics';
const ics = (...ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...ev.flatMap(([s, e]) => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${s}`, `DTEND;VALUE=DATE:${e}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const realFetch = globalThis.fetch;
let q, c, mode;   // mode: { text } serves a calendar; { down: true } fails; { junk: true } serves a page that is not a calendar
const serve = m => { mode = m; B._resetFeeds(); };

test.before(async () => {
  q = await H.setup(); c = await H.login(admin, { ip: '10.9.0.1' });
  process.env.ICAL_FEEDS = FEED;
  globalThis.fetch = async url => {
    assert.equal(String(url), FEED, 'only the synthetic feed is ever fetched');
    if (mode.down) throw new Error('network down');
    return { ok: true, text: async () => (mode.junk ? '<html>sign in</html>' : mode.text) };
  };
});
test.after(() => { globalThis.fetch = realFetch; delete process.env.ICAL_FEEDS; B._resetFeeds(); });

const base = { stay: 'entire', guests: 4 };
const quote = (checkIn, checkOut) => c.post({ action: 'quote_calc', ...base, checkIn, checkOut }).then(r => r.json);
const book = (checkIn, checkOut, extra = {}) => c.post({ action: 'manual_booking_create', ...base, checkIn, checkOut, guestName: 'Synthetic Guest', ...extra });
const block = (checkIn, checkOut, extra = {}) => c.post({ action: 'calendar_block_create', checkIn, checkOut, blockType: 'maintenance', ...extra });

test('quote: a platform stay over the dates is not free', async () => {
  serve({ text: ics(['20270310', '20270313']) });   // nights 10, 11, 12
  const r = await quote('2027-03-11', '2027-03-14');
  assert.equal(r.availability.available, false); assert.equal(r.availability.state, 'conflict'); assert.ok(r.availability.summary.includes('ota'));
  assert.equal(r.evaluation.nights, 3, 'the quote still prices the stay');
});

test('quote: back-to-back with a platform stay is free on both sides (the check-out day is not a night)', async () => {
  serve({ text: ics(['20270310', '20270313']) });
  assert.equal((await quote('2027-03-13', '2027-03-16')).availability.available, true, 'arrive on its check-out day');
  assert.equal((await quote('2027-03-08', '2027-03-10')).availability.available, true, 'leave on its check-in day');
});

test('quote: a feed that cannot be read is "unconfirmed", never free', async () => {
  serve({ down: true });
  const r = await quote('2027-03-20', '2027-03-23');
  assert.equal(r.availability.available, null); assert.equal(r.availability.state, 'unconfirmed');
  assert.equal(r.evaluation.nights, 3);
});

test('quote: a page that is not a calendar is "unconfirmed"', async () => {
  serve({ junk: true });
  assert.equal((await quote('2027-03-20', '2027-03-23')).availability.state, 'unconfirmed');
});

test('manual booking: refused on a platform overlap, and no override can get past it', async () => {
  serve({ text: ics(['20270410', '20270413']) });
  const r = await book('2027-04-11', '2027-04-14', { availabilityOverrideReason: 'Owner says it is fine' });
  assert.equal(r.status, 409); assert.equal(r.json.error, 'overlap_with_ota');
  assert.equal((await q(`SELECT count(*)::int AS n FROM public.bookings WHERE check_in = '2027-04-11'`))[0].n, 0);
});

test('manual booking: back-to-back with a platform stay is accepted', async () => {
  serve({ text: ics(['20270410', '20270413']) });
  assert.equal((await book('2027-04-13', '2027-04-16')).status, 201);
  assert.equal((await book('2027-04-07', '2027-04-10')).status, 201);
});

test('manual booking: fails closed (503) when the feed is down, then only with a written reason that is logged', async () => {
  serve({ down: true });
  const r = await book('2027-05-02', '2027-05-05');
  assert.equal(r.status, 503); assert.equal(r.json.error, 'availability_unconfirmed'); assert.equal(r.json.overrideAllowed, true);
  assert.equal((await q(`SELECT count(*)::int AS n FROM public.bookings WHERE check_in = '2027-05-02'`))[0].n, 0, 'nothing saved');
  assert.equal((await book('2027-05-02', '2027-05-05', { availabilityOverrideReason: '  ' })).status, 503, 'a blank reason is not a reason');
  const ok = await book('2027-05-02', '2027-05-05', { availabilityOverrideReason: 'Checked the Airbnb app by hand' });
  assert.equal(ok.status, 201);
  const row = (await q(`SELECT notes FROM public.bookings WHERE id = $1`, [ok.json.booking.id]))[0];
  assert.match(row.notes, /Availability override: Checked the Airbnb app by hand/);
  const log = (await q(`SELECT reason_code, metadata::text AS m FROM crm.audit_log WHERE action = 'manual_booking_create' AND entity_id = $1`, [String(ok.json.booking.id)]))[0];
  assert.equal(log.reason_code, 'availability_override'); assert.match(log.m, /"availability_override": ?true/); assert.doesNotMatch(log.m, /Airbnb/, 'free text never reaches the audit log');
});

test('manual booking: still refuses an overlap with our own bookings first, even with a feed down', async () => {
  serve({ down: true });
  const r = await book('2027-05-03', '2027-05-06', { availabilityOverrideReason: 'Checked by hand' });
  assert.equal(r.status, 409); assert.match(r.json.error, /^overlap_with_/);
});

test('owner block: refused on a platform overlap, accepted back-to-back', async () => {
  serve({ text: ics(['20270610', '20270613']) });
  const bad = await block('2027-06-12', '2027-06-14');
  assert.equal(bad.status, 409); assert.equal(bad.json.error, 'overlap_with_ota');
  assert.equal((await block('2027-06-13', '2027-06-15')).status, 201, 'starts on the platform check-out day');
  assert.equal((await block('2027-06-08', '2027-06-10')).status, 201, 'ends on the platform check-in day');
});

test('owner block: fails closed when the feed is down, then goes ahead only with a logged reason', async () => {
  serve({ down: true });
  const r = await block('2027-07-02', '2027-07-04');
  assert.equal(r.status, 503); assert.equal(r.json.error, 'availability_unconfirmed');
  assert.equal((await q(`SELECT count(*)::int AS n FROM public.calendar_blocks WHERE check_in = '2027-07-02'`))[0].n, 0);
  const ok = await block('2027-07-02', '2027-07-04', { availabilityOverrideReason: 'Platform calendar is down, checked by phone' });
  assert.equal(ok.status, 201); assert.match(ok.json.block.notes, /Availability override/);
  const log = (await q(`SELECT reason_code FROM crm.audit_log WHERE action = 'calendar_block_create' AND entity_id = $1`, [String(ok.json.block.id)]))[0];
  assert.equal(log.reason_code, 'availability_override');
});

test('a feed that listed stays and then suddenly shows nothing is "unconfirmed", not free', async () => {
  serve({ text: ics(['20270810', '20270813']) });
  assert.equal((await quote('2027-08-10', '2027-08-12')).availability.state, 'conflict');
  mode = { text: ics() };                                   // a valid calendar with no events
  const now = Date.now; Date.now = () => now() + 10 * 60e3;   // past the 5-minute reuse window, inside the feed's max age
  try { await B.feedNights(); } finally { Date.now = now; }   // the re-read happens here (clock stubbed only around this call, not the database)
  assert.equal((await quote('2027-08-10', '2027-08-12')).availability.state, 'unconfirmed');
});
