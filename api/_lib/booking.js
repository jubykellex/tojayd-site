// Direct bookings: availability, holds, Paystack checkout and confirmation.
// The house is listed as one unit on Airbnb, Booking.com and Vrbo, so any booking blocks every stay option.
'use strict';
const crypto = require('crypto');
const P = require('../../pricing.js');
const S = require('./server');

const HOLD_MIN = 30;                 // minutes a checkout holds the dates
const BLOCKING = `(status IN ('paid','confirmed','registered') OR (status = 'pending_payment' AND hold_until > now()))`;
const DAY = 864e5;
const iso = d => d.toISOString().slice(0, 10);
// The database driver returns DATE columns as Date objects; turn either form into YYYY-MM-DD.
const ds = v => v instanceof Date ? iso(v) : String(v).slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * DAY));

// ---- iCal feeds from the platforms (ICAL_FEEDS: comma-separated URLs, set in Vercel) ----
let feedCache = { at: 0, nights: new Set(), ok: true };
function parseIcs(text) {
  const out = [], lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT') { if (ev && ev.s && ev.e) out.push(ev); ev = null; }
    else if (ev) {
      const m = /^(DTSTART|DTEND)[^:]*:(\d{4})(\d{2})(\d{2})/.exec(l);
      if (m) ev[m[1] === 'DTSTART' ? 's' : 'e'] = `${m[2]}-${m[3]}-${m[4]}`;
    }
  }
  return out;
}
function nightsOf(s, e) { const r = []; for (let d = s; d < e && r.length < 400; d = addDays(d, 1)) r.push(d); return r; }

async function feedNights() {
  if (Date.now() - feedCache.at < 5 * 60e3) return feedCache;
  const urls = String(process.env.ICAL_FEEDS || '').split(',').map(s => s.trim()).filter(Boolean);
  const nights = new Set(); let ok = true;
  await Promise.all(urls.map(async u => {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Tojayd calendar sync)' }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error('http ' + r.status);
      parseIcs(await r.text()).forEach(ev => nightsOf(ev.s, ev.e).forEach(n => nights.add(n)));
    } catch (e) { ok = false; console.error('feed', e.message); }
  }));
  // If a feed fails, keep the last good nights as well, so a blip never opens booked dates.
  if (!ok) feedCache.nights.forEach(n => nights.add(n));
  feedCache = { at: Date.now(), nights, ok };
  return feedCache;
}

async function blockedNights(q, excludeId) {
  const f = await feedNights(), set = new Set(f.nights);
  const rows = await q(`SELECT check_in::text AS a, check_out::text AS b FROM bookings WHERE ${BLOCKING} AND check_out >= current_date AND id <> $1`, [excludeId || 0]);
  rows.forEach(r => nightsOf(r.a, r.b).forEach(n => set.add(n)));
  return { set, feedsOk: f.ok };
}
const clash = (set, a, b) => nightsOf(a, b).some(n => set.has(n));

