'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const S = require('./helpers/seed');
const PR = require('../api/_lib/portal/pricing');
const CM = require('../api/_lib/portal/commission');
const admin = require('../api/admin');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.3.0.1' }); });

const calc = async body => (await c.post({ action: 'quote_calc', ...body })).json.evaluation;
const base = { stay: 'entire', checkIn: '2027-02-02', checkOut: '2027-02-05', guests: 4 };   // Tue to Fri: 3 standard nights

test('standard rate card: 3 weekday nights of the entire home is exactly 3 x 175,000 plus the 100,000 deposit', async () => {
  const e = await calc(base);
  assert.equal(e.nights, 3); assert.equal(e.listRoomTotalNgn, 525000); assert.equal(e.agreedRoomTotalNgn, 525000);
  assert.equal(e.depositNgn, 100000); assert.equal(e.floorBreach, false); assert.equal(e.canSave, true);
});

test('weekend nights use the public pricing module: Fri and Sat are +10%', async () => {
  const e = await calc({ ...base, checkIn: '2027-02-05', checkOut: '2027-02-07' });   // Fri, Sat
  assert.equal(e.listRoomTotalNgn, 385000);
});

test('one night is rejected by default', async () => {
  const e = await calc({ ...base, checkOut: '2027-02-03' });
  assert.equal(e.canSave, false); assert.ok(e.blocking.includes('min_nights')); assert.equal(e.needsMinNightsReason, true);
  const r = await c.post({ action: 'manual_booking_create', ...base, checkOut: '2027-02-03', guestName: 'One Night' });
  assert.equal(r.status, 422); assert.equal(r.json.error, 'min_nights');
});

test('a one-night stay is allowed only with a written reason, and is priced as one night', async () => {
  const e = await calc({ ...base, checkOut: '2027-02-03', minNightsOverrideReason: 'Owner friend, one-off' });
  assert.equal(e.canSave, true); assert.equal(e.nights, 1); assert.equal(e.minNightsOverridden, true); assert.equal(e.listRoomTotalNgn, 175000);
  const blank = await calc({ ...base, checkOut: '2027-02-03', minNightsOverrideReason: '   ' });
  assert.equal(blank.canSave, false);
});

test('net floor: exactly 105,000 a night passes, one naira less is a breach that needs a reason', () => {
  const at = PR.evaluate({ ...base, customRoomTotalNgn: 315000, commissionRateBps: 0 });
  assert.equal(at.floorBreach, false); assert.equal(at.canSave, true);
  const under = PR.evaluate({ ...base, customRoomTotalNgn: 314999, commissionRateBps: 0 });
  assert.equal(under.floorBreach, true); assert.equal(under.needsFloorReason, true); assert.equal(under.canSave, false);
  assert.deepEqual(under.blocking, ['floor_reason_required']);
  const ok = PR.evaluate({ ...base, customRoomTotalNgn: 314999, commissionRateBps: 0, floorOverrideReason: 'Partner monthly deal' });
  assert.equal(ok.floorBreach, true); assert.equal(ok.canSave, true);
});

test('net floor uses (agreed room total - agent commission) / nights, not the headline price', () => {
  const at = PR.evaluate({ ...base, customRoomTotalNgn: 350000, commissionRateBps: 1000 });   // 350,000 - 35,000 = 315,000 = 105,000 x 3
  assert.equal(at.commissionNgn, 35000); assert.equal(at.effectiveNetNightlyNgn, 105000); assert.equal(at.floorBreach, false);
  const under = PR.evaluate({ ...base, customRoomTotalNgn: 349000, commissionRateBps: 1000 }); // 349,000 - 34,900 = 314,100 < 315,000
  assert.equal(under.floorBreach, true);
});

test('the floor only guards the entire home; the deposit is never part of the room total or the commission', () => {
  const master = PR.evaluate({ stay: 'master', checkIn: '2027-02-02', checkOut: '2027-02-05', guests: 2, commissionRateBps: 1000 });
  assert.equal(master.floorBreach, false);
  const e = PR.evaluate({ ...base, commissionRateBps: 1000 });
  assert.equal(e.commissionNgn, 52500);                       // 10% of 525,000, not of 625,000
  assert.equal(e.depositNgn, 100000);
});

test('API: below-floor custom price is refused without a reason and saved with one', async () => {
  const body = { action: 'manual_booking_create', ...base, guestName: 'Floor Test', customRoomTotalNgn: 300000 };
  const no = await c.post(body);
  assert.equal(no.status, 422); assert.equal(no.json.error, 'floor_reason_required'); assert.equal(no.json.evaluation.floorBreach, true);
  const yes = await c.post({ ...body, floorOverrideReason: 'Agreed monthly partner rate' });
  assert.equal(yes.status, 201);
  const t = (await q(`SELECT floor_breach, floor_override_reason, net_nightly_ngn FROM crm.booking_terms WHERE booking_id = $1`, [yes.json.booking.id]))[0];
  assert.equal(t.floor_breach, true); assert.equal(t.floor_override_reason, 'Agreed monthly partner rate'); assert.equal(t.net_nightly_ngn, 100000);
  const a = (await q(`SELECT reason_code, metadata FROM crm.audit_log WHERE action = 'manual_booking_create' AND entity_id = $1`, [String(yes.json.booking.id)]))[0];
  assert.equal(a.reason_code, 'floor_override'); assert.equal(a.metadata.below_floor, true);
});

