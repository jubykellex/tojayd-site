// WhatsApp Cloud API webhook helpers. Fail closed without credentials. Never send messages.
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
  if (!configured()) return false;
  const sig = String(header || '');
  if (!sig.startsWith('sha256=')) return false;
  const want = crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(sig.slice(7));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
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

async function storeInbound(q, messages) {
  let n = 0;
  for (const m of messages) {
    try {
      await q(`INSERT INTO whatsapp_inbox (wa_message_id, from_e164, body, raw_type) VALUES ($1,$2,$3,$4)
        ON CONFLICT (wa_message_id) DO NOTHING`, [m.id, m.from, m.body, m.type]);
      n++;
    } catch (e) { if (!e || e.code !== '42P01') throw e; }
  }
  return n;
}

module.exports = { configured, verifyChallenge, signatureOk, inboundMessages, storeInbound };
