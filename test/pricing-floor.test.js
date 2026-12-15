'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Pricing = require('../pricing');
const PromoMod = require('../promo');
const { buildQuote } = require('../api/_lib/quote');

function promoOn(extra) {
  return {
    ...PromoMod.PROMO,
    lengthOfStay: { ...PromoMod.PROMO.lengthOfStay, enabled: true, tiers: PromoMod.PROMO.lengthOfStay.tiers.map(t => ({ ...t })) },
    codes: extra && extra.codes ? extra.codes : [],
    floorNgnPerNight: PromoMod.PROMO.floorNgnPerNight
  };
}

function sumNights(stay, checkIn, checkOut) {
  const q = Pricing.quote(stay, checkIn, checkOut);
  const sub = q.perNight.reduce((s, n) => s + n.ngn, 0);
  const elig = q.perNight.reduce((s, n) => s + (n.peakB ? 0 : n.ngn), 0);
  return { q, sub, elig };
}

test('default config is 7 nights at 10% and 28 nights at 20%, and it is off', () => {
  const block = PromoMod.PROMO.lengthOfStay;
  assert.equal(block.enabled, false);
  assert.deepEqual(block.tiers.map(t => [t.minNights, t.pct]), [[7, 0.10], [28, 0.20]]);
  assert.equal(PromoMod.PROMO.threePlus, undefined);
  assert.equal(PromoMod.headerText(new Date('2026-12-15T12:00:00+01:00')), '');
});

test('header stays quiet until the flag is on, then states both tiers without a direct-price claim', () => {
  const on = promoOn();
  const text = PromoMod.headerText(new Date('2026-12-15T12:00:00+01:00'), on);
  assert.match(text, /7 nights or more are 10% less/);
  assert.match(text, /28 nights or more are 20% less/);
  assert.match(text, /24 December to 2 January count toward the stay/);
  assert.doesNotMatch(text, /direct|best rate|countdown|only \d+ left|tonight/i);
});

test('with the flag off, a 7-night stay is not reduced', () => {
  const quote = buildQuote({ stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-08', guests: 2, now: new Date('2027-02-01T12:00:00+01:00') });
  assert.equal(quote.ok, true);
  assert.equal(quote.nights, 7);
  assert.equal(quote.lengthOfStay.enabled, false);
  assert.equal(quote.lengthOfStay.applied, false);
  assert.equal(quote.totalNgn, quote.subtotalNgn);
  assert.equal(quote.discounts.length, 0);
});

test('with the flag on, 24 Dec to 2 Jan nights count toward 7 nights and are not discounted', () => {
  const promo = promoOn();
  const dates = { stay: 'entire', checkIn: '2026-12-20', checkOut: '2026-12-27', guests: 2, now: new Date('2026-12-01T12:00:00+01:00'), promo };
  const quote = buildQuote(dates);
  const { sub, elig, q } = sumNights('entire', '2026-12-20', '2026-12-27');
  assert.equal(q.nights, 7);
  assert.ok(q.perNight.some(n => n.peakB));
  assert.ok(elig < sub);
  assert.equal(quote.subtotalNgn, sub);
  assert.equal(quote.discounts[0].id, 'week');
  assert.equal(quote.discounts[0].ngn, PromoMod.round500(elig * 0.10));
  assert.equal(quote.totalNgn, sub - quote.discounts[0].ngn);
  assert.ok(quote.totalNgn > sub * 0.9);
});

test('28 nights take 20%, not 10% on top', () => {
  const promo = promoOn();
  const quote = buildQuote({ stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-29', guests: 2, now: new Date('2027-02-01T12:00:00+01:00'), promo });
  assert.equal(quote.nights, 28);
  assert.equal(quote.offerId, 'month');
  assert.equal(quote.lengthPct, 0.20);
  const { sub, elig } = sumNights('entire', '2027-03-01', '2027-03-29');
  assert.equal(quote.discounts.filter(d => d.id === 'month')[0].ngn, PromoMod.round500(elig * 0.20));
  assert.ok(quote.totalNgn >= promo.floorNgnPerNight * 28);
});

test('the floor keeps a discounted 2-bedroom week at ₦105,000 a night', () => {
  const promo = promoOn();
  const quote = buildQuote({ stay: 'two', checkIn: '2027-03-01', checkOut: '2027-03-08', guests: 2, now: new Date('2027-02-01T12:00:00+01:00'), promo });
  assert.equal(quote.nights, 7);
  assert.equal(quote.floor.mode, 'clipped');
  assert.equal(quote.totalNgn, 105000 * 7);
  assert.ok(quote.totalNgn < quote.subtotalNgn);
  assert.ok(quote.perNightNgn >= 105000);
});

test('a master-suite rate already under the floor is not raised', () => {
  const promo = promoOn();
  const quote = buildQuote({ stay: 'master', checkIn: '2027-03-01', checkOut: '2027-03-08', guests: 2, now: new Date('2027-02-01T12:00:00+01:00'), promo });
  assert.equal(quote.floor.mode, 'withheld');
  assert.equal(quote.totalNgn, quote.subtotalNgn);
  assert.ok(quote.totalNgn < 105000 * quote.nights);
  assert.equal(quote.discounts.length, 0);
});

test('a private code is checked on the server, and a made-up amount is ignored', () => {
  const promo = promoOn({ codes: [{ code: 'QUIET', pct: 0.05, minNights: 2, label: 'Private code', active: true }] });
  const now = new Date('2027-02-01T12:00:00+01:00');
  const bad = buildQuote({ stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2, now, promo, code: 'NOPE', amount: 1 });
  assert.equal(bad.code.accepted, false);
  assert.equal(bad.totalNgn, bad.subtotalNgn);
  assert.notEqual(bad.totalNgn, 1);
  const good = buildQuote({ stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2, now, promo, code: 'quiet', amount: 1 });
  assert.equal(good.code.accepted, true);
  assert.ok(good.totalNgn < good.subtotalNgn);
  assert.ok(good.totalNgn >= 105000 * 3);
});

test('minimum stay is 2 nights', () => {
  const quote = buildQuote({ stay: 'entire', checkIn: '2027-03-01', checkOut: '2027-03-02', guests: 2, now: new Date('2027-02-01T12:00:00+01:00') });
  assert.equal(quote.ok, false);
  assert.match(quote.error, /Minimum stay is 2/);
});
