'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const H = require('./helpers/app');
const S = require('./helpers/seed');
const admin = require('../api/admin');
const availability = require('../api/availability');
const ics = require('../api/_lib/booking');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.5.0.1' }); });

const block = (a, b, extra = {}) => c.post({ action: 'calendar_block_create', checkIn: a, checkOut: b, blockType: 'owner_stay', ...extra });
const manual = (a, b, extra = {}) => c.post({ action: 'manual_booking_create', stay: 'entire', checkIn: a, checkOut: b, guests: 2, guestName: 'Calendar Test', ...extra });

test('the overlap check is one transaction with the advisory lock and half-open ranges', () => {
  const src = fs.readFileSync(require.resolve('../api/_lib/portal/calendar.js'), 'utf8') + fs.readFileSync(require.resolve('../api/_lib/portal/paystack-link.js'), 'utf8');
  assert.match(src, /LOCK_KEY = 84797465/);
  assert.match(src, /pg_advisory_xact_lock\(\$\{(CAL\.)?LOCK_KEY\}\)/);
  assert.match(src, /daterange\(.*'\[\)'\)/);
  assert.match(src, /q\.tx\(/);
});

test('an owner block is created, then back-to-back blocks are fine but overlapping ones are 409', async () => {
  assert.equal((await block('2027-03-10', '2027-03-13')).status, 201);
  const overlap = await block('2027-03-12', '2027-03-15');
  assert.equal(overlap.status, 409); assert.equal(overlap.json.error, 'overlap_with_block');
  assert.equal((await block('2027-03-13', '2027-03-15')).status, 201, 'check-in on the day another block ends is allowed');
  assert.equal((await block('2027-03-09', '2027-03-10')).status, 201, 'ends on the day the first block starts');
  assert.equal((await block('2027-03-11', '2027-03-12')).status, 409, 'inside an existing block');
  assert.equal((await block('2027-03-01', '2027-03-31')).status, 409, 'wrapping existing blocks');
});

test('a block over a paid booking is 409 overlap_with_paid_booking and never touches the booking', async () => {
  const id = await S.booking(q, { checkIn: '2027-04-01', checkOut: '2027-04-05', status: 'paid' });
  for (const [a, b] of [['2027-04-02', '2027-04-03'], ['2027-03-30', '2027-04-02'], ['2027-04-04', '2027-04-08'], ['2027-04-01', '2027-04-05']]) {
    const r = await block(a, b);
    assert.equal(r.status, 409, a); assert.equal(r.json.error, 'overlap_with_paid_booking');
  }
  assert.equal((await block('2027-04-05', '2027-04-07')).status, 201, 'starts the day the paid guest leaves');
  const row = (await q(`SELECT status, check_in, check_out FROM bookings WHERE id = $1`, [id]))[0];
  assert.equal(row.status, 'paid'); assert.equal(row.check_in.toISOString().slice(0, 10), '2027-04-01');
});

test('confirmed, registered and live pending_payment holds block; an expired hold does not', async () => {
  await S.booking(q, { checkIn: '2027-05-01', checkOut: '2027-05-03', status: 'confirmed' });
  await S.booking(q, { checkIn: '2027-05-10', checkOut: '2027-05-12', status: 'registered' });
  await S.booking(q, { checkIn: '2027-05-20', checkOut: '2027-05-22', status: 'pending_payment', holdUntil: new Date(Date.now() + 36e5) });
  await S.booking(q, { checkIn: '2027-05-25', checkOut: '2027-05-27', status: 'pending_payment', holdUntil: new Date(Date.now() - 36e5) });
  for (const d of ['2027-05-01', '2027-05-10', '2027-05-20']) assert.equal((await block(d, S.addDays(d, 1))).status, 409, d);
  assert.equal((await block('2027-05-25', '2027-05-26')).status, 201, 'expired hold no longer holds dates');
  await S.booking(q, { checkIn: '2027-05-30', checkOut: '2027-06-02', status: 'cancelled' });
  assert.equal((await block('2027-05-30', '2027-06-01')).status, 201, 'cancelled bookings never block');
});

test('a manual booking over a block, over a paid stay, or over another manual hold is 409', async () => {
  assert.equal((await block('2027-08-10', '2027-08-14')).status, 201);
  const onBlock = await manual('2027-08-12', '2027-08-15');
  assert.equal(onBlock.status, 409); assert.equal(onBlock.json.error, 'overlap_with_block');
  await S.booking(q, { checkIn: '2027-09-10', checkOut: '2027-09-14', status: 'paid' });
  assert.equal((await manual('2027-09-12', '2027-09-15')).json.error, 'overlap_with_paid_booking');
  const first = await manual('2027-10-10', '2027-10-13');
  assert.equal(first.status, 201);
  const second = await manual('2027-10-11', '2027-10-14');
  assert.equal(second.status, 409); assert.equal(second.json.error, 'overlap_with_booking');
  assert.equal((await manual('2027-10-13', '2027-10-16')).status, 201, 'back to back is fine');
  assert.equal((await q(`SELECT count(*)::int AS n FROM bookings WHERE check_in = '2027-10-11'`))[0].n, 0, 'nothing was written for the rejected booking');
});

test('two simultaneous requests for the same dates: exactly one wins', async () => {
  const results = await Promise.all([block('2028-01-10', '2028-01-13'), block('2028-01-11', '2028-01-14'), manual('2028-01-12', '2028-01-15')]);
  const codes = results.map(r => r.status).sort();
  assert.deepEqual(codes, [201, 409, 409]);
});

test('releasing a block frees the dates again; releasing twice is 404', async () => {
  const b = (await block('2028-02-10', '2028-02-13')).json.block;
  assert.equal((await block('2028-02-11', '2028-02-12')).status, 409);
  assert.equal((await c.post({ action: 'calendar_block_release', id: b.id })).status, 200);
  assert.equal((await block('2028-02-11', '2028-02-12')).status, 201);
  assert.equal((await c.post({ action: 'calendar_block_release', id: b.id })).status, 404);
});

test('bad input is rejected: reversed dates, unknown block type, missing id', async () => {
  assert.equal((await block('2027-03-20', '2027-03-20')).status, 400);
  assert.equal((await block('2027-03-22', '2027-03-20')).status, 400);
  assert.equal((await block('not-a-date', '2027-03-20')).status, 400);
  assert.equal((await block('2029-03-20', '2029-03-22', { blockType: 'party' })).status, 400);
  assert.equal((await c.post({ action: 'calendar_block_release' })).status, 400);
});

test('public availability and the outbound calendar include active blocks for all stay sizes, and drop released ones', async () => {
  const a = S.todayPlus(40), b = S.todayPlus(43);
  const made = (await block(a, b)).json.block;
  const get = async () => (await H.call(availability, { url: '/api/availability/' })).json.blocked;
  const blocked = await get();
  for (const n of [a, S.addDays(a, 1), S.addDays(a, 2)]) assert.ok(blocked.includes(n), n);
  assert.ok(!blocked.includes(b), 'check-out day stays free');
  assert.match(await ics.ics(q), new RegExp('DTSTART;VALUE=DATE:' + a.replace(/-/g, '')));
  await c.post({ action: 'calendar_block_release', id: made.id });
  assert.ok(!(await get()).includes(a));
});

test('public availability keeps working on a database that has no portal tables yet', async () => {
  const bare = await H.setup({ migrate: false });
  const r = await H.call(availability, { url: '/api/availability/' });
  assert.equal(r.status, 200); assert.ok(Array.isArray(r.json.blocked));
  assert.equal(typeof (await ics.ics(bare)), 'string');
});

test('calendar feed lists bookings, holds and blocks in range', async () => {
  q = await H.setup(); c = await H.login(admin, { ip: '10.5.0.2' });
  await S.booking(q, { checkIn: '2027-11-02', checkOut: '2027-11-05', status: 'paid', name: 'Feed Guest' });
  await block('2027-11-10', '2027-11-12', { notes: 'Solar check' });
  const r = await c.get('?action=calendar_feed&from=2027-11-01&to=2027-12-01');
  assert.equal(r.status, 200);
  assert.equal(r.json.bookings.length, 1); assert.equal(r.json.bookings[0].checkIn, '2027-11-02'); assert.equal(r.json.blocks.length, 1);
  assert.equal(r.json.blocks[0].notes, 'Solar check');
});
