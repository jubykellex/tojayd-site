// Direct bookings: availability, holds, Paystack checkout and confirmation.
// The house is listed as one unit on Airbnb, Booking.com and Vrbo, so any booking blocks every stay option.
'use strict';
const crypto = require('crypto');
const P = require('../../pricing.js');
const S = require('./server');

const FLOOR_NGN_PER_NIGHT = 105000;  // lowest nightly average a discounted website checkout may reach (env FLOOR_NGN_PER_NIGHT overrides)
const floorNgn = () => Number(process.env.FLOOR_NGN_PER_NIGHT) > 0 ? Number(process.env.FLOOR_NGN_PER_NIGHT) : FLOOR_NGN_PER_NIGHT;
const TEST_PRICE_NGN = 1000;
// Exactly VERCEL_ENV=preview, TEST_PRICE_OVERRIDE='1' and a Paystack TEST key. Any other value (production, development, unset, 'true', a live key) is off.
const testPriceOn = () => process.env.VERCEL_ENV === 'preview' && process.env.TEST_PRICE_OVERRIDE === '1' && /^sk_test_/.test(process.env.PAYSTACK_SECRET_KEY || '');
const HOLD_MIN = 30;               // minutes a checkout holds the dates
const BLOCKING = `(status IN ('paid','confirmed','registered') OR (status = 'pending_payment' AND hold_until > now()))`;
const DAY = 864e5;
const iso = d => d.toISOString().slice(0, 10);
// Today's date in Lagos (UTC+1, no daylight saving), so "past date" is judged the way a guest in Lagos sees it.
const todayLagos = () => iso(new Date(Date.now() + 36e5));
// The database driver returns DATE columns as Date objects; turn either form into YYYY-MM-DD.
const ds = v => v instanceof Date ? iso(v) : String(v).slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * DAY));

