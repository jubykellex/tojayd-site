// Daily job (vercel.json "crons"): deletes ID copies 30 days after check-out, and uploads
// from links that were never submitted once the stay has passed. Only ever deletes expired files.
'use strict';
const S = require('./_lib/server');
const Storage = require('./_lib/storage');

module.exports = S.handler(async (req, res, q) => {
  const secret = process.env.CRON_SECRET;
  const auth = String(req.headers.authorization || '');
  const fromCron = secret ? auth === 'Bearer ' + secret : /vercel-cron/i.test(String(req.headers['user-agent'] || ''));
  if (!fromCron) return S.fail(res, 401, 'cron_only');
  const due = await q(`SELECT id FROM guest_invites
    WHERE ids_deleted_at IS NULL AND (check_out + interval '30 days' < now()
      OR (status = 'sent' AND created_at < now() - interval '30 days'))
      AND EXISTS (SELECT 1 FROM guest_files f WHERE f.invite_id = guest_invites.id)`);
  let deleted = 0;
  for (const r of due) {
    const files = await q('SELECT id, blob_url FROM guest_files WHERE invite_id = $1', [r.id]);
    let failed = false;
    for (const f of files) {
      try {
        if (f.blob_url) await Storage.removeBlob(f.blob_url);
        await q('DELETE FROM guest_files WHERE id = $1', [f.id]);
      } catch (e) { failed = true; console.error('id cleanup', e.message); }
    }
    if (!failed) {
      await q('UPDATE guest_invites SET ids_deleted_at = now(), updated_at = now() WHERE id = $1', [r.id]);
      deleted++;
    }
  }
  return S.send(res, 200, { deleted });
});
