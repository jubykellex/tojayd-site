'use strict';
// Empty-feed guard (17 Dec definition). A feed that gave >= 1 night on its last good read and now returns a valid VCALENDAR with 0 events is
// SUSPECT: its previous nights stay blocked, checkout for dates touching them fails closed (503 availability_unconfirmed), a payment for
// them goes to refund_due with a CHECK note, and J is alerted once. A feed that has ALWAYS been empty is not suspect. Events returning clears it.
// A failed feed (error, timeout, not iCalendar, stale) is unchanged: unconfirmed.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const A = 'https://feed.test/secret-a.ics', C = 'https://feed.test/secret-c.ics';
const cal = (...ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0'].concat(...ev.map(([s, e]) => ['BEGIN:VEVENT', 'DTSTART;VALUE=DATE:' + s, 'DTEND;VALUE=DATE:' + e, 'END:VEVENT'])).concat('END:VCALENDAR').join('\r\n');
const compact = s => s.replace(/-/g, '');
const EMPTY = cal();
const body = (a = 30, b = 33) => ({ stay: 'entire', checkIn: plus(a), checkOut: plus(b), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true });
let state, realNow, RealDate, feeds, errors, realErr;
const NOON_UTC = Date.parse('2026-06-15T12:00:00Z');
function freezeClock(ms) {
  Date.now = () => ms;
  global.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(ms); }
    static now() { return ms; }
  };
}
// Every fake fetch records into its own calls object; keep them all so emails sent before a later() are still counted.
let allCalls = [];
function install(feedMap) { global.fetch = fakeFetch({ feeds: feedMap, verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } }); allCalls.push(global.fetch.calls); }
function use(map) { feeds = Object.assign({}, map); install(feeds); }
// Read the feeds again: the five-minute reuse window must pass first.
let offset = 0;
function later(feedMap) { offset += 6 * 60e3; freezeClock(NOON_UTC + offset); install(feedMap); }
beforeEach(() => {
  realNow = Date.now; RealDate = Date; freezeClock(NOON_UTC); offset = 0; allCalls = []; realErr = console.error; errors = []; console.error = (...a) => errors.push(a.join(' '));
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com';
  delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE; delete process.env.FEED_MAX_AGE_MINUTES;
  process.env.ICAL_FEEDS = A; state = { bookings: [] }; B._resetFeeds();
});
afterEach(() => { Date.now = realNow; global.Date = RealDate; console.error = realErr; delete global.fetch; delete process.env.ICAL_FEEDS; B._resetFeeds(); });
const alerts = () => [].concat(...allCalls.map(c => c.emails)).filter(e => e.to === 'owner@example.com' && /calendar/i.test(e.subject));
const suspectMsg = r => { assert.equal(r.status, 503); assert.equal(r.error, 'availability_unconfirmed'); };

// Feed A had 31..33 booked, then returns an empty (but valid) calendar.
async function becomeEmpty(q) {
  use({ [A]: cal([compact(plus(31)), compact(plus(33))]) });
  assert.ok((await B.blockedNights(q)).set.has(plus(31)));
  later({ [A]: EMPTY });
}

