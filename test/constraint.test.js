'use strict';
// Settlement against the database exclusion constraint bookings_no_overlap (B1, B2, H1) and payment-reference lookup (H2).
// The in-memory stand-in raises SQLSTATE 23P01 exactly where Postgres would.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeDb, fakeFetch, freshBooking, plus } = require('./helpers');
const B = require('../api/_lib/booking');

const REF_A = 'TJW-AAAAAAAAAAAA', REF_B = 'TJW-BBBBBBBBBBBB';
let state;
function env(verify) {
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; delete process.env.FEED_MAX_AGE_MINUTES; B._resetFeeds();
  global.fetch = fakeFetch({ verify: verify || { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
}
beforeEach(() => env());
afterEach(() => { delete global.fetch; delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds(); });

// Pause a database function just before it runs a statement matching each regex, so tests can interleave two settlements.
function gate(q, res) {
  const gates = res.map(re => { const g = { re }; g.reached = new Promise(r => { g.reach = r; }); g.open = new Promise(r => { g.release = r; }); return g; });
  const wrapped = async (text, p) => { const g = gates.find(x => x.re.test(text)); if (g) { g.reach(); await g.open; } return q(text, p); };
  wrapped.gates = gates; return wrapped;
}
const PAID = /UPDATE bookings SET status = 'paid'/;
const refundMails = () => global.fetch.calls.emails.filter(e => /refund/i.test(e.subject));
const to = a => global.fetch.calls.emails.filter(e => e.to === a);
const statuses = () => state.bookings.map(b => b.id + ':' + b.status).join(' ');

// ---- B1: the lower id settles SECOND (and paid_at would tie to the millisecond) ----
test('B1: the higher id settles first, the lower id second: exactly one stays paid, the other is refund_due', async () => {
  const lo = freshBooking({ id: 1, pay_ref: REF_B, hold_until: Date.now() - 1000, check_in: plus(31), check_out: plus(34), guest_name: 'Low Id', email: 'lo@example.com' });
  const hi = freshBooking({ id: 2, pay_ref: REF_A, hold_until: Date.now() - 1000, check_in: plus(30), check_out: plus(33) });
  state = { bookings: [lo, hi] };
  const db = fakeDb(state), qHi = gate(db, [PAID]), qLo = gate(db, [PAID]);
  const pHi = B.confirm(qHi, REF_A), pLo = B.confirm(qLo, REF_B);
  await Promise.all([qHi.gates[0].reached, qLo.gates[0].reached]);   // both passed the clash check seeing nothing
  qHi.gates[0].release(); const rHi = await pHi;                     // the higher id settles first
  qLo.gates[0].release(); const rLo = await pLo;                     // the lower id settles second and hits the constraint
  assert.equal(rHi.body.paid, true);
  assert.deepEqual(rLo.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF_B });
  assert.equal(statuses(), '1:refund_due 2:paid');
  assert.deepEqual(state.invites.map(i => i.booking_id), [2]);
  assert.equal(to('lo@example.com').length, 0, 'the refunded guest gets no confirmation');
  assert.equal(refundMails().length, 1);
  await B.confirm(db, REF_B);                                        // repeat delivery
  assert.equal(refundMails().length, 1);
});

test('B1: the constraint is house-wide: different stay options still clash', async () => {
  const a = freshBooking({ id: 1, pay_ref: REF_A, stay_option: 'master', hold_until: Date.now() - 1000 });
  const b = freshBooking({ id: 2, pay_ref: REF_B, stay_option: 'entire', hold_until: Date.now() - 1000, check_in: plus(32), check_out: plus(36) });
  state = { bookings: [a, b] };
  const db = fakeDb(state), qa = gate(db, [PAID]), qb = gate(db, [PAID]);
  const pa = B.confirm(qa, REF_A), pb = B.confirm(qb, REF_B);
  await Promise.all([qa.gates[0].reached, qb.gates[0].reached]);
  qa.gates[0].release(); await pa; qb.gates[0].release(); const rb = await pb;
  assert.equal(rb.body.refundDue, true);
  assert.equal(statuses(), '1:paid 2:refund_due');
});

test('adjacent stays (check-out day equals the next check-in) both settle', async () => {
  const a = freshBooking({ id: 1, pay_ref: REF_A, check_in: plus(30), check_out: plus(33) });
  const b = freshBooking({ id: 2, pay_ref: REF_B, check_in: plus(33), check_out: plus(36) });
  state = { bookings: [a, b] };
  const db = fakeDb(state);
  assert.equal((await B.confirm(db, REF_A)).body.paid, true);
  assert.equal((await B.confirm(db, REF_B)).body.paid, true);
  assert.equal(statuses(), '1:paid 2:paid');
});

// ---- B2: a failure after the UPDATE, then a retry ----
test('B2: the invite step fails after the UPDATE to paid; the retry settles the same booking and never a clashing one', async () => {
  const a = freshBooking({ id: 1, pay_ref: REF_A, hold_until: Date.now() - 1000 });
  const b = freshBooking({ id: 2, pay_ref: REF_B, hold_until: Date.now() - 1000, check_in: plus(31), check_out: plus(34), guest_name: 'Second', email: 'b@example.com' });
  state = { bookings: [a, b] };
  const db = fakeDb(state);
  let boom = true;
  const flaky = async (t, p) => { if (boom && /INSERT INTO guest_invites/.test(t)) { boom = false; throw new Error('function timed out'); } return db(t, p); };
  await assert.rejects(B.confirm(flaky, REF_A), /timed out/);
  assert.equal(statuses(), '1:paid 2:pending_payment');
  // The clashing booking now tries to settle: the clash check refuses it
  const rb = await B.confirm(flaky, REF_B);
  assert.equal(rb.body.refundDue, true);
  const ra = await B.confirm(flaky, REF_A);                         // Paystack retries the first webhook
  assert.equal(ra.body.paid, true);
  assert.equal(statuses(), '1:paid 2:refund_due');
  assert.deepEqual(state.invites.map(i => i.booking_id), [1]);
});

test('B2: both clash checks passed, the second UPDATE is refused by the database, the second guest is never reported paid', async () => {
  const a = freshBooking({ id: 1, pay_ref: REF_A, hold_until: Date.now() - 1000 });
  const b = freshBooking({ id: 2, pay_ref: REF_B, hold_until: Date.now() - 1000, check_in: plus(31), check_out: plus(34) });
  state = { bookings: [a, b] };
  const db = fakeDb(state), qb = gate(db, [PAID]);
  const pb = B.confirm(qb, REF_B); await qb.gates[0].reached;
  await B.confirm(db, REF_A);                                       // A settles meanwhile
  qb.gates[0].release();
  const rb = await pb;
  assert.equal(rb.body.paid, false);
  assert.equal(rb.body.refundDue, true);
  assert.equal(statuses(), '1:paid 2:refund_due');
});

test('a deadlock that never clears is not treated as a clash: fail closed (503), still pending_payment, no refund', async () => {
  // F5: was "rethrows". A 40P01 is retried once; if it repeats we cannot tell why, so we answer 5xx (Paystack retries) and change nothing.
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state);
  const broken = async (t, p) => { if (PAID.test(t)) throw sqlErr('40P01', 'deadlock detected'); return db(t, p); };
  const r = await B.confirm(broken, REF_A);
  assert.equal(r.status, 503);
  assert.equal(r.error, 'settlement_pending');
  assert.equal(state.bookings[0].status, 'pending_payment');
  assert.equal(refundMails().length, 0);
});

// ---- F5: a deadlock (40P01) or serialization failure (40001) on the settlement UPDATE is retried once ----
const sqlErr = (code, msg) => { const e = new Error(msg || 'db error'); e.code = code; return e; };
// Fail the first N settlement UPDATEs with the given error (optionally running a side effect first), then pass through. Counts attempts.
function failPaid(db, errs, before) {
  const q = async (t, p) => {
    if (PAID.test(t)) { const i = q.attempts++; if (i < errs.length) { if (before && i === 0) before(); throw errs[i]; } }
    return db(t, p);
  };
  q.attempts = 0; return q;
}
const rivalPaid = rivalId => () => { state.bookings.find(b => b.id === rivalId).status = 'paid'; };   // the other guest settled while our UPDATE was aborted
const RIVAL = () => freshBooking({ id: 1, pay_ref: REF_A, hold_until: Date.now() - 1000, check_in: plus(30), check_out: plus(33), guest_name: 'Rival', email: 'rival@example.com' });
const LOSER = () => freshBooking({ id: 2, pay_ref: REF_B, hold_until: Date.now() - 1000, check_in: plus(31), check_out: plus(34), guest_name: 'Loser', email: 'loser@example.com' });

for (const code of ['40P01', '40001']) {
  test('F5: ' + code + ' then the retry hits the overlap constraint: refund_due now, refund reply, one alert, no invite', async () => {
    const rival = RIVAL(); rival.status = 'pending_payment';
    state = { bookings: [rival, LOSER()] };
    const db = fakeDb(state), q = failPaid(db, [sqlErr(code, 'while checking exclusion constraint on tuple in relation "bookings"')], rivalPaid(1));
    const r = await B.confirm(q, REF_B);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF_B });
    assert.equal(q.attempts, 2);
    assert.equal(statuses(), '1:paid 2:refund_due');
    assert.equal(state.invites.length, 0);
    assert.equal(refundMails().length, 1);
    assert.equal(to('loser@example.com').length, 0);
    assert.match(state.bookings[1].notes, /another booking for the same dates was confirmed at the same moment/);
  });

  test('F5: ' + code + ' then the retry succeeds: paid as normal, invite and confirmation, no refund mail', async () => {
    state = { bookings: [freshBooking()] };
    const db = fakeDb(state), q = failPaid(db, [sqlErr(code)]);
    const r = await B.confirm(q, REF_A);
    assert.equal(r.status, 200);
    assert.equal(r.body.paid, true);
    assert.equal(q.attempts, 2);
    assert.equal(state.bookings[0].status, 'paid');
    assert.equal(state.invites.length, 1);
    assert.equal(refundMails().length, 0);
    assert.equal(to('g@example.com').length, 1, 'the guest gets their confirmation');
  });

  test('F5: ' + code + ' twice: fail closed with 503, never refund_due, still pending_payment, no alert', async () => {
    state = { bookings: [freshBooking()] };
    const db = fakeDb(state), q = failPaid(db, [sqlErr(code), sqlErr(code)]);
    const r = await B.confirm(q, REF_A);
    assert.equal(r.status, 503);
    assert.equal(r.error, 'settlement_pending');
    assert.equal(q.attempts, 2, 'the settlement UPDATE is attempted at most twice');
    assert.equal(state.bookings[0].status, 'pending_payment');
    assert.equal(state.invites.length, 0);
    assert.equal(refundMails().length, 0);
  });
}

