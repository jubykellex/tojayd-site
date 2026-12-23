// Shared helpers for the /api functions: database, JSON responses, tokens, admin check.
'use strict';
const crypto = require('crypto');

let _sql = null;
// Returns an async query(text, params) -> rows. Tests set global.__TOJAYD_DB to a stand-in.
function db() {
  if (global.__TOJAYD_DB) return global.__TOJAYD_DB;
  if (!process.env.DATABASE_URL) return null;
  if (!_sql) {
    const { neon } = require('@neondatabase/serverless');
    const sql = neon(process.env.DATABASE_URL);
    _sql = (text, params) => sql.query(text, params || []);
  }
  return _sql;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
const fail = (res, status, error) => send(res, status, { error });

// Wraps a handler: database must be configured, errors become a plain 500.
function handler(fn) {
  return async (req, res) => {
    const q = db();
    if (!q) return fail(res, 503, 'not_configured');
    try { await fn(req, res, q); }
    catch (e) { console.error(e); if (!res.headersSent) fail(res, 500, 'server_error'); }
  };
}

const newToken = () => crypto.randomBytes(18).toString('base64url');
const validToken = t => typeof t === 'string' && /^[\w-]{20,40}$/.test(t);

function query(req) { return new URL(req.url, 'http://x').searchParams; }
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

// Admin: header x-admin-key must equal the ADMIN_PASSWORD setting.
async function isAdmin(req) {
  const want = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers['x-admin-key'] || '');
  if (want.length < 10) return false;
  const a = crypto.createHash('sha256').update(got).digest(), b = crypto.createHash('sha256').update(want).digest();
  const ok = crypto.timingSafeEqual(a, b);
  if (ok) { req.portalUser = { role: 'owner', name: 'Owner (emergency password)', emergency: true }; return true; }
  // Or a signed session for a portal account (email + password). The account must still be active.
  if (got.startsWith('ps.')) {
    const claims = require('./portal-auth').readUserSession(got);
    if (claims) {
      const q = db();
      if (q) {
        try {
          const rows = await q('SELECT id, email, name, role, active FROM portal_users WHERE id = $1', [claims.uid]);
          if (rows[0] && rows[0].active) { req.portalUser = rows[0]; return true; }
        } catch (e) { console.error('portal session check failed'); }
      }
    }
    await new Promise(r => setTimeout(r, 700));
    return false;
  }
  // Or a signed session key issued by an older email sign-in link (api/portal-login.js).
  if (got.startsWith('ms.') && require('./magic').checkSession(got)) { req.portalUser = { role: 'owner', name: 'Owner' }; return true; }
  await new Promise(r => setTimeout(r, 700)); // slow down guessing
  return false;
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 64);
}

const str = (v, max = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));

module.exports = { db, send, fail, handler, newToken, validToken, query, body, isAdmin, clientIp, str, isDate };
