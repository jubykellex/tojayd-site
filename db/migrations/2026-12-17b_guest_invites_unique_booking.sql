-- One guest invite per booking (Codex review of 037297b..7634f97, Medium).
--
-- settledReply() in api/_lib/booking.js reads guest_invites for the booking and inserts one if none exists. Two deliveries of the same
-- paid reference (webhook + the guest's return page) can both read "none" and both insert, giving two registration links.
-- This partial unique index makes the second INSERT a no-op: the code inserts with ON CONFLICT DO NOTHING and re-reads the survivor,
-- so both calls hand out the same link. Invites with no booking (created by hand in /admin/) are not affected.
--
-- PRECHECK (read-only, must return no rows or CREATE UNIQUE INDEX fails; production had 0 duplicates when last checked):
--   SELECT booking_id, count(*) FROM guest_invites WHERE booking_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1;
--
-- DEPLOY SAFETY: the code works with or without this index (ON CONFLICT DO NOTHING needs no index to run). Without it only a truly
-- simultaneous pair can still leave a second row; the code then always returns the oldest one. Safe to run more than once.

CREATE UNIQUE INDEX IF NOT EXISTS guest_invites_booking_unique ON guest_invites (booking_id) WHERE booking_id IS NOT NULL;
