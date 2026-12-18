'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const admin = require('../api/admin');

test.before(async () => { await H.setup(); });

const post = (body, headers = {}, ip) => H.call(admin, { method: 'POST', url: '/api/admin/', headers: { origin: 'https://' + H.HOST, ...headers }, body, ip });

test('unauthenticated requests get 401 and private, no-store', async () => {
  const r = await H.call(admin, { url: '/api/admin/?action=session' });
  assert.equal(r.status, 401);
  assert.equal(r.headers['cache-control'], 'private, no-store');
  for (const a of ['list', 'crm_leads', 'calendar_feed', 'bookings', 'file&id=1', 'dashboard']) assert.equal((await H.call(admin, { url: '/api/admin/?action=' + a })).status, 401, a);
});

test('login sets an HttpOnly Secure SameSite=Lax session cookie plus a readable CSRF cookie', async () => {
  const r = await post({ action: 'login', password: H.PASSWORD }, {}, '10.1.0.1');
  assert.equal(r.status, 200);
  const [session, csrf] = r.headers['set-cookie'];
  assert.match(session, /^tjd_admin_session=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/api\/admin/);
  assert.match(csrf, /^tjd_csrf=[^;]+; Secure; SameSite=Lax/);
  assert.doesNotMatch(csrf, /HttpOnly/);
  assert.equal(r.headers['cache-control'], 'private, no-store');
});

test('session is valid after login, with environment info', async () => {
  const c = await H.login(admin, { ip: '10.1.0.2' });
  const r = await c.get('?action=session');
  assert.equal(r.status, 200);
  assert.equal(r.json.authenticated, true);
  assert.ok('env' in r.json && 'payments' in r.json);
});

test('wrong password gives 401 and no cookie', async () => {
  const r = await post({ action: 'login', password: 'nope-nope-nope' }, {}, '10.1.0.3');
  assert.equal(r.status, 401);
  assert.equal(r.headers['set-cookie'], undefined);
});

test('a tampered or truncated session cookie is rejected', async () => {
  const c = await H.login(admin, { ip: '10.1.0.4' });
  const good = c.jar.tjd_admin_session, [payload, sig] = good.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), exp: 9999999999 })).toString('base64url');
  for (const bad of [forged + '.' + sig, payload + '.' + sig.slice(0, -2) + 'AA', payload, 'x.y', '']) {
    const r = await H.call(admin, { url: '/api/admin/?action=session', headers: { cookie: 'tjd_admin_session=' + bad } });
    assert.equal(r.status, 401, bad.slice(0, 20));
  }
});

test('an expired session is rejected', async () => {
  const c = await H.login(admin, { ip: '10.1.0.5' });
  const real = Date.now;
  Date.now = () => real() + 13 * 3600 * 1000;
  try { assert.equal((await c.get('?action=session')).status, 401); } finally { Date.now = real; }
});

test('logout revokes the session even if the cookie is replayed', async () => {
  const c = await H.login(admin, { ip: '10.1.0.6' });
  const old = c.jar.tjd_admin_session;
  assert.equal((await c.post({ action: 'logout' })).status, 200);
  const r = await H.call(admin, { url: '/api/admin/?action=session', headers: { cookie: 'tjd_admin_session=' + old } });
  assert.equal(r.status, 401);
});

test('POST without the CSRF header is 403', async () => {
  const c = await H.login(admin, { ip: '10.1.0.7' });
  const r = await H.call(admin, { method: 'POST', url: '/api/admin/', headers: { cookie: `tjd_admin_session=${c.jar.tjd_admin_session}; tjd_csrf=${c.jar.tjd_csrf}`, origin: 'https://' + H.HOST }, body: { action: 'crm_stage_update', id: 1, stage: 'sent' } });
  assert.equal(r.status, 403); assert.equal(r.json.error, 'csrf');
});

test('POST with a CSRF header that does not match the cookie is 403', async () => {
  const c = await H.login(admin, { ip: '10.1.0.8' });
  const r = await c.post({ action: 'crm_stage_update', id: 1, stage: 'sent' }, { 'x-csrf-token': 'a-different-token-value-entirely' });
  assert.equal(r.status, 403);
});

test('cross-origin and origin-less POSTs are 403 even with a valid CSRF token', async () => {
  const c = await H.login(admin, { ip: '10.1.0.9' });
  const r1 = await c.post({ action: 'crm_stage_update', id: 1, stage: 'sent' }, { origin: 'https://evil.example' });
  assert.equal(r1.status, 403); assert.equal(r1.json.error, 'bad_origin');
  const r2 = await c.post({ action: 'crm_stage_update', id: 1, stage: 'sent' }, { origin: '' });
  assert.equal(r2.status, 403);
});

