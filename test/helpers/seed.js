'use strict';
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const todayPlus = n => addDays(new Date().toISOString().slice(0, 10), n);

async function booking(q, o) {
  const r = await q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, status, hold_until, pay_ref, link_token)
    VALUES ($1,$2,$3,$4,$5,2,$6,$7,$8,$9,$10) RETURNING id`,
  [o.channel || 'website', o.stay || 'entire', o.name || 'Test Guest', o.checkIn, o.checkOut, o.amount || 350000, o.status || 'paid', o.holdUntil || null, o.payRef || null, o.token || null]);
  return r[0].id;
}
async function terms(q, id, o) {
  await q(`INSERT INTO crm.booking_terms (booking_id, stay_option, nights, list_room_total_ngn, agreed_room_total_ngn, agent_code, guest_phone_e164, guest_email_norm, commission_rate_bps, commission_ngn)
    VALUES ($1,'entire',3,525000,525000,$2,$3,$4,1000,52500)`, [id, o.agent, o.phone || null, o.email || null]);
}
module.exports = { addDays, todayPlus, booking, terms };
