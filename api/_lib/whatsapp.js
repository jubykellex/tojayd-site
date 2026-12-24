// WhatsApp Cloud API webhook helpers. Fail closed without credentials. Never send messages.
// Signature checks use the raw request bytes. A parsed JSON object is not re-serialised, because that would change the HMAC.
'use strict';
const crypto = require('crypto');

function configured() {
  return !!(process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_APP_SECRET);
}

function verifyChallenge(qs) {
  if (!configured()) return { ok: false, status: 503, error: 'whatsapp_not_configured' };
  const mode = qs.get('hub.mode'), token = qs.get('hub.verify_token'), challenge = qs.get('hub.challenge');
  if (mode !== 'subscribe' || !challenge) return { ok: false, status: 400, error: 'bad_challenge' };
  const want = Buffer.from(String(process.env.WHATSAPP_VERIFY_TOKEN));
  const got = Buffer.from(String(token || ''));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { ok: false, status: 403, error: 'bad_verify_token' };
  return { ok: true, challenge: String(challenge) };
}

function signatureOk(raw, header) {
  if (!configured() || !raw) return false;
  const sig = String(header || '');
  if (!sig.startsWith('sha256=')) return false;
  const want = crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(sig.slice(7));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readRawBody(req) {
  return new Promise((ok, no) => {
    if (Buffer.isBuffer(req.rawBody)) return ok(req.rawBody);
    if (typeof req.rawBody === 'string' && req.rawBody.length) return ok(Buffer.from(req.rawBody));
    if (Buffer.isBuffer(req.body)) return ok(req.body);
    if (typeof req.body === 'string' && req.body.length) return ok(Buffer.from(req.body));
    // A parsed object cannot be used for HMAC: Vercel or a proxy may already have consumed the stream.
    if (req.body && typeof req.body === 'object') return ok(null);
    if (!req || typeof req.on !== 'function') return ok(null);
    const chunks = [];
    let done = false;
    const finish = buf => { if (!done) { done = true; ok(buf); } };
    req.on('data', d => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
    req.on('end', () => finish(chunks.length ? Buffer.concat(chunks) : null));
    req.on('error', no);
    if (req.readableEnded) finish(chunks.length ? Buffer.concat(chunks) : null);
  });
}

function inboundMessages(payload) {
  const out = [];
  const entries = payload && payload.entry || [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      for (const m of value.messages || []) {
        out.push({
          id: m.id || null,
          from: m.from || null,
          type: m.type || 'unknown',
          body: m.text && m.text.body ? String(m.text.body).slice(0, 4000) : '',
        });
      }
    }
  }
  return out;
}

async function storeInbound(q, payload, signatureValid) {
  const messages = inboundMessages(payload);
  const externalId = messages[0] && messages[0].id ? String(messages[0].id) : null;
  const sha = crypto.createHash('sha256').update(JSON.stringify(payload || {})).digest('hex');
  try {
    await q(`INSERT INTO crm.webhook_events (provider, event_type, external_event_id, payload, payload_sha256, signature_valid, status)
      VALUES ('whatsapp','messages',$1,$2::jsonb,$3,$4,'received')
      ON CONFLICT (provider, external_event_id) WHERE external_event_id IS NOT NULL
      DO UPDATE SET attempts = crm.webhook_events.attempts`,
      [externalId, JSON.stringify(payload || {}), sha, signatureValid]);
  } catch (e) { if (!e || !['42P01', '42703', '3F000'].includes(e.code)) throw e; return 0; }
  for (const m of messages) {
    const phone = m.from ? ('+' + String(m.from).replace(/\D/g, '')) : null;
    let guestId = null;
    if (phone) {
      const hit = (await q(`SELECT id FROM crm.guests WHERE phone_e164 = $1 AND merged_into_id IS NULL ORDER BY id LIMIT 1`, [phone]))[0];
      guestId = hit ? hit.id : (await q(`INSERT INTO crm.guests (phone_e164) VALUES ($1) RETURNING id`, [phone]))[0].id;
    }
    const sourceKey = m.id ? 'wa:' + m.id : 'wa:' + sha.slice(0, 16);
    await q(`INSERT INTO crm.enquiries (source, source_key, received_at, channel, guest_id, status, outcome_raw, last_inbound_at, quiet_since, owner_desk)
      VALUES ('whatsapp',$1,now(),'whatsapp'::crm.channel,$2,'new'::crm.enquiry_status,$3,now(),now(),'guest_desk')
      ON CONFLICT (source, source_key) DO NOTHING`, [sourceKey, guestId, m.body || null]);
  }
  try {
    await q(`UPDATE crm.webhook_events SET status = 'processed', processed_at = now(), attempts = attempts + 1, last_attempt_at = now()
      WHERE provider = 'whatsapp' AND external_event_id IS NOT DISTINCT FROM $1`, [externalId]);
  } catch (e) { if (!e || !['42P01', '42703'].includes(e.code)) throw e; }
  return messages.length;
}

module.exports = { configured, verifyChallenge, signatureOk, readRawBody, inboundMessages, storeInbound };
