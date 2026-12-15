// GET /api/availability/            -> { blocked: [YYYY-MM-DD nights], payOnline, testMode } for the next 12 months
// GET /api/availability/?ics=KEY    -> iCal of website bookings, for Airbnb, Booking.com and Vrbo to import
'use strict';
const S = require('./_lib/server');
const B = require('./_lib/booking');

module.exports = S.handler(async (req, res, q) => {
  const qs = S.query(req);
  if (qs.has('ics')) {
    if (qs.get('ics') !== await B.calKey(q)) return S.fail(res, 404, 'not_found');
    res.statusCode = 200; res.setHeader('Content-Type', 'text/calendar; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    return res.end(await B.ics(q));
  }
  const { set, feedsOk } = await B.blockedNights(q);
  const today = B.iso(new Date()), end = B.addDays(today, 400);
  const blocked = [...set].filter(n => n >= today && n <= end).sort();
  S.send(res, 200, { blocked, feedsOk, payOnline: B.payOn(), testMode: B.testMode(), holdMinutes: B.HOLD_MIN });
});
