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
