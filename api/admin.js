// Owner side. Every request needs the header x-admin-key = ADMIN_PASSWORD.
// GET  /api/admin/?action=list                 -> recent invites
// GET  /api/admin/?action=get&id=N             -> one invite with answers and file list
// GET  /api/admin/?action=file&id=N            -> one uploaded file (binary)
// POST /api/admin/ {action:'create', ...}      -> new booking link
// POST /api/admin/ {action:'countersign', id, name}
// POST /api/admin/ {action:'delete_ids', id}
// POST /api/admin/ {action:'cancel', id}
'use strict';
const S = require('./_lib/server');
const G = require('./_lib/guest');
const A = require('./_lib/agreement');
const Storage = require('./_lib/storage');
const { signedFilePath } = require('./_lib/filesign');

module.exports = S.handler(async (req, res, q) => {
  if (!process.env.ADMIN_PASSWORD) return S.fail(res, 503, 'admin_not_configured');
  if (!(await S.isAdmin(req))) return S.fail(res, 401, 'wrong_password');
  const qs = S.query(req), id = parseInt(qs.get('id') || S.body(req).id, 10) || 0;

  if (req.method === 'GET') {
    const action = qs.get('action');
    if (action === 'list') {
      const rows = await q(`SELECT i.id, i.token, i.stay_option, i.channel, i.check_in, i.check_out, i.status, i.created_by, i.guest_name_hint,
        i.details->>'name' AS guest_name, i.signed_at, i.owner_signed_at, i.ids_deleted_at, i.created_at,
        (SELECT count(*) FROM guest_files f WHERE f.invite_id = i.id)::int AS files
        FROM guest_invites i ORDER BY i.created_at DESC LIMIT 200`);
      return S.send(res, 200, { invites: rows.map(r => ({ ...r, check_in: G.iso(r.check_in), check_out: G.iso(r.check_out), long: A.isLongStay(G.iso(r.check_in), G.iso(r.check_out)) })) });
    }
    if (action === 'bookings') {
      const rows = await q(`SELECT b.id, b.reference, b.stay_option, b.guest_name, b.guest_email, b.check_in, b.check_out, b.guests, b.status, b.amount_ngn, b.paid_at, b.created_at,
        (SELECT count(*) FROM guest_files f JOIN guest_invites i ON i.id = f.invite_id WHERE i.booking_id = b.id)::int AS files
        FROM bookings b ORDER BY b.created_at DESC LIMIT 200`);
      return S.send(res, 200, { bookings: rows.map(r => ({ ...r, check_in: G.iso(r.check_in), check_out: G.iso(r.check_out) })) });
    }
    if (action === 'booking') {
      const rows = await q('SELECT id, reference, stay_option, guest_name, guest_email, guest_phone, check_in, check_out, guests, status, amount_ngn, currency, promo_code, offer_id, paid_at, created_at FROM bookings WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      const files = await q(`SELECT f.id, f.kind, f.mime, f.filename, f.size, f.blob_path, f.created_at FROM guest_files f JOIN guest_invites i ON i.id = f.invite_id WHERE i.booking_id = $1 ORDER BY f.id`, [id]);
      return S.send(res, 200, { booking: { ...rows[0], check_in: G.iso(rows[0].check_in), check_out: G.iso(rows[0].check_out) }, files });
    }
    if (action === 'filelink') {
      const rows = await q('SELECT id, blob_path, data_b64 FROM guest_files WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      if (rows[0].blob_path) {
        try {
          const url = await Storage.signedReadUrl(rows[0].blob_path);
          if (url) return S.send(res, 200, { url });
        } catch (e) { console.error('blob sign', e.message); }
      }
      if (rows[0].data_b64) return S.send(res, 200, { url: signedFilePath(id) });
      return S.fail(res, 404, 'not_found');
    }
    if (action === 'get') {
      const rows = await q('SELECT * FROM guest_invites WHERE id = $1', [id]);
      if (!rows[0]) return S.fail(res, 404, 'not_found');
      const inv = rows[0]; delete inv.signature_png;
      return S.send(res, 200, { invite: { ...inv, check_in: G.iso(inv.check_in), check_out: G.iso(inv.check_out) }, files: await G.listFiles(q, id) });
    }
    if (action === 'file') {
      const rows = await q('SELECT mime, filename, data_b64 FROM guest_files WHERE id = $1', [id]);
      if (!rows[0] || !rows[0].data_b64) return S.fail(res, 404, 'not_found');
      res.statusCode = 200;
      res.setHeader('Content-Type', rows[0].mime);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(Buffer.from(rows[0].data_b64, 'base64'));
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
  if (b.action === 'countersign') {
    const name = S.str(b.name, 120);
    if (!name) return S.fail(res, 400, 'missing:name');
    const r = await q(`UPDATE guest_invites SET status='verified', owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE id=$1 AND status='submitted' RETURNING id, booking_id`, [id, name]);
    if (!r[0]) return S.fail(res, 409, 'not_submitted');
    if (r[0].booking_id) await q(`UPDATE bookings SET status='verified', updated_at=now() WHERE id=$1 AND status='id_submitted'`, [r[0].booking_id]);
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'verify_booking') {
    const name = S.str(b.name, 120);
    if (!name) return S.fail(res, 400, 'missing:name');
    const r = await q(`UPDATE bookings SET status='verified', updated_at=now() WHERE id=$1 AND status='id_submitted' RETURNING id`, [id]);
    if (!r[0]) return S.fail(res, 409, 'not_submitted');
    await q(`UPDATE guest_invites SET status='verified', owner_signed_name=$2, owner_signed_at=now(), updated_at=now() WHERE booking_id=$1 AND status='submitted'`, [id, name]);
    return S.send(res, 200, { ok: true });
  }
  if (b.action === 'delete_ids') {
    const files = await q('SELECT blob_url FROM guest_files WHERE invite_id = $1', [id]);
    for (const f of files) if (f.blob_url) { try { await Storage.removeBlob(f.blob_url); } catch (e) { console.error('blob delete', e.message); } }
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
