-- Owner alerts as leases (Codex review of 037297b..7634f97, Medium): a crash between "claim" and "send" must not lose an alert.
--
-- BEFORE: refund_alert_sent_at / booking_pay_refs.duplicate_flagged_at were set BEFORE the email was sent and cleared only if the send
-- FAILED. If the process stopped in between (timeout, deploy, crash) the column stayed set, nothing was sent, and nothing would ever retry.
--
-- NOW (api/_lib/booking.js alertOnce):
--   refund_alert_sent_at / duplicate_flagged_at   = CLAIM time. Set before sending.
--   refund_alert_done_at / duplicate_alert_done_at = set AFTER the send succeeded. A row with done set is never claimed again,
--                                                    so a successful send is never repeated.
--   A claim with no done mark older than 10 minutes (LEASE_MIN) may be claimed again: that is the crashed-worker case.
--   A send that fails releases the claim at once (claim column back to NULL) and the next delivery retries immediately.
-- Worst case: the email was sent but writing the done mark failed too, so the alert can repeat once after the lease. Never lost.
--
-- BACKFILL: every row that already carries a claim is marked done at its claim time. Under the old code a claim meant "sent" (except
-- for a crash we cannot detect), so this keeps those alerts from being repeated.
--
-- DEPLOY SAFETY (code can ship before or after this migration): without the done columns (42703) the code falls back to claim-once
-- (the previous behaviour: no lease, a crashed claim is not retried); without refund_alert_sent_at either, to one alert from the call
-- that made the booking refund_due. Requires 2026-12-17_booking_pay_refs.sql and 2026-12-17_refund_alert_sent.sql first.
-- Safe to run more than once.

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_alert_done_at timestamptz;
ALTER TABLE booking_pay_refs ADD COLUMN IF NOT EXISTS duplicate_alert_done_at timestamptz;

UPDATE bookings SET refund_alert_done_at = refund_alert_sent_at
  WHERE refund_alert_sent_at IS NOT NULL AND refund_alert_done_at IS NULL;
UPDATE booking_pay_refs SET duplicate_alert_done_at = duplicate_flagged_at
  WHERE duplicate_flagged_at IS NOT NULL AND duplicate_alert_done_at IS NULL;
