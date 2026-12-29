// Guest invite rules: loading an invite, what the guest may see, and checking a submission.
'use strict';
const crypto = require('crypto');
const A = require('./agreement');
const { str, isDate } = require('./server');

const FILE_KINDS = ['photo_id', 'passport', 'visa', 'selfie', 'employment', 'other'];
const MAX_FILES = 8;
const MAX_FILE_BYTES = 2.5 * 1024 * 1024;
const MIMES = { 'image/jpeg': [0xff, 0xd8], 'image/png': [0x89, 0x50], 'image/webp': [0x52, 0x49], 'application/pdf': [0x25, 0x50] };

async function getInvite(q, token) {
  const rows = await q('SELECT * FROM guest_invites WHERE token = $1', [token]);
  return rows[0] || null;
}
async function listFiles(q, inviteId, withData = false) {
  return q(`SELECT id, kind, mime, filename, size, created_at${withData ? ', data_b64' : ''} FROM guest_files WHERE invite_id = $1 ORDER BY id`, [inviteId]);
}

const iso = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// What the guest's browser is allowed to see about their own invite.
function publicView(inv, files) {
  const checkIn = iso(inv.check_in), checkOut = iso(inv.check_out), long = A.isLongStay(checkIn, checkOut);
  return {
    ref: 'TJ-' + inv.id, status: inv.status, stay: inv.stay_option, stayLabel: A.STAYS[inv.stay_option], channel: inv.channel,
    checkIn, checkOut, nights: A.nights(checkIn, checkOut), long, fixed: inv.created_by === 'owner',
    fee: inv.fee_text || '', deposit: inv.deposit_text || '', payment: inv.payment_text || '',
    nameHint: inv.guest_name_hint || '',
    files: (files || []).map(f => ({ id: f.id, kind: f.kind, filename: f.filename, size: f.size })),
    owner: A.OWNER, housePoints: A.HOUSE_POINTS, longPoint: A.LONG_POINT, declaration: A.DECLARATION,
    agreement: long ? A.longStayBlocks() : null,
  };
}

// Checks a file upload. Returns {error} or {buf}.
function checkFile(f) {
  if (!f || !FILE_KINDS.includes(f.kind)) return { error: 'bad_kind' };
  if (!MIMES[f.mime]) return { error: 'bad_type' };
  const buf = Buffer.from(String(f.data || ''), 'base64');
  if (!buf.length) return { error: 'empty' };
  if (buf.length > MAX_FILE_BYTES) return { error: 'too_big' };
  const sig = MIMES[f.mime];
  if (buf[0] !== sig[0] || buf[1] !== sig[1]) return { error: 'bad_type' };
  return { buf };
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

// Cleans and checks the guest's answers. Returns {error, field} or {details}.
function checkSubmission(b, inv) {
  const d = b.details || {}, s = (k, m) => str(d[k], m);
  const out = {
    name: s('name', 120), ng: s('ng', 3), nationality: s('nationality', 60), dob: s('dob', 10),
    phone: s('phone', 40), email: s('email', 120), address: s('address', 400), time: s('time', 5),
    adults: parseInt(d.adults, 10), children: parseInt(d.children, 10),
    others: s('others', 600), visitors: s('visitors', 3), visitorsWho: s('visitorsWho', 400), car: s('car', 20),
    purpose: s('purpose', 60), purposeOther: s('purposeOther', 200), company: s('company', 120), been: s('been', 3),
    payer: s('payer', 60), payerName: s('payerName', 120), job: s('job', 120), proof: !!d.proof,
    ecName: s('ecName', 120), ecPhone: s('ecPhone', 40), idOnWhatsApp: !!d.idOnWhatsApp,
  };
  if (!Number.isFinite(out.adults)) out.adults = 1;
  if (!Number.isFinite(out.children)) out.children = 0;
  const need = (cond, field) => (cond ? null : { error: 'missing', field });
  const long = A.isLongStay(iso(inv.check_in), iso(inv.check_out));
  const guests = out.adults + out.children;
  const checks = [
    need(out.name, 'name'), need(['yes', 'no'].includes(out.ng), 'ng'), need(out.ng !== 'no' || out.nationality, 'nationality'),
    need(out.ng !== 'no' || ['yes', 'no'].includes(out.been), 'been'),
    need(isDate(out.dob) && out.dob <= new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10), 'dob'),
    need(out.phone.replace(/\D/g, '').length >= 10, 'phone'), need(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email), 'email'),
    need(out.address, 'address'), need(out.adults >= 1 && out.adults <= 10, 'adults'), need(out.children >= 0 && out.children <= 9, 'children'),
    need(guests >= 1 && guests <= 10, 'adults'),
    need(guests === 1 || out.others.split(/\n+/).map(s => s.trim()).filter(Boolean).length >= guests - 1, 'others'),
    need(['yes', 'no'].includes(out.visitors), 'visitors'),
    need(out.ecPhone.replace(/\D/g, '').length >= 10, 'ecPhone'),
    need(out.visitors !== 'yes' || out.visitorsWho, 'visitorsWho'),
    need(out.purpose, 'purpose'), need(out.purpose !== 'Other' || out.purposeOther, 'purposeOther'),
    need(out.ecName && out.ecPhone, 'ecName'),
    need(!long || (out.payer && out.job), 'payer'),
    need(!long || /myself/i.test(out.payer) || out.payerName, 'payerName'),
  ];
  const bad = checks.find(Boolean);
  if (bad) return bad;
  const agree = b.agree || {};
  for (let i = 0; i < A.HOUSE_POINTS.length; i++) if (agree['a' + (i + 1)] !== true) return { error: 'agree', field: 'a' + (i + 1) };
  if (long && agree.long !== true) return { error: 'agree', field: 'along' };
  const sign = b.sign || {};
  if (norm(sign.name) !== norm(out.name) || !norm(out.name)) return { error: 'sign_name', field: 'sign' };
  const png = String(sign.png || '').replace(/^data:image\/png;base64,/, '');
  const pngBuf = Buffer.from(png, 'base64');
  if (pngBuf.length < 200 || pngBuf.length > 300 * 1024 || pngBuf[0] !== 0x89) return { error: 'signature', field: 'signature' };
  return { details: out, long, signName: str(sign.name, 120), signPng: png };
}

// Fingerprint of exactly what was signed: the answers plus the agreement wording.
function docHash(inv, details, long) {
  const payload = JSON.stringify({ stay: inv.stay_option, in: iso(inv.check_in), out: iso(inv.check_out), fee: inv.fee_text, deposit: inv.deposit_text,
    details, points: A.HOUSE_POINTS, decl: A.DECLARATION, agreement: long ? A.longStayBlocks() : null });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

module.exports = { FILE_KINDS, MAX_FILES, getInvite, listFiles, publicView, checkFile, checkSubmission, docHash, iso };
