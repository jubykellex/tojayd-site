// Confirmation email. RESEND_API_KEY is optional: when it is unset, the message is logged and not sent.
'use strict';

function siteUrl() {
  return String(process.env.SITE_URL || 'https://tojaydlagos.com').replace(/\/$/, '');
}

function naira(n) { return '₦' + Number(n).toLocaleString('en-GB'); }

function confirmation({ booking, token }) {
  const link = siteUrl() + '/guest-details/?token=' + encodeURIComponent(token);
  const name = booking.guest_name || 'there';
  const subject = 'Your stay at Tojayd Stays';
  const text = [
    'Hello ' + name + ',',
    '',
    'Thank you. We have received ' + naira(booking.amount_ngn) + ' for ' + (booking.stay_name || booking.stay_option) + ', ' + booking.check_in + ' to ' + booking.check_out + ' (' + booking.nights + ' nights).',
    '',
    'Check-in is from 2pm. Check-out is by 11am.',
    '',
    'Please add your guest details and a photo of your ID here:',
    link,
    '',
    'We confirm the stay in writing. The address is sent once your details are verified.',
    'Reference: ' + booking.reference,
    'This payment was to the Tojayd business account, through Paystack.',
    '',
    'WhatsApp +234 707 006 9822'
  ].join('\n');
  const html = text.split('\n').map(line => '<p>' + escapeHtml(line || '\u00a0') + '</p>').join('');
  return { subject, text, html, link };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function sendMail({ to, subject, text, html, fetchImpl }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log('[mail] RESEND_API_KEY unset. Confirmation logged, not sent.', JSON.stringify({ to, subject, text }));
    return { sent: false, logged: true };
  }
  const fetchFn = fetchImpl || fetch;
  const from = process.env.RESEND_FROM || 'TOJAYD Stays <bookings@tojaydlagos.com>';
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text, html })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('[mail] provider error', res.status, detail.slice(0, 300));
    return { sent: false, logged: false };
  }
  return { sent: true, logged: false };
}

module.exports = { siteUrl, confirmation, sendMail };
