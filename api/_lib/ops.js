// Admin operations against the tojayd-hq CRM schema, plus site booking blocks and custom prices.
// Reads crm.v_portal_leads, crm.leads, crm.enquiries, crm.follow_ups, crm.message_drafts, crm.webhook_events.
// Does not create a second lead pipeline. Draft-only messaging. Never sends WhatsApp or email.
'use strict';
const crypto = require('crypto');
const P = require('../../pricing.js');
const S = require('./server');
const B = require('./booking');

const STAGES = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced'];
const FLOOR = 105000;
const MIN_NIGHTS = 2;
const missing = e => e && (e.code === '42P01' || e.code === '42703' || e.code === '3F000');
const UNIT = { entire: 'entire', three: 'three_bed', two: 'two_bed', master: 'master' };
const CHANNEL = { direct: 'other', whatsapp: 'whatsapp', website: 'website', agent: 'referral', airbnb: 'airbnb', booking: 'booking_com', email: 'email', phone: 'phone' };

function actor(req) {
  const u = req.portalUser || {};
  return S.str(u.name || u.email || 'admin', 80) || 'admin';
}
function nightsBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}
function channelOf(v) { return CHANNEL[S.str(v, 30)] || 'other'; }
function unitOf(v) { return UNIT[S.str(v, 10)] || null; }
function phoneNorm(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('234')) return '+' + d;
  if (d.startsWith('0') && d.length === 11) return '+234' + d.slice(1);
  return '+' + d;
}
function emailNorm(v) { const e = S.str(v, 160).toLowerCase(); return e || null; }

async function crmReady(q) {
  try { await q('SELECT 1 FROM crm.v_portal_leads LIMIT 1'); return true; }
  catch (e) { if (missing(e)) return false; throw e; }
}
async function siteReady(q) {
  try { await q('SELECT 1 FROM calendar_blocks LIMIT 1'); return true; }
  catch (e) { if (missing(e)) return false; throw e; }
}

