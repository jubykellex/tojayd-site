'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const R = require('../admin/revenue');
const admin = require('../api/admin');
const P = require('../pricing');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }

function fakeRevenueDb(state) {
  state = state || {};
  state.rules = state.rules || [];
  return async function q(text, params) {
    params = params || [];
    if (/CREATE TABLE IF NOT EXISTS admin_pricing_rules/.test(text)) {
      if (state.noCreate) throw missing('admin_pricing_rules');
      state.tableReady = true;
      return [];
    }
    if (/FROM admin_pricing_rules/.test(text)) {
      if (!state.tableReady && state.missingRules) throw missing('admin_pricing_rules');
      return state.rules.map(r => ({ ...r }));
    }
    if (/INSERT INTO admin_pricing_rules/.test(text)) {
      const row = {
        id: state.rules.length + 1, name: params[0], stay_option: params[1], start_date: params[2], end_date: params[3],
        weekend_only: params[4], weekend_uplift_pct: params[5], seasonal_adjust_pct: params[6],
        extended_stay_discount_pct: params[7], min_nights: params[8], active: params[9]
      };
      state.rules.push(row);
      return [{ id: row.id }];
    }
    if (/UPDATE admin_pricing_rules SET active/.test(text)) {
      const row = state.rules.find(r => r.id === params[0]);
      if (!row) return [];
      row.active = params[1];
      return [{ id: row.id, active: row.active }];
    }
    if (/LEFT JOIN booking_terms/.test(text)) {
      if (state.noTerms) throw missing('booking_terms');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    if (/FROM bookings/.test(text) && /check_out >=/.test(text)) {
      return (state.bookings || []).filter(b => String(b.check_out).slice(0, 10) >= params[0] && String(b.check_out).slice(0, 10) <= params[1]);
    }
    if (/FROM bookings/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    throw new Error('unexpected SQL: ' + text.slice(0, 120));
  };
}

function banned(text) {
  assert.doesNotMatch(text, /luxury/i);
  assert.doesNotMatch(text, /\+44/);
  assert.doesNotMatch(text, /Adetona|Bayo Adetona/i);
  assert.doesNotMatch(text, /drive time|minutes from|minute drive/i);
  assert.doesNotMatch(text, /uninterrupted|power never goes off/i);
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('simulator uses the rate card, then optional weekend, seasonal and extended-stay figures', () => {
  const card = R.simulateStay({ stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-07' });
  const quoted = P.quote('entire', '2027-04-05', '2027-04-07', 1);
  assert.equal(card.ok, true);
  assert.equal(card.nights, 2);
  assert.equal(card.totalNgn, quoted.totalNgn);
  assert.equal(card.adrNgn, Math.round(quoted.totalNgn / 2));
  assert.equal(card.otaCommissionNgn, Math.round(quoted.totalNgn * 0.15));
  assert.equal(card.directSavingsNgn, card.otaCommissionNgn);
  assert.equal(card.lines.length, 2);
  assert.equal(card.publicCheckoutUnchanged, true);

  const weekend = R.simulateStay({ stay: 'entire', checkIn: '2027-04-09', checkOut: '2027-04-11', weekendUpliftPct: 20 });
  assert.equal(weekend.lines[0].weekend, true);
  assert.equal(weekend.lines[1].weekend, true);
  assert.equal(weekend.lines[0].ngn, Math.round(175000 * 1.2 / 500) * 500);
  assert.equal(weekend.totalNgn, weekend.lines[0].ngn + weekend.lines[1].ngn);

  const seasonal = R.simulateStay({ stay: 'master', checkIn: '2027-04-05', checkOut: '2027-04-07', seasonalAdjustPct: 10 });
  assert.equal(seasonal.lines[0].ngn, Math.round(60000 * 1.1 / 500) * 500);

  const week = R.simulateStay({ stay: 'two', checkIn: '2027-04-05', checkOut: '2027-04-12', extendedStayDiscountPct: 10 });
  assert.equal(week.nights, 7);
  assert.equal(week.discountPct, 10);
  assert.ok(week.discountNgn > 0);
  assert.equal(week.totalNgn, week.subtotalNgn - week.discountNgn);
});

test('saved rules change the simulator and can raise the minimum stay without touching checkout', () => {
  const sim = R.simulateStay({
    stay: 'entire', checkIn: '2026-12-24', checkOut: '2026-12-26',
    rules: [{ name: 'Detty December', startDate: '2026-12-15', endDate: '2027-01-05', seasonalAdjustPct: 10, minNights: 3, active: true }]
  });
  assert.equal(sim.minNights, 3);
  assert.equal(sim.minStayOk, false);
  const open = R.simulateStay({
    stay: 'entire', checkIn: '2026-12-24', checkOut: '2026-12-27',
    rules: [{ name: 'Detty December', startDate: '2026-12-15', endDate: '2027-01-05', seasonalAdjustPct: 10, minNights: 3, active: true }]
  });
  const plain = R.simulateStay({ stay: 'entire', checkIn: '2026-12-24', checkOut: '2026-12-27' });
  assert.ok(open.totalNgn > plain.totalNgn);
  const off = R.simulateStay({
    stay: 'entire', checkIn: '2026-12-24', checkOut: '2026-12-27',
    rules: [{ name: 'Detty December', startDate: '2026-12-15', endDate: '2027-01-05', seasonalAdjustPct: 10, minNights: 3, active: false }]
  });
  assert.equal(off.totalNgn, plain.totalNgn);
});

test('post-stay drafts stay on brand, copy-only, and skip test booking 4', () => {
  const today = '2026-12-24';
  const guests = R.postStayGuests([
    { id: 4, guest_name: 'Test Guest', stay_option: 'master', check_in: '2026-12-01', check_out: '2026-12-20', status: 'paid', notes: '' },
    { id: 21, guest_name: 'Ada Guest', stay_option: 'entire', check_in: '2026-12-10', check_out: '2026-12-22', status: 'paid', channel: 'website' },
    { id: 22, guest_name: 'Bola Guest', stay_option: 'two', check_in: '2026-11-01', check_out: '2026-11-10', status: 'paid' },
    { id: 23, guest_name: 'Chi Guest', stay_option: 'three', check_in: '2026-12-20', check_out: '2026-12-24', status: 'paid' },
    { id: 24, guest_name: 'Dayo Guest', stay_option: 'entire', check_in: '2026-12-18', check_out: '2026-12-21', status: 'pending_payment' }
  ], today);
  assert.deepEqual(guests.map(g => g.id), [21]);
  const review = guests[0].reviewDraft, repeat = guests[0].repeatDraft;
  assert.match(review, /Hello Ada/);
  assert.match(review, /short review/);
  assert.match(review, /\+234 707 006 9822/);
  assert.match(repeat, /tojaydlagos.com\/book\//);
  assert.match(repeat, /0% OTA service fees/);
  banned(review); banned(repeat);
  banned(R.reviewRequestDraft({ guest_name: 'Ada Guest', stay_option: 'entire', check_out: '2026-12-22' }));
  banned(R.repeatDirectDraft({ guest_name: 'Ada Guest' }));
});

test('owner CSV escapes RFC-4180 fields and leaves paid test booking 4 out', () => {
  assert.equal(R.csvEscape('Ada'), 'Ada');
  assert.equal(R.csvEscape('Ada, Guest'), '"Ada, Guest"');
  assert.equal(R.csvEscape('Ada "Guest"'), '"Ada ""Guest"""');
  const csv = R.toCsv([
    { id: 4, pay_ref: 'TJW-TEST', channel: 'website', stay_option: 'master', guest_name: 'Test Guest', check_in: '2026-12-01', check_out: '2026-12-03', amount: 1000, status: 'paid', created_at: '2026-12-01T10:00:00.000Z' },
    { id: 18, pay_ref: 'TJW-ADA', channel: 'website', stay_option: 'entire', guest_name: 'Ada, "Guest"', check_in: '2026-12-10', check_out: '2026-12-13', amount: 525000, status: 'paid', created_at: '2026-12-02T10:00:00.000Z' },
    { id: 19, channel: 'airbnb', stay_option: 'two', guest_name: 'OTA Guest', check_in: '2026-12-20', check_out: '2026-12-22', amount: 220000, status: 'confirmed', created_at: '2026-11-30T10:00:00.000Z' },
    { id: 20, channel: 'website', stay_option: 'entire', guest_name: 'January Guest', check_in: '2027-01-04', check_out: '2027-01-06', amount: 350000, status: 'paid', created_at: '2026-12-28T10:00:00.000Z' }
  ], '2026-12');
  assert.match(csv, /^booking_id,reference,status,channel,stay_type,guest_name,check_in,check_out,nights,gross_ngn,commission_ngn,net_ngn,created_at\r\n/);
  assert.doesNotMatch(csv, /^4,/m);
  assert.doesNotMatch(csv, /TJW-TEST/);
  assert.match(csv, /"Ada, ""Guest"""/);
  assert.match(csv, /18,TJW-ADA,paid,website,Entire home/);
  assert.match(csv, /19,TJ-19,confirmed,airbnb,2 bedrooms,OTA Guest,2026-12-20,2026-12-22,2,220000,33000,187000/);
  assert.doesNotMatch(csv, /January Guest/);
  assert.equal(csv.endsWith('\r\n'), true);
});

test('export-csv, pricing rules and post-stay stay behind admin auth and do not add a serverless function', async () => {
  const src = read('api/admin.js');
  assert.match(src, /action === 'export-csv'/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS admin_pricing_rules/);
  assert.match(src, /action === 'post-stay'/);
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.ok(files.length <= 12, 'api functions: ' + files.join(', '));

  global.__TOJAYD_DB = fakeRevenueDb({
    tableReady: true,
    bookings: [
      { id: 4, pay_ref: 'TJW-TEST', channel: 'website', stay_option: 'master', guest_name: 'Test Guest', check_in: '2026-12-01', check_out: '2026-12-03', amount: 1000, status: 'paid', notes: '', created_at: '2026-12-01' },
      { id: 18, pay_ref: 'TJW-ADA', channel: 'website', stay_option: 'entire', guest_name: 'Ada Guest', check_in: '2026-12-10', check_out: '2026-12-13', amount: 525000, status: 'paid', notes: '', created_at: '2026-12-02' }
    ],
    rules: []
  });

  const denied = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=export-csv&month=2026-12', headers: {}, body: {} }, denied);
  assert.equal(denied.statusCode, 401);

  const csvRes = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=export-csv&month=2026-12', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.match(csvRes.headers['Content-Type'], /text\/csv/);
  assert.match(String(csvRes.body), /Ada Guest/);
  assert.doesNotMatch(String(csvRes.body), /Test Guest/);

  const stayRes = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=post-stay', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, stayRes);
  assert.equal(stayRes.statusCode, 200);
  const stayBody = JSON.parse(stayRes.body);
  assert.equal(stayBody.draftOnly, true);
  assert.ok(Array.isArray(stayBody.guests));
  stayBody.guests.forEach(g => { assert.notEqual(g.id, 4); banned(g.reviewDraft); banned(g.repeatDraft); });
});

test('pricing rules fall back when the table cannot be created, and saving a rule does not change checkout', async () => {
  const missingDb = fakeRevenueDb({ noCreate: true, missingRules: true, rules: [] });
  const listed = await admin.listPricingRules(missingDb);
  assert.equal(listed.tableReady, false);
  assert.deepEqual(listed.rules, []);

  const state = { rules: [], tableReady: false };
  global.__TOJAYD_DB = fakeRevenueDb(state);
  const save = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({
    method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': 'admin-password-for-tests' },
    body: { action: 'pricing_rule_save', name: 'Easter', startDate: '2027-03-26', endDate: '2027-03-29', seasonalAdjustPct: 15, minNights: 3, active: true }
  }, save);
  assert.equal(save.statusCode, 200);
  const saved = JSON.parse(save.body);
  assert.equal(saved.ok, true);
  assert.equal(saved.publicCheckoutUnchanged, true);
});

test('staff portal shows the simulator, post-stay queue and owner CSV export', () => {
  const html = read('admin/index.html'), ops = read('admin/ops.js'), css = read('admin/ops.css');
  assert.match(html, /Live rate and revenue simulator/);
  assert.match(html, /Export owner CSV/);
  assert.match(html, /Post-stay reviews and repeat guests/);
  assert.match(html, /data-sim-form/);
  assert.match(html, /data-rule-form/);
  assert.match(html, /\/admin\/revenue.js/);
  assert.match(ops, /export-csv/);
  assert.match(ops, /Copy review request/);
  assert.match(html + ops, /never sends a message|This page never sends|Never sends WhatsApp/);
  assert.match(css, /#173226/);
  banned(html + ops + read('admin/revenue.js') + read('api/admin.js'));
});
