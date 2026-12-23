-- Additive Phase 1 booking automation tables and status columns. Safe to re-run.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS beds24_booking_id text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS beds24_synced_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS beds24_sync_state text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_cleared boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_cleared_at timestamptz;

CREATE TABLE IF NOT EXISTS beds24_sync_log (
  id bigserial PRIMARY KEY,
  pay_ref text NOT NULL UNIQUE,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  sync_mode text NOT NULL,
  sync_status text NOT NULL,
  payload_json jsonb NOT NULL,
  beds24_booking_id text,
  last_error text,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beds24_sync_log_retry_idx ON beds24_sync_log (updated_at) WHERE sync_status='failed_retryable';

CREATE TABLE IF NOT EXISTS scheduled_guest_messages (
  id bigserial PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  invite_id bigint REFERENCES guest_invites(id) ON DELETE SET NULL,
  message_type text NOT NULL,
  recipient text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT 'whatsapp',
  scheduled_for timestamptz NOT NULL,
  body text NOT NULL,
  attachment_url text,
  requires_id_verified boolean NOT NULL DEFAULT false,
  requires_deposit_cleared boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled',
  draft_preview_json jsonb,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, message_type)
);
CREATE INDEX IF NOT EXISTS scheduled_guest_messages_due_idx ON scheduled_guest_messages (scheduled_for) WHERE status IN ('scheduled','needs_id','awaiting_deposit_clearance');
