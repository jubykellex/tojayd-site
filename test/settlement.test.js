'use strict';
// Settlement safety: simultaneous confirmations, unconfirmable availability, and the amount actually paid.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF_A = 'TJW-AAAAAAAAAAAA', REF_B = 'TJW-BBBBBBBBBBBB';
const FEED = 'https://feed.test/a.ics';
const CHECK_NOTE = 'REFUND/CHECK: availability could not be confirmed (calendar feed unavailable)';
let state;
function env(feeds) {
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; delete process.env.ICAL_FEEDS; delete process.env.FEED_MAX_AGE_MINUTES;
  B._resetFeeds();
  global.fetch = fakeFetch({ feeds: feeds || {}, verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
}
beforeEach(() => { delete global.fetch; });
afterEach(() => { delete global.fetch; delete process.env.ICAL_FEEDS; B._resetFeeds(); });

// Pause a database function just before it runs a statement matching each regex, so tests can interleave two settlements.
function gate(q, res) {
  const gates = res.map(re => { const g = { re }; g.reached = new Promise(r => { g.reach = r; }); g.open = new Promise(r => { g.release = r; }); return g; });
  const wrapped = async (text, p) => { const g = gates.find(x => x.re.test(text)); if (g) { g.reach(); await g.open; } return q(text, p); };
  wrapped.gates = gates; return wrapped;
}

// ---- 1. two overlapping expired holds paid at the same moment ----
test('simultaneous confirmations of two overlapping expired holds: the earlier stays paid, the later becomes refund_due', async () => {
  env();
  const a = freshBooking({ id: 1, pay_ref: REF_A, hold_until: Date.now() - 1000, check_in: plus(30), check_out: plus(33) });
  const b = freshBooking({ id: 2, pay_ref: REF_B, hold_until: Date.now() - 1000, check_in: plus(31), check_out: plus(34), guest_name: 'Second Guest', email: 'b@example.com' });
  state = { bookings: [a, b] };
  const db = fakeDb(state);
  const PAID = /UPDATE bookings SET status = 'paid'/, RECHECK = /SELECT id, paid_at FROM bookings/;
  const qa = gate(db, [PAID, RECHECK]), qb = gate(db, [PAID, RECHECK]);
  const [ua, ra] = qa.gates, [ub, rb] = qb.gates;
  const pa = B.confirm(qa, REF_A), pb = B.confirm(qb, REF_B);
  await Promise.all([ua.reached, ub.reached]);       // both passed the clash check seeing nothing
  ua.release(); await ra.reached;                    // A marks itself paid, pauses before re-checking
  await new Promise(r => setTimeout(r, 5));          // make B's paid_at strictly later
  ub.release(); await rb.reached;                    // B marks itself paid too: both are now 'paid'
  assert.deepEqual(state.bookings.map(x => x.status), ['paid', 'paid']);
  ra.release(); rb.release();
  const [resA, resB] = await Promise.all([pa, pb]);
  assert.equal(resA.body.paid, true);
  assert.equal(resB.body.refundDue, true);
  assert.deepEqual(state.bookings.map(x => x.status), ['paid', 'refund_due']);
  assert.match(state.bookings[1].notes, /REFUND: payment received but .*Not confirmed; refund the guest\./);
  assert.deepEqual(state.invites.map(i => i.booking_id), [1]);
  const to = f => global.fetch.calls.emails.filter(e => e.to === f);
  assert.equal(to('b@example.com').length, 0, 'later guest gets no confirmation');
  assert.equal(to('g@example.com').length, 1, 'earlier guest is confirmed once');
  assert.equal(global.fetch.calls.emails.filter(e => /refund/i.test(e.subject)).length, 1, 'one owner refund alert');
});

// ---- 2. availability cannot be confirmed at settlement time ----
const feedCases = [
  ['a feed fails', { [FEED]: new Error('boom') }],
  ['a feed returns an HTTP error', { [FEED]: { status: 500 } }],
  ['a feed is not an iCalendar file', { [FEED]: '<html>nope</html>' }],
];
for (const [name, feeds] of feedCases) {
  test('settlement while ' + name + ': refund_due with the CHECK note, no invite, no guest email, one owner alert, idempotent', async () => {
    env(feeds); process.env.ICAL_FEEDS = FEED;
    state = { bookings: [freshBooking({ pay_ref: REF_A })] };
    const q = fakeDb(state);
    const r = await B.confirm(q, REF_A);
    assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF_A });
    assert.equal(state.bookings[0].status, 'refund_due');
    assert.ok(state.bookings[0].notes.includes(CHECK_NOTE));
    assert.equal(state.invites.length, 0);
    assert.deepEqual(global.fetch.calls.emails.map(e => e.to), ['owner@example.com']);
    assert.match(global.fetch.calls.emails[0].html, /calendar/i);
    assert.match(global.fetch.calls.emails[0].html, /refund/i);
    await B.confirm(q, REF_A); await B.confirm(q, REF_A);   // repeated webhook deliveries
    assert.equal(global.fetch.calls.emails.length, 1);
    assert.equal(state.invites.length, 0);
    assert.equal(state.bookings[0].notes.split(CHECK_NOTE).length - 1, 1, 'note written once');
  });
}
test('settlement with every feed healthy still confirms normally', async () => {
  env({ [FEED]: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' }); process.env.ICAL_FEEDS = FEED;
  state = { bookings: [freshBooking({ pay_ref: REF_A })] };
  const r = await B.confirm(fakeDb(state), REF_A);
  assert.equal(r.body.paid, true); assert.equal(state.invites.length, 1);
});

// ---- 4. the amount actually paid (preview test price) ----
test('test-price booking: emails and response show 1,000 naira, the booking note marks the test price', async () => {
  env(); process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; process.env.VERCEL_ENV = 'preview'; process.env.TEST_PRICE_OVERRIDE = '1';
  state = { bookings: [] };
  const q = fakeDb(state);
  const body = { stay: 'entire', checkIn: plus(30), checkOut: plus(33), guests: 2, name: 'Test Guest', email: 'g@example.com', phone: '08000000000', agree: true };
  await B.start(q, body, 'https://x.test');
  delete process.env.VERCEL_ENV; delete process.env.TEST_PRICE_OVERRIDE;
  const ref = state.bookings[0].pay_ref;
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 100000 } });
  const r = await B.confirm(q, ref);
  assert.equal(r.body.amountNgn, 1000);
  assert.match(state.bookings[0].notes, /TEST PRICE/);
  const mails = global.fetch.calls.emails;
  assert.equal(mails.length, 2);
  for (const m of mails) { assert.ok(m.html.includes('₦1,000'), m.to + ' shows ₦1,000'); assert.ok(!/₦[1-9]\d{2},\d{3}/.test(m.html), m.to + ' shows no full price'); }
  assert.match(mails.find(m => m.to === 'owner@example.com').html, /TEST PRICE/);
});
test('admin bookings list marks test-price rows and does not call a refund_due row a date clash', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin', 'admin.js'), 'utf8');
  assert.match(src, /TEST PRICE/);
  assert.ok(!/\/CHECK\/\.test\(b\.notes/.test(src), 'no bare /CHECK/ test that would mislabel feed-unavailable refunds');
});
