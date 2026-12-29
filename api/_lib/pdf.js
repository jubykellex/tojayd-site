// Builds the signed guest registration (and long-stay agreement) PDF from a stored invite.
'use strict';
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const A = require('./agreement');
const { iso } = require('./guest');

const PLUM = rgb(0x3a / 255, 0x21 / 255, 0x48 / 255), GOLD = rgb(0xb0 / 255, 0x8d / 255, 0x57 / 255);
const INK = rgb(0.11, 0.1, 0.13), GREY = rgb(0.37, 0.35, 0.4);
const W = 595.28, H = 841.89, M = 56, CW = W - 2 * M;

const longDate = d => new Date(iso(d) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const stamp = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }) + ' (Lagos time)';

async function buildPdf(inv, files) {
  const doc = await PDFDocument.create();
  doc.setTitle('Tojayd Stays guest agreement'); doc.setAuthor('Tojayd Stays'); doc.setCreator('tojaydlagos.com');
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const d = inv.details || {}, long = A.isLongStay(iso(inv.check_in), iso(inv.check_out));

  // Helvetica only covers Western European characters; anything else becomes "?".
  const cache = {};
  const safe = (s, f = reg) => String(s == null ? '' : s).replace(/₦/g, 'NGN ').replace(/[\r\t]/g, ' ').split('').map(ch => {
    const k = ch + (f === bold ? 'b' : 'r');
    if (!(k in cache)) { try { f.widthOfTextAtSize(ch, 10); cache[k] = true; } catch (e) { cache[k] = false; } }
    return cache[k] ? ch : '?';
  }).join('');

  let page, y, pageNo = 0;
  const footer = () => {
    page.drawText(safe(`Tojayd Stays, Sangotedo, Lagos · WhatsApp +234 707 006 9822 · Ref TJ-${inv.id}`), { x: M, y: 30, size: 8, font: reg, color: GREY });
    page.drawText(`Page ${pageNo}`, { x: W - M - 40, y: 30, size: 8, font: reg, color: GREY });
  };
  const newPage = () => {
    page = doc.addPage([W, H]); pageNo++; y = H - M;
    page.drawText('TOJAYD', { x: M, y: H - 36, size: 10, font: bold, color: PLUM });
    page.drawText(long ? 'Guest registration and long-stay agreement' : 'Guest registration and house agreement', { x: M + 52, y: H - 36, size: 9, font: reg, color: GREY });
    footer();
  };
  const ensure = h => { if (y - h < 56) newPage(); };
  const wrap = (text, f, size, width) => {
    const words = safe(text, f).split(/\s+/), lines = []; let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (f.widthOfTextAtSize(t, size) > width && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  };
  // Paragraph with optional **bold** lead-in.
  const para = (text, { size = 10, indent = 0, f = reg, color = INK, gap = 5, lead = '' } = {}) => {
    let t = String(text);
    const mB = t.match(/^\*\*(.+?)\*\*\s*(.*)$/);
    let boldLead = '';
    if (mB) { boldLead = mB[1] + ' '; t = mB[2]; }
    const full = boldLead + t;
    const lines = wrap(full, f, size, CW - indent - (lead ? 26 : 0));
    ensure(lines.length * size * 1.35 + gap);
    if (lead) page.drawText(safe(lead), { x: M + indent, y: y - size, size, font: reg, color });
    lines.forEach((ln, i) => {
      const x = M + indent + (lead ? 26 : 0);
      if (i === 0 && boldLead && ln.startsWith(safe(boldLead.trim()))) {
        const bl = safe(boldLead.trim());
        page.drawText(bl, { x, y: y - size, size, font: bold, color });
        page.drawText(ln.slice(bl.length), { x: x + bold.widthOfTextAtSize(bl, size), y: y - size, size, font: f, color });
      } else page.drawText(ln, { x, y: y - size, size, font: f, color });
      y -= size * 1.35;
    });
    y -= gap;
  };
  const heading = (text, size = 13) => {
    ensure(size + 40); y -= 10;
    page.drawText(safe(text, bold), { x: M, y: y - size, size, font: bold, color: PLUM }); y -= size + 8;
  };
  const rows = (pairs) => {
    for (const [k, v] of pairs) {
      if (v === '' || v == null) continue;
      const lines = wrap(String(v), reg, 10, CW - 170);
      ensure(lines.length * 13.5 + 4);
      page.drawText(safe(k), { x: M, y: y - 10, size: 9, font: reg, color: GREY });
      lines.forEach((ln, i) => page.drawText(ln, { x: M + 170, y: y - 10 - i * 13.5, size: 10, font: reg, color: INK }));
      y -= lines.length * 13.5 + 4;
    }
  };

  newPage();
  page.drawText(safe(long ? 'Long-stay agreement' : 'Guest registration', bold), { x: M, y: y - 24, size: 24, font: bold, color: PLUM });
  y -= 34; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: GOLD }); y -= 14;
  para(long ? 'Licence to occupy furnished, serviced accommodation at Tojayd Stays, Sangotedo, Lagos. Between ' + A.OWNER + ' and the guest named in Schedule 1.'
    : 'The details the guest gave before check-in at Tojayd Stays, Sangotedo, Lagos, and the house agreement they signed.', { color: GREY });

  const total = (d.adults || 1) + (d.children || 0);
  heading(long ? 'Schedule 1: Stay details' : 'The stay');
  rows([
    ['Accommodation', A.STAYS[inv.stay_option]], ['Arrival (from 2pm)', longDate(inv.check_in) + (d.time ? ', expected around ' + d.time : '')],
    ['Departure (by 11am)', longDate(inv.check_out)], ['Nights', String(A.nights(iso(inv.check_in), iso(inv.check_out)))],
    ['Total fee', inv.fee_text || 'See your booking confirmation'], ['Caution deposit', inv.deposit_text || 'See your booking confirmation'],
    ['Payment schedule', inv.payment_text || (long ? 'As clause 5' : '')], ['Booked via', inv.channel + (inv.agent_code ? ' (' + inv.agent_code + ')' : '')],
  ]);
  heading('Lead guest');
  rows([
    ['Full name (as on ID)', d.name], ['Nigerian citizen', d.ng === 'yes' ? 'Yes' : 'No'], ['Nationality', d.ng === 'no' ? d.nationality : ''],
    ['Date of birth', d.dob ? longDate(d.dob) : ''], ['WhatsApp', d.phone], ['Email', d.email], ['Home address', d.address],
  ]);
  heading('Who is staying');
  rows([
    ['Total guests', `${total} (${d.adults || 1} adult${(d.adults || 1) > 1 ? 's' : ''}${d.children ? ', ' + d.children + ' under 18' : ''})`],
    ['Other guests', (d.others || '').split(/\n+/).map(s => s.trim()).filter(Boolean).join('; ')],
    ['Day visitors', d.visitors === 'yes' ? 'Yes: ' + d.visitorsWho : 'No'], ['Car registration', d.car],
  ]);
  heading('Purpose of stay');
  rows([
    ['Purpose', d.purpose === 'Other' ? 'Other: ' + d.purposeOther : d.purpose], ['Company', d.company],
    ['Visited Nigeria before', d.ng === 'no' ? (d.been === 'yes' ? 'Yes' : 'No') : ''],
    ['Paying for the stay', long ? d.payer : ''], ['Payer name', long ? d.payerName : ''], ['Job or business', long ? d.job : ''],
    ['Proof of employment', long ? (d.proof ? 'Can provide if asked' : 'Not confirmed') : ''],
  ]);
  heading('Emergency contact');
  rows([['Name and relationship', d.ecName], ['Phone', d.ecPhone]]);
  heading('ID documents');
  const LABEL = { photo_id: 'Photo ID', passport: 'Passport photo page', visa: 'Visa, entry stamp or permit', selfie: 'Selfie', employment: 'Proof of employment', other: 'Other document' };
  if (inv.ids_deleted_at) para('ID copies were deleted on ' + longDate(inv.ids_deleted_at) + ', as clause 14 / the privacy notice requires.', { color: GREY });
  else if (files.length) rows(files.map(f => [LABEL[f.kind] || f.kind, `Uploaded on the Tojayd website (${f.filename || f.mime}, ${Math.round(f.size / 1024)} KB)`]));
  if (d.idOnWhatsApp) para('The guest chose to send their ID on WhatsApp.', { color: GREY });

  heading('House agreement');
  A.HOUSE_POINTS.forEach(p => para(p, { lead: '[x]' }));
  if (long) para(A.LONG_POINT, { lead: '[x]' });
  para(A.DECLARATION);

  if (long) {
    heading('The long-stay agreement', 15);
    for (const b of A.longStayBlocks()) {
      if (b.t === 'h') heading(b.text, 11.5);
      else if (b.t === 'clause') para(b.text, { lead: b.n });
      else if (b.t === 'li') para(b.text, { lead: '•', indent: 26, gap: 3 });
      else para(b.text);
    }
  }

  // Signatures
  heading('Signatures');
  ensure(150);
  const sigTop = y;
  page.drawText('Guest', { x: M, y: y - 10, size: 9, font: reg, color: GREY });
  if (inv.signature_png) {
    try {
      const img = await doc.embedPng(Buffer.from(inv.signature_png, 'base64'));
      const s = Math.min(200 / img.width, 70 / img.height);
      page.drawImage(img, { x: M, y: y - 20 - img.height * s, width: img.width * s, height: img.height * s });
    } catch (e) { /* signature image unreadable: name and audit still shown */ }
  }
  y -= 96;
  page.drawLine({ start: { x: M, y }, end: { x: M + 220, y }, thickness: 0.5, color: GREY });
  page.drawText(safe(inv.signed_name || ''), { x: M, y: y - 13, size: 10, font: bold, color: INK });
  page.drawText(safe(inv.signed_at ? 'Signed ' + stamp(inv.signed_at) : 'Not signed'), { x: M, y: y - 26, size: 8.5, font: reg, color: GREY });

  const ox = M + 270; let oy = sigTop;
  page.drawText('Owner', { x: ox, y: oy - 10, size: 9, font: reg, color: GREY });
  oy -= 96;
  page.drawLine({ start: { x: ox, y: oy }, end: { x: ox + 220, y: oy }, thickness: 0.5, color: GREY });
  if (inv.owner_signed_name) {
    page.drawText(safe(inv.owner_signed_name, bold), { x: ox, y: oy + 30, size: 16, font: bold, color: PLUM });
    page.drawText(safe(inv.owner_signed_name), { x: ox, y: oy - 13, size: 10, font: bold, color: INK });
    page.drawText('For Tojayd Stays', { x: ox, y: oy - 26, size: 8.5, font: reg, color: GREY });
    page.drawText(safe('Signed ' + stamp(inv.owner_signed_at)), { x: ox, y: oy - 37, size: 8.5, font: reg, color: GREY });
  } else page.drawText('Awaiting the owner\'s signature', { x: ox, y: oy - 13, size: 9, font: reg, color: GREY });
  y -= 40;

  heading('Signing record', 10);
  para(`Signed electronically on tojaydlagos.com. Reference TJ-${inv.id}. Guest device address ${inv.signed_ip || 'not recorded'}. Document fingerprint (SHA-256): ${inv.doc_hash || ''}.`, { size: 8, color: GREY });
  para('Section 93 of the Evidence Act 2011 recognises electronic signatures in Nigeria.', { size: 8, color: GREY });

  return Buffer.from(await doc.save());
}

module.exports = { buildPdf };
