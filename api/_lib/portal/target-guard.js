// Fail-closed guard: migration and dev scripts only run against the Neon crm-dev branch.
// Refuses production and any unknown host. Error messages never include the connection string.
'use strict';

const ALLOWED_BRANCH = 'crm-dev';
const ALLOWED_ENDPOINT = 'ep-summer-boat-bj0cc66v';

class TargetGuardError extends Error {
  constructor(reason) { super('Refusing to run: ' + reason); this.name = 'TargetGuardError'; this.reason = reason; }
}

// url: connection string to check (defaults to CRM_DATABASE_URL, then DATABASE_URL). Returns { branch, endpoint } on success; throws otherwise.
function assertCrmDevTarget(env = process.env, url) {
  if (env.CRM_TARGET_BRANCH !== ALLOWED_BRANCH) throw new TargetGuardError('CRM_TARGET_BRANCH must be exactly "' + ALLOWED_BRANCH + '"');
  const raw = url || env.CRM_DATABASE_URL || env.DATABASE_URL;
  if (!raw) throw new TargetGuardError('no database URL is set (CRM_DATABASE_URL)');
  let host;
  try { host = new URL(raw).hostname.toLowerCase(); } catch (e) { throw new TargetGuardError('the database URL could not be parsed'); }
  const endpoint = host.split('.')[0];
  const okHost = host.endsWith('.neon.tech') && (endpoint === ALLOWED_ENDPOINT || endpoint === ALLOWED_ENDPOINT + '-pooler');
  if (!okHost) throw new TargetGuardError('the database host is not the allowed crm-dev endpoint (' + ALLOWED_ENDPOINT + ')');
  return { branch: ALLOWED_BRANCH, endpoint: ALLOWED_ENDPOINT };
}

module.exports = { assertCrmDevTarget, TargetGuardError, ALLOWED_BRANCH, ALLOWED_ENDPOINT };
