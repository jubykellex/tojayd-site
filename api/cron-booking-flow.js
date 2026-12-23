'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');
const M = require('./_lib/guest-messages');
const B = require('./_lib/beds24');

function authorised(header, secret) {
  if (!secret) return false;
  const got = Buffer.from(String(header || '')), want = Buffer.from('Bearer ' + secret);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
module.exports = S.handler(async (req, res, q) => {
  if (req.method !== 'GET' && req.method !== 'POST') return S.fail(res, 405, 'method');
  if (!authorised(req.headers.authorization, process.env.CRON_SECRET)) return S.fail(res, 401, 'cron_only');
  const mode = process.env.MESSAGE_DISPATCH_MODE === 'live' ? 'live' : 'draft';
  const messages = await M.dispatchDue(q);
  const beds24 = { retried: 0, synced: 0, failed: 0 };
  let pending = [];
  try { pending = await q("SELECT b.* FROM beds24_sync_log l JOIN bookings b ON b.id=l.booking_id WHERE l.sync_status='failed_retryable' ORDER BY l.updated_at LIMIT 25"); } catch (e) { if (!e || !['42P01','42703'].includes(e.code)) throw e; }
  for (const booking of pending) {
    beds24.retried++;
    const r = await B.syncBookingToBeds24(q, booking);
    if (r.status === 'synced') beds24.synced++;
    else if (r.status === 'failed_retryable' || r.status === 'rejected_unavailable') beds24.failed++;
  }
  return S.send(res, 200, { ok: true, mode, messages, beds24 });
});
module.exports.authorised = authorised;
