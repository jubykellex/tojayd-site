-- Direct booking tables for TOJAYD Stays. Safe to run more than once.
-- Extends the existing guest_invites and guest_files tables. Does not drop data.

CREATE TABLE IF NOT EXISTS bookings (
  id serial PRIMARY KEY,
  reference text,
  channel text NOT NULL DEFAULT 'direct',
  stay_option text,
  guest_name text,
  guest_email text,
  guest_phone text,
  check_in date,
  check_out date,
  guests int,
  status text NOT NULL DEFAULT 'pending_payment',
  currency text NOT NULL DEFAULT 'NGN',
  amount_ngn int,
  amount_kobo int,
  quote jsonb,
  promo_code text,
  offer_id text,
  paystack_reference text,
  paystack_status text,
  paid_at timestamptz,
  notes text,
  hold_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reference text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS channel text DEFAULT 'direct';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stay_option text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_name text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_email text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_phone text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS check_in date;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS check_out date;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guests int;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status text DEFAULT 'pending_payment';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS currency text DEFAULT 'NGN';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS amount_ngn int;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS amount_kobo int;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS quote jsonb;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS promo_code text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS offer_id text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paystack_reference text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paystack_status text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hold_expires_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS bookings_reference ON bookings (reference);
CREATE INDEX IF NOT EXISTS bookings_dates ON bookings (check_in, check_out);
CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status);

ALTER TABLE guest_invites ADD COLUMN IF NOT EXISTS guest_email_hint text;
ALTER TABLE guest_invites ADD COLUMN IF NOT EXISTS pay_invite_key text;
CREATE UNIQUE INDEX IF NOT EXISTS guest_invites_pay_key ON guest_invites (pay_invite_key);

ALTER TABLE guest_files ALTER COLUMN data_b64 DROP NOT NULL;
ALTER TABLE guest_files ADD COLUMN IF NOT EXISTS blob_path text;
ALTER TABLE guest_files ADD COLUMN IF NOT EXISTS blob_url text;

CREATE TABLE IF NOT EXISTS promo_redemptions (
  id serial PRIMARY KEY,
  booking_id int,
  code text,
  offer_id text,
  email text,
  amount_ngn int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS promo_redemptions_booking_code ON promo_redemptions (booking_id, code) WHERE code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS promo_redemptions_booking_offer ON promo_redemptions (booking_id, offer_id) WHERE offer_id IS NOT NULL;
