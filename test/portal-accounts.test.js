'use strict';
const test = require('node:test'), assert = require('node:assert');
const A = require('../api/_lib/portal-auth');
const S = require('../api/_lib/server');
const handler = require('../api/portal-login.js');

process.env.ADMIN_PASSWORD = 'unit-test-admin-password';
process.env.CRON_SECRET = 'unit-test-cron-secret';
process.env.RESEND_API_KEY = 're_unit_test';
delete process.env.MAIL_FROM;

// In-memory stand-in for portal_users.
function fakeDb() {
  const users = [
    { id: 1, email: 'tojaydlagos@gmail.com', name: 'Jubril Oderinde', role: 'owner', password_hash: null, setup_token_hash: null, setup_expires_at: null, active: true, last_login_at: null },
    { id: 2, email: 'damitemi33@gmail.com', name: 'Mrs Dami', role: 'ops', password_hash: null, setup_token_hash: null, setup_expires_at: null, active: true, last_login_at: null },
  ];
  let next = 3;
  const pub = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active, has_password: !!u.password_hash, last_login_at: u.last_login_at });
  const q = async (text, p = []) => {
    if (/SELECT id, email, name, role, active FROM portal_users WHERE id = \$1/.test(text)) return users.filter(u => u.id === p[0]).map(u => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active }));
    if (/SELECT id, email, name, role, active, password_hash FROM portal_users WHERE email=\$1/.test(text)) return users.filter(u => u.email === p[0]).map(u => ({ ...u }));
    if (/UPDATE portal_users SET last_login_at=now\(\) WHERE id=\$1/.test(text)) { users.find(u => u.id === p[0]).last_login_at = new Date(); return []; }
    if (/SELECT id, name, active FROM portal_users WHERE email=\$1/.test(text)) return users.filter(u => u.email === p[0]).map(u => ({ id: u.id, name: u.name, active: u.active }));
    if (/SET setup_token_hash=\$2/.test(text)) { const u = users.find(u => u.id === p[0]); u.setup_token_hash = p[1]; u.setup_expires_at = Date.now() + Number(p[2]) * 1000; return []; }
    if (/WHERE setup_token_hash=\$1 AND setup_expires_at > now\(\) AND active/.test(text) && /^SELECT/.test(text)) return users.filter(u => u.setup_token_hash === p[0] && u.setup_expires_at > Date.now() && u.active).map(u => ({ id: u.id, email: u.email, name: u.name, role: u.role }));
    if (/SET password_hash=\$2, setup_token_hash=NULL/.test(text)) {
      const u = users.find(u => u.id === p[0] && u.setup_token_hash === p[2] && u.setup_expires_at > Date.now() && u.active);
      if (!u) return [];
      u.password_hash = p[1]; u.setup_token_hash = null; u.setup_expires_at = null; u.last_login_at = new Date();
      return [{ id: u.id, email: u.email, name: u.name, role: u.role }];
    }
    if (/FROM portal_users ORDER BY/.test(text)) return users.map(pub);
    if (/SELECT id FROM portal_users WHERE email=\$1/.test(text)) return users.filter(u => u.email === p[0]).map(u => ({ id: u.id }));
    if (/INSERT INTO portal_users/.test(text)) { const u = { id: next++, email: p[0], name: p[1], role: p[2], password_hash: null, setup_token_hash: null, setup_expires_at: null, active: true, last_login_at: null }; users.push(u); return [{ id: u.id }]; }
    if (/has_password.*FROM portal_users WHERE id=\$1/.test(text)) return users.filter(u => u.id === p[0]).map(pub);
    if (/SELECT id, active FROM portal_users WHERE id=\$1/.test(text)) return users.filter(u => u.id === p[0]).map(u => ({ id: u.id, active: u.active }));
    if (/SELECT id, role FROM portal_users WHERE id=\$1/.test(text)) return users.filter(u => u.id === p[0]).map(u => ({ id: u.id, role: u.role }));
    if (/SET active=\$2/.test(text)) { const u = users.find(u => u.id === p[0]); u.active = p[1]; if (!p[1]) { u.setup_token_hash = null; u.setup_expires_at = null; } return [pub(u)]; }
    throw new Error('unexpected SQL: ' + text);
  };
  q.users = users;
  return q;
}
function mockRes() { const r = { statusCode: 0, headers: {}, body: '' }; r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; }; r.end = b => { r.body = b == null ? '' : String(b); }; return r; }
async function post(body, headers = {}) {
  const res = mockRes();
  await handler({ method: 'POST', url: '/api/portal-login/', headers: { host: 'tojaydlagos.com', ...headers }, body }, res);
  return { s: res.statusCode, j: JSON.parse(res.body || '{}') };
}
const tokenFrom = url => decodeURIComponent(url.split('setup=')[1]);

