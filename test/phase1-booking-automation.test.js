'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const B = require('../api/_lib/booking');
const Beds = require('../api/_lib/beds24');
const GM = require('../api/_lib/guest-messages');
const Transport = require('../api/_lib/message-transport');
const Prefill = require('../guest-details/prefill');
const Cron = require('../api/cron-booking-flow');

const booking = { id: 41, pay_ref: 'TJW-123456789ABC', stay_option: 'three', check_in: '2027-02-10', check_out: '2027-02-13', guest_name: 'Ada Guest', email: 'guest@example.invalid', phone: '+2340000000000', amount: 420000 };
const sqlLog = () => { const calls = []; const q = async (sql, params) => { calls.push({ sql: String(sql), params }); return []; }; return { q, calls }; };

test('invite helper carries token and safe booking context only', () => {
  const url = B.buildGuestInviteUrl({ siteUrl: 'https://example.invalid/', token: 'abcdefghijklmnopqrstuv', bookingRef: booking.pay_ref, stayOption: 'three', checkIn: booking.check_in, checkOut: booking.check_out });
  const u = new URL(url); assert.equal(u.pathname, '/guest-details/'); assert.equal(u.searchParams.get('b'), 'abcdefghijklmnopqrstuv');
  assert.equal(u.searchParams.get('ref'), booking.pay_ref); assert.equal(u.searchParams.get('stay'), 'three');
  assert.equal(u.searchParams.get('in'), booking.check_in); assert.equal(u.searchParams.get('out'), booking.check_out); assert.equal(u.searchParams.get('via'), 'direct');
  assert.equal(u.searchParams.has('name'), false); assert.equal(u.searchParams.has('email'), false);
});

test('guest details parser accepts aliases and safely treats script text as a field value', () => {
  const p = Prefill.parsePrefill('?b=abcdefghijklmnopqrstuv&ref=TJW-123456789ABC&name=%3Cscript%3Ealert(1)%3C%2Fscript%3E&checkin=2027-02-10&out=2027-02-13&rooms=three&via=direct');
  assert.equal(p.token, 'abcdefghijklmnopqrstuv'); assert.equal(p.ref, booking.pay_ref); assert.equal(p.stay, '3 bedrooms');
  assert.equal(p.checkIn, '2027-02-10'); assert.equal(p.checkOut, '2027-02-13'); assert.equal(p.name, '<script>alert(1)</script>');
  assert.equal(Prefill.parsePrefill('?in=2027-02-30&stay=bogus').checkIn, '');
  assert.equal(Prefill.parsePrefill('?ref=%3Cimg%20src=x%20onerror=alert(1)%3E').ref, '');
  const form = { elements: { stay: {}, arrive: {}, depart: {}, name: {}, via: {} } };
  Prefill.applyPrefill(form, p); assert.equal(form.elements.name.value, '<script>alert(1)</script>');
  assert.equal(form.elements.stay.value, '3 bedrooms'); assert.equal(form.elements.via.selectedIndex, 1);
});

test('Beds24 dry-run is default, sends no HTTP and stores the exact confirmed payload', async () => {
  const db = sqlLog(); let calls = 0;
  const r = await Beds.syncBookingToBeds24(db.q, booking, { env: {}, fetchImpl: async () => { calls++; throw Error('network should not run'); } });
  assert.equal(r.status, 'dry_run'); assert.equal(calls, 0);
  assert.deepEqual(r.payload, { status: 'confirmed', propertyId: 372497, roomId: 766906, arrival: booking.check_in, departure: booking.check_out,
    firstName: 'Ada', lastName: 'Guest', guestName: 'Ada Guest', email: booking.email, mobile: booking.phone, price: booking.amount,
    apiReference: booking.pay_ref, custom1: booking.pay_ref, actions: { checkAvailability: true, assignBooking: true, allowWebhooks: true } });
  assert.match(db.calls[0].sql, /ON CONFLICT \(pay_ref\)/); assert.equal(db.calls[0].params[3], 'dry_run');
});

test('Beds24 live lookup is idempotent and create uses confirmed payload', async () => {
  const db = sqlLog(), requests = [];
  const fetchImpl = async (url, init = {}) => { requests.push({ url, init }); return { ok: true, status: 200, json: async () => requests.length === 1 ? [] : [{ id: '987' }] }; };
  const r = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live', BEDS24_API_TOKEN: 'test-token' }, fetchImpl });
  assert.equal(r.status, 'synced'); assert.equal(requests.length, 2); assert.match(requests[0].url, /GET|bookings\?custom1=/);
  assert.match(requests[1].url, /\/bookings$/); const body = JSON.parse(requests[1].init.body); assert.equal(body.status, 'confirmed');
  assert.equal(body.actions.checkAvailability, true); assert.equal(body.custom1, booking.pay_ref);
  const existing = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live', BEDS24_API_TOKEN: 'test-token' }, fetchImpl: async () => ({ ok: true, status: 200, json: async () => [{ id: '987' }] }) });
  assert.equal(existing.status, 'synced');
});