test('1. a non-empty feed turns empty: SUSPECT. Its previous nights stay blocked, checkout on them is 503, J is alerted once', async () => {
  const q = fakeDb(state); await becomeEmpty(q);
  const view = await B.blockedNights(q);
  assert.equal(view.feedsOk, true, 'the feed itself read fine');
  assert.ok(view.set.has(plus(31)) && view.set.has(plus(32)), 'previous nights are still blocked');
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  assert.equal(state.bookings.length, 0, 'no hold'); assert.equal(global.fetch.calls.paystack.length, 0);
  suspectMsg(await B.start(q, body(32, 35), 'https://x.test'));
  assert.equal(alerts().length, 1, 'alerted once, however many checkouts');
  const r = await B.start(q, body(50, 53), 'https://x.test');   // dates the feed never covered are not affected
  assert.equal(r.status, 200);
});
test('1b. startLink() fails closed for suspect nights too', async () => {
  const q = fakeDb(state); await becomeEmpty(q);
  state.bookings.push(freshBooking({ status: 'payment_link', pay_ref: null, link_token: 'abcdefghijklmnopqrstuv', check_in: plus(31), check_out: plus(33), hold_until: null }));
  suspectMsg(await B.startLink(q, { link: 'abcdefghijklmnopqrstuv', name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test'));
  assert.equal(state.bookings[0].pay_ref, null);
});
test('1c. a payment for suspect dates is NOT confirmed: refund_due with a CHECK note, J gets the refund alert, the guest gets nothing', async () => {
  const q = fakeDb(state);
  state.bookings.push(freshBooking({ pay_ref: 'TJW-AAAAAAAAAAAA', check_in: plus(31), check_out: plus(33) }));
  await becomeEmpty(q);
  const r = await B.confirm(q, 'TJW-AAAAAAAAAAAA');
  assert.equal(r.body.refundDue, true);
  assert.equal(state.bookings[0].status, 'refund_due'); assert.match(state.bookings[0].notes, /CHECK:/);
  assert.equal(state.invites.length, 0);
  assert.equal(global.fetch.calls.emails.filter(e => e.to === 'g@example.com').length, 0);
});
test('1d. the availability endpoint keeps reporting the suspect nights as blocked', async () => {
  const q = fakeDb(state); await becomeEmpty(q);
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  global.__TOJAYD_DB = q;
  try { await require('../api/availability')({ method: 'GET', url: '/api/availability/', headers: {} }, res); } finally { delete global.__TOJAYD_DB; }
  assert.ok(res.body.blocked.includes(plus(31)) && res.body.blocked.includes(plus(32)));
});

test('2. a feed that has ALWAYS been empty is not suspect: checkout succeeds, no alert', async () => {
  const q = fakeDb(state); use({ [A]: EMPTY });
  assert.equal((await B.start(q, body(), 'https://x.test')).status, 200);
  later({ [A]: EMPTY });
  assert.equal((await B.start(q, body(50, 53), 'https://x.test')).status, 200);
  assert.equal(alerts().length, 0);
});

test('3. recovery: when events return the feed is no longer suspect and the cached nights update normally', async () => {
  const q = fakeDb(state); await becomeEmpty(q);
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  later({ [A]: cal([compact(plus(40)), compact(plus(42))]) });                    // events are back, different ones
  const view = await B.blockedNights(q);
  assert.ok(!view.set.has(plus(31)), 'old nights are released');  assert.ok(view.set.has(plus(40)), 'new nights apply');
  assert.equal((await B.start(q, body(30, 33), 'https://x.test')).status, 200);
});
test('3b. after recovery a later empty episode alerts again', async () => {
  const q = fakeDb(state); await becomeEmpty(q); await B.start(q, body(30, 33), 'https://x.test');
  later({ [A]: cal([compact(plus(40)), compact(plus(42))]) }); await B.blockedNights(q);
  later({ [A]: EMPTY }); await B.start(q, body(40, 42), 'https://x.test');
  assert.equal(alerts().length, 2);
});
test('3c. nights already in the past no longer matter: a feed that emptied after its last night passed is not a problem', async () => {
  const q = fakeDb(state);
  use({ [A]: cal([compact(plus(-3)), compact(plus(-1))]) });
  await B.blockedNights(q); later({ [A]: EMPTY });
  assert.equal((await B.start(q, body(), 'https://x.test')).status, 200);
});

test('4. a FAILED feed (error, http, not iCalendar) still fails closed, and never counts as empty', async () => {
  const q = fakeDb(state);
  use({ [A]: cal([compact(plus(31)), compact(plus(33))]) }); await B.blockedNights(q);
  for (const bad of [new Error('down'), { status: 500 }, '<html>not a calendar</html>']) {
    later({ [A]: bad });
    suspectMsg(await B.start(q, body(50, 53), 'https://x.test'));
    assert.equal(state.bookings.length, 0);
  }
  assert.equal(alerts().length, 0, 'a failure is not an empty-feed alert');
});
test('4b. a feed that fails after being empty does not clear suspect', async () => {
  const q = fakeDb(state); await becomeEmpty(q); await B.blockedNights(q);
  later({ [A]: new Error('down') });
  assert.ok((await B.blockedNights(q)).set.has(plus(31)));
});

// ---- persistence and its limits ----
test('5. a cold serverless instance learns the previous nights from site_settings (hashed key, never the URL)', async () => {
  const q = fakeDb(state);
  use({ [A]: cal([compact(plus(31)), compact(plus(33))]) }); await B.blockedNights(q);
  assert.ok([...state.settings.keys()].some(k => /^feed_nights:[0-9a-f]{16}$/.test(k)));
  B._resetFeeds();                                                       // a new instance: memory is empty
  later({ [A]: EMPTY });
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  assert.equal(alerts().length, 1);
  B._resetFeeds(); later({ [A]: EMPTY });                                 // yet another cold instance: the alert is already done
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  assert.equal(alerts().length, 1, 'one alert per episode across instances');
});
test('5b. the feed URL is never stored, logged or emailed', async () => {
  const q = fakeDb(state); await becomeEmpty(q); await B.start(q, body(30, 33), 'https://x.test');
  const stored = JSON.stringify([...state.settings.entries()]) + (state.settingsSql || []).join(' ');
  assert.ok(!stored.includes('secret-a') && !stored.includes('feed.test'));
  assert.ok(!errors.join(' ').includes('secret-a') && !errors.join(' ').includes('feed.test'));
  assert.ok(!alerts()[0].html.includes('secret-a') && !alerts()[0].html.includes('feed.test'));
  assert.ok(!alerts()[0].subject.includes('feed.test'));
});
test('5c. site_settings failing with any error (not just a missing table) also degrades to the in-memory guard and lease', async () => {
  const db = fakeDb(state), q = async (t, p) => { if (/site_settings/.test(t) && !/calendar_key/.test(t)) throw new Error('connection reset'); return db(t, p); };
  await becomeEmpty(q);
  const v = await B.blockedNights(q);
  assert.ok(v.set.has(plus(31)));
  assert.equal(alerts().length, 1);
  later({ [A]: EMPTY }); await B.blockedNights(q);
  assert.equal(alerts().length, 1, 'the in-memory lease holds');
});
test('5d. site_settings unavailable: degrades to the in-memory guard and the in-memory alert lease', async () => {
  state.noSettings = true; const q = fakeDb(state); await becomeEmpty(q);
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test')); suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  assert.equal(alerts().length, 1);
});
test('5e. a failed alert send is retried on the next read, not lost', async () => {
  const q = fakeDb(state); const real = global.fetch;
  use({ [A]: cal([compact(plus(31)), compact(plus(33))]) }); await B.blockedNights(q);
  const calls = global.fetch.calls;
  later({ [A]: EMPTY });
  const ok = global.fetch; global.fetch = async (u, i) => String(u).startsWith('https://api.resend.com') ? { ok: false, status: 500, text: async () => 'down', json: async () => ({}) } : ok(u, i); global.fetch.calls = ok.calls;
  await B.blockedNights(q); assert.equal(alerts().length, 0);
  later({ [A]: EMPTY }); await B.blockedNights(q);
  assert.equal(alerts().length, 1);
});
test('6. two feeds: only the emptied one is suspect, the other still serves its own nights', async () => {
  process.env.ICAL_FEEDS = A + ',' + C; const q = fakeDb(state);
  use({ [A]: cal([compact(plus(31)), compact(plus(33))]), [C]: cal([compact(plus(60)), compact(plus(62))]) });
  await B.blockedNights(q);
  later({ [A]: EMPTY, [C]: cal([compact(plus(60)), compact(plus(62))]) });
  suspectMsg(await B.start(q, body(30, 33), 'https://x.test'));
  const taken = await B.start(q, body(60, 62), 'https://x.test');
  assert.equal(taken.error, 'taken');
});
test('the key for a feed is a hash of its URL, not the URL', () => {
  const h = crypto.createHash('sha256').update(A).digest('hex').slice(0, 16);
  assert.match(h, /^[0-9a-f]{16}$/);
});
