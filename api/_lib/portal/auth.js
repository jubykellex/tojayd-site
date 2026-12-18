// Owner sign-in for /api/admin: one password, HMAC-signed HttpOnly session cookie, double-submit CSRF token,
// Origin/Host allowlist on state-changing requests, and a 5-attempt login lockout.
// There is NO x-admin-key header path. Tests may inject an admin only when NODE_ENV === 'test' and VERCEL_ENV is unset.
'use strict';
const crypto = require('crypto');
const { isMissingTable } = require('./util');

const SESSION_COOKIE = 'tjd_admin_session';
const CSRF_COOKIE = 'tjd_csrf';
const SESSION_TTL_S = 12 * 3600;
const REFRESH_AFTER_S = 15 * 60;
const MAX_FAILS = 5;
const WINDOW_S = 15 * 60;

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const b64 = b => Buffer.from(b).toString('base64url');
const nowS = () => Math.floor(Date.now() / 1000);

const password = () => process.env.ADMIN_PASSWORD || process.env.ADMIN_KEY || '';
const configured = () => password().length >= 10;

// Signing key is derived from the password (and optional ADMIN_SESSION_SECRET): changing either one signs everyone out.
const key = () => crypto.createHmac('sha256', password()).update('tojayd-admin-session-v1|' + (process.env.ADMIN_SESSION_SECRET || '')).digest();
const sign = body => crypto.createHmac('sha256', key()).update(body).digest('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const passwordOk = given => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(given || '')).digest(), crypto.createHash('sha256').update(password()).digest());

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(/;\s*/).forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
  return out;
}

function issue(res, sess) {
  const payload = b64(JSON.stringify(sess));
  const token = payload + '.' + sign(payload);
  const ttl = Math.max(1, sess.exp - nowS());
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/api/admin; Max-Age=${ttl}`,
    `${CSRF_COOKIE}=${sess.csrf}; Secure; SameSite=Lax; Path=/; Max-Age=${ttl}`,
  ]);
}
function clear(res) {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/api/admin; Max-Age=0`,
    `${CSRF_COOKIE}=; Secure; SameSite=Lax; Path=/; Max-Age=0`,
  ]);
}

// Test-only injection. Inert on Vercel (VERCEL_ENV always exists there) and whenever NODE_ENV is not 'test'.
const testInjection = () => process.env.NODE_ENV === 'test' && !process.env.VERCEL_ENV && global.__TOJAYD_TEST_ADMIN ? { sid: 'test-injected', csrf: 'test', injected: true } : null;

// ---- stores: Postgres when the crm schema exists, memory otherwise (lockout and revocation degrade, never open up) ----
const mem = { attempts: new Map(), revoked: new Map() };
async function dbTry(q, text, params) {
  try { return await q(text, params); } catch (e) { if (isMissingTable(e)) return null; throw e; }
}

async function lockState(q, k) {
  const h = sha(k);
  let rec = mem.attempts.get(h);
  const rows = await dbTry(q, `SELECT failures, extract(epoch FROM window_started_at)::bigint AS ws, extract(epoch FROM locked_until)::bigint AS lu FROM crm.admin_login_attempts WHERE key_hash = $1`, [h]);
  if (rows && rows[0]) {
    const d = { failures: Number(rows[0].failures), ws: Number(rows[0].ws), lu: rows[0].lu == null ? 0 : Number(rows[0].lu) };
    if (!rec || d.failures >= rec.failures) rec = d;
  }
  if (!rec || nowS() - rec.ws > WINDOW_S) return { failures: 0, ws: nowS(), lu: 0 };
  return rec;
}
async function recordFail(q, k) {
  const h = sha(k), cur = await lockState(q, k);
  const failures = cur.failures + 1, ws = cur.failures === 0 ? nowS() : cur.ws, lu = failures >= MAX_FAILS ? ws + WINDOW_S : 0;
  mem.attempts.set(h, { failures, ws, lu });
  await dbTry(q, `INSERT INTO crm.admin_login_attempts (key_hash, failures, window_started_at, locked_until) VALUES ($1,$2,to_timestamp($3), CASE WHEN $4::bigint > 0 THEN to_timestamp($4::bigint) END)
    ON CONFLICT (key_hash) DO UPDATE SET failures = EXCLUDED.failures, window_started_at = EXCLUDED.window_started_at, locked_until = EXCLUDED.locked_until`, [h, failures, ws, lu]);
}
async function recordSuccess(q, k) {
  const h = sha(k); mem.attempts.delete(h);
  await dbTry(q, `DELETE FROM crm.admin_login_attempts WHERE key_hash = $1`, [h]);
}
async function isRevoked(q, sid) {
  const h = sha(sid);
  if (mem.revoked.has(h)) return true;
  const rows = await dbTry(q, `SELECT 1 FROM crm.revoked_sessions WHERE sid_hash = $1`, [h]);
  return !!(rows && rows.length);
}
async function revoke(q, sess) {
  const h = sha(sess.sid);
  mem.revoked.set(h, sess.exp);
  await dbTry(q, `INSERT INTO crm.revoked_sessions (sid_hash, expires_at) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING`, [h, sess.exp]);
  await dbTry(q, `DELETE FROM crm.revoked_sessions WHERE expires_at < now()`);
}

