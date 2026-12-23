// Owner portal email sign-in.
// POST /api/portal-login/                         -> emails a 15-minute sign-in link to tojaydlagos@gmail.com
// GET  /api/portal-login/?action=status           -> { configured, email: 'configured' } (no secrets)
// GET  /api/portal-login/?action=verify&token=... -> checks the link, redirects to /admin/?ml=...
// GET  /api/portal-login/?action=verify&format=json&token=... -> returns a signed session key
'use strict';
const S = require('./_lib/server');
const M = require('./_lib/magic');
const N = require('./_lib/notify');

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
        // A tapped email link lands here: hand the link to /admin/, which swaps it for a session.
        res.statusCode = 303;
        res.setHeader('Location', good ? '/admin/?ml=' + encodeURIComponent(qs.get('token')) : '/admin/?ml_error=1');
        res.setHeader('Referrer-Policy', 'no-referrer');
        return res.end();
      }
      if (!good) return S.fail(res, 401, 'link_invalid_or_expired');
      const s = M.makeSession();
      return S.send(res, 200, { ok: true, session: s.key, expires_at: s.expiresAt });
    }

    if (req.method === 'POST') {
      // Only the site's own pages may ask for a link.
      const origin = String(req.headers.origin || '');
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      if (origin) { let oh = ''; try { oh = new URL(origin).host; } catch (e) {} if (oh !== host) return S.fail(res, 403, 'forbidden'); }
      if (!M.configured()) return S.fail(res, 503, 'admin_not_configured');
      if (!N.on()) return S.fail(res, 503, 'email_not_configured');
      const rl = M.allowSend();
      if (!rl.ok) { res.setHeader('Retry-After', String(rl.retryAfter)); return S.send(res, 429, { error: 'too_many_requests', retry_after: rl.retryAfter }); }

      const token = M.makeLinkToken();
      const url = M.SITE + '/api/portal-login/?action=verify&token=' + encodeURIComponent(token);
      const r = await N.sendDetailed(M.OWNER_EMAIL, 'Your Tojayd portal sign-in link', {
        label: 'Owner portal',
        heading: 'Sign in to the Tojayd portal',
        lines: [
          'Tap the button to open the owner portal. The link works for 15 minutes.',
          N.button(url, 'Open the portal'),
          'If the button does not open, copy this address into your browser:',
          '<span style="word-break:break-all">' + N.esc(url) + '</span>',
          'If you did not ask for this link, ignore this email. Nothing changes.',
        ],
      });
      if (!r.ok) { console.error('portal sign-in email failed'); return S.send(res, 502, { error: 'email_failed' }); }
      return S.send(res, 200, { ok: true, sent_to: 'tojaydlagos@gmail.com', expires_in_minutes: 15 });
    }

    res.setHeader('Allow', 'GET, POST');
    return S.fail(res, 405, 'method');
  } catch (e) {
    console.error('portal-login error');
    if (!res.headersSent) S.fail(res, 500, 'server_error');
  }
};
