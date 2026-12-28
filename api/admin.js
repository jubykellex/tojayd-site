// Owner side. Every request needs the header x-admin-key = ADMIN_PASSWORD.
// GET  /api/admin/?action=list                 -> recent invites
// GET  /api/admin/?action=get&id=N             -> one invite with answers and file list
// GET  /api/admin/?action=file&id=N            -> one uploaded file (binary)
// GET  /api/admin/?action=overview             -> executive command-center metrics
// GET  /api/admin/?action=insights             -> chart aggregates (no guest PII; excludes paid test booking 4)
// GET  /api/admin/?action=export-csv&month=YYYY-MM -> owner financial CSV (excludes paid test booking 4)
// GET  /api/admin/?action=pricing-rules        -> saved seasonal and weekend pricing rules
// GET  /api/admin/?action=post-stay            -> checked-out guests and draft-only review messages
// GET  /api/admin/?action=pipeline             -> unified hospitality pipeline cards
// GET  /api/admin/?action=owner-report&month=YYYY-MM -> monthly owner report (excludes paid test booking 4)
// GET  /api/admin/?action=accounts             -> repeat-guest and corporate rollups (excludes paid test booking 4)
// GET  /api/admin/?action=enquiry&id=N         -> one CRM enquiry
// GET  /api/admin/?action=bookings             -> website bookings and the calendar link for the platforms
// POST /api/admin/ {action:'paylink', stay, checkIn, checkOut, name, amountNgn, note} -> payment link for an agreed amount
// POST /api/admin/ {action:'create', ...}      -> new booking link
// POST /api/admin/ {action:'countersign', id, name}
// POST /api/admin/ {action:'delete_ids', id}
// POST /api/admin/ {action:'cancel', id}
'use strict';
const S = require('./_lib/server');
const G = require('./_lib/guest');
const A = require('./_lib/agreement');
const P = require('../pricing.js');
const R = require('../admin/revenue.js');
const Ready = require('../admin/readiness.js');
const Exec = require('../admin/executive.js');
const Rev = require('./_lib/reviews');

const PAID = ['paid', 'confirmed', 'registered', 'checked_in', 'checked_out'];
const TEST_BOOKING_ID = 4;
const missing = e => e && (e.code === '42P01' || e.code === '42703' || e.code === '3F000');
const UNIT_TO_STAY = { entire: 'entire', three_bed: 'three', two_bed: 'two', master: 'master', three: 'three', two: 'two' };
const STAY_NAME = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite' };

function todayLagos() { return new Date(Date.now() + 36e5).toISOString().slice(0, 10); }
function monthStartLagos() { return todayLagos().slice(0, 8) + '01'; }
function addDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
function ds(v) { return v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10); }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function naira(n) { return Math.round(num(n)); }

async function safe(q, sql, params, fallback) {
  try { return await q(sql, params || []); }
  catch (e) { if (missing(e)) return fallback; throw e; }
}

function isTestBooking(row) {
  if (!row) return false;
  if (Number(row.id) === TEST_BOOKING_ID) return true;
  return /TEST PRICE/i.test(String(row.notes || ''));
}
function isPaid(row) { return PAID.includes(String(row.status || '')); }
function channelBucket(row) {
  const ch = String(row.channel || '').toLowerCase();
  if (ch === 'website') return 'paystack';
  if (['airbnb', 'booking', 'booking.com', 'booking_com', 'vrbo'].includes(ch)) return 'ota';
  return 'manual';
}
function stayBucket(v) {
  const s = UNIT_TO_STAY[String(v || '')] || String(v || '');
  return STAY_NAME[s] ? s : 'entire';
}

