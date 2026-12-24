// Admin operations: leads, pipeline, owner date blocks, custom prices, commissions, follow-up drafts.
// Draft-only messaging. Never sends WhatsApp or email from this module.
'use strict';
const P = require('../../pricing.js');
const S = require('./server');
const B = require('./booking');

const STAGES = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'won', 'lost', 'do_not_contact'];
const FLOOR = 105000;
const MIN_NIGHTS = 2;
const missing = e => e && (e.code === '42P01' || e.code === '42703');

function actor(req) {
  const u = req.portalUser || {};
  return S.str(u.name || u.email || 'admin', 80) || 'admin';
}

function nightsBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}

function followupBody(lead, day) {
  const name = String(lead.full_name || '').split(/\s+/)[0] || 'there';
  if (day === 3) {
    return 'Hello ' + name + ', this is Tojayd Stays following up on your enquiry. If your dates are still open, reply here and we will confirm availability. Nothing is booked until we confirm in writing.';
  }
  return 'Hello ' + name + ', checking in once more from Tojayd Stays. If you still need a stay in Sangotedo, send your dates and we will reply. If you have already booked elsewhere, no need to answer.';
}

async function ready(q) {
  try { await q('SELECT 1 FROM crm_leads LIMIT 1'); return true; }
  catch (e) { if (missing(e)) return false; throw e; }
}

async function listLeads(q) {
  const rows = await q(`SELECT id, full_name, phone, email, organisation, stay_option, check_in::text AS check_in, check_out::text AS check_out,
    guests, channel, agent_code, stage, notes, source, next_follow_up_on::text AS next_follow_up_on, created_at, updated_at
    FROM crm_leads ORDER BY updated_at DESC LIMIT 300`);
  return rows;
}

