-- Guest registration tables (Neon project tojayd-hq, database tojayd). Safe to run more than once.
CREATE TABLE IF NOT EXISTS guest_invites (
  id serial PRIMARY KEY,
  token text UNIQUE NOT NULL,
  booking_id int,
  stay_option text NOT NULL CHECK (stay_option IN ('entire','three','two','master')),
  channel text NOT NULL DEFAULT 'direct',
  agent_code text,
  check_in date NOT NULL,
  check_out date NOT NULL,
  guest_name_hint text,
  guest_phone_hint text,
  fee_text text,
  deposit_text text,
  payment_text text,
  created_by text NOT NULL DEFAULT 'guest' CHECK (created_by IN ('owner','guest')),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','submitted','verified','cancelled')),
  details jsonb,
  signature_png text,
  signed_name text,
  signed_at timestamptz,
  signed_ip text,
  signed_ua text,
  doc_hash text,
  owner_signed_name text,
  owner_signed_at timestamptz,
  ids_deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS guest_files (
  id serial PRIMARY KEY,
  invite_id int NOT NULL REFERENCES guest_invites(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('photo_id','passport','visa','selfie','employment','other')),
  mime text NOT NULL,
  filename text,
  size int NOT NULL,
  data_b64 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_files_invite ON guest_files(invite_id);

-- Direct bookings with online payment (Phase 3, 15 Dec 2026).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS email text, ADD COLUMN IF NOT EXISTS phone text, ADD COLUMN IF NOT EXISTS pay_ref text,
  ADD COLUMN IF NOT EXISTS hold_until timestamptz, ADD COLUMN IF NOT EXISTS paid_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_pay_ref_key ON bookings (pay_ref) WHERE pay_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS turnover_checks (
  id serial PRIMARY KEY,
  stay_key text NOT NULL,
  guest_name text NOT NULL,
  stay_dates text NOT NULL,
  check_in_date date,
  check_out_date date,
  rooms_booked text NOT NULL CHECK (rooms_booked IN ('1','2','3','Entire home')),
  check_type text NOT NULL CHECK (check_type IN ('before_arrival','after_checkout')),
  checked_by text NOT NULL,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  video_sent boolean NOT NULL DEFAULT false,
  photo_data_b64 text,
  photo_mime text,
  photo_name text,
  photo_size int,
  submitted_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS turnover_checks_stay_key_idx ON turnover_checks(stay_key, check_type, created_at DESC);
CREATE INDEX IF NOT EXISTS turnover_checks_created_idx ON turnover_checks(created_at DESC);
CREATE TABLE IF NOT EXISTS turnover_pin_attempts (
  ip_hash text PRIMARY KEY,
  failures int NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL
);