test('lockout: five wrong passwords, then 429 even for the right password', async () => {
  const ip = '10.9.9.9';
  for (let i = 0; i < 5; i++) assert.equal((await post({ action: 'login', password: 'wrong-' + i + '-password' }, {}, ip)).status, 401, 'attempt ' + i);
  const r = await post({ action: 'login', password: H.PASSWORD }, {}, ip);
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers['retry-after']) > 0);
  // Another address is unaffected.
  assert.equal((await post({ action: 'login', password: H.PASSWORD }, {}, '10.9.9.10')).status, 200);
});

test('there is no x-admin-key fallback', async () => {
  for (const nodeEnv of ['production', 'test']) {
    process.env.NODE_ENV = nodeEnv;
    const r = await H.call(admin, { url: '/api/admin/?action=list', headers: { 'x-admin-key': H.PASSWORD } });
    assert.equal(r.status, 401, nodeEnv);
    const p = await H.call(admin, { method: 'POST', url: '/api/admin/', headers: { 'x-admin-key': H.PASSWORD, origin: 'https://' + H.HOST }, body: { action: 'cancel', id: 1 } });
    assert.equal(p.status, 401, nodeEnv);
  }
  process.env.NODE_ENV = 'test';
});

test('test-only injection works under NODE_ENV=test and is inert in production or on Vercel', async () => {
  global.__TOJAYD_TEST_ADMIN = true;
  try {
    assert.equal((await H.call(admin, { url: '/api/admin/?action=session' })).status, 200);
    process.env.NODE_ENV = 'production';
    assert.equal((await H.call(admin, { url: '/api/admin/?action=session' })).status, 401);
    process.env.NODE_ENV = 'test'; process.env.VERCEL_ENV = 'preview';
    assert.equal((await H.call(admin, { url: '/api/admin/?action=session' })).status, 401);
  } finally { delete global.__TOJAYD_TEST_ADMIN; process.env.NODE_ENV = 'test'; delete process.env.VERCEL_ENV; }
});

test('ADMIN_KEY is accepted as the password when ADMIN_PASSWORD is unset (login only)', async () => {
  const keep = process.env.ADMIN_PASSWORD; delete process.env.ADMIN_PASSWORD; process.env.ADMIN_KEY = 'fallback-key-12345';
  try {
    assert.equal((await post({ action: 'login', password: 'fallback-key-12345' }, {}, '10.2.0.1')).status, 200);
    assert.equal((await post({ action: 'login', password: H.PASSWORD }, {}, '10.2.0.2')).status, 401);
  } finally { process.env.ADMIN_PASSWORD = keep; delete process.env.ADMIN_KEY; }
});

test('an unconfigured server answers 503, never open', async () => {
  const keep = process.env.ADMIN_PASSWORD; delete process.env.ADMIN_PASSWORD;
  try { assert.equal((await H.call(admin, { url: '/api/admin/?action=session' })).status, 503); } finally { process.env.ADMIN_PASSWORD = keep; }
});

test('lockout key: a forged x-forwarded-for cannot dodge the lockout off Vercel, and Vercel headers are honoured on Vercel', async () => {
  const AUTH = require('../api/_lib/portal/auth');
  const req = (h, ip) => ({ headers: h, socket: { remoteAddress: ip } });
  const saved = process.env.VERCEL_ENV;
  try {
    delete process.env.VERCEL_ENV;
    assert.equal(AUTH.clientKey(req({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' }, '10.0.0.7')), '10.0.0.7');
    process.env.VERCEL_ENV = 'production';
    assert.equal(AUTH.clientKey(req({ 'x-vercel-forwarded-for': '9.9.9.9', 'x-forwarded-for': '1.2.3.4' }, '10.0.0.7')), '9.9.9.9');
    assert.equal(AUTH.clientKey(req({ 'x-real-ip': '8.8.8.8' }, '10.0.0.7')), '8.8.8.8');
    assert.equal(AUTH.clientKey(req({ 'x-forwarded-for': '7.7.7.7, 10.1.1.1' }, '10.0.0.7')), '7.7.7.7');
    assert.equal(AUTH.clientKey(req({}, '10.0.0.7')), '10.0.0.7');
  } finally { if (saved === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = saved; }
  // Five failures with a different forged header each time still lock the same socket.
  const ip = '10.8.8.8';
  for (let i = 0; i < 5; i++) assert.equal((await post({ action: 'login', password: 'wrong-' + i + '-password' }, { 'x-forwarded-for': '203.0.113.' + i }, ip)).status, 401);
  assert.equal((await post({ action: 'login', password: H.PASSWORD }, { 'x-forwarded-for': '203.0.113.99' }, ip)).status, 429);
});
