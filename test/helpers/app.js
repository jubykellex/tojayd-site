// Test harness: an in-process Postgres (PGlite), the real migration, and a req/res shim that drives the real /api handlers.
'use strict';
const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const ROOT = path.join(__dirname, '..', '..');
const PASSWORD = 'test-password-1234';
const HOST = 'portal.test';

// The production bookings table is not in the repo; this mirrors the columns the site code reads and writes.
const BOOKINGS_SQL = `
CREATE TABLE IF NOT EXISTS bookings (
  id serial PRIMARY KEY, channel text NOT NULL DEFAULT 'website', stay_option text NOT NULL, guest_name text,
  check_in date NOT NULL, check_out date NOT NULL, guests int, amount bigint, currency text DEFAULT 'NGN', deposit bigint,
  status text NOT NULL, notes text, created_at timestamptz NOT NULL DEFAULT now(), link_token text
);
CREATE TABLE IF NOT EXISTS site_settings (key text PRIMARY KEY, value text NOT NULL);
`;

async function makeDb({ migrate = true } = {}) {
  const db = new PGlite();
  await db.exec(BOOKINGS_SQL);
  await db.exec(fs.readFileSync(path.join(ROOT, 'api/_lib/schema.sql'), 'utf8'));
  if (migrate) await db.exec(fs.readFileSync(path.join(ROOT, 'api/_lib/migrations/001_admin_portal_phase1.sql'), 'utf8'));
  // Neon returns int8 as strings and PGlite as numbers or BigInt; normalise so handlers see plain values.
  const fix = rows => rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
  const q = async (text, params) => fix((await db.query(text, params || [])).rows);
  q.tx = async stmts => db.transaction(async t => { const out = []; for (const [text, params] of stmts) out.push(fix((await t.query(text, params || [])).rows)); return out; });
  q.raw = db;
  return q;
}

function setup({ migrate = true } = {}) {
  process.env.NODE_ENV = 'test';
  delete process.env.VERCEL_ENV;
  process.env.ADMIN_PASSWORD = PASSWORD;
  delete process.env.ADMIN_KEY; delete process.env.ADMIN_ALLOWED_ORIGINS; delete process.env.ICAL_FEEDS; delete process.env.PAYSTACK_SECRET_KEY;
  return makeDb({ migrate }).then(q => { global.__TOJAYD_DB = q; delete global.__TOJAYD_TEST_ADMIN; return q; });
}

// Calls a handler with a fake request. Resolves { status, headers, json, buffer }.
function call(handler, { method = 'GET', url, headers = {}, body, ip = '10.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const h = { host: HOST, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const req = { method, url, headers: h, body, socket: { remoteAddress: ip }, on() {} };
    const out = {};
    const res = {
      statusCode: 200, headersSent: false,
      setHeader(k, v) { out[k.toLowerCase()] = v; }, getHeader(k) { return out[k.toLowerCase()]; },
      end(data) { this.headersSent = true; let json = null; try { json = JSON.parse(data); } catch (e) { /* binary */ } resolve({ status: this.statusCode, headers: out, json, buffer: data }); },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

const cookiesOf = setCookie => Object.fromEntries([].concat(setCookie || []).map(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; }));

// A signed-in owner: remembers the cookies and sends Origin and the CSRF header on POSTs.
async function login(handler, { password = PASSWORD, ip } = {}) {
  const r = await call(handler, { method: 'POST', url: '/api/admin/', headers: { origin: 'https://' + HOST, 'content-type': 'application/json' }, body: { action: 'login', password }, ip });
  if (r.status !== 200) throw new Error('login failed: ' + r.status);
  const jar = cookiesOf(r.headers['set-cookie']);
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const client = {
    jar, loginResponse: r,
    get: url => call(handler, { url: '/api/admin/' + url, headers: { cookie: cookie() }, ip }),
    post: (body, extra = {}) => call(handler, { method: 'POST', url: '/api/admin/', headers: { cookie: cookie(), origin: 'https://' + HOST, 'x-csrf-token': jar.tjd_csrf, ...extra }, body, ip }),
  };
  return client;
}

module.exports = { makeDb, setup, call, login, cookiesOf, PASSWORD, HOST, ROOT };
