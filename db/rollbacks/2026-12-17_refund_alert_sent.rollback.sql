-- Rollback of 2026-12-17_refund_alert_sent.sql. Re-runnable.
-- Roll back 2026-12-17b_alert_leases first (it needs this column to exist). DATA LOSS: which refund alerts were already claimed.
-- The code falls back to "one alert from the call that made the booking refund_due" (a failed send is not retried).
ALTER TABLE bookings DROP COLUMN IF EXISTS refund_alert_sent_at;
