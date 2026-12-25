'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Dates = require('../admin/dates');
const Flows = require('../admin/flows');
const Ready = require('../admin/readiness');
const Charts = require('../admin/charts');
const admin = require('../api/admin');
const Ops = require('../api/_lib/ops');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }
function emojiRe() { return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u; }
function banned(text) {
  assert.doesNotMatch(text, emojiRe());
  assert.doesNotMatch(text, /luxury/i);
  assert.doesNotMatch(text, /premium/i);
  assert.doesNotMatch(text, /exquisite/i);
  assert.doesNotMatch(text, /caretaker/i);
  assert.doesNotMatch(text, /uninterrupted/i);
  assert.doesNotMatch(text, /\bgated\b/i);
  assert.doesNotMatch(text, /Mbps/i);
  assert.doesNotMatch(text, /\+44/);
  assert.doesNotMatch(text, /refundable/i);
}

function fakeWaveDb(state) {
  state = state || {};
  state.settings = state.settings || {};
  state.invites = state.invites || [];
  state.bookings = state.bookings || [];
  return async function q(text, params) {
    params = params || [];
    if (/FROM bookings/.test(text) && /WHERE id = \$1/.test(text)) {
      return state.bookings.filter(b => Number(b.id) === Number(params[0])).map(b => ({ ...b }));
    }
    if (/FROM bookings/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return state.bookings.map(b => ({ ...b }));
    }
    if (/FROM guest_invites WHERE id = \$1/.test(text) || /FROM guest_invites WHERE booking_id/.test(text)) {
      if (/WHERE id = \$1/.test(text)) return state.invites.filter(i => Number(i.id) === Number(params[0])).map(i => ({ ...i }));
      return state.invites.filter(i => Number(i.booking_id) === Number(params[0])).map(i => ({ ...i }));
    }
    if (/FROM guest_invites/.test(text)) {
      if (state.noInvites) throw missing('guest_invites');
      return state.invites.map(i => ({ ...i }));
    }
    if (/UPDATE guest_invites SET details/.test(text)) {
      const hit = state.invites.find(i => Number(i.id) === Number(params[0]));
      if (hit) hit.details = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return hit ? [{ id: hit.id }] : [];
    }
    if (/UPDATE guest_invites SET status='verified'/.test(text) || /UPDATE guest_invites SET owner_signed_name/.test(text) || /UPDATE guest_invites SET owner_signed_name=NULL/.test(text)) {
      const hit = state.invites.find(i => Number(i.id) === Number(params[0]));
      if (!hit) return [];
      if (/status='verified'/.test(text)) { hit.status = 'verified'; hit.owner_signed_name = params[1]; hit.owner_signed_at = new Date().toISOString(); }
      else if (/NULL/.test(text)) { hit.owner_signed_name = null; hit.owner_signed_at = null; }
      else { hit.owner_signed_name = params[1]; hit.owner_signed_at = new Date().toISOString(); }
      return [{ id: hit.id }];
    }
    if (/FROM site_settings/.test(text)) {
      const key = params[0];
      if (state.settings[key] == null) return [];
      return [{ value: typeof state.settings[key] === 'string' ? state.settings[key] : JSON.stringify(state.settings[key]) }];
    }
    if (/INSERT INTO site_settings/.test(text)) {
      state.settings[params[0]] = params[1];
      return [];
    }
    if (/FROM turnover_checks/.test(text)) return [];
    if (/FROM crm\.enquiries e/.test(text) && /WHERE e\.id/.test(text)) {
      return (state.enquiries || []).filter(e => Number(e.id) === Number(params[0])).map(e => ({ ...e }));
    }
    if (/FROM crm\.enquiries e/.test(text)) return (state.enquiries || []).map(e => ({ ...e }));
    if (/FROM crm\.enquiries WHERE id/.test(text)) {
      return (state.enquiries || []).filter(e => Number(e.id) === Number(params[0])).map(e => ({ ...e }));
    }
    if (/UPDATE crm\.enquiries SET outcome_raw/.test(text)) {
      const hit = (state.enquiries || []).find(e => Number(e.id) === Number(params[0]));
      if (hit) hit.outcome_raw = params[1];
      return [];
    }
    if (/UPDATE crm\.enquiries SET status/.test(text)) {
      const hit = (state.enquiries || []).find(e => Number(e.id) === Number(params[0]));
      if (hit) hit.status = params[1];
      return [];
    }
    if (/FROM crm\.stage_history/.test(text)) return (state.events || []).map(e => ({ ...e }));
    if (/INSERT INTO crm\.stage_history/.test(text)) return [];
    if (/FROM crm\.message_drafts/.test(text)) return (state.drafts || []).map(d => ({ ...d }));
    if (/FROM crm\.v_drafts_awaiting_review/.test(text)) return (state.drafts || []).map(d => ({ ...d }));
    if (/FROM crm\.v_portal_leads/.test(text)) return (state.leads || []).map(l => ({ ...l }));
    if (/FROM crm\.leads WHERE id/.test(text)) return (state.leadRows || []).map(l => ({ ...l }));
    if (/UPDATE crm\.leads SET notes/.test(text)) return [];
    if (/SELECT 1 FROM crm\.v_portal_leads/.test(text)) return [{ '?column?': 1 }];
    throw new Error('unexpected SQL: ' + text.slice(0, 140));
  };
}

