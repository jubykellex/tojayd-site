'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sign, verifySignature, assertTestKey } = require('../api/_lib/paystack');
const { handlePaystackWebhook } = require('../api/paystack-webhook');
const { settleSuccessfulCharge } = require('../api/_lib/settle');

function memory() {
  const bookings = [];
  const invites = [];
  const redemptions = [];
  async function q(sql, params) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.startsWith('SELECT * FROM bookings')) return bookings.filter(b => b.reference === params[0] || b.paystack_reference === params[0]).map(b => ({ ...b }));
    if (s.startsWith('UPDATE bookings SET status=\'paid\'')) {
      const b = bookings.find(x => x.id === params[0] && x.status === 'pending_payment');
      if (!b) return [];
      b.status = 'paid';
      b.paystack_reference = params[1];
      return [{ id: b.id }];
    }
    if (s.startsWith('SELECT token FROM guest_invites')) return invites.filter(i => i.pay_invite_key === params[0]).map(i => ({ token: i.token }));
    if (s.startsWith('INSERT INTO guest_invites')) {
      const key = params[11];
      if (invites.some(i => i.pay_invite_key === key)) return [];
      const row = { token: params[0], booking_id: params[1], pay_invite_key: key };
      invites.push(row);
      return [{ token: row.token }];
    }
    if (s.startsWith('INSERT INTO promo_redemptions')) { redemptions.push(params); return []; }
    throw new Error('unexpected sql: ' + s);
  }
  return { q, bookings, invites, redemptions };
}

function res() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(s) { this.body = s; } };
}

test('a live Paystack key is refused', () => {
  assert.equal(assertTestKey('sk_live_abc').error, 'live_key_refused');
  assert.equal(assertTestKey('sk_test_abc').ok, true);
  assert.equal(assertTestKey('').error, 'not_configured');
});

test('webhook signature is HMAC SHA512 of the raw body', () => {
  const secret = 'sk_test_example';
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'TJABC' } });
  const good = sign(raw, secret);
  assert.equal(verifySignature(raw, good, secret), true);
  assert.equal(verifySignature(raw + ' ', good, secret), false);
  assert.equal(verifySignature(raw, good.slice(0, -1) + (good.endsWith('a') ? 'b' : 'a'), secret), false);
  assert.equal(verifySignature(raw, '', secret), false);
});

test('a bad signature is rejected before any booking change', async () => {
  const secret = 'sk_test_example';
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'TJ1' } });
  const out = res();
  await handlePaystackWebhook({ headers: { 'x-paystack-signature': 'nope' }, rawBody: raw }, out, { secret, q: async () => { throw new Error('should not query'); } });
  assert.equal(out.statusCode, 401);
  assert.equal(JSON.parse(out.body).error, 'bad_signature');
});

test('charge.success is applied once: a second delivery does not send another email or invite', async () => {
  const db = memory();
  db.bookings.push({
    id: 4, reference: 'TJ0123456789', paystack_reference: null, status: 'pending_payment',
    amount_kobo: 52500000, amount_ngn: 525000, currency: 'NGN', stay_option: 'entire',
    check_in: '2027-03-01', check_out: '2027-03-04', guest_name: 'Ada', guest_email: 'ada@example.com', guest_phone: '+2348000000000',
    promo_code: null, offer_id: null
  });
  const verified = { status: 'success', amount: 52500000, currency: 'NGN', reference: 'TJ0123456789' };
  const emails = [];
  const mail = async (m) => { emails.push(m); return { sent: false, logged: true }; };
  const first = await settleSuccessfulCharge(db.q, { verified, mail, makeToken: () => 'abcdefghijklmnopqrstuvwx' });
  const second = await settleSuccessfulCharge(db.q, { verified, mail, makeToken: () => 'zzzzzzzzzzzzzzzzzzzzzzzz' });
  assert.equal(first.body.idempotent, false);
  assert.equal(second.body.idempotent, true);
  assert.equal(db.invites.length, 1);
  assert.equal(db.invites[0].token, 'abcdefghijklmnopqrstuvwx');
  assert.equal(emails.length, 1);
  assert.match(emails[0].text, /guest-details\/\?token=abcdefghijklmnopqrstuvwx/);
  assert.doesNotMatch(emails[0].text, /keypad|generator|locked/i);
  assert.equal(db.bookings[0].status, 'paid');
});

test('a mismatched Paystack amount does not mark the booking paid', async () => {
  const db = memory();
  db.bookings.push({
    id: 5, reference: 'TJABCDEF0123', status: 'pending_payment', amount_kobo: 100000, amount_ngn: 1000,
    stay_option: 'entire', check_in: '2027-03-01', check_out: '2027-03-04', guest_email: 'a@b.co', guest_name: 'A'
  });
  const result = await settleSuccessfulCharge(db.q, {
    verified: { status: 'success', amount: 50, currency: 'NGN', reference: 'TJABCDEF0123' },
    mail: async () => { throw new Error('no mail'); }
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'amount_mismatch');
  assert.equal(db.bookings[0].status, 'pending_payment');
  assert.equal(db.invites.length, 0);
});
