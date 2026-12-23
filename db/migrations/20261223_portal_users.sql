-- Portal accounts: individual email + password sign-in for /admin/ (owner, ops, staff).
-- Idempotent: safe to run again.
CREATE TABLE IF NOT EXISTS portal_users (
  id serial PRIMARY KEY,
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  name text NOT NULL,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','ops','staff')),
  password_hash text,
  setup_token_hash text,
  setup_expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE INDEX IF NOT EXISTS portal_users_setup_idx ON portal_users(setup_token_hash) WHERE setup_token_hash IS NOT NULL;

INSERT INTO portal_users (email, name, role) VALUES
  ('tojaydlagos@gmail.com', 'Jubril Oderinde', 'owner'),
  ('damitemi33@gmail.com', 'Mrs Dami', 'ops')
ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, updated_at = now();
