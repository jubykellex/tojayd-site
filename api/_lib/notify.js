// Email alerts through Resend (resend.com). Without RESEND_API_KEY nothing is sent and the site works as before.
// NOTIFY_TO: who gets owner alerts (default the business inbox). MAIL_FROM: a sender on a domain verified in Resend.
'use strict';
const OWNER_TO = () => process.env.NOTIFY_TO || 'tojaydlagos@gmail.com';
const FROM = () => process.env.MAIL_FROM || 'Tojayd Stays <onboarding@resend.dev>';
const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const on = () => /^re_/.test(process.env.RESEND_API_KEY || '');

async function send(to, subject, lines, replyTo) {
  if (!on() || !to) return false;
  const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1C1A22">' +
    lines.map(l => l.startsWith('<') ? l : '<p>' + esc(l) + '</p>').join('') +
    '<p style="color:#5F5A66;font-size:13px">Tojayd Stays, Sangotedo, Lagos · WhatsApp +234 707 006 9822 · tojaydlagos.com</p></div>';
  const text = lines.map(l => l.replace(/<[^>]+>/g, '')).join('\n\n');
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ from: FROM(), to: [to], subject, html, text }, replyTo ? { reply_to: replyTo } : {})) });
    if (!r.ok) console.error('email', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error('email', e.message); return false; }
}
const button = (href, label) => `<p><a href="${esc(href)}" style="display:inline-block;background:#3A2148;color:#F6F1E8;padding:12px 20px;text-decoration:none;border-radius:4px">${esc(label)}</a></p>`;
module.exports = { send, button, esc, on, OWNER_TO };
