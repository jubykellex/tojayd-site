// Agent commission: 10% of the agreed ROOM total (never the deposit); 5% when the same guest, through the same agent,
// already completed a PAID stay that checked in 1 to 365 days before this one. Cancelled or refunded stays never count.
'use strict';
const { daysBetween, ds } = require('./util');

const NEW_GUEST_BPS = 1000;
const REPEAT_GUEST_BPS = 500;
const REPEAT_WINDOW_DAYS = 365;
const COUNTS_AS_PAID = ['paid', 'checked_out'];

// priorStays: [{ checkIn: 'YYYY-MM-DD', status }]. Pure, so the boundary can be tested without a database.
function isRepeatGuest(priorStays, checkIn) {
  return (priorStays || []).some(p => {
    if (!COUNTS_AS_PAID.includes(p.status)) return false;
    const gap = daysBetween(ds(p.checkIn), checkIn);
    return gap >= 1 && gap <= REPEAT_WINDOW_DAYS;
  });
}
const rateBps = (hasAgent, repeat) => (!hasAgent ? 0 : repeat ? REPEAT_GUEST_BPS : NEW_GUEST_BPS);

// Prior stays for the same agent and the same guest (matched on E.164 phone OR lowercase email).
async function findPriorStays(q, { agentCode, phoneE164, emailNorm, checkIn, excludeBookingId }) {
  if (!agentCode || (!phoneE164 && !emailNorm)) return [];
  const rows = await q(`SELECT b.check_in, b.status FROM crm.booking_terms t JOIN public.bookings b ON b.id = t.booking_id
    WHERE lower(t.agent_code) = lower($1) AND (t.guest_phone_e164 = $2 OR t.guest_email_norm = $3)
      AND b.status = ANY($4::text[]) AND b.id <> $5 AND b.check_in < $6::date AND b.check_in >= ($6::date - $7::int)`,
  [agentCode, phoneE164 || null, emailNorm || null, COUNTS_AS_PAID, excludeBookingId || 0, checkIn, REPEAT_WINDOW_DAYS + 30]);
  return rows.map(r => ({ checkIn: ds(r.check_in), status: r.status }));
}

async function commissionRate(q, input) {
  const prior = await findPriorStays(q, input);
  const repeat = isRepeatGuest(prior, input.checkIn);
  return { repeat, rateBps: rateBps(!!input.agentCode, repeat), priorStays: prior.length };
}

module.exports = { isRepeatGuest, rateBps, findPriorStays, commissionRate, NEW_GUEST_BPS, REPEAT_GUEST_BPS, REPEAT_WINDOW_DAYS, COUNTS_AS_PAID };