// ---- Paystack ----
const payOn = () => /^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY || '');
const testMode = () => /^sk_test_/.test(process.env.PAYSTACK_SECRET_KEY || '');
async function paystack(path, init) {
  const r = await fetch('https://api.paystack.co' + path, Object.assign({}, init, {
    headers: { Authorization: 'Bearer ' + process.env.PAYSTACK_SECRET_KEY, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.status) throw new Error('paystack ' + r.status + ' ' + (j.message || ''));
  return j.data;
}
function signatureOk(raw, sig) {
  const want = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY || '').update(raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Start a checkout: price on the server, check the dates, hold them, open a Paystack payment.
async function start(q, b, origin) {
  const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10), guests = parseInt(b.guests, 10) || 1;
  const name = S.str(b.name, 120), email = S.str(b.email, 160).toLowerCase(), phone = S.str(b.phone, 40);
  if (!P.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut)) return { status: 400, error: 'missing_stay' };
  if (checkIn < iso(new Date())) return { status: 400, error: 'past_date' };
  if (name.length < 3 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.replace(/\D/g, '').length < 8) return { status: 400, error: 'missing_details' };
  if (!b.agree) return { status: 400, error: 'not_agreed' };
  const quote = P.quote(stay, checkIn, checkOut, guests);
  if (!quote.ok) return { status: 400, error: 'bad_quote', message: quote.error };
  if (quote.nights > 90) return { status: 400, error: 'too_long' };
  const recent = await q(`SELECT count(*)::int AS n FROM bookings WHERE channel = 'website' AND created_at > now() - interval '1 hour'`);
  if (recent[0].n >= 20) return { status: 429, error: 'busy' };

  const { set } = await blockedNights(q);
  if (clash(set, checkIn, checkOut)) return { status: 409, error: 'taken' };
  const ref = 'TJW-' + crypto.randomBytes(6).toString('hex').toUpperCase();
  const ins = await q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, currency, deposit, status, notes, email, phone, pay_ref, hold_until)
    VALUES ('website',$1,$2,$3,$4,$5,$6,'NGN',$7,'pending_payment',$8,$9,$10,$11, now() + interval '${HOLD_MIN} minutes') RETURNING id`,
    [stay, name, checkIn, checkOut, guests, quote.totalNgn, quote.depositNgn, `Website booking, ${quote.nights} nights`, email, phone, ref]);
  const id = ins[0].id;
  // Two people may reach this point together: the earlier hold wins.
  const earlier = await q(`SELECT 1 FROM bookings WHERE id < $1 AND ${BLOCKING} AND check_in < $3 AND check_out > $2 LIMIT 1`, [id, checkIn, checkOut]);
  if (earlier.length) {
    await q(`UPDATE bookings SET status = 'released' WHERE id = $1`, [id]); return { status: 409, error: 'taken' };
  }
  try {
    const d = await paystack('/transaction/initialize', { method: 'POST', body: JSON.stringify({
      email, amount: String(quote.totalNgn * 100), currency: 'NGN', reference: ref,
      callback_url: origin + '/book/confirmed/', channels: ['card', 'bank', 'ussd', 'bank_transfer'],
      metadata: { booking_id: id, cancel_action: origin + '/book/?stay=' + stay + '&checkin=' + checkIn + '&checkout=' + checkOut,
        custom_fields: [{ display_name: 'Stay', variable_name: 'stay', value: quote.stayName + ', ' + checkIn + ' to ' + checkOut }] } }) });
    return { status: 200, body: { url: d.authorization_url, ref, holdMinutes: HOLD_MIN } };
  } catch (e) {
    console.error(e.message); await q(`UPDATE bookings SET status = 'released' WHERE id = $1`, [id]);
    return { status: 502, error: 'payment_unavailable' };
  }
}

// Payment links: J sets the stay and an agreed amount in /admin/; the guest pays that amount.
async function createLink(q, b) {
  const stay = S.str(b.stay, 10), checkIn = S.str(b.checkIn, 10), checkOut = S.str(b.checkOut, 10), amount = Math.round(Number(b.amountNgn));
  if (!P.STAYS[stay] || !S.isDate(checkIn) || !S.isDate(checkOut) || checkOut <= checkIn) return { status: 400, error: 'missing_stay' };
  if (!(amount >= 100 && amount <= 50000000)) return { status: 400, error: 'bad_amount' };
  const token = S.newToken();
  const r = await q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, amount, currency, status, notes, link_token)
    VALUES ('website',$1,$2,$3,$4,$5,'NGN','payment_link',$6,$7) RETURNING id`,
    [stay, S.str(b.name, 120) || null, checkIn, checkOut, amount, 'Payment link' + (S.str(b.note, 200) ? ': ' + S.str(b.note, 200) : ''), token]);
  return { status: 200, body: { id: r[0].id, token } };
}
async function linkView(q, token) {
  if (!S.validToken(token)) return { status: 400, error: 'bad_token' };
  const bk = (await q(`SELECT * FROM bookings WHERE link_token = $1`, [token]))[0];
  if (!bk || bk.status === 'released') return { status: 404, error: 'not_found' };
  return { status: 200, body: { stay: P.STAYS[bk.stay_option].name, checkIn: ds(bk.check_in), checkOut: ds(bk.check_out),
    amountNgn: Number(bk.amount), name: bk.guest_name || '', paid: bk.status === 'paid', ref: bk.status === 'paid' ? bk.pay_ref : null, note: (bk.notes || '').replace(/^Payment link:? ?/, '').split(' | ')[0] } };
}
async function startLink(q, b, origin) {
  const v = await linkView(q, S.str(b.link, 40)); if (v.error) return v;
  if (v.body.paid) return { status: 409, error: 'already_paid' };
  const name = S.str(b.name, 120), email = S.str(b.email, 160).toLowerCase(), phone = S.str(b.phone, 40);
  if (name.length < 3 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.replace(/\D/g, '').length < 8) return { status: 400, error: 'missing_details' };
  if (!b.agree) return { status: 400, error: 'not_agreed' };
  const bk = (await q(`SELECT * FROM bookings WHERE link_token = $1`, [b.link]))[0];
  const { set } = await blockedNights(q, bk.id);
  if (clash(set, v.body.checkIn, v.body.checkOut)) return { status: 409, error: 'taken' };
  const ref = 'TJW-' + crypto.randomBytes(6).toString('hex').toUpperCase();   // a fresh Paystack reference per attempt
  await q(`UPDATE bookings SET pay_ref = $2, email = $3, phone = $4, guest_name = $5 WHERE id = $1`, [bk.id, ref, email, phone, name]);
  try {
    const d = await paystack('/transaction/initialize', { method: 'POST', body: JSON.stringify({
      email, amount: String(Number(bk.amount) * 100), currency: 'NGN', reference: ref, callback_url: origin + '/book/confirmed/',
      channels: ['card', 'bank', 'ussd', 'bank_transfer'], metadata: { booking_id: bk.id, cancel_action: origin + '/pay/?b=' + b.link,
        custom_fields: [{ display_name: 'Stay', variable_name: 'stay', value: v.body.stay + ', ' + v.body.checkIn + ' to ' + v.body.checkOut }] } }) });
    return { status: 200, body: { url: d.authorization_url, ref } };
  } catch (e) { console.error(e.message); return { status: 502, error: 'payment_unavailable' }; }
}

