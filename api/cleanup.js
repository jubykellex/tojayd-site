// Daily job at 7am Lagos (vercel.json "crons"): reminds guests who have not registered, emails J the day's summary, and deletes ID copies 30 days after check-out, and uploads
// from links that were never submitted once the stay has passed. Only ever deletes expired files.
'use strict';
const S = require('./_lib/server');

module.exports = S.handler(async (req, res, q) => {
  const secret = process.env.CRON_SECRET;
  const auth = String(req.headers.authorization || '');
  const fromCron = secret ? auth === 'Bearer ' + secret : /vercel-cron/i.test(String(req.headers['user-agent'] || ''));
  if (!fromCron) return S.fail(res, 401, 'cron_only');
  const due = await q(`SELECT id FROM guest_invites
    WHERE ids_deleted_at IS NULL AND (check_out + interval '30 days' < now()
      OR (status = 'sent' AND created_at < now() - interval '30 days'))
      AND EXISTS (SELECT 1 FROM guest_files f WHERE f.invite_id = guest_invites.id)`);
  for (const r of due) {
    await q('DELETE FROM guest_files WHERE invite_id = $1', [r.id]);
    await q('UPDATE guest_invites SET ids_deleted_at = now(), updated_at = now() WHERE id = $1', [r.id]);
  }
  // Confirmation emails that never went out (a crash after "paid"): website bookings paid in the last 7 days only.
  let confirmations = 0;
  try { confirmations = await B.backfillConfirmations(q); } catch (e) { console.error('confirmation backfill', e && e.code || 'error'); }
  let reminded = 0, digest = false;
  try { reminded = await remind(q); digest = await summary(q); } catch (e) { console.error('daily', e.message); }
  return S.send(res, 200, { deleted: due.length, confirmations, reminded, digest });
});

const N = require('./_lib/notify');
const B = require('./_lib/booking');
const STAY = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite' };
const ds = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

// Guests with an email (website bookings) who have not registered, arriving within 2 days: one reminder each.
async function remind(q) {
  const rows = await q(`SELECT i.id, i.token, i.check_in, i.stay_option, b.email, b.guest_name FROM guest_invites i JOIN bookings b ON b.id = i.booking_id
    WHERE i.status = 'sent' AND i.reminded_at IS NULL AND b.email IS NOT NULL AND i.check_in BETWEEN current_date AND current_date + 2`);
  let n = 0;
  for (const r of rows) {
    const ok = await N.send(r.email, 'Please register before your Tojayd stay', { label: 'Before you arrive', photo: 'master-bed-1-960.jpg',
      heading: 'Your stay is almost here', lines: [`Hello ${(r.guest_name || '').split(' ')[0] || 'there'},`,
      `Your stay in the ${STAY[r.stay_option]} starts on ${ds(r.check_in)}, with check-in from 2pm. Please complete your guest registration before you arrive: your details, a photo of your passport or ID, and a signature. It takes about 5 minutes, and we send the address and door code once it is done.`,
      N.button(N.SITE + '/guest-details/?b=' + r.token, 'Register your guests'), 'Questions? Reply to this email or message us on WhatsApp.'] }, 'tojaydlagos@gmail.com');
    if (ok) { await q('UPDATE guest_invites SET reminded_at = now() WHERE id = $1', [r.id]); n++; }
  }
  return n;
}

// J's morning summary: arrivals in the next 3 days and who still has to register; platform arrivals from the calendars.
async function summary(q) {
  if (!N.on()) return false;
  const inv = await q(`SELECT i.id, coalesce(i.signed_name, i.guest_name_hint, b.guest_name, '(name not given)') AS who, i.check_in, i.check_out, i.stay_option, i.channel, i.status
    FROM guest_invites i LEFT JOIN bookings b ON b.id = i.booking_id WHERE i.status <> 'cancelled' AND i.check_in BETWEEN current_date AND current_date + 3 ORDER BY i.check_in`);
  const paid = await q(`SELECT guest_name, amount, check_in, check_out FROM bookings WHERE status = 'paid' AND paid_at > now() - interval '1 day'`);
  // Platform bookings that start soon (the calendars give dates only, no names).
  const today = new Date().toISOString().slice(0, 10), soon = B.addDays(today, 3), starts = new Set();
  for (const u of String(process.env.ICAL_FEEDS || '').split(',').map(s => s.trim()).filter(Boolean)) {
    try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Tojayd calendar sync)' }, signal: AbortSignal.timeout(6000) });
      B.parseIcs(await r.text()).forEach(ev => { if (ev.s >= today && ev.s <= soon) starts.add(ev.s + ' to ' + ev.e); }); } catch (e) {}
  }
  const known = new Set(inv.map(i => ds(i.check_in)));
  const unknown = [...starts].filter(s => !known.has(s.slice(0, 10)));
  if (!inv.length && !paid.length && !unknown.length) return false;
  const L = ['Good morning. Here is what needs you today.'];
  if (paid.length) L.push(N.sub('Paid online in the last day'), N.list(paid.map(p => `${N.esc(p.guest_name)}: ₦${Number(p.amount).toLocaleString('en-GB')}, ${ds(p.check_in)} to ${ds(p.check_out)}`)));
  if (inv.length) L.push(N.sub('Arriving in the next 3 days'), N.list(inv.map(i => `${ds(i.check_in)}: ${N.esc(i.who)}, ${STAY[i.stay_option]}, via ${N.esc(i.channel)}. <b>${i.status === 'sent' ? 'Not registered yet: send a nudge' : i.status === 'submitted' ? 'Signed: check the ID and countersign' : 'Countersigned, ready'}</b>`)));
  if (unknown.length) L.push(N.sub('Platform bookings with no registration link'), N.list(unknown.map(s => `${s}: create a link in admin and send it in the platform chat`)));
  L.push(N.button(N.SITE + '/admin/', 'Open admin'));
  return N.send(N.OWNER_TO(), 'Tojayd today: arrivals and registrations', { label: 'Morning summary', heading: 'Today at Tojayd', lines: L, sign: false });
}
