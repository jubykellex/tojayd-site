// Marks a Paystack charge paid, once. A second charge.success for the same booking does not
// create another guest link or send another email.
'use strict';
const { newToken } = require('./server');
const { confirmation, sendMail } = require('./mail');
const Pricing = require('../../pricing');

function nightsOf(checkIn, checkOut) {
  const a = String(checkIn).slice(0, 10);
  const b = String(checkOut).slice(0, 10);
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
}

async function settleSuccessfulCharge(q, { verified, mail, makeToken }) {
  const reference = verified && verified.reference;
  if (!reference) return { status: 400, body: { error: 'no_reference' } };
  if (verified.status !== 'success') return { status: 200, body: { ok: true, ignored: true } };
  const rows = await q('SELECT * FROM bookings WHERE reference = $1 OR paystack_reference = $1', [reference]);
  const booking = rows[0];
  if (!booking) return { status: 404, body: { error: 'unknown_booking' } };
  if (Number(verified.amount) !== Number(booking.amount_kobo)) return { status: 400, body: { error: 'amount_mismatch' } };
  if (String(verified.currency || 'NGN').toUpperCase() !== 'NGN') return { status: 400, body: { error: 'currency' } };

  const marked = await q(
    `UPDATE bookings SET status='paid', paid_at=now(), paystack_status='success', paystack_reference=$2, updated_at=now() WHERE id=$1 AND status='pending_payment' RETURNING id`,
    [booking.id, reference]
  );

  const key = 'b:' + booking.id;
  let invite = (await q('SELECT token FROM guest_invites WHERE pay_invite_key = $1', [key]))[0];
  let created = false;
  if (!invite) {
    const token = (makeToken || newToken)();
    const stay = Pricing.STAYS[booking.stay_option];
    const checkIn = String(booking.check_in).slice(0, 10);
    const checkOut = String(booking.check_out).slice(0, 10);
    const inserted = await q(
      `INSERT INTO guest_invites (token, booking_id, stay_option, channel, check_in, check_out, guest_name_hint, guest_email_hint, guest_phone_hint, fee_text, deposit_text, payment_text, created_by, pay_invite_key) VALUES ($1,$2,$3,'direct',$4,$5,$6,$7,$8,$9,$10,$11,'owner',$12) ON CONFLICT (pay_invite_key) DO NOTHING RETURNING token`,
      [token, booking.id, booking.stay_option, checkIn, checkOut, booking.guest_name || null, booking.guest_email || null, booking.guest_phone || null,
        '₦' + Number(booking.amount_ngn).toLocaleString('en-GB'),
        stay ? '₦' + Number(stay.depositNgn).toLocaleString('en-GB') : null,
        'Paid on Paystack, reference ' + booking.reference,
        key]
    );
    if (inserted[0]) {
      invite = inserted[0];
      created = true;
    } else {
      invite = (await q('SELECT token FROM guest_invites WHERE pay_invite_key = $1', [key]))[0];
    }
  }

  if (booking.promo_code) {
    await q(
      `INSERT INTO promo_redemptions (booking_id, code, offer_id, email, amount_ngn) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (booking_id, code) WHERE code IS NOT NULL DO NOTHING`,
      [booking.id, booking.promo_code, booking.offer_id || null, booking.guest_email || null, booking.amount_ngn]
    );
  } else if (booking.offer_id) {
    await q(
      `INSERT INTO promo_redemptions (booking_id, code, offer_id, email, amount_ngn) VALUES ($1,NULL,$2,$3,$4) ON CONFLICT (booking_id, offer_id) WHERE offer_id IS NOT NULL DO NOTHING`,
      [booking.id, booking.offer_id, booking.guest_email || null, booking.amount_ngn]
    );
  }

  if (created && invite && booking.guest_email) {
    const checkIn = String(booking.check_in).slice(0, 10);
    const checkOut = String(booking.check_out).slice(0, 10);
    const letter = confirmation({
      booking: {
        guest_name: booking.guest_name,
        amount_ngn: booking.amount_ngn,
        stay_name: (Pricing.STAYS[booking.stay_option] || {}).name || booking.stay_option,
        stay_option: booking.stay_option,
        check_in: checkIn,
        check_out: checkOut,
        nights: nightsOf(checkIn, checkOut),
        reference: booking.reference
      },
      token: invite.token
    });
    const send = mail || sendMail;
    await send({ to: booking.guest_email, subject: letter.subject, text: letter.text, html: letter.html });
  }

  return { status: 200, body: { ok: true, idempotent: !marked[0] && !created } };
}

module.exports = { settleSuccessfulCharge };