const refundReply = ref => ({ status: 200, body: { paid: false, refundDue: true, state: 'refund_due', ref } });

// Confirm a payment by asking Paystack directly (never trust the browser). Safe to run more than once.
async function confirm(q, ref) {
  if (!/^TJW-[0-9A-F]{12}$/.test(ref || '')) return { status: 400, error: 'bad_ref' };
  const rows = await q(`SELECT * FROM bookings WHERE pay_ref = $1`, [ref]);
  const bk = rows[0]; if (!bk) return { status: 404, error: 'not_found' };
  let justPaid = false;
  if (bk.status === 'refund_due') return refundReply(ref);
  if (bk.status !== 'paid') {
    const d = await paystack('/transaction/verify/' + encodeURIComponent(ref));
    if (d.status !== 'success') return { status: 200, body: { paid: false, state: d.status } };
    if (d.currency !== 'NGN' || Number(d.amount) !== Number(bk.amount) * 100) {
      await q(`UPDATE bookings SET notes = coalesce(notes,'') || $2 WHERE id = $1`, [bk.id, ` | Paystack amount mismatch: ${d.amount} ${d.currency}`]);
      return { status: 409, error: 'amount_mismatch' };
    }
    const { set } = await blockedNights(q, bk.id);
    const dead = bk.status === 'released' || bk.status === 'cancelled';
    const late = clash(set, ds(bk.check_in), ds(bk.check_out));
    if (dead || late) {
      // Money has arrived for dates we cannot give this guest: never confirm, tell J to refund.
      const why = dead ? `the booking was already ${bk.status}` : 'the 30-minute hold ran out and the dates now clash with another booking';
      const upr = await q(`UPDATE bookings SET status = 'refund_due', paid_at = now(), notes = coalesce(notes,'') || $2 WHERE id = $1 AND status NOT IN ('paid','refund_due') RETURNING id`,
        [bk.id, ` | REFUND: payment received but ${why}. Not confirmed; refund the guest.`]);
      if (upr.length) {
        const N = require('./notify'), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB'), a = ds(bk.check_in), b = ds(bk.check_out);
        await N.send(N.OWNER_TO(), `REFUND NEEDED: ${bk.guest_name || 'a guest'} paid ${ngn} but the booking is not confirmed`, { label: 'Refund needed', heading: `Refund ${ngn} to ${bk.guest_name || 'a guest'}`,
          lines: ['A payment arrived that we could not turn into a booking: ' + why + '. The guest has NOT been sent a confirmation or registration link.',
            N.details([['Stay', P.STAYS[bk.stay_option].name], ['Dates', a + ' to ' + b], ['Paid', ngn], ['Reference', bk.pay_ref], ['Guest', bk.guest_name], ['Email', bk.email], ['WhatsApp', bk.phone]]),
            'Please refund the guest in Paystack and message them.', N.button(N.SITE + '/admin/', 'Open admin')], sign: false });
      }
      return refundReply(ref);
    }
    const up = await q(`UPDATE bookings SET status = 'paid', paid_at = now() WHERE id = $1 AND status NOT IN ('paid','refund_due','released','cancelled') RETURNING id`, [bk.id]);
    justPaid = up.length > 0;
    if (!justPaid) {   // another delivery changed it first
      const cur = (await q(`SELECT status FROM bookings WHERE id = $1`, [bk.id]))[0];
      if (cur && cur.status === 'refund_due') return refundReply(ref);
    }
    bk.status = 'paid';
  }
  // Guest registration link, made once per paid booking.
  let inv = (await q(`SELECT token FROM guest_invites WHERE booking_id = $1 LIMIT 1`, [bk.id]))[0];
  if (!inv) {
    const t = S.newToken(), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB');
    await q(`INSERT INTO guest_invites (token, booking_id, stay_option, channel, check_in, check_out, guest_name_hint, guest_phone_hint, fee_text, deposit_text, payment_text, created_by)
      VALUES ($1,$2,$3,'direct',$4,$5,$6,$7,$8,$9,$10,'owner')`,
      [t, bk.id, bk.stay_option, bk.check_in, bk.check_out, bk.guest_name, bk.phone, ngn + ' for the stay, paid online',
        bk.deposit ? '₦' + Number(bk.deposit).toLocaleString('en-GB') + ', refundable, paid separately' : null, 'Paid online by Paystack, ref ' + bk.pay_ref]);
    inv = { token: t };
  }
  if (justPaid) {
    const N = require('./notify'), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB');
    const stayName = P.STAYS[bk.stay_option].name, a = ds(bk.check_in), b = ds(bk.check_out);
    const nice = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const kv = [['Stay', stayName], ['Check-in', nice(a) + ', from 2pm'], ['Check-out', nice(b) + ', by 11am'], ['Paid', ngn], ['Reference', bk.pay_ref]];
    await N.send(N.OWNER_TO(), `New paid booking: ${stayName}, ${a} to ${b} (${ngn})`, { label: 'New website booking', heading: `${bk.guest_name || 'A guest'} has paid ${ngn}`,
      lines: [N.details(kv.concat([['Guest', bk.guest_name], ['Email', bk.email], ['WhatsApp', bk.phone]])),
        'The dates are now blocked on the website calendar. The guest has been sent their registration link.',
        N.button(N.SITE + '/admin/', 'Open admin')], sign: false }, bk.email);
    if (bk.email) await N.send(bk.email, `Your Tojayd stay is confirmed: ${nice(a)}`, { label: 'Booking confirmed', photo: 'living-1-960.jpg',
      heading: `Thank you, ${(bk.guest_name || '').split(' ')[0] || 'and welcome'}. Your stay is booked.`,
      lines: ['Your payment has reached us. Here are your booking details:', N.details(kv),
        N.sub('One more step'), 'Please register your guests before you arrive. It takes about 5 minutes: your details, a photo of your passport or ID, and a signature on the house rules. We send the address and door code once it is done.',
        N.button(N.SITE + '/guest-details/?b=' + inv.token, 'Register your guests'),
        'Your ID is only used to confirm who is staying and is deleted 30 days after check-out. Questions? Reply to this email or message us on WhatsApp.'] }, 'tojaydlagos@gmail.com');
  }
  return { status: 200, body: { paid: true, ref: bk.pay_ref, stay: P.STAYS[bk.stay_option].name, checkIn: ds(bk.check_in),
    checkOut: ds(bk.check_out), amountNgn: Number(bk.amount), name: bk.guest_name, register: '/guest-details/?b=' + inv.token } };
}

