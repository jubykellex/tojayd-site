// POST /api/checkout  creates a pending booking and a Paystack transaction (test keys only).
// GET  /api/checkout/?reference=  returns payment status. No guest-details token, no amount from the browser.
'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');
const { buildQuote } = require('./_lib/quote');
const { blockedNights } = require('./_lib/availability');
const { assertTestKey, initializeTransaction } = require('./_lib/paystack');
const { siteUrl } = require('./_lib/mail');
const Promo = require('../promo');

function reference() {
  return 'TJ' + crypto.randomBytes(5).toString('hex').toUpperCase();
}

function publicStatus(row) {
  return {
    reference: row.reference,
    status: row.status,
    stay: row.stay_option,
    checkIn: String(row.check_in).slice(0, 10),
    checkOut: String(row.check_out).slice(0, 10),
    guests: row.guests,
    amountNgn: row.amount_ngn,
    currency: 'NGN'
  };
}

module.exports = S.handler(async (req, res, q) => {
  if (req.method === 'GET') {
    const ref = S.str(S.query(req).get('reference'), 40);
    if (!/^TJ[A-F0-9]{10}$/.test(ref)) return S.fail(res, 400, 'bad_reference');
    const rows = await q('SELECT reference, status, stay_option, check_in, check_out, guests, amount_ngn FROM bookings WHERE reference = $1', [ref]);
    if (!rows[0]) return S.fail(res, 404, 'not_found');
    return S.send(res, 200, publicStatus(rows[0]));
  }
  if (req.method !== 'POST') return S.fail(res, 405, 'method');

  const key = assertTestKey(process.env.PAYSTACK_SECRET_KEY);
  if (!key.ok) return S.fail(res, 503, key.error);

  const b = S.body(req);
  const stay = S.str(b.stay, 10);
  const checkIn = S.str(b.checkIn, 10);
  const checkOut = S.str(b.checkOut, 10);
  const guests = parseInt(b.guests, 10) || 0;
  const name = S.str(b.name, 120);
  const email = S.str(b.email, 120).toLowerCase();
  const phone = S.str(b.phone, 40);
  if (!stay || !S.isDate(checkIn) || !S.isDate(checkOut)) return S.fail(res, 400, 'missing_stay');
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.replace(/\D/g, '').length < 7) return S.fail(res, 400, 'missing_guest');

  let blocked;
  try { blocked = await blockedNights(q, checkIn, checkOut); }
  catch (e) {
    if (e.message === 'ics_unavailable') return S.fail(res, 503, 'availability_unavailable');
    throw e;
  }
  const quote = buildQuote({ stay, checkIn, checkOut, guests, code: b.code, blocked });
  if (!quote.ok) return S.fail(res, quote.error === 'unavailable' ? 409 : 400, quote.error);
  if (quote.code && quote.code.accepted === false) return S.fail(res, 400, quote.code.error);

  const recent = await q(`SELECT count(*)::int AS n FROM bookings WHERE guest_email = $1 AND created_at > now() - interval '1 hour'`, [email]);
  if (recent[0].n >= 8) return S.fail(res, 429, 'busy');

  const ref = reference();
  const holdUntil = new Date(Date.now() + (Promo.PROMO.holdMinutes || 30) * 60 * 1000).toISOString();
  const inserted = await q(
    `INSERT INTO bookings (reference, channel, stay_option, guest_name, guest_email, guest_phone, check_in, check_out, guests, status, currency, amount_ngn, amount_kobo, quote, promo_code, offer_id, hold_expires_at)
     VALUES ($1,'direct',$2,$3,$4,$5,$6,$7,$8,'pending_payment','NGN',$9,$10,$11,$12,$13,$14) RETURNING id`,
    [ref, stay, name, email, phone, checkIn, checkOut, guests, quote.totalNgn, quote.totalNgn * 100, JSON.stringify(quote),
      quote.code && quote.code.accepted ? quote.code.code : null, quote.offerId, holdUntil]
  );
  const id = inserted[0].id;

  let still;
  try { still = await blockedNights(q, checkIn, checkOut, { excludeId: id }); }
  catch (e) {
    await q(`UPDATE bookings SET status='cancelled', updated_at=now() WHERE id=$1`, [id]);
    if (e.message === 'ics_unavailable') return S.fail(res, 503, 'availability_unavailable');
    throw e;
  }
  if (buildQuote({ stay, checkIn, checkOut, guests, code: b.code, blocked: still, now: new Date() }).error === 'unavailable') {
    await q(`UPDATE bookings SET status='cancelled', updated_at=now() WHERE id=$1`, [id]);
    return S.fail(res, 409, 'unavailable');
  }

  const publicKey = process.env.PAYSTACK_PUBLIC_KEY || '';
  const publicOk = assertTestKey(publicKey);
  let data;
  try {
    data = await initializeTransaction({
      secret: process.env.PAYSTACK_SECRET_KEY,
      payload: {
        email,
        amount: quote.totalNgn * 100,
        currency: 'NGN',
        reference: ref,
        channels: ['card', 'bank_transfer', 'ussd'],
        callback_url: siteUrl() + '/book/confirmed/?reference=' + encodeURIComponent(ref),
        metadata: {
          booking_reference: ref,
          booking_id: id,
          stay,
          check_in: checkIn,
          check_out: checkOut,
          custom_fields: [
            { display_name: 'Booking', variable_name: 'booking_reference', value: ref },
            { display_name: 'Stay', variable_name: 'stay', value: quote.stayName }
          ]
        }
      }
    });
  } catch (e) {
    await q(`UPDATE bookings SET status='cancelled', updated_at=now() WHERE id=$1`, [id]);
    console.error('paystack init', e.detail || e.message);
    return S.fail(res, 502, 'paystack');
  }

  await q(`UPDATE bookings SET paystack_reference=$2, updated_at=now() WHERE id=$1`, [id, data.reference || ref]);
  return S.send(res, 200, {
    reference: ref,
    authorization_url: data.authorization_url,
    access_code: data.access_code,
    public_key: publicOk.ok ? publicKey : null,
    amountNgn: quote.totalNgn
  });
});
