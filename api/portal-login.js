// Portal accounts for /admin/.
// POST /api/portal-login/ {action:'login', email, password}        -> signed 12-hour session
// POST /api/portal-login/ {action:'request_owner_setup'}           -> emails the owner a 30-minute password setup link
// POST /api/portal-login/ {action:'setup_info', token}             -> { name, email } for a valid setup link
// POST /api/portal-login/ {action:'complete_setup', token, password} -> saves the password, returns a session
// POST /api/portal-login/ {action:'me'}                            -> who is signed in (x-admin-key)
// POST /api/portal-login/ {action:'team_list'|'team_add'|'team_setup_link'|'team_set_active'} -> owner only
// GET  /api/portal-login/?action=status                            -> readiness (no secrets)
// Older email sign-in link routes (GET verify) are kept for links already sent.
'use strict';
const S = require('./_lib/server');
const M = require('./_lib/magic');
const A = require('./_lib/portal-auth');
const N = require('./_lib/notify');

const USER_COLS = `id, email, name, role, active, (password_hash IS NOT NULL) AS has_password, last_login_at, created_at`;
const slow = () => new Promise(r => setTimeout(r, 500));

function sameOrigin(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  let oh = ''; try { oh = new URL(origin).host; } catch (e) {}
  return oh === host;
}

async function issueSetup(q, id, ttlMs) {
  const token = A.newSetupToken();
  await q(`UPDATE portal_users SET setup_token_hash=$2, setup_expires_at=now() + ($3 || ' seconds')::interval, updated_at=now() WHERE id=$1`,
    [id, A.hashSetupToken(token), String(Math.round(ttlMs / 1000))]);
  return token;
}

async function ownerOnly(req, res) {
  if (!(await S.isAdmin(req))) { S.fail(res, 401, 'not_signed_in'); return false; }
  if (!req.portalUser || req.portalUser.role !== 'owner') { S.fail(res, 403, 'owner_only'); return false; }
  return true;
}