// The calendar other platforms import: website bookings only.
// Kept in Neon site_settings ('calendar_key'), so the link survives password changes and can be rotated there.
async function calKey(q) {
  const r = await q(`SELECT value FROM site_settings WHERE key = 'calendar_key'`);
  if (r[0]) return r[0].value;
  const k = crypto.randomBytes(16).toString('hex');
  await q(`INSERT INTO site_settings (key, value) VALUES ('calendar_key', $1) ON CONFLICT (key) DO NOTHING`, [k]);
  return (await q(`SELECT value FROM site_settings WHERE key = 'calendar_key'`))[0].value;
}
async function ics(q) {
  const rows = await q(`SELECT id, check_in::text AS a, check_out::text AS b FROM bookings WHERE channel = 'website' AND ${BLOCKING} AND check_out >= current_date - 30`);
  const d = s => s.replace(/-/g, ''), now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tojayd Stays//Direct bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
    .concat(...rows.map(r => ['BEGIN:VEVENT', `UID:tojayd-${r.id}@tojaydlagos.com`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${d(r.a)}`, `DTEND;VALUE=DATE:${d(r.b)}`, 'SUMMARY:Tojayd direct booking', 'END:VEVENT']))
    .concat('END:VCALENDAR').join('\r\n') + '\r\n';
}

module.exports = { BLOCKING, createLink, linkView, startLink, parseIcs, nightsOf, blockedNights, clash, payOn, testMode, signatureOk, start, confirm, calKey, ics, HOLD_MIN, addDays, iso };
