/* Lead score, SLA, arrival readiness and saved views for the staff portal.
   Safe to load in the browser or in Node tests. Draft-only: never sends WhatsApp or email. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydReadiness = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TEST_BOOKING_ID = 4;
  var HIGH_VALUE_NGN = 500000;
  var SLA_HOURS = 2;
  var MULTI_WEEK_NIGHTS = 14;
  var PAID = ['paid', 'confirmed', 'registered', 'checked_in', 'checked_out'];
  var PENDING = ['pending_payment', 'payment_link'];
  var PIPELINE_VIEWS = [
    ['all', 'All active'],
    ['needs_reply', 'Needs reply'],
    ['high_value', 'High value (₦500k+)'],
    ['corporate', 'Corporate & partners'],
    ['quoted', 'Quoted — awaiting payment']
  ];
  var BOOKING_VIEWS = [
    ['all', 'All'],
    ['arriving_14', 'Arriving in 14 days'],
    ['missing_id', 'Missing ID'],
    ['paid', 'Paid'],
    ['pending', 'Pending']
  ];
  var STAY = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite', three_bed: '3 bedrooms', two_bed: '2 bedrooms' };

  function ds(v) { return String(v || '').slice(0, 10); }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function naira(n) { return '₦' + Math.round(num(n)).toLocaleString('en-GB'); }
  function nightsBetween(a, b) {
    if (!a || !b) return 0;
    return Math.round((Date.parse(ds(b) + 'T00:00:00Z') - Date.parse(ds(a) + 'T00:00:00Z')) / 864e5);
  }
  function addDays(iso, n) {
    return new Date(Date.parse(ds(iso) + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  }
  function todayLagos(now) {
    var t = now == null ? Date.now() : (now instanceof Date ? now.getTime() : Number(now) || Date.now());
    return new Date(t + 36e5).toISOString().slice(0, 10);
  }
  function stayLabel(v) { return STAY[v] || ''; }

  function isTestBooking(row) {
    if (!row) return false;
    if (Number(row.id) === TEST_BOOKING_ID) return true;
    return /TEST PRICE/i.test(String(row.notes || ''));
  }
  function isPaid(row) { return PAID.indexOf(String(row && row.status || '')) >= 0; }
  function isPending(row) { return PENDING.indexOf(String(row && row.status || '')) >= 0; }

  function parseLeadNotes(notes) {
    var text = String(notes || '');
    var stay = '', checkIn = '', checkOut = '', budget = 0;
    var stayHit = text.match(/Stay:\s*([^\n.]+)/i);
    var inHit = text.match(/Check-in:\s*(\d{4}-\d{2}-\d{2})/i);
    var outHit = text.match(/Check-out:\s*(\d{4}-\d{2}-\d{2})/i);
    var budHit = text.match(/Budget:\s*[₦N]?\s*([\d,]+)/i);
    if (stayHit) {
      var label = stayHit[1].trim().toLowerCase();
      if (label.indexOf('entire') >= 0) stay = 'entire';
      else if (label.indexOf('3') >= 0) stay = 'three';
      else if (label.indexOf('2') >= 0) stay = 'two';
      else if (label.indexOf('master') >= 0) stay = 'master';
    }
    if (inHit) checkIn = inHit[1];
    if (outHit) checkOut = outHit[1];
    if (budHit) budget = Math.round(Number(String(budHit[1]).replace(/,/g, '')) || 0);
    return { stay: stay, checkIn: checkIn, checkOut: checkOut, budgetNgn: budget };
  }

  function haystack(card) {
    return [card && card.name, card && card.org, card && card.notes, card && card.source, card && card.channel, card && card.stay]
      .map(function (x) { return String(x || '').toLowerCase(); }).join(' ');
  }
  function isCorporate(card) {
    if (!card) return false;
    var hay = haystack(card);
    if (card.org && String(card.org).trim() && String(card.org).trim() !== String(card.name || '').trim()) return true;
    return /corporate|company|partner|organisation|organization|relocation|invoice/.test(hay);
  }
  function cardStay(card) {
    var parsed = parseLeadNotes(card && card.notes);
    return (card && (card.stay || card.unit_size)) || parsed.stay || '';
  }
  function cardDates(card) {
    var parsed = parseLeadNotes(card && card.notes);
    return {
      checkIn: ds(card && (card.checkIn || card.check_in)) || parsed.checkIn,
      checkOut: ds(card && (card.checkOut || card.check_out)) || parsed.checkOut
    };
  }
  function estimatedValue(card) {
    if (!card) return 0;
    if (num(card.valueNgn) > 0) return Math.round(num(card.valueNgn));
    var parsed = parseLeadNotes(card.notes);
    if (parsed.budgetNgn > 0) return parsed.budgetNgn;
    return 0;
  }

  function hoursWaiting(card, now) {
    var stamp = card && (card.receivedAt || card.received_at || card.created_at || card.createdAt);
    if (!stamp) return 0;
    var t = stamp instanceof Date ? stamp.getTime() : Date.parse(stamp);
    if (!Number.isFinite(t)) return 0;
    var n = now == null ? Date.now() : (now instanceof Date ? now.getTime() : Number(now) || Date.now());
    return Math.max(0, (n - t) / 36e5);
  }
  function waitLabel(hours) {
    if (hours < 1) return Math.max(1, Math.round(hours * 60)) + 'm waiting';
    if (hours < 48) return Math.round(hours) + 'h waiting';
    return Math.round(hours / 24) + 'd waiting';
  }
  function slaState(card, now) {
    var hours = hoursWaiting(card, now);
    var isNew = String(card && card.stage || '') === 'new';
    var overdue = isNew && hours > SLA_HOURS;
    return {
      hours: hours,
      overdue: overdue,
      needsReply: isNew || overdue,
      label: overdue ? 'Reply overdue' : '',
      waitLabel: waitLabel(hours)
    };
  }

  function scoreLead(card, now) {
    card = card || {};
    var dates = cardDates(card);
    var nights = nightsBetween(dates.checkIn, dates.checkOut);
    var value = estimatedValue(card);
    var corporate = isCorporate(card);
    var multiWeek = nights >= MULTI_WEEK_NIGHTS;
    var today = todayLagos(now);
    var soon = dates.checkIn && dates.checkIn >= today && dates.checkIn <= addDays(today, 14);
    var sla = slaState(card, now);
    var reasons = [];
    if (corporate) reasons.push('Corporate');
    else if (multiWeek) reasons.push('Multi-week');
    if (value >= HIGH_VALUE_NGN) reasons.push(naira(value) + ' est.');
    if (soon) reasons.push('Check-in within 14 days');
    if (card.stage === 'quoted') reasons.push('Quoted');
    if (sla.hours > 0 && (card.stage === 'new' || sla.overdue)) reasons.push(sla.waitLabel);

    var priority = 'Standard';
    if (corporate || multiWeek || value >= HIGH_VALUE_NGN || soon) priority = 'High';
    else if (sla.overdue || card.stage === 'quoted' || value >= 200000) priority = 'Warm';

    return {
      priority: priority,
      valueNgn: value,
      corporate: corporate,
      multiWeek: multiWeek,
      checkInSoon: !!soon,
      sla: sla,
      explanation: reasons.join(' · ') || 'Standard enquiry',
      stay: cardStay(card),
      checkIn: dates.checkIn,
      checkOut: dates.checkOut
    };
  }

  function inviteEmail(invite) {
    return String((invite && (invite.email || invite.email_norm || (invite.details && invite.details.email))) || '').trim().toLowerCase();
  }
  function matchInvite(booking, invites) {
    if (!booking) return null;
    var list = invites || [];
    var id = Number(booking.id);
    var email = String(booking.email || '').trim().toLowerCase();
    var ref = String(booking.pay_ref || '').trim().toLowerCase();
    var cin = ds(booking.check_in || booking.checkIn);
    var cout = ds(booking.check_out || booking.checkOut);
    var byBooking = list.filter(function (i) { return Number(i.booking_id) === id; })[0];
    if (byBooking) return byBooking;
    if (ref) {
      var byRef = list.filter(function (i) {
        var blob = [i.pay_ref, i.booking_ref, i.guest_name_hint, i.notes].join(' ').toLowerCase();
        return blob.indexOf(ref) >= 0;
      })[0];
      if (byRef) return byRef;
    }
    if (email) {
      var byEmail = list.filter(function (i) { return inviteEmail(i) === email; })[0];
      if (byEmail) return byEmail;
    }
    return list.filter(function (i) {
      return ds(i.check_in) === cin && ds(i.check_out) === cout && cin;
    })[0] || null;
  }
  function truthyFlag(v) {
    return v === true || v === 'true' || v === 't' || v === 1 || v === '1';
  }
  function inviteDetails(invite) {
    if (!invite) return {};
    if (invite.details && typeof invite.details === 'object') return invite.details;
    return {};
  }
  function idOnWhatsApp(invite) {
    if (!invite) return false;
    var d = inviteDetails(invite);
    return truthyFlag(invite.idOnWhatsApp) || truthyFlag(invite.id_on_whatsapp) || truthyFlag(d.idOnWhatsApp);
  }
  function idWhatsAppVerified(invite, booking, ctx) {
    ctx = ctx || {};
    var map = ctx.idWhatsApp || {};
    var bid = booking && (booking.id || booking.booking_id);
    if (bid != null && (map[bid] || map[String(bid)])) return true;
    if (!invite) return false;
    var d = inviteDetails(invite);
    return truthyFlag(invite.idWhatsAppVerified) || truthyFlag(invite.id_whatsapp_verified) || truthyFlag(d.idWhatsAppVerified);
  }
  function idWhatsAppNote(invite, booking, ctx) {
    ctx = ctx || {};
    var notes = ctx.idWhatsAppNotes || {};
    var bid = booking && (booking.id || booking.booking_id);
    if (bid != null && notes[bid]) return String(notes[bid]);
    if (bid != null && notes[String(bid)]) return String(notes[String(bid)]);
    if (!invite) return '';
    var d = inviteDetails(invite);
    return String(invite.idWhatsAppNote || invite.id_whatsapp_note || d.idWhatsAppNote || '');
  }
  function ownerSignedAt(invite, booking, ctx) {
    ctx = ctx || {};
    var map = ctx.ownerSignoff || {};
    var bid = booking && (booking.id || booking.booking_id);
    if (bid != null && (map[bid] || map[String(bid)])) return map[bid] || map[String(bid)];
    if (!invite) return '';
    return invite.owner_signed_at || invite.ownerSignedAt || '';
  }
  function idUploaded(invite) {
    if (!invite) return false;
    if (invite.ids_deleted_at) return false;
    if (Number(invite.files) > 0) return true;
    if (idWhatsAppVerified(invite)) return true;
    return invite.status === 'submitted' || invite.status === 'verified';
  }
  function idReadyFor(invite, booking, ctx) {
    if (idWhatsAppVerified(invite, booking, ctx)) return true;
    return idUploaded(invite);
  }

  function turnoverOpen(stay) {
    if (!stay) return false;
    if ((stay.count_diffs && stay.count_diffs.length) || (stay.regressed_items && stay.regressed_items.length)) return true;
    if (stay.before && stay.before.notes) return true;
    if (stay.after && stay.after.notes) return true;
    if (stay.before && stay.before.has_photo) return true;
    if (stay.after && stay.after.has_photo) return true;
    return false;
  }
  function matchTurnover(booking, stays) {
    var name = String(booking && (booking.guest_name || booking.guest) || '').trim().toLowerCase();
    var cin = ds(booking && (booking.check_in || booking.checkIn));
    return (stays || []).filter(function (s) {
      var sameName = String(s.guest_name || '').trim().toLowerCase() === name && name;
      var sameIn = ds(s.check_in_date || (s.before && s.before.check_in_date) || (s.after && s.after.check_in_date)) === cin;
      return sameName || (sameIn && cin);
    })[0] || null;
  }
  function turnoverClear(booking, stays) {
    var hit = matchTurnover(booking, stays);
    if (!hit) return true;
    return !turnoverOpen(hit);
  }

  function checkinSent(booking, sentMap) {
    if (!booking) return false;
    if (sentMap && (sentMap[booking.id] || sentMap[String(booking.id)])) return true;
    return /\[check-in-sent\]/i.test(String(booking.notes || ''));
  }

  function arrivalReadiness(booking, ctx) {
    ctx = ctx || {};
    var invite = matchInvite(booking, ctx.invites);
    var paid = isPaid(booking);
    var id = idReadyFor(invite, booking, ctx);
    var clean = turnoverClear(booking, ctx.turnover);
    var sent = checkinSent(booking, ctx.checkinSent);
    var waVerified = idWhatsAppVerified(invite, booking, ctx);
    var signedAt = ownerSignedAt(invite, booking, ctx);
    var segments = [
      { key: 'paid', label: 'Paid', ready: paid },
      { key: 'id', label: 'ID Uploaded', ready: id },
      { key: 'turnover', label: 'Turnover Clear', ready: clean },
      { key: 'checkin', label: 'Check-in Sent', ready: sent }
    ];
    var readyCount = segments.filter(function (s) { return s.ready; }).length;
    var status = readyCount === 4 ? 'Ready' : (readyCount >= 2 ? 'In progress' : 'Needs attention');
    return {
      id: booking.id,
      guest: booking.guest_name || booking.guest || 'Guest',
      stay: booking.stay_option || booking.stay || '',
      stayName: stayLabel(booking.stay_option || booking.stay) || '',
      checkIn: ds(booking.check_in || booking.checkIn),
      checkOut: ds(booking.check_out || booking.checkOut),
      phone: booking.phone || '',
      email: booking.email || '',
      payRef: booking.pay_ref || '',
      amount: num(booking.amount),
      status: booking.status || '',
      inviteId: invite ? invite.id : null,
      inviteStatus: invite ? invite.status || '' : '',
      token: invite ? (invite.token || '') : '',
      idOnWhatsApp: idOnWhatsApp(invite),
      idWhatsAppVerified: waVerified,
      idWhatsAppNote: idWhatsAppNote(invite, booking, ctx),
      ownerSigned: !!signedAt,
      ownerSignedAt: signedAt || '',
      ownerSignedName: invite ? (invite.owner_signed_name || invite.ownerSignedName || '') : '',
      segments: segments,
      readyCount: readyCount,
      scoreLabel: readyCount + ' of 4 ready',
      pill: status,
      checkinSent: sent
    };
  }

  function upcomingArrivals(bookings, ctx) {
    ctx = ctx || {};
    var today = ctx.today || todayLagos(ctx.now);
    var horizon = addDays(today, 30);
    return (bookings || []).filter(function (b) {
      if (isTestBooking(b) || !isPaid(b)) return false;
      var cin = ds(b.check_in || b.checkIn);
      return cin >= today && cin <= horizon;
    }).sort(function (a, b) {
      return ds(a.check_in || a.checkIn).localeCompare(ds(b.check_in || b.checkIn));
    }).map(function (b) { return arrivalReadiness(b, ctx); });
  }

  function isActiveCard(card) {
    var stage = String(card && card.stage || '');
    return stage !== 'lost' && stage !== 'booked';
  }
  function matchesPipelineView(card, view, now) {
    view = view || 'all';
    if (view === 'all') return isActiveCard(card);
    if (!isActiveCard(card) && view !== 'quoted') return false;
    var score = card.score || scoreLead(card, now);
    if (view === 'needs_reply') return score.sla.needsReply;
    if (view === 'high_value') return score.valueNgn >= HIGH_VALUE_NGN;
    if (view === 'corporate') return score.corporate;
    if (view === 'quoted') return card.stage === 'quoted';
    return true;
  }
  function filterPipeline(cards, view, now) {
    return (cards || []).filter(function (c) { return matchesPipelineView(c, view, now); });
  }
  function pipelineViewCounts(cards, now) {
    var out = {};
    PIPELINE_VIEWS.forEach(function (v) {
      out[v[0]] = filterPipeline(cards, v[0], now).length;
    });
    return out;
  }

  function matchesBookingView(booking, view, ctx) {
    ctx = ctx || {};
    view = view || 'all';
    if (view === 'all') return true;
    var today = ctx.today || todayLagos(ctx.now);
    var cin = ds(booking.check_in || booking.checkIn);
    if (view === 'arriving_14') {
      if (isTestBooking(booking)) return false;
      return cin >= today && cin <= addDays(today, 14) && String(booking.status || '') !== 'cancelled';
    }
    if (view === 'missing_id') {
      if (isTestBooking(booking) || !isPaid(booking)) return false;
      return !idReadyFor(matchInvite(booking, ctx.invites), booking, ctx);
    }
    if (view === 'paid') return isPaid(booking);
    if (view === 'pending') return isPending(booking);
    return true;
  }
  function filterBookings(bookings, view, ctx) {
    return (bookings || []).filter(function (b) { return matchesBookingView(b, view, ctx); });
  }
  function bookingViewCounts(bookings, ctx) {
    var out = {};
    BOOKING_VIEWS.forEach(function (v) {
      out[v[0]] = filterBookings(bookings, v[0], ctx).length;
    });
    return out;
  }

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }
  function dayLabel(iso) {
    if (!iso) return '';
    return new Date(ds(iso) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function checkinReminderDraft(arrival) {
    arrival = arrival || {};
    var name = firstName(arrival.guest || arrival.guest_name || arrival.name);
    var stay = arrival.stayName || stayLabel(arrival.stay || arrival.stay_option) || 'your stay';
    var dates = arrival.checkIn && arrival.checkOut ? (dayLabel(arrival.checkIn) + ' to ' + dayLabel(arrival.checkOut)) : '';
    var lines = [
      'Hello' + (name ? ' ' + name : '') + ', this is Tojayd Stays.',
      '',
      'Your ' + stay + (dates ? ' from ' + dates : '') + ' is coming up. Check-in is from 2pm.',
      'Please complete guest registration and upload ID if you have not already.',
      'We send the address and door code the day before you arrive.',
      '',
      'Tojayd Stays',
      '+234 707 006 9822'
    ];
    return lines.join('\n');
  }

  function overdueQueueItems(cards, now) {
    return (cards || []).filter(function (c) {
      return scoreLead(c, now).sla.overdue;
    }).slice(0, 8).map(function (c) {
      var score = scoreLead(c, now);
      return {
        type: 'sla',
        title: 'Reply overdue',
        detail: (c.name || 'Lead') + '. ' + score.explanation + '. Copy a draft yourself; nothing is sent from here.',
        tab: 'pipeline',
        id: c.id,
        kind: c.kind
      };
    });
  }

  return {
    TEST_BOOKING_ID: TEST_BOOKING_ID,
    HIGH_VALUE_NGN: HIGH_VALUE_NGN,
    SLA_HOURS: SLA_HOURS,
    PIPELINE_VIEWS: PIPELINE_VIEWS,
    BOOKING_VIEWS: BOOKING_VIEWS,
    isTestBooking: isTestBooking,
    isPaid: isPaid,
    isPending: isPending,
    parseLeadNotes: parseLeadNotes,
    isCorporate: isCorporate,
    estimatedValue: estimatedValue,
    slaState: slaState,
    scoreLead: scoreLead,
    matchInvite: matchInvite,
    idUploaded: idUploaded,
    idOnWhatsApp: idOnWhatsApp,
    idWhatsAppVerified: idWhatsAppVerified,
    idReadyFor: idReadyFor,
    ownerSignedAt: ownerSignedAt,
    turnoverClear: turnoverClear,
    checkinSent: checkinSent,
    arrivalReadiness: arrivalReadiness,
    upcomingArrivals: upcomingArrivals,
    matchesPipelineView: matchesPipelineView,
    filterPipeline: filterPipeline,
    pipelineViewCounts: pipelineViewCounts,
    matchesBookingView: matchesBookingView,
    filterBookings: filterBookings,
    bookingViewCounts: bookingViewCounts,
    checkinReminderDraft: checkinReminderDraft,
    overdueQueueItems: overdueQueueItems,
    todayLagos: todayLagos,
    naira: naira
  };
});
