// Private ID storage. Bytes go to Vercel Blob (access: private). The database keeps the pathname only.
// When BLOB_READ_WRITE_TOKEN is unset, the caller may fall back to the existing database copy.
'use strict';

function token() { return process.env.BLOB_READ_WRITE_TOKEN || ''; }

async function putPrivate({ pathname, body, contentType }) {
  if (!token()) return { stored: false };
  const { put } = require('@vercel/blob');
  const blob = await put(pathname, body, {
    access: 'private',
    contentType,
    token: token(),
    addRandomSuffix: true
  });
  return { stored: true, pathname: blob.pathname, url: blob.url };
}

async function signedReadUrl(pathname, ttlMs = 5 * 60 * 1000) {
  if (!token() || !pathname) return null;
  const { issueSignedToken, presignUrl } = require('@vercel/blob');
  const validUntil = Date.now() + ttlMs;
  const signed = await issueSignedToken({
    token: token(),
    pathname,
    operations: ['get'],
    validUntil
  });
  const result = await presignUrl(
    { clientSigningToken: signed.clientSigningToken, delegationToken: signed.delegationToken },
    { access: 'private', operation: 'get', pathname, validUntil }
  );
  return result.presignedUrl;
}

async function removeBlob(url) {
  if (!token() || !url) return;
  const { del } = require('@vercel/blob');
  await del(url, { token: token() });
}

module.exports = { putPrivate, signedReadUrl, removeBlob };