// ---- iCal feeds from the platforms (ICAL_FEEDS: comma-separated URLs, set in Vercel) ----
function parseIcs(text) {
  const out = [], lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT') { if (ev && ev.s && ev.e) out.push(ev); ev = null; }
    else if (ev) {
      const m = /^(DTSTART|DTEND)[^:]*:(\d{4})(\d{2})(\d{2})/.exec(l);
      if (m) ev[m[1] === 'DTSTART' ? 's' : 'e'] = `${m[2]}-${m[3]}-${m[4]}`;
      else if (/^UID:/i.test(l)) ev.uid = l.slice(4).trim();
    }
  }
  return out;
}
function nightsOf(s, e) { const r = []; for (let d = s; d < e && r.length < 400; d = addDays(d, 1)) r.push(d); return r; }
// Our own exported calendar must never be imported back into ICAL_FEEDS: that would echo website bookings into themselves.
function isOwnFeed(url) {
  try {
    const u = new URL(url);
    return /\/api\/availability\/?$/.test(u.pathname) && u.searchParams.has('ics');
  } catch (e) { return /\/api\/availability\/?\?[^#]*ics=/.test(String(url)); }
}
function isOwnUid(uid) { return /tojayd-|tojaydlagos\.com/i.test(String(uid || '')); }
function feedUrls() {
  return String(process.env.ICAL_FEEDS || '').split(',').map(s => s.trim()).filter(Boolean).filter(u => !isOwnFeed(u));
}

// Each feed is tracked on its own: when it last read fine, and the nights it gave then.
// Availability counts as confirmed only when EVERY feed read fine in the latest run and within FEED_MAX_AGE_MINUTES.
// With ICAL_FEEDS unset there is nothing to check, so it is confirmed (the old behaviour), EXCEPT in production (VERCEL_ENV=production),
// where a missing or empty list is a misconfiguration and fails closed: we cannot tell the dates are free.
//
// EMPTY-FEED GUARD. A feed that gave >= 1 night on its last good read and now returns a valid VCALENDAR with 0 events is SUSPECT (platforms
// sometimes serve an empty calendar by mistake): its previous nights stay blocked, checkout for dates touching them fails closed
// (availability_unconfirmed), a payment for them goes to refund_due with a CHECK note, and J is alerted once per episode. A feed that has ALWAYS
// been empty is not suspect. Events returning clears it (the nights are replaced as normal). A FAILED feed is unchanged: unconfirmed.
// State lives in memory per serverless instance, so a cold instance cannot know a feed had events until it sees a non-empty read, UNLESS it
// can load them: when a database query function is passed, each feed's future nights are also saved in site_settings under a key made from a
// hash of the feed URL ('feed_nights:<16 hex>', never the URL itself), and the alert lease under 'feed_alert:<16 hex>'. Trade-offs: one small
// write when a feed's nights change, one read per cold instance per empty feed, and a genuine mass cancellation keeps its dates paused until a
// platform event appears or the nights pass (J or the developer can delete the feed_nights key to clear it at once).
const feedState = new Map();   // url -> { lastOk: ms, nights: Set, suspect: bool, loaded: bool, persisted: string|undefined }
const memAlerts = new Map();   // feed hash -> { claimed: ms, done: bool }: the alert lease when site_settings is not available
let feedRun = { at: 0, ok: true };
const feedHash = u => crypto.createHash('sha256').update(u).digest('hex').slice(0, 16);
// FEED_MAX_AGE_MINUTES: default 30; non-numeric, non-finite or non-positive gives 30; anything else is clamped to 5..240.
const feedMaxAgeMin = () => { const n = Number(process.env.FEED_MAX_AGE_MINUTES); return Number.isFinite(n) && n > 0 ? Math.min(240, Math.max(5, n)) : 30; };
const isIcs = t => { const s = String(t).trim(); return s.startsWith('BEGIN:VCALENDAR') && s.includes('END:VCALENDAR'); };
function _resetFeeds() { feedState.clear(); memAlerts.clear(); feedRun = { at: 0, ok: true }; _resetGuard(); }

function feedView(urls) {
  const nights = new Set(), suspect = new Set(), today = todayLagos();   // last good nights of every feed stay in, so a blip never opens booked dates
  urls.forEach(u => { const f = feedState.get(u); if (!f) return; f.nights.forEach(n => { if (!f.suspect) nights.add(n); else if (n >= today) suspect.add(n); }); });
  return { nights, suspect, ok: feedRun.ok };
}

// Saved nights of a feed (future nights only), best effort. Returns a Set, or null when nothing is saved or site_settings is unavailable.
async function loadNights(q, h) {
  if (!q) return null;
  try {
    const r = await q(`SELECT value FROM site_settings WHERE key = $1`, ['feed_nights:' + h]);
    return r[0] ? new Set(JSON.parse(r[0].value)) : null;
  } catch (e) { console.error('feed state load', e && e.code || 'error'); return null; }
}
async function saveNights(q, h, st, wasSuspect) {
  memAlerts.delete(h);
  if (!q) return;
  const json = JSON.stringify([...st.nights].filter(n => n >= todayLagos()).sort());
  if (st.persisted === json && !wasSuspect) return;
  try {
    await q(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, ['feed_nights:' + h, json]);
    await q(`DELETE FROM site_settings WHERE key = $1`, ['feed_alert:' + h]);   // recovered: a later empty episode alerts again
    st.persisted = json;
  } catch (e) { console.error('feed state save', e && e.code || 'error'); }
}
// One alert per empty-feed episode, as a lease: claim, send, mark done; a failed send releases the claim; a claim older than the lease can be retaken.
async function alertEmptyFeed(q, h, idx, total, count) {
  const N = require('./notify'); if (!N.on()) return;
  const key = 'feed_alert:' + h, now = Date.now(), cutoff = now - LEASE_MIN * 60e3;
  let got = false, inDb = false;
  if (q) {
    try {
      got = (await q(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2
        WHERE (CASE WHEN site_settings.value LIKE 'claim:%' THEN substring(site_settings.value from 7)::bigint ELSE 9223372036854775807 END) < $3::bigint RETURNING key`,
        [key, 'claim:' + now, cutoff])).length > 0;
      inDb = true;
    } catch (e) { console.error('feed alert lease', e && e.code || 'error'); }
  }
  if (!inDb) { const m = memAlerts.get(h); got = !m || (!m.done && m.claimed < cutoff); if (got) memAlerts.set(h, { claimed: now, done: false }); }
  if (!got) return;
  let ok = false;
  try {
    ok = await N.send(N.OWNER_TO(), 'CHECK CALENDARS: a platform calendar suddenly shows no bookings', { label: 'Calendar check', heading: 'A calendar feed has gone empty',
      lines: [`Calendar feed ${idx + 1} of ${total} returned a valid but EMPTY calendar, although it listed bookings earlier. That is often a platform glitch, not real cancellations.`,
        `The ${count} upcoming night${count === 1 ? '' : 's'} it covered before stay blocked on the website, and checkouts or payments for those dates are paused (a payment would be held for refund and checked by you).`,
        'Please open the Booking.com, Vrbo and Airbnb calendars and check. It clears by itself once bookings show again. If they were genuinely cancelled and you want the dates open now, ask the developer to clear this saved state: feed_nights:' + h + '.',
        N.button(N.SITE + '/admin/', 'Open admin')], sign: false });
  } finally {
    try {
      if (inDb) { if (ok) await q(`UPDATE site_settings SET value = $2 WHERE key = $1`, [key, 'done:' + Date.now()]); else await q(`DELETE FROM site_settings WHERE key = $1`, [key]); }
      else if (ok) memAlerts.set(h, { claimed: now, done: true }); else memAlerts.delete(h);
    } catch (e) { console.error('feed alert mark', e && e.code || 'error'); }
  }
}

async function feedNights(q) {
  const urls = feedUrls();
  // Reuse the last run for up to 5 minutes (less if the max age is shorter), but only if it was clean: a failure is retried at once.
  if (feedRun.at && feedRun.ok && Date.now() - feedRun.at < Math.min(5, feedMaxAgeMin()) * 60e3) return feedView(urls);
  const okNow = new Set(), emptied = [];
  await Promise.all(urls.map(async (u, i) => {
    let text;
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Tojayd calendar sync)' }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error('http ' + r.status);
      text = await r.text();
      if (!isIcs(text)) throw new Error('not an iCalendar file');
    } catch (e) { console.error('feed #' + (i + 1), e.message); return; }   // never log the URL: it is a secret. A failed feed changes nothing but "not confirmed".
    const events = parseIcs(text).filter(ev => !isOwnUid(ev.uid));
    const nights = new Set(); events.forEach(ev => nightsOf(ev.s, ev.e).forEach(n => nights.add(n)));
    const prev = feedState.get(u), h = feedHash(u);
    if (nights.size) {
      const st = { lastOk: Date.now(), nights, events, suspect: false, loaded: true, persisted: prev && prev.persisted };
      feedState.set(u, st); await saveNights(q, h, st, !!(prev && prev.suspect));
    } else {
      // Valid calendar, no events. Suspect only if this feed is known to have had nights: in memory, or saved by another instance.
      let prior = prev && prev.nights.size ? prev.nights : null, loaded = !!(prev && prev.loaded);
      if (!prior && !loaded) { prior = await loadNights(q, h); loaded = !!q; }
      const future = prior ? [...prior].filter(n => n >= todayLagos()) : [];
      const suspect = future.length > 0;
      feedState.set(u, { lastOk: Date.now(), nights: prior || new Set(), events: (prev && prev.events) || [], suspect, loaded, persisted: prev && prev.persisted });
      if (suspect) emptied.push({ h, i, count: future.length });
    }
    okNow.add(u);
  }));
  for (const f of emptied) { try { await alertEmptyFeed(q, f.h, f.i, urls.length, f.count); } catch (e) { console.error('feed alert', e && e.code || 'error'); } }
  const now = Date.now();
  const unset = !urls.length && process.env.VERCEL_ENV === 'production';
  feedRun = { at: now, ok: !unset && urls.every(u => okNow.has(u) && now - feedState.get(u).lastOk <= feedMaxAgeMin() * 60e3) };
  return feedView(urls);
}

async function blockedNights(q, excludeId) {
  // solid = nights blocked for sure (confirmed feeds + database); suspect = nights only a suspect (suddenly empty) feed used to cover; set = both, for display.
  const f = await feedNights(q), solid = new Set(f.nights);
  const rows = await q(`SELECT check_in::text AS a, check_out::text AS b FROM bookings WHERE ${BLOCKING} AND check_out >= current_date AND id <> $1`, [excludeId || 0]);
  rows.forEach(r => nightsOf(r.a, r.b).forEach(n => solid.add(n)));
  try {
    const blocks = await q(`SELECT check_in::text AS a, check_out::text AS b FROM calendar_blocks WHERE released_at IS NULL AND check_out >= current_date`);
    blocks.forEach(r => nightsOf(r.a, r.b).forEach(n => solid.add(n)));
  } catch (e) { if (!e || e.code !== '42P01') throw e; }
  return { set: new Set([...solid, ...f.suspect]), solid, suspect: f.suspect, feedsOk: f.ok };
}
const clash = (set, a, b) => nightsOf(a, b).some(n => set.has(n));

// A failed or stale platform calendar means we cannot tell if the dates are free: refuse, never guess.
const UNCONFIRMED = () => ({ status: 503, error: 'availability_unconfirmed',
  message: "We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp." });

// ---- N1: runtime fail-closed guard for the bookings_no_overlap constraint ----
// The "two payments for the same nights" race is closed ONLY by that database constraint (settlement has no other re-check). If it is missing
// (migration not applied, or dropped by a rollback) or cannot be checked, checkout and settlement refuse with 503 instead of guessing.
// The answer is cached per serverless instance: 5 minutes when present, 30 seconds when missing (so applying the migration takes effect fast).
const GUARD_OK_MS = 5 * 60e3, GUARD_MISSING_MS = 30e3;
let guardState = null;   // { ok, at }
function _resetGuard() { guardState = null; }
async function constraintReady(q) {
  if (guardState && Date.now() - guardState.at < (guardState.ok ? GUARD_OK_MS : GUARD_MISSING_MS)) return guardState.ok;
  let ok = false;
  try { ok = (await q(`SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap' AND conrelid = 'bookings'::regclass`)).length > 0; }
  catch (e) { console.error('BOOKING SAFETY: constraint check failed (' + (e && e.code || 'error') + '); treating bookings_no_overlap as missing'); }
  if (!ok) console.error('BOOKING SAFETY: bookings_no_overlap is missing or could not be confirmed on bookings. Refusing checkout and settlement until it exists (db/migrations/2026-12-17_bookings_no_overlap.sql).');
  guardState = { ok, at: Date.now() };
  return ok;
}
const BOOKING_UNAVAILABLE = () => ({ status: 503, error: 'booking_unavailable',
  message: 'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.' });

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
  if (checkIn < todayLagos()) return { status: 400, error: 'past_date' };
  if (name.length < 3 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.replace(/\D/g, '').length < 8) return { status: 400, error: 'missing_details' };
  if (!b.agree) return { status: 400, error: 'not_agreed' };
  const quote = P.quote(stay, checkIn, checkOut, guests);
  if (!quote.ok) return { status: 400, error: 'bad_quote', message: quote.error };
  if (quote.nights > 90) return { status: 400, error: 'too_long' };
  // The floor guards discounts, not list rates: a stay whose list rate is already under it (master suite) is left alone.
  // Preview deployments only: charge N1,000 so the whole Paystack flow can be tried cheaply. Never active in production.
  const testPrice = testPriceOn(), totalNgn = testPrice ? TEST_PRICE_NGN : quote.totalNgn;
  if (!testPrice && P.STAYS[stay].ngn >= floorNgn() && quote.totalNgn < floorNgn() * quote.nights) return { status: 409, error: 'below_floor' };
  if (!(await constraintReady(q))) return BOOKING_UNAVAILABLE();
  const recent = await q(`SELECT count(*)::int AS n FROM bookings WHERE channel = 'website' AND created_at > now() - interval '1 hour'`);
  if (recent[0].n >= 20) return { status: 429, error: 'busy' };

  const { solid, suspect, feedsOk } = await blockedNights(q);
  if (!feedsOk) return UNCONFIRMED();
  if (clash(solid, checkIn, checkOut)) return { status: 409, error: 'taken' };
  if (clash(suspect, checkIn, checkOut)) return UNCONFIRMED();   // a feed that covered these nights went suddenly empty: cannot tell they are free
  const ref = 'TJW-' + crypto.randomBytes(6).toString('hex').toUpperCase();
  const ins = await q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, currency, deposit, status, notes, email, phone, pay_ref, hold_until)
    VALUES ('website',$1,$2,$3,$4,$5,$6,'NGN',$7,'pending_payment',$8,$9,$10,$11, now() + interval '${HOLD_MIN} minutes') RETURNING id`,
    [stay, name, checkIn, checkOut, guests, totalNgn, quote.depositNgn, `Website booking, ${quote.nights} nights` + (testPrice ? ' | TEST PRICE (preview override)' : ''), email, phone, ref]);
  const id = ins[0].id;
  // Two people may reach this point together: the earlier hold wins.
  const earlier = await q(`SELECT 1 FROM bookings WHERE id < $1 AND ${BLOCKING} AND check_in < $3 AND check_out > $2 LIMIT 1`, [id, checkIn, checkOut]);
  if (earlier.length) {
    await q(`UPDATE bookings SET status = 'released' WHERE id = $1`, [id]); return { status: 409, error: 'taken' };
  }
  try {
    const d = await paystack('/transaction/initialize', { method: 'POST', body: JSON.stringify({
      email, amount: String(totalNgn * 100), currency: 'NGN', reference: ref,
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
  if (!(await constraintReady(q))) return BOOKING_UNAVAILABLE();
  const bk = (await q(`SELECT * FROM bookings WHERE link_token = $1`, [b.link]))[0];
  const { solid, suspect, feedsOk } = await blockedNights(q, bk.id);
  if (!feedsOk) return UNCONFIRMED();
  if (clash(solid, v.body.checkIn, v.body.checkOut)) return { status: 409, error: 'taken' };
  if (clash(suspect, v.body.checkIn, v.body.checkOut)) return UNCONFIRMED();
  const ref = 'TJW-' + crypto.randomBytes(6).toString('hex').toUpperCase();   // a fresh Paystack reference per attempt
  // Keep EVERY reference: a guest may pay on an earlier Paystack page after opening the link again (H2). bookings.pay_ref holds the latest one.
  // Deploy safety: until db/migrations/2026-12-17_booking_pay_refs.sql is applied the table is missing (42P01); checkout then works as before.
  await recordPayRef(q, ref, bk.id);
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

const CHECK_NOTE = 'REFUND/CHECK: availability could not be confirmed (calendar feed unavailable)';
const EMPTY_FEED_NOTE = 'REFUND/CHECK: availability could not be confirmed (a calendar feed that listed these dates now shows none)';
const SETTLED = ['paid', 'confirmed', 'registered'];   // the statuses covered by the bookings_no_overlap exclusion constraint
const SETTLED_SQL = SETTLED.map(s => `'${s}'`).join(',');

let settlePause = ms => new Promise(r => setTimeout(r, ms));   // tests swap this out; no args restores the real timer
function _setSettlePause(fn) { settlePause = fn || (ms => new Promise(r => setTimeout(r, ms))); }
const SETTLE_MAX_ATTEMPTS = 5;   // settlement UPDATE: 1 attempt + 4 retries on a deadlock / serialization failure
// 40P01 deadlock_detected / 40001 serialization_failure: Postgres aborted the statement; nothing was changed.
const isRetryableDbError = e => !!e && (e.code === '40P01' || e.code === '40001');
// Postgres raises SQLSTATE 23P01 (exclusion_violation) when the guarded UPDATE to 'paid' would overlap another settled stay.
// Only that constraint counts as a clash; any other database error is a real failure and must not be mistaken for one.
const isOverlapViolation = e => !!e && (e.code === '23P01' || e.constraint === 'bookings_no_overlap' || /bookings_no_overlap/.test(String(e.message || '')));
const missing = (e, code) => !!e && e.code === code;   // 42P01 undefined_table, 42703 undefined_column: a migration is not applied yet

// Payment-link references (H2): every reference is recorded, so a payment on an earlier attempt still finds its booking.
async function recordPayRef(q, ref, bookingId) {
  try { await q(`INSERT INTO booking_pay_refs (ref, booking_id) VALUES ($1, $2) ON CONFLICT (ref) DO NOTHING`, [ref, bookingId]); }
  catch (e) { if (!missing(e, '42P01')) throw e; }   // table not created yet: bookings.pay_ref alone, as before
}
async function findByRef(q, ref) {
  const rows = await q(`SELECT * FROM bookings WHERE pay_ref = $1`, [ref]);
  if (rows[0]) return rows[0];
  try { return (await q(`SELECT b.* FROM booking_pay_refs r JOIN bookings b ON b.id = r.booking_id WHERE r.ref = $1`, [ref]))[0] || null; }
  catch (e) { if (missing(e, '42P01')) return null; throw e; }
}

// Owner alerts (refund needed, extra payment) are sent once, using a LEASE so a crash can never lose one:
//   claimed col = when a worker took the right to send. Set before sending.
//   done col    = set after the send succeeded. A row with done set is never claimed again, so a successful send is never repeated.
//   A claim with no done mark is re-claimable once it is older than LEASE_MIN minutes (the process died between claim and send).
//   A send that fails (or returns false) releases the claim at once, so the next delivery retries without waiting for the lease.
// Deploy safety, newest to oldest schema: lease (claimed + done columns) -> claim-once (claimed column only: a crashed claim is not retried)
// -> none (no columns: the call that changed the booking sends, when t.fallbackSend). Migration: 2026-12-17b_alert_leases.sql.
// Returns true only when THIS call sent the alert.
const LEASE_MIN = 10;
async function alertOnce(q, t, send) {
  const claimLease = `UPDATE ${t.table} SET ${t.claimed} = now() WHERE ${t.keyCol} = $1${t.where} AND ${t.done} IS NULL AND (${t.claimed} IS NULL OR ${t.claimed} < now() - interval '${LEASE_MIN} minutes') RETURNING ${t.keyCol}`;
  const claimOnce = `UPDATE ${t.table} SET ${t.claimed} = now() WHERE ${t.keyCol} = $1${t.where} AND ${t.claimed} IS NULL RETURNING ${t.keyCol}`;
  let mode = 'lease', got;
  try { got = (await q(claimLease, [t.key])).length > 0; }
  catch (e) {
    if (!missing(e, '42703')) throw e;
    mode = 'once';
    try { got = (await q(claimOnce, [t.key])).length > 0; }
    catch (e2) {
      if (!missing(e2, '42703') || !t.fallbackSend) throw e2;
      return t.changedNow ? !!(await send()) : false;   // no columns at all: the old behaviour, one alert from the call that made the change
    }
  }
  if (!got) return false;
  let ok = false;
  try { ok = await send(); } finally { if (!ok) await q(`UPDATE ${t.table} SET ${t.claimed} = NULL WHERE ${t.keyCol} = $1`, [t.key]); }
  if (ok && mode === 'lease') {
    // The email is out. If this mark fails, do not fail the delivery or release the claim: the worst case is a repeat after the lease.
    // N6: say so loudly (table and column names and the error code only, no personal data), because it means one repeat email.
    try { await q(`UPDATE ${t.table} SET ${t.done} = now() WHERE ${t.keyCol} = $1`, [t.key]); }
    catch (e) { console.error(`ALERT DONE MARK FAILED on ${t.table}.${t.done} (${e && e.code || 'error'}): the email WAS sent. Expect ONE repeat of it after the ${LEASE_MIN}-minute lease.`); }
  }
  return !!ok;
}

// Money arrived but the booking cannot stand: record it, alert J once, tell the guest nothing and make no invite.
// Only unsettled bookings move to refund_due, so repeats do nothing. pay_ref is set to the reference that was paid, so a retry of
// the same reference is recognised. The alert is a lease on refund_alert_sent_at / refund_alert_done_at (see alertOnce).
async function refundDue(q, bk, note, why, action, ref) {
  const upr = await q(`UPDATE bookings SET status = 'refund_due', paid_at = now(), notes = coalesce(notes,'') || $2, pay_ref = coalesce($3, pay_ref)
    WHERE id = $1 AND status NOT IN ('paid','confirmed','registered','refund_due') RETURNING id`, [bk.id, note, ref || null]);
  await sendRefundAlert(q, bk, why, action, upr.length > 0, ref);
  return refundReply(ref || bk.pay_ref);
}
async function sendRefundAlert(q, bk, why, action, changedNow, ref) {
  const send = async () => {
    const N = require('./notify'), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB'), a = ds(bk.check_in), b = ds(bk.check_out);
    return N.send(N.OWNER_TO(), `REFUND NEEDED: ${bk.guest_name || 'a guest'} paid ${ngn} but the booking is not confirmed`, { label: 'Refund needed', heading: `Refund ${ngn} to ${bk.guest_name || 'a guest'}`,
      lines: ['A payment arrived that we could not turn into a booking: ' + why + ' The guest has NOT been sent a confirmation or registration link.',
        N.details([['Stay', P.STAYS[bk.stay_option].name], ['Dates', a + ' to ' + b], ['Paid', ngn], ['Reference', ref || bk.pay_ref], ['Guest', bk.guest_name], ['Email', bk.email], ['WhatsApp', bk.phone]]),
        action, N.button(N.SITE + '/admin/', 'Open admin')], sign: false });
  };
  await alertOnce(q, { table: 'bookings', keyCol: 'id', key: bk.id, where: " AND status = 'refund_due'", claimed: 'refund_alert_sent_at', done: 'refund_alert_done_at', fallbackSend: true, changedNow }, send);
}

// A second payment on a different reference for a booking that is already settled (or already refund_due): never un-confirm it, tell J once to refund the extra payment.
async function extraPayment(q, bk, ref) {
  const why = `a second payment (reference ${ref}) arrived for a booking that was already paid or refunded under reference ${bk.pay_ref}.`;
  const note = ` | EXTRA PAYMENT ${ref}: second payment for this booking; refund it.`;
  const sent = await alertOnce(q, { table: 'booking_pay_refs', keyCol: 'ref', key: ref, where: '', claimed: 'duplicate_flagged_at', done: 'duplicate_alert_done_at' },
    async () => {
      const N = require('./notify'), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB');
      return N.send(N.OWNER_TO(), `REFUND NEEDED: second payment of ${ngn} from ${bk.guest_name || 'a guest'}`, { label: 'Refund needed', heading: `Refund a second payment of ${ngn}`,
        lines: ['The same booking was paid twice, on two different Paystack references: ' + why + ' The booking itself stays confirmed.',
          N.details([['Stay', P.STAYS[bk.stay_option].name], ['Dates', ds(bk.check_in) + ' to ' + ds(bk.check_out)], ['Extra payment', ngn], ['Extra reference', ref], ['Booking reference', bk.pay_ref], ['Guest', bk.guest_name], ['Email', bk.email], ['WhatsApp', bk.phone]]),
          'Please refund the extra payment in Paystack.', N.button(N.SITE + '/admin/', 'Open admin')], sign: false });
    });
  if (sent) await q(`UPDATE bookings SET notes = coalesce(notes,'') || $2 WHERE id = $1`, [bk.id, note]);
}

// Confirm a payment by asking Paystack directly (never trust the browser). Safe to run more than once.
// The database enforces "no two settled stays overlap" (bookings_no_overlap), so the UPDATE to 'paid' is the single point of decision:
// there is no separate re-check that a crash or an ordering tie could skip.
async function confirm(q, ref) {
  if (!/^TJW-[0-9A-F]{12}$/.test(ref || '')) return { status: 400, error: 'bad_ref' };
  const bk = await findByRef(q, ref); if (!bk) return { status: 404, error: 'not_found' };
  let justPaid = false;
  const settled = SETTLED.includes(bk.status);
  if (bk.status === 'refund_due' && bk.pay_ref === ref) {
    if (!bk.refund_alert_done_at) await sendRefundAlert(q, bk, 'the booking could not be confirmed (see the booking notes).', 'Please refund the guest in Paystack and message them.', false, ref);
    return refundReply(ref);
  }
  if (!(settled && bk.pay_ref === ref)) {
    const d = await paystack('/transaction/verify/' + encodeURIComponent(ref));
    if (d.status !== 'success') return { status: 200, body: { paid: false, state: d.status } };
    if (d.currency !== 'NGN' || Number(d.amount) !== Number(bk.amount) * 100) {
      await q(`UPDATE bookings SET notes = coalesce(notes,'') || $2 WHERE id = $1`, [bk.id, ` | Paystack amount mismatch: ${d.amount} ${d.currency}`]);
      return { status: 409, error: 'amount_mismatch' };
    }
    // Another reference already settled (or refunded) this booking: this is a second payment.
    if (bk.pay_ref !== ref && (settled || bk.status === 'refund_due')) return extraPaymentReply(q, bk, ref);
    const { solid, suspect, feedsOk } = await blockedNights(q, bk.id);
    const dead = bk.status === 'released' || bk.status === 'cancelled';
    const late = clash(solid, ds(bk.check_in), ds(bk.check_out));
    const suspectHit = clash(suspect, ds(bk.check_in), ds(bk.check_out));   // a feed that covered these nights went suddenly empty
    if (dead || late) {
      // Money has arrived for dates we cannot give this guest: never confirm, tell J to refund.
      const why = dead ? `the booking was already ${bk.status}` : 'the 30-minute hold ran out and the dates now clash with another booking';
      return refundDue(q, bk, ` | REFUND: payment received but ${why}. Not confirmed; refund the guest.`, why + '.', 'Please refund the guest in Paystack and message them.', ref);
    }
    if (suspectHit && feedsOk) {
      return refundDue(q, bk, ' | ' + EMPTY_FEED_NOTE, 'availability could not be confirmed because a calendar that listed these dates now shows no bookings at all.',
        'Please check the Booking.com, Vrbo and Airbnb calendars for these dates. If they are free, confirm the booking manually; if not, refund the guest in Paystack and message them.', ref);
    }
    if (!feedsOk) {
      // A platform calendar failed, timed out or is stale: we cannot tell the dates are free, so never confirm on a guess.
      return refundDue(q, bk, ' | ' + CHECK_NOTE, 'availability could not be confirmed because a calendar feed was unavailable.',
        'Please check the Booking.com, Vrbo and Airbnb calendars for these dates. If they are free, confirm the booking manually; if not, refund the guest in Paystack and message them.', ref);
    }
    // Never mark a booking paid unless the database can refuse an overlapping one. Nothing is changed: Paystack retries the webhook,
    // and the guest's return page keeps asking until it is created.
    if (!(await constraintReady(q))) return BOOKING_UNAVAILABLE();
    // One statement, one round trip. The transaction-scoped advisory lock (released at the statement's COMMIT/ROLLBACK, so safe behind PgBouncer
    // transaction pooling) makes concurrent settlements enter the GiST exclusion check one at a time: a loser gets 23P01 at once instead of
    // deadlocking for deadlock_timeout (1s) per contender. It does not replace bookings_no_overlap, which still checks every UPDATE.
    const settle = () => q(`WITH _lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(84797465))
      UPDATE bookings SET status = 'paid', paid_at = now(), pay_ref = $2
      WHERE id = $1 AND status NOT IN ('paid','confirmed','registered','refund_due','released','cancelled') AND EXISTS (SELECT 1 FROM _lock)
      RETURNING id`, [bk.id, ref]);
    // Another settled stay got these nights first (the database refused ours): refund, never confirm.
    const clashRefund = () => {
      const why = 'another booking for the same dates was confirmed at the same moment';
      return refundDue(q, bk, ` | REFUND: payment received but ${why}. Not confirmed; refund the guest.`, why + '.', 'Please refund the guest in Paystack and message them.', ref);
    };
    // Two or more overlapping payments at the same moment can make Postgres abort a settlement UPDATE with a deadlock (40P01) or serialization
    // failure (40001) while it checks the exclusion constraint. The aborted statement rolled back, so retrying is safe. With 3+ contenders a
    // single retry can hit another deadlock while the others still resolve theirs, so retry a few times with a jittered exponential pause that
    // staggers the victims. Only the guarded UPDATE can mark a booking paid; the retry then either succeeds or meets the constraint (23P01).
    let up, exhausted = null;
    for (let attempt = 1; attempt <= SETTLE_MAX_ATTEMPTS; attempt++) {
      try { up = await settle(); break; }
      catch (e) {
        // Retryable first, so a deadlock is never read as a clash by its message alone.
        if (isRetryableDbError(e)) {
          console.error('settlement UPDATE aborted (SQLSTATE ' + e.code + ') on attempt ' + attempt + ' of ' + SETTLE_MAX_ATTEMPTS);
          if (attempt === SETTLE_MAX_ATTEMPTS) { exhausted = e; break; }
          // Exponential backoff with wide jitter. The victims of one deadlock round abort roughly deadlock_timeout apart (tens of ms), so a pause
          // shorter than that gap lets an early victim re-enter while a later one is still waiting, and the two ping-pong. Retry 1 (80-159 ms)
          // already clears that gap. Total over 4 retries: 1200-1756 ms, well inside a serverless timeout.
          const base = 80 * (1 << (attempt - 1));                                   // 80, 160, 320, 640 ms
          const jitter = Math.floor(Math.random() * (40 + 40 * attempt));           // 0-79, 0-119, 0-159, 0-199 ms
          await settlePause(base + jitter);
          continue;
        }
        if (isOverlapViolation(e)) return clashRefund();
        throw e;
      }
    }
    if (exhausted) {
      // Every attempt was aborted. Do not guess: only an already-settled overlapping stay (the exact predicate of bookings_no_overlap) is a clash.
      //   id <> $1                                   the booking never overlaps itself
      //   status in the SETTLED list                 the constraint's WHERE predicate (paid, confirmed, registered)
      //   daterange(..., '[)') && daterange(...,'[)') half-open overlap, so a stay ending the day another starts does not clash
      //   no stay_option filter                      house-wide, like the constraint
      let clashing;
      try {
        clashing = await q(`SELECT 1 FROM bookings
          WHERE id <> $1
            AND status IN (${SETTLED_SQL})
            AND daterange(check_in, check_out, '[)') && daterange($2::date, $3::date, '[)')
          LIMIT 1`, [bk.id, ds(bk.check_in), ds(bk.check_out)]);
      } catch (e) {
        if (!isRetryableDbError(e)) throw e;
        clashing = null;
      }
      if (clashing && clashing.length) return clashRefund();
      // No settled overlap (or we could not look): an unrelated deadlock must not mark a valid booking refund_due. Nothing is changed
      // (pending_payment): answer 5xx so Paystack redelivers the webhook, and the return page keeps the WhatsApp fallback. SQLSTATE only, no personal data.
      console.error('settlement UPDATE aborted on all ' + SETTLE_MAX_ATTEMPTS + ' attempts (SQLSTATE ' + exhausted.code + '), ' + (clashing ? 'no settled overlap found' : 'overlap lookup also aborted') + ': failing closed, booking left pending_payment');
      return { status: 503, error: 'settlement_pending' };
    }
    justPaid = up.length > 0;
    if (!justPaid) {   // the row changed between our read and the UPDATE: look again, and only report paid if it really is
      const cur = (await q(`SELECT status, pay_ref FROM bookings WHERE id = $1`, [bk.id]))[0] || {};
      if (cur.status === 'refund_due') return cur.pay_ref === ref ? (await sendRefundAlert(q, bk, 'the booking could not be confirmed (see the booking notes).', 'Please refund the guest in Paystack and message them.', false, ref), refundReply(ref)) : extraPaymentReply(q, Object.assign({}, bk, { pay_ref: cur.pay_ref }), ref);
      if (cur.status === 'released' || cur.status === 'cancelled') {
        const why = `the booking was already ${cur.status}`;
        return refundDue(q, bk, ` | REFUND: payment received but ${why}. Not confirmed; refund the guest.`, why + '.', 'Please refund the guest in Paystack and message them.', ref);
      }
      if (SETTLED.includes(cur.status)) { if (cur.pay_ref !== ref) return extraPaymentReply(q, Object.assign({}, bk, { pay_ref: cur.pay_ref }), ref); }
      else return { status: 503, error: 'settlement_pending' };   // cannot tell what state it is in: never report paid, let Paystack retry
    }
    bk.status = 'paid'; bk.pay_ref = ref;
  }
  return settledReply(q, bk, justPaid);
}
async function extraPaymentReply(q, bk, ref) {
  await extraPayment(q, bk, ref);
  const settled = SETTLED.includes(bk.status);
  if (!settled) return refundReply(ref);
  return settledReply(q, bk, false);
}

// One invite per booking, even when two deliveries get here together. Migration 2026-12-17b_guest_invites_unique_booking.sql adds a unique index on
// guest_invites(booking_id): the losing INSERT does nothing (ON CONFLICT DO NOTHING) and both calls read back the same surviving token.
// Before that migration is applied the code still works; only a truly simultaneous pair could then leave a second row.
function buildGuestInviteUrl({ siteUrl, token, bookingRef, stayOption, checkIn, checkOut }) {
  const base = String(siteUrl || process.env.SITE_URL || process.env.URL || 'https://tojaydlagos.com').replace(/\/+$/, '');
  const params = new URLSearchParams();
  if (/^TJW-[0-9A-F]{12}$/.test(String(bookingRef || ''))) params.set('ref', bookingRef);
  if (/^(entire|three|two|master)$/.test(String(stayOption || ''))) params.set('stay', stayOption);
  if (S.isDate(checkIn)) params.set('in', checkIn);
  if (S.isDate(checkOut)) params.set('out', checkOut);
  params.set('via', 'direct');
  params.set('b', String(token || ''));
  return base + '/guest-details/?' + params.toString();
}
async function ensureInvite(q, bk) {
  const pick = async () => (await q(`SELECT token FROM guest_invites WHERE booking_id = $1 ORDER BY id LIMIT 1`, [bk.id]))[0];
  let inv = await pick();
  if (!inv) {
    const t = S.newToken(), ngn = '₦' + Number(bk.amount).toLocaleString('en-GB');
    await q(`INSERT INTO guest_invites (token, booking_id, stay_option, channel, check_in, check_out, guest_name_hint, guest_phone_hint, fee_text, deposit_text, payment_text, created_by)
      VALUES ($1,$2,$3,'direct',$4,$5,$6,$7,$8,$9,$10,'owner') ON CONFLICT DO NOTHING`,
      [t, bk.id, bk.stay_option, bk.check_in, bk.check_out, bk.guest_name, bk.phone, ngn + ' for the stay, paid online',
        bk.deposit ? '₦' + Number(bk.deposit).toLocaleString('en-GB') + ', refundable, paid separately' : null, 'Paid online by Paystack, ref ' + bk.pay_ref]);
    inv = await pick() || { token: t };
  }
  return inv;
}

// The booking is paid: make the guest's registration link (once) and make sure the confirmation emails go out.
async function settledReply(q, bk, justPaid) {
  const inv = await ensureInvite(q, bk);
  // Phase 1 hooks are additive and best effort: an unapplied migration must never change the settled payment response.
  const register = buildGuestInviteUrl({ siteUrl: process.env.SITE_URL || process.env.URL, token: inv.token, bookingRef: bk.pay_ref,
    stayOption: bk.stay_option, checkIn: ds(bk.check_in), checkOut: ds(bk.check_out) });
  try { await require('./beds24').syncBookingToBeds24(q, bk); } catch (_) {}
  try { await require('./guest-messages').enqueueBookingMessages(q, bk, inv); } catch (_) {}
  // A failure here must never hide the booking from a guest who has paid: log it (no personal data) and let the next delivery or the cron retry.
  try { await sendConfirmation(q, bk, inv, justPaid); } catch (e) { console.error('confirmation emails', e && e.code || 'error'); }
  return { status: 200, body: { paid: true, ref: bk.pay_ref, stay: P.STAYS[bk.stay_option].name, checkIn: ds(bk.check_in),
    checkOut: ds(bk.check_out), amountNgn: Number(bk.amount), name: bk.guest_name, register } };
}

// N2: the owner "New paid booking" alert and the guest confirmation, as ONE lease (see alertOnce) on bookings.confirmation_sent_at / confirmation_done_at.
//   * A crash after "paid" is repaired by the next delivery (webhook retry or the guest's return page) and by the daily cron, for bookings paid in the last 7 days.
//   * Only settled bookings are claimed (never refund_due, released, cancelled or pending), and the done mark means a successful send is not repeated.
//   * Done means the owner alert went out and, when the guest left an email, the guest email too. A guest with no email: the owner alert alone completes it.
//   * If either send fails the claim is released and BOTH are tried again next time (so the owner may see a second alert after a guest-email failure).
//   * Deploy safety: until 2026-12-17c_confirmation_sent.sql is applied (42703) it falls back to the old behaviour: emails only from the call that settled it.
//   * Without RESEND_API_KEY nothing is sent and nothing is claimed.
const CONFIRM_WINDOW_MS = 7 * 864e5;
async function sendConfirmation(q, bk, inv, justPaid) {
  const N = require('./notify');
  if (!N.on()) return false;
  if (!justPaid && !(bk.paid_at && Date.now() - new Date(bk.paid_at).getTime() < CONFIRM_WINDOW_MS)) return false;
  return alertOnce(q, { table: 'bookings', keyCol: 'id', key: bk.id, where: ` AND status IN (${SETTLED_SQL})`,
    claimed: 'confirmation_sent_at', done: 'confirmation_done_at', fallbackSend: true, changedNow: !!justPaid }, async () => {
    const ngn = '₦' + Number(bk.amount).toLocaleString('en-GB');
    const stayName = P.STAYS[bk.stay_option].name, a = ds(bk.check_in), b = ds(bk.check_out);
    const nice = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const kv = [['Stay', stayName], ['Check-in', nice(a) + ', from 2pm'], ['Check-out', nice(b) + ', by 11am'], ['Paid', ngn], ['Reference', bk.pay_ref]];
    const ownerOk = await N.send(N.OWNER_TO(), `New paid booking: ${stayName}, ${a} to ${b} (${ngn})`, { label: 'New website booking', heading: `${bk.guest_name || 'A guest'} has paid ${ngn}`,
      lines: [N.details(kv.concat([['Guest', bk.guest_name], ['Email', bk.email], ['WhatsApp', bk.phone]])),
        'The dates are now blocked on the website calendar. The guest has been sent their registration link.']
        .concat(/TEST PRICE/.test(bk.notes || '') ? ['TEST PRICE: this was a preview test payment, so the amount above is the ₦1,000 test charge, not the real price.'] : [])
        .concat([N.button(N.SITE + '/admin/', 'Open admin')]), sign: false }, bk.email);
    if (!ownerOk) return false;
    if (!bk.email) return true;
    return N.send(bk.email, `Your Tojayd stay is confirmed: ${nice(a)}`, { label: 'Booking confirmed', photo: 'living-1-960.jpg',
      heading: `Thank you, ${(bk.guest_name || '').split(' ')[0] || 'and welcome'}. Your stay is booked.`,
      lines: ['Your payment has reached us. Here are your booking details:', N.details(kv),
        N.sub('One more step'), 'Please register your guests before you arrive. It takes about 5 minutes: your details, a photo of your passport or ID, and a signature on the house rules. We send the address and door code once it is done.',
        N.button(buildGuestInviteUrl({ siteUrl: N.SITE, token: inv.token, bookingRef: bk.pay_ref, stayOption: bk.stay_option, checkIn: a, checkOut: b }), 'Register your guests'),
        'Your ID is only used to confirm who is staying and is deleted 30 days after check-out. Questions? Reply to this email or message us on WhatsApp.'] }, 'tojaydlagos@gmail.com');
  });
}

// Daily cron (api/cleanup.js): send any confirmation that never went out, for website bookings paid in the last 7 days. Returns how many it sent.
// Never touches refund_due, released, cancelled or older rows. Quiet (returns 0) until the migration is applied.
async function backfillConfirmations(q) {
  if (!require('./notify').on()) return 0;
  let rows;
  try {
    rows = await q(`SELECT * FROM bookings WHERE channel = 'website' AND status IN (${SETTLED_SQL}) AND paid_at > now() - interval '7 days'
      AND pay_ref LIKE 'TJW-%' AND confirmation_done_at IS NULL AND (confirmation_sent_at IS NULL OR confirmation_sent_at < now() - interval '${LEASE_MIN} minutes')
      ORDER BY paid_at LIMIT 25`);
  } catch (e) { if (missing(e, '42703')) return 0; throw e; }
  let n = 0;
  for (const bk of rows) {
    try { if (await sendConfirmation(q, bk, await ensureInvite(q, bk), false)) n++; } catch (e) { console.error('confirmation backfill', e && e.code || 'error'); }
  }
  return n;
}

// The calendar other platforms import: website bookings, owner blocks, and imported OTA stays for the one shared house.
// Own-feed URLs and events whose UID is ours are left out, so a platform never re-imports this calendar into itself.
// Kept in Neon site_settings ('calendar_key'), so the link survives password changes and can be rotated there.
async function calKey(q) {
  const r = await q(`SELECT value FROM site_settings WHERE key = 'calendar_key'`);
  if (r[0]) return r[0].value;
  const k = crypto.randomBytes(16).toString('hex');
  await q(`INSERT INTO site_settings (key, value) VALUES ('calendar_key', $1) ON CONFLICT (key) DO NOTHING`, [k]);
  return (await q(`SELECT value FROM site_settings WHERE key = 'calendar_key'`))[0].value;
}
function icsEvent(uid, a, b, summary, now, d) {
  return ['BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${d(a)}`, `DTEND;VALUE=DATE:${d(b)}`, `SUMMARY:${summary}`, 'END:VEVENT'];
}
async function otaEvents(q) {
  await feedNights(q);
  const seen = new Set(), out = [];
  for (const u of feedUrls()) {
    const f = feedState.get(u); if (!f || f.suspect) continue;
    for (const ev of f.events || []) {
      if (!ev.s || !ev.e || isOwnUid(ev.uid)) continue;
      const key = ev.s + '/' + ev.e;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ev);
    }
  }
  return out;
}
async function ics(q) {
  const rows = await q(`SELECT id, check_in::text AS a, check_out::text AS b FROM bookings WHERE channel = 'website' AND ${BLOCKING} AND check_out >= current_date - 30`);
  const d = s => s.replace(/-/g, ''), now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const events = rows.map(r => icsEvent(`tojayd-${r.id}@tojaydlagos.com`, r.a, r.b, 'Tojayd direct booking', now, d));
  try {
    const blocks = await q(`SELECT id, check_in::text AS a, check_out::text AS b FROM calendar_blocks WHERE released_at IS NULL AND check_out >= current_date - 30`);
    blocks.forEach(r => events.push(icsEvent(`tojayd-block-${r.id}@tojaydlagos.com`, r.a, r.b, 'Tojayd unavailable', now, d)));
  } catch (e) { if (!e || e.code !== '42P01') throw e; }
  const ota = await otaEvents(q);
  ota.forEach((ev, i) => events.push(icsEvent(`tojayd-ota-${d(ev.s)}-${d(ev.e)}-${i}@tojaydlagos.com`, ev.s, ev.e, 'Unavailable', now, d)));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tojayd Stays//Direct bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
    .concat(...events)
    .concat('END:VCALENDAR').join('\r\n') + '\r\n';
}

module.exports = { FLOOR_NGN_PER_NIGHT, testPriceOn, _resetFeeds, _resetGuard, _setSettlePause, backfillConfirmations, feedMaxAgeMin, BLOCKING, createLink, linkView, startLink, parseIcs, nightsOf, blockedNights, clash, payOn, testMode, signatureOk, start, confirm, buildGuestInviteUrl, calKey, ics, HOLD_MIN, addDays, iso, isOwnFeed, isOwnUid, feedUrls };
