# Deploy runbook: `fix/booking-safety` (PR #13)

Plain steps, in order. **Every production step needs J's approval.** Nothing here has been run against production. Never paste a connection string, token or calendar link into chat, a ticket or a commit.

## 0. What the code now needs, and why the order matters

- **`bookings_no_overlap` must exist before, or together with, the code deploy.** It is the database rule that stops two payments for the same nights both being confirmed.
- The new code **checks for it at runtime** (a fail-closed guard). If the constraint is missing, or the check itself fails, then checkout and payment confirmation answer **503 `booking_unavailable`**: no hold is created, no payment is started, and a payment that arrives is **not** marked paid (Paystack retries the webhook). So deploying the code first does not double-book, but it **stops online booking** until the constraint exists. Merge only after step 2c.
- The other migrations are backward compatible: the code copes if they are missing (see each file's header), but apply all of them before merging.
- Phase 1 automation uses its own additive migration (`20261223_phase1_booking_automation.sql`). It adds the Beds24 sync log, scheduled message queue and nullable booking sync/deposit fields. It is safe to apply on a Neon branch for review; this runbook does not authorise production application.
- Merging `fix/booking-safety` to `main` deploys to production automatically (Vercel). Do not merge until the steps below are done.

### Locking, and when to run it (N10) — run outside checkout peak times

Run every production migration **outside checkout peak times** (avoid evenings and the days around a campaign or holiday, and check no guest is mid-payment):

- `ADD CONSTRAINT ... EXCLUDE` builds a GiST index under an **ACCESS EXCLUSIVE** lock on `bookings`: reads and writes on that table wait until it finishes.
- `ADD COLUMN` (nullable) takes a brief ACCESS EXCLUSIVE lock on `bookings`.
- `CREATE UNIQUE INDEX` (not `CONCURRENTLY`) blocks writes to `guest_invites` while it builds.
- `booking_pay_refs` has a foreign key to `bookings`, which takes a short SHARE ROW EXCLUSIVE lock on it.
- With about 4 rows in `bookings` each of these takes a moment, but a checkout that lands during one simply waits. Run them one at a time, not inside a single long transaction.

Production facts checked read-only on 17 Dec 2026: `bookings.id`, `guest_invites.id` and `guest_invites.booking_id` are `integer`; `bookings` has 4 rows (ids 2 released, 3 and 5 expired `pending_payment`, 4 paid on 15 Dec); 0 overlapping settled pairs; 0 duplicate `guest_invites.booking_id`; `btree_gist` was not installed. **Do not touch booking id 4** (1 to 3 Jun 2027, ₦1,000, paid).

## 1. Read-only prechecks (production and preview)

These only read. Run them in the Neon console SQL editor.

1. **Overlapping settled stays.** Run the whole of `db/precheck_bookings_overlap.sql`. It must list **no rows**. If it lists a pair, stop: the constraint cannot be created until the two stays are sorted out by J.
2. **Duplicate invites per booking:**
   ```sql
   SELECT booking_id, count(*) FROM guest_invites WHERE booking_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1;
   ```
   It must return **no rows**, or `2026-12-17b_guest_invites_unique_booking.sql` fails (and creates nothing).
3. **Column types** (should say `integer`):
   ```sql
   SELECT table_name, column_name, data_type FROM information_schema.columns
   WHERE (table_name = 'bookings' AND column_name = 'id') OR (table_name = 'guest_invites' AND column_name IN ('id', 'booking_id'));
   ```
4. **Is `btree_gist` installed?** `SELECT extname FROM pg_extension WHERE extname = 'btree_gist';`. Not installed is expected the first time.

## 2. Apply order

Migrations are applied by hand. All are safe to run again.

### 2a. Preview branch first

1. On a **throwaway Neon branch made from production** (never production itself), run the migrations in the order in 2c.
2. Run `npm run test:integration` against that branch, with `TEST_DATABASE_URL` and `TEST_DB_BRANCH_OK=1` set. It refuses production by URL, endpoint id and branch id, and works in its own temporary schema. Expect every test to pass.
3. Open the preview deployment and follow `docs/test-plan-booking.md`.

### 2b. Production: before you start (**J approval required**)

- **J approval required** for the whole production sequence.
- Pick a quiet time (see the locking note above). Take a Neon branch or snapshot of production first, as a restore point.
- Run the section 1 prechecks on production. **J approval required.**

### 2c. Production: apply order (**J approval required** for every step)

1. **J approval required.** Run `2026-12-17_bookings_no_overlap.sql`. The **owner** runs it, because it creates the `btree_gist` extension.
2. **J approval required.** Confirm it exists (expect exactly one row, definition `EXCLUDE USING gist (daterange(check_in, check_out, '[)'::text) WITH &&) WHERE (...)`, and no `stay_option` in it):
   ```sql
   SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'bookings_no_overlap' AND conrelid = 'bookings'::regclass;
   ```
3. **J approval required.** Apply the remaining migrations in exactly this order:
   1. `2026-12-17_booking_pay_refs.sql`
   2. `2026-12-17b_guest_invites_unique_booking.sql`
   3. `2026-12-17_refund_alert_sent.sql`
   4. `2026-12-17b_alert_leases.sql` (**must come after** `booking_pay_refs` and `refund_alert_sent`)
   5. `2026-12-17c_confirmation_sent.sql` (marks every existing paid booking, including id 4, as already confirmed, so **nothing is re-sent**)
   6. `20261223_phase1_booking_automation.sql` (additive Phase 1 queue and sync tables; staging or branch only until J separately approves production migration)
   7. `20261223_turnover_checks.sql` (additive Phase 2 turnover checklist and PIN rate-limit tables)
   8. `20261223_portal_users.sql` (additive portal accounts table for /admin/ email + password sign-in, seeds the owner and Mrs Dami)
   9. `20261224_ops_portal.sql` (additive CRM leads, owner date blocks, follow-up drafts and WhatsApp inbox; staging or branch only until J separately approves production migration)
4. **J approval required.** If any website booking was paid after step 3.5 and before the merge, run the catch-up statement from the header of `2026-12-17c_confirmation_sent.sql` once, immediately before merging (otherwise that guest could get a second confirmation email from the cron).
5. **J approval required.** Only **then** merge PR #13 to `main`. Vercel deploys `main` automatically. `bookings_no_overlap` must exist before or together with this deploy; without it the new code answers 503 on checkout and confirmation.

Phase 1 environment variables and safe defaults are listed in `.env.example`. Beds24 runs in `dry_run` unless explicitly switched to `live`; guest messages remain in `draft` unless explicitly switched to `live`.

## 3. Post-deploy smoke checks

Use obviously fake data on the Paystack **test** key only if a preview is available; on production do not take a real payment just to test.

1. `GET /api/availability/` returns `blocked`, `feedsOk: true`, and booking id 4's nights (1 and 2 Jun 2027) are blocked.
2. The `/book/` page loads and quotes a price. Starting a checkout (without paying) returns a Paystack link, **not** a 503. If you see "Online booking is briefly unavailable", the constraint is missing: re-run the check in 2c.2.
3. `/admin/` opens; "Website bookings" shows booking id 4 as paid.
4. Vercel runtime logs show **no** `BOOKING SAFETY:` lines. That line means the guard is refusing.
5. No confirmation email arrived for booking id 4 (the backfill marked it done).
6. After the next daily cron run (6am UTC, 7am Lagos) the response of `/api/cleanup/` includes `confirmations: 0` and there are no `confirmation backfill` errors in the logs.
7. In the database: `SELECT id, status, confirmation_sent_at, confirmation_done_at FROM bookings WHERE status = 'paid';` shows both timestamps set for existing paid bookings.

## 4. Rollback SQL

**Order matters.**

1. **Roll the code back first**: in Vercel, "Instant Rollback" to the previous production deployment (or revert the merge on `main`). The old code works with every migration applied or removed, **except** that it has no overlap protection at all, so do not drop `bookings_no_overlap` while it is live unless J accepts that risk.
2. **Then** run the SQL below in this order (reverse of the apply order). Each statement is safe to run twice.
3. **Data-loss caveats** (also in the header of each file): dropping `booking_pay_refs` forgets older payment-link references; dropping the lease or confirmation columns forgets which emails were already sent; dropping the unique index allows a second guest invite for one booking again; dropping the constraint reopens the double-payment race. The `btree_gist` extension is left installed.

Each block is the content of the matching file in `db/rollbacks/`.

### 4.-2 `20261224_ops_portal`

```sql
DROP TABLE IF EXISTS whatsapp_inbox;
DROP TABLE IF EXISTS crm_booking_terms;
DROP TABLE IF EXISTS crm_followup_drafts;
DROP TABLE IF EXISTS crm_lead_events;
DROP TABLE IF EXISTS crm_leads;
DROP TABLE IF EXISTS calendar_blocks;
```

### 4.-1 `20261223_portal_users`

```sql
DROP TABLE IF EXISTS portal_users;
```

### 4.0 `20261223_turnover_checks`

```sql
DROP TABLE IF EXISTS turnover_pin_attempts;
DROP TABLE IF EXISTS turnover_checks;
```

### 4.1 `20261223_phase1_booking_automation`

```sql
DROP TABLE IF EXISTS scheduled_guest_messages;
DROP TABLE IF EXISTS beds24_sync_log;
ALTER TABLE bookings DROP COLUMN IF EXISTS deposit_cleared_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS deposit_cleared;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_sync_state;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_synced_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS beds24_booking_id;
```

### 4.2 `2026-12-17c_confirmation_sent`

```sql
ALTER TABLE bookings DROP COLUMN IF EXISTS confirmation_sent_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS confirmation_done_at;
```

### 4.3 `2026-12-17b_alert_leases`

```sql
ALTER TABLE bookings DROP COLUMN IF EXISTS refund_alert_done_at;
DO $$
BEGIN
  IF to_regclass('booking_pay_refs') IS NOT NULL THEN
    ALTER TABLE booking_pay_refs DROP COLUMN IF EXISTS duplicate_alert_done_at;
  END IF;
END
$$;
```

### 4.4 `2026-12-17_refund_alert_sent`

```sql
ALTER TABLE bookings DROP COLUMN IF EXISTS refund_alert_sent_at;
```

### 4.5 `2026-12-17b_guest_invites_unique_booking`

```sql
DROP INDEX IF EXISTS guest_invites_booking_unique;
```

### 4.6 `2026-12-17_booking_pay_refs`

```sql
DROP TABLE IF EXISTS booking_pay_refs;
```

### 4.7 `2026-12-17_bookings_no_overlap`

```sql
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
```

## 5. Things to know after deploy

- **Empty calendar feed.** If a platform calendar that listed bookings suddenly returns a valid but empty calendar, its previous nights stay blocked, checkout for those dates answers 503 "can't confirm availability", a payment for them goes to `refund_due` with a CHECK note, and J gets one email. It clears when bookings show again. If the bookings were genuinely cancelled and J wants the dates open at once, delete that feed's saved state (the alert email names the key, `feed_nights:` plus 16 characters; it is a hash, not the calendar link). See `docs/test-plan-booking.md` for the limits.
- **Webhook retries.** If the database cannot settle a payment (missing constraint, or an unclear state) the webhook now answers 5xx so Paystack delivers it again.
