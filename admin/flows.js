/* Phase 3 WhatsApp guest and lead flow drafts for the staff portal.
   Draft-only: never sends WhatsApp or email. Safe to load in the browser or in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydFlows = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PHONE = '+234 707 006 9822';
  var STAY = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite', three_bed: '3 bedrooms', two_bed: '2 bedrooms' };
  var FLOWS = [
    ['booking_confirmed', 'Booking confirmed'],
    ['day_before', 'Day-before check-in'],
    ['checkout_930', '9:30 AM check-out reminder'],
    ['post_stay_review', 'Post-stay review request'],
    ['lead_ack', 'Inbound lead acknowledgement']
  ];

  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
  function ds(v) { return String(v || '').slice(0, 10); }
  function dayLabel(iso) {
    if (!iso) return '';
    return new Date(ds(iso) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function stayLabel(v) { return STAY[v] || ''; }
  function originOf(opts) {
    var o = (opts && (opts.origin || opts.site)) || 'https://tojaydlagos.com';
    return String(o).replace(/\/$/, '');
  }
  function guestLink(opts) {
    opts = opts || {};
    if (opts.guestLink) return String(opts.guestLink);
    var token = opts.token || opts.inviteToken || '';
    if (!token) return originOf(opts) + '/guest-details/';
    return originOf(opts) + '/guest-details/?b=' + token;
  }
  function hello(name) {
    var n = firstName(name);
    return 'Hello' + (n ? ' ' + n : '') + ', this is Tojayd Stays.';
  }
  function signOff() { return ['', 'Tojayd Stays', PHONE]; }

  function bookingConfirmedDraft(opts) {
    opts = opts || {};
    var stay = stayLabel(opts.stay || opts.stay_option) || 'your stay';
    var dates = opts.checkIn && opts.checkOut ? (dayLabel(opts.checkIn) + ' to ' + dayLabel(opts.checkOut)) : '';
    var lines = [
      hello(opts.name || opts.guest || opts.guest_name),
      '',
      'Your booking is confirmed for ' + stay + (dates ? ', ' + dates : '') + '.',
      'Check-in is from 2pm, check-out by 11am. The house has 24/7 solar power.',
      '',
      'Before arrival, please fill in guest details, upload ID and sign here:',
      guestLink(opts),
      '',
      'We send the address and door code the day before you arrive, once registration is done.'
    ].concat(signOff());
    return lines.join('\n');
  }

  function idReady(opts) {
    opts = opts || {};
    if (opts.idVerified === true || opts.idWhatsAppVerified === true) return true;
    if (opts.idUploaded === true) return true;
    var segs = opts.segments || [];
    var id = segs.filter(function (s) { return s && s.key === 'id'; })[0];
    return !!(id && id.ready);
  }

  function dayBeforeDraft(opts) {
    opts = opts || {};
    var stay = stayLabel(opts.stay || opts.stay_option) || 'your stay';
    var dates = opts.checkIn && opts.checkOut ? (dayLabel(opts.checkIn) + ' to ' + dayLabel(opts.checkOut)) : '';
    var ready = idReady(opts);
    var lines = [hello(opts.name || opts.guest || opts.guest_name), ''];
    if (!ready) {
      lines.push('ID is not verified yet. Please finish guest registration and ID before we send the address and door code.');
      lines.push(guestLink(opts));
      lines.push('');
    }
    lines.push('Your ' + stay + (dates ? ' from ' + dates : '') + ' starts tomorrow. Check-in is from 2pm.');
    if (ready) {
      lines.push('We send the address and door code the day before you arrive.');
    } else {
      lines.push('The address and door code stay on hold until ID is verified.');
    }
    lines.push('Self check-in uses a keypad. The house has 24/7 solar power.');
    return lines.concat(signOff()).join('\n');
  }

  function checkoutReminderDraft(opts) {
    opts = opts || {};
    var stay = stayLabel(opts.stay || opts.stay_option) || 'your stay';
    var lines = [
      hello(opts.name || opts.guest || opts.guest_name),
      '',
      'A reminder that check-out for ' + stay + ' is by 11am today.',
      'Please leave the keys as arranged and message if you need a later collection.',
      'A caution deposit is held against damage or missing items, then released after the turnover check.'
    ].concat(signOff());
    return lines.join('\n');
  }

  function reviewRequestDraft(opts) {
    opts = opts || {};
    var stay = stayLabel(opts.stay || opts.stay_option) || 'your stay';
    var lines = [
      hello(opts.name || opts.guest || opts.guest_name),
      '',
      'Thank you for staying with us in the ' + stay.toLowerCase() + '.',
      'If you have a moment, a short review of the stay would help other guests.',
      'If anything was not right, reply here and we will look into it.'
    ].concat(signOff());
    return lines.join('\n');
  }

  function slaLine(opts) {
    opts = opts || {};
    var sla = opts.sla || {};
    if (sla.overdue || opts.slaOverdue) return 'SLA: reply overdue. We aim to answer within 2 hours.';
    if (sla.waitLabel) return 'SLA: ' + sla.waitLabel + '. We aim to answer within 2 hours.';
    return 'SLA: we aim to answer within 2 hours.';
  }

  function leadAckDraft(opts) {
    opts = opts || {};
    var stay = stayLabel(opts.stay || opts.unit_size);
    var dates = opts.checkIn && opts.checkOut ? (dayLabel(opts.checkIn) + ' to ' + dayLabel(opts.checkOut)) : '';
    var lines = [
      hello(opts.name || opts.guest || opts.guest_name),
      '',
      'Thank you for getting in touch about ' + (stay || 'a stay') + (dates ? ' from ' + dates : ' in Sangotedo') + '.',
      'The house has 24/7 solar power, every bedroom is en suite, and check-in is from 2pm.',
      slaLine(opts),
      'Tell me the dates and how many guests, and I will confirm availability and the total.'
    ].concat(signOff());
    return lines.join('\n');
  }

  function draftFor(kind, opts) {
    if (kind === 'booking_confirmed') return bookingConfirmedDraft(opts);
    if (kind === 'day_before') return dayBeforeDraft(opts);
    if (kind === 'checkout_930') return checkoutReminderDraft(opts);
    if (kind === 'post_stay_review') return reviewRequestDraft(opts);
    if (kind === 'lead_ack') return leadAckDraft(opts);
    return '';
  }

  function dayBeforeGate(opts) {
    var ready = idReady(opts);
    return {
      idVerified: ready,
      held: !ready,
      warning: ready ? '' : 'ID is not verified yet. The day-before draft asks the guest to finish registration before the address is sent.'
    };
  }

  return {
    PHONE: PHONE,
    FLOWS: FLOWS,
    bookingConfirmedDraft: bookingConfirmedDraft,
    dayBeforeDraft: dayBeforeDraft,
    checkoutReminderDraft: checkoutReminderDraft,
    reviewRequestDraft: reviewRequestDraft,
    leadAckDraft: leadAckDraft,
    draftFor: draftFor,
    dayBeforeGate: dayBeforeGate,
    guestLink: guestLink,
    idReady: idReady
  };
});
