// GET /api/concierge/?k=KEY  Serve the guest-safe pocket concierge PDF when it has been placed in Vercel.
// Fail closed without CONCIERGE_GUIDE_KEY and CONCIERGE_GUIDE_PDF_B64. Not linked from public pages.
'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');

module.exports = async (req, res) => {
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
};
