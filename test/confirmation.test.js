'use strict';
// N2: one confirmation marker (confirmation_sent_at = lease claim, confirmation_done_at = sent) covers the owner "New paid booking" alert
// and the guest confirmation. A crash after "paid" no longer loses them; the daily cron backfills recent misses. N6: a failed done mark is logged.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF = 'TJW-AAAAAAAAAAAA', LEASE_MS = 10 * 60e3, DAY = 864e5;
let state, errors, realErr;
beforeEach(() => {
  realErr = console.error; errors = []; console.error = (...a) => errors.push(a.join(' '));
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds();
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
});
afterEach(() => { console.error = realErr; delete global.fetch; B._resetFeeds(); });
const ownerMails = () => global.fetch.calls.emails.filter(e => e.to === 'owner@example.com' && /New paid booking/.test(e.subject));
const guestMails = () => global.fetch.calls.emails.filter(e => e.to === 'g@example.com' && /confirmed/.test(e.subject));
function failEmails(sw) {
  const real = global.fetch, f = async (url, init) => (sw.fail && String(url).startsWith('https://api.resend.com')) ? { ok: false, status: 500, text: async () => 'down', json: async () => ({}) } : real(url, init);
  f.calls = real.calls; return f;
}
const paidAgo = (days, over) => freshBooking(Object.assign({ status: 'paid', paid_at: new Date(Date.now() - days * DAY) }, over));

test('a crash after "paid" (at the invite step): the retry sends the owner alert and guest confirmation once, and not again', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })] };
  const db = fakeDb(state); let boom = true;
  const crashing = async (t, p) => { if (boom && /INSERT INTO guest_invites/.test(t)) { boom = false; throw new Error('process died'); } return db(t, p); };
  await assert.rejects(B.confirm(crashing, REF), /process died/);
  assert.equal(state.bookings[0].status, 'paid'); assert.equal(global.fetch.calls.emails.length, 0);
  const r = await B.confirm(db, REF);
  assert.equal(r.body.paid, true); assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
  await B.confirm(db, REF); await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
  assert.ok(state.bookings[0].confirmation_done_at);
});
test('repeat and concurrent deliveries send exactly one owner alert and one guest confirmation', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })] };
  const db = fakeDb(state);
  await Promise.all([B.confirm(db, REF), B.confirm(db, REF), B.confirm(db, REF)]);
  await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
});
test('a failed send releases the claim and the next delivery retries it', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })] };
  const db = fakeDb(state), sw = { fail: true }; global.fetch = failEmails(sw);
  const r = await B.confirm(db, REF);
  assert.equal(r.body.paid, true, 'the guest still sees their booking');
  assert.equal(state.bookings[0].confirmation_sent_at, null); assert.ok(!state.bookings[0].confirmation_done_at);
  sw.fail = false; await B.confirm(db, REF); await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
});
test('a claim whose process died is taken again only after the 10-minute lease', async () => {
  state = { bookings: [paidAgo(0.01, { pay_ref: REF, confirmation_sent_at: Date.now() - 1000, confirmation_done_at: null })] };
  const db = fakeDb(state);
  await B.confirm(db, REF);
  assert.equal(global.fetch.calls.emails.length, 0, 'inside the lease another worker may still be sending');
  state.skewMs = LEASE_MS + 60e3; await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
  state.skewMs = 50 * LEASE_MS; await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1);
});
test('a guest with no email: the owner alert alone completes the confirmation, so it never retries', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF, email: null })] };
  const db = fakeDb(state);
  await B.confirm(db, REF); await B.confirm(db, REF); state.skewMs = 50 * LEASE_MS; await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(global.fetch.calls.emails.length, 1);
  assert.ok(state.bookings[0].confirmation_done_at);
});
test('a retry never sends for a booking that is not settled, or was paid more than 7 days ago', async () => {
  state = { bookings: [paidAgo(8, { id: 1, pay_ref: REF }), freshBooking({ id: 2, pay_ref: 'TJW-BBBBBBBBBBBB', status: 'refund_due', paid_at: new Date(), check_in: plus(60), check_out: plus(63) })] };
  const db = fakeDb(state);
  await B.confirm(db, REF); await B.confirm(db, 'TJW-BBBBBBBBBBBB');
  assert.equal(global.fetch.calls.emails.filter(e => !/refund/i.test(e.subject)).length, 0);
});
test('the owner alert still carries the TEST PRICE note', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF, notes: 'Website booking, 3 nights | TEST PRICE (preview override)' })] };
  await B.confirm(fakeDb(state), REF);
  assert.match(ownerMails()[0].html, /TEST PRICE/);
});

