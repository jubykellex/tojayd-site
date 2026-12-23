-- Rollback for db/migrations/20261223_turnover_checks.sql. Safe to run more than once.
DROP TABLE IF EXISTS turnover_pin_attempts;
DROP TABLE IF EXISTS turnover_checks;
