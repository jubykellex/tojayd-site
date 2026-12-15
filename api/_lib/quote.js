// Server quote. The browser never supplies the amount. Nightly rates come from pricing.js.
// The 7-night and 28-night reductions apply only when promo.lengthOfStay.enabled is true.
// Nights from 24 December to 2 January count toward that length and are not discounted.
// A discount cannot push the payable amount under the floor. A rate card already under the
// floor is not raised: that price stands, and the discount is not applied.
'use strict';
const Pricing = require('../../pricing');
const PromoMod = require('../../promo');

const LAGOS = 'Africa/Lagos';

function lagosToday(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: LAGOS, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function applyFloor(rackNgn, discountedNgn, nights, floorPerNight) {
  const floorTotal = floorPerNight * nights;
  if (discountedNgn >= floorTotal) return { total: discountedNgn, mode: 'none', floorTotal };
  if (rackNgn <= floorTotal) return { total: rackNgn, mode: 'withheld', floorTotal };
  return { total: floorTotal, mode: 'clipped', lift: floorTotal - discountedNgn, floorTotal };
}

function buildQuote(input) {
  const promo = input.promo || PromoMod.PROMO;
  const now = input.now instanceof Date ? input.now : new Date();
  const stay = input.stay;
  const checkIn = input.checkIn;
  const checkOut = input.checkOut;
  const guests = input.guests ? parseInt(input.guests, 10) : undefined;
  const base = Pricing.quote(stay, checkIn, checkOut, guests);
  if (!base.ok) return base;
  if (checkIn < lagosToday(now)) return { ok: false, error: 'Check-in cannot be in the past.', nights: base.nights };

  const blocked = input.blocked ? new Set(input.blocked) : null;
  if (blocked && base.perNight.some(n => blocked.has(n.date))) {
    return { ok: false, error: 'unavailable', nights: base.nights, stay: base.stay, stayName: base.stayName };
  }

  const subN = base.perNight.reduce((s, n) => s + n.ngn, 0);
  const eligN = base.perNight.reduce((s, n) => s + (n.peakB ? 0 : n.ngn), 0);
  const tier = PromoMod.lengthTier(base.nights, promo);
  const pct = tier ? tier.pct : 0;
  const lengthDisc = pct ? PromoMod.round500(eligN * pct) : 0;

  let codeDisc = 0;
  let codeResult = null;
  const found = PromoMod.findCode(input.code, promo);
  if (found === false) codeResult = { accepted: false, error: 'unknown_code' };
  else if (found) {
    const allowed = PromoMod.codeAllowed(found, checkOut, base.nights, now);
    if (!allowed.ok) codeResult = { accepted: false, error: allowed.error };
    else {
      if (found.pct) codeDisc = PromoMod.round500((subN - lengthDisc) * found.pct);
      else if (found.amountNgn) codeDisc = Math.min(found.amountNgn, Math.max(0, subN - lengthDisc));
      codeResult = { accepted: true, label: found.label || 'Code', code: String(found.code).trim().toUpperCase() };
    }
  }

  const discounted = subN - lengthDisc - codeDisc;
  const floor = applyFloor(subN, discounted, base.nights, promo.floorNgnPerNight);
  const discounts = [];
  let floorNote = '';
  const showLength = floor.mode !== 'withheld' && lengthDisc > 0;
  if (floor.mode === 'withheld') {
    floorNote = 'The longer-stay reduction is not applied. This rate is already below ₦' + promo.floorNgnPerNight.toLocaleString('en-GB') + ' a night, and a discount must not take it lower.';
  } else {
    if (showLength) discounts.push({ id: tier.id, label: tier.label, ngn: lengthDisc });
    if (codeDisc && codeResult && codeResult.accepted) discounts.push({ id: 'code', label: codeResult.label, ngn: codeDisc });
    if (floor.mode === 'clipped') {
      floorNote = 'Adjusted so the stay stays at ₦' + promo.floorNgnPerNight.toLocaleString('en-GB') + ' a night.';
      discounts.push({ id: 'floor', label: 'Minimum ₦' + promo.floorNgnPerNight.toLocaleString('en-GB') + ' a night', ngn: -floor.lift });
    }
  }

  return {
    ok: true,
    available: true,
    stay: base.stay,
    stayName: base.stayName,
    nights: base.nights,
    guests: guests || null,
    checkIn, checkOut,
    checkInTime: promo.checkIn,
    checkOutTime: promo.checkOut,
    lines: base.lines.map(l => ({ label: l.label, gbp: l.gbp, ngn: l.ngn, count: l.count })),
    subtotalNgn: subN,
    subtotalGbp: base.subtotal,
    discounts,
    floor: { perNight: promo.floorNgnPerNight, mode: floor.mode, note: floorNote },
    totalNgn: floor.total,
    totalGbp: floor.mode === 'none' && !pct && !codeDisc ? base.subtotal : null,
    perNightNgn: Math.round(floor.total / base.nights),
    depositNgn: base.depositNgn,
    depositGbp: base.deposit,
    lengthOfStay: { enabled: !!(promo.lengthOfStay && promo.lengthOfStay.enabled), applied: showLength, id: showLength ? tier.id : null },
    code: codeResult,
    lengthPct: showLength ? pct : 0,
    offerId: showLength ? tier.id : null,
    certainty: promo.certainty,
    minNights: base.minNights
  };
}

module.exports = { buildQuote, applyFloor, lagosToday };
