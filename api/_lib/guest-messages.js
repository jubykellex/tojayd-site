'use strict';

const { createTransport } = require('./message-transport');
const DAY = 86400000;
const first = booking => String(booking.guest_name || '').trim().split(/\s+/)[0] || 'there';
const date = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10);
function lagosAt(day, hour, minute) { return new Date(Date.parse(date(day) + 'T00:00:00Z') + (hour - 1) * 3600000 + minute * 60000); }
function plus(day, n) { return new Date(Date.parse(date(day) + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10); }
function messageSpecs(booking, invite, env = process.env) {
  const name = first(booking), url = env.CONCIERGE_GUIDE_URL || '<CONCIERGE_GUIDE_URL>';
  return [
    { message_type: 'checkin_day_before', scheduled_for: lagosAt(plus(booking.check_in, -1), 18, 0), requires_id_verified: true,
      body: `Good evening ${name}, we're looking forward to welcoming you to Sangotedo tomorrow.\n\nCheck-in is from 2:00 PM. Here are your arrival details:\n[Location pin / directions]\nJubril will message you your private entrance code directly before arrival.\n\nI've also attached our pocket guide to places to eat, visit and shop around Sangotedo: ${url}\n\nIf you need anything before you arrive, just message us here. Safe journey!\nTojayd Stays`, attachment_url: env.CONCIERGE_GUIDE_URL || null },
    { message_type: 'checkout_morning', scheduled_for: lagosAt(booking.check_out, 9, 30), requires_id_verified: false,
      body: `Good morning ${name}, I hope you slept well.\n\nJust a friendly reminder that check-out is at 11:00 AM today. Please leave the keys [where / with whom] when you go.\n\nThank you for staying with us, and safe travels!\nTojayd Stays` },
    { message_type: 'post_stay_review', scheduled_for: lagosAt(plus(booking.check_out, 1), 11, 0), requires_deposit_cleared: true,
      body: `Hi ${name}, thank you again for staying with us in Sangotedo. We hope you enjoyed your time.\n\nYour caution deposit has been cleared.\n\nIf you have a minute, we'd be really grateful for a short review of your stay. It helps other guests know what to expect. We'd love to welcome you back anytime.\n\nWarm regards,\nTojayd Stays` }
  ].map(x => Object.assign(x, { booking_id: booking.id, invite_id: invite && invite.id || null, recipient: booking.phone || '', channel: 'whatsapp', status: 'scheduled' }));
}
async function enqueueBookingMessages(q, booking, invite, env = process.env) {
  const specs = messageSpecs(booking, invite, env);
  for (const m of specs) await q(`INSERT INTO scheduled_guest_messages (booking_id, invite_id, message_type, recipient, channel, scheduled_for, body, attachment_url, requires_id_verified, requires_deposit_cleared, status)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'scheduled') ON CONFLICT (booking_id,message_type) DO NOTHING`,
  [m.booking_id,m.invite_id,m.message_type,m.recipient,m.channel,m.scheduled_for,m.body,m.attachment_url||null,!!m.requires_id_verified,!!m.requires_deposit_cleared]);
  return specs;
}
async function dispatchDue(q, opts = {}) {
  const env = opts.env || process.env, transport = opts.transport || createTransport(env, opts), mode = transport.mode;
  const rows = await q(`SELECT m.*, b.deposit_cleared AS booking_deposit_cleared, i.status AS invite_status,
    EXISTS (SELECT 1 FROM guest_files f WHERE f.invite_id=i.id AND f.kind IN ('photo_id','passport')) AS has_id,
    b.pay_ref AS booking_ref
    FROM scheduled_guest_messages m JOIN bookings b ON b.id=m.booking_id LEFT JOIN guest_invites i ON i.id=coalesce(m.invite_id,(SELECT i2.id FROM guest_invites i2 WHERE i2.booking_id=m.booking_id ORDER BY i2.id LIMIT 1))
    WHERE m.scheduled_for <= now() AND (m.status IN ('scheduled','needs_id','awaiting_deposit_clearance') OR (m.status='processing' AND m.updated_at < now()-interval '10 minutes')) ORDER BY m.scheduled_for LIMIT 100`);
  const out = { draft_ready: 0, sent: 0, needs_id: 0, awaiting_deposit_clearance: 0, failed: 0 };
  for (const m of rows) {
    const claimed = await q("UPDATE scheduled_guest_messages SET status='processing', updated_at=now() WHERE id=$1 AND (status IN ('scheduled','needs_id','awaiting_deposit_clearance') OR (status='processing' AND updated_at < now()-interval '10 minutes')) RETURNING id", [m.id]);
    if (!claimed.length) continue;
    if (m.requires_id_verified && !(m.invite_status === 'verified' && m.has_id)) { await q("UPDATE scheduled_guest_messages SET status='needs_id', updated_at=now() WHERE id=$1", [m.id]); out.needs_id++; continue; }
    if (m.requires_deposit_cleared && !(m.deposit_cleared || m.booking_deposit_cleared)) { await q("UPDATE scheduled_guest_messages SET status='awaiting_deposit_clearance', updated_at=now() WHERE id=$1", [m.id]); out.awaiting_deposit_clearance++; continue; }
    try {
      const result = await transport.send({ to: m.recipient, body: m.body, attachmentUrl: m.attachment_url, messageType: m.message_type, bookingRef: m.booking_ref });
      if (mode === 'draft') { await q("UPDATE scheduled_guest_messages SET status='draft_ready', draft_preview_json=$2::jsonb, updated_at=now() WHERE id=$1", [m.id, JSON.stringify(result.preview)]); out.draft_ready++; }
      else { await q("UPDATE scheduled_guest_messages SET status='sent', sent_at=now(), updated_at=now() WHERE id=$1", [m.id]); out.sent++; }
    } catch (e) { await q("UPDATE scheduled_guest_messages SET status='failed', last_error=$2, updated_at=now() WHERE id=$1", [m.id, 'Message transport failed.']); out.failed++; }
  }
  return out;
}
module.exports = { messageSpecs, lagosAt, enqueueBookingMessages, dispatchDue };
