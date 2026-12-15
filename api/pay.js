// POST /api/pay/ {stay, checkIn, checkOut, guests, name, email, phone, agree} -> { url } (Paystack checkout page)
// GET  /api/pay/?link=TOKEN -> a payment link's stay and agreed amount; POST {link, name, email, phone, agree} pays it
// GET  /api/pay/?ref=TJW-...  -> payment result, checked with Paystack, plus the guest registration link
'use strict';
const S = require('./_lib/server');
const B = require('./_lib/booking');

module.exports = S.handler(async (req, res, q) => {
  if (!B.payOn()) return S.fail(res, 503, 'payments_off');
  let r;
  if (req.method === 'GET' && S.query(req).get('link')) r = await B.linkView(q, S.query(req).get('link'));
  else if (req.method === 'GET') r = await B.confirm(q, S.query(req).get('ref') || S.query(req).get('reference'));
  else if (req.method === 'POST') {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'tojaydlagos.com');
    const origin = /^(www\.)?tojaydlagos\.com$|\.vercel\.app$|^localhost(:\d+)?$/.test(host) ? (host.startsWith('localhost') ? 'http://' : 'https://') + host : 'https://tojaydlagos.com';
    const b = S.body(req);
    r = b.link ? await B.startLink(q, b, origin) : await B.start(q, b, origin);
  } else return S.fail(res, 405, 'method');
  if (r.error) return S.send(res, r.status, { error: r.error, message: r.message });
  S.send(res, r.status, r.body);
});