test.beforeEach(() => { global.__TOJAYD_DB = fakeDb(); A._resetLimits(); });
test.afterEach(() => { delete global.__TOJAYD_DB; });

test('password hash: scrypt with random salt, verifies only the right password', () => {
  const h1 = A.hashPassword('a strong password'), h2 = A.hashPassword('a strong password');
  assert.match(h1, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h1, h2);
  assert.ok(!h1.includes('a strong password'));
  assert.equal(A.verifyPassword('a strong password', h1), true);
  assert.equal(A.verifyPassword('a strong passworD', h1), false);
  assert.equal(A.verifyPassword('x', null), false);
  assert.equal(A.verifyPassword('x', 'plain'), false);
});

test('user session: signed claims verify; tampering, expiry and other secrets fail', () => {
  const s = A.makeUserSession({ id: 2, email: 'damitemi33@gmail.com', name: 'Mrs Dami', role: 'ops' });
  const c = A.readUserSession(s.session);
  assert.equal(c.uid, 2); assert.equal(c.role, 'ops'); assert.equal(c.name, 'Mrs Dami');
  const parts = s.session.split('.');
  const forged = Buffer.from(JSON.stringify({ uid: 1, role: 'owner', exp: c.exp })).toString('base64url');
  assert.equal(A.readUserSession('ps.' + forged + '.' + parts[2]), null);
  assert.equal(A.readUserSession(s.session, Date.now() + A.SESSION_TTL_MS + 1000), null);
  process.env.CRON_SECRET = 'changed';
  assert.equal(A.readUserSession(s.session), null);
  process.env.CRON_SECRET = 'unit-test-cron-secret';
});

test('isAdmin accepts emergency password and active account sessions; rejects inactive accounts', async () => {
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': 'unit-test-admin-password' } }), true);
  const s = A.makeUserSession({ id: 2, email: 'damitemi33@gmail.com', name: 'Mrs Dami', role: 'ops' }).session;
  const req = { headers: { 'x-admin-key': s } };
  assert.equal(await S.isAdmin(req), true);
  assert.equal(req.portalUser.role, 'ops');
  global.__TOJAYD_DB.users[1].active = false;
  assert.equal(await S.isAdmin({ headers: { 'x-admin-key': s } }), false);
});

test('setup link: complete once, sign in with email + password, reuse fails', async () => {
  const owner = process.env.ADMIN_PASSWORD;
  let r = await post({ action: 'team_setup_link', id: 2 }, { 'x-admin-key': owner });
  assert.equal(r.s, 200);
  const token = tokenFrom(r.j.setup_url);
  r = await post({ action: 'setup_info', token });
  assert.equal(r.j.name, 'Mrs Dami');
  r = await post({ action: 'complete_setup', token, password: 'short' });
  assert.equal(r.s, 400);
  r = await post({ action: 'complete_setup', token, password: 'dami-password-1' });
  assert.equal(r.s, 200);
  assert.equal(A.readUserSession(r.j.session).email, 'damitemi33@gmail.com');
  r = await post({ action: 'complete_setup', token, password: 'another-password' });
  assert.equal(r.s, 401);
  r = await post({ action: 'login', email: 'DamiTemi33@gmail.com ', password: 'dami-password-1' });
  assert.equal(r.s, 200);
  assert.equal(r.j.user.name, 'Mrs Dami');
  assert.ok(global.__TOJAYD_DB.users[1].last_login_at);
  r = await post({ action: 'login', email: 'damitemi33@gmail.com', password: 'wrong-password' });
  assert.equal(r.s, 401);
});

