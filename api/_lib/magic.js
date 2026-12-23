// Email sign-in links for the owner portal (/admin/).
// A link carries a short-lived HMAC-SHA256 token. Opening it swaps the link for a signed session
// key that /admin/ keeps where it keeps the password and sends as x-admin-key. The password itself
// never leaves the server. Signing key: derived from ADMIN_PASSWORD and CRON_SECRET (no new settings).
'use strict';
const crypto = require('crypto');

const LINK_TTL_MS = 15 * 60 * 1000;          // sign-in link: 15 minutes
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;  // signed-in session: 12 hours
const OWNER_EMAIL = 'tojaydlagos@gmail.com'; // fixed destination; the request cannot choose another
const SITE = 'https://tojaydlagos.com';

function key() {
  const a = process.env.ADMIN_PASSWORD || '', c = process.env.CRON_SECRET || '';
  if (a.length < 10) return null;
  return crypto.createHmac('sha256', a + '|' + c).update('tojayd-portal-signing-v1').digest();
}
const configured = () => !!key();

function mac(payload) {
  return crypto.createHmac('sha256', key()).update(payload).digest('base64url');
}
function make(kind, ttl) {
  const payload = kind + '.' + (Date.now() + ttl) + '.' + crypto.randomBytes(12).toString('base64url');
  return payload + '.' + mac(payload);
}
// Returns true only for a well-formed, correctly signed, unexpired token of this kind.
function check(token, kind) {
  if (!configured() || typeof token !== 'string' || token.length > 200) return false;
  const p = token.split('.');
  if (p.length !== 4 || p[0] !== kind || !/^\d{10,16}$/.test(p[1]) || !/^[\w-]{16}$/.test(p[2]) || !/^[\w-]{43}$/.test(p[3])) return false;
  const want = Buffer.from(mac(p[0] + '.' + p[1] + '.' + p[2]));
  const got = Buffer.from(p[3]);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return false;
  return Number(p[1]) > Date.now();
}

const makeLinkToken = () => make('ml', LINK_TTL_MS);
const makeSession = () => ({ key: make('ms', SESSION_TTL_MS), expiresAt: Date.now() + SESSION_TTL_MS });
const checkLinkToken = t => check(t, 'ml');
const checkSession = t => check(t, 'ms');

// Basic rate limit, per warm server instance: at most 3 link emails per 15 minutes in total,
// and at least 60 seconds between two emails. Anyone can press the button, so this caps inbox spam.
const sent = [];
function allowSend(now = Date.now()) {
  while (sent.length && now - sent[0] > LINK_TTL_MS) sent.shift();
  if (sent.length >= 3) return { ok: false, retryAfter: Math.ceil((LINK_TTL_MS - (now - sent[0])) / 1000) };
  if (sent.length && now - sent[sent.length - 1] < 60 * 1000) return { ok: false, retryAfter: Math.ceil((60 * 1000 - (now - sent[sent.length - 1])) / 1000) };
  sent.push(now);
  return { ok: true };
}
const _resetRate = () => { sent.length = 0; };

module.exports = { LINK_TTL_MS, SESSION_TTL_MS, OWNER_EMAIL, SITE, configured, makeLinkToken, makeSession, checkLinkToken, checkSession, allowSend, _resetRate };