function enquiryStage(status) {
  const map = { new: 'new', drafted: 'contacted', awaiting_j_approval: 'contacted', replied: 'contacted', quoted: 'quoted', viewing: 'quoted', hold: 'quoted', booked: 'booked', lost: 'lost', spam: 'lost' };
  return map[String(status || '')] || 'new';
}
function leadStage(stage) {
  const map = { new: 'new', drafted: 'contacted', sent: 'contacted', replied: 'contacted', qualified: 'quoted', hold: 'quoted', bounced: 'lost' };
  return map[String(stage || '')] || 'new';
}
function sourceBucket(source, channel) {
  const s = String(source || '').toLowerCase(), c = String(channel || '').toLowerCase();
  if (s.includes('whatsapp') || c === 'whatsapp') return 'whatsapp';
  if (s.includes('gmail') || s.includes('email') || c === 'email' || c === 'gmail') return 'gmail';
  if (s.includes('website') || s === 'form' || c === 'website' || c === 'form') return 'website';
  return 'manual';
}
function quoteValue(stay, checkIn, checkOut) {
  const key = stayBucket(stay);
  if (!P.STAYS[key] || !S.isDate(checkIn) || !S.isDate(checkOut) || checkOut <= checkIn) return 0;
  const q = P.quote(key, checkIn, checkOut, 1);
  return q && q.ok ? q.totalNgn : 0;
}
function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }
function dayLabel(iso) {
  if (!iso) return '';
  return new Date(ds(iso) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function quoteMessage(opts) {
  const name = firstName(opts.name);
  const stay = STAY_NAME[stayBucket(opts.stay)] || 'your stay';
  const dates = opts.checkIn && opts.checkOut ? (dayLabel(opts.checkIn) + ' to ' + dayLabel(opts.checkOut)) : '';
  const lines = [
    'Hello' + (name ? ' ' + name : '') + ',',
    '',
    'Thank you for choosing Tojayd Stays. Here is the quote for ' + stay + (dates ? ', ' + dates : '') + '.',
    'Total: ₦' + naira(opts.totalNgn).toLocaleString('en-GB') + '.',
    'Check-in is from 2pm, check-out by 11am. Minimum stay is 2 nights.',
    ''
  ];
  if (opts.url) { lines.push('You can pay securely here:'); lines.push(String(opts.url)); lines.push(''); }
  lines.push('We send the address and door code the day before you arrive.');
  lines.push('Any questions, just reply here.');
  lines.push('');
  lines.push('Tojayd Stays');
  lines.push('+234 707 006 9822');
  return lines.join('\n');
}

function emptyMix() {
  return {
    channel: { paystack: { count: 0, revenueNgn: 0 }, manual: { count: 0, revenueNgn: 0 }, ota: { count: 0, revenueNgn: 0 } },
    stay: { entire: { count: 0, revenueNgn: 0 }, three: { count: 0, revenueNgn: 0 }, two: { count: 0, revenueNgn: 0 }, master: { count: 0, revenueNgn: 0 } }
  };
}

async function listPipeline(q) {
  const cards = [];
  const enquiries = await safe(q, `SELECT e.id, e.source, e.channel::text AS channel, e.status::text AS status, e.received_at,
      e.check_in::text AS check_in, e.check_out::text AS check_out, e.unit_size::text AS unit_size, e.outcome_raw,
      g.full_name, g.phone_e164, g.email_norm
    FROM crm.enquiries e LEFT JOIN crm.guests g ON g.id = e.guest_id
    ORDER BY e.received_at DESC LIMIT 300`, [], []);
  enquiries.forEach(e => {
    const stay = stayBucket(e.unit_size);
    cards.push({
      kind: 'enquiry', id: e.id, name: e.full_name || ('Enquiry ' + e.id), phone: e.phone_e164 || '', email: e.email_norm || '',
      notes: e.outcome_raw || '', org: '', source: e.source || '', channel: e.channel || '', rawStage: e.status,
      stage: enquiryStage(e.status), stay, checkIn: ds(e.check_in), checkOut: ds(e.check_out),
      valueNgn: quoteValue(stay, ds(e.check_in), ds(e.check_out)), receivedAt: e.received_at
    });
  });
  const leads = await safe(q, `SELECT id, contact_name, org_name, contact_email, contact_phone, stage, channel, fit_notes,
      next_follow_up_on::text AS next_follow_up_on, created_at, updated_at
    FROM crm.v_portal_leads ORDER BY updated_at DESC LIMIT 300`, [], []);
  leads.forEach(l => {
    const parsed = Ready.parseLeadNotes(l.fit_notes);
    const stay = parsed.stay || '';
    const checkIn = parsed.checkIn || '';
    const checkOut = parsed.checkOut || '';
    cards.push({
      kind: 'lead', id: l.id, name: l.contact_name || l.org_name || ('Lead ' + l.id), phone: l.contact_phone || '', email: l.contact_email || '',
      notes: l.fit_notes || '', org: l.org_name || '', source: l.channel || 'manual', channel: l.channel || '', rawStage: l.stage,
      stage: leadStage(l.stage), stay, checkIn, checkOut,
      valueNgn: parsed.budgetNgn || quoteValue(stay, checkIn, checkOut),
      receivedAt: l.created_at || l.updated_at
    });
  });
  return cards.map(c => Object.assign(c, { score: Ready.scoreLead(c) }));
}

async function computeOverview(q) {
  const today = todayLagos(), monthStart = monthStartLagos(), horizon = addDays(today, 14);
  const bookings = await safe(q, `SELECT id, channel, stay_option, guest_name, check_in::text AS check_in, check_out::text AS check_out,
      amount, status, notes, paid_at, created_at FROM bookings ORDER BY check_in DESC LIMIT 500`, [], []);
  const mix = emptyMix();
  let revenueMtdNgn = 0, revenueAllNgn = 0, paidBookings = 0;
  const upcoming = [];
  bookings.forEach(b => {
    const paid = isPaid(b) && !isTestBooking(b);
    const amount = naira(b.amount);
    if (paid) {
      paidBookings += 1;
      revenueAllNgn += amount;
      const paidDay = ds(b.paid_at) || ds(b.created_at) || ds(b.check_in);
      if (paidDay >= monthStart && paidDay <= today) revenueMtdNgn += amount;
      const ch = channelBucket(b), st = stayBucket(b.stay_option);
      mix.channel[ch].count += 1; mix.channel[ch].revenueNgn += amount;
      mix.stay[st].count += 1; mix.stay[st].revenueNgn += amount;
    }
    const cin = ds(b.check_in);
    if (cin >= today && cin <= horizon && !['cancelled', 'released'].includes(String(b.status || ''))) {
      upcoming.push({ id: b.id, guest: b.guest_name || 'Guest', stay: stayBucket(b.stay_option), checkIn: cin, checkOut: ds(b.check_out), status: b.status, channel: b.channel });
    }
  });

  const cards = await listPipeline(q);
  const openCards = cards.filter(c => c.stage !== 'booked' && c.stage !== 'lost');
  const pipelineValueNgn = openCards.reduce((s, c) => s + naira(c.valueNgn), 0);

  const drafts = await safe(q, `SELECT draft_id, template_key, status, enquiry_id, lead_id, due_on::text AS due_on
    FROM crm.v_drafts_awaiting_review ORDER BY due_on NULLS LAST, draft_id DESC LIMIT 200`, [], null);
  const draftRows = drafts || await safe(q, `SELECT id AS draft_id, template_key, status, NULL::bigint AS enquiry_id, NULL::bigint AS lead_id, NULL::text AS due_on
    FROM crm.message_drafts WHERE status = 'draft' ORDER BY id DESC LIMIT 200`, [], []);

  const invites = await safe(q, `SELECT i.id, i.stay_option, i.check_in::text AS check_in, i.check_out::text AS check_out, i.status,
      i.guest_name_hint, i.details->>'name' AS guest_name, (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
    FROM guest_invites i WHERE i.status <> 'cancelled' ORDER BY i.check_in LIMIT 200`, [], []);

  let turnoverIssues = [];
  const turnRows = await safe(q, `SELECT id, stay_key, guest_name, stay_dates, check_in_date::text AS check_in_date, check_out_date::text AS check_out_date,
      rooms_booked, check_type, checked_by, checklist, counts, notes, video_sent, photo_mime, photo_name, photo_size, created_at,
      (photo_data_b64 IS NOT NULL) AS has_photo FROM turnover_checks ORDER BY created_at DESC LIMIT 500`, [], []);
  try {
    const stays = require('./_lib/turnover').groupAndDiffChecks(turnRows);
    turnoverIssues = stays.filter(s => s.count_diffs.length || s.regressed_items.length || (s.before && s.before.notes) || (s.after && s.after.notes) || (s.before && s.before.has_photo) || (s.after && s.after.has_photo) || (s.after && !s.before) || (s.before && !s.after && ds(s.before.check_out_date) && ds(s.before.check_out_date) < today));
  } catch (e) { turnoverIssues = []; }

  const months = last12Months(today);
  const monthlyMap = {};
  months.forEach(ym => { monthlyMap[ym] = { month: ym, revenueNgn: 0, paidCount: 0 }; });
  bookings.forEach(b => {
    if (!isPaid(b) || isTestBooking(b)) return;
    const paidDay = ds(b.paid_at) || ds(b.created_at) || ds(b.check_in);
    const ym = paidDay.slice(0, 7);
    if (!monthlyMap[ym]) return;
    monthlyMap[ym].revenueNgn += naira(b.amount);
    monthlyMap[ym].paidCount += 1;
  });
  const monthly = months.map(ym => monthlyMap[ym]);
  const thisYm = today.slice(0, 7);
  const prevDate = new Date(Date.UTC(Number(thisYm.slice(0, 4)), Number(thisYm.slice(5, 7)) - 2, 1));
  const prevYm = prevDate.toISOString().slice(0, 7);
  const thisMonth = monthlyMap[thisYm] || { revenueNgn: 0, paidCount: 0 };
  const prevMonth = monthlyMap[prevYm] || { revenueNgn: 0, paidCount: 0 };

  const queue = [];
  (draftRows || []).slice(0, 8).forEach(d => {
    queue.push({ type: 'draft', title: 'Review a follow-up draft', detail: (d.template_key || 'Draft') + (d.due_on ? ', due ' + d.due_on : '') + '. Copy it yourself; nothing is sent from here.', tab: 'followups', id: d.draft_id });
  });
  upcoming.slice(0, 8).forEach(u => {
    const invite = invites.find(i => ds(i.check_in) === u.checkIn && ds(i.check_out) === u.checkOut);
    if (!invite || invite.status !== 'verified') {
      queue.push({ type: 'arrival', title: 'Arrival needs the entrance pack', detail: (u.guest || 'Guest') + ', ' + (STAY_NAME[u.stay] || u.stay) + ', ' + dayLabel(u.checkIn) + '. Confirm registration before sending the door code.', tab: invite ? 'list' : 'new', id: invite ? invite.id : u.id });
    }
  });
  invites.filter(i => i.status === 'submitted' || (i.status === 'sent' && i.files > 0)).slice(0, 8).forEach(i => {
    queue.push({ type: 'id', title: i.status === 'submitted' ? 'Guest ID waiting for review' : 'Guest ID copies to check', detail: (i.guest_name || i.guest_name_hint || ('TJ-' + i.id)) + ', ' + dayLabel(i.check_in) + '.', tab: 'list', id: i.id });
  });
  turnoverIssues.slice(0, 8).forEach(s => {
    queue.push({ type: 'turnover', title: 'Open turnover flag', detail: (s.guest_name || 'Stay') + ', ' + (s.stay_dates || ''), tab: 'turnover', id: s.stay_key });
  });
  Ready.overdueQueueItems(cards).forEach(item => { queue.push(item); });

  return {
    generatedAt: new Date().toISOString(),
    today, monthStart,
    kpis: {
      revenueMtdNgn, revenueAllNgn, paidBookings,
      pipelineCount: openCards.length, pipelineValueNgn,
      pendingDrafts: (draftRows || []).length,
      upcomingCheckins: upcoming.length,
      openTurnoverIssues: turnoverIssues.length
    },
    mix, upcoming, queue,
    monthly,
    sparks: {
      revenue: monthly.map(m => m.revenueNgn),
      paidBookings: monthly.map(m => m.paidCount),
      pipeline: monthly.map(() => openCards.length),
      drafts: monthly.map(() => (draftRows || []).length),
      checkins: monthly.map(() => upcoming.length),
      turnover: monthly.map(() => turnoverIssues.length)
    },
    deltas: {
      revenueMtd: monthDelta(thisMonth.revenueNgn, prevMonth.revenueNgn),
      paidBookings: monthDelta(thisMonth.paidCount, prevMonth.paidCount)
    },
    excludedTestBookingId: TEST_BOOKING_ID
  };
}

function monthDelta(current, previous) {
  const curr = naira(current), prev = naira(previous);
  if (!prev && !curr) return { pct: 0, label: '0%', direction: 'flat', previous: 0, current: 0 };
  if (!prev && curr) return { pct: null, label: 'New', direction: 'up', previous: 0, current: curr };
  const pct = Math.round(((curr - prev) / prev) * 100);
  return {
    pct,
    label: (pct > 0 ? '+' : '') + pct + '%',
    direction: pct > 0 ? 'up' : (pct < 0 ? 'down' : 'flat'),
    previous: prev,
    current: curr
  };
}

const FUNNEL_STAGES = [
  ['new', 'New'], ['contacted', 'Contacted'], ['quoted', 'Quoted'], ['booked', 'Booked'], ['lost', 'Lost']
];
const BOOKED_STATUSES = ['paid', 'confirmed', 'registered', 'checked_in', 'checked_out'];

function last12Months(today) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const out = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}
function nightCovered(date, checkIn, checkOut) {
  return checkIn && checkOut && checkIn <= date && date < checkOut;
}
function holdActive(row) {
  if (String(row.status || '') !== 'pending_payment') return false;
  if (!row.hold_until) return true;
  const t = row.hold_until instanceof Date ? row.hold_until.getTime() : Date.parse(row.hold_until);
  return Number.isFinite(t) ? t > Date.now() : true;
}

async function computeInsights(q) {
  const today = todayLagos();
  const O = require('./_lib/ops');
  const bookings = await O.listInsightBookings(q);
  const blocks = await O.listInsightBlocks(q);
  const months = last12Months(today);
  const monthlyMap = {};
  months.forEach(ym => { monthlyMap[ym] = { month: ym, revenueNgn: 0, paidCount: 0 }; });
  const mix = emptyMix();

  bookings.forEach(b => {
    if (isTestBooking(b) || !isPaid(b)) return;
    const amount = naira(b.amount);
    const paidDay = ds(b.paid_at) || ds(b.created_at) || ds(b.check_in);
    const ym = paidDay.slice(0, 7);
    if (monthlyMap[ym]) {
      monthlyMap[ym].revenueNgn += amount;
      monthlyMap[ym].paidCount += 1;
    }
    const ch = channelBucket(b), st = stayBucket(b.stay_option);
    mix.channel[ch].count += 1; mix.channel[ch].revenueNgn += amount;
    mix.stay[st].count += 1; mix.stay[st].revenueNgn += amount;
  });

  const cards = await listPipeline(q);
  const funnel = FUNNEL_STAGES.map(([stage, label]) => {
    const rows = cards.filter(c => c.stage === stage);
    return { stage, label, count: rows.length, valueNgn: rows.reduce((s, c) => s + naira(c.valueNgn), 0) };
  });
  for (let i = 0; i < funnel.length - 1; i++) {
    if (funnel[i].stage === 'lost') continue;
    const from = funnel[i].count, to = funnel[i + 1].stage === 'lost' ? 0 : funnel[i + 1].count;
    funnel[i].conversionPct = from ? Math.round((to / from) * 100) : 0;
  }

  const occupancy = [];
  for (let i = 0; i < 30; i++) {
    const date = addDays(today, i);
    let state = 'open', staySize = '', channel = '', reason = '';
    const booked = bookings.find(b => !isTestBooking(b) && BOOKED_STATUSES.includes(String(b.status || '')) && nightCovered(date, ds(b.check_in), ds(b.check_out)));
    const held = !booked && bookings.find(b => !isTestBooking(b) && holdActive(b) && nightCovered(date, ds(b.check_in), ds(b.check_out)));
    const blocked = !booked && !held && blocks.find(bl => nightCovered(date, ds(bl.check_in), ds(bl.check_out)));
    if (booked) {
      state = 'booked';
      staySize = stayBucket(booked.stay_option);
      channel = String(booked.channel || '');
    } else if (held) {
      state = 'held';
      staySize = stayBucket(held.stay_option);
      channel = String(held.channel || 'website');
    } else if (blocked) {
      state = 'blocked';
      reason = String(blocked.block_type || 'block');
    }
    occupancy.push({ date, state, staySize, channel, reason });
  }

  return {
    generatedAt: new Date().toISOString(),
    today,
    monthly: months.map(ym => monthlyMap[ym]),
    funnel,
    occupancy,
    mix,
    excludedTestBookingId: TEST_BOOKING_ID
  };
}

const PRICING_RULES_SQL = `CREATE TABLE IF NOT EXISTS admin_pricing_rules (
  id serial PRIMARY KEY,
  name text NOT NULL,
  stay_option text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  weekend_only boolean NOT NULL DEFAULT false,
  weekend_uplift_pct numeric,
  seasonal_adjust_pct numeric,
  extended_stay_discount_pct numeric,
  min_nights integer NOT NULL DEFAULT 2,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

async function ensurePricingRules(q) {
  try {
    await q(PRICING_RULES_SQL);
    return true;
  } catch (e) {
    if (missing(e)) return false;
    try { await q('SELECT 1 FROM admin_pricing_rules LIMIT 1'); return true; }
    catch (e2) { if (missing(e2)) return false; throw e2; }
  }
}

function mapRule(row) {
  return {
    id: row.id,
    name: row.name,
    stayOption: row.stay_option || '',
    startDate: ds(row.start_date),
    endDate: ds(row.end_date),
    weekendOnly: !!row.weekend_only,
    weekendUpliftPct: row.weekend_uplift_pct == null ? null : Number(row.weekend_uplift_pct),
    seasonalAdjustPct: row.seasonal_adjust_pct == null ? null : Number(row.seasonal_adjust_pct),
    extendedStayDiscountPct: row.extended_stay_discount_pct == null ? null : Number(row.extended_stay_discount_pct),
    minNights: Number(row.min_nights) || 2,
    active: row.active !== false && row.active !== 'f',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function listPricingRules(q) {
  const ready = await ensurePricingRules(q);
  if (!ready) return { tableReady: false, rules: [] };
  const rows = await safe(q, `SELECT id, name, stay_option, start_date::text AS start_date, end_date::text AS end_date,
      weekend_only, weekend_uplift_pct, seasonal_adjust_pct, extended_stay_discount_pct, min_nights, active, created_at, updated_at
    FROM admin_pricing_rules ORDER BY start_date, id`, [], []);
  return { tableReady: true, rules: rows.map(mapRule) };
}

function readRuleBody(b) {
  const name = S.str(b.name, 80);
  const stay = S.str(b.stayOption || b.stay, 10);
  const startDate = S.str(b.startDate, 10), endDate = S.str(b.endDate, 10);
  if (!name) return { error: 'missing_name' };
  if (!S.isDate(startDate) || !S.isDate(endDate) || endDate < startDate) return { error: 'bad_dates' };
  if (stay && !P.STAYS[stay]) return { error: 'bad_stay' };
  const minNights = Math.max(2, parseInt(b.minNights, 10) || 2);
  const numOrNull = v => (v == null || v === '' ? null : Number(v));
  const weekend = numOrNull(b.weekendUpliftPct), seasonal = numOrNull(b.seasonalAdjustPct), extended = numOrNull(b.extendedStayDiscountPct);
  if ([weekend, seasonal, extended].some(v => v != null && (!Number.isFinite(v) || v < -50 || v > 200))) return { error: 'bad_percent' };
  return {
    name, stay: stay || null, startDate, endDate, minNights,
    weekendOnly: !!b.weekendOnly,
    weekendUpliftPct: weekend, seasonalAdjustPct: seasonal, extendedStayDiscountPct: extended,
    active: b.active !== false
  };
}

async function savePricingRule(q, b) {
  const ready = await ensurePricingRules(q);
  if (!ready) return { status: 503, error: 'pricing_rules_unavailable' };
  const rule = readRuleBody(b);
  if (rule.error) return { status: 400, error: rule.error };
  const id = parseInt(b.id, 10) || 0;
  if (id) {
    const rows = await q(`UPDATE admin_pricing_rules SET name=$2, stay_option=$3, start_date=$4, end_date=$5, weekend_only=$6,
        weekend_uplift_pct=$7, seasonal_adjust_pct=$8, extended_stay_discount_pct=$9, min_nights=$10, active=$11, updated_at=now()
      WHERE id=$1 RETURNING id`,
      [id, rule.name, rule.stay, rule.startDate, rule.endDate, rule.weekendOnly, rule.weekendUpliftPct, rule.seasonalAdjustPct, rule.extendedStayDiscountPct, rule.minNights, rule.active]);
    if (!rows[0]) return { status: 404, error: 'not_found' };
    return { status: 200, body: { ok: true, id, publicCheckoutUnchanged: true } };
  }
  const rows = await q(`INSERT INTO admin_pricing_rules (name, stay_option, start_date, end_date, weekend_only, weekend_uplift_pct, seasonal_adjust_pct, extended_stay_discount_pct, min_nights, active)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [rule.name, rule.stay, rule.startDate, rule.endDate, rule.weekendOnly, rule.weekendUpliftPct, rule.seasonalAdjustPct, rule.extendedStayDiscountPct, rule.minNights, rule.active]);
  return { status: 200, body: { ok: true, id: rows[0].id, publicCheckoutUnchanged: true } };
}

