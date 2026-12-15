/* TOJAYD Stays promotions. One file for the owner to approve or change.
   Channel-neutral stay-length savings only. Nothing here is a cheaper "book direct" rate.
   J's confirmed tiers: 10% from 7 nights, 20% from 28 nights.
   Nights from 24 December to 2 January count toward the length and are not discounted.
   The whole reduction stays off until J sets lengthOfStay.enabled to true. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TOJAYD_PROMO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var PROMO = {
    floorNgnPerNight: 105000,
    minNights: 2,
    checkIn: '14:00',
    checkOut: '11:00',
    holdMinutes: 30,
    /* One switch for both tiers. Off until J approves. */
    lengthOfStay: {
      enabled: false,
      tiers: [
        { id: 'week', minNights: 7, pct: 0.10, label: '7 nights or more, −10%' },
        { id: 'month', minNights: 28, pct: 0.20, label: '28 nights or more, −20%' }
      ]
    },
    /* Codes we hand out privately. Leave this empty until there is one.
       { code: 'QUIET', pct: 0.05, minNights: 2, label: 'Private code', active: true } */
    codes: [],
    certainty: 'The full price, night by night, before you pay.',
    trust: [
      'Secure payment by Paystack',
      'Paid only to the Tojayd business account',
      'Confirmation in writing'
    ],
    codeFieldLabel: 'Code, if we gave you one'
  };

  function round500(n) { return Math.round(n / 500) * 500; }

  function lengthTier(nights, cfg) {
    cfg = cfg || PROMO;
    var block = cfg.lengthOfStay;
    if (!block || block.enabled !== true) return null;
    var tiers = (block.tiers || []).slice().sort(function (a, b) { return b.minNights - a.minNights; });
    for (var i = 0; i < tiers.length; i++) if (nights >= tiers[i].minNights) return tiers[i];
    return null;
  }

  function findCode(raw, cfg) {
    cfg = cfg || PROMO;
    var c = String(raw || '').trim().toUpperCase();
    if (!c) return null;
    var list = cfg.codes || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item && item.active !== false && String(item.code || '').trim().toUpperCase() === c) return item;
    }
    return false;
  }

  function codeAllowed(item, checkOut, nights, now) {
    if (!item) return { ok: false, error: 'unknown_code' };
    if (item.minNights && nights < item.minNights) return { ok: false, error: 'code_min_nights' };
    if (item.bookBy && now.getTime() > Date.parse(item.bookBy)) return { ok: false, error: 'code_expired' };
    if (item.checkOutBy && String(checkOut) > item.checkOutBy) return { ok: false, error: 'code_expired' };
    return { ok: true, item: item };
  }

  /* Calm line for the header. Empty while the reduction is switched off.
     No countdown, and no comparison with other websites. */
  function headerText(now, cfg) {
    cfg = cfg || PROMO;
    var block = cfg.lengthOfStay;
    if (!block || block.enabled !== true) return '';
    var week = (block.tiers || []).filter(function (t) { return t.minNights === 7; })[0];
    var month = (block.tiers || []).filter(function (t) { return t.minNights === 28; })[0];
    if (!week || !month) return '';
    return 'Longer stays: 7 nights or more are ' + Math.round(week.pct * 100) + '% less, and 28 nights or more are ' + Math.round(month.pct * 100) + '% less. Nights from 24 December to 2 January count toward the stay, and are not discounted.';
  }

  return {
    PROMO: PROMO,
    round500: round500,
    lengthTier: lengthTier,
    findCode: findCode,
    codeAllowed: codeAllowed,
    headerText: headerText
  };
});