// Lockout key = the client's address. On Vercel the edge sets x-vercel-forwarded-for / x-real-ip / x-forwarded-for itself and
// discards any value the client sent, so they cannot be spoofed there. Anywhere else (VERCEL_ENV unset) those headers come
// from the caller and are ignored: the socket address is used, so a forged header can never dodge the lockout.
function clientKey(req) {
  const first = v => String(v || '').split(',')[0].trim();
  if (process.env.VERCEL_ENV) {
    const ip = first(req.headers['x-vercel-forwarded-for']) || first(req.headers['x-real-ip']) || first(req.headers['x-forwarded-for']);
    if (ip) return ip.slice(0, 64);
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

// ---- login / logout / verify ----
// Returns { status, body } and sets cookies on success.
async function login(q, req, res, body) {
  if (!configured()) return { status: 503, body: { error: 'admin_not_configured' } };
  const k = clientKey(req), st = await lockState(q, k);
  if (st.failures >= MAX_FAILS) {
    const retry = Math.max(1, (st.lu || st.ws + WINDOW_S) - nowS());
    res.setHeader('Retry-After', String(retry));
    return { status: 429, body: { error: 'too_many_attempts', retryAfterSeconds: retry } };
  }
  if (!passwordOk(body && body.password)) {
    await recordFail(q, k);
    return { status: 401, body: { error: 'wrong_password' } };
  }
  await recordSuccess(q, k);
  const t = nowS(), sess = { sid: crypto.randomBytes(16).toString('base64url'), csrf: crypto.randomBytes(24).toString('base64url'), iat: t, exp: t + SESSION_TTL_S };
  issue(res, sess);
  return { status: 200, body: { ok: true, csrf: sess.csrf } };
}

// Returns the session object or null. Reissues the cookie (sliding expiry) when the session is older than 15 minutes.
async function verify(q, req, res) {
  const inj = testInjection(); if (inj) return inj;
  if (!configured()) return null;
  const raw = parseCookies(req)[SESSION_COOKIE];
  if (!raw || raw.length > 1000) return null;
  const dot = raw.indexOf('.'); if (dot < 1) return null;
  const payload = raw.slice(0, dot);
  if (!safeEq(sign(payload), raw.slice(dot + 1))) return null;
  let sess; try { sess = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!sess || typeof sess.sid !== 'string' || typeof sess.csrf !== 'string' || !(sess.exp > nowS())) return null;
  if (await isRevoked(q, sess.sid)) return null;
  if (nowS() - sess.iat > REFRESH_AFTER_S && res) issue(res, { ...sess, iat: nowS(), exp: nowS() + SESSION_TTL_S });
  return sess;
}

async function logout(q, sess, res) {
  if (!sess.injected) await revoke(q, sess);
  clear(res);
}

// ---- CSRF and origin checks for state-changing requests ----
const hostOf = v => { try { return new URL(v).host.toLowerCase(); } catch (e) { return ''; } };
function originOk(req) {
  const origin = req.headers.origin || '', referer = req.headers.referer || '';
  const src = origin || (referer ? hostOf(referer) && referer : '');
  if (!src) return false;
  const host = hostOf(src);
  const want = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const extra = String(process.env.ADMIN_ALLOWED_ORIGINS || '').split(',').map(s => hostOf(s.trim()) || s.trim().toLowerCase()).filter(Boolean);
  return !!host && (host === want || extra.includes(host));
}
function csrfOk(req, sess) {
  const hdr = String(req.headers['x-csrf-token'] || ''), cookie = parseCookies(req)[CSRF_COOKIE] || '';
  return hdr.length > 10 && safeEq(hdr, cookie) && safeEq(hdr, sess.csrf);
}
// Returns null when fine, otherwise the error to send.
function checkStateChange(req, sess) {
  if (sess.injected) return null;
  if (!originOk(req)) return { status: 403, error: 'bad_origin' };
  if (!csrfOk(req, sess)) return { status: 403, error: 'csrf' };
  return null;
}

module.exports = { clientKey, configured, login, verify, logout, checkStateChange, SESSION_COOKIE, CSRF_COOKIE, MAX_FAILS, parseCookies, _mem: mem };