test('setup link: expired token is refused', async () => {
  let r = await post({ action: 'team_setup_link', id: 2 }, { 'x-admin-key': process.env.ADMIN_PASSWORD });
  const token = tokenFrom(r.j.setup_url);
  global.__TOJAYD_DB.users[1].setup_expires_at = Date.now() - 1000;
  r = await post({ action: 'complete_setup', token, password: 'dami-password-1' });
  assert.equal(r.s, 401);
  assert.equal(r.j.error, 'setup_invalid_or_expired');
});

test('owner setup email goes to the Resend owner address while MAIL_FROM is unset; rate limited', async () => {
  const sent = [];
  const real = global.fetch;
  global.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, text: async () => '{}' }; };
  try {
    let r = await post({ action: 'request_owner_setup' });
    assert.equal(r.s, 200);
    assert.deepEqual(sent[0].to, ['oderinde12345@gmail.com']);
    assert.equal(sent[0].subject, 'Set your TOJAYD Portal password');
    assert.ok(!JSON.stringify(r.j).includes('setup='));
    r = await post({ action: 'request_owner_setup' });
    assert.equal(r.s, 429);
    const u = global.__TOJAYD_DB.users[0];
    assert.ok(u.setup_token_hash && u.setup_expires_at > Date.now() + 29 * 60 * 1000);
  } finally { global.fetch = real; }
});

test('team endpoints are owner only; ops cannot list; add returns a setup link once', async () => {
  const ops = A.makeUserSession({ id: 2, email: 'damitemi33@gmail.com', name: 'Mrs Dami', role: 'ops' }).session;
  let r = await post({ action: 'team_list' }, { 'x-admin-key': ops });
  assert.equal(r.s, 403);
  r = await post({ action: 'team_list' });
  assert.equal(r.s, 401);
  const owner = process.env.ADMIN_PASSWORD;
  r = await post({ action: 'team_list' }, { 'x-admin-key': owner });
  assert.equal(r.s, 200);
  assert.equal(r.j.users.length, 2);
  assert.ok(!JSON.stringify(r.j).includes('password_hash'));
  r = await post({ action: 'team_add', name: 'New Person', email: 'new@example.com', role: 'staff' }, { 'x-admin-key': owner });
  assert.equal(r.s, 200);
  assert.match(r.j.setup_url, /^https:\/\/tojaydlagos\.com\/admin\/\?setup=/);
  r = await post({ action: 'team_add', name: 'Dup', email: 'new@example.com' }, { 'x-admin-key': owner });
  assert.equal(r.s, 409);
  r = await post({ action: 'team_set_active', id: 1, active: false }, { 'x-admin-key': owner });
  assert.equal(r.s, 409);
  r = await post({ action: 'team_set_active', id: 2, active: false }, { 'x-admin-key': owner });
  assert.equal(r.s, 200);
  assert.equal(r.j.user.active, false);
});

test('login before a password is set says so; foreign origin refused', async () => {
  let r = await post({ action: 'login', email: 'tojaydlagos@gmail.com', password: 'whatever1' });
  assert.equal(r.j.error, 'password_not_set');
  r = await post({ action: 'login', email: 'tojaydlagos@gmail.com', password: 'whatever1' }, { origin: 'https://evil.example' });
  assert.equal(r.s, 403);
});
