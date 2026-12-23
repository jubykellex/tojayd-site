-- Rollback of 2026-12-17c_confirmation_sent.sql. Re-runnable.
-- ROLL THE CODE BACK FIRST. DATA LOSS: which paid bookings already had their confirmation emails sent. If the NEW code is still running
-- it falls back to the old behaviour (emails only from the call that settled the booking, no cron backfill), so nothing is re-sent.
-- Re-applying the migration later re-runs its backfill, which marks every existing paid booking done again.
ALTER TABLE bookings DROP COLUMN IF EXISTS confirmation_sent_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS confirmation_done_at;
