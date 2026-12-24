-- Rollback for 20261224_ops_portal.sql. Drops only the tables this migration added.
DROP TABLE IF EXISTS whatsapp_inbox;
DROP TABLE IF EXISTS crm_booking_terms;
DROP TABLE IF EXISTS crm_followup_drafts;
DROP TABLE IF EXISTS crm_lead_events;
DROP TABLE IF EXISTS crm_leads;
DROP TABLE IF EXISTS calendar_blocks;