async function togglePricingRule(q, id, active) {
  const ready = await ensurePricingRules(q);
  if (!ready) return { status: 503, error: 'pricing_rules_unavailable' };
  const rows = await q(`UPDATE admin_pricing_rules SET active=$2, updated_at=now() WHERE id=$1 RETURNING id, active`, [id, !!active]);
  if (!rows[0]) return { status: 404, error: 'not_found' };
  return { status: 200, body: { ok: true, id: rows[0].id, active: rows[0].active !== false, publicCheckoutUnchanged: true } };
}

async function loadExportBookings(q) {
  const rows = await safe(q, `SELECT b.id, b.pay_ref, b.link_token, b.channel, b.stay_option, b.guest_name,
      b.check_in::text AS check_in, b.check_out::text AS check_out, b.amount, b.status, b.notes, b.created_at,
      t.commission_ngn
    FROM bookings b
    LEFT JOIN booking_terms t ON t.booking_id = b.id
    ORDER BY b.check_in, b.id`, [], null);
  if (rows) return rows;
  const plain = await safe(q, `SELECT id, pay_ref, link_token, channel, stay_option, guest_name,
      check_in::text AS check_in, check_out::text AS check_out, amount, status, notes, created_at
    FROM bookings ORDER BY check_in, id`, [], null);
  if (plain) return plain;
  return safe(q, `SELECT id, channel, stay_option, guest_name,
      check_in::text AS check_in, check_out::text AS check_out, amount, status, notes, created_at
    FROM bookings ORDER BY check_in, id`, [], []);
}

