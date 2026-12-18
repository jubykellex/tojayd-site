// Portal pricing: the public rate card (pricing.js at the repo root is the only source of rates) plus the owner-only
// custom price, the 2-night minimum with a reasoned override, and the exact ₦105,000 net nightly floor.
'use strict';
const RATES = require('../../../pricing.js');
const { isDate, nightsBetween, toUtc } = require('./util');

const FLOOR_NET_NIGHTLY_NGN = 105000;
const MIN_NIGHTS = 2;
const MAX_NIGHTS = 90;

// Rate-card quote. A single night is only priced when allowShort is true (owner override with a reason).
function standardQuote(stay, checkIn, checkOut, guests, allowShort) {
  const s = RATES.STAYS[stay];
  if (!s) return { ok: false, error: 'bad_stay' };
  if (!isDate(checkIn) || !isDate(checkOut)) return { ok: false, error: 'bad_dates' };
  const n = nightsBetween(checkIn, checkOut);
  if (n <= 0) return { ok: false, error: 'bad_dates' };
  if (n > MAX_NIGHTS) return { ok: false, error: 'too_long' };
  if (guests && guests > s.guests) return { ok: false, error: 'too_many_guests', max: s.guests };
  if (n < MIN_NIGHTS) {
    if (!allowShort) return { ok: false, error: 'min_nights', nights: n, minNights: MIN_NIGHTS };
    const night = RATES.nightly(stay, toUtc(checkIn));
    return { ok: true, nights: n, listRoomTotalNgn: night.ngn, depositNgn: s.depositNgn, stayName: s.name, lines: [{ label: night.label, ngn: night.ngn, count: 1 }], discountPct: 0 };
  }
  const q = RATES.quote(stay, checkIn, checkOut, guests);
  if (!q.ok) return { ok: false, error: 'bad_quote', message: q.error };
  return { ok: true, nights: q.nights, listRoomTotalNgn: q.totalNgn, depositNgn: q.depositNgn, stayName: q.stayName,
    lines: q.lines.map(l => ({ label: l.label, ngn: l.ngn, count: l.count })), discountPct: q.discountPct, discountLabel: q.discountLabel };
}

// The full evaluation behind the manual-booking form. Never throws; `blocking` lists what stops a save.
// input: stay, checkIn, checkOut, guests, customRoomTotalNgn?, commissionRateBps, floorOverrideReason?, minNightsOverrideReason?
function evaluate(input) {
  const hasReason = v => typeof v === 'string' && v.trim().length > 0;
  const minOverride = hasReason(input.minNightsOverrideReason);
  const std = standardQuote(input.stay, input.checkIn, input.checkOut, input.guests, minOverride);
  const blocking = [];
  if (!std.ok) {
    if (std.error === 'min_nights') return { ok: false, canSave: false, blocking: ['min_nights'], needsMinNightsReason: true, nights: std.nights, minNights: MIN_NIGHTS, floorNgn: FLOOR_NET_NIGHTLY_NGN };
    return { ok: false, canSave: false, blocking: [std.error], error: std.error, floorNgn: FLOOR_NET_NIGHTLY_NGN };
  }
  const nights = std.nights;
  const custom = input.customRoomTotalNgn;
  const useCustom = custom != null && custom !== '';
  const customN = useCustom ? Math.round(Number(custom)) : null;
  if (useCustom && !(Number.isFinite(customN) && customN >= 1000 && customN <= 500000000)) return { ok: false, canSave: false, blocking: ['bad_custom_price'], error: 'bad_custom_price', floorNgn: FLOOR_NET_NIGHTLY_NGN };
  const agreed = useCustom ? customN : std.listRoomTotalNgn;
  const bps = Math.max(0, Math.round(Number(input.commissionRateBps) || 0));
  const commission = Math.round(agreed * bps / 10000);   // room rate only: the deposit is never in `agreed`
  const net = agreed - commission;
  // Exact test: (agreed - commission) / nights < 105,000, done in integers so there is no rounding at the boundary.
  const floorApplies = input.stay === 'entire';
  const floorBreach = floorApplies && net < FLOOR_NET_NIGHTLY_NGN * nights;
  const needsFloorReason = floorBreach && !hasReason(input.floorOverrideReason);
  if (needsFloorReason) blocking.push('floor_reason_required');
  return {
    ok: true, canSave: blocking.length === 0, blocking, nights, stayName: std.stayName, lines: std.lines, discountPct: std.discountPct || 0, discountLabel: std.discountLabel || '',
    listRoomTotalNgn: std.listRoomTotalNgn, agreedRoomTotalNgn: agreed, customPrice: useCustom, depositNgn: std.depositNgn,
    commissionRateBps: bps, commissionNgn: commission, netRoomTotalNgn: net, effectiveNetNightlyNgn: Math.round(net / nights),
    floorNgn: FLOOR_NET_NIGHTLY_NGN, floorApplies, floorBreach, needsFloorReason, needsMinNightsReason: false, minNightsOverridden: nights < MIN_NIGHTS,
  };
}

module.exports = { standardQuote, evaluate, FLOOR_NET_NIGHTLY_NGN, MIN_NIGHTS, STAYS: RATES.STAYS };
