-- Site booking concerns only: owner date blocks and custom booking terms.
-- Does not create a second CRM. Lead, enquiry, follow-up and WhatsApp capture use the tojayd-hq crm schema.
-- Safe to re-run. Does not alter public.bookings rows, including paid test booking id 4.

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

CREATE TABLE IF NOT EXISTS booking_terms (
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
CREATE INDEX IF NOT EXISTS booking_terms_agent_idx ON booking_terms (agent_code);
