// POST /api/paystack/  Paystack webhook. Checks the signature, then confirms the payment with Paystack itself.
'use strict';
const S = require('./_lib/server');
const B = require('./_lib/booking');

function raw(req) {
  return new Promise((ok, no) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
}
module.exports = S.handler(async (req, res, q) => {
  if (req.method !== 'POST' || !B.payOn()) return S.fail(res, 405, 'method');
  const body = await raw(req);
  if (!B.signatureOk(body, req.headers['x-paystack-signature'])) return S.fail(res, 401, 'bad_signature');
  let ev = {}; try { ev = JSON.parse(body.toString('utf8')); } catch (e) {}
  if (ev.event === 'charge.success' && ev.data && /^TJW-/.test(ev.data.reference || '')) {
    const r = await B.confirm(q, ev.data.reference);
    if (r.status >= 500) return S.fail(res, r.status, r.error);   // settlement unavailable: answer 5xx so Paystack delivers the event again
  }
  S.send(res, 200, { ok: true });
});
