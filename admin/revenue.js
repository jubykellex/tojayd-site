/* Revenue, retention drafts and owner CSV helpers for /admin/. Safe in the browser or in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../pricing.js'));
  else root.TojaydRevenue = factory(root.TojaydPricing);
})(typeof self !== 'undefined' ? self : this, function (Pricing) {
  'use strict';

  var TEST_BOOKING_ID = 4;
  var OTA_COMMISSION = 0.15;
  var PAID = ['paid', 'confirmed', 'registered', 'checked_in', 'checked_out'];
  var STAY_NAME = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite', three_bed: '3 bedrooms', two_bed: '2 bedrooms' };
  var CSV_COLUMNS = ['booking_id', 'reference', 'status', 'channel', 'stay_type', 'guest_name', 'check_in', 'check_out', 'nights', 'gross_ngn', 'commission_ngn', 'net_ngn', 'created_at'];
  var DAY = 864e5;

  function ds(v) {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v || '').slice(0, 10);
  }
  function parseIso(iso) {
    var p = String(iso || '').split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function addDays(iso, n) {
    return new Date(parseIso(iso).getTime() + n * DAY).toISOString().slice(0, 10);
  }
  function nightsBetween(a, b) {
    return Math.round((parseIso(b) - parseIso(a)) / DAY);
  }
  function isWeekendNight(iso) {
    var w = parseIso(iso).getUTCDay();
    return w === 5 || w === 6;
  }
  function round500(n) { return Math.round(Number(n) / 500) * 500; }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function pctOrNull(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function stayKey(v) {
    var s = String(v || '');
    if (s === 'three_bed') return 'three';
    if (s === 'two_bed') return 'two';
    return STAY_NAME[s] ? s : '';
  }
  function stayLabel(v) { return STAY_NAME[v] || STAY_NAME[stayKey(v)] || String(v || ''); }
  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
  function dayLabel(iso) {
    if (!iso) return '';
    return parseIso(ds(iso)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function isTestBooking(row) {
    if (!row) return false;
    if (Number(row.id) === TEST_BOOKING_ID) return true;
    return /TEST PRICE/i.test(String(row.notes || ''));
  }
  function isPaid(row) { return PAID.indexOf(String(row.status || '')) >= 0; }
  function otaChannel(channel) {
    return ['airbnb', 'booking', 'booking.com', 'booking_com', 'vrbo'].indexOf(String(channel || '').toLowerCase()) >= 0;
  }

  function ruleActive(rule) {
    return !!rule && rule.active !== false && rule.active !== 'f' && rule.active !== 0;
  }
  function ruleStayOk(rule, stay) {
    var key = stayKey(rule.stay_option || rule.stayOption);
    return !key || key === stay;
  }
  function ruleOverlapsNight(rule, night) {
    var start = ds(rule.start_date || rule.startDate);
    var end = ds(rule.end_date || rule.endDate);
    if (start && night < start) return false;
    if (end && night > end) return false;
    return true;
  }
  function ruleOverlapsStay(rule, checkIn, checkOut) {
    var start = ds(rule.start_date || rule.startDate);
    var end = ds(rule.end_date || rule.endDate);
    if (start && checkOut <= start) return false;
    if (end && checkIn > end) return false;
    return true;
  }
  function ruleMinNights(rule) {
    var min = parseInt(rule.min_nights != null ? rule.min_nights : rule.minNights, 10);
    return min > 0 ? min : 0;
  }
  function ruleApplies(rule, stay, night, nights) {
    if (!ruleActive(rule) || !ruleStayOk(rule, stay) || !ruleOverlapsNight(rule, night)) return false;
    if ((rule.weekend_only || rule.weekendOnly) && !isWeekendNight(night)) return false;
    var min = ruleMinNights(rule);
    if (min > 0 && nights < min) return false;
    return true;
  }

  function matchingRules(rules, stay, night, nights) {
    return (rules || []).filter(function (r) { return ruleApplies(r, stay, night, nights); });
  }

  function simulateStay(opts) {
    opts = opts || {};
    var stay = stayKey(opts.stay);
    var checkIn = ds(opts.checkIn);
    var checkOut = ds(opts.checkOut);
    if (!Pricing || !Pricing.STAYS[stay]) return { ok: false, error: 'Choose a stay.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return { ok: false, error: 'Choose your dates.' };
    var nights = nightsBetween(checkIn, checkOut);
    if (!(nights > 0)) return { ok: false, error: 'Check-out must be after check-in.' };

    var weekendPct = pctOrNull(opts.weekendUpliftPct);
    var seasonalPct = pctOrNull(opts.seasonalAdjustPct);
    var extendedPct = pctOrNull(opts.extendedStayDiscountPct);
    var rules = opts.rules || [];
    var custom = weekendPct != null || seasonalPct != null || extendedPct != null;
    var base = Pricing.STAYS[stay];
    var lines = [];
    var subtotal = 0;
    var minNights = 2;
    var i, night, rate, labels, applied, card, rule, wPct, sPct, ePct;

    for (i = 0; i < nights; i++) {
      night = addDays(checkIn, i);
      applied = matchingRules(rules, stay, night, nights);
      applied.forEach(function (r) {
        var m = parseInt(r.min_nights != null ? r.min_nights : r.minNights, 10);
        if (m > minNights) minNights = m;
      });
      labels = [];
      if (!custom) {
        card = Pricing.nightly(stay, parseIso(night));
        rate = card.ngn;
        labels.push(card.label);
      } else {
        rate = base.ngn;
        labels.push('Base');
        if (isWeekendNight(night)) {
          wPct = weekendPct != null ? weekendPct : 10;
          rate = rate * (1 + wPct / 100);
          labels.push('Weekend ' + wPct + '%');
        }
        if (seasonalPct) {
          rate = rate * (1 + seasonalPct / 100);
          labels.push('Seasonal ' + seasonalPct + '%');
        }
      }
      for (var r = 0; r < applied.length; r++) {
        rule = applied[r];
        wPct = pctOrNull(rule.weekend_uplift_pct != null ? rule.weekend_uplift_pct : rule.weekendUpliftPct);
        sPct = pctOrNull(rule.seasonal_adjust_pct != null ? rule.seasonal_adjust_pct : rule.seasonalAdjustPct);
        if (wPct && isWeekendNight(night)) {
          rate = rate * (1 + wPct / 100);
          labels.push((rule.name || 'Rule') + ' weekend ' + wPct + '%');
        }
        if (sPct) {
          rate = rate * (1 + sPct / 100);
          labels.push((rule.name || 'Rule') + ' seasonal ' + sPct + '%');
        }
      }
      rate = round500(rate);
      subtotal += rate;
      lines.push({ date: night, weekend: isWeekendNight(night), ngn: rate, label: labels.join(', ') });
    }

    var discountPct = 0;
    var discountLabel = '';
    if (extendedPct != null && nights >= 7) {
      discountPct = extendedPct;
      discountLabel = 'Extended stay, ' + extendedPct + '%';
    } else if (!custom) {
      var quoted = Pricing.quote(stay, checkIn, checkOut, 1);
      if (quoted && quoted.ok && quoted.discountPct) {
        discountPct = quoted.discountPct * 100;
        discountLabel = quoted.discountLabel;
      }
    }
    rules.forEach(function (rule) {
      if (!ruleActive(rule) || !ruleStayOk(rule, stay) || !ruleOverlapsStay(rule, checkIn, checkOut)) return;
      ePct = pctOrNull(rule.extended_stay_discount_pct != null ? rule.extended_stay_discount_pct : rule.extendedStayDiscountPct);
      var min = ruleMinNights(rule);
      if (min > minNights) minNights = min;
      if (ePct && nights >= Math.max(7, min || 7) && ePct > discountPct) {
        discountPct = ePct;
        discountLabel = (rule.name || 'Rule') + ', ' + ePct + '%';
      }
    });

    var discount = round500(subtotal * (discountPct / 100));
    var total = subtotal - discount;
    var otaCommissionNgn = Math.round(total * OTA_COMMISSION);
    var blockedByMin = nights < minNights;
    return {
      ok: true,
      stay: stay,
      stayName: base.name,
      checkIn: checkIn,
      checkOut: checkOut,
      nights: nights,
      minNights: minNights,
      minStayOk: !blockedByMin,
      lines: lines,
      subtotalNgn: subtotal,
      discountPct: discountPct,
      discountLabel: discountLabel,
      discountNgn: discount,
      totalNgn: total,
      adrNgn: nights ? Math.round(total / nights) : 0,
      otaCommissionPct: 15,
      otaCommissionNgn: otaCommissionNgn,
      directSavingsNgn: otaCommissionNgn,
      publicCheckoutUnchanged: true
    };
  }

  function reviewRequestDraft(guest) {
    guest = guest || {};
    var name = firstName(guest.guest_name || guest.name);
    var stay = stayLabel(guest.stay_option || guest.stay);
    var out = dayLabel(guest.check_out || guest.checkOut);
    var lines = [
      'Hello' + (name ? ' ' + name : '') + ',',
      '',
      'Thank you for staying with Tojayd Stays' + (stay ? ' in the ' + stay.toLowerCase() : '') + (out ? ', checking out on ' + out : '') + '. I hope the house was restful.',
      '',
      'If you have a minute, a short review of your stay would help other guests know what to expect. There is no pressure.',
      '',
      'We would be glad to welcome you back.',
      '',
      'Tojayd Stays',
      '+234 707 006 9822',
      'tojaydlagos.com'
    ];
    return lines.join('\n');
  }

  function repeatDirectDraft(guest) {
    guest = guest || {};
    var name = firstName(guest.guest_name || guest.name);
    var lines = [
      'Hello' + (name ? ' ' + name : '') + ',',
      '',
      'If you are planning another stay in Sangotedo, you can book directly at tojaydlagos.com/book/. A direct booking has 0% OTA service fees.',
      '',
      'The house has 24/7 solar power, every bedroom is en suite, and the compound is private and secure. Check-in is from 2pm, check-out by 11am. Minimum stay is 2 nights.',
      '',
      'Tell me the dates that suit you and I will confirm availability.',
      '',
      'Tojayd Stays',
      '+234 707 006 9822',
      'tojaydlagos.com/book/'
    ];
    return lines.join('\n');
  }

  function daysSince(checkOut, today) {
    return Math.round((parseIso(ds(today)) - parseIso(ds(checkOut))) / DAY);
  }

  function postStayGuests(bookings, today) {
    today = ds(today);
    return (bookings || []).filter(function (b) {
      if (isTestBooking(b) || !isPaid(b)) return false;
      var out = ds(b.check_out);
      if (!out) return false;
      var days = daysSince(out, today);
      return days >= 1 && days <= 30;
    }).map(function (b) {
      var days = daysSince(b.check_out, today);
      return {
        id: b.id,
        guest_name: b.guest_name || 'Guest',
        stay_option: stayKey(b.stay_option) || b.stay_option,
        stayName: stayLabel(b.stay_option),
        channel: b.channel || '',
        check_in: ds(b.check_in),
        check_out: ds(b.check_out),
        daysSinceCheckout: days,
        reviewDue: days >= 1,
        reviewDraft: reviewRequestDraft(b),
        repeatDraft: repeatDirectDraft(b)
      };
    }).sort(function (a, b) { return a.daysSinceCheckout - b.daysSinceCheckout; });
  }

  function csvEscape(value) {
    var s = value == null ? '' : String(value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function bookingReference(row) {
    return row.pay_ref || row.link_token || ('TJ-' + row.id);
  }

  function commissionFor(row) {
    if (row.commission_ngn != null && row.commission_ngn !== '') return Math.round(num(row.commission_ngn));
    if (otaChannel(row.channel)) return Math.round(num(row.amount) * OTA_COMMISSION);
    return 0;
  }

  function monthBounds(month) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return null;
    var start = month + '-01';
    var next = addDays(start, 32).slice(0, 8) + '01';
    return { start: start, next: next };
  }

  function csvRows(bookings, month) {
    var bounds = monthBounds(month);
    return (bookings || []).filter(function (b) {
      if (Number(b.id) === TEST_BOOKING_ID) return false;
      if (!bounds) return true;
      var cin = ds(b.check_in);
      return cin >= bounds.start && cin < bounds.next;
    }).map(function (b) {
      var gross = Math.round(num(b.amount));
      var commission = commissionFor(b);
      var nights = nightsBetween(ds(b.check_in), ds(b.check_out));
      return {
        booking_id: b.id,
        reference: bookingReference(b),
        status: b.status || '',
        channel: b.channel || '',
        stay_type: stayLabel(b.stay_option),
        guest_name: b.guest_name || '',
        check_in: ds(b.check_in),
        check_out: ds(b.check_out),
        nights: nights > 0 ? nights : 0,
        gross_ngn: gross,
        commission_ngn: commission,
        net_ngn: gross - commission,
        created_at: b.created_at instanceof Date ? b.created_at.toISOString() : String(b.created_at || '')
      };
    });
  }

  function toCsv(bookings, month) {
    var rows = csvRows(bookings, month);
    var lines = [CSV_COLUMNS.join(',')];
    rows.forEach(function (row) {
      lines.push(CSV_COLUMNS.map(function (col) { return csvEscape(row[col]); }).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  return {
    TEST_BOOKING_ID: TEST_BOOKING_ID,
    OTA_COMMISSION: OTA_COMMISSION,
    CSV_COLUMNS: CSV_COLUMNS,
    PAID: PAID,
    stayKey: stayKey,
    stayLabel: stayLabel,
    isTestBooking: isTestBooking,
    isPaid: isPaid,
    simulateStay: simulateStay,
    reviewRequestDraft: reviewRequestDraft,
    repeatDirectDraft: repeatDirectDraft,
    postStayGuests: postStayGuests,
    csvEscape: csvEscape,
    csvRows: csvRows,
    toCsv: toCsv,
    monthBounds: monthBounds,
    commissionFor: commissionFor
  };
});
