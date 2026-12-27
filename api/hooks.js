// Combined Hobby-plan entry for /api/whatsapp/, /api/enquiry/, /api/concierge/ and /api/reviews/.
// vercel.json rewrites those paths here so the deployment stays within 12 serverless functions.
// WhatsApp never sends. Concierge fails closed without a key and PDF. Enquiry capture is draft-only.
// Web Request handler: Vercel Node helpers parse application/json and can consume the signed bytes.
'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');
const W = require('./_lib/whatsapp');
const O = require('./_lib/ops');
const Rev = require('./_lib/reviews');

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function kindOf(url) {
  if (url.searchParams.get('kind')) return url.searchParams.get('kind');
  const path = String(url.pathname || '');
  if (path.includes('/whatsapp')) return 'whatsapp';
  if (path.includes('/enquiry')) return 'enquiry';
  if (path.includes('/concierge')) return 'concierge';
  if (path.includes('/reviews')) return 'reviews';
  return '';
}

async function whatsapp(request, url) {
  if (!W.configured()) return json(503, { error: 'whatsapp_not_configured' });
  if (request.method === 'GET') {
    const v = W.verifyChallenge(url.searchParams);
    if (!v.ok) return json(v.status, { error: v.error });
    return new Response(v.challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (request.method !== 'POST') return json(405, { error: 'method' });
  try {
    const raw = Buffer.from(await request.arrayBuffer());
    if (!raw.length) return json(401, { error: 'raw_body_unavailable' });
    if (!W.signatureOk(raw, request.headers.get('x-hub-signature-256'))) return json(401, { error: 'bad_signature' });
    const q = S.db();
    if (!q) return json(503, { error: 'not_configured' });
    let payload = {}; try { payload = JSON.parse(raw.toString('utf8')); } catch (e) {}
    await W.storeInbound(q, payload, true);
    return json(200, { ok: true });
  } catch (e) {
    console.error('whatsapp webhook', e && e.code || 'error');
    return json(500, { error: 'server_error' });
  }
}

async function enquiry(request) {
  const q = S.db();
  if (!q) return json(503, { error: 'not_configured' });
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    let body = {};
    try { body = JSON.parse(await request.text() || '{}'); } catch (e) { body = {}; }
    const r = await O.captureEnquiry(q, body);
    if (r.error) return json(r.status, { error: r.error });
    return json(200, { ok: true, id: r.body.id });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'server_error' });
  }
}

async function concierge(request, url) {
  if (request.method !== 'GET') return json(405, { error: 'method' });
  const key = process.env.CONCIERGE_GUIDE_KEY || '';
  const pdf = process.env.CONCIERGE_GUIDE_PDF_B64 || '';
  if (key.length < 16 || !pdf) return json(404, { error: 'not_found' });
  const got = String(url.searchParams.get('k') || '');
  const a = crypto.createHash('sha256').update(got).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!crypto.timingSafeEqual(a, b)) return json(404, { error: 'not_found' });
  let buf;
  try { buf = Buffer.from(pdf, 'base64'); } catch (e) { return json(404, { error: 'not_found' }); }
  if (buf.length < 8 || buf.slice(0, 4).toString() !== '%PDF') return json(404, { error: 'not_found' });
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="tojayd-concierge.pdf"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

async function fetchHandler(request) {
  const url = new URL(request.url);
  const kind = kindOf(url);
  if (kind === 'whatsapp') return whatsapp(request, url);
  if (kind === 'enquiry') return enquiry(request);
  if (kind === 'concierge') return concierge(request, url);
  if (kind === 'reviews') return Rev.handlePublic(request);
  return json(404, { error: 'not_found' });
}

module.exports = { fetch: fetchHandler };
