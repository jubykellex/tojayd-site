-- bookings_no_overlap: the database refuses two settled stays for the same nights.
--
-- WHY: confirm() in api/_lib/booking.js cannot hold a lock across statements (the Neon HTTP driver runs one autocommit
-- statement per call), so two payments for overlapping dates could both be marked paid. With this constraint the single
-- UPDATE ... SET status = 'paid' is the decision: Postgres rejects the second one with SQLSTATE 23P01 (exclusion_violation)
-- and the code turns that into refund_due. It holds however requests interleave, crash or retry.
--
-- HOUSE-WIDE ON PURPOSE: AGENTS.md says "The house is one unit: any booking blocks every stay option". So stay_option is
-- deliberately NOT part of the constraint: a master-suite stay and an entire-home stay for the same nights must clash.
-- Do not add stay_option here.
--
-- Covers status paid, confirmed and registered (the settled part of BLOCKING in booking.js; unpaid holds are not money yet).
-- Platform bookings (Airbnb, Booking.com, Vrbo) live only in the iCal feeds, so the database cannot see them:
-- the feed check at payment time in confirm() stays necessary.
-- Ranges are [check_in, check_out): a stay ending on the day another starts is allowed.
--
-- NEEDS btree_gist, which is NOT installed in production (only plpgsql). Creating an extension needs a privileged role,
-- so THE OWNER must run this migration (or run "CREATE EXTENSION btree_gist;" first from the Neon console).
--
-- ORDER OF OPERATIONS
--   1. Run db/precheck_bookings_overlap.sql (read-only). It must list no overlapping pairs, or the ALTER TABLE below fails.
--   2. Apply this migration to a PREVIEW / branch database first and run npm run test:integration against it.
--   3. Production only with J's approval.
--   DEPLOYMENT ORDER: the code handles 23P01 only if the constraint exists. Without it the old race remains (the code no longer
--   re-checks afterwards), so apply this migration BEFORE relying on the new confirm() in production.
--
-- Safe to run more than once.

CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap' AND conrelid = 'bookings'::regclass) THEN
    ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
      EXCLUDE USING gist (daterange(check_in, check_out, '[)') WITH &&)
      WHERE (status IN ('paid','confirmed','registered'));
  END IF;
END
$$;
