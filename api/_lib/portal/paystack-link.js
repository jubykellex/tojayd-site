// Manual booking and Paystack payment link. The booking holds the dates (pending_payment with a hold window) and gets a
// /pay/?b=<token> link; the guest pays through the site's existing Paystack flow, which confirms with Paystack itself.
// No Paystack key ever reaches the browser: the response carries only the mode ('test' | 'live' | 'off').
'use strict';
const S = require('../server');
const B = require('../booking');
const A = require('./audit');
const PR = require('./pricing');
const CM = require('./commission');
const CAL = require('./calendar');
const CRM = require('./crm');
const { HttpError, bad, str, int, num, isDate, hasText } = require('./util');

const DEFAULT_HOLD_MIN = 120;

function paymentMode() { return !B.payOn() ? 'off' : B.testMode() ? 'test' : 'live'; }

// Reads and checks the form. Returns clean values; throws 400 on bad input.
function readInput(b) {
  const stay = str(b.stay, 10), checkIn = str(b.checkIn, 10), checkOut = str(b.checkOut, 10);
  if (!PR.STAYS[stay]) throw bad('bad_stay');
  if (!isDate(checkIn) || !isDate(checkOut)) throw bad('bad_dates');
  const email = str(b.guestEmail, 160), phoneRaw = str(b.guestPhone, 40);
  const emailNorm = email ? CRM.normEmail(email) : null, phone = phoneRaw ? CRM.normalisePhone(phoneRaw) : null;
  if (email && !emailNorm) throw bad('bad_email');
  if (phoneRaw && !phone) throw bad('bad_phone');
  const agent = str(b.agentCode, 30).toLowerCase();
  if (agent && !/^[a-z0-9_-]{2,30}$/.test(agent)) throw bad('bad_agent_code');
  return {
    stay, checkIn, checkOut, emailNorm, phone, agentCode: agent || null,
    guests: int(b.guests, 1, 8) || 1,
    custom: b.customRoomTotalNgn === '' || b.customRoomTotalNgn == null ? null : b.customRoomTotalNgn,
    floorReason: str(b.floorOverrideReason, 300), minReason: str(b.minNightsOverrideReason, 300),
  };
}

// Pure-ish: prices the stay and works out the agent commission (looks at prior paid stays for the same agent and guest).
async function quote(q, b, excludeBookingId) {
  const i = readInput(b);
  const comm = i.agentCode ? await CM.commissionRate(q, { agentCode: i.agentCode, phoneE164: i.phone, emailNorm: i.emailNorm, checkIn: i.checkIn, excludeBookingId }) : { repeat: false, rateBps: 0, priorStays: 0 };
  const e = PR.evaluate({ stay: i.stay, checkIn: i.checkIn, checkOut: i.checkOut, guests: i.guests, customRoomTotalNgn: i.custom, commissionRateBps: comm.rateBps, floorOverrideReason: i.floorReason, minNightsOverrideReason: i.minReason });
  return { input: i, evaluation: { ...e, repeatGuest: comm.repeat, agentCode: i.agentCode }, mode: paymentMode() };
}

