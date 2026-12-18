'use strict';
// Refusal checks for the Postgres integration test (N3). They run BEFORE any write, extension or schema creation.
// Every message is generic: the connection string is never printed, not even in part.
const PROD_ENDPOINT = 'ep-flat-waterfall-bjy3lw1r';
const PROD_BRANCH = 'br-icy-bonus-bj0xnowi';
// Application tables in "public" whose rows must be identical before and after a run (null in the fingerprint when a table does not exist).
const FINGERPRINT_TABLES = ['bookings', 'guest_invites', 'booking_pay_refs', 'site_settings'];

// Checks on the URLs alone. Returns a reason to refuse, or null.
function urlRefusal(testUrl, databaseUrl) {
  if (databaseUrl && testUrl === databaseUrl) return 'TEST_DATABASE_URL is the same as DATABASE_URL.';
  let host;
  try { host = new URL(testUrl).hostname.toLowerCase(); } catch (e) { return 'TEST_DATABASE_URL could not be parsed as a URL.'; }
  if (host.includes(PROD_ENDPOINT)) return 'TEST_DATABASE_URL points at the production Neon endpoint.';
  return null;
}

// Checks on what the server says about itself (SELECT current_setting('neon.endpoint_id', true), current_setting('neon.branch_id', true)).
// If neither is known the server cannot be proven to be a throwaway one, so refuse unless TEST_DB_ALLOW_NON_NEON=1 (a local Postgres).
function serverRefusal(ids, allowNonNeon) {
  const ep = ids && ids.ep ? String(ids.ep) : '', br = ids && ids.br ? String(ids.br) : '';
  if (ep === PROD_ENDPOINT || br === PROD_BRANCH) return 'The server is the production Neon endpoint or branch.';
  if (!ep && !br && !allowNonNeon) return 'Cannot prove this server is not production (no Neon endpoint or branch id). For a local Postgres set TEST_DB_ALLOW_NON_NEON=1.';
  return null;
}

module.exports = { PROD_ENDPOINT, PROD_BRANCH, FINGERPRINT_TABLES, urlRefusal, serverRefusal };
