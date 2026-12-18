-- Rollback of 2026-12-17_bookings_no_overlap.sql. Re-runnable.
-- ROLL THE CODE BACK FIRST (revert the merge on main). The new code refuses checkout and payment (503 booking_unavailable) while this
-- constraint is missing, and the OLD code has no recheck at all, so two payments for the same nights could both be confirmed.
-- The btree_gist extension is left installed on purpose: it is harmless and other objects may use it.
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
