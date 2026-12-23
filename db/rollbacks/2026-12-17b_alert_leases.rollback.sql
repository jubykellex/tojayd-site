-- Rollback of 2026-12-17b_alert_leases.sql. Re-runnable (the second column is only touched if booking_pay_refs still exists).
-- DATA LOSS: the "done" marks. The code falls back to claim-once (a crashed claim is not retried).
ALTER TABLE bookings DROP COLUMN IF EXISTS refund_alert_done_at;
DO $$
BEGIN
  IF to_regclass('booking_pay_refs') IS NOT NULL THEN
    ALTER TABLE booking_pay_refs DROP COLUMN IF EXISTS duplicate_alert_done_at;
  END IF;
END
$$;
