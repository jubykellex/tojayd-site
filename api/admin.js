// Owner side. Every request needs the header x-admin-key = ADMIN_PASSWORD.
// GET  /api/admin/?action=list                 -> recent invites
// GET  /api/admin/?action=get&id=N             -> one invite with answers and file list
// GET  /api/admin/?action=file&id=N            -> one uploaded file (binary)
// GET  /api/admin/?action=bookings             -> website bookings and the calendar link for the platforms
// POST /api/admin/ {action:'paylink', stay, checkIn, checkOut, name, amountNgn, note} -> payment link for an agreed amount
// POST /api/admin/ {action:'create', ...}      -> new booking link
// POST /api/admin/ {action:'countersign', id, name}
// POST /api/admin/ {action:'delete_ids', id}
// POST /api/admin/ {action:'cancel', id}
'use strict';
const S = require('./_lib/server');
const G = require('./_lib/guest');
const A = require('./_lib/agreement');

module.exports = S.handler(async (req, res, q) => {
  if (!process.env.ADMIN_PASSWORD) return S.fail(res, 503, 'admin_not_configured');
  if (!(await S.isAdmin(req))) return S.fail(res, 401, 'wrong_password');
  const qs = S.query(req), id = parseInt(qs.get('id') || S.body(req).id, 10) || 0;

  if (req.method === 'GET') {
    const action = qs.get('action');
    if (action === 'turnover') {
      const rows = await q(`SELECT id,stay_key,guest_name,stay_dates,check_in_date::text AS check_in_date,check_out_date::text AS check_out_date,rooms_booked,check_type,checked_by,checklist,counts,notes,video_sent,photo_mime,photo_name,photo_size,created_at,(photo_data_b64 IS NOT NULL) AS has_photo FROM turnover_checks ORDER BY created_at DESC LIMIT 500`);
      return S.send(res,200,{stays:require('./_lib/turnover').groupAndDiffChecks(rows),total:rows.length});
    }
    if (action === 'turnover_photo') {
      const rows=await q('SELECT photo_data_b64,photo_mime FROM turnover_checks WHERE id=$1',[id]);
      if(!rows[0]||!rows[0].photo_data_b64)return S.fail(res,404,'not_found');
      res.statusCode=200;res.setHeader('Content-Type',rows[0].photo_mime);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, no-store');
      return res.end(Buffer.from(rows[0].photo_data_b64,'base64'));
    }
    if (action === 'list') {
      const rows = await q(`SELECT i.id, i.token, i.stay_option, i.channel, i.check_in, i.check_out, i.status, i.created_by, i.guest_name_hint,
        i.details->>'name' AS guest_name, coalesce((i.details->>'overlap_flag') = 'true', false) AS overlap_flag, i.signed_at, i.owner_signed_at, i.ids_deleted_at, i.created_at,
        (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
        FROM guest_invites i ORDER BY i.created_at DESC LIMIT 200`);
      return S.send(res, 200, { invites: rows.map(r => ({ ...r, check_in: G.iso(r.check_in), check_out: G.iso(r.check_out), long: A.isLongStay(G.iso(r.check_in), G.iso(r.check_out)) })) });
    }
    if (action === 'get') {
      const rows = await q('SELECT * FROM guest_invites WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      const inv = rows[0]; delete inv.signature_png;
      return S.send(res, 200, { invite: { ...inv, check_in: G.iso(inv.check_in), check_out: G.iso(inv.check_out) }, files: await G.listFiles(q, id) });
    }
    if (action === 'file') {
      const rows = await q('SELECT mime, filename, data_b64 FROM guest_files WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      res.statusCode = 200;
      res.setHeader('Content-Type', rows[0].mime);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(Buffer.from(rows[0].data_b64, 'base64'));
    }
    if (action === 'ops') {
      const O = require('./_lib/ops');
      const crm = await O.crmReady(q), site = await O.siteReady(q);
      return S.send(res, 200, {
        crmReady: crm,
        leads: crm ? await O.listLeads(q) : [],
        enquiries: crm ? await O.listEnquiries(q) : [],
        drafts: crm ? await O.listDrafts(q) : [],
        blocks: site ? await O.listBlocks(q) : [],
        commissions: await O.commissions(q),
        inbox: crm ? await O.inbox(q) : [],
        stages: O.STAGES,
      });
    }
    if (action === 'lead') {
      const O = require('./_lib/ops');
      if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
      const detail = await O.leadDetail(q, id);
      if (!detail) return S.fail(res, 404, 'not_found');
      return S.send(res, 200, detail);
    }
    if (action === 'bookings') {
      const rows = await q(`SELECT id, link_token, stay_option, guest_name, email, phone, check_in::text AS check_in, check_out::text AS check_out, guests, amount, status, pay_ref, paid_at, notes
        FROM bookings WHERE channel = 'website' AND status IN ('paid','pending_payment','payment_link','refund_due') ORDER BY check_in DESC LIMIT 100`);
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
      return S.send(res, 200, { bookings: rows, calendar: 'https://' + host + '/api/availability/?ics=' + await require('./_lib/booking').calKey(q) });
    }
    return S.fail(res, 400, 'bad_action');
  }

  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const b = S.body(req);

  if (b.action === 'create') {
    const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10);
    if (!A.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut) || A.nights(checkIn, checkOut) < 1) return S.fail(res, 400, 'missing_stay');
    const t = S.newToken();
    const rows = await q(`INSERT INTO guest_invites (token, stay_option, channel, agent_code, check_in, check_out, guest_name_hint, guest_phone_hint, fee_text, deposit_text, payment_text, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'owner') RETURNING id`,
      [t, stay, S.str(b.channel, 30) || 'direct', S.str(b.agent, 30) || null, checkIn, checkOut, S.str(b.guestName, 120) || null,
        S.str(b.guestPhone, 40) || null, S.str(b.fee, 200) || null, S.str(b.deposit, 200) || null, S.str(b.payment, 300) || null]);
    return S.send(res, 200, { id: rows[0].id, token: t, link: '/guest-details/?b=' + t });
  }
  if (b.action === 'test_email') {
    const N = require('./_lib/notify'), to = S.str(b.to, 160) || N.OWNER_TO();
    const r = await N.sendDetailed(to, 'Tojayd test email', { label: 'Test email', heading: 'Emails are working', photo: 'living-1-960.jpg', lines: ['This is a test from tojaydlagos.com, in the same design guests will see. If you can read this, booking alerts, confirmations and reminders will arrive.', N.details([['Example stay', 'Entire home'], ['Check-in', 'Fri, 1 January 2027, from 2pm'], ['Paid', '₦350,000']]), N.button(N.SITE + '/book/', 'Check dates and prices')] });
    return S.send(res, 200, { ok: r.ok, error: r.error || null, to, from: N.FROM() });
  }
  if (b.action === 'lead_add') {
    const O = require('./_lib/ops');
    if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
    const r = await O.addLead(q, b, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'lead_move') {
    const O = require('./_lib/ops');
    if (!(await O.crmReady(q))) return S.fail(res, 503, 'crm_not_ready');
    const r = await O.moveLead(q, id, S.str(b.stage, 30), O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'block_add') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.addBlock(q, b, O.actor(req));
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'block_release') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.releaseBlock(q, id);
    if (r.error) return S.fail(res, r.status, r.error);
    return S.send(res, 200, r.body);
  }
  if (b.action === 'price_quote') {
    const O = require('./_lib/ops');
    const ev = O.quoteCustom(b);
    if (!ev.ok) return S.fail(res, 400, ev.error);
    return S.send(res, 200, ev);
  }
  if (b.action === 'price_save') {
    const O = require('./_lib/ops');
    if (!(await O.siteReady(q))) return S.fail(res, 503, 'ops_not_ready');
    const r = await O.saveCustomPrice(q, b, O.actor(req));
    if (r.error) return S.send(res, r.status, { error: r.error, quote: r.quote || null });
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
    return S.send(res, 200, { id: r.body.id, url: 'https://' + host + '/pay/?b=' + r.body.token, quote: r.body.quote });
  }
  if (b.action === 'paylink') {
    const r = await require('./_lib/booking').createLink(q, b);
    if (r.error) return S.fail(res, r.status, r.error);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
    return S.send(res, 200, { id: r.body.id, url: 'https://' + host + '/pay/?b=' + r.body.token });
  }
  if (b.action === 'countersign') {
    const name = S.str(b.name, 120);
    if (!name) return S.fail(res, 400, 'missing:name');
    const r = await q(`UPDATE guest_invites SET status='verified', owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE id=$1 AND status='submitted' RETURNING id`, [id, name]);
    if (!r[0]) return S.fail(res, 409, 'not_submitted');
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'delete_ids') {
    await q('DELETE FROM guest_files WHERE invite_id = $1', [id]);
    await q('UPDATE guest_invites SET ids_deleted_at=now(), updated_at=now() WHERE id=$1', [id]);
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'cancel') {
    await q('DELETE FROM guest_files WHERE invite_id = $1', [id]);
    await q(`UPDATE guest_invites SET status='cancelled', updated_at=now() WHERE id=$1`, [id]);
    return S.send(res, 200, { ok: true });
  }
  return S.fail(res, 400, 'bad_action');
});
