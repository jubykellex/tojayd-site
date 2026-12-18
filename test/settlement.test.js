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


// (Simultaneous settlement of overlapping holds is covered against the exclusion constraint in constraint.test.js.)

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
  // The admin page is now the React portal: the same notices live in RegistrationsView.tsx and ui.tsx.
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin-app', 'src', 'views', 'RegistrationsView.tsx'), 'utf8');
  assert.match(src, /TEST PRICE \(preview\)/);
  assert.match(src, /Calendar feed down/);
  assert.match(src, /Overlap: check/);
  assert.match(src, /Check for a double booking/);
  assert.ok(!/\/CHECK\/\.test\(b\.notes/.test(src), 'no bare /CHECK/ test that would mislabel feed-unavailable refunds');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'admin-app', 'src', 'ui.tsx'), 'utf8'), /refund_due/);
});