async function addLead(q, b, who) {
  const name = S.str(b.fullName || b.full_name, 120);
  if (name.length < 2) return { status: 400, error: 'missing_name' };
  const stage = STAGES.includes(b.stage) ? b.stage : 'new';
  const checkIn = S.isDate(b.checkIn) ? b.checkIn : null, checkOut = S.isDate(b.checkOut) ? b.checkOut : null;
  const rows = await q(`INSERT INTO crm_leads (full_name, phone, email, organisation, stay_option, check_in, check_out, guests, channel, agent_code, stage, notes, source, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [name, S.str(b.phone, 40) || null, S.str(b.email, 160).toLowerCase() || null, S.str(b.organisation, 120) || null,
      P.STAYS[b.stay] ? b.stay : null, checkIn, checkOut, parseInt(b.guests, 10) || null,
      S.str(b.channel, 30) || 'direct', S.str(b.agent, 30) || null, stage, S.str(b.notes, 1000) || null,
      S.str(b.source, 30) || 'admin', who]);
  const id = rows[0].id;
  await q(`INSERT INTO crm_lead_events (lead_id, from_stage, to_stage, actor) VALUES ($1, NULL, $2, $3)`, [id, stage, who]);
  await ensureFollowups(q, { id, full_name: name });
  return { status: 200, body: { id } };
}

async function moveLead(q, id, stage, who) {
  if (!STAGES.includes(stage)) return { status: 400, error: 'bad_stage' };
  const cur = (await q('SELECT id, stage FROM crm_leads WHERE id = $1', [id]))[0];
  if (!cur) return { status: 404, error: 'not_found' };
  if (cur.stage === stage) return { status: 200, body: { ok: true, stage } };
  await q(`UPDATE crm_leads SET stage = $2, updated_at = now() WHERE id = $1`, [id, stage]);
  await q(`INSERT INTO crm_lead_events (lead_id, from_stage, to_stage, actor) VALUES ($1, $2, $3, $4)`, [id, cur.stage, stage, who]);
  return { status: 200, body: { ok: true, stage } };
}

async function leadDetail(q, id) {
  const lead = (await q(`SELECT id, full_name, phone, email, organisation, stay_option, check_in::text AS check_in, check_out::text AS check_out,
    guests, channel, agent_code, stage, notes, source, next_follow_up_on::text AS next_follow_up_on, created_at, updated_at FROM crm_leads WHERE id = $1`, [id]))[0];
  if (!lead) return null;
  const events = await q(`SELECT from_stage, to_stage, actor, created_at FROM crm_lead_events WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 50`, [id]);
  const drafts = await q(`SELECT id, day_offset, body, status, created_at FROM crm_followup_drafts WHERE lead_id = $1 ORDER BY day_offset`, [id]);
  return { lead, events, drafts };
}

async function ensureFollowups(q, lead) {
  for (const day of [3, 7]) {
    await q(`INSERT INTO crm_followup_drafts (lead_id, day_offset, body, status) VALUES ($1, $2, $3, 'draft')
      ON CONFLICT (lead_id, day_offset) DO NOTHING`, [lead.id, day, followupBody(lead, day)]);
  }
}

async function listBlocks(q) {
  return q(`SELECT id, check_in::text AS check_in, check_out::text AS check_out, block_type, notes, created_by, created_at
    FROM calendar_blocks WHERE released_at IS NULL AND check_out >= current_date - 1 ORDER BY check_in`);
}

async function addBlock(q, b, who) {
  const checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10);
  if (!S.isDate(checkIn) || !S.isDate(checkOut) || checkOut <= checkIn) return { status: 400, error: 'bad_dates' };
  const type = ['owner_stay', 'maintenance', 'direct_hold', 'offline_booking'].includes(b.blockType) ? b.blockType : 'owner_stay';
  const clash = await q(`SELECT 1 FROM bookings WHERE ${B.BLOCKING} AND check_in < $2 AND check_out > $1 LIMIT 1`, [checkIn, checkOut]);
  if (clash.length) return { status: 409, error: 'taken' };
  const other = await q(`SELECT 1 FROM calendar_blocks WHERE released_at IS NULL AND check_in < $2 AND check_out > $1 LIMIT 1`, [checkIn, checkOut]);
  if (other.length) return { status: 409, error: 'taken' };
  const rows = await q(`INSERT INTO calendar_blocks (check_in, check_out, block_type, notes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [checkIn, checkOut, type, S.str(b.notes, 300) || null, who]);
  return { status: 200, body: { id: rows[0].id } };
}

async function releaseBlock(q, id) {
  const rows = await q(`UPDATE calendar_blocks SET released_at = now() WHERE id = $1 AND released_at IS NULL RETURNING id`, [id]);
  if (!rows[0]) return { status: 404, error: 'not_found' };
  return { status: 200, body: { ok: true } };
}

function quoteCustom(b) {
  const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10);
  if (!P.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut) || checkOut <= checkIn) return { ok: false, error: 'missing_stay' };
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < MIN_NIGHTS) return { ok: false, error: 'min_nights', nights, minNights: MIN_NIGHTS };
  const std = P.quote(stay, checkIn, checkOut, parseInt(b.guests, 10) || 1);
  if (!std.ok) return { ok: false, error: 'bad_quote', message: std.error };
  const custom = b.amountNgn != null && b.amountNgn !== '' ? Math.round(Number(b.amountNgn)) : null;
  if (custom != null && !(custom >= 100 && custom <= 50000000)) return { ok: false, error: 'bad_amount' };
  const agreed = custom != null ? custom : std.totalNgn;
  const hasAgent = !!S.str(b.agent, 30);
  const repeat = !!b.repeatGuest;
  const rateBps = !hasAgent ? 0 : (repeat ? 500 : 1000);
  const commission = Math.round(agreed * rateBps / 10000);
  const net = agreed - commission;
  const floorApplies = P.STAYS[stay].ngn >= FLOOR;
  const floorBreach = floorApplies && net < FLOOR * nights;
  const reason = S.str(b.floorReason, 300);
  return {
    ok: true, stay, stayName: std.stayName, nights, listRoomTotalNgn: std.totalNgn, agreedRoomTotalNgn: agreed,
    depositNgn: std.depositNgn, commissionRateBps: rateBps, commissionNgn: commission, netRoomTotalNgn: net,
    effectiveNetNightlyNgn: Math.round(net / nights), floorNgn: FLOOR, floorApplies, floorBreach,
    needsFloorReason: floorBreach && !reason, canSave: !(floorBreach && !reason),
  };
}

