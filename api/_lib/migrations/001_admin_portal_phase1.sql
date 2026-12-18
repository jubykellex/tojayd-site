-- TOJAYD admin portal, phase 1. Run ONLY against Neon branch crm-dev (scripts/migrate-crm-dev.mjs enforces this).
-- Additive and idempotent: creates the crm schema and public.calendar_blocks. It never alters or deletes existing rows or columns,
-- and does not touch public.bookings (portal terms live in crm.booking_terms).

CREATE SCHEMA IF NOT EXISTS crm;

-- Pipeline: 7 active stages, then 3 archive statuses (reopenable).
CREATE TABLE IF NOT EXISTS crm.pipeline_stages (
  code text PRIMARY KEY,
  label text NOT NULL,
  position int NOT NULL,
  is_terminal boolean NOT NULL DEFAULT false
);
INSERT INTO crm.pipeline_stages (code, label, position, is_terminal) VALUES
  ('new', 'New', 1, false), ('drafted', 'Drafted', 2, false), ('sent', 'Sent', 3, false), ('replied', 'Replied', 4, false),
  ('qualified', 'Qualified', 5, false), ('hold', 'Hold', 6, false), ('bounced', 'Bounced', 7, false),
  ('won', 'Won', 8, true), ('lost', 'Lost', 9, true), ('do_not_contact', 'Do not contact', 10, true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS crm.organisations (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  name_norm text NOT NULL,
  segment text,
  website text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS organisations_name_norm_key ON crm.organisations (name_norm);

CREATE TABLE IF NOT EXISTS crm.contacts (
  id bigserial PRIMARY KEY,
  organisation_id bigint REFERENCES crm.organisations(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text,
  email_norm text,
  phone_e164 text,
  role_title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_email_norm_key ON crm.contacts (email_norm) WHERE email_norm IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS contacts_phone_key ON crm.contacts (phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX IF NOT EXISTS contacts_org_idx ON crm.contacts (organisation_id);

CREATE TABLE IF NOT EXISTS crm.leads (
  id bigserial PRIMARY KEY,
  organisation_id bigint REFERENCES crm.organisations(id) ON DELETE SET NULL,
  contact_id bigint REFERENCES crm.contacts(id) ON DELETE SET NULL,
  stage text NOT NULL DEFAULT 'new' REFERENCES crm.pipeline_stages(code),
  segment text,
  priority text NOT NULL DEFAULT 'B' CHECK (priority IN ('A','B','C')),
  channel text,
  fit_notes text,
  next_follow_up_on date,
  last_touch_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_stage_idx ON crm.leads (stage);
CREATE INDEX IF NOT EXISTS leads_follow_up_idx ON crm.leads (next_follow_up_on) WHERE next_follow_up_on IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm.saved_views (
  id bigserial PRIMARY KEY,
  object_type text NOT NULL CHECK (object_type IN ('leads','contacts','organisations')),
  name text NOT NULL,
  view_kind text NOT NULL DEFAULT 'table' CHECK (view_kind IN ('table','kanban')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort jsonb NOT NULL DEFAULT '{}'::jsonb,
  visible_columns jsonb NOT NULL DEFAULT '[]'::jsonb,
  pinned boolean NOT NULL DEFAULT false,
  created_by text NOT NULL DEFAULT 'owner',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_views_name_key ON crm.saved_views (object_type, name);

-- Record timeline: one row per event on a lead, contact, organisation or booking.
CREATE TABLE IF NOT EXISTS crm.activities (
  id bigserial PRIMARY KEY,
  entity_type text NOT NULL CHECK (entity_type IN ('lead','contact','organisation','booking')),
  entity_id bigint NOT NULL,
  kind text NOT NULL,
  summary text NOT NULL,
  body text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor text NOT NULL DEFAULT 'owner',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activities_entity_idx ON crm.activities (entity_type, entity_id, created_at DESC);

-- Audit log: who did what to which record. Never request bodies, contact details, tokens or free text.
CREATE TABLE IF NOT EXISTS crm.audit_log (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  reason_code text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON crm.audit_log (created_at DESC);

-- Portal terms for a booking (kept out of public.bookings on purpose).
CREATE TABLE IF NOT EXISTS crm.booking_terms (
  booking_id bigint PRIMARY KEY,
  stay_option text NOT NULL,
  nights int NOT NULL,
  list_room_total_ngn bigint NOT NULL,
  agreed_room_total_ngn bigint NOT NULL,
  deposit_ngn bigint NOT NULL DEFAULT 0,
  agent_code text,
  guest_phone_e164 text,
  guest_email_norm text,
  commission_rate_bps int NOT NULL DEFAULT 0,
  commission_ngn bigint NOT NULL DEFAULT 0,
  net_nightly_ngn int,
  floor_breach boolean NOT NULL DEFAULT false,
  floor_override_reason text,
  min_stay_override_reason text,
  lead_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_terms_agent_idx ON crm.booking_terms (agent_code);

-- Login brute-force counters (hashed client key) and revoked sessions (hashed session id).
CREATE TABLE IF NOT EXISTS crm.admin_login_attempts (
  key_hash text PRIMARY KEY,
  failures int NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);
CREATE TABLE IF NOT EXISTS crm.revoked_sessions (
  sid_hash text PRIMARY KEY,
  revoked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Owner date blocks. Any active block locks all four stay sizes (shared inventory).
CREATE TABLE IF NOT EXISTS public.calendar_blocks (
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
CREATE INDEX IF NOT EXISTS calendar_blocks_active_idx ON public.calendar_blocks (check_in, check_out) WHERE released_at IS NULL;