module.exports = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const qs = S.query(req);

    if (req.method === 'GET' && qs.get('action') === 'status') {
      return S.send(res, 200, { configured: M.configured() && N.on(), email_ready: N.on() });
    }
    if (req.method === 'GET' && qs.get('action') === 'verify') {
      if (!M.configured()) return S.fail(res, 503, 'admin_not_configured');
      const good = M.checkLinkToken(qs.get('token'));
      if (qs.get('format') !== 'json') {
        res.statusCode = 303;
        res.setHeader('Location', good ? '/admin/?ml=' + encodeURIComponent(qs.get('token')) : '/admin/?ml_error=1');
        res.setHeader('Referrer-Policy', 'no-referrer');
        return res.end();
      }
      if (!good) return S.fail(res, 401, 'link_invalid_or_expired');
      const s = M.makeSession();
      return S.send(res, 200, { ok: true, session: s.key, expires_at: s.expiresAt });
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return S.fail(res, 405, 'method'); }
    if (!sameOrigin(req)) return S.fail(res, 403, 'forbidden');
    if (!process.env.ADMIN_PASSWORD) return S.fail(res, 503, 'admin_not_configured');

    const b = S.body(req);
    const action = S.str(b.action, 40);
    const q = S.db();
    if (!q) return S.fail(res, 503, 'not_configured');

    // ---------- email + password ----------
    if (action === 'login') {
      const email = A.normEmail(b.email), password = typeof b.password === 'string' ? b.password : '';
      if (!email || !password) return S.fail(res, 400, 'missing_email_or_password');
      const rl = A.limit('login:' + S.clientIp(req), { max: 15, windowMs: 15 * 60 * 1000 });
      if (!rl.ok) { res.setHeader('Retry-After', String(rl.retryAfter)); return S.send(res, 429, { error: 'too_many_requests', retry_after: rl.retryAfter }); }
      const rows = await q(`SELECT id, email, name, role, active, password_hash FROM portal_users WHERE email=$1`, [email]);
      const u = rows[0];
      if (!u || !u.active || !u.password_hash || !A.verifyPassword(password.slice(0, 200), u.password_hash)) {
        await slow();
        return S.fail(res, 401, u && u.active && !u.password_hash ? 'password_not_set' : 'wrong_email_or_password');
      }
      await q(`UPDATE portal_users SET last_login_at=now() WHERE id=$1`, [u.id]);
      const s = A.makeUserSession(u);
      return S.send(res, 200, { ok: true, session: s.session, expires_at: s.expires_at, user: { name: u.name, email: u.email, role: u.role } });
    }

    // ---------- owner first-time setup / forgot password ----------
    if (action === 'request_owner_setup') {
      if (!N.on()) return S.fail(res, 503, 'email_not_configured');
      const rl = A.limit('owner_setup', { max: 3, windowMs: 15 * 60 * 1000, gapMs: 60 * 1000 });
      if (!rl.ok) { res.setHeader('Retry-After', String(rl.retryAfter)); return S.send(res, 429, { error: 'too_many_requests', retry_after: rl.retryAfter }); }
      const rows = await q(`SELECT id, name, active FROM portal_users WHERE email=$1`, [A.OWNER_EMAIL]);
      if (!rows[0] || !rows[0].active) return S.fail(res, 503, 'owner_account_missing');
      const token = await issueSetup(q, rows[0].id, A.OWNER_SETUP_TTL_MS);
      const url = A.setupUrl(token);
      // Resend's test sender only reaches the Resend account owner; once MAIL_FROM is a verified domain, send to the business inbox.
      const to = process.env.MAIL_FROM ? A.OWNER_EMAIL : A.RESEND_OWNER_EMAIL;
      const r = await N.sendDetailed(to, 'Set your TOJAYD Portal password', {
        label: 'Owner portal',
        heading: 'Set your TOJAYD Portal password',
        lines: [
          'Tap the button to choose the password for your portal account (' + A.OWNER_EMAIL + '). The link works for 30 minutes and can be used once.',
          N.button(url, 'Set your portal password'),
          'If the button does not open, copy this address into your browser:',
          '<span style="word-break:break-all">' + N.esc(url) + '</span>',
          'If you did not ask for this, ignore this email. Your password stays the same.',
        ],
      });
      if (!r.ok) { console.error('portal setup email failed'); return S.send(res, 502, { error: 'email_failed' }); }
      return S.send(res, 200, { ok: true, sent_to: to, expires_in_minutes: 30 });
    }

    if (action === 'setup_info' || action === 'complete_setup') {
      const token = typeof b.token === 'string' ? b.token : '';
      if (!A.validSetupToken(token)) return S.fail(res, 401, 'setup_invalid_or_expired');
      const rows = await q(`SELECT id, email, name, role FROM portal_users WHERE setup_token_hash=$1 AND setup_expires_at > now() AND active`, [A.hashSetupToken(token)]);
      if (!rows[0]) return S.fail(res, 401, 'setup_invalid_or_expired');
      if (action === 'setup_info') return S.send(res, 200, { ok: true, name: rows[0].name, email: rows[0].email });

      const problem = A.passwordProblem(b.password);
      if (problem) return S.fail(res, 400, problem);
      // Single use: only the request that clears this exact token succeeds.
      const done = await q(`UPDATE portal_users SET password_hash=$2, setup_token_hash=NULL, setup_expires_at=NULL, last_login_at=now(), updated_at=now()
        WHERE id=$1 AND setup_token_hash=$3 AND setup_expires_at > now() AND active RETURNING id, email, name, role`,
        [rows[0].id, A.hashPassword(b.password), A.hashSetupToken(token)]);
      if (!done[0]) return S.fail(res, 401, 'setup_invalid_or_expired');
      const s = A.makeUserSession(done[0]);
      return S.send(res, 200, { ok: true, session: s.session, expires_at: s.expires_at, user: { name: done[0].name, email: done[0].email, role: done[0].role } });
    }

    // ---------- signed-in ----------
    if (action === 'me') {
      if (!(await S.isAdmin(req))) return S.fail(res, 401, 'not_signed_in');
      const u = req.portalUser || {};
      return S.send(res, 200, { ok: true, user: { name: u.name || 'Owner', email: u.email || null, role: u.role || 'owner' } });
    }

    if (action.startsWith('team_')) {
      if (!(await ownerOnly(req, res))) return;

      if (action === 'team_list') {
        const rows = await q(`SELECT ${USER_COLS} FROM portal_users ORDER BY (role='owner') DESC, name`);
        return S.send(res, 200, { ok: true, users: rows });
      }

      if (action === 'team_add') {
        const name = S.str(b.name, 120), email = A.normEmail(b.email), role = S.str(b.role, 20) || 'staff';
        if (!name) return S.fail(res, 400, 'missing_name');
        if (!A.validEmail(email)) return S.fail(res, 400, 'bad_email');
        if (!['ops', 'staff'].includes(role)) return S.fail(res, 400, 'bad_role');
        const exists = await q(`SELECT id FROM portal_users WHERE email=$1`, [email]);
        if (exists[0]) return S.fail(res, 409, 'email_exists');
        const ins = await q(`INSERT INTO portal_users (email, name, role) VALUES ($1,$2,$3) RETURNING id`, [email, name, role]);
        const token = await issueSetup(q, ins[0].id, A.STAFF_SETUP_TTL_MS);
        const rows = await q(`SELECT ${USER_COLS} FROM portal_users WHERE id=$1`, [ins[0].id]);
        return S.send(res, 200, { ok: true, user: rows[0], setup_url: A.setupUrl(token), expires_in_days: 7 });
      }

      if (action === 'team_setup_link') {
        const id = parseInt(b.id, 10) || 0;
        const rows = await q(`SELECT id, active FROM portal_users WHERE id=$1`, [id]);
        if (!rows[0]) return S.fail(res, 404, 'not_found');
        if (!rows[0].active) return S.fail(res, 409, 'user_inactive');
        const token = await issueSetup(q, id, A.STAFF_SETUP_TTL_MS);
        return S.send(res, 200, { ok: true, setup_url: A.setupUrl(token), expires_in_days: 7 });
      }

      if (action === 'team_set_active') {
        const id = parseInt(b.id, 10) || 0;
        const active = b.active === true;
        const rows = await q(`SELECT id, role FROM portal_users WHERE id=$1`, [id]);
        if (!rows[0]) return S.fail(res, 404, 'not_found');
        if (rows[0].role === 'owner') return S.fail(res, 409, 'owner_cannot_be_disabled');
        const upd = await q(`UPDATE portal_users SET active=$2, setup_token_hash = CASE WHEN $2 THEN setup_token_hash ELSE NULL END,
          setup_expires_at = CASE WHEN $2 THEN setup_expires_at ELSE NULL END, updated_at=now() WHERE id=$1 RETURNING ${USER_COLS}`, [id, active]);
        return S.send(res, 200, { ok: true, user: upd[0] });
      }
      return S.fail(res, 400, 'bad_action');
    }

    // Older magic-link request (no action): no longer offered on the page.
    return S.fail(res, 400, 'bad_action');
  } catch (e) {
    console.error('portal-login error', e && e.code ? e.code : '');
    if (!res.headersSent) S.fail(res, 500, 'server_error');
  }
};