async function listPostStay(q) {
  const today = todayLagos();
  const from = addDays(today, -30), until = addDays(today, -1);
  const rows = await safe(q, `SELECT id, channel, stay_option, guest_name, phone, email,
      check_in::text AS check_in, check_out::text AS check_out, status, notes
    FROM bookings
    WHERE check_out >= $1 AND check_out <= $2
    ORDER BY check_out DESC, id DESC LIMIT 200`, [from, until], []);
  return { today, guests: R.postStayGuests(rows, today), draftOnly: true };
}

function sendCsv(res, month, csv) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tojayd-owner-' + month + '.csv"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(csv);
}

async function computeOwnerReport(q, month) {
  const bounds = Exec.monthBounds(month);
  if (!bounds) return { ok: false, error: 'bad_month' };
  const O = require('./_lib/ops');
  const bookings = await O.listExecutiveBookings(q);
  const cards = await listPipeline(q);
  return Exec.monthlyOwnerReport({ month: month, bookings: bookings, cards: cards });
}

async function computeAccounts(q) {
  const O = require('./_lib/ops');
  const bookings = await O.listExecutiveBookings(q);
  const cards = await listPipeline(q);
  return {
    generatedAt: new Date().toISOString(),
    accounts: Exec.rollupAccounts({ bookings: bookings, cards: cards }),
    excludedTestBookingId: TEST_BOOKING_ID,
    draftOnly: true
  };
}