function mockRes() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('UK dates convert both ways and reject impossible days', () => {
  assert.equal(Dates.isoToUk('2026-12-25'), '25/12/2026');
  assert.equal(Dates.ukToIso('25/12/2026'), '2026-12-25');
  assert.equal(Dates.ukToIso('5/1/2027'), '2027-01-05');
  assert.equal(Dates.ukToIso('2026-12-25'), '2026-12-25');
  assert.equal(Dates.ukToIso('31/02/2026'), '');
  assert.equal(Dates.ukToIso('13/13/2026'), '');
  assert.equal(Dates.formatTyping('25122026'), '25/12/2026');
  assert.equal(Dates.monthGrid(2026, 12)[0], null);
  assert.ok(Dates.monthGrid(2026, 12).includes('2026-12-25'));
});

test('WhatsApp ID verification and owner sign-off update readiness without touching booking 4', async () => {
  const today = '2026-12-24';
  const missingId = Ready.arrivalReadiness(
    { id: 30, guest_name: 'Bola Guest', stay_option: 'two', check_in: '2026-12-30', check_out: '2027-01-02', status: 'paid', email: 'bola@example.com' },
    { invites: [{ id: 8, booking_id: 30, email: 'bola@example.com', status: 'sent', files: 0, idOnWhatsApp: true }], turnover: [], checkinSent: {} }
  );
  assert.equal(missingId.segments.find(s => s.key === 'id').ready, false);

  const verified = Ready.arrivalReadiness(
    { id: 30, guest_name: 'Bola Guest', stay_option: 'two', check_in: '2026-12-30', check_out: '2027-01-02', status: 'paid', email: 'bola@example.com' },
    { invites: [{ id: 8, booking_id: 30, status: 'sent', files: 0 }], turnover: [], checkinSent: {}, idWhatsApp: { 30: '2026-12-24T10:00:00Z' }, idWhatsAppNotes: { 30: 'Passport checked via WhatsApp' }, ownerSignoff: { 30: '2026-12-24T11:00:00Z' } }
  );
  assert.equal(verified.segments.find(s => s.key === 'id').ready, true);
  assert.equal(verified.idWhatsAppVerified, true);
  assert.equal(verified.idWhatsAppNote, 'Passport checked via WhatsApp');
  assert.equal(verified.ownerSigned, true);
  assert.equal(verified.segments.map(s => s.label).join('|'), 'Paid|ID Uploaded|Turnover Clear|Check-in Sent');

  const arrivals = Ready.upcomingArrivals([
    { id: 4, guest_name: 'Test Guest', stay_option: 'master', check_in: '2026-12-28', check_out: '2026-12-30', status: 'paid', notes: '' },
    { id: 21, guest_name: 'Ada Guest', stay_option: 'entire', check_in: '2026-12-28', check_out: '2026-12-31', status: 'paid', email: 'ada@example.com' }
  ], { today, invites: [], turnover: [], checkinSent: {} });
  assert.equal(arrivals.length, 1);
  assert.equal(arrivals[0].id, 21);

  const dbState = {
    bookings: [{ id: 21, guest_name: 'Ada Guest', status: 'paid', notes: '' }],
    invites: [{ id: 7, booking_id: 21, status: 'submitted', details: { idOnWhatsApp: true }, owner_signed_at: null }]
  };
  const q = fakeWaveDb(dbState);
  const marked = await Ops.markIdWhatsApp(q, { bookingId: 21, inviteId: 7, verified: true, note: 'Passport checked via WhatsApp' });
  assert.equal(marked.status, 200);
  assert.equal(marked.body.verified, true);
  assert.equal(dbState.invites[0].details.idWhatsAppVerified, true);
  const signed = await Ops.markOwnerSignoff(q, { bookingId: 21, inviteId: 7, signed: true, name: 'Owner' }, 'Owner');
  assert.equal(signed.status, 200);
  assert.equal(dbState.invites[0].status, 'verified');
  const locked = await Ops.markIdWhatsApp(q, { bookingId: 4, verified: true });
  assert.equal(locked.status, 409);
});

