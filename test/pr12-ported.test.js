'use strict';
// Tests ported from PR #12 (availability.test.js, pricing-floor.test.js, webhook.test.js), rewritten for main's booking flow
// (api/_lib/booking.js, pricing.js, api/paystack.js). Where main already had the same test it is NOT repeated:
//   * bad/missing signature -> 401 before any change, good signature confirms, amount mismatch -> 409: test/guards.test.js
// SKIPPED on purpose (PR #12-only features): promo codes, the length-of-stay discount-off flag and header text, the floor "clipping" mode
// (main refuses with below_floor instead; M3 is undecided and unchanged), and live-key refusal at startup.
// NOT ported: PR #12 skips VEVENTs with STATUS:CANCELLED. Main blocks them, which is the safe side; a test below pins that.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto'), { EventEmitter } = require('events');
const P = require('../pricing');
const B = require('../api/_lib/booking');
const { fakeDb, fakeFetch, freshBooking } = require('./helpers');

const REF = 'TJW-AAAAAAAAAAAA';
let state;
beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE; B._resetFeeds();
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
});
afterEach(() => { delete global.fetch; delete global.__TOJAYD_DB; B._resetFeeds(); });

// ---- ICS end-date exclusivity (check-out day is not blocked) ----
test('ICS: an event blocks its nights and the DTEND (check-out) day is not included', () => {
  const text = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261226', 'END:VEVENT', 'END:VCALENDAR'].join('\n');
  const events = B.parseIcs(text);
  assert.equal(events.length, 1);
  assert.deepEqual(B.nightsOf(events[0].s, events[0].e), ['2026-12-24', '2026-12-25']);
});
test('ICS: a stay that starts on another event\'s check-out day is not blocked by it', () => {
  const nights = new Set(B.nightsOf('2026-12-24', '2026-12-26'));
  assert.equal(B.clash(nights, '2026-12-26', '2026-12-28'), false);
  assert.equal(B.clash(nights, '2026-12-25', '2026-12-27'), true);
});
test('ICS: a STATUS:CANCELLED event still blocks (main is conservative; PR #12 skipped it)', () => {
  const text = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'STATUS:CANCELLED', 'DTSTART;VALUE=DATE:20261228', 'DTEND;VALUE=DATE:20261230', 'END:VEVENT', 'END:VCALENDAR'].join('\n');
  assert.equal(B.parseIcs(text).length, 1);
});

