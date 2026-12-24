// Combined Hobby-plan entry for /api/whatsapp/, /api/enquiry/ and /api/concierge/.
// vercel.json rewrites those paths here so the deployment stays within 12 serverless functions.
// WhatsApp never sends. Concierge fails closed without a key and PDF. Enquiry capture is draft-only.
'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');
const W = require('./_lib/whatsapp');
const O = require('./_lib/ops');


function kindOf(req) {
  const qs = S.query(req);
  if (qs.get('kind')) return qs.get('kind');
  const path = String(req.url || '');
  if (path.includes('/whatsapp')) return 'whatsapp';
  if (path.includes('/enquiry')) return 'enquiry';
  if (path.includes('/concierge')) return 'concierge';
  return '';
}

async function whatsapp(req, res) {
  if (!W.configured()) return S.fail(res, 503, 'whatsapp_not_configured');
  if (req.method === 'GET') {
    const v = W.verifyChallenge(S.query(req));
    if (!v.ok) return S.fail(res, v.status, v.error);
    res.statusCode = 200; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    return res.end(v.challenge);
  }
  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  try {
    // Read signed bytes before any helper touches req.body. Enquiry still uses S.body(), which may parse JSON.
    const body = await W.readRawBody(req);
    if (!body) return S.fail(res, 401, 'raw_body_unavailable');
    if (!W.signatureOk(body, req.headers['x-hub-signature-256'])) return S.fail(res, 401, 'bad_signature');
    const q = S.db();
    if (!q) return S.fail(res, 503, 'not_configured');
    let payload = {}; try { payload = JSON.parse(body.toString('utf8')); } catch (e) {}
    await W.storeInbound(q, payload, true);
    return S.send(res, 200, { ok: true });
  } catch (e) {
    console.error('whatsapp webhook', e && e.code || 'error');
    if (!res.headersSent) return S.fail(res, 500, 'server_error');
  }
}

async function enquiry(req, res) {
  return S.handler(async (req2, res2, q) => {
    if (req2.method !== 'POST') return S.fail(res2, 405, 'method');
    const r = await O.captureEnquiry(q, S.body(req2));
    if (r.error) return S.fail(res2, r.status, r.error);
    return S.send(res2, 200, { ok: true, id: r.body.id });
  })(req, res);
}

async function concierge(req, res) {
  if (req.method !== 'GET') return S.fail(res, 405, 'method');
  const key = process.env.CONCIERGE_GUIDE_KEY || '';
  const pdf = process.env.CONCIERGE_GUIDE_PDF_B64 || '';
  if (key.length < 16 || !pdf) return S.fail(res, 404, 'not_found');
  const got = String(S.query(req).get('k') || '');
  const a = crypto.createHash('sha256').update(got).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!crypto.timingSafeEqual(a, b)) return S.fail(res, 404, 'not_found');
  let buf;
  try { buf = Buffer.from(pdf, 'base64'); } catch (e) { return S.fail(res, 404, 'not_found'); }
  if (buf.length < 8 || buf.slice(0, 4).toString() !== '%PDF') return S.fail(res, 404, 'not_found');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="tojayd-concierge.pdf"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return res.end(buf);
}

module.exports = async (req, res) => {
  const kind = kindOf(req);
  if (kind === 'whatsapp') return whatsapp(req, res);
  if (kind === 'enquiry') return enquiry(req, res);
  if (kind === 'concierge') return concierge(req, res);
  return S.fail(res, 404, 'not_found');
};