test('Beds24 fails closed for missing config and reports timeout/availability errors', async () => {
  const alerts = [], db = sqlLog();
  const missing = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live' }, alertFn: async x => alerts.push(x) });
  assert.equal(missing.status, 'failed_retryable');
  const timeout = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live', BEDS24_API_TOKEN: 'x' }, fetchImpl: async () => { throw Object.assign(Error('timed out'), { name: 'TimeoutError' }); }, alertFn: async x => alerts.push(x) });
  assert.equal(timeout.status, 'failed_retryable');
  let n = 0;
  const reject = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live', BEDS24_API_TOKEN: 'x' }, fetchImpl: async () => ++n === 1 ? ({ ok: true, status: 200, json: async () => [] }) : ({ ok: false, status: 409, json: async () => ({ message: 'availability conflict' }) }), alertFn: async x => alerts.push(x) });
  assert.equal(reject.status, 'rejected_unavailable'); assert.equal(alerts.length, 3);
  n = 0;
  const rejectedItem = await Beds.syncBookingToBeds24(db.q, booking, { env: { BEDS24_SYNC_MODE: 'live', BEDS24_API_TOKEN: 'x' }, fetchImpl: async () => ++n === 1 ? ({ ok: true, status: 200, json: async () => [] }) : ({ ok: true, status: 200, json: async () => [{ success: false, error: 'Availability conflict' }] }), alertFn: async x => alerts.push(x) });
  assert.equal(rejectedItem.status, 'rejected_unavailable');
});

test('guest messages use exact Lagos instants and enqueue idempotently', async () => {
  const specs = GM.messageSpecs(booking, { id: 9 }, {});
  assert.equal(specs[0].scheduled_for.toISOString(), '2027-02-09T17:00:00.000Z');
  assert.equal(specs[1].scheduled_for.toISOString(), '2027-02-13T08:30:00.000Z');
  assert.equal(specs[2].scheduled_for.toISOString(), '2027-02-14T10:00:00.000Z');
  assert.match(specs[0].body, /Jubril will message you your private entrance code directly before arrival/);
  assert.doesNotMatch(specs[0].body, /\[Entrance code/);
  const db = sqlLog(); await GM.enqueueBookingMessages(db.q, booking, { id: 9 }, {});
  assert.equal(db.calls.length, 3); assert.ok(db.calls.every(x => /ON CONFLICT \(booking_id,message_type\) DO NOTHING/.test(x.sql)));
});

test('message draft mode never sends, gates IDs and deposit; live requires credentials', async () => {
  const due = [
    { id: 1, requires_id_verified: true, invite_status: 'sent', has_id: true },
    { id: 2, requires_deposit_cleared: true, deposit_cleared: false, booking_deposit_cleared: false },
    { id: 3, id: 3, requires_id_verified: false, requires_deposit_cleared: false, body: 'Hello', recipient: 'guest' }
  ];
  const calls = [], q = async (sql, params) => { calls.push({ sql: String(sql), params }); return String(sql).startsWith('SELECT m.') ? due : (/RETURNING id/.test(sql) ? [{ id: params[0] }] : []); };
  let sends = 0; const out = await GM.dispatchDue(q, { env: {}, transport: Transport.createTransport({}, { fetchImpl: async () => { sends++; } }) });
  assert.equal(sends, 0); assert.equal(out.needs_id, 1); assert.equal(out.awaiting_deposit_clearance, 1); assert.equal(out.draft_ready, 1);
  assert.ok(calls.some(x => /draft_preview_json/.test(x.sql)));
  due[0].invite_status = 'verified'; due[0].has_id = true;
  due[1].deposit_cleared = true;
  const advanced = await GM.dispatchDue(q, { env: {}, transport: Transport.createTransport({}) });
  assert.equal(advanced.draft_ready, 3); assert.equal(advanced.needs_id, 0); assert.equal(advanced.awaiting_deposit_clearance, 0);
  await assert.rejects(Transport.createTransport({ MESSAGE_DISPATCH_MODE: 'live' }).send({ to: 'x', body: 'x' }), /credentials are not configured/);
});

test('cron auth rejects missing and wrong secrets and accepts exact bearer secret', () => {
  assert.equal(Cron.authorised('', ''), false); assert.equal(Cron.authorised('Bearer wrong', 'right'), false); assert.equal(Cron.authorised('Bearer right', 'right'), true);
});

test('cron endpoint returns 401 without the secret and a safe summary with it', async () => {
  const oldDb = global.__TOJAYD_DB, oldSecret = process.env.CRON_SECRET;
  global.__TOJAYD_DB = async sql => String(sql).startsWith('SELECT m.') || String(sql).startsWith('SELECT b.*') ? [] : [];
  process.env.CRON_SECRET = 'phase-one-test-secret';
  const invoke = async authorization => { const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await Cron({ method: 'GET', url: '/api/cron-booking-flow/', headers: { authorization } }, res); return res; };
  try {
    const denied = await invoke('Bearer wrong'); assert.equal(denied.statusCode, 401);
    const ok = await invoke('Bearer phase-one-test-secret'); assert.equal(ok.statusCode, 200); assert.deepEqual(ok.body, { ok: true, mode: 'draft', messages: { draft_ready: 0, sent: 0, needs_id: 0, awaiting_deposit_clearance: 0, failed: 0 }, beds24: { retried: 0, synced: 0, failed: 0 } });
  } finally { global.__TOJAYD_DB = oldDb; if (oldSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = oldSecret; }
});

test('Phase 1 migration is additive and rollback drops only its own objects', () => {
  const root = path.join(__dirname, '..');
  const mig = fs.readFileSync(path.join(root, 'db/migrations/20261223_phase1_booking_automation.sql'), 'utf8');
  const rb = fs.readFileSync(path.join(root, 'db/rollbacks/20261223_phase1_booking_automation.rollback.sql'), 'utf8');
  assert.match(mig, /CREATE TABLE IF NOT EXISTS beds24_sync_log/); assert.match(mig, /UNIQUE \(booking_id, message_type\)/);
  assert.match(mig, /ADD COLUMN IF NOT EXISTS deposit_cleared boolean NOT NULL DEFAULT false/);
  for (const line of rb.split('\n').filter(x => /^\s*DROP/i.test(x))) assert.match(line, /IF EXISTS/);
});
