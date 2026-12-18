// Pre-send checks for WhatsApp and email copy. Results name the CHECK, never the banned word itself.
// The street address is only allowed when the server finds the booking in status 'paid': a client flag is never trusted.
'use strict';

// Private values are never written into this public repo. They come from server-side environment variables:
//   RETIRED_PHONE_DIGITS     digits only, the national number without a country code or leading 0 (the retired personal number)
//   PROPERTY_ADDRESS_PATTERN a regular expression source (case-insensitive) matching the street address
//   PROPERTY_ADDRESS         the address itself (also used for the paid-booking placeholder); matched with flexible spacing
// When they are not set the generic checks below still apply: UK mobile formats and street-address-like text are blocked.
const ZW = /[\u200b-\u200f\u2060\ufeff]/g;
const GENERIC_STREET = /\b\d{1,4}[a-z]?,?\s+(?:[a-z'’.-]+\s+){1,3}(?:close|street|st|road|rd|avenue|ave|crescent|drive|way|lane|estate|court)\b/i;
// Nigerian 070x numbers (the business number) never match: UK mobiles are 071-075 and 077-079.
const GENERIC_UK_MOBILE = /(?:^|\D)(?:\+?\s*44|0044)[\s().-]*0?[\s().-]*7[\d\s().-]{8,13}|(?:^|\D)07[1-57-9]\d(?:[\s.-]?\d){7}(?!\d)/;
const escapeRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function envDigits() { return String(process.env.RETIRED_PHONE_DIGITS || '').replace(/\D/g, '').replace(/^0+/, ''); }
function addressRes() {
  const out = [];
  const pat = process.env.PROPERTY_ADDRESS_PATTERN, addr = String(process.env.PROPERTY_ADDRESS || '').trim();
  if (pat) { try { out.push(new RegExp(pat, 'i')); } catch (e) { console.error('PROPERTY_ADDRESS_PATTERN is not a valid pattern'); } }
  if (addr.length >= 6) out.push(new RegExp(addr.split(/[\s,]+/).filter(Boolean).map(escapeRe).join('[\\s,.]*'), 'i'));
  return out;
}
const hasStreet = text => GENERIC_STREET.test(text) || addressRes().some(re => re.test(text));

// Phone numbers are compared as digits so spacing and punctuation tricks do not hide a retired personal number.
function hasRetiredNumber(text) {
  const clean = String(text).replace(ZW, ''), digits = clean.replace(/\D/g, ''), d = envDigits();
  return GENERIC_UK_MOBILE.test(clean) || (d.length >= 7 && digits.includes(d));
}

const RULES = [
  { code: 'power_wording', label: 'Power wording', re: /\bgenerators?\b|\bgen[-\s]?sets?\b|\buninterrupted\b|power\s+(?:never|doesn'?t|does\s+not)\s+(?:goes?\s+)?(?:off|out|fail)/i },
  { code: 'house_claims', label: 'House claims', re: /\bluxur(?:y|ious)\b|\bpremium\b|\bexquisite\b/i },
  { code: 'registration_claims', label: 'Registration and security claims', re: /\bCAC\b|\bgated\b|\bcaretakers?\b/i },
  { code: 'retired_number', label: 'Business number', re: null },
  { code: 'superseded_rate', label: 'Current rates', re: /3\.2\s*m\b|3[,.\s]?200[,.\s]?000/i },
];

// Pure scan. addressAllowed must come from the server (paid booking), never from the request.
function scan(text, addressAllowed) {
  const clean = String(text || '').replace(ZW, '');
  const checks = RULES.map(r => ({ code: r.code, label: r.label, ok: r.code === 'retired_number' ? !hasRetiredNumber(clean) : !r.re.test(clean) }));
  checks.splice(3, 0, { code: 'street_address', label: addressAllowed ? 'Address (booking is paid)' : 'Address held until paid', ok: addressAllowed || !hasStreet(clean) });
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
