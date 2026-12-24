// POST /api/enquiry/  Store a website enquiry as a CRM lead and Day-3/Day-7 follow-up drafts.
// Draft-only: nothing is sent. Fail closed if the CRM tables are not applied yet.
'use strict';
const S = require('./_lib/server');
const O = require('./_lib/ops');

module.exports = S.handler(async (req, res, q) => {
  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const r = await O.captureEnquiry(q, S.body(req));
  if (r.error) return S.fail(res, r.status, r.error);
  return S.send(res, 200, { ok: true, id: r.body.id });
});
