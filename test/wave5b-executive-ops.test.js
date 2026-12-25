'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Exec = require('../admin/executive');
const admin = require('../api/admin');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }
function emojiRe() { return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u; }
function banned(text) {
  assert.doesNotMatch(text, emojiRe());
  assert.doesNotMatch(text, /luxury/i);
  assert.doesNotMatch(text, /uninterrupted/i);
  assert.doesNotMatch(text, /power never goes off/i);
  assert.doesNotMatch(text, /\+44/);
  assert.doesNotMatch(text, /→/);
}

function fakeExecDb(state) {
  state = state || {};
  return async function q(text) {
    if (/FROM bookings/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    if (/FROM crm\.enquiries e/.test(text)) {
      if (state.noCrm) throw missing('crm.enquiries');
      return (state.enquiries || []).map(e => ({ ...e }));
    }
    if (/FROM crm\.v_portal_leads/.test(text)) {
      if (state.noCrm) throw missing('crm.v_portal_leads');
      return (state.leads || []).map(l => ({ ...l }));
    }
    throw new Error('unexpected SQL: ' + text.slice(0, 120));
  };
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('monthly owner report math excludes paid test booking 4 and handles zero paid nights', () => {
  const bookings = [
    { id: 4, channel: 'website', stay_option: 'master', guest_name: 'Test Guest', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', email: 'test@example.com' },
    { id: 21, channel: 'website', stay_option: 'entire', guest_name: 'Ada Guest', check_in: '2026-12-10', check_out: '2026-12-13', amount: 525000, status: 'paid', notes: '', email: 'ada@example.com' },
    { id: 22, channel: 'airbnb', stay_option: 'two', guest_name: 'OTA Guest', check_in: '2026-12-20', check_out: '2026-12-22', amount: 220000, status: 'paid', notes: '', email: 'ota@example.com' },
    { id: 23, channel: 'website', stay_option: 'three', guest_name: 'Pending Guest', check_in: '2026-12-24', check_out: '2026-12-26', amount: 280000, status: 'pending_payment', notes: '' }
  ];
  const cards = [
    { kind: 'enquiry', id: 1, name: 'Ada Guest', stage: 'booked', receivedAt: '2026-12-02T10:00:00Z' },
    { kind: 'enquiry', id: 2, name: 'Bola Guest', stage: 'quoted', receivedAt: '2026-12-08T10:00:00Z' },
    { kind: 'lead', id: 3, name: 'Chi Partner', stage: 'lost', receivedAt: '2026-12-11T10:00:00Z' },
    { kind: 'enquiry', id: 4, name: 'January Guest', stage: 'new', receivedAt: '2027-01-04T10:00:00Z' }
  ];

  const dec = Exec.monthlyOwnerReport({ month: '2026-12', bookings, cards });
  assert.equal(dec.ok, true);
  assert.equal(dec.daysInMonth, 31);
  assert.equal(dec.paidBookings, 2);
  assert.equal(dec.paidNights, 5);
  assert.equal(dec.revenueNgn, 745000);
  assert.equal(dec.occupancyPct, Math.round((5 / 31) * 1000) / 10);
  assert.equal(dec.adrNgn, Math.round(745000 / 5));
  assert.equal(dec.revparNgn, Math.round(745000 / 31));
  assert.equal(dec.direct.count, 1);
  assert.equal(dec.ota.count, 1);
  assert.equal(dec.direct.revenueNgn, 525000);
  assert.equal(dec.ota.revenueNgn, 220000);
  assert.equal(dec.mix.entire.count, 1);
  assert.equal(dec.mix.two.count, 1);
  assert.equal(dec.mix.master.count, 0);
  assert.equal(dec.pipeline.enquiries, 3);
  assert.equal(dec.pipeline.booked, 1);
  assert.equal(dec.pipeline.conversionPct, Math.round((1 / 3) * 1000) / 10);
  assert.equal(dec.excludedTestBookingId, 4);

  const june = Exec.monthlyOwnerReport({ month: '2027-06', bookings, cards: [] });
  assert.equal(june.paidBookings, 0);
  assert.equal(june.paidNights, 0);
  assert.equal(june.revenueNgn, 0);
  assert.equal(june.occupancyPct, 0);
  assert.equal(june.adrNgn, 0);
  assert.equal(june.revparNgn, 0);

  const empty = Exec.monthlyOwnerReport({ month: '2026-11', bookings: [], cards: [] });
  assert.equal(empty.paidNights, 0);
  assert.equal(empty.adrNgn, 0);
  assert.equal(empty.revparNgn, 0);
  assert.equal(empty.occupancyPct, 0);
  assert.equal(Exec.monthlyOwnerReport({ month: 'December' }).ok, false);
});

test('repeat-guest and corporate rollups group by email, phone or company and skip booking 4 spend', () => {
  const accounts = Exec.rollupAccounts({
    bookings: [
      { id: 4, guest_name: 'Ada Guest', email: 'ada@example.com', phone: '+2348000000000', amount: 1000, status: 'paid', notes: '', check_in: '2027-06-01', check_out: '2027-06-03', paid_at: '2026-12-01' },
      { id: 21, guest_name: 'Ada Guest', email: 'ada@example.com', phone: '+2348000000000', amount: 525000, status: 'paid', notes: '', check_in: '2026-12-10', check_out: '2026-12-13', paid_at: '2026-12-02' },
      { id: 24, guest_name: 'Ada Guest', email: 'ADA@example.com', phone: '08000000000', amount: 350000, status: 'paid', notes: '', check_in: '2026-11-01', check_out: '2026-11-04', paid_at: '2026-10-20' }
    ],
    cards: [
      { kind: 'enquiry', id: 8, name: 'Ada Guest', email: 'ada@example.com', phone: '+2348000000000', stage: 'booked', receivedAt: '2026-12-01T09:00:00Z' },
      { kind: 'lead', id: 9, name: 'Chi Partner', org: 'Chi Ltd', email: 'chi@example.com', phone: '', notes: 'Corporate stay', receivedAt: '2026-12-12T09:00:00Z' },
      { kind: 'enquiry', id: 10, name: 'Dayo Guest', email: 'dayo@example.com', phone: '+2348111111111', stage: 'new', receivedAt: '2026-12-18T09:00:00Z' }
    ]
  });

  const ada = accounts.find(a => a.email === 'ada@example.com');
  assert.ok(ada);
  assert.equal(ada.type, 'Repeat Guest');
  assert.equal(ada.paidStays, 2);
  assert.equal(ada.lifetimeSpendNgn, 875000);
  assert.ok(!JSON.stringify(ada.records).includes('"id":4'));
  assert.equal(ada.lifetimeSpendNgn === 876000, false);

  const chi = accounts.find(a => /chi/i.test(a.name) || /chi/i.test(a.org));
  assert.ok(chi);
  assert.equal(chi.type, 'Corporate');
  assert.equal(chi.lifetimeSpendNgn, 0);

  const dayo = accounts.find(a => a.email === 'dayo@example.com');
  assert.ok(dayo);
  assert.equal(dayo.type, 'Lead');

  const bySpend = Exec.sortAccounts(accounts, 'spend');
  assert.equal(bySpend[0].email, 'ada@example.com');
  const found = Exec.filterAccounts(accounts, 'chi ltd');
  assert.equal(found.length, 1);
  const draft = Exec.followUpDraft(ada);
  assert.match(draft, /Tojayd Stays/);
  assert.match(draft, /\+234 707 006 9822/);
  banned(draft);
});

test('owner-report and accounts endpoints stay behind admin auth and api still has 11 functions', async () => {
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.equal(files.length, 11);
  assert.match(read('api/admin.js'), /action === 'owner-report'/);
  assert.match(read('api/admin.js'), /action === 'accounts'/);
  assert.match(read('api/_lib/ops.js'), /listExecutiveBookings/);

  global.__TOJAYD_DB = fakeExecDb({
    bookings: [
      { id: 4, channel: 'website', stay_option: 'master', guest_name: 'Test Guest', email: 'test@example.com', phone: '', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', paid_at: '2026-12-01', created_at: '2026-12-01' },
      { id: 21, channel: 'website', stay_option: 'entire', guest_name: 'Ada Guest', email: 'ada@example.com', phone: '+2348000000000', check_in: '2026-12-10', check_out: '2026-12-13', amount: 525000, status: 'paid', notes: '', paid_at: '2026-12-02', created_at: '2026-12-02' }
    ],
    enquiries: [
      { id: 1, source: 'website', channel: 'website', status: 'booked', full_name: 'Ada Guest', phone_e164: '+2348000000000', email_norm: 'ada@example.com', check_in: '2026-12-10', check_out: '2026-12-13', unit_size: 'entire', outcome_raw: '', received_at: '2026-12-02T10:00:00Z' }
    ],
    leads: [
      { id: 9, contact_name: 'Chi Partner', org_name: 'Chi Ltd', contact_email: 'chi@example.com', contact_phone: '', stage: 'sent', channel: 'email', fit_notes: 'Corporate', updated_at: '2026-12-12', created_at: '2026-12-12' }
    ]
  });

  const denied = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=owner-report&month=2026-12', headers: {}, body: {} }, denied);
  assert.equal(denied.statusCode, 401);

  const reportRes = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=owner-report&month=2026-12', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, reportRes);
  assert.equal(reportRes.statusCode, 200);
  const report = JSON.parse(reportRes.body);
  assert.equal(report.paidBookings, 1);
  assert.equal(report.revenueNgn, 525000);
  assert.equal(report.excludedTestBookingId, 4);
  assert.equal(report.draftOnly, true);

  const juneRes = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=owner-report&month=2027-06', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, juneRes);
  const june = JSON.parse(juneRes.body);
  assert.equal(june.revenueNgn, 0);
  assert.equal(june.paidNights, 0);
  assert.equal(june.adrNgn, 0);

  const accRes = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=accounts', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, accRes);
  assert.equal(accRes.statusCode, 200);
  const accBody = JSON.parse(accRes.body);
  assert.equal(accBody.draftOnly, true);
  const ada = (accBody.accounts || []).find(a => a.email === 'ada@example.com');
  assert.ok(ada);
  assert.equal(ada.lifetimeSpendNgn, 525000);
  assert.ok(!(accBody.accounts || []).some(a => (a.records || []).some(r => Number(r.id) === 4 && r.source === 'booking')));
});

test('staff portal has owner report, accounts directory and shortcut sheet, with no emojis or banned words', () => {
  const html = read('admin/index.html');
  const ops = read('admin/ops.js');
  const exec = read('admin/executive.js');
  const css = read('admin/ops.css');
  assert.match(html, /Owner Report/);
  assert.match(html, /data-open-owner-report/);
  assert.match(html, /Print \/ Save PDF/);
  assert.match(html, /data-owner-modal/);
  assert.match(html, /data-pipe-view="accounts"/);
  assert.match(html, /Repeat guests and corporate accounts/);
  assert.match(html, /data-shortcuts-modal/);
  assert.match(html, /data-open-shortcuts/);
  assert.match(html, /\/admin\/executive\.js/);
  assert.match(html, /id="i-printer"/);
  assert.match(html, /id="i-keyboard"/);
  assert.match(ops, /owner-report/);
  assert.match(ops, /action=accounts|\?action=accounts/);
  assert.match(ops, /openShortcuts/);
  assert.match(ops, /Copy WhatsApp draft/);
  assert.match(ops, /Nothing is sent|Draft only|not sent/);
  assert.match(css, /@media print/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /#F6F1E8/);
  assert.match(css, /#B08D57/);
  assert.match(css, /200ms/);
  const ui = html + ops + exec + read('api/admin.js') + read('admin/ops.css');
  banned(ui);
  banned(Exec.followUpDraft({ name: 'Ada Guest' }));
});
