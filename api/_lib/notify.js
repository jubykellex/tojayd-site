// Email through Resend (resend.com), in the TOJAYD outreach email design. Without RESEND_API_KEY nothing is sent.
// NOTIFY_TO: who gets owner alerts (default the business inbox). MAIL_FROM: a sender on a domain verified in Resend.
'use strict';
const OWNER_TO = () => process.env.NOTIFY_TO || 'tojaydlagos@gmail.com';
const FROM = () => process.env.MAIL_FROM || 'Tojayd Stays <onboarding@resend.dev>';
const on = () => /^re_/.test(process.env.RESEND_API_KEY || '');
const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SITE = 'https://tojaydlagos.com';
const C = { plum: '#3A2148', plum2: '#2B1736', gold: '#B08D57', goldL: '#D9BE8C', goldD: '#7A5C2E', ivory: '#F6F1E8', ink: '#1C1A22' };
const SERIF = "'Cormorant Garamond',Georgia,'Times New Roman',serif", SANS = 'Montserrat,Arial,Helvetica,sans-serif', BODY = 'Arial,Helvetica,sans-serif';

// Pieces a message can use. Plain strings become paragraphs.
const button = (href, label) => `<!--btn--><table cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 18px"><tr><td align="center" bgcolor="${C.plum}" style="background:${C.plum};border-radius:2px">
  <a href="${esc(href)}" style="display:inline-block;padding:14px 28px;font-family:${SANS};font-size:13px;font-weight:700;letter-spacing:1.5px;color:${C.ivory};text-decoration:none">${esc(label).toUpperCase()}</a></td></tr></table>`;
const details = rows => `<!--kv--><table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px;border-top:1px solid ${C.gold}">` +
  rows.filter(r => r && r[1]).map(r => `<tr><td width="34%" valign="top" style="padding:10px 0;border-bottom:1px solid #E3D9C8;font-family:${BODY};font-size:13px;color:${C.goldD}">${esc(r[0])}</td>
  <td valign="top" style="padding:10px 0;border-bottom:1px solid #E3D9C8;font-family:${BODY};font-size:15px;color:${C.ink}">${esc(r[1])}</td></tr>`).join('') + '</table>';
const list = items => `<!--ul--><table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;font-family:${BODY};font-size:14px;line-height:1.5;color:${C.ink}">` +
  items.map(i => `<tr><td width="22" valign="top" style="color:${C.gold}">◆</td><td style="padding-bottom:8px">${i}</td></tr>`).join('') + '</table>';
const sub = t => `<!--h--><div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2.5px;color:${C.goldD};padding:14px 0 8px">${esc(t).toUpperCase()}</div>`;

function layout({ label, heading, lines, photo, sign }) {
  const body = lines.map(l => l.startsWith('<') ? l : `<p style="margin:0 0 14px">${esc(l)}</p>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${C.ivory}">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.ivory}" style="background:${C.ivory}"><tr><td align="center" style="padding:24px 12px">
<table width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;background:#FFFDF8">
<tr><td align="center" bgcolor="${C.plum}" style="background:${C.plum};padding:28px 24px 22px">
  <img src="${SITE}/logo/lockup-ivory.png" width="230" alt="TOJAYD Stays" style="display:block;width:230px;max-width:70%;height:auto;border:0">
  <div style="font-family:${SANS};font-size:11px;letter-spacing:3px;color:${C.goldL};padding-top:12px">SANGOTEDO &nbsp;◆&nbsp; LAGOS</div></td></tr>
<tr><td bgcolor="${C.gold}" style="background:${C.gold};height:3px;line-height:3px;font-size:0">&nbsp;</td></tr>
${photo ? `<tr><td style="padding:0"><img src="${SITE}/img/${photo}" width="600" alt="Inside Tojayd Stays, Sangotedo" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>` : ''}
<tr><td style="padding:34px 40px 8px">
  ${label ? `<div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2.5px;color:${C.goldD}">${esc(label).toUpperCase()}</div>` : ''}
  <h1 style="margin:10px 0 0;font-family:${SERIF};font-weight:600;font-size:30px;line-height:1.15;color:${C.plum}">${esc(heading)}</h1></td></tr>
<tr><td style="padding:16px 40px 6px;font-family:${BODY};font-size:15px;line-height:1.65;color:${C.ink}">${body}</td></tr>
${sign === false ? '' : `<tr><td style="padding:10px 40px 32px"><table cellpadding="0" cellspacing="0" border="0"><tr>
  <td valign="middle" style="padding-right:14px;border-right:1px solid ${C.gold}"><img src="${SITE}/logo/icon-180.png" width="56" height="56" alt="TJD" style="display:block;width:56px;height:56px;border:0"></td>
  <td valign="middle" style="padding-left:14px;font-family:${BODY};font-size:13px;line-height:1.55;color:${C.ink}">
   <div style="font-family:${SERIF};font-size:19px;font-weight:600;color:${C.plum}">Tojayd Stays</div>
   <div style="color:${C.goldD}">Sangotedo, Lagos</div>
   <div><a href="https://wa.me/2347070069822" style="color:${C.ink};text-decoration:none">+234 707 006 9822</a> · <a href="${SITE}" style="color:${C.ink};text-decoration:none">tojaydlagos.com</a> · <a href="https://instagram.com/tojaydlagos" style="color:${C.ink};text-decoration:none">@tojaydlagos</a></div></td></tr></table></td></tr>`}
<tr><td align="center" bgcolor="${C.plum2}" style="background:${C.plum2};padding:20px 24px">
  <div style="font-family:${SANS};font-size:10px;letter-spacing:3px;color:${C.goldL}">STAYS · MANAGEMENT · HOMES</div>
  <div style="font-family:${SERIF};font-style:italic;font-size:15px;color:${C.ivory};padding-top:8px">Lagos property you can trust from anywhere.</div></td></tr>
</table></td></tr></table></body></html>`;
}

function toText({ heading, lines }) {
  const strip = s => s.replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2: $1').replace(/<\/tr>/g, '\n').replace(/<\/td><td[^>]*>/g, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n\s*\n+/g, '\n').trim();
  return [heading].concat(lines.map(strip)).join('\n\n') + '\n\nTojayd Stays, Sangotedo, Lagos\nWhatsApp +234 707 006 9822 · tojaydlagos.com';
}

// msg: { heading, label?, lines[], photo?, sign? }
async function sendDetailed(to, subject, msg, replyTo) {
  if (!on()) return { ok: false, error: 'RESEND_API_KEY is not set' };
  if (!to) return { ok: false, error: 'no recipient' };
  if (Array.isArray(msg)) msg = { heading: subject, lines: msg };
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ from: FROM(), to: [to], subject, html: layout(msg), text: toText(msg) }, replyTo ? { reply_to: replyTo } : {})) });
    if (!r.ok) { const m = (await r.text()).slice(0, 300); console.error('email', r.status, m); let e = m; try { e = JSON.parse(m).message || m; } catch (x) {} return { ok: false, error: e }; }
    return { ok: true };
  } catch (e) { console.error('email', e.message); return { ok: false, error: e.message }; }
}
const send = async (to, subject, msg, replyTo) => (await sendDetailed(to, subject, msg, replyTo)).ok;

module.exports = { send, sendDetailed, layout, button, details, list, sub, esc, on, OWNER_TO, FROM, SITE };
