-- bookings.refund_alert_sent_at: makes the "REFUND NEEDED" owner alert send once and survive a failed send (L5).
-- The code claims the alert by setting this column BEFORE sending and clears it again if the send fails, so the next webhook
-- delivery or callback poll sends it.
-- DEPLOY SAFETY: if the column is missing (42703) the code falls back to the old behaviour: one alert, from the call that made
-- the booking refund_due, and a failed send is not retried. Safe to run more than once.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_alert_sent_at timestamptz;
