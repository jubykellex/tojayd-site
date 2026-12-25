/* Monthly owner report, account rollups and shortcut copy for the staff portal.
   Safe to load in the browser or in Node tests. Draft-only: never sends WhatsApp or email. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydExecutive = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TEST_BOOKING_ID = 4;
  var PAID = ['paid', 'confirmed', 'registered', 'checked_in', 'checked_out'];
  var STAY_NAME = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite', three_bed: '3 bedrooms', two_bed: '2 bedrooms' };
  var DAY = 864e5;
  var BUSINESS_PHONE = '+234 707 006 9822';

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
    if (!a || !b) return 0;
    var n = Math.round((parseIso(b) - parseIso(a)) / DAY);
    return n > 0 ? n : 0;
  }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function naira(n) { return Math.round(num(n)); }
  function stayKey(v) {
    var s = String(v || '');
    if (s === 'three_bed') return 'three';
    if (s === 'two_bed') return 'two';
    return STAY_NAME[s] ? s : 'entire';
  }
  function stayLabel(v) { return STAY_NAME[stayKey(v)] || STAY_NAME[v] || 'Entire home'; }
  function isTestBooking(row) {
    if (!row) return false;
    if (Number(row.id) === TEST_BOOKING_ID) return true;
    return /TEST PRICE/i.test(String(row.notes || ''));
  }
  function isPaid(row) { return PAID.indexOf(String(row.status || '')) >= 0; }
  function otaChannel(channel) {
    return ['airbnb', 'booking', 'booking.com', 'booking_com', 'vrbo'].indexOf(String(channel || '').toLowerCase()) >= 0;
  }
  function monthBounds(month) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return null;
    var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
    if (m < 1 || m > 12) return null;
    var start = month + '-01';
    var daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { start: start, next: addDays(start, daysInMonth), daysInMonth: daysInMonth };
  }
  function nightsInRange(checkIn, checkOut, start, next) {
    var from = ds(checkIn), to = ds(checkOut);
    if (!from || !to || to <= from) return 0;
    if (from < start) from = start;
    if (to > next) to = next;
    return nightsBetween(from, to);
  }
  function monthLabel(month) {
    var bounds = monthBounds(month);
    if (!bounds) return String(month || '');
    return parseIso(bounds.start).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  function emptyStayMix() {
    return {
      entire: { count: 0, nights: 0, revenueNgn: 0, label: 'Entire home' },
      three: { count: 0, nights: 0, revenueNgn: 0, label: '3 bedrooms' },
      two: { count: 0, nights: 0, revenueNgn: 0, label: '2 bedrooms' },
      master: { count: 0, nights: 0, revenueNgn: 0, label: 'Master suite' }
    };
  }
  function inMonthStamp(value, bounds) {
    var day = ds(value);
    return !!(day && bounds && day >= bounds.start && day < bounds.next);
  }
  function cardStamp(card) {
    return ds(card && (card.receivedAt || card.received_at || card.created_at || card.updated_at));
  }
  function isCorporateText(row) {
    var hay = [row && row.org, row && row.org_name, row && row.organisation, row && row.notes, row && row.fit_notes, row && row.name, row && row.guest_name]
      .map(function (x) { return String(x || '').toLowerCase(); }).join(' ');
    if (row && (row.org || row.org_name || row.organisation) && String(row.org || row.org_name || row.organisation).trim()) {
      var org = String(row.org || row.org_name || row.organisation).trim();
      var name = String(row.name || row.guest_name || row.contact_name || '').trim();
      if (org && org !== name) return true;
    }
    return /corporate|company|partner|organisation|organization|relocation|invoice/.test(hay);
  }
  function isPartnerRow(row) {
    if (!row) return false;
    if (row.kind === 'lead') return true;
    var hay = [row.org, row.notes, row.source, row.channel].map(function (x) { return String(x || '').toLowerCase(); }).join(' ');
    return /partner|agent/.test(hay);
  }

  function monthlyOwnerReport(opts) {
    opts = opts || {};
    var month = String(opts.month || '');
    var bounds = monthBounds(month);
    var bookings = opts.bookings || [];
    var cards = opts.cards || [];
    if (!bounds) {
      return { ok: false, error: 'bad_month', month: month, excludedTestBookingId: TEST_BOOKING_ID };
    }

    var revenueNgn = 0, paidBookings = 0, paidNights = 0;
    var direct = { count: 0, nights: 0, revenueNgn: 0 };
    var ota = { count: 0, nights: 0, revenueNgn: 0 };
    var mix = emptyStayMix();

    bookings.forEach(function (b) {
      if (isTestBooking(b) || !isPaid(b)) return;
      var nights = nightsInRange(b.check_in || b.checkIn, b.check_out || b.checkOut, bounds.start, bounds.next);
      if (!nights) return;
      var totalNights = nightsBetween(ds(b.check_in || b.checkIn), ds(b.check_out || b.checkOut));
      var amount = naira(b.amount);
      var share = totalNights > 0 ? Math.round(amount * nights / totalNights) : 0;
      var stay = stayKey(b.stay_option || b.stay);
      paidBookings += 1;
      paidNights += nights;
      revenueNgn += share;
      mix[stay].count += 1;
      mix[stay].nights += nights;
      mix[stay].revenueNgn += share;
      if (otaChannel(b.channel)) {
        ota.count += 1; ota.nights += nights; ota.revenueNgn += share;
      } else {
        direct.count += 1; direct.nights += nights; direct.revenueNgn += share;
      }
    });

    var occupancyPct = bounds.daysInMonth ? Math.round((paidNights / bounds.daysInMonth) * 1000) / 10 : 0;
    var adrNgn = paidNights ? Math.round(revenueNgn / paidNights) : 0;
    var revparNgn = bounds.daysInMonth ? Math.round(revenueNgn / bounds.daysInMonth) : 0;
    var channelTotal = direct.revenueNgn + ota.revenueNgn;
    var directSharePct = channelTotal ? Math.round((direct.revenueNgn / channelTotal) * 1000) / 10 : 0;
    var otaSharePct = channelTotal ? Math.round((ota.revenueNgn / channelTotal) * 1000) / 10 : 0;

    var monthCards = cards.filter(function (c) { return inMonthStamp(cardStamp(c), bounds); });
    var enquiryCount = monthCards.length;
    var bookedCount = monthCards.filter(function (c) { return String(c.stage || '') === 'booked'; }).length;
    var lostCount = monthCards.filter(function (c) { return String(c.stage || '') === 'lost'; }).length;
    var conversionPct = enquiryCount ? Math.round((bookedCount / enquiryCount) * 1000) / 10 : 0;

    return {
      ok: true,
      month: month,
      monthLabel: monthLabel(month),
      daysInMonth: bounds.daysInMonth,
      revenueNgn: revenueNgn,
      paidBookings: paidBookings,
      paidNights: paidNights,
      occupancyPct: occupancyPct,
      adrNgn: adrNgn,
      revparNgn: revparNgn,
      direct: direct,
      ota: ota,
      directSharePct: directSharePct,
      otaSharePct: otaSharePct,
      mix: mix,
      pipeline: {
        enquiries: enquiryCount,
        booked: bookedCount,
        lost: lostCount,
        conversionPct: conversionPct
      },
      excludedTestBookingId: TEST_BOOKING_ID,
      draftOnly: true
    };
  }

  function emailNorm(v) {
    var e = String(v || '').trim().toLowerCase();
    return e.indexOf('@') > 0 ? e : '';
  }
  function phoneNorm(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.indexOf('234') === 0) return d;
    if (d.charAt(0) === '0' && d.length === 11) return '234' + d.slice(1);
    return d;
  }
  function companyNorm(v) {
    return String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function laterStamp(a, b) {
    var left = String(a || ''), right = String(b || '');
    return left >= right ? left : right;
  }
  function accountType(group) {
    if (group.corporate) return 'Corporate';
    if (group.partner) return 'Partner';
    if (group.paidStays >= 2 || group.recordCount >= 2) return 'Repeat Guest';
    return 'Lead';
  }
  function findParent(parent, i) {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  }
  function union(parent, a, b) {
    var pa = findParent(parent, a), pb = findParent(parent, b);
    if (pa !== pb) parent[pb] = pa;
  }

  function collectRecords(opts) {
    opts = opts || {};
    var records = [];
    (opts.bookings || []).forEach(function (b) {
      if (isTestBooking(b)) return;
      records.push({
        source: 'booking',
        kind: 'booking',
        id: b.id,
        name: b.guest_name || b.guest || b.name || ('Booking ' + b.id),
        email: b.email || '',
        phone: b.phone || '',
        org: b.org || b.organisation || '',
        notes: b.notes || '',
        channel: b.channel || '',
        status: b.status || '',
        amount: naira(b.amount),
        paid: isPaid(b),
        stay: b.stay_option || b.stay || '',
        checkIn: ds(b.check_in || b.checkIn),
        checkOut: ds(b.check_out || b.checkOut),
        activity: ds(b.paid_at || b.created_at || b.check_in || b.checkIn)
      });
    });
    (opts.cards || []).forEach(function (c) {
      records.push({
        source: c.kind === 'lead' ? 'lead' : 'enquiry',
        kind: c.kind || 'enquiry',
        id: c.id,
        name: c.name || c.contact_name || c.org || ('Record ' + c.id),
        email: c.email || c.contact_email || '',
        phone: c.phone || c.contact_phone || '',
        org: c.org || c.org_name || '',
        notes: c.notes || c.fit_notes || '',
        channel: c.channel || c.source || '',
        status: c.stage || '',
        amount: 0,
        paid: false,
        stay: c.stay || '',
        checkIn: ds(c.checkIn || c.check_in),
        checkOut: ds(c.checkOut || c.check_out),
        activity: ds(c.receivedAt || c.updated_at || c.created_at)
      });
    });
    (opts.enquiries || []).forEach(function (e) {
      records.push({
        source: 'enquiry',
        kind: 'enquiry',
        id: e.id,
        name: e.full_name || e.name || ('Enquiry ' + e.id),
        email: e.email_norm || e.email || '',
        phone: e.phone_e164 || e.phone || '',
        org: e.org || '',
        notes: e.outcome_raw || e.notes || '',
        channel: e.channel || e.source || '',
        status: e.status || '',
        amount: 0,
        paid: false,
        stay: e.unit_size || e.stay || '',
        checkIn: ds(e.check_in),
        checkOut: ds(e.check_out),
        activity: ds(e.received_at)
      });
    });
    (opts.leads || []).forEach(function (l) {
      records.push({
        source: 'lead',
        kind: 'lead',
        id: l.id,
        name: l.contact_name || l.org_name || ('Lead ' + l.id),
        email: l.contact_email || l.email || '',
        phone: l.contact_phone || l.phone || '',
        org: l.org_name || l.org || '',
        notes: l.fit_notes || l.notes || '',
        channel: l.channel || '',
        status: l.stage || '',
        amount: 0,
        paid: false,
        stay: '',
        checkIn: '',
        checkOut: '',
        activity: ds(l.updated_at || l.created_at)
      });
    });
    return records;
  }

  function rollupAccounts(opts) {
    var records = collectRecords(opts);
    var parent = records.map(function (_, i) { return i; });
    var emailAt = {}, phoneAt = {}, companyAt = {};

    records.forEach(function (r, i) {
      var email = emailNorm(r.email);
      var phone = phoneNorm(r.phone);
      var company = companyNorm(r.org);
      if (email) {
        if (emailAt[email] != null) union(parent, emailAt[email], i);
        else emailAt[email] = i;
      }
      if (phone) {
        if (phoneAt[phone] != null) union(parent, phoneAt[phone], i);
        else phoneAt[phone] = i;
      }
      if (company) {
        if (companyAt[company] != null) union(parent, companyAt[company], i);
        else companyAt[company] = i;
      }
    });

    var groups = {};
    records.forEach(function (r, i) {
      var root = findParent(parent, i);
      if (!groups[root]) {
        groups[root] = {
          key: 'acct-' + root,
          name: r.org || r.name,
          email: emailNorm(r.email),
          phone: r.phone || '',
          org: r.org || '',
          records: [],
          paidStays: 0,
          enquiryCount: 0,
          recordCount: 0,
          lifetimeSpendNgn: 0,
          lastActivity: '',
          corporate: false,
          partner: false,
          openKind: r.kind,
          openId: r.id
        };
      }
      var g = groups[root];
      g.records.push(r);
      g.recordCount += 1;
      if (r.source !== 'booking') g.enquiryCount += 1;
      if (r.paid) {
        g.paidStays += 1;
        g.lifetimeSpendNgn += naira(r.amount);
      }
      if (r.org && !g.org) g.org = r.org;
      if (r.org) g.name = r.org;
      else if (!g.name) g.name = r.name;
      if (emailNorm(r.email) && !g.email) g.email = emailNorm(r.email);
      if (r.phone && !g.phone) g.phone = r.phone;
      g.lastActivity = laterStamp(g.lastActivity, r.activity);
      if (isCorporateText(r)) g.corporate = true;
      if (isPartnerRow(r)) g.partner = true;
      if (r.kind === 'booking' && r.paid) { g.openKind = 'booking'; g.openId = r.id; }
      else if (!g.openId) { g.openKind = r.kind; g.openId = r.id; }
    });

    return Object.keys(groups).map(function (k) {
      var g = groups[k];
      g.type = accountType(g);
      g.staysEnquiries = g.recordCount;
      g.followUpDraft = followUpDraft(g);
      return g;
    }).sort(function (a, b) {
      if (b.lifetimeSpendNgn !== a.lifetimeSpendNgn) return b.lifetimeSpendNgn - a.lifetimeSpendNgn;
      return String(b.lastActivity).localeCompare(String(a.lastActivity));
    });
  }

  function filterAccounts(accounts, q) {
    var needle = String(q || '').trim().toLowerCase();
    if (!needle) return (accounts || []).slice();
    return (accounts || []).filter(function (a) {
      var hay = [a.name, a.type, a.email, a.phone, a.org].map(function (x) { return String(x || '').toLowerCase(); }).join(' ');
      return hay.indexOf(needle) >= 0;
    });
  }
  function sortAccounts(accounts, sort) {
    var rows = (accounts || []).slice();
    if (sort === 'activity') {
      rows.sort(function (a, b) { return String(b.lastActivity).localeCompare(String(a.lastActivity)); });
    } else {
      rows.sort(function (a, b) {
        if (b.lifetimeSpendNgn !== a.lifetimeSpendNgn) return b.lifetimeSpendNgn - a.lifetimeSpendNgn;
        return String(b.lastActivity).localeCompare(String(a.lastActivity));
      });
    }
    return rows;
  }

  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
  function followUpDraft(account) {
    account = account || {};
    var name = firstName(account.name);
    var lines = [
      'Hello' + (name ? ' ' + name : '') + ',',
      '',
      'This is Tojayd Stays. I am following up on your stay with us in Sangotedo.',
      'The house has 24/7 solar power, every bedroom is en suite, and check-in is from 2pm.',
      'Tell me the dates you have in mind and I will confirm availability.',
      '',
      'Tojayd Stays',
      BUSINESS_PHONE
    ];
    return lines.join('\n');
  }

  var SHORTCUTS = [
    ['Command palette', 'Cmd+K / Ctrl+K'],
    ['Close drawer or modal', 'Esc'],
    ['Navigate 30-day occupancy strip', 'Left / Right'],
    ['Navigate palette results', 'Up / Down'],
    ['Keyboard shortcuts', '?']
  ];

  return {
    TEST_BOOKING_ID: TEST_BOOKING_ID,
    BUSINESS_PHONE: BUSINESS_PHONE,
    SHORTCUTS: SHORTCUTS,
    monthBounds: monthBounds,
    monthLabel: monthLabel,
    nightsBetween: nightsBetween,
    nightsInRange: nightsInRange,
    isTestBooking: isTestBooking,
    isPaid: isPaid,
    stayLabel: stayLabel,
    monthlyOwnerReport: monthlyOwnerReport,
    rollupAccounts: rollupAccounts,
    filterAccounts: filterAccounts,
    sortAccounts: sortAccounts,
    followUpDraft: followUpDraft,
    emailNorm: emailNorm,
    phoneNorm: phoneNorm,
    companyNorm: companyNorm
  };
});
