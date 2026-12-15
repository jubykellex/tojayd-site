// One house, shared inventory. Every size includes the master suite, so any blocking
// booking closes those nights for every stay. Optional ICS feed (AVAILABILITY_ICS_URL)
// adds blocked nights. If that feed is configured and cannot be read, booking fails closed.
'use strict';

const BLOCKING = ['paid', 'id_submitted', 'verified', 'registered', 'confirmed', 'blocked'];

function iso(d) {
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  return String(d).slice(0, 10);
}

function addNights(set, checkIn, checkOut) {
  const a = Date.parse(iso(checkIn) + 'T00:00:00Z');
  const b = Date.parse(iso(checkOut) + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return;
  for (let t = a; t < b; t += 864e5) set.add(new Date(t).toISOString().slice(0, 10));
}

function unfold(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function parseIcs(text) {
  const events = [];
  const blocks = unfold(text).split('BEGIN:VEVENT').slice(1);
  for (const block of blocks) {
    const body = block.split('END:VEVENT')[0];
    if (/^STATUS:CANCELLED/im.test(body)) continue;
    const start = body.match(/^DTSTART(?:;[^:\n]+)?:(\d{8})/m);
    const end = body.match(/^DTEND(?:;[^:\n]+)?:(\d{8})/m);
    if (!start) continue;
    const s = start[1].slice(0, 4) + '-' + start[1].slice(4, 6) + '-' + start[1].slice(6, 8);
    let e = end ? end[1].slice(0, 4) + '-' + end[1].slice(4, 6) + '-' + end[1].slice(6, 8) : null;
    if (!e) {
      const next = new Date(Date.parse(s + 'T00:00:00Z') + 864e5);
      e = next.toISOString().slice(0, 10);
    }
    events.push({ start: s, end: e });
  }
  return events;
}

async function fetchIcs(url, fetchImpl) {
  const fetchFn = fetchImpl || fetch;
  let res;
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'text/calendar, text/plain' } });
  } catch (e) {
    const err = new Error('ics_unavailable');
    err.cause = e;
    throw err;
  }
  if (!res.ok) throw new Error('ics_unavailable');
  return res.text();
}

async function blockedNights(q, checkIn, checkOut, opts = {}) {
  const excludeId = opts.excludeId || 0;
  const rows = await q(
    `SELECT check_in, check_out FROM bookings
     WHERE check_in < $2::date AND check_out > $1::date AND id <> $4
       AND (status = ANY($3::text[]) OR (status = 'pending_payment' AND hold_expires_at > now()))`,
    [checkIn, checkOut, BLOCKING, excludeId]
  );
  const set = new Set();
  for (const row of rows) addNights(set, row.check_in, row.check_out);
  const icsUrl = opts.icsUrl !== undefined ? opts.icsUrl : process.env.AVAILABILITY_ICS_URL;
  if (icsUrl) {
    const text = await fetchIcs(icsUrl, opts.fetchImpl);
    for (const ev of parseIcs(text)) addNights(set, ev.start, ev.end);
  }
  return [...set];
}

module.exports = { BLOCKING, iso, addNights, parseIcs, fetchIcs, blockedNights };