test('F5: 40P01 then the retry updates 0 rows because the row changed meanwhile: the existing re-read logic applies', async () => {
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state);
  const q = failPaid(db, [sqlErr('40P01')], () => { state.bookings[0].status = 'cancelled'; });
  const r = await B.confirm(q, REF_A);
  assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF_A });
  assert.equal(state.bookings[0].status, 'refund_due');
  assert.equal(q.attempts, 2);
  assert.equal(refundMails().length, 1);
});

test('F5: 40P01 then the retry updates 0 rows and the row is already paid by this reference: reported as settled, not as new', async () => {
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state);
  const q = failPaid(db, [sqlErr('40P01')], () => { Object.assign(state.bookings[0], { status: 'paid', pay_ref: REF_A }); });
  const r = await B.confirm(q, REF_A);
  assert.equal(r.status, 200);
  assert.equal(r.body.paid, true);
  assert.equal(refundMails().length, 0);
});

for (const [name, mk] of [['57014 (statement timeout)', () => sqlErr('57014', 'canceling statement due to statement timeout')], ['a plain Error', () => new Error('socket closed')]]) {
  test('F5: 40P01 then the retry fails with ' + name + ': rethrown, booking stays pending_payment', async () => {
    state = { bookings: [freshBooking()] };
    const db = fakeDb(state), q = failPaid(db, [sqlErr('40P01'), mk()]);
    const err = mk();
    await assert.rejects(B.confirm(q, REF_A), e => e.message === err.message);
    assert.equal(q.attempts, 2);
    assert.equal(state.bookings[0].status, 'pending_payment');
    assert.equal(refundMails().length, 0);
  });
}

