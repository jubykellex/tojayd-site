/* Shared pipeline helpers for the staff portal. Safe to load in the browser or in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydPipeline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STAGES = [
    ['new', 'New'],
    ['contacted', 'Contacted'],
    ['quoted', 'Quoted'],
    ['booked', 'Booked'],
    ['lost', 'Lost']
  ];
  var SOURCES = [
    ['all', 'All'],
    ['website', 'Website'],
    ['whatsapp', 'WhatsApp'],
    ['gmail', 'Gmail'],
    ['manual', 'Manual']
  ];
  var STAY = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite', three_bed: '3 bedrooms', two_bed: '2 bedrooms' };
  var NEXT = { new: 'contacted', contacted: 'quoted', quoted: 'booked', booked: null, lost: null };
  var ENQUIRY_TO_STAGE = {
    new: 'new', drafted: 'contacted', awaiting_j_approval: 'contacted', replied: 'contacted',
    quoted: 'quoted', viewing: 'quoted', hold: 'quoted', booked: 'booked', lost: 'lost', spam: 'lost'
  };
  var LEAD_TO_STAGE = {
    new: 'new', drafted: 'contacted', sent: 'contacted', replied: 'contacted',
    qualified: 'quoted', hold: 'quoted', bounced: 'lost'
  };
  var STAGE_TO_ENQUIRY = { new: 'new', contacted: 'replied', quoted: 'quoted', booked: 'booked', lost: 'lost' };
  var STAGE_TO_LEAD = { new: 'new', contacted: 'sent', quoted: 'qualified', booked: 'qualified', lost: 'bounced' };

  function stayKey(v) {
    var s = String(v || '');
    if (s === 'three_bed') return 'three';
    if (s === 'two_bed') return 'two';
    return STAY[s] ? s : '';
  }
  function stayLabel(v) { return STAY[v] || STAY[stayKey(v)] || ''; }
  function enquiryStage(status) { return ENQUIRY_TO_STAGE[String(status || '')] || 'new'; }
  function leadStage(stage) { return LEAD_TO_STAGE[String(stage || '')] || 'new'; }
  function nextStage(stage) { return NEXT[stage] || null; }
  function enquiryStatusFor(stage) { return STAGE_TO_ENQUIRY[stage] || null; }
  function leadStageFor(stage) { return STAGE_TO_LEAD[stage] || null; }

  function sourceBucket(source, channel) {
    var s = String(source || '').toLowerCase();
    var c = String(channel || '').toLowerCase();
    if (s.indexOf('whatsapp') >= 0 || c === 'whatsapp') return 'whatsapp';
    if (s.indexOf('gmail') >= 0 || s.indexOf('email') >= 0 || c === 'email' || c === 'gmail') return 'gmail';
    if (s.indexOf('website') >= 0 || s === 'form' || c === 'website' || c === 'form') return 'website';
    return 'manual';
  }

  function haystack(card) {
    return [card.name, card.phone, card.email, card.notes, card.org, card.source, card.channel, card.stay]
      .map(function (x) { return String(x || '').toLowerCase(); }).join(' ');
  }
  function matchesSearch(card, q) {
    var needle = String(q || '').trim().toLowerCase();
    if (!needle) return true;
    return haystack(card).indexOf(needle) >= 0;
  }
  function matchesSource(card, source) {
    if (!source || source === 'all') return true;
    return sourceBucket(card.source, card.channel) === source;
  }
  function filterCards(cards, opts) {
    opts = opts || {};
    return (cards || []).filter(function (c) {
      return matchesSearch(c, opts.q) && matchesSource(c, opts.source) && (!opts.stage || c.stage === opts.stage);
    });
  }

  function firstName(name) {
    var n = String(name || '').trim().split(/\s+/)[0];
    return n || '';
  }
  function naira(n) {
    var v = Math.round(Number(n) || 0);
    return '₦' + v.toLocaleString('en-GB');
  }
  function day(iso) {
    if (!iso) return '';
    return new Date(String(iso).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function whatsappDraft(card) {
    var name = firstName(card && card.name);
    var hello = 'Hello' + (name ? ' ' + name : '') + ', this is Tojayd Stays.';
    var stay = stayLabel(card && (card.stay || card.unit_size));
    var dates = card && card.checkIn && card.checkOut ? (day(card.checkIn) + ' to ' + day(card.checkOut)) : '';
    var lines = [hello, ''];
    if (stay || dates) {
      lines.push('Thank you for asking about ' + (stay || 'a stay') + (dates ? ' from ' + dates : '') + '.');
    } else {
      lines.push('Thank you for getting in touch about a stay in Sangotedo.');
    }
    lines.push('The house has 24/7 solar power, every bedroom is en suite, and check-in is from 2pm.');
    lines.push('Tell me the dates and how many guests, and I will confirm availability and the total.');
    lines.push('');
    lines.push('Tojayd Stays');
    lines.push('+234 707 006 9822');
    return lines.join('\n');
  }

  function quoteMessage(opts) {
    opts = opts || {};
    var name = firstName(opts.name);
    var stay = stayLabel(opts.stay) || 'your stay';
    var dates = opts.checkIn && opts.checkOut ? (day(opts.checkIn) + ' to ' + day(opts.checkOut)) : '';
    var lines = [
      'Hello' + (name ? ' ' + name : '') + ',',
      '',
      'Thank you for choosing Tojayd Stays. Here is the quote for ' + stay + (dates ? ', ' + dates : '') + '.',
      'Total: ' + naira(opts.totalNgn) + '.',
      'Check-in is from 2pm, check-out by 11am. Minimum stay is 2 nights.',
      ''
    ];
    if (opts.url) {
      lines.push('You can pay securely here:');
      lines.push(String(opts.url));
      lines.push('');
    }
    lines.push('We send the address and door code the day before you arrive.');
    lines.push('Any questions, just reply here.');
    lines.push('');
    lines.push('Tojayd Stays');
    lines.push('+234 707 006 9822');
    return lines.join('\n');
  }

  function estimateValue(card, pricing) {
    if (!card) return 0;
    if (card.valueNgn) return Math.round(Number(card.valueNgn) || 0);
    var stay = stayKey(card.stay || card.unit_size);
    if (!stay || !card.checkIn || !card.checkOut || !pricing || !pricing.quote) return 0;
    var q = pricing.quote(stay, card.checkIn, card.checkOut, 1);
    return q && q.ok ? q.totalNgn : 0;
  }

  return {
    STAGES: STAGES, SOURCES: SOURCES, STAY: STAY,
    stayKey: stayKey, stayLabel: stayLabel, enquiryStage: enquiryStage, leadStage: leadStage,
    nextStage: nextStage, enquiryStatusFor: enquiryStatusFor, leadStageFor: leadStageFor,
    sourceBucket: sourceBucket, matchesSearch: matchesSearch, matchesSource: matchesSource, filterCards: filterCards,
    whatsappDraft: whatsappDraft, quoteMessage: quoteMessage, estimateValue: estimateValue, naira: naira, day: day
  };
});
