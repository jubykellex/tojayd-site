-- Rollback of 2026-12-17b_guest_invites_unique_booking.sql. Re-runnable. No data is lost.
-- Afterwards two simultaneous deliveries of one payment could create two registration links for a booking again.
DROP INDEX IF EXISTS guest_invites_booking_unique;
