// Short-lived signature for an ID file that is still stored in the database.
'use strict';
const crypto = require('crypto');

function fileSig(id, exp) {
  return crypto.createHmac('sha256', process.env.ADMIN_PASSWORD || '').update(String(id) + '.' + String(exp)).digest('base64url');
}

function signedFilePath(id, ttlMs = 5 * 60 * 1000) {
  const exp = Date.now() + ttlMs;
  return '/api/file/?id=' + id + '&exp=' + exp + '&sig=' + fileSig(id, exp);
}

module.exports = { fileSig, signedFilePath };
