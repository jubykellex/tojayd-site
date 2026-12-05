/* TOJAYD Stays: price calculator. Source of truth: listings/RATE_POLICY.md (confirmed 4 Dec 2026).
   Nightly = base x (1 + higher of weekend 10% or peak 15%/25%), rounded to the nearest £5 (matches the rate table).
   Weekly (7+ nights) -10%, monthly (28+ nights) -20%, on non-Peak-B nights only. Minimum 2 nights; 3 for arrivals 24 Dec-2 Jan. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydPricing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var STAYS = {
    entire: { name: 'Entire home', guests: 8, bedrooms: 4, gbp: 100, ngn: 175000, depositGbp: 55, depositNgn: 100000 },
    three:  { name: '3 bedrooms', guests: 6, bedrooms: 3, gbp: 80, ngn: 140000, depositGbp: 55, depositNgn: 100000 },
    two:    { name: '2 bedrooms', guests: 4, bedrooms: 2, gbp: 60, ngn: 110000, depositGbp: 40, depositNgn: 75000 },
    master: { name: 'Master suite', guests: 2, bedrooms: 1, gbp: 35, ngn: 60000, depositGbp: 30, depositNgn: 50000 }
  };
  function parse(d) { if (d instanceof Date) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    var p = String(d).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function md(d) { return (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
  // Season of a NIGHT (the night starting on date d)
  function season(d) {
    var x = md(d);
    if (x >= 1224 || x <= 102) return 'peakB';
    if ((x >= 1215 && x <= 1223) || (x >= 103 && x <= 105)) return 'peakA';
    return null;
  }
  function isWeekend(d) { var w = d.getUTCDay(); return w === 5 || w === 6; } // Fri, Sat nights
  function r5(n) { return Math.round(n / 5) * 5; }
  function nightly(stayKey, d) {
    var s = STAYS[stayKey], seas = season(d), wk = isWeekend(d);
    var up = Math.max(wk ? 0.10 : 0, seas === 'peakA' ? 0.15 : 0, seas === 'peakB' ? 0.25 : 0);
    var label = up === 0 ? 'Standard' : (seas === 'peakB' ? 'Peak (24 Dec–2 Jan)' : (seas === 'peakA' && up === 0.15 ? 'Peak (15–23 Dec, 3–5 Jan)' : 'Weekend'));
    return { date: iso(d), gbp: r5(s.gbp * (1 + up)), ngn: Math.round(s.ngn * (1 + up) / 500) * 500, uplift: up, label: label, peakB: seas === 'peakB' };
  }
  function minNights(checkIn) { return season(parse(checkIn)) === 'peakB' ? 3 : 2; }
  function quote(stayKey, checkIn, checkOut, guests) {
    var s = STAYS[stayKey]; if (!s) return { ok: false, error: 'Choose a stay.' };
    var a = parse(checkIn), b = parse(checkOut);
    if (isNaN(a) || isNaN(b)) return { ok: false, error: 'Choose your dates.' };
    var n = Math.round((b - a) / 864e5);
    if (n <= 0) return { ok: false, error: 'Check-out must be after check-in.' };
    var min = minNights(checkIn);
    if (n < min) return { ok: false, error: 'Minimum stay is ' + min + ' nights' + (min === 3 ? ' for arrivals from 24 Dec to 2 Jan.' : '.'), nights: n };
    if (guests && guests > s.guests) return { ok: false, error: s.name + ' sleeps up to ' + s.guests + '.' };
    var nights = [], sub = 0, subN = 0, elig = 0, eligN = 0, groups = {};
    for (var i = 0; i < n; i++) {
      var d = new Date(a.getTime() + i * 864e5), q = nightly(stayKey, d);
      nights.push(q); sub += q.gbp; subN += q.ngn;
      if (!q.peakB) { elig += q.gbp; eligN += q.ngn; }
      var k = q.label + '|' + q.gbp; groups[k] = groups[k] || { label: q.label, gbp: q.gbp, ngn: q.ngn, count: 0 }; groups[k].count++;
    }
    var pct = n >= 28 ? 0.20 : (n >= 7 ? 0.10 : 0);
    var disc = Math.round(elig * pct), discN = Math.round(eligN * pct / 500) * 500;
    return { ok: true, stay: stayKey, stayName: s.name, nights: n, lines: Object.keys(groups).map(function (k) { return groups[k]; }),
      subtotal: sub, discountPct: pct, discountLabel: pct === 0.2 ? 'Monthly (28+ nights) −20%' : (pct ? 'Weekly (7+ nights) −10%' : ''),
      discount: disc, total: sub - disc, totalNgn: subN - discN, deposit: s.depositGbp, depositNgn: s.depositNgn, minNights: min, perNight: nights };
  }
  return { STAYS: STAYS, nightly: nightly, quote: quote, minNights: minNights, season: season };
});