async function createManualBooking(q, actor, b, host) {
  const { input: i, evaluation: e } = await quote(q, b);
  const name = str(b.guestName, 120);
  if (name.length < 2) throw bad('missing_name');
  if (!e.ok) throw new HttpError(e.blocking && e.blocking[0] === 'min_nights' ? 422 : 400, e.blocking ? e.blocking[0] : e.error, { evaluation: e });
  if (!e.canSave) throw new HttpError(422, e.blocking[0], { evaluation: e });
  // Platform calendars as well as our own: an unreadable feed fails closed unless the owner gives a written reason.
  const availOverride = await CAL.guardDates(q, i.checkIn, i.checkOut, b.availabilityOverrideReason);
  const holdMin = int(b.holdMinutes, 15, 10080) || DEFAULT_HOLD_MIN;
  const includeDeposit = b.includeDeposit === true;
  const charge = e.agreedRoomTotalNgn + (includeDeposit ? e.depositNgn : 0);
  const token = S.newToken();
  const floorReason = e.floorBreach ? i.floorReason : null, minReason = e.minNightsOverridden ? i.minReason : null;
  const reasonCode = floorReason && minReason ? 'floor_and_min_stay_override' : floorReason ? 'floor_override' : minReason ? 'min_stay_override' : availOverride ? 'availability_override' : 'create';
  const bookingNotes = 'Manual booking (admin portal)' + (availOverride ? '. Availability override: ' + availOverride : '');
  const leadId = Number.isInteger(Number(b.leadId)) && Number(b.leadId) > 0 ? Number(b.leadId) : null;
  const aud = A.cteInsert({ actor, action: 'manual_booking_create', entityType: 'booking', reasonCode,
    metadata: { nights: e.nights, below_floor: e.floorBreach, reason_length: (floorReason || '').length + (minReason || '').length + (availOverride || '').length, availability_override: !!availOverride, commission_rate_bps: e.commissionRateBps,
      repeat_guest: !!e.repeatGuest, min_stay_override: !!minReason, custom_price: e.customPrice } }, 25, 'ins', 'ins.id::text');
  const [, rows] = await q.tx([
    [`SELECT pg_advisory_xact_lock(${CAL.LOCK_KEY})`, []],
    [`WITH ins AS (
        INSERT INTO public.bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, currency, deposit, status, notes, email, phone, link_token, hold_until)
        SELECT 'website', $1::text, $2::text, $3::date, $4::date, $5::int, $6::bigint, 'NGN', $7::bigint, 'pending_payment', $24::text, $8::text, $9::text, $10::text, now() + ($11::int * interval '1 minute')
        WHERE NOT ${CAL.overlapExists('$3', '$4')} RETURNING id),
      terms AS (
        INSERT INTO crm.booking_terms (booking_id, stay_option, nights, list_room_total_ngn, agreed_room_total_ngn, deposit_ngn, agent_code, guest_phone_e164, guest_email_norm,
          commission_rate_bps, commission_ngn, net_nightly_ngn, floor_breach, floor_override_reason, min_stay_override_reason, lead_id)
        SELECT ins.id, $1::text, $12::int, $13::bigint, $14::bigint, $7::bigint, $15::text, $9::text, $16::text, $17::int, $18::bigint, $19::int, $20::boolean, $21::text, $22::text, $23::bigint FROM ins),
      aud AS (${aud.text})
      SELECT id FROM ins`,
    [i.stay, name, i.checkIn, i.checkOut, i.guests, charge, e.depositNgn, i.emailNorm, i.phone, token, holdMin,
      e.nights, e.listRoomTotalNgn, e.agreedRoomTotalNgn, i.agentCode, i.emailNorm, e.commissionRateBps, e.commissionNgn, e.effectiveNetNightlyNgn, e.floorBreach, floorReason, minReason, leadId, bookingNotes,
      ...aud.params]],
  ]);
  if (!rows.length) throw new HttpError(409, (await CAL.whoOverlaps(q, i.checkIn, i.checkOut)) || 'overlap');
  const id = num(rows[0].id);
  if (leadId) {
    try { await CRM.addActivity(q, actor, { entityType: 'lead', entityId: leadId, kind: 'booking', summary: `Manual booking created for ${i.checkIn} to ${i.checkOut}`, metadata: { booking_id: id } }); } catch (err) { console.error('lead activity', err.message); }
  }
  return { booking: { id, token, url: 'https://' + host + '/pay/?b=' + token, status: 'pending_payment', holdMinutes: holdMin, chargeNgn: charge, includesDeposit: includeDeposit }, evaluation: e, payment: { mode: paymentMode(), ready: B.payOn() } };
}

async function bookingStatus(q, id) {
  if (!Number.isInteger(id) || id <= 0) throw bad('bad_id');
  const r = (await q(`SELECT id, status, paid_at, amount FROM public.bookings WHERE id = $1`, [id]))[0];
  if (!r) throw new HttpError(404, 'not_found');
  return { id: num(r.id), status: r.status, paid: r.status === 'paid', paidAt: r.paid_at || null, amountNgn: num(r.amount) };
}

module.exports = { quote, createManualBooking, bookingStatus, paymentMode, readInput, DEFAULT_HOLD_MIN };
