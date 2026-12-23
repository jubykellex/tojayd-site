'use strict';
const test = require('node:test'), assert = require('node:assert');
const M = require('../api/_lib/magic');
const S = require('../api/_lib/server');
const handler = require('../api/portal-login.js');

process.env.ADMIN_PASSWORD = 'unit-test-admin-password';
process.env.CRON_SECRET = 'unit-test-cron-secret';
delete process.env.RESEND_API_KEY;

function mockRes() {
  const r = { statusCode: 0, headers: {}, body: '' };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  r.end = b => { r.body = b == null ? '' : String(b); r.ended = true; };
  return r;
}
const call = async (method, url, headers = {}, body) => { const res = mockRes(); await handler({ method, url, headers, body }, res); return res; };

test('link token: valid, tampered, wrong kind, expired', () => {
  const t = M.makeLinkToken();
  assert.equal(M.checkLinkToken(t), true);
  assert.equal(M.checkLinkToken(t.slice(0, -2) + (t.endsWith('A') ? 'BB' : 'AA')), false);
  assert.equal(M.checkSession(t), false);
  assert.equal(M.checkLinkToken('garbage'), false);
  assert.equal(M.checkLinkToken(undefined), false);
  const realNow = Date.now;
  Date.now = () => realNow() + M.LINK_TTL_MS + 1000;
  try { assert.equal(M.checkLinkToken(t), false); } finally { Date.now = realNow; }
});

test('session key signed with other secrets is rejected', () => {
  const s = M.makeSession().key;
  assert.equal(M.checkSession(s), true);
  process.env.CRON_SECRET = 'changed';
  assert.equal(M.checkSession(s), false);
  process.env.CRON_SECRET = 'unit-test-cron-secret';
});

test('isAdmin accepts password and email session key, rejects others', async () => {
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': 'unit-test-admin-password' } }), true);
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': M.makeSession().key } }), true);
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': M.makeLinkToken() } }), false);
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': 'wrong' } }), false);
});

test('verify: browser redirect and json exchange', async () => {
  const t = M.makeLinkToken();
  let r = await call('GET', '/api/portal-login/?action=verify&token=' + encodeURIComponent(t));
  assert.equal(r.statusCode, 303);
  assert.ok(String(r.headers.location).startsWith('/admin/?ml='));
  r = await call('GET', '/api/portal-login/?action=verify&token=bad');
  assert.equal(r.headers.location, '/admin/?ml_error=1');
  r = await call('GET', '/api/portal-login/?action=verify&format=json&token=' + encodeURIComponent(t));
  assert.equal(r.statusCode, 200);
  const j = JSON.parse(r.body);
  assert.equal(M.checkSession(j.session), true);
  assert.ok(!r.body.includes(process.env.ADMIN_PASSWORD));
  r = await call('GET', '/api/portal-login/?action=verify&format=json&token=bad');
  assert.equal(r.statusCode, 401);
});

test('POST without email configured returns clean 503; foreign origin 403; GET 405', async () => {
  M._resetRate();
  let r = await call('POST', '/api/portal-login/', { host: 'tojaydlagos.com', origin: 'https://evil.example' }, {});
  assert.equal(r.statusCode, 403);
  r = await call('POST', '/api/portal-login/', { host: 'tojaydlagos.com', origin: 'https://tojaydlagos.com' }, {});
  assert.equal(r.statusCode, 503);
  assert.equal(JSON.parse(r.body).error, 'email_not_configured');
  r = await call('GET', '/api/portal-login/');
  assert.equal(r.statusCode, 405);
  r = await call('GET', '/api/portal-login/?action=status');
  assert.equal(r.statusCode, 200);
  assert.deepEqual(JSON.parse(r.body), { configured: false, email_ready: false });
});

test('POST sends only to the fixed inbox, ignores body recipient, rate limits', async () => {
  M._resetRate();
  process.env.RESEND_API_KEY = 're_unit_test';
  const seen = [];
  const realFetch = global.fetch;
  global.fetch = async (u, o) => { seen.push(JSON.parse(o.body)); return { ok: true, text: async () => '{}' }; };
  try {
    let r = await call('POST', '/api/portal-login/', { host: 'tojaydlagos.com' }, { to: 'someone@example.com' });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(seen[0].to, ['tojaydlagos@gmail.com']);
    assert.ok(!r.body.includes('ml.'));
    r = await call('POST', '/api/portal-login/', { host: 'tojaydlagos.com' }, {});
    assert.equal(r.statusCode, 429);
  } finally { global.fetch = realFetch; delete process.env.RESEND_API_KEY; }
});
