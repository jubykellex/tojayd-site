'use strict';
// Fix pass after the Codex review: one guest invite per booking under concurrent deliveries, and owner alerts that are leases
// (a claim that never finished sending can be taken again after 10 minutes; a successful send is never repeated).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF_A = 'TJW-AAAAAAAAAAAA';
const TOKEN = 'L'.repeat(24);
const LEASE_MS = 10 * 60e3;
let state;
beforeEach(() => {
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds();
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
});
afterEach(() => { delete global.fetch; B._resetFeeds(); });
const refundMails = () => global.fetch.calls.emails.filter(e => /refund/i.test(e.subject));
const to = a => global.fetch.calls.emails.filter(e => e.to === a);
function failEmails(on) {
  const real = global.fetch, f = async (url, init) => (on.fail && String(url).startsWith('https://api.resend.com')) ? { ok: false, status: 500, text: async () => 'down', json: async () => ({}) } : real(url, init);
  f.calls = real.calls; return f;
}

// ---- 1. one guest invite per booking ----
test('concurrent deliveries for the same paid reference create exactly one invite and hand out the same link', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF_A })] };
  const db = fakeDb(state);
  const [a, b, c] = await Promise.all([B.confirm(db, REF_A), B.confirm(db, REF_A), B.confirm(db, REF_A)]);
  assert.equal(state.invites.length, 1);
  assert.equal(a.body.register, b.body.register); assert.equal(b.body.register, c.body.register);
  assert.ok(a.body.register.endsWith(state.invites[0].token));
  assert.equal(to('g@example.com').length, 1, 'the guest email is tied to the call that settled it');
});
test('the invite insert uses ON CONFLICT DO NOTHING, so a lost race never raises', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF_A })] };
  await B.confirm(fakeDb(state), REF_A);
  assert.ok(state.sql.some(t => /INSERT INTO guest_invites/.test(t) && /ON CONFLICT DO NOTHING/.test(t)));
});
test('before the unique index exists the code still works: one booking, one invite, a usable link', async () => {
  state = { bookings: [freshBooking({ pay_ref: REF_A })], noInviteIndex: true };
  const db = fakeDb(state);
  const r = await B.confirm(db, REF_A);
  assert.equal(r.body.paid, true); assert.equal(state.invites.length, 1);
  await B.confirm(db, REF_A);
  assert.equal(state.invites.length, 1, 'sequential repeats still reuse the invite');
});
test('the migration adds the partial unique index and the lease columns, and is re-runnable', () => {
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'db', 'migrations');
  const all = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.match(all, /CREATE UNIQUE INDEX IF NOT EXISTS \w+\s+ON guest_invites \(booking_id\) WHERE booking_id IS NOT NULL/);
  assert.match(all, /ADD COLUMN IF NOT EXISTS refund_alert_done_at/);
  assert.match(all, /ADD COLUMN IF NOT EXISTS duplicate_alert_done_at/);
});