async function listLeads(q) {
  return q(`SELECT id, contact_name, org_name, contact_email, contact_phone, stage, channel, fit_notes,
    next_follow_up_on::text AS next_follow_up_on, created_at, updated_at
    FROM crm.v_portal_leads ORDER BY updated_at DESC LIMIT 300`);
}
async function listEnquiries(q) {
  return q(`SELECT e.id, e.source, e.channel::text AS channel, e.status::text AS status, e.received_at,
      e.check_in::text AS check_in, e.check_out::text AS check_out, e.unit_size::text AS unit_size,
      g.full_name, g.phone_e164, g.email_norm
    FROM crm.enquiries e LEFT JOIN crm.guests g ON g.id = e.guest_id
    WHERE e.status NOT IN ('booked','lost','spam')
    ORDER BY e.received_at DESC LIMIT 200`);
}
async function listDrafts(q) {
  try {
    return await q(`SELECT draft_id, follow_up_id, channel::text AS channel, template_key, subject, body_text, status,
      follow_up_kind, due_on::text AS due_on, enquiry_id, lead_id
      FROM crm.v_drafts_awaiting_review ORDER BY due_on NULLS LAST, draft_id DESC LIMIT 200`);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function ensureOrg(q, name) {
  const n = S.str(name, 120) || 'Direct enquiry';
  const hit = (await q(`SELECT id FROM crm.organisations WHERE name_norm = lower(regexp_replace($1, '[^a-zA-Z0-9]', '', 'g')) AND merged_into_id IS NULL LIMIT 1`, [n]))[0];
  if (hit) return hit.id;
  const ins = await q(`INSERT INTO crm.organisations (name) VALUES ($1) RETURNING id`, [n]);
  return ins[0].id;
}
async function addContact(q, leadId, kind, raw, norm) {
  if (!norm) return;
  const hit = (await q(`SELECT id FROM crm.contact_points WHERE lead_id = $1 AND kind = $2 AND value_norm = $3`, [leadId, kind, norm]))[0];
  if (!hit) await q(`INSERT INTO crm.contact_points (lead_id, kind, value_raw, value_norm, is_primary) VALUES ($1,$2,$3,$4,true)`, [leadId, kind, raw, norm]);
}

async function addLead(q, b, who) {
  const name = S.str(b.fullName || b.full_name || b.contact_person, 120);
  if (name.length < 2) return { status: 400, error: 'missing_name' };
  const stage = STAGES.includes(b.stage) ? b.stage : 'new';
  const orgId = await ensureOrg(q, b.organisation || name);
  const rows = await q(`INSERT INTO crm.leads (organisation_id, contact_person, best_channel, stage, notes, why_they_fit, owner_desk)
    VALUES ($1,$2,$3::crm.channel,$4::crm.lead_stage,$5,$6,'growth') RETURNING id`,
    [orgId, name, channelOf(b.channel), stage, S.str(b.notes, 1000) || null, S.str(b.notes, 1000) || null]);
  const id = rows[0].id;
  await addContact(q, id, 'whatsapp', S.str(b.phone, 40), phoneNorm(b.phone));
  await addContact(q, id, 'email', S.str(b.email, 160), emailNorm(b.email));
  await q(`INSERT INTO crm.stage_history (entity, entity_id, from_stage, to_stage, changed_by) VALUES ('lead',$1,NULL,$2,$3)`, [id, stage, who]);
  return { status: 200, body: { id } };
}

async function moveLead(q, id, stage, who) {
  if (!STAGES.includes(stage)) return { status: 400, error: 'bad_stage' };
  const cur = (await q('SELECT id, stage::text AS stage FROM crm.leads WHERE id = $1 AND merged_into_id IS NULL', [id]))[0];
  if (!cur) return { status: 404, error: 'not_found' };
  if (cur.stage === stage) return { status: 200, body: { ok: true, stage } };
  await q(`UPDATE crm.leads SET stage = $2::crm.lead_stage, last_touch_at = now(), updated_at = now() WHERE id = $1`, [id, stage]);
  await q(`INSERT INTO crm.stage_history (entity, entity_id, from_stage, to_stage, changed_by) VALUES ('lead',$1,$2,$3,$4)`, [id, cur.stage, stage, who]);
  return { status: 200, body: { ok: true, stage } };
}

async function leadDetail(q, id) {
  const lead = (await q(`SELECT id, contact_name, org_name, contact_email, contact_phone, stage, channel, fit_notes,
    next_follow_up_on::text AS next_follow_up_on, created_at, updated_at FROM crm.v_portal_leads WHERE id = $1`, [id]))[0];
  if (!lead) return null;
  const events = await q(`SELECT from_stage, to_stage, changed_by AS actor, changed_at AS created_at
    FROM crm.stage_history WHERE entity = 'lead' AND entity_id = $1 ORDER BY changed_at DESC LIMIT 50`, [id]);
  const drafts = await q(`SELECT d.id, d.template_key, d.body_text AS body, d.status, d.created_at, f.due_on::text AS due_on
    FROM crm.message_drafts d JOIN crm.follow_ups f ON f.id = d.follow_up_id
    WHERE f.lead_id = $1 ORDER BY f.due_on, d.id`, [id]);
  return { lead, events, drafts };
}

async function findOrCreateGuest(q, name, email, phone) {
  if (email) {
    const hit = (await q(`SELECT id FROM crm.guests WHERE email_norm = $1 AND merged_into_id IS NULL ORDER BY id LIMIT 1`, [email]))[0];
    if (hit) return hit.id;
  }
  if (phone) {
    const hit = (await q(`SELECT id FROM crm.guests WHERE phone_e164 = $1 AND merged_into_id IS NULL ORDER BY id LIMIT 1`, [phone]))[0];
    if (hit) return hit.id;
  }
  if (!name && !email && !phone) return null;
  return (await q(`INSERT INTO crm.guests (full_name, email_norm, phone_e164) VALUES ($1,$2,$3) RETURNING id`, [name, email, phone]))[0].id;
}

async function captureEnquiry(q, b) {
  if (!(await crmReady(q))) return { status: 503, error: 'crm_not_ready' };
  const name = S.str(b.name, 120), phone = phoneNorm(b.phone), email = emailNorm(b.email);
  if (name.length < 2 || !phone || phone.replace(/\D/g, '').length < 7) return { status: 400, error: 'missing_details' };
  const recent = await q(`SELECT count(*)::int AS n FROM crm.enquiries WHERE source = 'website_form' AND received_at > now() - interval '1 hour'`);
  if (recent[0].n >= 30) return { status: 429, error: 'busy' };
  const guestId = await findOrCreateGuest(q, name, email, phone);
  const sourceKey = 'site:' + crypto.createHash('sha256').update([name, phone, email || '', b.checkIn || '', b.checkOut || '', Date.now()].join('|')).digest('hex').slice(0, 24);
  const ins = await q(`INSERT INTO crm.enquiries (source, source_key, received_at, channel, guest_id, unit_size, guests_count, check_in, check_out, dates_raw, status, outcome_raw, last_inbound_at, quiet_since, owner_desk)
    VALUES ('website_form',$1,now(),'form'::crm.channel,$2,$3::crm.unit_size,$4,$5,$6,$7,'new'::crm.enquiry_status,$8,now(),now(),'guest_desk')
    RETURNING id`,
    [sourceKey, guestId, unitOf(b.stay), parseInt(b.guests, 10) || null, S.isDate(b.checkIn) ? b.checkIn : null, S.isDate(b.checkOut) ? b.checkOut : null,
      [b.checkIn, b.checkOut].filter(Boolean).join(' to ') || null, S.str(b.message, 1000) || null]);
  return { status: 200, body: { id: ins[0].id } };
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
    await q(`INSERT INTO booking_terms (booking_id, stay_option, nights, list_room_total_ngn, agreed_room_total_ngn, agent_code, guest_phone, guest_email, commission_rate_bps, commission_ngn, net_nightly_ngn, floor_override_reason)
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
      FROM booking_terms t LEFT JOIN bookings b ON b.id = t.booking_id
      WHERE t.agent_code IS NOT NULL ORDER BY t.created_at DESC LIMIT 200`);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function listInsightBookings(q) {
  try {
    return await q(`SELECT id, channel, stay_option, check_in::text AS check_in, check_out::text AS check_out,
        amount, status, notes, paid_at, created_at, hold_until
      FROM bookings ORDER BY check_in DESC LIMIT 800`);
  } catch (e) {
    if (!missing(e)) throw e;
    try {
      return await q(`SELECT id, channel, stay_option, check_in::text AS check_in, check_out::text AS check_out,
          amount, status, notes, paid_at, created_at
        FROM bookings ORDER BY check_in DESC LIMIT 800`);
    } catch (e2) { if (missing(e2)) return []; throw e2; }
  }
}
async function listInsightBlocks(q) {
  try {
    return await q(`SELECT id, check_in::text AS check_in, check_out::text AS check_out, block_type, notes
      FROM calendar_blocks WHERE released_at IS NULL AND check_out >= current_date - 1 ORDER BY check_in`);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function listReadinessBookings(q) {
  try {
    return await q(`SELECT id, channel, stay_option, guest_name, email, phone, pay_ref,
        check_in::text AS check_in, check_out::text AS check_out, amount, status, notes, paid_at, created_at
      FROM bookings ORDER BY check_in DESC LIMIT 800`);
  } catch (e) {
    if (!missing(e)) throw e;
    try {
      return await q(`SELECT id, channel, stay_option, guest_name, check_in::text AS check_in, check_out::text AS check_out,
          amount, status, notes, paid_at, created_at
        FROM bookings ORDER BY check_in DESC LIMIT 800`);
    } catch (e2) { if (missing(e2)) return []; throw e2; }
  }
}
async function listReadinessInvites(q) {
  try {
    return await q(`SELECT i.id, i.booking_id, i.token, i.stay_option, i.check_in::text AS check_in, i.check_out::text AS check_out,
        i.status, i.guest_name_hint, i.details->>'name' AS guest_name, i.details->>'email' AS email, i.ids_deleted_at,
        i.owner_signed_at, i.owner_signed_name, i.signed_at, i.created_at,
        coalesce((i.details->>'idOnWhatsApp') = 'true', false) AS id_on_whatsapp,
        coalesce((i.details->>'idWhatsAppVerified') = 'true', false) AS id_whatsapp_verified,
        i.details->>'idWhatsAppNote' AS id_whatsapp_note,
        (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
      FROM guest_invites i WHERE i.status <> 'cancelled' ORDER BY i.check_in LIMIT 300`);
  } catch (e) {
    if (!missing(e)) throw e;
    try {
      return await q(`SELECT i.id, i.stay_option, i.check_in::text AS check_in, i.check_out::text AS check_out,
          i.status, i.guest_name_hint, i.details->>'name' AS guest_name, i.details->>'email' AS email, i.ids_deleted_at,
          (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
        FROM guest_invites i WHERE i.status <> 'cancelled' ORDER BY i.check_in LIMIT 300`);
    } catch (e2) { if (missing(e2)) return []; throw e2; }
  }
}
async function listReadinessTurnover(q) {
  try {
    return await q(`SELECT id, stay_key, guest_name, stay_dates, check_in_date::text AS check_in_date, check_out_date::text AS check_out_date,
        rooms_booked, check_type, checked_by, checklist, counts, notes, video_sent, photo_mime, photo_name, photo_size, created_at,
        (photo_data_b64 IS NOT NULL) AS has_photo FROM turnover_checks ORDER BY created_at DESC LIMIT 500`);
  } catch (e) { if (missing(e)) return []; throw e; }
}
async function listExecutiveBookings(q) {
  try {
    return await q(`SELECT id, channel, stay_option, guest_name, email, phone,
        check_in::text AS check_in, check_out::text AS check_out, amount, status, notes, paid_at, created_at
      FROM bookings ORDER BY check_in DESC LIMIT 800`);
  } catch (e) {
    if (!missing(e)) throw e;
    try {
      return await q(`SELECT id, channel, stay_option, guest_name,
          check_in::text AS check_in, check_out::text AS check_out, amount, status, notes, paid_at, created_at
        FROM bookings ORDER BY check_in DESC LIMIT 800`);
    } catch (e2) { if (missing(e2)) return []; throw e2; }
  }
}

async function listOpsMap(q, key) {
  try {
    const rows = await q(`SELECT value FROM site_settings WHERE key = $1`, [key]);
    if (!rows[0] || !rows[0].value) return {};
    const parsed = JSON.parse(rows[0].value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    if (missing(e) || e instanceof SyntaxError) return {};
    throw e;
  }
}

async function saveOpsMap(q, key, map) {
  try {
    await q(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(map || {})]);
    return true;
  } catch (e) {
    if (missing(e)) return false;
    throw e;
  }
}

async function listCheckinSent(q) {
  return listOpsMap(q, 'ops_checkin_sent');
}

async function listIdWhatsApp(q) {
  return listOpsMap(q, 'ops_id_whatsapp');
}

async function listOwnerSignoff(q) {
  return listOpsMap(q, 'ops_owner_signoff');
}

async function listPriorityOverrides(q) {
  return listOpsMap(q, 'ops_priority');
}

async function findInviteForBooking(q, bookingId, inviteId) {
  if (inviteId) {
    const rows = await q(`SELECT id, booking_id, status, details, owner_signed_at, owner_signed_name, token
      FROM guest_invites WHERE id = $1`, [inviteId]).catch(e => { if (missing(e)) return []; throw e; });
    if (rows[0]) return rows[0];
  }
  if (!bookingId) return null;
  try {
    const byBooking = await q(`SELECT id, booking_id, status, details, owner_signed_at, owner_signed_name, token
      FROM guest_invites WHERE booking_id = $1 AND status <> 'cancelled' ORDER BY id DESC LIMIT 1`, [bookingId]);
    if (byBooking[0]) return byBooking[0];
  } catch (e) { if (!missing(e)) throw e; }
  return null;
}

function parseDetails(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

async function markIdWhatsApp(q, opts) {
  const bookingId = parseInt(opts.bookingId || opts.id, 10) || 0;
  const inviteId = parseInt(opts.inviteId, 10) || 0;
  const verified = opts.verified !== false && opts.verified !== 'false' && opts.verified !== 0;
  const note = S.str(opts.note, 200);
  if (bookingId === 4) return { status: 409, error: 'test_booking_locked' };
  const invite = await findInviteForBooking(q, bookingId, inviteId);
  if (invite) {
    const details = parseDetails(invite.details);
    details.idOnWhatsApp = true;
    details.idWhatsAppVerified = verified;
    details.idWhatsAppNote = verified ? (note || details.idWhatsAppNote || 'ID checked via WhatsApp') : '';
    details.idWhatsAppVerifiedAt = verified ? new Date().toISOString() : null;
    try {
      await q(`UPDATE guest_invites SET details = $2::jsonb, updated_at = now() WHERE id = $1`, [invite.id, JSON.stringify(details)]);
    } catch (e) { if (!missing(e)) throw e; }
  }
  const map = await listIdWhatsApp(q);
  const notes = await listOpsMap(q, 'ops_id_whatsapp_notes');
  const key = String(bookingId || (invite && invite.id) || '');
  if (!key) return { status: 400, error: 'missing_id' };
  if (verified) {
    map[key] = new Date().toISOString();
    notes[key] = note || 'ID checked via WhatsApp';
  } else {
    delete map[key];
    delete notes[key];
  }
  const persisted = await saveOpsMap(q, 'ops_id_whatsapp', map) && await saveOpsMap(q, 'ops_id_whatsapp_notes', notes);
  return {
    status: 200,
    body: {
      ok: true, id: bookingId || (invite && invite.id), inviteId: invite ? invite.id : null,
      verified, note: verified ? (notes[key] || '') : '', persisted, draftOnly: true
    }
  };
}

async function markOwnerSignoff(q, opts, who) {
  const bookingId = parseInt(opts.bookingId || opts.id, 10) || 0;
  const inviteId = parseInt(opts.inviteId, 10) || 0;
  const signed = opts.signed !== false && opts.signed !== 'false' && opts.signed !== 0;
  const name = S.str(opts.name, 120) || who || 'Owner';
  if (bookingId === 4) return { status: 409, error: 'test_booking_locked' };
  const invite = await findInviteForBooking(q, bookingId, inviteId);
  if (invite) {
    try {
      if (signed) {
        if (invite.status === 'submitted') {
          await q(`UPDATE guest_invites SET status='verified', owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE id=$1`, [invite.id, name]);
        } else {
          await q(`UPDATE guest_invites SET owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE id=$1`, [invite.id, name]);
        }
      } else {
        await q(`UPDATE guest_invites SET owner_signed_name=NULL, owner_signed_at=NULL, updated_at=now() WHERE id=$1 AND status <> 'verified'`, [invite.id]);
      }
    } catch (e) { if (!missing(e)) throw e; }
  }
  const map = await listOwnerSignoff(q);
  const key = String(bookingId || (invite && invite.id) || '');
  if (!key) return { status: 400, error: 'missing_id' };
  if (signed) map[key] = new Date().toISOString();
  else delete map[key];
  const persisted = await saveOpsMap(q, 'ops_owner_signoff', map);
  return {
    status: 200,
    body: {
      ok: true, id: bookingId || (invite && invite.id), inviteId: invite ? invite.id : null,
      signed, ownerSignedAt: signed ? map[key] : null, name: signed ? name : '', persisted, draftOnly: true
    }
  };
}

async function enquiryEvents(q, id) {
  try {
    return await q(`SELECT from_stage, to_stage, changed_by AS actor, changed_at AS created_at
      FROM crm.stage_history WHERE entity = 'enquiry' AND entity_id = $1 ORDER BY changed_at ASC LIMIT 50`, [id]);
  } catch (e) { if (missing(e)) return []; throw e; }
}

async function patchEnquiry(q, id, b, who) {
  const cur = (await q(`SELECT id, status::text AS status, outcome_raw FROM crm.enquiries WHERE id = $1`, [id]).catch(e => { if (missing(e)) return []; throw e; }))[0];
  if (!cur) return { status: 404, error: 'not_found' };
  if (b.notes != null) {
    await q(`UPDATE crm.enquiries SET outcome_raw = $2, updated_at = now() WHERE id = $1`, [id, S.str(b.notes, 1000) || null]);
  }
  if (b.priority) {
    const map = await listPriorityOverrides(q);
    map['enquiry:' + id] = S.str(b.priority, 20);
    await saveOpsMap(q, 'ops_priority', map);
  }
  return { status: 200, body: { ok: true, id, kind: 'enquiry', notes: b.notes != null ? S.str(b.notes, 1000) : cur.outcome_raw, priority: b.priority || null, actor: who } };
}

async function patchLead(q, id, b, who) {
  const cur = (await q(`SELECT id, notes, why_they_fit FROM crm.leads WHERE id = $1 AND merged_into_id IS NULL`, [id]).catch(e => { if (missing(e)) return []; throw e; }))[0];
  if (!cur) return { status: 404, error: 'not_found' };
  if (b.notes != null) {
    const notes = S.str(b.notes, 1000) || null;
    await q(`UPDATE crm.leads SET notes = $2, why_they_fit = $2, last_touch_at = now(), updated_at = now() WHERE id = $1`, [id, notes]);
  }
  if (b.priority) {
    const map = await listPriorityOverrides(q);
    map['lead:' + id] = S.str(b.priority, 20);
    await saveOpsMap(q, 'ops_priority', map);
  }
  return { status: 200, body: { ok: true, id, kind: 'lead', notes: b.notes != null ? S.str(b.notes, 1000) : (cur.notes || cur.why_they_fit), priority: b.priority || null, actor: who } };
}

async function bookingActivity(q, id) {
  const booking = (await q(`SELECT id, guest_name, status, pay_ref, paid_at, created_at, check_in::text AS check_in, check_out::text AS check_out, notes
    FROM bookings WHERE id = $1`, [id]).catch(e => { if (missing(e)) return []; throw e; }))[0];
  if (!booking) return null;
  const invite = await findInviteForBooking(q, id, 0);
  const idMap = await listIdWhatsApp(q);
  const signMap = await listOwnerSignoff(q);
  const sentMap = await listCheckinSent(q);
  const events = [];
  if (booking.created_at) events.push({ type: 'created', label: 'Booking created', when: booking.created_at });
  if (booking.paid_at) events.push({ type: 'payment', label: 'Payment recorded', when: booking.paid_at });
  if (invite && invite.signed_at) events.push({ type: 'signed', label: 'Guest signed', when: invite.signed_at });
  if (invite && (invite.details && parseDetails(invite.details).idWhatsAppVerifiedAt)) {
    events.push({ type: 'id', label: 'ID verified on WhatsApp', when: parseDetails(invite.details).idWhatsAppVerifiedAt });
  } else if (idMap[String(id)]) {
    events.push({ type: 'id', label: 'ID verified on WhatsApp', when: idMap[String(id)] });
  }
  if (invite && invite.owner_signed_at) events.push({ type: 'owner', label: 'Owner sign-off', when: invite.owner_signed_at });
  else if (signMap[String(id)]) events.push({ type: 'owner', label: 'Owner sign-off', when: signMap[String(id)] });
  if (sentMap[String(id)]) events.push({ type: 'checkin', label: 'Check-in marked sent', when: sentMap[String(id)] });
  events.sort((a, b) => String(a.when).localeCompare(String(b.when)));
  return { booking, invite, events };
}

async function inbox(q) {
  try {
    const rows = await q(`SELECT id, external_event_id, received_at, payload, status
      FROM crm.webhook_events WHERE provider = 'whatsapp' ORDER BY received_at DESC LIMIT 100`);
    return rows.map(r => {
      const msg = r.payload && r.payload.entry && r.payload.entry[0] && r.payload.entry[0].changes && r.payload.entry[0].changes[0]
        && r.payload.entry[0].changes[0].value && r.payload.entry[0].changes[0].value.messages && r.payload.entry[0].changes[0].value.messages[0];
      return { id: r.id, wa_message_id: r.external_event_id, from_e164: msg && msg.from || null,
        body: msg && msg.text && msg.text.body || '', received_at: r.received_at, raw_type: msg && msg.type || 'unknown' };
    });
  } catch (e) { if (missing(e)) return []; throw e; }
}

module.exports = {
  STAGES, FLOOR, MIN_NIGHTS, actor, crmReady, siteReady, listLeads, listEnquiries, listDrafts, addLead, moveLead, leadDetail,
  listBlocks, addBlock, releaseBlock, quoteCustom, saveCustomPrice, commissions, inbox, captureEnquiry, phoneNorm,
  listInsightBookings, listInsightBlocks,
  listReadinessBookings, listReadinessInvites, listReadinessTurnover, listCheckinSent,
  listExecutiveBookings, listOpsMap, saveOpsMap, listIdWhatsApp, listOwnerSignoff, listPriorityOverrides,
  findInviteForBooking, markIdWhatsApp, markOwnerSignoff, enquiryEvents, patchEnquiry, patchLead, bookingActivity,
};
