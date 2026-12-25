'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const A = 'https://feed.test/a.ics', C = 'https://feed.test/b.ics';
const cal = (...ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0'].concat(...ev.map(([s, e]) => ['BEGIN:VEVENT', 'DTSTART;VALUE=DATE:' + s, 'DTEND;VALUE=DATE:' + e, 'END:VEVENT'])).concat('END:VCALENDAR').join('\r\n');
const compact = s => s.replace(/-/g, '');
const MSG = "We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp.";
const body = () => ({ stay: 'entire', checkIn: plus(30), checkOut: plus(33), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true });
let state, realNow;
function setup(feeds, env = {}) {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE; delete process.env.FEED_MAX_AGE_MINUTES;
  process.env.ICAL_FEEDS = Object.keys(feeds).join(','); Object.assign(process.env, env);
  state = { bookings: [] }; global.fetch = fakeFetch({ feeds }); B._resetFeeds();
  return fakeDb(state);
}
const NOON_UTC = Date.parse('2026-06-15T12:00:00Z');
let RealDate;
function freezeClock(ms) {
  Date.now = () => ms;
  global.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(ms); }
    static now() { return ms; }
  };
}
beforeEach(() => { realNow = Date.now; RealDate = Date; freezeClock(NOON_UTC); });
afterEach(() => { Date.now = realNow; global.Date = RealDate; delete global.fetch; delete process.env.ICAL_FEEDS; delete process.env.FEED_MAX_AGE_MINUTES; B._resetFeeds(); });

function refused(r) {
  assert.equal(r.status, 503); assert.equal(r.error, 'availability_unconfirmed'); assert.equal(r.message, MSG);
  assert.equal(state.bookings.length, 0, 'no hold created');
  assert.equal(global.fetch.calls.paystack.length, 0, 'Paystack not called');
}

test('parseIcs joins folded lines', () => {
  const ev = B.parseIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=\r\n DATE:20270110\r\nDTEND;VALUE=DATE:2027\r\n 0113\r\nEND:VEVENT\r\nEND:VCALENDAR');
  assert.deepEqual(ev, [{ s: '2027-01-10', e: '2027-01-13' }]);
});
test('the DTEND day is not a booked night', () => {
  const nights = B.nightsOf('2027-01-10', '2027-01-13');
  assert.deepEqual(nights, ['2027-01-10', '2027-01-11', '2027-01-12']);
});

test('a feed that errors makes start() refuse with 503 and no hold', async () => {
  const q = setup({ [A]: new Error('network down') });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('a feed that times out makes start() refuse', async () => {
  const e = new Error('timed out'); e.name = 'TimeoutError';
  const q = setup({ [A]: e });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('a non-OK feed response makes start() refuse', async () => {
  const q = setup({ [A]: { status: 500 } });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('a feed that is not an iCalendar file makes start() refuse', async () => {
  const q = setup({ [A]: '<html>Sign in</html>' });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('a feed without END:VCALENDAR (cut off) makes start() refuse', async () => {
  const q = setup({ [A]: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270110' });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('one good feed does not rescue a failed one', async () => {
  const q = setup({ [A]: cal(), [C]: new Error('down') });
  refused(await B.start(q, body(), 'https://x.test'));
});
test('startLink() refuses the same way', async () => {
  const q = setup({ [A]: new Error('down') });
  state.bookings.push(freshBooking({ status: 'payment_link', pay_ref: null, link_token: 'abcdefghijklmnopqrstuv' }));
  const r = await B.startLink(q, { link: 'abcdefghijklmnopqrstuv', name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test');
  assert.equal(r.status, 503); assert.equal(r.error, 'availability_unconfirmed'); assert.equal(r.message, MSG);
  assert.equal(global.fetch.calls.paystack.length, 0);
  assert.equal(state.bookings[0].pay_ref, null, 'no new payment reference stored');
});

test('all feeds good and dates free: checkout proceeds', async () => {
  const q = setup({ [A]: cal([compact(plus(5)), compact(plus(7))]), [C]: cal() });
  const r = await B.start(q, body(), 'https://x.test');
  assert.equal(r.status, 200);
  assert.equal(state.bookings.length, 1);
});
test('a booked night in a good feed still reports taken', async () => {
  const q = setup({ [A]: cal([compact(plus(31)), compact(plus(32))]) });
  const r = await B.start(q, body(), 'https://x.test');
  assert.equal(r.status, 409); assert.equal(r.error, 'taken');
});
test('ICAL_FEEDS unset: no feeds to check, checkout proceeds', async () => {
  const q = setup({});
  delete process.env.ICAL_FEEDS;
  const r = await B.start(q, body(), 'https://x.test');
  assert.equal(r.status, 200);
});

test('last good nights are kept for display after a feed fails', async () => {
  const q = setup({ [A]: cal([compact(plus(31)), compact(plus(32))]) });
  assert.ok((await B.blockedNights(q)).set.has(plus(31)));
  global.fetch = fakeFetch({ feeds: { [A]: new Error('down') } });
  freezeClock(NOON_UTC + 6 * 60e3);       // cache expired, so the feed is read again
  const r = await B.blockedNights(q);
  assert.equal(r.feedsOk, false);
  assert.ok(r.set.has(plus(31)));
});
test('stale feed: each feed is tracked separately, a good one does not refresh another', async () => {
  const q = setup({ [A]: cal(), [C]: cal() });
  assert.equal((await B.blockedNights(q)).feedsOk, true);
  // 40 minutes later A reads fine but C fails: C last succeeded over 30 minutes ago.
  global.fetch = fakeFetch({ feeds: { [A]: cal(), [C]: new Error('down') } });
  freezeClock(NOON_UTC + 40 * 60e3);
  assert.equal((await B.blockedNights(q)).feedsOk, false);
});
test('FEED_MAX_AGE_MINUTES is read from the environment', async () => {
  const q = setup({ [A]: cal() }, { FEED_MAX_AGE_MINUTES: '10' });
  assert.equal((await B.blockedNights(q)).feedsOk, true);
  global.fetch = fakeFetch({ feeds: { [A]: new Error('down') } });
  freezeClock(NOON_UTC + 11 * 60e3);
  const r = await B.blockedNights(q);
  assert.equal(r.feedsOk, false);
  assert.equal(B.feedMaxAgeMin(), 10);
});