// ---- pricing: Peak B counts toward the weekly threshold and is not discounted ----
const sums = (stay, a, b) => { const q = P.quote(stay, a, b); return { q, sub: q.perNight.reduce((s, n) => s + n.ngn, 0), elig: q.perNight.reduce((s, n) => s + (n.peakB ? 0 : n.ngn), 0) }; };
const round500 = n => Math.round(n / 500) * 500;
test('pricing: 24 Dec to 2 Jan nights count toward the 7 nights but are not discounted', () => {
  const { q, sub, elig } = sums('entire', '2026-12-20', '2026-12-27');
  assert.equal(q.nights, 7);
  assert.ok(q.perNight.some(n => n.peakB), 'the stay includes Peak B nights');
  assert.ok(elig < sub, 'some nights are ineligible');
  assert.equal(q.discountPct, 0.1, 'the weekly discount applies because all 7 nights count');
  assert.equal(q.totalNgn, sub - round500(elig * 0.10), 'the 10% is taken from the eligible nights only');
  assert.ok(q.totalNgn > sub * 0.9, 'so the saving is smaller than 10% of the whole');
});
test('pricing: a stay made only of Peak B nights gets no discount even at 7 nights', () => {
  const { q, sub } = sums('entire', '2026-12-26', '2027-01-02');
  assert.equal(q.nights, 7); assert.ok(q.perNight.every(n => n.peakB));
  assert.equal(q.totalNgn, sub);
});
test('pricing: 28 nights take 20%, not 10% on top', () => {
  const { q, elig } = sums('entire', '2027-03-01', '2027-03-29');
  assert.equal(q.nights, 28); assert.equal(q.discountPct, 0.2);
  const { sub } = sums('entire', '2027-03-01', '2027-03-29');
  assert.equal(q.totalNgn, sub - round500(elig * 0.20));
  assert.ok(q.totalNgn >= 105000 * 28);
});
test('pricing: minimum stay is 2 nights, in the calculator and at checkout', async () => {
  const one = P.quote('entire', '2027-03-01', '2027-03-02');
  assert.equal(one.ok, false); assert.match(one.error, /Minimum stay is 2/);
  state = { bookings: [] };
  const r = await B.start(fakeDb(state), { stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-02', guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test');
  assert.equal(r.status, 400); assert.equal(r.error, 'bad_quote'); assert.equal(state.bookings.length, 0);
});

// ---- checkout: the master suite is not raised to the floor, and the browser's amount is ignored ----
const checkout = over => Object.assign({ stay: 'master', checkIn: '2027-03-01', checkOut: '2027-03-08', guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, over);
test('checkout: a master suite week (list rate already under the floor) is charged the calculated price, not raised', async () => {
  state = { bookings: [] };
  const r = await B.start(fakeDb(state), checkout(), 'https://x.test');
  assert.equal(r.status, 200);
  const want = P.quote('master', '2027-03-01', '2027-03-08', 2).totalNgn;
  assert.equal(state.bookings[0].amount, want);
  assert.ok(want < 105000 * 7, 'under the nightly floor, and left alone');
  assert.equal(global.fetch.calls.paystack[0].body.amount, String(want * 100));
});
test('checkout: a price sent from the browser is ignored; the server price is stored and charged', async () => {
  state = { bookings: [] };
  const r = await B.start(fakeDb(state), checkout({ stay: 'entire', checkOut: '2027-03-03', amount: 5, amountNgn: 5, totalNgn: 5, total: 5 }), 'https://x.test');
  assert.equal(r.status, 200);
  assert.equal(state.bookings[0].amount, 350000);
  assert.equal(global.fetch.calls.paystack[0].body.amount, '35000000');
});

// ---- webhook ----
const sign = raw => crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
function deliver(raw, sig) {
  const req = new EventEmitter(); req.method = 'POST'; req.headers = { 'x-paystack-signature': sig };
  const res = { setHeader() {}, end(b) { this.body = b; } };
  const run = require('../api/paystack')(req, res).then(() => res);
  setImmediate(() => { req.emit('data', Buffer.from(raw)); req.emit('end'); });
  return run;
}
const EVENT = JSON.stringify({ event: 'charge.success', data: { reference: REF } });
test('webhook: the signature is HMAC-SHA512 over the raw body: one changed byte, a truncated or empty signature all fail', () => {
  const good = sign(EVENT);
  assert.equal(B.signatureOk(Buffer.from(EVENT), good), true);
  assert.equal(B.signatureOk(Buffer.from(EVENT + ' '), good), false);
  assert.equal(B.signatureOk(Buffer.from(EVENT), good.slice(0, -1) + (good.endsWith('a') ? 'b' : 'a')), false);
  assert.equal(B.signatureOk(Buffer.from(EVENT), good.slice(0, -1)), false);
  assert.equal(B.signatureOk(Buffer.from(EVENT), ''), false);
  assert.equal(B.signatureOk(Buffer.from(EVENT), undefined), false);
  assert.equal(good.length, 128, 'sha512 hex');
});
test('webhook: a bad signature never reaches the database', async () => {
  global.__TOJAYD_DB = async () => { throw new Error('should not query'); };
  const res = await deliver(EVENT, 'nope');
  assert.equal(res.statusCode, 401); assert.equal(JSON.parse(res.body).error, 'bad_signature');
});
test('webhook: charge.success is applied once; a second delivery sends no second email and makes no second invite', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })] }; global.__TOJAYD_DB = fakeDb(state);
  const first = await deliver(EVENT, sign(EVENT)), second = await deliver(EVENT, sign(EVENT));
  assert.equal(first.statusCode, 200); assert.equal(second.statusCode, 200);
  assert.equal(state.bookings[0].status, 'paid');
  assert.equal(state.invites.length, 1);
  assert.equal(global.fetch.calls.emails.filter(e => e.to === 'g@example.com').length, 1);
  assert.equal(global.fetch.calls.emails.filter(e => e.to === 'owner@example.com').length, 1);
});
test('webhook: a mismatched Paystack amount does not mark the booking paid, even though the event is acknowledged', async () => {
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 50 } });
  state = { bookings: [freshBooking({ pay_ref: REF })] }; global.__TOJAYD_DB = fakeDb(state);
  const res = await deliver(EVENT, sign(EVENT));
  assert.equal(res.statusCode, 200);
  assert.equal(state.bookings[0].status, 'pending_payment');
  assert.equal(state.invites.length, 0); assert.equal(global.fetch.calls.emails.length, 0);
});
