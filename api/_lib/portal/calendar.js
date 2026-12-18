// Shared-inventory calendar: the house is one unit, so any booking or owner block locks all four stay sizes.
// Creating a block (or manual booking) takes pg_advisory_xact_lock(84797465) inside one transaction, then inserts only if
// no active booking or block overlaps the half-open range [check_in, check_out). Back-to-back stays (out on the day another checks in) are fine.
'use strict';
const A = require('./audit');
const { HttpError, bad, isDate, nightsBetween, ds, str, num } = require('./util');

const LOCK_KEY = 84797465;
const BLOCK_TYPES = ['owner_stay', 'maintenance', 'direct_hold', 'offline_booking'];
const BLOCK_LABELS = { owner_stay: 'Owner stay', maintenance: 'Maintenance or solar check', direct_hold: 'Direct hold', offline_booking: 'Private offline booking' };
// Bookings that hold dates: same rule as the public site, plus 'hold' for completeness.
const ACTIVE_BOOKING = `(b.status IN ('paid','confirmed','registered','hold') OR (b.status = 'pending_payment' AND b.hold_until > now()))`;

// SQL fragment: true when an active booking or block overlaps [$a, $b). Params are placeholders like '$1'.
const overlapExists = (a, b) => `EXISTS (
  SELECT 1 FROM public.bookings b WHERE ${ACTIVE_BOOKING} AND daterange(b.check_in, b.check_out, '[)') && daterange(${a}::date, ${b}::date, '[)')
  UNION ALL
  SELECT 1 FROM public.calendar_blocks cb WHERE cb.released_at IS NULL AND daterange(cb.check_in, cb.check_out, '[)') && daterange(${a}::date, ${b}::date, '[)'))`;

// Every active booking or block overlapping [checkIn, checkOut): one row each, kind 'booking' (with its status) or 'block'.
const overlapRows = (q, checkIn, checkOut) => q(`SELECT 'booking' AS kind, b.status AS status FROM public.bookings b WHERE ${ACTIVE_BOOKING} AND daterange(b.check_in, b.check_out, '[)') && daterange($1::date, $2::date, '[)')
    UNION ALL SELECT 'block', 'active' FROM public.calendar_blocks cb WHERE cb.released_at IS NULL AND daterange(cb.check_in, cb.check_out, '[)') && daterange($1::date, $2::date, '[)')`, [checkIn, checkOut]);

async function whoOverlaps(q, checkIn, checkOut) {
  const rows = await overlapRows(q, checkIn, checkOut);
  if (rows.some(r => r.kind === 'booking' && r.status === 'paid')) return 'overlap_with_paid_booking';
  if (rows.some(r => r.kind === 'booking')) return 'overlap_with_booking';
  return rows.length ? 'overlap_with_block' : null;
}

// Read-only availability for a quote: { available, conflicts, summary } where summary lists paid_booking, booking (held or other) and block.
async function availability(q, checkIn, checkOut) {
  const rows = await overlapRows(q, checkIn, checkOut);
  const summary = [...new Set(rows.map(r => (r.kind === 'block' ? 'block' : r.status === 'paid' ? 'paid_booking' : 'booking')))];
  return { available: rows.length === 0, conflicts: rows.length, summary };
}

function validRange(checkIn, checkOut) {
  if (!isDate(checkIn) || !isDate(checkOut)) throw bad('bad_dates');
  if (nightsBetween(checkIn, checkOut) < 1) throw bad('bad_dates');
  if (nightsBetween(checkIn, checkOut) > 400) throw bad('too_long');
}

async function createBlock(q, actor, input) {
  const checkIn = str(input.checkIn, 10), checkOut = str(input.checkOut, 10), type = str(input.blockType, 20) || 'owner_stay';
  validRange(checkIn, checkOut);
  if (!BLOCK_TYPES.includes(type)) throw bad('bad_block_type');
  const notes = str(input.notes, 300) || null;
  const nights = nightsBetween(checkIn, checkOut);
  const aud = A.cteInsert({ actor, action: 'calendar_block_create', entityType: 'calendar_block', reasonCode: 'create', metadata: { nights } }, 5, 'ins', 'ins.id::text');
  const [, ins] = await q.tx([
    [`SELECT pg_advisory_xact_lock(${LOCK_KEY})`, []],
    [`WITH ins AS (INSERT INTO public.calendar_blocks (check_in, check_out, block_type, notes)
        SELECT $1::date, $2::date, $3::text, $4::text WHERE NOT ${overlapExists('$1', '$2')} RETURNING id, check_in, check_out, block_type, notes),
      aud AS (${aud.text})
      SELECT id, check_in, check_out, block_type, notes FROM ins`, [checkIn, checkOut, type, notes, ...aud.params]],
  ]);
  if (!ins.length) throw new HttpError(409, (await whoOverlaps(q, checkIn, checkOut)) || 'overlap');
  return mapBlock(ins[0]);
}

async function releaseBlock(q, actor, id) {
  if (!Number.isInteger(id) || id <= 0) throw bad('bad_id');
  const aud = A.cteInsert({ actor, action: 'calendar_block_release', entityType: 'calendar_block', reasonCode: 'release' }, 2, 'upd', 'upd.id::text');
  const rows = await q(`WITH upd AS (UPDATE public.calendar_blocks SET released_at = now() WHERE id = $1 AND released_at IS NULL RETURNING id),
    aud AS (${aud.text}) SELECT id FROM upd`, [id, ...aud.params]);
  if (!rows.length) throw new HttpError(404, 'not_found');
  return { id };
}

const mapBlock = r => ({ id: num(r.id), checkIn: ds(r.check_in), checkOut: ds(r.check_out), blockType: r.block_type, label: BLOCK_LABELS[r.block_type] || r.block_type, notes: r.notes || '' });

// Everything that holds dates between two days: website/manual bookings, owner blocks and (read-only) platform iCal nights.
async function feed(q, from, to, otaNights) {
  if (!isDate(from) || !isDate(to) || nightsBetween(from, to) < 1 || nightsBetween(from, to) > 400) throw bad('bad_dates');
  const bookings = await q(`SELECT b.id, b.channel, b.stay_option, b.guest_name, b.check_in, b.check_out, b.status, b.amount, b.hold_until FROM public.bookings b
    WHERE ${ACTIVE_BOOKING} AND b.check_out > $1::date AND b.check_in < $2::date ORDER BY b.check_in`, [from, to]);
  const blocks = await q(`SELECT * FROM public.calendar_blocks cb WHERE cb.released_at IS NULL AND cb.check_out > $1::date AND cb.check_in < $2::date ORDER BY cb.check_in`, [from, to]);
  return {
    from, to,
    bookings: bookings.map(r => ({ id: num(r.id), kind: r.status === 'pending_payment' ? 'hold' : 'direct', status: r.status, stay: r.stay_option, guest: r.guest_name || '', checkIn: ds(r.check_in), checkOut: ds(r.check_out), amountNgn: num(r.amount), holdUntil: r.hold_until || null })),
    blocks: blocks.map(mapBlock),
    ota: [...(otaNights || [])].filter(n => n >= from && n < to).sort(),
  };
}

module.exports = { createBlock, releaseBlock, feed, whoOverlaps, availability, overlapExists, validRange, LOCK_KEY, BLOCK_TYPES, ACTIVE_BOOKING };
