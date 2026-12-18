-- bookings.confirmation_sent_at / confirmation_done_at: the paid-booking emails (owner "New paid booking" alert + guest confirmation) as ONE lease (N2).
--
-- BEFORE: the emails were sent only by the call that changed the booking to 'paid'. If the process stopped right after that UPDATE, no later
-- delivery sent them and nobody was told. NOW (api/_lib/booking.js sendConfirmation, same lease pattern as the refund alert):
--   confirmation_sent_at = CLAIM time. Set before sending.
--   confirmation_done_at = set after the owner alert (and the guest email, when the guest left an address) went out. Never claimed again.
--   A claim with no done mark older than 10 minutes can be taken again (the process died). A failed send releases the claim at once.
--   Retries come from the webhook, the guest's return page, and the daily cron (api/cleanup.js) for website bookings paid in the last 7 days.
--
-- CRITICAL BACKFILL: every booking that is ALREADY paid, confirmed or registered is marked done (at its paid_at), so deploying does NOT
-- re-send emails for existing paid bookings (including production booking id 4, paid on 15 Dec). The backfill runs ONLY in the same
-- transaction that creates the columns, so re-running this file later can never mark a still-unsent confirmation as done.
--
-- CATCH-UP (only if a website booking is paid AFTER you run this migration but BEFORE the new code is deployed: the old code sends its
-- emails but does not write these columns, so the cron would send them a second time). Run this once, right before merging:
--   UPDATE bookings SET confirmation_sent_at = coalesce(paid_at, now()), confirmation_done_at = coalesce(paid_at, now())
--     WHERE status IN ('paid','confirmed','registered') AND confirmation_done_at IS NULL;
--
-- DEPLOY SAFETY: if the columns are missing (42703) the code falls back to the old behaviour (emails only from the call that settled the
-- booking) and the cron skips the backfill. Nullable columns, so ADD COLUMN is metadata-only. Safe to run more than once.
-- Rollback: db/rollbacks/2026-12-17c_confirmation_sent.rollback.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema() AND table_name = 'bookings' AND column_name = 'confirmation_done_at') THEN
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmation_done_at timestamptz;
    UPDATE bookings SET confirmation_sent_at = coalesce(paid_at, now()), confirmation_done_at = coalesce(paid_at, now())
      WHERE status IN ('paid','confirmed','registered');
  END IF;
END
$$;
-- Plain statements as well, so a half-applied state (one column present) is repaired and the migration is easy to read.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmation_done_at timestamptz;
