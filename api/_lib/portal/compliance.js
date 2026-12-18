// Pre-send checks for WhatsApp and email copy. Results name the CHECK, never the banned word itself.
// The street address is only allowed when the server finds the booking in status 'paid': a client flag is never trusted.
'use strict';

const STREET = /bayo\s*adetona/i;
const RULES = [
  { code: 'power_wording', label: 'Power wording', re: /\bgenerators?\b|\bgen[-\s]?sets?\b|\buninterrupted\b|power\s+(?:never|doesn'?t|does\s+not)\s+(?:goes?\s+)?(?:off|out|fail)/i },
  { code: 'house_claims', label: 'House claims', re: /\bluxur(?:y|ious)\b|\bpremium\b|\bexquisite\b/i },
  { code: 'registration_claims', label: 'Registration and security claims', re: /\bCAC\b|\bgated\b|\bcaretakers?\b/i },
  { code: 'retired_number', label: 'Business number', re: null },
  { code: 'superseded_rate', label: 'Current rates', re: /3\.2\s*m\b|3[,.\s]?200[,.\s]?000/i },
];

// Phone numbers are compared as digits so spacing and punctuation tricks do not hide the retired personal number.
const hasRetiredNumber = text => /(?:^|\D)(?:0|\+?44|0044)?\s*7903\D*825\D*959(?!\d)/.test(String(text).replace(/[​-‏⁠﻿]/g, '')) || /7903825959/.test(String(text).replace(/\D/g, ''));

// Pure scan. addressAllowed must come from the server (paid booking), never from the request.
function scan(text, addressAllowed) {
  const clean = String(text || '').replace(/[​-‏⁠﻿]/g, '');
  const checks = RULES.map(r => ({ code: r.code, label: r.label, ok: r.code === 'retired_number' ? !hasRetiredNumber(clean) : !r.re.test(clean) }));
  checks.splice(3, 0, { code: 'street_address', label: addressAllowed ? 'Address (booking is paid)' : 'Address held until paid', ok: addressAllowed || !STREET.test(clean) });
  return { ok: checks.every(c => c.ok), checks, addressReleased: !!addressAllowed };
}

async function bookingIsPaid(q, bookingId) {
  const id = Number(bookingId);
  if (!Number.isInteger(id) || id <= 0) return false;
  const rows = await q(`SELECT status FROM bookings WHERE id = $1`, [id]);
  return !!rows[0] && rows[0].status === 'paid';
}

async function checkDraft(q, { text, bookingId }) {
  return scan(text, await bookingIsPaid(q, bookingId));
}

// wa.me handoff link. Only built for a draft that passed every check; the owner presses Send in WhatsApp.
function whatsappUrl(phoneE164, text) {
  const digits = String(phoneE164 || '').replace(/\D/g, '');
  return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
}

module.exports = { scan, checkDraft, bookingIsPaid, whatsappUrl, hasRetiredNumber };