test('id_whatsapp_verify and owner_signoff stay behind admin auth on existing api/admin.js', async () => {
  const state = {
    bookings: [
      { id: 4, guest_name: 'Test Guest', stay_option: 'master', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '' },
      { id: 21, guest_name: 'Ada Guest', stay_option: 'entire', check_in: '2026-12-28', check_out: '2026-12-31', amount: 525000, status: 'paid', email: 'ada@example.com' }
    ],
    invites: [{ id: 7, booking_id: 21, status: 'submitted', details: {}, files: 0, email: 'ada@example.com', check_in: '2026-12-28', check_out: '2026-12-31' }]
  };
  global.__TOJAYD_DB = fakeWaveDb(state);

  const denied = mockRes();
  await admin({ method: 'POST', url: '/api/admin/', headers: {}, body: { action: 'id_whatsapp_verify', id: 21, verified: true } }, denied);
  assert.equal(denied.statusCode, 401);

  const ok = mockRes();
  await admin({ method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: { action: 'id_whatsapp_verify', id: 21, bookingId: 21, inviteId: 7, verified: true, note: 'Passport checked via WhatsApp' } }, ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(JSON.parse(ok.body).verified, true);

  const sign = mockRes();
  await admin({ method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: { action: 'owner_signoff', id: 21, bookingId: 21, inviteId: 7, signed: true, name: 'Owner' } }, sign);
  assert.equal(sign.statusCode, 200);
  assert.equal(JSON.parse(sign.body).signed, true);

  const locked = mockRes();
  await admin({ method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: { action: 'owner_signoff', id: 4, bookingId: 4, signed: true } }, locked);
  assert.equal(locked.statusCode, 409);
});

test('overview month-on-month deltas handle a zero baseline and keep booking 4 out of revenue sparks', async () => {
  assert.deepEqual(admin.monthDelta(0, 0), { pct: 0, label: '0%', direction: 'flat', previous: 0, current: 0 });
  assert.equal(admin.monthDelta(120000, 0).label, 'New');
  assert.equal(admin.monthDelta(112000, 100000).label, '+12%');
  assert.equal(admin.monthDelta(80000, 100000).label, '-20%');

  const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7) + '-15';
  global.__TOJAYD_DB = fakeWaveDb({
    bookings: [
      { id: 4, channel: 'website', stay_option: 'master', guest_name: 'Test Guest', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', paid_at: today, created_at: today },
      { id: 21, channel: 'website', stay_option: 'entire', guest_name: 'Ada Guest', check_in: today, check_out: today, amount: 200000, status: 'paid', notes: '', paid_at: today, created_at: today },
      { id: 22, channel: 'website', stay_option: 'two', guest_name: 'Bola Guest', check_in: prev, check_out: prev, amount: 100000, status: 'paid', notes: '', paid_at: prev, created_at: prev }
    ],
    invites: [],
    enquiries: [],
    leads: []
  });
  const out = await admin.computeOverview(global.__TOJAYD_DB);
  assert.equal(out.excludedTestBookingId, 4);
  assert.equal(out.kpis.revenueAllNgn, 300000);
  assert.ok(Array.isArray(out.sparks.revenue));
  assert.equal(out.sparks.revenue.length, 12);
  assert.equal(out.monthly.reduce((s, m) => s + m.revenueNgn, 0), 300000);
  assert.equal(out.kpis.paidBookings, 2);
  assert.notEqual(out.kpis.revenueAllNgn, 301000);
  const spark = Charts.sparkline(out.sparks.revenue);
  assert.match(spark, /<svg class="spark"/);
  assert.match(Charts.deltaBadge(out.deltas.revenueMtd), /kpi-delta/);
});

test('five WhatsApp flow drafts stay draft-only, gate day-before on ID, and keep the business number', () => {
  const confirmed = Flows.bookingConfirmedDraft({ name: 'Ada Guest', stay: 'entire', checkIn: '2026-12-28', checkOut: '2026-12-31', token: 'abc123tokenvalue', origin: 'https://tojaydlagos.com' });
  assert.match(confirmed, /booking is confirmed/);
  assert.match(confirmed, /\/guest-details\/\?b=abc123tokenvalue/);
  assert.match(confirmed, /24\/7 solar power/);

  const held = Flows.dayBeforeDraft({ name: 'Ada Guest', stay: 'entire', checkIn: '2026-12-28', checkOut: '2026-12-31', idVerified: false });
  assert.match(held, /ID is not verified yet/);
  assert.equal(Flows.dayBeforeGate({ idVerified: false }).held, true);
  const open = Flows.dayBeforeDraft({ name: 'Ada Guest', stay: 'entire', checkIn: '2026-12-28', checkOut: '2026-12-31', idVerified: true });
  assert.doesNotMatch(open, /ID is not verified yet/);

  const checkout = Flows.checkoutReminderDraft({ name: 'Ada Guest', stay: 'entire' });
  assert.match(checkout, /11am/);
  assert.match(checkout, /caution deposit/);

  const review = Flows.reviewRequestDraft({ name: 'Ada Guest', stay: 'two' });
  assert.match(review, /review/);

  const ack = Flows.leadAckDraft({ name: 'Chi Partner', stay: 'entire', sla: { overdue: true } });
  assert.match(ack, /SLA: reply overdue/);
  assert.match(ack, /within 2 hours/);

  [confirmed, held, open, checkout, review, ack].forEach(text => {
    assert.match(text, /\+234 707 006 9822/);
    banned(text);
    assert.doesNotMatch(text, /Adetona|Bayo Adetona/i);
  });
  assert.equal(Flows.PHONE, '+234 707 006 9822');
  assert.equal(Flows.FLOWS.length, 5);
});

test('record_patch saves notes and priority, and activity includes created and draft events', async () => {
  const state = {
    enquiries: [{ id: 1, source: 'website', channel: 'website', status: 'new', full_name: 'Ada Guest', phone_e164: '+2348000000000', email_norm: 'ada@example.com', check_in: '2026-12-28', check_out: '2026-12-31', unit_size: 'entire', outcome_raw: 'Needs invoice', received_at: '2026-12-20T10:00:00Z' }],
    events: [{ from_stage: 'new', to_stage: 'quoted', actor: 'Owner', created_at: '2026-12-21T10:00:00Z' }],
    drafts: [{ id: 3, template_key: 'day3', body: 'Hello', status: 'draft', due_on: '2026-12-23' }]
  };
  global.__TOJAYD_DB = fakeWaveDb(state);
  const patch = mockRes();
  await admin({ method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: { action: 'record_patch', kind: 'enquiry', id: 1, notes: 'Called back', priority: 'High' } }, patch);
  assert.equal(patch.statusCode, 200);
  assert.equal(state.enquiries[0].outcome_raw, 'Called back');
  assert.equal(JSON.parse(state.settings.ops_priority)['enquiry:1'], 'High');

  const detail = mockRes();
  await admin({ method: 'GET', url: '/api/admin/?action=enquiry&id=1', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, detail);
  assert.equal(detail.statusCode, 200);
  const body = JSON.parse(detail.body);
  assert.equal(body.enquiry.notes, 'Called back');
  assert.equal(body.enquiry.priorityOverride, 'High');
  assert.ok((body.events || []).length >= 1);
});

test('staff portal ships Wave 6B UI contracts and api stays at 11 functions', () => {
  const html = read('admin/index.html');
  const ops = read('admin/ops.js');
  const css = read('admin/ops.css');
  const adminJs = read('admin/admin.js');
  const api = read('api/admin.js');
  const lib = read('api/_lib/ops.js');
  assert.match(html, /overview-grid/);
  assert.match(html, /data-pipe-filters-toggle/);
  assert.match(html, /Guest WhatsApp flows/);
  assert.match(html, /\/admin\/dates\.js/);
  assert.match(html, /\/admin\/flows\.js/);
  assert.match(html, /data-login-form/);
  assert.match(html, /Sign in with your email and password/);
  assert.match(ops, /Mark ID verified on WhatsApp/);
  assert.match(ops, /Owner sign-off/);
  assert.match(ops, /Activity timeline/);
  assert.match(ops, /record_patch/);
  assert.match(ops, /id_whatsapp_verify/);
  assert.match(ops, /owner_signoff/);
  assert.match(ops, /Add first lead/);
  assert.match(ops, /Open Pricing Simulator|data-empty-tab/);
  assert.match(css, /grid-template-columns:repeat\(12/);
  assert.match(css, /scroll-snap-type:x mandatory/);
  assert.match(css, /white-space:nowrap/);
  assert.match(css, /max-width:640px/);
  assert.match(css, /#F6F1E8/);
  assert.match(css, /#FFFDF8/);
  assert.match(css, /#EFE8DC/);
  assert.match(css, /#1C1A22/);
  assert.match(css, /#B08D57/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(api, /id_whatsapp_verify/);
  assert.match(api, /owner_signoff/);
  assert.match(api, /record_patch/);
  assert.match(api, /action === 'activity'/);
  assert.match(lib, /markIdWhatsApp/);
  assert.match(lib, /markOwnerSignoff/);
  assert.match(read('admin/dates.js'), /DD\/MM\/YYYY/);
  assert.match(read('.env.example'), /MESSAGE_DISPATCH_MODE=draft/);
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.equal(files.length, 11);
  const ui = html + ops + css + adminJs + api + lib + read('admin/dates.js') + read('admin/flows.js') + read('admin/readiness.js') + read('admin/charts.js');
  banned(ui);
  assert.doesNotMatch(ui, /MESSAGE_DISPATCH_MODE=live/);
  assert.match(ops, /Nothing is sent|Draft only|not sent/);
});