async function saveCustomPrice(q, b, who) {
  const ev = quoteCustom(b);
  if (!ev.ok) return { status: 400, error: ev.error };
  if (!ev.canSave) return { status: 409, error: 'floor_reason_required', quote: ev };
  const link = await B.createLink(q, { stay: ev.stay, checkIn: b.checkIn, checkOut: b.checkOut, name: b.name, amountNgn: ev.agreedRoomTotalNgn, note: S.str(b.note, 200) });
  if (link.error) return link;
  try {
    await q(`INSERT INTO crm_booking_terms (booking_id, stay_option, nights, list_room_total_ngn, agreed_room_total_ngn, agent_code, guest_phone, guest_email, commission_rate_bps, commission_ngn, net_nightly_ngn, floor_override_reason)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (booking_id) DO UPDATE SET agreed_room_total_ngn = EXCLUDED.agreed_room_total_ngn, commission_rate_bps = EXCLUDED.commission_rate_bps,
        commission_ngn = EXCLUDED.commission_ngn, net_nightly_ngn = EXCLUDED.net_nightly_ngn, floor_override_reason = EXCLUDED.floor_override_reason`,
      [link.body.id, ev.stay, ev.nights, ev.listRoomTotalNgn, ev.agreedRoomTotalNgn, S.str(b.agent, 30) || null,
        S.str(b.phone, 40) || null, S.str(b.email, 160).toLowerCase() || null, ev.commissionRateBps, ev.commissionNgn, ev.effectiveNetNightlyNgn,
        ev.floorBreach ? S.str(b.floorReason, 300) : null]);
  } catch (e) { if (!missing(e)) throw e; }
  return { status: 200, body: { id: link.body.id, token: link.body.token, quote: ev, createdBy: who } };
}

async function commissions(q) {
  try {
    return await q(`SELECT t.booking_id, t.stay_option, t.nights, t.agreed_room_total_ngn, t.agent_code, t.commission_rate_bps, t.commission_ngn,
      t.net_nightly_ngn, b.guest_name, b.check_in::text AS check_in, b.check_out::text AS check_out, b.status
      FROM crm_booking_terms t LEFT JOIN bookings b ON b.id = t.booking_id
      WHERE t.agent_code IS NOT NULL ORDER BY t.created_at DESC LIMIT 200`);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function inbox(q) {
  try {
    return await q(`SELECT id, wa_message_id, from_e164, body, received_at, raw_type FROM whatsapp_inbox ORDER BY received_at DESC LIMIT 100`);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function captureEnquiry(q, b) {
  if (!(await ready(q))) return { status: 503, error: 'crm_not_ready' };
  const name = S.str(b.name, 120), phone = S.str(b.phone, 40);
  if (name.length < 2 || phone.replace(/\D/g, '').length < 7) return { status: 400, error: 'missing_details' };
  const recent = await q(`SELECT count(*)::int AS n FROM crm_leads WHERE source = 'website' AND created_at > now() - interval '1 hour'`);
  if (recent[0].n >= 30) return { status: 429, error: 'busy' };
  return addLead(q, {
    fullName: name, phone, email: b.email, stay: b.stay, checkIn: b.checkIn, checkOut: b.checkOut, guests: b.guests,
    notes: b.message, channel: 'website', source: 'website',
  }, 'website');
}

module.exports = {
  STAGES, FLOOR, MIN_NIGHTS, actor, ready, listLeads, addLead, moveLead, leadDetail, ensureFollowups,
  listBlocks, addBlock, releaseBlock, quoteCustom, saveCustomPrice, commissions, inbox, captureEnquiry, followupBody,
};
