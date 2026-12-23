// Portal accounts: scrypt password hashes, one-time setup tokens, signed user sessions.
// Sessions are sent by /admin/ in the x-admin-key header, like the emergency owner password.
'use strict';
const crypto = require('crypto');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const OWNER_SETUP_TTL_MS = 30 * 60 * 1000;
const STAFF_SETUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OWNER_EMAIL = 'tojaydlagos@gmail.com';
const RESEND_OWNER_EMAIL = 'oderinde12345@gmail.com'; // only address Resend's test sender can reach
const SITE = 'https://tojaydlagos.com';
const SCRYPT = { N: 16384, r: 8, p: 1, len: 64 };

// ---- passwords ----
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, SCRYPT.len, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}
function verifyPassword(pw, stored) {
  if (typeof stored !== 'string' || typeof pw !== 'string') return false;
  const p = stored.split('$');
  if (p.length !== 6 || p[0] !== 'scrypt') return false;
  const N = +p[1], r = +p[2], c = +p[3];
  if (!(N > 1 && r > 0 && c > 0)) return false;
  const salt = Buffer.from(p[4], 'base64url'), want = Buffer.from(p[5], 'base64url');
  let got;
  try { got = crypto.scryptSync(pw, salt, want.length, { N, r, p: c }); } catch (e) { return false; }
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const passwordProblem = pw => (typeof pw !== 'string' || pw.length < 8 ? 'password_too_short' : pw.length > 200 ? 'password_too_long' : null);

// ---- one-time setup tokens ----
const newSetupToken = () => crypto.randomBytes(32).toString('base64url');
const hashSetupToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const validSetupToken = t => typeof t === 'string' && /^[\w-]{43}$/.test(t);
const setupUrl = t => SITE + '/admin/?setup=' + encodeURIComponent(t);

// ---- sessions: ps.<payload>.<sig> ----
function key() {
  const a = process.env.ADMIN_PASSWORD || '', c = process.env.CRON_SECRET || '';
  if (a.length < 10) return null;
  return crypto.createHmac('sha256', a + '|' + c).update('tojayd-portal-user-session-v1').digest();
}
const mac = payload => crypto.createHmac('sha256', key()).update(payload).digest('base64url');

function makeUserSession(u, now = Date.now()) {
  const exp = now + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ uid: Number(u.id), email: u.email, name: u.name, role: u.role, exp })).toString('base64url');
  return { session: 'ps.' + payload + '.' + mac('ps.' + payload), expires_at: exp };
}
// Signature + expiry only. Returns claims or null.
function readUserSession(tok, now = Date.now()) {
  if (!key() || typeof tok !== 'string' || tok.length > 1200 || !tok.startsWith('ps.')) return null;
  const p = tok.split('.');
  if (p.length !== 3 || !/^[\w-]+$/.test(p[1]) || !/^[\w-]{43}$/.test(p[2])) return null;
  const want = Buffer.from(mac('ps.' + p[1])), got = Buffer.from(p[2]);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let c; try { c = JSON.parse(Buffer.from(p[1], 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!c || !Number.isInteger(c.uid) || typeof c.exp !== 'number' || c.exp <= now) return null;
  return c;
}

const normEmail = e => String(e == null ? '' : e).trim().toLowerCase().slice(0, 160);
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// ---- basic per-instance rate limits ----
const buckets = new Map();
function limit(name, { max, windowMs, gapMs = 0 }, now = Date.now()) {
  const arr = (buckets.get(name) || []).filter(t => now - t < windowMs);
  let res = { ok: true };
  if (arr.length >= max) res = { ok: false, retryAfter: Math.ceil((windowMs - (now - arr[0])) / 1000) };
  else if (gapMs && arr.length && now - arr[arr.length - 1] < gapMs) res = { ok: false, retryAfter: Math.ceil((gapMs - (now - arr[arr.length - 1])) / 1000) };
  if (res.ok) arr.push(now);
  buckets.set(name, arr);
  return res;
}
const _resetLimits = () => buckets.clear();

module.exports = { SESSION_TTL_MS, OWNER_SETUP_TTL_MS, STAFF_SETUP_TTL_MS, OWNER_EMAIL, RESEND_OWNER_EMAIL, SITE,
  hashPassword, verifyPassword, passwordProblem, newSetupToken, hashSetupToken, validSetupToken, setupUrl,
  makeUserSession, readUserSession, normEmail, validEmail, limit, _resetLimits };
