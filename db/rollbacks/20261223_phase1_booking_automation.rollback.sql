-- Rollback for 20261223_phase1_booking_automation.sql. Drops only additive Phase 1 data.
DROP TABLE IF EXISTS scheduled_guest_messages;
DROP TABLE IF EXISTS beds24_sync_log;
ALTER TABLE bookings DROP COLUMN IF EXISTS deposit_cleared_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS deposit_cleared;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_sync_state;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_synced_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_booking_id;
