-- Rollback of 2026-12-17_booking_pay_refs.sql. Re-runnable.
-- DATA LOSS: every recorded Paystack reference for payment-link attempts is deleted (bookings.pay_ref still holds each booking's latest one).
-- Afterwards a payment on an EARLIER link reference is no longer found (the old H2 bug returns). Also removes duplicate_alert_done_at.
DROP TABLE IF EXISTS booking_pay_refs;
