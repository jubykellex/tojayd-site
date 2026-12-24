// GET/POST /api/whatsapp/  Meta WhatsApp Cloud API webhook.
// Fail closed without WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET.
// Stores inbound messages only. Never sends a reply or any live message.
'use strict';
const S = require('./_lib/server');
const W = require('./_lib/whatsapp');

function raw(req) {
  return new Promise((ok, no) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
}

module.exports = async (req, res) => {
  if (!W.configured()) return S.fail(res, 503, 'whatsapp_not_configured');
  if (req.method === 'GET') {
    const v = W.verifyChallenge(S.query(req));
    if (!v.ok) return S.fail(res, v.status, v.error);
    res.statusCode = 200; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    return res.end(v.challenge);
  }
  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const q = S.db();
  if (!q) return S.fail(res, 503, 'not_configured');
  try {
    const body = await raw(req);
    if (!W.signatureOk(body, req.headers['x-hub-signature-256'])) return S.fail(res, 401, 'bad_signature');
    let payload = {}; try { payload = JSON.parse(body.toString('utf8')); } catch (e) {}
    await W.storeInbound(q, W.inboundMessages(payload));
    return S.send(res, 200, { ok: true });
  } catch (e) {
    console.error('whatsapp webhook', e && e.code || 'error');
    if (!res.headersSent) return S.fail(res, 500, 'server_error');
  }
};
