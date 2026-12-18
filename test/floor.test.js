'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch, freshBooking } = require('./helpers');
const B = require('../api/_lib/booking');

// A quiet March (no peak season) at least 2 months out, so totals depend only on the weekly/monthly discount and weekends.
function march(dayOffset) {
  const now = new Date(); let y = now.getUTCFullYear(); if (now.getUTCMonth() >= 2) y++;
  return new Date(Date.UTC(y, 2, 3 + dayOffset)).toISOString().slice(0, 10);
}
const book = (stay, nights) => ({ stay, checkIn: march(0), checkOut: march(nights), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true });
let state;
function setup() {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; delete process.env.ICAL_FEEDS; delete process.env.FLOOR_NGN_PER_NIGHT;
  delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE;
  state = { bookings: [] }; global.fetch = fakeFetch(); B._resetFeeds();
  return fakeDb(state);
}
beforeEach(() => {});
afterEach(() => { delete global.fetch; delete process.env.FLOOR_NGN_PER_NIGHT; });

test('2 bedrooms for 7 nights: weekly discount takes it under the floor, refused with 409 below_floor and no hold', async () => {
  const q = setup();
  const r = await B.start(q, book('two', 7), 'https://x.test');
  assert.equal(r.status, 409); assert.equal(r.error, 'below_floor');
  assert.equal(state.bookings.length, 0);
  assert.equal(global.fetch.calls.paystack.length, 0);
});
test('2 bedrooms for 28 nights is also refused', async () => {
  const r = await B.start(setup(), book('two', 28), 'https://x.test');
  assert.equal(r.error, 'below_floor');
});
test('2 bedrooms for 3 nights (no discount) is fine', async () => {
  const r = await B.start(setup(), book('two', 3), 'https://x.test');
  assert.equal(r.status, 200);
});
test('master suite (list rate 60,000, already under the floor) is neither blocked nor raised', async () => {
  const q = setup();
  const r = await B.start(q, book('master', 7), 'https://x.test');
  assert.equal(r.status, 200);
  assert.ok(state.bookings[0].amount < 105000 * 7);
  assert.equal(global.fetch.calls.paystack[0].body.amount, String(state.bookings[0].amount * 100));
});
test('entire home and 3 bedrooms with discounts stay above the floor', async () => {
  assert.equal((await B.start(setup(), book('entire', 28), 'https://x.test')).status, 200);
  assert.equal((await B.start(setup(), book('three', 28), 'https://x.test')).status, 200);
});
test('FLOOR_NGN_PER_NIGHT is configurable', async () => {
  const q = setup(); process.env.FLOOR_NGN_PER_NIGHT = '90000';
  assert.equal((await B.start(q, book('two', 7), 'https://x.test')).status, 200);
});
test('admin payment links are not subject to the floor', async () => {
  const q = setup();
  state.bookings.push(freshBooking({ status: 'payment_link', pay_ref: null, link_token: 'abcdefghijklmnopqrstuv', stay_option: 'two', amount: 50000 }));
  const r = await B.startLink(q, { link: 'abcdefghijklmnopqrstuv', name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test');
  assert.equal(r.status, 200);
});