// ---- commission ----
test('commission is 10% for a new agent guest and 5% for a repeat guest, on the room total only', () => {
  assert.equal(CM.rateBps(true, false), 1000); assert.equal(CM.rateBps(true, true), 500); assert.equal(CM.rateBps(false, false), 0);
});

test('repeat-guest window: 364 days paid is 5%, 365 is 5%, 366 is 10%', () => {
  const paid = (days) => [{ checkIn: S.addDays('2027-06-01', -days), status: 'paid' }];
  assert.equal(CM.isRepeatGuest(paid(364), '2027-06-01'), true);
  assert.equal(CM.isRepeatGuest(paid(365), '2027-06-01'), true);
  assert.equal(CM.isRepeatGuest(paid(366), '2027-06-01'), false);
  assert.equal(CM.isRepeatGuest(paid(0), '2027-06-01'), false);
  for (const status of ['cancelled', 'refunded', 'released', 'pending_payment', 'payment_link']) assert.equal(CM.isRepeatGuest([{ checkIn: S.addDays('2027-06-01', -100), status }], '2027-06-01'), false, status);
});

test('repeat-guest rate end to end: matched on phone or email, same agent only, paid stays only', async () => {
  const prior = '2026-02-01', phone = '+2348000000001';
  const idPaid = await S.booking(q, { checkIn: prior, checkOut: S.addDays(prior, 3), status: 'paid' });
  await S.terms(q, idPaid, { agent: 'agent-one', phone });
  const rate = async (days, extra = {}) => (await calc({ ...base, checkIn: S.addDays(prior, days), checkOut: S.addDays(prior, days + 3), agentCode: 'agent-one', guestPhone: '0800 000 0001', ...extra })).commissionRateBps;
  assert.equal(await rate(364), 500);
  assert.equal(await rate(366), 1000);
  assert.equal(await rate(364, { agentCode: 'agent-two' }), 1000, 'a different agent does not get the repeat rate');
  assert.equal(await rate(364, { guestPhone: '08000000099' }), 1000, 'a different guest does not');
  const byEmail = await S.booking(q, { checkIn: '2026-03-01', checkOut: '2026-03-04', status: 'paid' });
  await S.terms(q, byEmail, { agent: 'agent-three', email: 'repeat.guest@example.invalid' });
  assert.equal((await calc({ ...base, checkIn: '2027-02-20', checkOut: '2027-02-23', agentCode: 'agent-three', guestEmail: 'Repeat.Guest@Example.invalid' })).commissionRateBps, 500);
  for (const status of ['cancelled', 'refunded']) {
    const id = await S.booking(q, { checkIn: '2026-05-01', checkOut: '2026-05-04', status });
    await S.terms(q, id, { agent: 'agent-' + status, phone: '+2348000000002' });
    const e = await calc({ ...base, checkIn: '2026-12-01', checkOut: '2026-12-04', agentCode: 'agent-' + status, guestPhone: '08000000002' });
    assert.equal(e.commissionRateBps, 1000, status);
  }
});

test('no agent means no commission', async () => { assert.equal((await calc(base)).commissionNgn, 0); });

// Availability on the quote: same half-open [check_in, check_out) rule as the calendar, against active bookings and active blocks.
const S2 = require('./helpers/seed');
const avail = async (a, b) => (await c.post({ action: 'quote_calc', stay: 'entire', checkIn: a, checkOut: b, guests: 2 })).json.availability;

test('quote_calc reports available: true on open dates', async () => {
  const a = await avail('2028-05-10', '2028-05-13');
  assert.equal(a.available, true); assert.equal(a.conflicts, 0); assert.deepEqual(a.summary, []);
});

test('quote_calc reports available: false when an active booking or block overlaps, and true for back-to-back stays', async () => {
  await S2.booking(q, { checkIn: '2028-06-10', checkOut: '2028-06-14', status: 'paid' });
  await S2.booking(q, { checkIn: '2028-07-10', checkOut: '2028-07-12', status: 'pending_payment', holdUntil: new Date(Date.now() + 36e5).toISOString() });
  await S2.booking(q, { checkIn: '2028-08-10', checkOut: '2028-08-12', status: 'pending_payment', holdUntil: new Date(Date.now() - 36e5).toISOString() });   // lapsed hold: does not count
  assert.equal((await c.post({ action: 'calendar_block_create', checkIn: '2028-09-10', checkOut: '2028-09-12', blockType: 'owner_stay' })).status, 201);
  const paid = await avail('2028-06-12', '2028-06-16');
  assert.equal(paid.available, false); assert.equal(paid.conflicts, 1); assert.deepEqual(paid.summary, ['paid_booking']);
  assert.equal((await avail('2028-07-11', '2028-07-13')).available, false);
  assert.deepEqual((await avail('2028-09-09', '2028-09-11')).summary, ['block']);
  assert.equal((await avail('2028-06-14', '2028-06-16')).available, true, 'out on the day another checks in is fine');
  assert.equal((await avail('2028-06-08', '2028-06-10')).available, true);
  assert.equal((await avail('2028-08-10', '2028-08-12')).available, true, 'a lapsed hold does not block');
});
