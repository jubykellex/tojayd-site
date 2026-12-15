// POST /api/quote  { stay, checkIn, checkOut, guests, code? }
// The amount, if a browser sends one, is ignored.
'use strict';
const S = require('./_lib/server');
const { buildQuote } = require('./_lib/quote');
const { blockedNights } = require('./_lib/availability');

module.exports = S.handler(async (req, res, q) => {
  if (req.method !== 'POST') return S.fail(res, 405, 'method');
  const b = S.body(req);
  const stay = S.str(b.stay, 10);
  const checkIn = S.str(b.checkIn, 10);
  const checkOut = S.str(b.checkOut, 10);
  const guests = parseInt(b.guests, 10) || undefined;
  if (!stay || !S.isDate(checkIn) || !S.isDate(checkOut)) return S.fail(res, 400, 'missing_stay');
  let blocked;
  try { blocked = await blockedNights(q, checkIn, checkOut); }
  catch (e) {
    if (e.message === 'ics_unavailable') return S.fail(res, 503, 'availability_unavailable');
    throw e;
  }
  const quote = buildQuote({ stay, checkIn, checkOut, guests, code: b.code, blocked });
  return S.send(res, quote.ok ? 200 : (quote.error === 'unavailable' ? 409 : 400), quote);
});