// ---- the daily cron backfill ----
test('cron backfill: sends only for paid website bookings from the last 7 days that lack their confirmation', async () => {
  state = { bookings: [
    paidAgo(1, { id: 1, pay_ref: 'TJW-111111111111', guest_name: 'Recent One' }),
    paidAgo(1, { id: 2, pay_ref: 'TJW-222222222222', check_in: plus(60), check_out: plus(63), status: 'refund_due' }),
    paidAgo(9, { id: 3, pay_ref: 'TJW-333333333333', check_in: plus(70), check_out: plus(73) }),
    paidAgo(2, { id: 4, pay_ref: 'TJW-444444444444', check_in: plus(80), check_out: plus(83), confirmation_sent_at: Date.now(), confirmation_done_at: Date.now() }),
    paidAgo(1, { id: 5, pay_ref: 'TJW-555555555555', check_in: plus(90), check_out: plus(93), channel: 'airbnb' }),
  ] };
  const db = fakeDb(state);
  assert.equal(await B.backfillConfirmations(db), 1);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
  assert.ok(state.invites.some(i => i.booking_id === 1), 'the guest email carries a registration link, so the invite exists');
  assert.equal(await B.backfillConfirmations(db), 0, 'a second run sends nothing');
  assert.equal(ownerMails().length, 1);
});
test('cron backfill: does nothing without the Resend key, and stays quiet when the columns are missing', async () => {
  state = { bookings: [paidAgo(1, { pay_ref: REF })] };
  const db = fakeDb(state);
  delete process.env.RESEND_API_KEY;
  assert.equal(await B.backfillConfirmations(db), 0);
  process.env.RESEND_API_KEY = 're_test'; state.noConfirmationColumns = true;
  assert.equal(await B.backfillConfirmations(db), 0);
  assert.equal(global.fetch.calls.emails.length, 0);
});
test('the cleanup cron handler runs the backfill and reports the count', async () => {
  state = { bookings: [paidAgo(1, { pay_ref: REF })] };
  const db = fakeDb(state);
  global.__TOJAYD_DB = async (t, p) => { try { return await db(t, p); } catch (e) { if (/unexpected SQL/.test(e.message)) return []; throw e; } };
  process.env.CRON_SECRET = 'cron-secret-for-tests';
  try {
    const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
    await require('../api/cleanup')({ method: 'GET', url: '/api/cleanup/', headers: { authorization: 'Bearer cron-secret-for-tests' } }, res);
    assert.equal(res.statusCode, 200); assert.equal(res.body.confirmations, 1);
    assert.equal(ownerMails().length, 1);
  } finally { delete global.__TOJAYD_DB; delete process.env.CRON_SECRET; }
});

// ---- deploy safety ----
test('columns missing (migration not applied): the old behaviour, emails only from the call that settled it', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })], noConfirmationColumns: true };
  const db = fakeDb(state);
  assert.equal((await B.confirm(db, REF)).body.paid, true);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
  await B.confirm(db, REF); await B.confirm(db, REF);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails().length, 1);
});

// ---- N6: a done mark that fails after a successful send ----
test('N6: if the done mark cannot be written the email is not lost: one repeat after the lease, and the failure is logged without personal data', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF })], failDoneMark: true };
  const db = fakeDb(state);
  assert.equal((await B.confirm(db, REF)).body.paid, true);
  assert.equal(ownerMails().length, 1);
  assert.ok(errors.some(e => /DONE MARK FAILED/.test(e) && /repeat/i.test(e)), 'logged loudly');
  assert.ok(!errors.some(e => /g@example\.com|Test Guest/.test(e)), 'no personal data in the log');
  await B.confirm(db, REF); assert.equal(ownerMails().length, 1, 'inside the lease nothing repeats');
  state.skewMs = LEASE_MS + 60e3; state.failDoneMark = false;
  await B.confirm(db, REF); assert.equal(ownerMails().length, 2, 'exactly one repeat after the lease');
  await B.confirm(db, REF); assert.equal(ownerMails().length, 2);
});

test('the migration adds both columns with IF NOT EXISTS and backfills existing paid rows as done', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '2026-12-17c_confirmation_sent.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS confirmation_done_at timestamptz/);
  assert.match(sql, /confirmation_done_at = coalesce\(paid_at, now\(\)\)/);
  assert.match(sql, /status IN \('paid','confirmed','registered'\)/);
});
