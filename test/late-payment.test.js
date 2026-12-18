'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF = 'TJW-AAAAAAAAAAAA';
let state, f;
function setup(bk, others = []) {
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; delete process.env.ICAL_FEEDS;
  state = { bookings: [bk].concat(others) };
  f = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: Number(bk.amount) * 100 } });
  global.fetch = f;
  return fakeDb(state);
}
const other = () => freshBooking({ id: 2, pay_ref: 'TJW-BBBBBBBBBBBB', status: 'paid', check_in: plus(31), check_out: plus(34) });
beforeEach(() => { delete global.fetch; });

test('normal payment is confirmed once: invite made, guest and owner emailed', async () => {
  const q = setup(freshBooking());
  const r = await B.confirm(q, REF);
  assert.equal(r.body.paid, true);
  assert.equal(state.bookings[0].status, 'paid');
  assert.equal(state.invites.length, 1);
  assert.deepEqual(f.calls.emails.map(e => e.to).sort(), ['g@example.com', 'owner@example.com']);
  await B.confirm(q, REF);  // duplicate webhook delivery
  assert.equal(state.invites.length, 1);
  assert.equal(f.calls.emails.length, 2);
});

test('payment after hold expiry with dates still free is confirmed', async () => {
  const q = setup(freshBooking({ hold_until: Date.now() - 1000 }));
  const r = await B.confirm(q, REF);
  assert.equal(r.body.paid, true);
  assert.equal(state.bookings[0].status, 'paid');
});

test('payment when dates clash with another booking becomes refund_due, no invite, no guest email', async () => {
  const q = setup(freshBooking({ hold_until: Date.now() - 1000 }), [other()]);
  const r = await B.confirm(q, REF);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF });
  assert.equal(state.bookings[0].status, 'refund_due');
  assert.ok(state.bookings[0].paid_at);
  assert.match(state.bookings[0].notes, /REFUND: payment received but .* Not confirmed; refund the guest\./);
  assert.equal(state.invites.length, 0);
  assert.deepEqual(f.calls.emails.map(e => e.to), ['owner@example.com']);
  assert.match(f.calls.emails[0].subject, /refund/i);
});

test('payment on a released booking becomes refund_due', async () => {
  const q = setup(freshBooking({ status: 'released' }));
  const r = await B.confirm(q, REF);
  assert.equal(r.body.refundDue, true);
  assert.equal(state.bookings[0].status, 'refund_due');
  assert.equal(state.invites.length, 0);
  assert.equal(f.calls.emails.length, 1);
});

test('payment on a cancelled booking becomes refund_due', async () => {
  const q = setup(freshBooking({ status: 'cancelled' }));
  const r = await B.confirm(q, REF);
  assert.equal(r.body.refundDue, true);
  assert.equal(state.invites.length, 0);
});

test('duplicate delivery of a refund_due payment sends nothing more', async () => {
  const q = setup(freshBooking({ hold_until: Date.now() - 1000 }), [other()]);
  await B.confirm(q, REF);
  const again = await B.confirm(q, REF);
  assert.deepEqual(again.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF });
  assert.equal(f.calls.emails.length, 1);
  assert.equal(state.invites.length, 0);
  assert.equal(f.calls.paystack.length, 1);  // the repeat needed no Paystack verify
});

test('refund_due never blocks dates or appears in the website calendar feed', async () => {
  assert.ok(!B.BLOCKING.includes('refund_due'));
  const q = setup(freshBooking({ status: 'refund_due' }));
  const out = await B.ics(q);
  assert.ok(!out.includes('BEGIN:VEVENT'));
  assert.ok(state.sql.every(s => !s.includes('refund_due')));
  const { set } = await B.blockedNights(q);
  assert.equal(set.size, 0);
});
