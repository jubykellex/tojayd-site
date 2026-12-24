'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Ready = require('../admin/readiness');
const admin = require('../api/admin');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }
function emojiRe() { return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u; }

function fakeReadyDb(state) {
  state = state || {};
  return async function q(text) {
    if (/FROM bookings/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    if (/FROM guest_invites/.test(text)) {
      if (state.noInvites) throw missing('guest_invites');
      return (state.invites || []).map(i => ({ ...i }));
    }
    if (/FROM turnover_checks/.test(text)) {
      if (state.noTurnover) throw missing('turnover_checks');
      return (state.turnover || []).map(r => ({ ...r }));
    }
    if (/FROM site_settings/.test(text)) {
      if (state.noSettings) throw missing('site_settings');
      return state.checkinSent ? [{ value: JSON.stringify(state.checkinSent) }] : [];
    }
    if (/FROM crm\.enquiries e/.test(text)) return (state.enquiries || []).map(e => ({ ...e }));
    if (/FROM crm\.v_portal_leads/.test(text)) return (state.leads || []).map(l => ({ ...l }));
    throw new Error('unexpected SQL: ' + text.slice(0, 120));
  };
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('lead priority and SLA are deterministic from real fields', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const corporate = Ready.scoreLead({
    name: 'Chi Partner', org: 'Chi Ltd', notes: 'Corporate stay. Budget: 850000',
    stage: 'new', stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-20',
    valueNgn: 850000, receivedAt: '2026-12-24T08:00:00Z'
  }, now);
  assert.equal(corporate.priority, 'High');
  assert.equal(corporate.corporate, true);
  assert.equal(corporate.sla.overdue, true);
  assert.match(corporate.explanation, /Corporate/);
  assert.match(corporate.explanation, /₦850,000 est\./);
  assert.match(corporate.explanation, /4h waiting/);
  assert.equal(corporate.sla.label, 'Reply overdue');

  const soon = Ready.scoreLead({
    name: 'Ada Guest', stage: 'contacted', stay: 'two', checkIn: '2026-12-30', checkOut: '2027-01-02',
    valueNgn: 220000, receivedAt: '2026-12-24T11:30:00Z'
  }, now);
  assert.equal(soon.priority, 'High');
  assert.equal(soon.checkInSoon, true);
  assert.equal(soon.sla.overdue, false);

  const quoted = Ready.scoreLead({
    name: 'Bola Guest', stage: 'quoted', stay: 'master', checkIn: '2027-06-10', checkOut: '2027-06-12',
    valueNgn: 120000, receivedAt: '2026-12-20T12:00:00Z'
  }, now);
  assert.equal(quoted.priority, 'Warm');

  const standard = Ready.scoreLead({
    name: 'Dayo Guest', stage: 'contacted', stay: 'master', checkIn: '2027-08-01', checkOut: '2027-08-03',
    valueNgn: 120000, receivedAt: '2026-12-24T11:00:00Z'
  }, now);
  assert.equal(standard.priority, 'Standard');
  assert.equal(standard.sla.overdue, false);

  const freshNew = Ready.slaState({ stage: 'new', receivedAt: '2026-12-24T11:00:00Z' }, now);
  assert.equal(freshNew.overdue, false);
  const staleNew = Ready.slaState({ stage: 'new', receivedAt: '2026-12-24T09:00:00Z' }, now);
  assert.equal(staleNew.overdue, true);
});

test('arrival readiness scores four segments and leaves paid test booking 4 out', () => {
  const today = '2026-12-24';
  const arrivals = Ready.upcomingArrivals([
    { id: 4, guest_name: 'Test Guest', stay_option: 'master', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', email: 'test@example.com' },
    { id: 21, guest_name: 'Ada Guest', stay_option: 'entire', check_in: '2026-12-28', check_out: '2026-12-31', amount: 525000, status: 'paid', email: 'ada@example.com', phone: '+2348000000000', pay_ref: 'TJW-ADA' },
    { id: 22, guest_name: 'Pending Guest', stay_option: 'two', check_in: '2026-12-29', check_out: '2026-12-31', amount: 220000, status: 'pending_payment' }
  ], {
    today,
    invites: [{ id: 7, booking_id: 21, email: 'ada@example.com', status: 'submitted', files: 1, check_in: '2026-12-28', check_out: '2026-12-31' }],
    turnover: [],
    checkinSent: { 21: '2026-12-24T10:00:00Z' }
  });
  assert.equal(arrivals.length, 1);
  assert.equal(arrivals[0].id, 21);
  assert.equal(arrivals[0].readyCount, 4);
  assert.equal(arrivals[0].scoreLabel, '4 of 4 ready');
  assert.equal(arrivals[0].segments.map(s => s.label).join('|'), 'Paid|ID Uploaded|Turnover Clear|Check-in Sent');
  assert.ok(!arrivals.some(a => a.id === 4));

  const missing = Ready.arrivalReadiness(
    { id: 30, guest_name: 'Bola Guest', stay_option: 'two', check_in: '2026-12-30', check_out: '2027-01-02', status: 'paid', email: 'bola@example.com' },
    { invites: [], turnover: [{ guest_name: 'Bola Guest', check_in_date: '2026-12-30', count_diffs: [{ key: 'towels' }], regressed_items: [] }], checkinSent: {} }
  );
  assert.equal(missing.segments.find(s => s.key === 'id').ready, false);
  assert.equal(missing.segments.find(s => s.key === 'turnover').ready, false);
  assert.equal(missing.readyCount, 1);
  assert.equal(Ready.isTestBooking({ id: 4, notes: '' }), true);
});

test('saved pipeline and booking views filter with live counts', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const cards = [
    { kind: 'enquiry', id: 1, name: 'Ada Guest', stage: 'new', stay: 'entire', checkIn: '2027-01-02', checkOut: '2027-01-20', valueNgn: 850000, notes: 'Corporate', org: 'Ada Ltd', receivedAt: '2026-12-24T08:00:00Z' },
    { kind: 'enquiry', id: 2, name: 'Bola Guest', stage: 'quoted', stay: 'two', checkIn: '2027-03-01', checkOut: '2027-03-03', valueNgn: 220000, receivedAt: '2026-12-20T12:00:00Z' },
    { kind: 'lead', id: 3, name: 'Dayo Guest', stage: 'contacted', valueNgn: 120000, receivedAt: '2026-12-24T11:00:00Z' },
    { kind: 'enquiry', id: 4, name: 'Lost Guest', stage: 'lost', valueNgn: 900000, receivedAt: '2026-12-01T12:00:00Z' }
  ];
  const counts = Ready.pipelineViewCounts(cards, now);
  assert.equal(counts.all, 3);
  assert.equal(counts.needs_reply, 1);
  assert.equal(counts.high_value, 1);
  assert.equal(counts.corporate, 1);
  assert.equal(counts.quoted, 1);
  assert.equal(Ready.filterPipeline(cards, 'needs_reply', now)[0].name, 'Ada Guest');
  assert.equal(Ready.filterPipeline(cards, 'quoted', now)[0].name, 'Bola Guest');

  const bookings = [
    { id: 4, guest_name: 'Test Guest', check_in: '2027-06-01', status: 'paid', email: 'test@example.com' },
    { id: 21, guest_name: 'Ada Guest', check_in: '2026-12-28', status: 'paid', email: 'ada@example.com' },
    { id: 22, guest_name: 'Bola Guest', check_in: '2026-12-30', status: 'paid', email: 'bola@example.com' },
    { id: 23, guest_name: 'Pending Guest', check_in: '2027-02-01', status: 'pending_payment' }
  ];
  const ctx = { today: '2026-12-24', invites: [{ booking_id: 21, email: 'ada@example.com', status: 'verified', files: 2 }] };
  const bcounts = Ready.bookingViewCounts(bookings, ctx);
  assert.equal(bcounts.all, 4);
  assert.equal(bcounts.arriving_14, 2);
  assert.equal(bcounts.missing_id, 1);
  assert.equal(bcounts.paid, 3);
  assert.equal(bcounts.pending, 1);
  assert.equal(Ready.filterBookings(bookings, 'missing_id', ctx)[0].id, 22);
  assert.ok(!Ready.filterBookings(bookings, 'arriving_14', ctx).some(b => b.id === 4));
});

test('readiness endpoint excludes booking 4, stays draft-only, and api still has 11 functions', async () => {
  const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
  const inFour = new Date(Date.parse(today + 'T00:00:00Z') + 4 * 864e5).toISOString().slice(0, 10);
  const inSix = new Date(Date.parse(today + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
  global.__TOJAYD_DB = fakeReadyDb({
    bookings: [
      { id: 4, guest_name: 'Test Guest', stay_option: 'master', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', email: 'test@example.com' },
      { id: 21, guest_name: 'Ada Guest', stay_option: 'entire', check_in: inFour, check_out: inSix, amount: 525000, status: 'paid', email: 'ada@example.com', phone: '+2348000000000', pay_ref: 'TJW-ADA' }
    ],
    invites: [{ id: 7, booking_id: 21, email: 'ada@example.com', status: 'submitted', files: 1, check_in: inFour, check_out: inSix }],
    turnover: [],
    checkinSent: {}
  });

  const denied = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=readiness', headers: {}, body: {} }, denied);
  assert.equal(denied.statusCode, 401);

  const ok = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=readiness', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, ok);
  assert.equal(ok.statusCode, 200);
  const body = JSON.parse(ok.body);
  assert.equal(body.excludedTestBookingId, 4);
  assert.equal(body.draftOnly, true);
  assert.equal(body.arrivals.length, 1);
  assert.equal(body.arrivals[0].id, 21);
  assert.ok(!JSON.stringify(body.arrivals).includes('"id":4'));

  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.equal(files.length, 11);
  assert.match(read('api/admin.js'), /action === 'readiness'/);
  assert.match(read('api/admin.js'), /checkin_sent/);
});

test('staff portal has readiness, SLA views and saved pills, with no emojis or banned words', () => {
  const html = read('admin/index.html');
  const ops = read('admin/ops.js');
  const ready = read('admin/readiness.js');
  const css = read('admin/ops.css');
  assert.match(html, /Check-in readiness/);
  assert.match(html, /data-readiness="overview"/);
  assert.match(html, /data-readiness="web"/);
  assert.match(html, /data-pipe-views/);
  assert.match(html, /data-web-views/);
  assert.match(html, /\/admin\/readiness\.js/);
  assert.match(ops, /Reply overdue/);
  assert.match(ops, /sessionStorage/);
  assert.match(ops, /Needs reply|PIPELINE_VIEWS/);
  assert.match(ops, /Copy check-in reminder/);
  assert.match(ops, /Nothing is sent|not sent|Draft only/);
  assert.match(ready, /Quoted — awaiting payment|High value/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /#F6F1E8/);
  assert.match(css, /#B08D57/);
  const draft = Ready.checkinReminderDraft({ guest: 'Ada Guest', stay: 'entire', checkIn: '2026-12-28', checkOut: '2026-12-31' });
  assert.match(draft, /Tojayd Stays/);
  assert.match(draft, /\+234 707 006 9822/);
  assert.match(draft, /day before you arrive/);
  const ui = html + ops + ready + read('admin/admin.js') + read('api/admin.js');
  assert.doesNotMatch(ui, emojiRe());
  assert.doesNotMatch(ui, /luxury/i);
  assert.doesNotMatch(ui, /uninterrupted/i);
  assert.doesNotMatch(ui, /power never goes off/i);
  assert.doesNotMatch(draft, /luxury/i);
  assert.doesNotMatch(draft, /Adetona|Bayo Adetona/i);
});
