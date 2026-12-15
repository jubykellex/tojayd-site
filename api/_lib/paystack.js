// Paystack, test mode only. A live secret is refused.
'use strict';
const crypto = require('crypto');

function assertTestKey(key) {
  const k = String(key || '');
  if (!k) return { ok: false, error: 'not_configured' };
  if (k.startsWith('sk_live') || k.startsWith('pk_live')) return { ok: false, error: 'live_key_refused' };
  if (!k.startsWith('sk_test') && !k.startsWith('pk_test')) return { ok: false, error: 'not_test_key' };
  return { ok: true };
}

function sign(raw, secret) {
  return crypto.createHmac('sha512', secret).update(raw).digest('hex');
}

function verifySignature(raw, header, secret) {
  const got = String(header || '');
  const expect = sign(typeof raw === 'string' ? raw : String(raw), secret);
  const a = Buffer.from(got);
  const b = Buffer.from(expect);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function initializeTransaction({ secret, payload, fetchImpl }) {
  const fetchFn = fetchImpl || fetch;
  const res = await fetchFn('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.status || !json.data) {
    const err = new Error('paystack_init');
    err.detail = json.message || res.status;
    throw err;
  }
  return json.data;
}

async function verifyTransaction(reference, { secret, fetchImpl }) {
  const fetchFn = fetchImpl || fetch;
  const res = await fetchFn('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
    headers: { Authorization: 'Bearer ' + secret }
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.status || !json.data) {
    const err = new Error('paystack_verify');
    err.detail = json.message || res.status;
    throw err;
  }
  return json.data;
}

function readRaw(req) {
  if (req.rawBody != null) return Promise.resolve(Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : String(req.rawBody));
  if (typeof req.body === 'string') return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
  if (req.body && typeof req.body === 'object') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

module.exports = { assertTestKey, sign, verifySignature, initializeTransaction, verifyTransaction, readRaw };