async function computeReadiness(q) {
  const O = require('./_lib/ops');
  const today = todayLagos();
  const bookings = await O.listReadinessBookings(q);
  const invites = await O.listReadinessInvites(q);
  const turnRows = await O.listReadinessTurnover(q);
  let turnover = [];
  try { turnover = require('./_lib/turnover').groupAndDiffChecks(turnRows); }
  catch (e) { turnover = []; }
  const checkinSent = await O.listCheckinSent(q);
  const idWhatsApp = await O.listIdWhatsApp(q);
  const idWhatsAppNotes = await O.listOpsMap(q, 'ops_id_whatsapp_notes');
  const ownerSignoff = await O.listOwnerSignoff(q);
  const arrivals = Ready.upcomingArrivals(bookings, { today, invites, turnover, checkinSent, idWhatsApp, idWhatsAppNotes, ownerSignoff });
  return {
    generatedAt: new Date().toISOString(),
    today,
    arrivals,
    invites: invites.map(i => ({
      id: i.id, booking_id: i.booking_id || null, token: i.token || '', check_in: i.check_in, check_out: i.check_out,
      status: i.status, email: i.email || '', files: i.files || 0, ids_deleted_at: i.ids_deleted_at || null,
      guest_name: i.guest_name || i.guest_name_hint || '',
      idOnWhatsApp: !!(i.id_on_whatsapp || i.idOnWhatsApp),
      idWhatsAppVerified: !!(i.id_whatsapp_verified || i.idWhatsAppVerified),
      idWhatsAppNote: i.id_whatsapp_note || i.idWhatsAppNote || '',
      owner_signed_at: i.owner_signed_at || null,
      owner_signed_name: i.owner_signed_name || ''
    })),
    checkinSent,
    idWhatsApp,
    ownerSignoff,
    excludedTestBookingId: TEST_BOOKING_ID,
    draftOnly: true
  };
}

async function markCheckinSent(q, id, sent) {
  if (Number(id) === TEST_BOOKING_ID) return { status: 409, error: 'test_booking_locked' };
  const rows = await safe(q, `SELECT id, notes FROM bookings WHERE id = $1`, [id], []);
  if (!rows[0]) return { status: 404, error: 'not_found' };
  if (isTestBooking(rows[0])) return { status: 409, error: 'test_booking_locked' };
  const O = require('./_lib/ops');
  const map = await O.listCheckinSent(q);
  if (sent) map[String(id)] = new Date().toISOString();
  else delete map[String(id)];
  try {
    await q(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      ['ops_checkin_sent', JSON.stringify(map)]);
    return { status: 200, body: { ok: true, id, sent: !!sent, persisted: true, draftOnly: true } };
  } catch (e) {
    if (missing(e)) return { status: 200, body: { ok: true, id, sent: !!sent, persisted: false, draftOnly: true } };
    throw e;
  }
}