test('F5: an unrelated database error on the first attempt is rethrown without a retry', async () => {
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state), q = failPaid(db, [sqlErr('57014', 'canceling statement due to statement timeout')]);
  await assert.rejects(B.confirm(q, REF_A), /statement timeout/);
  assert.equal(q.attempts, 1);
  assert.equal(state.bookings[0].status, 'pending_payment');
  assert.equal(refundMails().length, 0);
});

test('the overlap error is recognised by constraint name or message when the code is missing', async () => {
  for (const mk of [() => { const e = new Error('x'); e.constraint = 'bookings_no_overlap'; return e; },
                    () => new Error('conflicting key value violates exclusion constraint "bookings_no_overlap"')]) {
    state = { bookings: [freshBooking()] };
    const db = fakeDb(state);
    const q = async (t, p) => { if (PAID.test(t)) throw mk(); return db(t, p); };
    const r = await B.confirm(q, REF_A);
    assert.equal(r.body.refundDue, true);
    assert.equal(state.bookings[0].status, 'refund_due');
  }
});

// ---- H1: released or cancelled between the read and the UPDATE ----
for (const dead of ['released', 'cancelled']) {
  test('H1: booking becomes ' + dead + ' between the read and the UPDATE: refund_due, never paid:true, no invite', async () => {
    state = { bookings: [freshBooking()] };
    const db = fakeDb(state), q = gate(db, [PAID]);
    const p = B.confirm(q, REF_A); await q.gates[0].reached;
    state.bookings[0].status = dead; q.gates[0].release();
    const r = await p;
    assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: REF_A });
    assert.equal(state.bookings[0].status, 'refund_due');
    assert.equal(state.invites.length, 0);
    assert.equal(refundMails().length, 1);
    assert.equal(to('g@example.com').length, 0);
  });
}
test('H1: the UPDATE matches nothing and the booking was settled by another delivery of the same reference: idempotent paid', async () => {
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state), q = gate(db, [PAID]);
  const p = B.confirm(q, REF_A); await q.gates[0].reached;
  await B.confirm(db, REF_A);                                       // the other delivery settles fully
  q.gates[0].release();
  const r = await p;
  assert.equal(r.body.paid, true);
  assert.equal(state.invites.length, 1);
  assert.equal(to('g@example.com').length, 1, 'one guest email in total');
});
test('the UPDATE matches nothing and the row is still unsettled: not reported as paid', async () => {
  state = { bookings: [freshBooking()] };
  const db = fakeDb(state);
  const q = async (t, p) => PAID.test(t) ? [] : db(t, p);
  const r = await B.confirm(q, REF_A);
  assert.notEqual(r.body && r.body.paid, true);
  assert.ok(r.status >= 500 || (r.body && r.body.paid === false));
  assert.equal(state.invites.length, 0);
});