// ---- 2. refund alert lease ----
test('refund alert: a claim whose process stopped before sending is taken again after the lease, and sent exactly once', async () => {
  // refund_due, claimed 1 second ago, nothing sent, nothing marked done: the process died between claim and send.
  state = { bookings: [freshBooking({ status: 'refund_due', refund_alert_sent_at: Date.now() - 1000, refund_alert_done_at: null })] };
  const db = fakeDb(state);
  await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 0, 'inside the lease another worker may still be sending');
  state.skewMs = LEASE_MS + 60e3;
  await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1, 'after the lease the alert goes out');
  assert.ok(state.bookings[0].refund_alert_done_at, 'and is marked done');
  state.skewMs = 3 * LEASE_MS; await B.confirm(db, REF_A);
  state.skewMs = 30 * LEASE_MS; await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1, 'never repeated');
});
test('refund alert: a successful send is never repeated, even long after the lease', async () => {
  state = { bookings: [freshBooking({ status: 'released' })] };
  const db = fakeDb(state);
  await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1);
  assert.ok(state.bookings[0].refund_alert_done_at);
  for (const m of [1, 11, 120]) { state.skewMs = m * 60e3; await B.confirm(db, REF_A); }
  assert.equal(refundMails().length, 1);
});
test('refund alert: a failed send releases the claim at once (no wait for the lease) and the retry sends once', async () => {
  state = { bookings: [freshBooking({ status: 'released' })] };
  const db = fakeDb(state), sw = { fail: true };
  global.fetch = failEmails(sw);
  await B.confirm(db, REF_A);
  assert.equal(state.bookings[0].refund_alert_sent_at, null); assert.ok(!state.bookings[0].refund_alert_done_at);
  sw.fail = false; await B.confirm(db, REF_A); await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1);
});
test('refund alert: concurrent deliveries still send one', async () => {
  state = { bookings: [freshBooking({ status: 'released' })] };
  const db = fakeDb(state);
  await Promise.all([B.confirm(db, REF_A), B.confirm(db, REF_A), B.confirm(db, REF_A)]);
  assert.equal(refundMails().length, 1);
});
test('refund alert: lease column missing but refund_alert_sent_at present: the previous claim-once behaviour', async () => {
  state = { bookings: [freshBooking({ status: 'released' })], noDoneColumn: true };
  const db = fakeDb(state);
  await B.confirm(db, REF_A); state.skewMs = 60 * LEASE_MS; await B.confirm(db, REF_A);
  assert.equal(state.bookings[0].status, 'refund_due'); assert.equal(refundMails().length, 1);
});
test('refund alert: neither column present: one alert from the call that made the change', async () => {
  state = { bookings: [freshBooking({ status: 'released' })], noAlertColumn: true, noDoneColumn: true };
  const db = fakeDb(state);
  await B.confirm(db, REF_A); await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1);
});

// ---- 2b. extra-payment alert lease ----
const linkBooking = () => freshBooking({ id: 7, status: 'payment_link', link_token: TOKEN, pay_ref: null, guest_name: null, email: null, phone: null, hold_until: null });
const attempt = async db => { const r = await B.startLink(db, { link: TOKEN, name: 'Link Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test'); assert.equal(r.status, 200); return r.body.ref; };
async function paidWithExtra() {
  state = { bookings: [linkBooking()] };
  const db = fakeDb(state);
  const ref1 = await attempt(db), ref2 = await attempt(db);
  await B.confirm(db, ref1);
  return { db, ref1, ref2 };
}
test('extra payment alert: a claim that never finished is taken again after the lease and sent once', async () => {
  const { db, ref2 } = await paidWithExtra();
  state.payRefs.find(r => r.ref === ref2).duplicate_flagged_at = Date.now() - 1000;   // claimed, the process died before sending
  await B.confirm(db, ref2);
  assert.equal(refundMails().length, 0, 'inside the lease');
  state.skewMs = LEASE_MS + 60e3; await B.confirm(db, ref2);
  assert.equal(refundMails().length, 1);
  assert.match(state.bookings[0].notes, /EXTRA PAYMENT/);
  state.skewMs = 50 * LEASE_MS; await B.confirm(db, ref2);
  assert.equal(refundMails().length, 1);
});
test('extra payment alert: a successful send is never repeated after the lease', async () => {
  const { db, ref2 } = await paidWithExtra();
  await B.confirm(db, ref2);
  assert.equal(refundMails().length, 1);
  assert.ok(state.payRefs.find(r => r.ref === ref2).duplicate_alert_done_at);
  for (const m of [11, 200]) { state.skewMs = m * 60e3; await B.confirm(db, ref2); }
  assert.equal(refundMails().length, 1);
  assert.equal(state.bookings[0].notes.split('EXTRA PAYMENT').length - 1, 1, 'note written once');
});
test('extra payment alert: without the done column it still alerts once', async () => {
  const { db, ref2 } = await paidWithExtra();
  state.noDoneColumn = true;
  await B.confirm(db, ref2); state.skewMs = 60 * LEASE_MS; await B.confirm(db, ref2);
  assert.equal(refundMails().length, 1);
});
