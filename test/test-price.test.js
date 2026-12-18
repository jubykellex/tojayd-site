'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch } = require('./helpers');
const B = require('../api/_lib/booking');

function march(dayOffset) {
  const now = new Date(); let y = now.getUTCFullYear(); if (now.getUTCMonth() >= 2) y++;
  return new Date(Date.UTC(y, 2, 3 + dayOffset)).toISOString().slice(0, 10);
}
// 'two' for 7 nights would normally trip the floor; the override must skip that check too.
const body = (extra) => Object.assign({ stay: 'two', checkIn: march(0), checkOut: march(7), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true }, extra);
let state;
function setup(env) {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE;
  Object.keys(env).forEach(k => { if (env[k] !== undefined) process.env[k] = env[k]; });
  state = { bookings: [] }; global.fetch = fakeFetch(); B._resetFeeds();
  return fakeDb(state);
}
afterEach(() => { delete global.fetch; delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE; });

test('preview + TEST_PRICE_OVERRIDE=1 charges 1,000 naira, stores and sends the same amount, skips the floor', async () => {
  const q = setup({ VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1' });
  const r = await B.start(q, body(), 'https://x.test');
  assert.equal(r.status, 200);
  assert.equal(state.bookings[0].amount, 1000);
  assert.equal(global.fetch.calls.paystack[0].body.amount, '100000');   // kobo
  assert.match(state.bookings[0].notes, / \| TEST PRICE \(preview override\)$/);
});
test('a price sent from the browser is ignored', async () => {
  const q = setup({ VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1' });
  await B.start(q, body({ amount: 5, amountNgn: 5, totalNgn: 5 }), 'https://x.test');
  assert.equal(state.bookings[0].amount, 1000);
});
test('the stored 1,000 naira confirms against the webhook verify amount', async () => {
  const q = setup({ VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1' });
  await B.start(q, body(), 'https://x.test');
  const ref = state.bookings[0].pay_ref;
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 100000 } });
  const r = await B.confirm(q, ref);
  assert.equal(r.body.paid, true);
});
for (const [name, env] of [
  ['production with the flag set', { VERCEL_ENV: 'production', TEST_PRICE_OVERRIDE: '1' }],
  ['development with the flag set', { VERCEL_ENV: 'development', TEST_PRICE_OVERRIDE: '1' }],
  ['VERCEL_ENV unset with the flag set', { TEST_PRICE_OVERRIDE: '1' }],
  ['preview without the flag', { VERCEL_ENV: 'preview' }],
  ['preview with the flag "true"', { VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: 'true' }],
  ['preview with the flag "0"', { VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '0' }],
]) {
  test('override is ignored: ' + name + ' (normal price rules apply)', async () => {
    const q = setup(env);
    const r = await B.start(q, body(), 'https://x.test');
    assert.equal(r.status, 409); assert.equal(r.error, 'below_floor');   // normal pricing and the floor still apply
    assert.equal(state.bookings.length, 0);
  });
}
test('the 1,000 naira override is IGNORED when VERCEL_ENV is production, even with TEST_PRICE_OVERRIDE=1 AND a sk_test_ key', async () => {
  const q = setup({ VERCEL_ENV: 'production', TEST_PRICE_OVERRIDE: '1', PAYSTACK_SECRET_KEY: 'sk_test_abc123', ICAL_FEEDS: 'https://feed.test/ok.ics' });   // production needs a configured feed
  assert.equal(process.env.TEST_PRICE_OVERRIDE, '1'); assert.match(process.env.PAYSTACK_SECRET_KEY, /^sk_test_/);   // both "enabling" conditions really are set
  assert.equal(B.testPriceOn(), false);
  global.fetch = fakeFetch({ feeds: { 'https://feed.test/ok.ics': 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' } });
  const stay = 'entire', real = require('../pricing').quote(stay, march(0), march(7), 2).totalNgn;
  const r = await B.start(q, Object.assign(body(), { stay }), 'https://x.test');
  assert.equal(r.status, 200);
  assert.ok(state.bookings[0].amount > 1000, 'charges the real server-calculated price, not 1,000');
  assert.equal(state.bookings[0].amount, real);
  assert.equal(global.fetch.calls.paystack[0].body.amount, String(real * 100));
  assert.ok(!/TEST PRICE/.test(state.bookings[0].notes), 'no TEST PRICE note');
});
test('testPriceOn() is true only for preview + flag "1" + a sk_test_ key', () => {
  const on = env => { ['VERCEL_ENV', 'TEST_PRICE_OVERRIDE', 'PAYSTACK_SECRET_KEY'].forEach(k => delete process.env[k]); Object.assign(process.env, env); return B.testPriceOn(); };
  assert.equal(on({ VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1', PAYSTACK_SECRET_KEY: 'sk_test_x' }), true);
  assert.equal(on({ VERCEL_ENV: 'production', TEST_PRICE_OVERRIDE: '1', PAYSTACK_SECRET_KEY: 'sk_test_x' }), false);
  assert.equal(on({ VERCEL_ENV: 'preview', TEST_PRICE_OVERRIDE: '1', PAYSTACK_SECRET_KEY: 'sk_live_x' }), false);
});
test('override off: the booking carries the real price and no test note', async () => {
  const q = setup({ VERCEL_ENV: 'production', TEST_PRICE_OVERRIDE: '1', ICAL_FEEDS: 'https://feed.test/ok.ics' });   // production needs a configured feed
  global.fetch = fakeFetch({ feeds: { 'https://feed.test/ok.ics': 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' } });
  await B.start(q, Object.assign(body(), { stay: 'entire' }), 'https://x.test');
  assert.ok(state.bookings[0].amount > 1000);
  assert.ok(!/TEST PRICE/.test(state.bookings[0].notes));
});