async function enquiryDetail(q, id) {
  const rows = await safe(q, `SELECT e.id, e.source, e.channel::text AS channel, e.status::text AS status, e.received_at,
      e.check_in::text AS check_in, e.check_out::text AS check_out, e.unit_size::text AS unit_size, e.outcome_raw, e.guests_count,
      g.full_name, g.phone_e164, g.email_norm
    FROM crm.enquiries e LEFT JOIN crm.guests g ON g.id = e.guest_id WHERE e.id = $1`, [id], []);
  if (!rows[0]) return null;
  const e = rows[0], stay = stayBucket(e.unit_size);
  const drafts = await safe(q, `SELECT d.id, d.template_key, d.body_text AS body, d.status, f.due_on::text AS due_on
    FROM crm.message_drafts d JOIN crm.follow_ups f ON f.id = d.follow_up_id
    WHERE f.enquiry_id = $1 ORDER BY f.due_on, d.id`, [id], []);
  const enquiry = {
    kind: 'enquiry', id: e.id, name: e.full_name || ('Enquiry ' + e.id), phone: e.phone_e164 || '', email: e.email_norm || '',
    notes: e.outcome_raw || '', source: e.source || '', channel: e.channel || '', rawStage: e.status, stage: enquiryStage(e.status),
    stay, checkIn: ds(e.check_in), checkOut: ds(e.check_out), guests: e.guests_count, valueNgn: quoteValue(stay, ds(e.check_in), ds(e.check_out)),
    receivedAt: e.received_at
  };
  enquiry.score = Ready.scoreLead(enquiry);
  const events = await require('./_lib/ops').enquiryEvents(q, id);
  const overrides = await require('./_lib/ops').listPriorityOverrides(q);
  if (overrides['enquiry:' + id]) enquiry.priorityOverride = overrides['enquiry:' + id];
  return { enquiry, drafts, events };
}

async function moveEnquiry(q, id, stage, who) {
  const statusMap = { new: 'new', contacted: 'replied', quoted: 'quoted', booked: 'booked', lost: 'lost' };
  const status = statusMap[stage];
  if (!status) return { status: 400, error: 'bad_stage' };
  const cur = (await safe(q, `SELECT id, status::text AS status FROM crm.enquiries WHERE id = $1`, [id], []))[0];
  if (!cur) return { status: 404, error: 'not_found' };
  if (cur.status === status) return { status: 200, body: { ok: true, stage, status } };
  await q(`UPDATE crm.enquiries SET status = $2::crm.enquiry_status, updated_at = now() WHERE id = $1`, [id, status]);
  try {
    await q(`INSERT INTO crm.stage_history (entity, entity_id, from_stage, to_stage, changed_by) VALUES ('enquiry',$1,$2,$3,$4)`, [id, cur.status, status, who]);
  } catch (e) { if (!missing(e)) throw e; }
  return { status: 200, body: { ok: true, stage, status } };
}

function enrichLeadNotes(b) {
  const bits = [];
  if (S.str(b.stay, 10)) bits.push('Stay: ' + (STAY_NAME[b.stay] || b.stay));
  if (S.isDate(b.checkIn)) bits.push('Check-in: ' + b.checkIn);
  if (S.isDate(b.checkOut)) bits.push('Check-out: ' + b.checkOut);
  if (S.str(b.budget, 40)) bits.push('Budget: ' + S.str(b.budget, 40));
  if (S.str(b.source, 30)) bits.push('Source: ' + S.str(b.source, 30));
  const extra = bits.join('. ');
  const notes = S.str(b.notes, 1000);
  b.notes = [notes, extra].filter(Boolean).join('\n').slice(0, 1000);
  if (b.source && !b.channel) b.channel = b.source === 'gmail' ? 'email' : b.source;
  return b;
}

