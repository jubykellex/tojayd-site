'use strict';
// N1: runtime fail-closed guard. Without the bookings_no_overlap constraint the double-payment race is open, so checkout and
// settlement refuse (503 booking_unavailable) instead of working on a guess.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto'), { EventEmitter } = require('events');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF = 'TJW-AAAAAAAAAAAA', TOKEN = 'K'.repeat(24);
const body = () => ({ stay: 'entire', checkIn: plus(30), checkOut: plus(33), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true });
let state, realNow, errors, realErr;
beforeEach(() => {
  realNow = Date.now; realErr = console.error; errors = []; console.error = (...a) => errors.push(a.join(' '));
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds();
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
});
afterEach(() => { Date.now = realNow; console.error = realErr; delete global.fetch; B._resetFeeds(); });
const unavailable = r => { assert.equal(r.status, 503); assert.equal(r.error, 'booking_unavailable'); assert.ok(r.message && r.message.length > 20); };

test('start(): constraint missing -> 503 booking_unavailable, no hold, Paystack not called, logged loudly', async () => {
  state = { bookings: [], noConstraint: true };
  unavailable(await B.start(fakeDb(state), body(), 'https://x.test'));
  assert.equal(state.bookings.length, 0); assert.equal(global.fetch.calls.paystack.length, 0);
  assert.ok(errors.some(e => /bookings_no_overlap/.test(e)));
});
test('startLink(): constraint missing -> 503 booking_unavailable, no reference written, Paystack not called', async () => {
  state = { bookings: [freshBooking({ status: 'payment_link', link_token: TOKEN, pay_ref: null })], noConstraint: true };
  unavailable(await B.startLink(fakeDb(state), { link: TOKEN, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test'));
  assert.equal(state.bookings[0].pay_ref, null); assert.equal(global.fetch.calls.paystack.length, 0);
});
test('confirm(): constraint missing -> 503, the booking is NOT marked paid, nothing is reported as paid, no emails, no invite', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })], noConstraint: true };
  const r = await B.confirm(fakeDb(state), REF);
  unavailable(r); assert.equal(r.body, undefined);
  assert.equal(state.bookings[0].status, 'pending_payment'); assert.equal(state.invites.length, 0); assert.equal(global.fetch.calls.emails.length, 0);
});
test('confirm() retried after the constraint is created settles normally', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })], noConstraint: true };
  const db = fakeDb(state);
  unavailable(await B.confirm(db, REF));
  state.noConstraint = false; B._resetGuard();
  assert.equal((await B.confirm(db, REF)).body.paid, true);
});
test('constraint present: start, startLink and confirm behave normally', async () => {
  state = { bookings: [freshBooking({ id: 7, status: 'payment_link', link_token: TOKEN, pay_ref: null, check_in: plus(40), check_out: plus(43) }), freshBooking({ id: 8, pay_ref: REF, check_in: plus(60), check_out: plus(63) })] };
  const db = fakeDb(state);
  assert.equal((await B.start(db, body(), 'https://x.test')).status, 200);
  assert.equal((await B.startLink(db, { link: TOKEN, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test')).status, 200);
  assert.equal((await B.confirm(db, REF)).body.paid, true);
  assert.equal(errors.length, 0);
});
test('the lookup is cached for 5 minutes when present, then asked again', async () => {
  state = { bookings: [] }; const db = fakeDb(state);
  await B.start(db, body(), 'https://x.test'); await B.start(db, Object.assign(body(), { checkIn: plus(50), checkOut: plus(52) }), 'https://x.test');
  assert.equal(state.guardChecks, 1);
  const t = Date.now(); Date.now = () => t + 5 * 60e3 + 1000;
  await B.start(db, Object.assign(body(), { checkIn: plus(70), checkOut: plus(72) }), 'https://x.test');
  assert.equal(state.guardChecks, 2);
});
test('a missing constraint is rechecked sooner (30 seconds), so creating it takes effect quickly', async () => {
  state = { bookings: [], noConstraint: true }; const db = fakeDb(state);
  unavailable(await B.start(db, body(), 'https://x.test')); unavailable(await B.start(db, body(), 'https://x.test'));
  assert.equal(state.guardChecks, 1, 'cached for a few seconds');
  state.noConstraint = false;
  const t = Date.now(); Date.now = () => t + 31e3;
  assert.equal((await B.start(db, body(), 'https://x.test')).status, 200);
});
test('the lookup itself failing is treated as missing: 503, logged', async () => {
  state = { bookings: [], constraintCheckFails: true };
  unavailable(await B.start(fakeDb(state), body(), 'https://x.test'));
  assert.equal(state.bookings.length, 0);
  assert.ok(errors.some(e => /check failed/i.test(e)));
});
test('the webhook answers 503 when settlement is unavailable, so Paystack retries it', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })], noConstraint: true }; global.__TOJAYD_DB = fakeDb(state);
  try {
    const payload = JSON.stringify({ event: 'charge.success', data: { reference: REF } });
    const sig = crypto.createHmac('sha512', 'sk_test_x').update(payload).digest('hex');
    const req = new EventEmitter(); req.method = 'POST'; req.headers = { 'x-paystack-signature': sig };
    const res = { setHeader() {}, end(b) { this.body = b; } };
    const done = require('../api/paystack')(req, res);
    setImmediate(() => { req.emit('data', Buffer.from(payload)); req.emit('end'); });
    await done;
    assert.equal(res.statusCode, 503); assert.equal(state.bookings[0].status, 'pending_payment');
  } finally { delete global.__TOJAYD_DB; }
});
