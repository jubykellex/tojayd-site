-- booking_pay_refs: every Paystack reference ever issued for a booking (H2).
--
-- WHY: startLink() writes a new bookings.pay_ref on every attempt at a payment link. A guest who opens the link twice and pays on the
-- FIRST Paystack page used to get a 404 from the webhook: money taken, booking never confirmed, nobody told. confirm() now also finds
-- a booking through this table.
--   * bookings.pay_ref keeps meaning "the current reference, or the one that settled the booking".
--   * duplicate_flagged_at: set once when a second payment on another reference is flagged for refund (one alert per reference).
--
-- DEPLOY SAFETY: the code works without this table. A missing table (42P01) is caught: checkout behaves as before and only the
-- latest reference resolves. So the code can be deployed first, but references issued BEFORE this migration are not recorded
-- (the backfill below records each booking's current reference). Apply to preview first; production with J's approval.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS booking_pay_refs (
  ref text PRIMARY KEY,
  booking_id integer NOT NULL REFERENCES bookings(id),   -- integer: production bookings.id is integer (nextval('bookings_id_seq'))
  created_at timestamptz NOT NULL DEFAULT now(),
  duplicate_flagged_at timestamptz
);
CREATE INDEX IF NOT EXISTS booking_pay_refs_booking ON booking_pay_refs (booking_id);

INSERT INTO booking_pay_refs (ref, booking_id)
SELECT pay_ref, id FROM bookings WHERE pay_ref IS NOT NULL
ON CONFLICT (ref) DO NOTHING;
