// GET /api/file/?id=&exp=&sig=  short-lived signed link for an ID file.
// Used when the file is still stored in the database. Private blob files use a Vercel signed URL instead.
'use strict';
const crypto = require('crypto');
const S = require('./_lib/server');
const { fileSig } = require('./_lib/filesign');

module.exports = S.handler(async (req, res, q) => {
  if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 10) return S.fail(res, 503, 'admin_not_configured');
  const qs = S.query(req);
  const id = parseInt(qs.get('id'), 10) || 0;
  const exp = String(qs.get('exp') || '');
  const sig = String(qs.get('sig') || '');
  if (!id || !/^\d+$/.test(exp) || Date.now() > Number(exp)) return S.fail(res, 401, 'expired');
  const expect = fileSig(id, exp);
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return S.fail(res, 401, 'bad_signature');
  const rows = await q('SELECT mime, filename, data_b64, blob_url FROM guest_files WHERE id = $1', [id]);
  if (!rows[0]) return S.fail(res, 404, 'not_found');
  if (!rows[0].data_b64) return S.fail(res, 404, 'use_signed_url');
  res.statusCode = 200;
  res.setHeader('Content-Type', rows[0].mime);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(Buffer.from(rows[0].data_b64, 'base64'));
});
