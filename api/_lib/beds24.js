'use strict';

const API = 'https://api.beds24.com/v2';
const DEFAULT_ROOMS = { entire: 766897, three: 766906, two: 766907, master: 766908 };
const date = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10);
const text = v => typeof v === 'string' ? v.trim() : '';
function roomMap(env = process.env) {
  try { const parsed = JSON.parse(env.BEDS24_ROOM_IDS || '{}'); return Object.assign({}, DEFAULT_ROOMS, parsed); }
  catch (_) { return Object.assign({}, DEFAULT_ROOMS); }
}
function buildPayload(booking, env = process.env) {
  const name = text(booking.guest_name), names = name.split(/\s+/).filter(Boolean);
  const roomCandidate = Number(roomMap(env)[booking.stay_option] || env.BEDS24_ROOM_ID || 0);
  const roomId = Number.isSafeInteger(roomCandidate) && roomCandidate > 0 ? roomCandidate : null;
  return { status: 'confirmed', propertyId: Number(env.BEDS24_PROPERTY_ID) || 372497, roomId,
    arrival: date(booking.check_in), departure: date(booking.check_out), firstName: names[0] || '', lastName: names.slice(1).join(' '),
    guestName: name, email: text(booking.email), mobile: text(booking.phone), price: Number(booking.amount) || 0,
    apiReference: booking.pay_ref, custom1: booking.pay_ref,
    actions: { checkAvailability: true, assignBooking: true, allowWebhooks: true } };
}
async function save(q, booking, payload, mode, status, id, err) {
  try {
    await q(`INSERT INTO beds24_sync_log (pay_ref, booking_id, sync_mode, sync_status, payload_json, beds24_booking_id, last_error, synced_at, updated_at)
      VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,CASE WHEN $4='synced' THEN now() ELSE NULL END,now())
      ON CONFLICT (pay_ref) DO UPDATE SET sync_mode=EXCLUDED.sync_mode, sync_status=EXCLUDED.sync_status, payload_json=EXCLUDED.payload_json,
        beds24_booking_id=coalesce(EXCLUDED.beds24_booking_id,beds24_sync_log.beds24_booking_id), last_error=EXCLUDED.last_error,
        synced_at=CASE WHEN EXCLUDED.sync_status='synced' THEN now() ELSE beds24_sync_log.synced_at END, updated_at=now()`,
    [booking.pay_ref, booking.id, mode, status, JSON.stringify(payload), id || null, err || null]);
    await q(`UPDATE bookings SET beds24_booking_id=coalesce($2,beds24_booking_id), beds24_synced_at=CASE WHEN $3='synced' THEN now() ELSE beds24_synced_at END, beds24_sync_state=$3 WHERE id=$1`, [booking.id, id || null, status]);
  } catch (e) { if (!e || !['42P01','42703'].includes(e.code)) throw e; }
}
async function ownerAlert(alertFn, booking, status, message) {
  try { await alertFn({ bookingRef: booking.pay_ref, status, message }); } catch (_) {}
}
async function syncBookingToBeds24(q, booking, opts = {}) {
  const env = opts.env || process.env, fetchImpl = opts.fetchImpl || global.fetch;
  const alertFn = opts.alertFn || (async info => {
    const N = require('./notify');
    if (!N.on()) return false;
    return N.send(N.OWNER_TO(), 'Beds24 booking sync needs attention', { label: 'Beds24 sync', heading: 'A paid booking needs a calendar check', lines: [info.message, 'Booking reference: ' + info.bookingRef], sign: false });
  });
  const mode = env.BEDS24_SYNC_MODE === 'live' ? 'live' : 'dry_run', payload = buildPayload(booking, env);
  if (mode === 'dry_run') { await save(q, booking, payload, mode, 'dry_run'); return { status: 'dry_run', payload }; }
  if (!payload.roomId || (!env.BEDS24_API_TOKEN && !env.BEDS24_REFRESH_TOKEN)) {
    const why = 'Beds24 credentials or room configuration are missing.';
    await save(q, booking, payload, mode, 'failed_retryable', null, why); await ownerAlert(alertFn, booking, 'failed_retryable', why);
    return { status: 'failed_retryable', error: why };
  }
  let token = env.BEDS24_API_TOKEN;
  try {
    if (!token) {
      const auth = await fetchImpl(API + '/authentication/token', { method: 'GET', headers: { refreshToken: env.BEDS24_REFRESH_TOKEN }, signal: AbortSignal.timeout(4000) });
      const aj = await auth.json().catch(() => ({})); token = aj.token || aj.accessToken;
      if (!auth.ok || !token) throw Object.assign(new Error('Beds24 authentication failed.'), { retryable: true });
    }
    const headers = { 'Content-Type': 'application/json', 'token': token };
    const existing = await fetchImpl(API + '/bookings?custom1=' + encodeURIComponent(booking.pay_ref), { headers, signal: AbortSignal.timeout(4000) });
    const ej = await existing.json().catch(() => ({}));
    if (!existing.ok) throw Object.assign(new Error(existing.status >= 500 ? 'Beds24 lookup returned a server error.' : 'Beds24 lookup failed.'), { retryable: existing.status >= 500 });
    const rows = Array.isArray(ej) ? ej : (ej.data || ej.bookings || []);
    if (rows.length) { const id = rows[0].id || rows[0].bookingId; await save(q, booking, payload, mode, 'synced', id); return { status: 'synced', id }; }
    const posted = await fetchImpl(API + '/bookings', { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(4000) });
    const pj = await posted.json().catch(() => ({}));
    const result = Array.isArray(pj) ? pj[0] : ((pj.data && Array.isArray(pj.data) ? pj.data[0] : pj.data) || pj);
    if (!posted.ok || result.success === false || pj.success === false) {
      const unavailable = posted.status === 409 || /availability|unavailable|not available/i.test(JSON.stringify(result));
      const status = unavailable ? 'rejected_unavailable' : 'failed_retryable';
      const why = unavailable ? 'Beds24 rejected the booking because availability is not clear.' : (posted.status >= 500 ? 'Beds24 returned a server error.' : 'Beds24 did not accept the booking.');
      await save(q, booking, payload, mode, status, null, why); await ownerAlert(alertFn, booking, status, why); return { status, error: why };
    }
    const rec = result || {}, id = rec.id || rec.bookingId || (rec.booking && rec.booking.id) || pj.id;
    await save(q, booking, payload, mode, 'synced', id); return { status: 'synced', id };
  } catch (e) {
    const why = e && e.name === 'TimeoutError' ? 'Beds24 request timed out.' : (e && e.message || 'Beds24 request failed.');
    await save(q, booking, payload, mode, 'failed_retryable', null, why); await ownerAlert(alertFn, booking, 'failed_retryable', why);
    return { status: 'failed_retryable', error: why };
  }
}
module.exports = { DEFAULT_ROOMS, roomMap, buildPayload, syncBookingToBeds24 };
