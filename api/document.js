// GET /api/document/?b=TOKEN -> the signed registration / agreement as a PDF.
// Anyone holding the private link can open it (the guest, and the owner from the admin page).
'use strict';
const S = require('./_lib/server');
const G = require('./_lib/guest');
const { buildPdf } = require('./_lib/pdf');

module.exports = S.handler(async (req, res, q) => {
  const token = S.query(req).get('b');
  if (!S.validToken(token)) return S.fail(res, 400, 'bad_token');
  const inv = await G.getInvite(q, token);
  if (!inv || !['submitted', 'verified'].includes(inv.status)) return S.fail(res, 404, 'not_found');
  const pdf = await buildPdf(inv, await G.listFiles(q, inv.id));
  const name = 'Tojayd-agreement-TJ-' + inv.id + '.pdf';
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', (S.query(req).get('dl') ? 'attachment' : 'inline') + '; filename="' + name + '"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(pdf);
});