const handler = S.handler(async (req, res, q) => {
  if (!process.env.ADMIN_PASSWORD) return S.fail(res, 503, 'admin_not_configured');
  if (!(await S.isAdmin(req))) return S.fail(res, 401, 'wrong_password');
  const qs = S.query(req), id = parseInt(qs.get('id') || S.body(req).id, 10) || 0;

  if (req.method === 'GET') {
    const action = qs.get('action');
    if (action === 'overview') return S.send(res, 200, await computeOverview(q));
    if (action === 'insights') return S.send(res, 200, await computeInsights(q));
    if (action === 'export-csv') {
      const month = String(qs.get('month') || '');
      if (!R.monthBounds(month)) return S.fail(res, 400, 'bad_month');
      const csv = R.toCsv(await loadExportBookings(q), month);
      return sendCsv(res, month, csv);
    }
    if (action === 'pricing-rules') return S.send(res, 200, await listPricingRules(q));
    if (action === 'post-stay') return S.send(res, 200, await listPostStay(q));
    if (action === 'pipeline') {
      const cards = await listPipeline(q);
      return S.send(res, 200, { cards, stages: ['new', 'contacted', 'quoted', 'booked', 'lost'] });
    }
    if (action === 'readiness') return S.send(res, 200, await computeReadiness(q));
    if (action === 'owner-report') {
      const month = String(qs.get('month') || '');
      const report = await computeOwnerReport(q, month);
      if (!report.ok) return S.fail(res, 400, report.error || 'bad_month');
      return S.send(res, 200, report);
    }
    if (action === 'accounts') return S.send(res, 200, await computeAccounts(q));
    if (action === 'enquiry') {
      const detail = await enquiryDetail(q, id);
      if (!detail) return S.fail(res, 404, 'not_found');
      return S.send(res, 200, detail);
    }
    if (action === 'activity') {
      const O = require('./_lib/ops');
      const kind = String(qs.get('kind') || '');
      if (kind === 'booking') {
        const detail = await O.bookingActivity(q, id);
        if (!detail) return S.fail(res, 404, 'not_found');
        return S.send(res, 200, detail);
      }
      if (kind === 'enquiry') {
        const detail = await enquiryDetail(q, id);
        if (!detail) return S.fail(res, 404, 'not_found');
        return S.send(res, 200, detail);
      }
      if (kind === 'lead') {
        if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
        const detail = await O.leadDetail(q, id);
        if (!detail) return S.fail(res, 404, 'not_found');
        return S.send(res, 200, detail);
      }
      return S.fail(res, 400, 'bad_kind');
    }
    if (action === 'turnover') {
      const rows = await q(`SELECT id,stay_key,guest_name,stay_dates,check_in_date::text AS check_in_date,check_out_date::text AS check_out_date,rooms_booked,check_type,checked_by,checklist,counts,notes,video_sent,photo_mime,photo_name,photo_size,created_at,(photo_data_b64 IS NOT NULL) AS has_photo FROM turnover_checks ORDER BY created_at DESC LIMIT 500`);
      return S.send(res,200,{stays:require('./_lib/turnover').groupAndDiffChecks(rows),total:rows.length});
    }
    if (action === 'turnover_photo') {
      const rows=await q('SELECT photo_data_b64,photo_mime FROM turnover_checks WHERE id=$1',[id]);
      if(!rows[0]||!rows[0].photo_data_b64)return S.fail(res,404,'not_found');
      res.statusCode=200;res.setHeader('Content-Type',rows[0].photo_mime);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, no-store');
      return res.end(Buffer.from(rows[0].photo_data_b64,'base64'));
    }
    if (action === 'list') {
      const rows = await q(`SELECT i.id, i.token, i.stay_option, i.channel, i.check_in, i.check_out, i.status, i.created_by, i.guest_name_hint,
        i.details->>'name' AS guest_name, coalesce((i.details->>'overlap_flag') = 'true', false) AS overlap_flag, i.signed_at, i.owner_signed_at, i.ids_deleted_at, i.created_at,
        (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
        FROM guest_invites i ORDER BY i.created_at DESC LIMIT 200`);
      return S.send(res, 200, { invites: rows.map(r => ({ ...r, check_in: G.iso(r.check_in), check_out: G.iso(r.check_out), long: A.isLongStay(G.iso(r.check_in), G.iso(r.check_out)) })) });
    }
    if (action === 'get') {
      const rows = await q('SELECT * FROM guest_invites WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      const inv = rows[0]; delete inv.signature_png;
      return S.send(res, 200, { invite: { ...inv, check_in: G.iso(inv.check_in), check_out: G.iso(inv.check_out) }, files: await G.listFiles(q, id) });
    }
    if (action === 'file') {
      const rows = await q('SELECT mime, filename, data_b64 FROM guest_files WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      res.statusCode = 200;
      res.setHeader('Content-Type', rows[0].mime);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(Buffer.from(rows[0].data_b64, 'base64'));
    }
    if (action === 'ops') {
      const O = require('./_lib/ops');
      const crm = await O.crmReady(q), site = await O.siteReady(q);
      return S.send(res, 200, {
        crmReady: crm,
        leads: crm ? await O.listLeads(q) : [],
        enquiries: crm ? await O.listEnquiries(q) : [],
        drafts: crm ? await O.listDrafts(q) : [],
        blocks: site ? await O.listBlocks(q) : [],
        commissions: await O.commissions(q),
        inbox: crm ? await O.inbox(q) : [],
        stages: O.STAGES,
      });
    }
    if (action === 'lead') {
      const O = require('./_lib/ops');
      if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
      const detail = await O.leadDetail(q, id);
      if (!detail) return S.fail(res, 404, 'not_found');
      const overrides = await O.listPriorityOverrides(q);
      if (overrides['lead:' + id]) detail.priorityOverride = overrides['lead:' + id];
      return S.send(res, 200, detail);
    }
    if (action === 'reviews') {
      try { return S.send(res, 200, { reviews: await Rev.listAdmin(q) }); }
      catch (e) { if (missing(e)) return S.send(res, 200, { reviews: [], tableReady: false }); throw e; }
    }
    if (action === 'review_photo') {
      if (!id) return S.fail(res, 400, 'missing_id');
      const photo = await Rev.getAdminPhoto(q, id);
      if (!photo) return S.fail(res, 404, 'not_found');
      res.statusCode = 200;
      res.setHeader('Content-Type', photo.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(Buffer.from(photo.data_b64, 'base64'));
    }
    if (action === 'bookings') {
      const rows = await q(`SELECT id, link_token, stay_option, guest_name, email, phone, check_in::text AS check_in, check_out::text AS check_out, guests, amount, status, pay_ref, paid_at, notes
        FROM bookings WHERE channel = 'website' AND status IN ('paid','pending_payment','payment_link','refund_due') ORDER BY check_in DESC LIMIT 100`);
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
      return S.send(res, 200, { bookings: rows, calendar: 'https://' + host + '/api/availability/?ics=' + await require('./_lib/booking').calKey(q) });
    }
    return S.fail(res, 400, 'bad_action');
  }

  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const b = S.body(req);

  if (b.action === 'review_approve' || b.action === 'review_hide') {
    const rid = parseInt(b.id, 10) || 0;
    if (!rid) return S.fail(res, 400, 'missing_id');
    const result = await Rev.setApproved(q, rid, b.action === 'review_approve');
    if (result.error) return S.fail(res, result.status, result.error);
    return S.send(res, 200, result);
  }
  if (b.action === 'photo_approve' || b.action === 'photo_reject') {
    const pid = parseInt(b.id, 10) || 0;
    if (!pid) return S.fail(res, 400, 'missing_id');
    const status = b.action === 'photo_approve' ? 'approved' : 'rejected';
    const result = await Rev.setPhotoStatus(q, pid, status);
    if (result.error) return S.fail(res, result.status, result.error);
    return S.send(res, 200, result);
  }
  if (b.action === 'review_set_verified') {
    const rid = parseInt(b.id, 10) || 0;
    if (!rid) return S.fail(res, 400, 'missing_id');
    const result = await Rev.setVerifiedStay(q, rid, b.verified, b.stay_option);
    if (result.error) return S.fail(res, result.status, result.error);
    return S.send(res, 200, result);
  }

  if (b.action === 'create') {
    const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10);
    if (!A.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut) || A.nights(checkIn, checkOut) < 1) return S.fail(res, 400, 'missing_stay');
    const t = S.newToken();
    const rows = await q(`INSERT INTO guest_invites (token, stay_option, channel, agent_code, check_in, check_out, guest_name_hint, guest_phone_hint, fee_text, deposit_text, payment_text, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'owner') RETURNING id`,
      [t, stay, S.str(b.channel, 30) || 'direct', S.str(b.agent, 30) || null, checkIn, checkOut, S.str(b.guestName, 120) || null,
        S.str(b.guestPhone, 40) || null, S.str(b.fee, 200) || null, S.str(b.deposit, 200) || null, S.str(b.payment, 300) || null]);
    return S.send(res, 200, { id: rows[0].id, token: t, link: '/guest-details/?b=' + t });
  }
  if (b.action === 'test_email') {
    const N = require('./_lib/notify'), to = S.str(b.to, 160) || N.OWNER_TO();
    const r = await N.sendDetailed(to, 'Tojayd test email', { label: 'Test email', heading: 'Emails are working', photo: 'living-1-960.jpg', lines: ['This is a test from tojaydlagos.com, in the same design guests will see. If you can read this, booking alerts, confirmations and reminders will arrive.', N.details([['Example stay', 'Entire home'], ['Check-in', 'Fri, 1 January 2027, from 2pm'], ['Paid', '₦350,000']]), N.button(N.SITE + '/book/', 'Check dates and prices')] });
    return S.send(res, 200, { ok: r.ok, error: r.error || null, to, from: N.FROM() });
  }
  if (b.action === 'lead_add') {
    const O = require('./_lib/ops');
    if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
    const r = await O.addLead(q, enrichLeadNotes(b), O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'lead_move') {
    const O = require('./_lib/ops');
    if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
    const mapped = { new: 'new', contacted: 'sent', quoted: 'qualified', booked: 'qualified', lost: 'bounced' };
    const stage = mapped[S.str(b.stage, 30)] || S.str(b.stage, 30);
    const r = await O.moveLead(q, id, stage, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'checkin_sent') {
    const r = await markCheckinSent(q, id, b.sent !== false && b.sent !== 'false' && b.sent !== 0);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'id_whatsapp_verify') {
    const O = require('./_lib/ops');
    const r = await O.markIdWhatsApp(q, b);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'owner_signoff') {
    const O = require('./_lib/ops');
    const r = await O.markOwnerSignoff(q, b, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'record_patch') {
    const O = require('./_lib/ops');
    const kind = S.str(b.kind, 20);
    if (b.stage) {
      if (kind === 'enquiry') {
        const moved = await moveEnquiry(q, id, S.str(b.stage, 30), O.actor(req));
        if (moved.error) return S.fail(res, moved.status, moved.error);
      } else if (kind === 'lead') {
        if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
        const mapped = { new: 'new', contacted: 'sent', quoted: 'qualified', booked: 'qualified', lost: 'bounced' };
        const stage = mapped[S.str(b.stage, 30)] || S.str(b.stage, 30);
        const moved = await O.moveLead(q, id, stage, O.actor(req));
        if (moved.error) return S.fail(res, moved.status, moved.error);
      }
    }
    const r = kind === 'lead' ? await O.patchLead(q, id, b, O.actor(req)) : await O.patchEnquiry(q, id, b, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'enquiry_move') {
    const r = await moveEnquiry(q, id, S.str(b.stage, 30), require('./_lib/ops').actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'block_add') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.addBlock(q, b, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'block_release') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.releaseBlock(q, id);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'rate_simulate') {
    const listed = await listPricingRules(q);
    const sim = R.simulateStay({
      stay: S.str(b.stay, 10), checkIn: S.str(b.checkIn, 10), checkOut: S.str(b.checkOut, 10),
      weekendUpliftPct: b.weekendUpliftPct, seasonalAdjustPct: b.seasonalAdjustPct, extendedStayDiscountPct: b.extendedStayDiscountPct,
      rules: b.applyRules === false ? [] : listed.rules
    });
    if (!sim.ok) return S.fail(res, 400, sim.error);
    return S.send(res, 200, Object.assign({ rulesApplied: b.applyRules === false ? 0 : listed.rules.filter(r => r.active).length, tableReady: listed.tableReady }, sim));
  }
  if (b.action === 'pricing_rule_save') {
    const r = await savePricingRule(q, b);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'pricing_rule_toggle') {
    const r = await togglePricingRule(q, id, b.active !== false && b.active !== 'false' && b.active !== 0);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'price_quote') {
    const O = require('./_lib/ops');
    const ev = O.quoteCustom(b);
    if (!ev.ok) return S.fail(res, 400, ev.error);
    return S.send(res, 200, ev);
  }
  if (b.action === 'price_save') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.saveCustomPrice(q, b, O.actor(req));
    if (r.error) return S.send(res, r.status, { error: r.error, quote: r.quote || null });
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
    const url = 'https://' + host + '/pay/?b=' + r.body.token;
    const quote = r.body.quote;
    return S.send(res, 200, {
      id: r.body.id, url, quote,
      whatsappDraft: quoteMessage({ name: b.name, stay: quote.stay, checkIn: b.checkIn, checkOut: b.checkOut, totalNgn: quote.agreedRoomTotalNgn, url }),
      commission: { rateBps: quote.commissionRateBps, amountNgn: quote.commissionNgn, netNgn: quote.netRoomTotalNgn, agent: S.str(b.agent, 30) || null }
    });
  }
  if (b.action === 'paylink') {
    const r = await require('./_lib/booking').createLink(q, b);
    if (r.error) return S.fail(res, r.status, r.error);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
    const url = 'https://' + host + '/pay/?b=' + r.body.token;
    return S.send(res, 200, {
      id: r.body.id, url,
      whatsappDraft: quoteMessage({ name: b.name, stay: b.stay, checkIn: b.checkIn, checkOut: b.checkOut, totalNgn: b.amountNgn, url })
    });
  }
  if (b.action === 'countersign') {
    const name = S.str(b.name, 120);
    if (!name) return S.fail(res, 400, 'missing:name');
    const r = await q(`UPDATE guest_invites SET status='verified', owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE id=$1 AND status='submitted' RETURNING id`, [id, name]);
    if (!r[0]) return S.fail(res, 409, 'not_submitted');
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'delete_ids') {
    await q('DELETE FROM guest_files WHERE invite_id = $1', [id]);
    await q('UPDATE guest_invites SET ids_deleted_at=now(), updated_at=now() WHERE id=$1', [id]);
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'cancel') {
    await q('DELETE FROM guest_files WHERE invite_id = $1', [id]);
    await q(`UPDATE guest_invites SET status='cancelled', updated_at=now() WHERE id=$1`, [id]);
    return S.send(res, 200, { ok: true });
  }
  return S.fail(res, 400, 'bad_action');
});

handler.computeOverview = computeOverview;
handler.computeInsights = computeInsights;
handler.computeReadiness = computeReadiness;
handler.computeOwnerReport = computeOwnerReport;
handler.computeAccounts = computeAccounts;
handler.monthlyOwnerReport = Exec.monthlyOwnerReport;
handler.rollupAccounts = Exec.rollupAccounts;
handler.markCheckinSent = markCheckinSent;
handler.monthDelta = monthDelta;
handler.markIdWhatsApp = require('./_lib/ops').markIdWhatsApp;
handler.markOwnerSignoff = require('./_lib/ops').markOwnerSignoff;
handler.listPipeline = listPipeline;
handler.quoteMessage = quoteMessage;
handler.enquiryStage = enquiryStage;
handler.leadStage = leadStage;
handler.sourceBucket = sourceBucket;
handler.isTestBooking = isTestBooking;
handler.listPricingRules = listPricingRules;
handler.listPostStay = listPostStay;
handler.loadExportBookings = loadExportBookings;
handler.simulateStay = R.simulateStay;
handler.reviewRequestDraft = R.reviewRequestDraft;
handler.repeatDirectDraft = R.repeatDirectDraft;
handler.toCsv = R.toCsv;
handler.csvEscape = R.csvEscape;
module.exports = handler;
