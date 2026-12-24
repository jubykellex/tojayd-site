-- Rollback for 20261224_ops_portal.sql. Drops only the site booking tables this migration added.
DROP TABLE IF EXISTS booking_terms;
DROP TABLE IF EXISTS calendar_blocks;