// ---- L5: the refund alert is sent once and survives a failed send ----
function failEmails(on) {
  const real = global.fetch, f = async (url, init) => (on.fail && String(url).startsWith('https://api.resend.com')) ? { ok: false, status: 500, text: async () => 'down', json: async () => ({}) } : real(url, init);
  f.calls = real.calls; return f;
}
test('L5: a failed refund alert is sent again on the next delivery, then never again', async () => {
  state = { bookings: [freshBooking({ refund_alert_sent_at: null, status: 'released' })] };
  const db = fakeDb(state), sw = { fail: true };
  global.fetch = failEmails(sw);
  const r1 = await B.confirm(db, REF_A);
  assert.equal(r1.body.refundDue, true);
  assert.equal(state.bookings[0].refund_alert_sent_at, null, 'claim released after the failed send');
  sw.fail = false;
  await B.confirm(db, REF_A);
  assert.ok(state.bookings[0].refund_alert_sent_at);
  assert.equal(refundMails().length, 1);
  await B.confirm(db, REF_A); await B.confirm(db, REF_A);
  assert.equal(refundMails().length, 1);
});
test('L5: concurrent deliveries send one alert', async () => {
  state = { bookings: [freshBooking({ refund_alert_sent_at: null, status: 'released' })] };
  const db = fakeDb(state);
  await Promise.all([B.confirm(db, REF_A), B.confirm(db, REF_A), B.confirm(db, REF_A)]);
  assert.equal(refundMails().length, 1);
});
test('L5: without the refund_alert_sent_at column the old behaviour still alerts once', async () => {
  state = { bookings: [freshBooking({ status: 'released' })], noAlertColumn: true };
  const db = fakeDb(state);
  await B.confirm(db, REF_A); await B.confirm(db, REF_A);
  assert.equal(state.bookings[0].status, 'refund_due');
  assert.equal(refundMails().length, 1);
});

