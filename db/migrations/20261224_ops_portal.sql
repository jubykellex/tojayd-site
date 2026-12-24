-- Additive operations portal, WhatsApp inbox, lead follow-up drafts, owner date blocks.
-- Safe to re-run. Does not alter public.bookings rows, including paid test booking id 4.
-- Does not store feed URLs, tokens, or the street address.

CREATE TABLE IF NOT EXISTS calendar_blocks (
  id bigserial PRIMARY KEY,
  check_in date NOT NULL,
  check_out date NOT NULL,
  block_type text NOT NULL DEFAULT 'owner_stay' CHECK (block_type IN ('owner_stay','maintenance','direct_hold','offline_booking')),
  notes text,
  created_by text NOT NULL DEFAULT 'owner',
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in)
);
CREATE INDEX IF NOT EXISTS calendar_blocks_active_idx ON calendar_blocks (check_in, check_out) WHERE released_at IS NULL;

CREATE TABLE IF NOT EXISTS crm_leads (
  id bigserial PRIMARY KEY,
  full_name text NOT NULL,
  phone text,
  email text,
  organisation text,
  stay_option text,
  check_in date,
  check_out date,
  guests int,
  channel text NOT NULL DEFAULT 'direct',
  agent_code text,
  stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new','drafted','sent','replied','qualified','hold','won','lost','do_not_contact')),
  notes text,
  source text NOT NULL DEFAULT 'admin',
  next_follow_up_on date,
  created_by text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_leads_stage_idx ON crm_leads (stage, updated_at DESC);

CREATE TABLE IF NOT EXISTS crm_lead_events (
  id bigserial PRIMARY KEY,
  lead_id bigint NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
  from_stage text,
  to_stage text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_lead_events_lead_idx ON crm_lead_events (lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS crm_followup_drafts (
  id bigserial PRIMARY KEY,
  lead_id bigint NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
  day_offset int NOT NULL CHECK (day_offset IN (3, 7)),
  body text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, day_offset)
);

CREATE TABLE IF NOT EXISTS crm_booking_terms (
  booking_id bigint PRIMARY KEY,
  stay_option text NOT NULL,
  nights int NOT NULL,
  list_room_total_ngn bigint NOT NULL,
  agreed_room_total_ngn bigint NOT NULL,
  agent_code text,
  guest_phone text,
  guest_email text,
  commission_rate_bps int NOT NULL DEFAULT 0,
  commission_ngn bigint NOT NULL DEFAULT 0,
  net_nightly_ngn int,
  floor_override_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_booking_terms_agent_idx ON crm_booking_terms (agent_code);

CREATE TABLE IF NOT EXISTS whatsapp_inbox (
  id bigserial PRIMARY KEY,
  wa_message_id text UNIQUE,
  from_e164 text,
  body text,
  received_at timestamptz NOT NULL DEFAULT now(),
  raw_type text
);
CREATE INDEX IF NOT EXISTS whatsapp_inbox_received_idx ON whatsapp_inbox (received_at DESC);
