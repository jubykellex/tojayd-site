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
  guest_email_hint text,
  pay_invite_key text,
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
  data_b64 text,
  blob_path text,
  blob_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_files_invite ON guest_files(invite_id);

-- Bookings, private-file columns and promo redemptions: db/migrations/20261215_direct_booking.sql
-- That file is safe to run on a database that already has these guest tables.
