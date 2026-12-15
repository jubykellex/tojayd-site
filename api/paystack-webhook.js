// POST /api/paystack-webhook
// Verifies x-paystack-signature (HMAC SHA512 of the raw body), re-checks the transaction
// with Paystack, then marks the booking paid once.
'use strict';
const S = require('./_lib/server');
const { assertTestKey, verifySignature, verifyTransaction, readRaw } = require('./_lib/paystack');
const { settleSuccessfulCharge } = require('./_lib/settle');

async function handlePaystackWebhook(req, res, deps) {
  const secret = (deps && deps.secret) || process.env.PAYSTACK_SECRET_KEY;
  const key = assertTestKey(secret);
  if (!key.ok) return S.fail(res, 503, key.error);
  const raw = await readRaw(req);
  if (raw == null) return S.fail(res, 400, 'raw_body_required');
  const header = req.headers['x-paystack-signature'] || req.headers['X-Paystack-Signature'];
  if (!verifySignature(raw, header, secret)) return S.fail(res, 401, 'bad_signature');
  let event;
  try { event = JSON.parse(raw); } catch (e) { return S.fail(res, 400, 'bad_json'); }
  if (!event || event.event !== 'charge.success') return S.send(res, 200, { ok: true, ignored: true });
  const reference = event.data && event.data.reference;
  if (!reference) return S.fail(res, 400, 'no_reference');
  const verify = (deps && deps.verify) || (ref => verifyTransaction(ref, { secret }));
  let verified;
  try { verified = await verify(reference); }
  catch (e) { console.error('paystack verify', e.message); return S.fail(res, 502, 'paystack_verify'); }
  const q = (deps && deps.q) || require('./_lib/server').db();
  const result = await settleSuccessfulCharge(q, { verified, mail: deps && deps.mail, makeToken: deps && deps.makeToken });
  return S.send(res, result.status, result.body);
}

module.exports = (req, res) => handlePaystackWebhook(req, res, {});
module.exports.handlePaystackWebhook = handlePaystackWebhook;
module.exports.config = { api: { bodyParser: false } };
