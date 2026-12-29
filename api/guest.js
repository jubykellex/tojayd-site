// Guest side of registration.
// GET  /api/guest/?b=TOKEN                      -> the invite as the guest may see it
// POST /api/guest/ {action:'start', stay, checkIn, checkOut, channel, agent} -> {token} (link opened without a token)
// POST /api/guest/?b=TOKEN {action:'upload', kind, mime, name, data(base64)} -> {file}
// POST /api/guest/?b=TOKEN {action:'remove', id}
// POST /api/guest/?b=TOKEN {action:'submit', details, agree, sign:{name,png}} -> {ok, document}
'use strict';
const S = require('./_lib/server');
const G = require('./_lib/guest');
const A = require('./_lib/agreement');

module.exports = S.handler(async (req, res, q) => {
  const token = S.query(req).get('b');

  if (req.method === 'GET') {
    // Agreement wording, so the page can show it before a link exists (also tells the page the service is up).
    if (S.query(req).get('agreement')) return S.send(res, 200, { owner: A.OWNER, housePoints: A.HOUSE_POINTS, longPoint: A.LONG_POINT,
      declaration: A.DECLARATION, longStayNights: A.LONG_STAY_NIGHTS, agreement: A.longStayBlocks() });
    if (!S.validToken(token)) return S.fail(res, 400, 'bad_token');
    const inv = await G.getInvite(q, token);
    if (!inv || inv.status === 'cancelled') return S.fail(res, 404, 'not_found');
    return S.send(res, 200, G.publicView(inv, await G.listFiles(q, inv.id)));
  }
  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const b = S.body(req);

  if (b.action === 'start') {
    const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10);
    if (!A.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut)) return S.fail(res, 400, 'missing_stay');
    const n = A.nights(checkIn, checkOut);
    if (n < 2 || n > 366) return S.fail(res, 400, 'bad_dates');
    const channel = S.str(b.channel, 30) || 'direct';
    if (!['direct', 'airbnb', 'booking', 'agent'].includes(channel)) return S.fail(res, 400, 'missing_stay');
    const recent = await q(`SELECT count(*)::int AS n FROM guest_invites WHERE created_by = 'guest' AND created_at > now() - interval '1 hour'`);
    if (recent[0].n >= 30) return S.fail(res, 429, 'busy');
    const t = S.newToken();
    await q(`INSERT INTO guest_invites (token, stay_option, channel, agent_code, check_in, check_out, created_by) VALUES ($1,$2,$3,$4,$5,$6,'guest')`,
      [t, stay, channel, S.str(b.agent, 30) || null, checkIn, checkOut]);
    return S.send(res, 200, { token: t });
  }

  if (!S.validToken(token)) return S.fail(res, 400, 'bad_token');
  const inv = await G.getInvite(q, token);
  if (!inv || inv.status === 'cancelled') return S.fail(res, 404, 'not_found');
  if (inv.status !== 'sent') return S.fail(res, 409, 'already_submitted');

  if (b.action === 'upload') {
    const files = await G.listFiles(q, inv.id);
    if (files.length >= G.MAX_FILES) return S.fail(res, 400, 'too_many_files');
    const c = G.checkFile(b);
    if (c.error) return S.fail(res, 400, c.error);
    const rows = await q(`INSERT INTO guest_files (invite_id, kind, mime, filename, size, data_b64) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, kind, filename, size`,
      [inv.id, b.kind, b.mime, S.str(b.name, 120) || null, c.buf.length, c.buf.toString('base64')]);
    return S.send(res, 200, { file: rows[0] });
  }

  if (b.action === 'remove') {
    await q('DELETE FROM guest_files WHERE id = $1 AND invite_id = $2', [parseInt(b.id, 10) || 0, inv.id]);
    return S.send(res, 200, { ok: true });
  }

  if (b.action === 'submit') {
    const c = G.checkSubmission(b, inv);
    if (c.error) return S.fail(res, 400, c.error + (c.field ? ':' + c.field : ''));
    const files = await G.listFiles(q, inv.id);
    if (!c.details.idOnWhatsApp) {
      const need = c.details.ng === 'no' ? ['passport', 'visa', 'selfie'] : ['photo_id', 'selfie'];
      const kinds = new Set(files.map(f => f.kind));
      if (!need.every(k => kinds.has(k))) return S.fail(res, 400, 'missing:ids');
    }
    const hash = G.docHash(inv, c.details, c.long);
    const saved = await q(`UPDATE guest_invites SET status='submitted', details=$2, signature_png=$3, signed_name=$4, signed_at=now(), signed_ip=$5, signed_ua=$6, doc_hash=$7, updated_at=now() WHERE id=$1 AND status='sent' RETURNING id`,
      [inv.id, JSON.stringify(c.details), c.signPng, c.signName, S.clientIp(req), S.str(req.headers['user-agent'], 300), hash]);
    if (!saved.length) return S.fail(res, 409, 'already_submitted');
    // Keep the business bookings table in step (best effort; the registration is already saved).
    try {
      const guests = c.details.adults + c.details.children;
      if (inv.booking_id) await q('UPDATE bookings SET guest_name=$2, guests=$3 WHERE id=$1', [inv.booking_id, c.details.name, guests]);
      else {
        const r = await q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, status, notes) VALUES ($1,$2,$3,$4,$5,$6,'registered',$7) RETURNING id`,
          [inv.channel, inv.stay_option, c.details.name, G.iso(inv.check_in), G.iso(inv.check_out), guests, 'Guest registration TJ-' + inv.id]);
        await q('UPDATE guest_invites SET booking_id=$2 WHERE id=$1', [inv.id, r[0].id]);
      }
    } catch (e) {
      // 23P01 = the bookings_no_overlap constraint: these nights are already held by a paid, confirmed or registered stay (for example a platform
      // guest registering for dates a website guest has paid for). The registration itself is saved and the guest still gets 200; the business row is skipped.
      // J is told two ways (N4): a flag inside the invite's details (admin lists it, no migration needed) and an email. Both are best effort.
      if (e && e.code === '23P01') { console.error('bookings sync: skipped, dates overlap a settled booking (bookings_no_overlap)'); await flagOverlap(q, inv); }
      else console.error('bookings sync', e.message);
    }
    return S.send(res, 200, { ok: true, ref: 'TJ-' + inv.id, document: '/api/document/?b=' + token });
  }

  return S.fail(res, 400, 'bad_action');
});

const OVERLAP_NOTE = 'These dates overlap a booking that is already paid or confirmed. The registration is saved, but no booking row was created. Check for a double booking.';
// Best effort: nothing here may change the guest's 200 response.
async function flagOverlap(q, inv) {
  try {
    await q(`UPDATE guest_invites SET details = coalesce(details, '{}'::jsonb) || $2::jsonb, updated_at = now() WHERE id = $1`,
      [inv.id, JSON.stringify({ overlap_flag: true, overlap_note: OVERLAP_NOTE })]);
  } catch (e) { console.error('overlap flag', e && e.code || 'error'); }
  try {
    const N = require('./_lib/notify'), a = G.iso(inv.check_in), b = G.iso(inv.check_out);
    await N.send(N.OWNER_TO(), `Possible double booking: registration TJ-${inv.id} overlaps a paid stay`, { label: 'Check this booking', heading: `Registration TJ-${inv.id} overlaps another stay`,
      lines: ['A guest has just registered for dates that are already held by a paid or confirmed booking. Their registration is saved, but no booking row was created, so please check both stays.',
        N.details([['Registration', 'TJ-' + inv.id], ['Stay', A.STAYS[inv.stay_option]], ['Dates', a + ' to ' + b], ['Booked via', inv.channel]]),
        N.button(N.SITE + '/admin/', 'Open admin')], sign: false });
  } catch (e) { console.error('overlap alert', e && e.code || 'error'); }
}