// ---- H2: every payment-link reference stays resolvable ----
const TOKEN = 'L'.repeat(24);
const linkBooking = () => freshBooking({ id: 7, status: 'payment_link', link_token: TOKEN, pay_ref: null, guest_name: null, email: null, phone: null, hold_until: null });
const attempt = async db => { const r = await B.startLink(db, { link: TOKEN, name: 'Link Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test'); assert.equal(r.status, 200); return r.body.ref; };
test('H2: pay on the first reference after a second attempt: the booking is confirmed', async () => {
  state = { bookings: [linkBooking()] };
  const db = fakeDb(state);
  const ref1 = await attempt(db), ref2 = await attempt(db);
  assert.notEqual(ref1, ref2);
  assert.equal(state.bookings[0].pay_ref, ref2);
  const r = await B.confirm(db, ref1);
  assert.equal(r.status, 200); assert.equal(r.body.paid, true);
  assert.equal(state.bookings[0].status, 'paid');
  assert.equal(state.bookings[0].pay_ref, ref1, 'the reference that settled it is recorded');
  assert.equal(state.invites.length, 1);
  assert.equal(to('g@example.com').length, 1);
});
test('H2: a second payment on another reference after the booking is paid is flagged for refund once, without un-confirming', async () => {
  state = { bookings: [linkBooking()] };
  const db = fakeDb(state);
  const ref1 = await attempt(db), ref2 = await attempt(db);
  await B.confirm(db, ref1);
  const r = await B.confirm(db, ref2);
  assert.equal(state.bookings[0].status, 'paid');
  assert.equal(r.body.paid, true);
  assert.equal(state.invites.length, 1);
  assert.equal(refundMails().length, 1);
  assert.match(refundMails()[0].html, new RegExp(ref2));
  assert.match(state.bookings[0].notes, /EXTRA PAYMENT/);
  await B.confirm(db, ref2); await B.confirm(db, ref2);
  assert.equal(refundMails().length, 1, 'alert once per extra reference');
  assert.equal(to('g@example.com').length, 1, 'no second guest email');
  await B.confirm(db, ref1);                                         // the real one is still fine
  assert.equal(state.bookings[0].status, 'paid');
});
test('H2: an extra payment alert that fails to send is retried on the next delivery', async () => {
  state = { bookings: [linkBooking()] };
  const db = fakeDb(state);
  const ref1 = await attempt(db), ref2 = await attempt(db);
  await B.confirm(db, ref1);
  const sw = { fail: true }; global.fetch = failEmails(sw);
  await B.confirm(db, ref2); assert.equal(refundMails().length, 0);
  sw.fail = false; await B.confirm(db, ref2); assert.equal(refundMails().length, 1);
});
test('H2: an older reference whose booking cannot stand follows the usual refund rules', async () => {
  state = { bookings: [linkBooking()] };
  const db = fakeDb(state);
  const ref1 = await attempt(db); await attempt(db);
  state.bookings.push(freshBooking({ id: 8, pay_ref: REF_B, status: 'paid', check_in: plus(31), check_out: plus(34) }));   // someone else takes the dates meanwhile
  const r = await B.confirm(db, ref1);
  assert.equal(r.body.refundDue, true);
  assert.equal(state.bookings[0].status, 'refund_due');
  assert.equal(state.bookings[0].pay_ref, ref1);
  assert.equal(refundMails().length, 1);
  await B.confirm(db, ref1);
  assert.equal(refundMails().length, 1);
});
test('H2 deploy safety: without the booking_pay_refs table checkout and the latest reference still work', async () => {
  state = { bookings: [linkBooking()], noPayRefsTable: true };
  const db = fakeDb(state);
  const ref1 = await attempt(db), ref2 = await attempt(db);
  assert.equal((await B.confirm(db, ref1)).status, 404, 'the old reference cannot be found until the table exists');
  assert.equal((await B.confirm(db, ref2)).body.paid, true);
  assert.equal(state.bookings[0].status, 'paid');
});
test('an unknown reference is still a 404', async () => {
  state = { bookings: [freshBooking()] };
  assert.equal((await B.confirm(fakeDb(state), 'TJW-CCCCCCCCCCCC')).status, 404);
});
