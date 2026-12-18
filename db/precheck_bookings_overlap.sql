-- READ-ONLY pre-check for db/migrations/2026-12-17_bookings_no_overlap.sql. Run it before the migration; it changes nothing.
-- Lists no guest names, emails or phone numbers. Query 1 must return no rows and query 2 must show zeros before the constraint can be added.

-- 1. Overlapping pairs among paid / confirmed / registered rows (any stay option: the house is one unit).
SELECT a.id AS id_a, a.status AS status_a, a.stay_option AS stay_a, a.check_in AS in_a, a.check_out AS out_a,
       b.id AS id_b, b.status AS status_b, b.stay_option AS stay_b, b.check_in AS in_b, b.check_out AS out_b
FROM bookings a JOIN bookings b ON a.id < b.id
WHERE a.status IN ('paid','confirmed','registered') AND b.status IN ('paid','confirmed','registered')
  AND daterange(a.check_in, a.check_out, '[)') && daterange(b.check_in, b.check_out, '[)')
ORDER BY a.check_in, a.id;

-- 2. Invalid ranges among those statuses (check_out on or before check_in, or a null date). Both must be 0.
SELECT count(*) FILTER (WHERE check_out <= check_in) AS check_out_not_after_check_in,
       count(*) FILTER (WHERE check_in IS NULL OR check_out IS NULL) AS null_dates,
       count(*) AS settled_rows
FROM bookings WHERE status IN ('paid','confirmed','registered');

-- 3. Is the extension installed? false means the owner must run CREATE EXTENSION btree_gist first.
SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') AS btree_gist_installed,
       EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') AS constraint_already_present;
