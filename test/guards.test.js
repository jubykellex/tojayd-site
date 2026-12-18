'use strict';
// Availability and payment guards: confirmed/registered blocking (M1), unset feeds in production (M2), webhook and amount checks,
// feed age clamp (L1), test-price key guard (L2), Lagos "today" (L3).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { EventEmitter } = require('events');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF = 'TJW-AAAAAAAAAAAA';
const body = () => ({ stay: 'entire', checkIn: plus(30), checkOut: plus(33), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true });
let state, realNow;
const KEYS = ['ICAL_FEEDS', 'VERCEL_ENV', 'TEST_PRICE_OVERRIDE', 'FEED_MAX_AGE_MINUTES', 'PAYSTACK_SECRET_KEY'];
beforeEach(() => { realNow = Date.now; KEYS.forEach(k => delete process.env[k]); process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; B._resetFeeds(); });
afterEach(() => { Date.now = realNow; delete global.fetch; delete global.__TOJAYD_DB; KEYS.forEach(k => delete process.env[k]); B._resetFeeds(); });

// ---- M1: confirmed and registered block everywhere ----
test('M1: BLOCKING lists paid, confirmed and registered, and no availability query hand-writes its own status list', () => {
  for (const s of ['paid', 'confirmed', 'registered']) assert.ok(B.BLOCKING.includes("'" + s + "'"), s);
  const src = fs.readFileSync(path.join(__dirname, '..', 'api', '_lib', 'booking.js'), 'utf8');
  const lines = src.split('\n').filter(l => /check_in\s*<|check_out\s*>=|check_out\s*>/.test(l) && /FROM bookings/.test(l));
  assert.ok(lines.length >= 3, 'found the availability queries');
  for (const l of lines) assert.ok(l.includes('${BLOCKING}'), 'uses BLOCKING: ' + l.trim().slice(0, 90));
  assert.ok(!/status IN \('paid'/.test(src.replace(/const BLOCKING[^\n]*/, '')), 'no second hand-written blocking list');
});

// ---- M2: ICAL_FEEDS unset ----
test('M2: ICAL_FEEDS unset in production fails closed: quote and checkout refuse with availability_unconfirmed, no hold', async () => {
  process.env.VERCEL_ENV = 'production'; global.fetch = fakeFetch(); state = { bookings: [] };
  const r = await B.start(fakeDb(state), body(), 'https://x.test');
  assert.equal(r.status, 503); assert.equal(r.error, 'availability_unconfirmed');
  assert.equal(state.bookings.length, 0);
  assert.equal((await B.blockedNights(fakeDb(state))).feedsOk, false);
});
test('M2: ICAL_FEEDS empty or blank in production also fails closed', async () => {
  process.env.VERCEL_ENV = 'production'; process.env.ICAL_FEEDS = ' , ';
  global.fetch = fakeFetch(); state = { bookings: [] };
  assert.equal((await B.blockedNights(fakeDb(state))).feedsOk, false);
});
test('M2: settlement in production with ICAL_FEEDS unset gives refund_due, no invite, one alert', async () => {
  process.env.VERCEL_ENV = 'production';
  state = { bookings: [freshBooking()] }; global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
  const r = await B.confirm(fakeDb(state), REF);
  assert.equal(r.body.refundDue, true);
  assert.equal(state.invites.length, 0);
  assert.equal(global.fetch.calls.emails.length, 1);
});
test('M2: outside production an unset ICAL_FEEDS keeps the old behaviour (confirmed)', async () => {
  for (const env of [undefined, 'preview', 'development']) {
    if (env) process.env.VERCEL_ENV = env; else delete process.env.VERCEL_ENV;
    state = { bookings: [] }; global.fetch = fakeFetch(); B._resetFeeds();
    assert.equal((await B.blockedNights(fakeDb(state))).feedsOk, true, String(env));
  }
});
test('M2: a configured feed in production is unaffected', async () => {
  process.env.VERCEL_ENV = 'production'; process.env.ICAL_FEEDS = 'https://feed.test/a.ics';
  global.fetch = fakeFetch({ feeds: { 'https://feed.test/a.ics': 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' } }); state = { bookings: [] };
  assert.equal((await B.blockedNights(fakeDb(state))).feedsOk, true);
});

// ---- webhook signature and amount ----
function post(raw, sig) {
  const req = new EventEmitter(); req.method = 'POST'; req.headers = sig === undefined ? {} : { 'x-paystack-signature': sig };
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  const run = require('../api/paystack')(req, res).then(() => res);
  process.nextTick(() => { req.emit('data', Buffer.from(raw)); req.emit('end'); });
  return run;
}
const sign = raw => crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
const event = JSON.stringify({ event: 'charge.success', data: { reference: REF } });
test('webhook with a bad or missing signature: 401 and nothing changes, Paystack is never asked', async () => {
  state = { bookings: [freshBooking()] }; global.__TOJAYD_DB = fakeDb(state); global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
  for (const sig of ['deadbeef', undefined, sign(event + ' ')]) {
    const res = await post(event, sig);
    assert.equal(res.statusCode, 401); assert.deepEqual(JSON.parse(res.body), { error: 'bad_signature' });
  }
  assert.equal(state.bookings[0].status, 'pending_payment');
  assert.equal(global.fetch.calls.paystack.length, 0);
  assert.equal(state.invites.length, 0);
});
test('webhook with a good signature confirms the booking', async () => {
  state = { bookings: [freshBooking()] }; global.__TOJAYD_DB = fakeDb(state); global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
  const res = await post(event, sign(event));
  assert.equal(res.statusCode, 200);
  assert.equal(state.bookings[0].status, 'paid');
});
test('amount mismatch: 409, booking stays unpaid, no invite, no email', async () => {
  for (const verify of [{ status: 'success', currency: 'NGN', amount: 100000 }, { status: 'success', currency: 'USD', amount: 525000 * 100 }]) {
    state = { bookings: [freshBooking()] }; global.fetch = fakeFetch({ verify });
    const r = await B.confirm(fakeDb(state), REF);
    assert.equal(r.status, 409); assert.equal(r.error, 'amount_mismatch');
    assert.equal(state.bookings[0].status, 'pending_payment');
    assert.equal(state.invites.length, 0); assert.equal(global.fetch.calls.emails.length, 0);
  }
});

// ---- L1: FEED_MAX_AGE_MINUTES is clamped to 5..240, default 30 ----
test('L1: FEED_MAX_AGE_MINUTES: unset, non-numeric, zero or negative give 30; others are clamped to 5..240', () => {
  const at = v => { if (v === undefined) delete process.env.FEED_MAX_AGE_MINUTES; else process.env.FEED_MAX_AGE_MINUTES = v; return B.feedMaxAgeMin(); };
  for (const v of [undefined, '', 'abc', '0', '-5', 'Infinity', '-Infinity', 'NaN']) assert.equal(at(v), 30, String(v));
  assert.equal(at('1'), 5); assert.equal(at('4.9'), 5); assert.equal(at('5'), 5); assert.equal(at('60'), 60);
  assert.equal(at('240'), 240); assert.equal(at('241'), 240); assert.equal(at('1e9'), 240);
});

// ---- L2: test price needs a test key ----
test('L2: the 1,000 naira test price needs preview + flag + an sk_test_ key', async () => {
  const run = async (env, key) => {
    KEYS.forEach(k => delete process.env[k]); Object.assign(process.env, env); if (key) process.env.PAYSTACK_SECRET_KEY = key; B._resetFeeds();
    state = { bookings: [] }; global.fetch = fakeFetch(); delete process.env.ICAL_FEEDS;
    const r = await B.start(fakeDb(state), body(), 'https://x.test'); return { r, amount: state.bookings[0] && state.bookings[0].amount };
  };
  const on = { VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1' };
  assert.equal((await run(on, 'sk_test_x')).amount, 1000);
  const live = await run(on, 'sk_live_x');
  assert.ok(live.amount > 1000, 'a live key is charged the real price'); assert.equal(live.r.status, 200);
  assert.ok((await run(on, '')).amount > 1000, 'no key at all is not a test key');
});

// ---- L3: "today" is Lagos time ----
test('L3: check-in is compared with today in Africa/Lagos, not UTC', async () => {
  Date.now = () => Date.UTC(2027, 0, 10, 23, 30);   // 00:30 on 11 January in Lagos
  state = { bookings: [] }; global.fetch = fakeFetch();
  const q = fakeDb(state);
  const past = await B.start(q, Object.assign(body(), { checkIn: '2027-01-10', checkOut: '2027-01-13' }), 'https://x.test');
  assert.equal(past.error, 'past_date');
  const ok = await B.start(q, Object.assign(body(), { checkIn: '2027-01-11', checkOut: '2027-01-14' }), 'https://x.test');
  assert.notEqual(ok.error, 'past_date');
});

// ---- L4: CI ----
test('L4: CI runs on push and pull_request and installs with npm ci', () => {
  const y = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'test.yml'), 'utf8');
  assert.match(y, /push:/); assert.match(y, /pull_request:/); assert.match(y, /npm ci/);
});
