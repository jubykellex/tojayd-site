# ₦1,000 test-booking plan: `fix/booking-safety` preview

A plan only. Nothing in this file has been run. Every step has an expected result; stop and report if one does not match.

Production deployment (migration order, prechecks, smoke checks, rollback SQL) is a separate document: `docs/deploy-runbook-booking-safety.md`. This plan covers the **preview** only.

## 1. Scope and safety

- **Preview only.** Never run any step against tojaydlagos.com or the production database.
- **Paystack TEST keys only** (`sk_test_...`). No real money moves.
- **No production writes.** All SQL below runs on the preview Neon branch, except section 9, which is a proposal that must not be run without J's approval.
- **Do not touch the 1–3 Jun 2027 ₦1,000 paid test row** (production booking id 4). The test-price override awaits J's sign-off.
- Never paste secrets, `DATABASE_URL` values, feed URLs or share links into chat, commits or tickets. Refer to variables by name.
- Do not print or write down the street address.

## 2. Preconditions (J owns Vercel, Neon and Paystack)

1. **Preview deployment** of `fix/booking-safety` is **Ready**. Access it with a Vercel share link opened once in your browser, or the automation bypass (J's call).
2. **`PAYSTACK_SECRET_KEY` on the Preview environment is a TEST key** (`sk_test_...`). The code treats `sk_test_` as test mode, and the booking page then shows "Test mode: no real money is taken."
3. **`DATABASE_URL` on the Preview environment points to a Neon branch made from production `main`.**
   - Important: the existing Neon preview branch `preview-direct-booking-2026-12-15` does **not** fit this code. Its `bookings` table has the PR #12 columns (`reference`, `guest_email`, `guest_phone`, `amount_ngn`, `amount_kobo`, `quote`, `promo_code`, `offer_id`, `paystack_reference`, `paystack_status`, `hold_expires_at`). It lacks the columns this code uses (`email`, `phone`, `pay_ref`, `hold_until`, `link_token`) and has no `site_settings` table.
   - So either create a **new branch from production `main`** (for example `preview-booking-safety-test`) or reset the existing branch from `main`. Creating or resetting it, and pointing Preview `DATABASE_URL` at it, is J's call.
   - Check before testing: on the preview branch, `bookings` has `email`, `phone`, `pay_ref`, `hold_until`, `link_token`, and `site_settings` exists.
   - **Apply this branch's migrations to the preview branch first**, in the order in `docs/deploy-runbook-booking-safety.md` section 2 (read-only prechecks first). Without `bookings_no_overlap` the "two payments at once" race is not closed, and the code now **refuses checkout and payment confirmation with 503 `booking_unavailable`** while it is missing (see 4.5). Check: `SELECT conname FROM pg_constraint WHERE conname = 'bookings_no_overlap';` returns one row, table `booking_pay_refs` exists, and `bookings` has the `refund_alert_sent_at`, `refund_alert_done_at`, `confirmation_sent_at` and `confirmation_done_at` columns. Applying migrations to the preview branch is a tech-team step; production is not (production follows section 2c of the runbook, with J's approval).
4. **`VERCEL_ENV`** is `preview` automatically on preview deployments. Set **`TEST_PRICE_OVERRIDE=1` on Preview only** (never Production). **Redeploy** after changing any env var.
5. **Paystack dashboard, TEST mode:** set the webhook URL to `https://<preview-host>/api/paystack/`. Not `/api/paystack-webhook`, which exists only on PR #12.
   - **Risk to check:** the preview is protected, and a Vercel share link or bypass does not apply to Paystack's servers. Paystack may not be able to reach the webhook. If it cannot, confirmation still happens when the guest returns to `/book/confirmed/?reference=...`, which calls `GET /api/pay/?ref=` and verifies with Paystack. Test both: step 11 (webhook) tells you which path confirmed the payment.
6. **`SITE_URL` has no effect.** The code does not read it. The Paystack `callback_url` is built from the request host (allowed: `tojaydlagos.com`, `*.vercel.app`, `localhost`), so the return trip lands on the preview. Email links use the hard-coded `https://tojaydlagos.com`, so **links in emails open production pages**, not the preview. Setting `SITE_URL` is harmless.
7. **Other Preview env names the code needs:** `ICAL_FEEDS`, `RESEND_API_KEY`, `MAIL_FROM`, `NOTIFY_TO`, `ADMIN_PASSWORD`. Optional: `FEED_MAX_AGE_MINUTES` (default 30), `FLOOR_NGN_PER_NIGHT` (default 105000).
8. **Use J's own email address as the guest email**, so the guest confirmation goes to J.

## 3. Happy path: a ₦1,000 test booking

Pick dates well away from anything booked and outside 15 Dec to 5 Jan (for example Mon 1 to Wed 3 Mar 2027, entire home, 2 guests). Do not use 1–3 Jun 2027.

1. **Open** `https://<preview-host>/book/`. *Expect:* the page loads; the calendar shows availability.
2. **Quote.** Choose Entire home, check-in 1 Mar 2027, check-out 3 Mar 2027. *Expect:* "2 nights", Total **₦350,000** (the normal price). The ₦1,000 override affects only the charged amount, never the displayed price.
3. **Open the form.** Tap "Book and pay ₦350,000". *Expect:* the details form appears, with the "Test mode" line.
4. **Submit.** Enter a fake name, J's email, a phone number, tick the agreement, tap "Pay ₦350,000 securely". *Expect:* the page goes to a `checkout.paystack.com` page, and Paystack shows **₦1,000** (not ₦350,000).
5. **Check the hold.** On the preview Neon branch run:
   ```sql
   SELECT id, status, amount, hold_until, notes, pay_ref FROM bookings ORDER BY id DESC LIMIT 1;
   ```
   *Expect:* `status = 'pending_payment'`, `amount = 1000`, `hold_until` about 30 minutes ahead, `notes` containing `TEST PRICE (preview override)`, `pay_ref` like `TJW-...`.
6. **Pay with a Paystack test card.** Use the standard success card from Paystack's test-payment docs (https://paystack.com/docs/payments/test-payments/): `4084 0840 8408 4081`, any future expiry, CVV `408`, and the test PIN/OTP the form asks for as listed in those docs. *Expect:* Paystack shows success and returns to `/book/confirmed/?reference=TJW-...` on the preview host.
7. **Confirmed page.** *Expect:* "Your booking is confirmed", Paid **₦1,000**, the reference, and a "Register your guests" button.
8. **Webhook.** In the Paystack TEST dashboard, open Settings > Webhooks / the transaction's event log. *Expect:* a `charge.success` delivery to `/api/paystack/` with HTTP 200. If it shows a failure or no delivery (protected preview), note it: the booking was then confirmed by step 7's return trip. That is the risk named in 2.5.
9. **Database record.** Re-run the SELECT from step 5 with `paid_at, confirmation_sent_at, confirmation_done_at`. *Expect:* `status = 'paid'`, `amount = 1000`, `paid_at` set, and both `confirmation_*` timestamps set (they are set once both emails have gone out).
10. **Emails.**
    - Owner email to `NOTIFY_TO`, subject "New paid booking: Entire home, 2027-03-01 to 2027-03-03 (₦1,000)". *Expect:* it includes the line "TEST PRICE: this was a preview test payment...".
    - Guest confirmation to J's address, subject "Your Tojayd stay is confirmed: ...". *Expect:* exactly one of each, even if both the webhook and the return page confirmed the payment (one lease, `confirmation_sent_at`, covers both emails). Its links open production pages (see 2.6); do not register a real guest.
11. **Admin.** Open `https://<preview-host>/admin/` and sign in with the preview `ADMIN_PASSWORD`. *Expect:* the booking is listed as paid with a **TEST PRICE** marker.
12. **Availability.** `GET https://<preview-host>/api/availability/`. *Expect:* `blocked` lists `2027-03-01` and `2027-03-02`. Then open the website calendar export (`/api/availability/?ics=KEY`, the link under "Website bookings" in /admin/; do not paste the key anywhere). *Expect:* a `VEVENT` for 1 to 3 Mar 2027.
13. **Refund.** In the Paystack TEST dashboard, refund the ₦1,000 transaction. *Expect:* the refund is accepted. (The website does not change the row on a Paystack refund: set the row to `released` only in section 8 cleanup.)

## 4. Exercise `refund_due` and the safety guards (preview branch only)

Each case uses fresh dates, and J's email.

### 4.1 Late payment on a released booking

1. Start a checkout (steps 1 to 4 above) but **do not pay**. Note the `pay_ref`.
2. On the **preview branch only**, release that row:
   ```sql
   UPDATE bookings SET status = 'released' WHERE pay_ref = 'TJW-XXXXXXXXXXXX' AND status = 'pending_payment' RETURNING id, status;
   ```
3. Pay on the still-open Paystack tab with the test card.
4. *Expect:* `status = 'refund_due'`, `notes` ending with a `REFUND:` note, **one** email to J "REFUND NEEDED: ...", **no** guest confirmation, **no** guest invite (`SELECT * FROM guest_invites WHERE booking_id = <id>` returns nothing), and `/book/confirmed/` says "Payment received, but your booking is not confirmed".

### 4.2 Clash (a late payment on dates another guest has since paid for)

Checkout B cannot start while A's 30-minute hold is active: `start()` answers 409 `taken`. So A's hold has to lapse first.

1. Start checkout A for dates D (steps 1 to 4 of section 3). **Do not pay.** Leave A's Paystack page open. Note A's `pay_ref`.
2. Make A's hold lapse, on the **preview branch only**: wait 30 minutes, or run
   ```sql
   UPDATE bookings SET hold_until = now() - interval '1 minute'
   WHERE pay_ref = 'TJW-AAAAAAAAAAAA' AND status = 'pending_payment' RETURNING id, status, hold_until;
   ```
   *Expect:* A stays `pending_payment` (it is not released), but no longer blocks dates.
3. Start checkout B for the **same dates D** (another browser is fine). *Expect:* it goes to Paystack (an expired hold does not block). Pay B with the test card. *Expect:* B is `paid`, with B's guest confirmation and owner alert.
4. Go back to A's still-open Paystack page and pay with the test card. *Expect:* A becomes `refund_due`, with a note saying the hold ran out and the dates now clash with another booking. Exactly **one** "REFUND NEEDED" email to J, **no** guest confirmation, **no** invite for A. B is untouched.
5. *Not a manual step:* two payments for overlapping dates confirmed at the very same moment (the real race). The `bookings_no_overlap` database constraint decides it, and it cannot be timed reliably by hand. It is covered by `npm run test:integration` ("two overlapping settlements in parallel", "B1 ordering", "simultaneous release of both gates"), run against a throwaway Neon branch.

### 4.3 Repeat webhook delivery

In the Paystack TEST dashboard, resend the webhook event for a `refund_due` booking from 4.1. *Expect:* HTTP 200 and **no second** REFUND NEEDED email.

### 4.4 `refund_due` does not block dates

`GET /api/availability/` and the iCal export. *Expect:* the `refund_due` booking's nights are **not** listed in `blocked`, and there is no `VEVENT` for it.

### 4.5 Runtime guard: the overlap constraint is missing (preview branch only, with J's approval)

The code refuses to take or confirm payments without `bookings_no_overlap` (N1). Only on the **preview** branch, with no checkout in progress:

1. Remove it: `ALTER TABLE bookings DROP CONSTRAINT bookings_no_overlap;`. Wait about 30 seconds (a "missing" answer is cached for 30 seconds; a "present" answer for 5 minutes, so if checkouts ran in the last 5 minutes the guard may still say "present" for up to 5 minutes).
2. Start a checkout. *Expect:* HTTP 503 `booking_unavailable`, the page shows "Online booking is briefly unavailable. No payment has been taken...", the button is usable again, **no new row** in `bookings`. The Vercel logs show a `BOOKING SAFETY:` line (no guest details).
3. Put the constraint back by re-running the migration `2026-12-17_bookings_no_overlap.sql`. Within 30 seconds checkout works again.
4. Not a manual step: a payment that arrives while it is missing is not marked paid and the webhook answers 503 so Paystack retries; this is covered by `test/booking-guard.test.js`.

### 4.6 Confirmation emails after a missed send (preview branch only)

A crash right after "paid" cannot be timed by hand; it is covered by `test/confirmation.test.js` and the integration test. To see the repair path: on the preview branch, for the test booking from section 3 (paid within the last 7 days), run
```sql
UPDATE bookings SET confirmation_sent_at = NULL, confirmation_done_at = NULL WHERE pay_ref = 'TJW-XXXXXXXXXXXX' AND status = 'paid' RETURNING id;
```
then reload `/book/confirmed/?reference=TJW-XXXXXXXXXXXX`. *Expect:* one more owner email and one more guest email, both timestamps set again, and a further reload sends nothing. The daily cron does the same for any website booking paid in the last 7 days (never `refund_due`, never older). Vercel runs crons only on **production**, so on a preview call `/api/cleanup/` yourself with the `CRON_SECRET` bearer header (do not paste the secret anywhere) and *expect* `"confirmations": 1`. Do not run this against production.

### 4.7 Platform registration that overlaps a paid stay (N4)

1. In `/admin/` "New booking link", create a link for the **same dates** as the paid test booking, channel `airbnb`.
2. Open it as a guest with **fake details**, upload a fake image, sign and submit. *Expect:* the guest page succeeds as normal.
3. *Expect:* `/admin/` lists the registration with an "Overlap: check" marker, its detail view opens with "Check for a double booking", and J's inbox gets "Possible double booking: registration TJ-n overlaps a paid stay". No row appears in `bookings` for it.
4. Delete the test registration under the normal deletion rules.

## 5. Exercise fail closed (preview only, with J's approval)

1. **Feed down.** Removing a feed does **not** trigger fail-closed: the remaining feeds still read fine, and an empty `ICAL_FEEDS` only fails closed when `VERCEL_ENV=production`. What fails closed is a feed that is **listed but cannot be read**. With J's approval, set a **Preview-only** `ICAL_FEEDS` that keeps the real feed URLs and **adds** one that fails (for example `https://example.invalid/feed.ics`, or a URL that returns HTTP 500), or replace one real entry with such a URL. Redeploy (env changes need a redeploy). Start a checkout. *Expect:* HTTP 503 `availability_unconfirmed`, the page shows "We can't confirm availability for those dates right now...", the button is usable again, and **no new row** in `bookings` (compare `SELECT count(*) FROM bookings` before and after). `GET /api/availability/` shows `feedsOk: false`.
2. **Feed stale.** There is no separate manual step. A feed counts as stale when its last good read is older than `FEED_MAX_AGE_MINUTES` (default 30; values are clamped to 5 to 240, so `1` becomes 5). But every run re-reads each feed, and a feed that cannot be read already fails 5.1, so a healthy feed is never stale. Lowering the variable and waiting does **not** produce a 503. Staleness is covered by `test/feeds.test.js` ("stale feed", "FEED_MAX_AGE_MINUTES is read from the environment"): run `npm test`.
3. **Payment confirmed while feeds are down.** Start a checkout while feeds are healthy, then break the feed as in 5.1 (add the failing URL and redeploy), then pay within the 30-minute hold. *Expect:* `status = 'refund_due'` with the note `REFUND/CHECK: availability could not be confirmed (calendar feed unavailable)`, one REFUND NEEDED email, no guest confirmation.
4. **Empty feed (a feed that goes from bookings to none).** A feed that listed bookings on its last good read and now returns a *valid but empty* calendar is **suspect**: its previous nights stay blocked, a checkout touching them answers 503 `availability_unconfirmed`, a payment for them becomes `refund_due` with a `REFUND/CHECK` note, and J gets **one** email ("CHECK CALENDARS ..."). It clears when bookings show again; dates the feed never covered are unaffected. A feed that has **always** been empty is not suspect. A feed that fails (HTTP error, timeout, not an iCalendar file) is *not* this case: it stays unconfirmed as in 5.1.
   - **Limitation, by design.** Feed state is kept in memory per serverless instance, and, when the database is reachable, each feed's upcoming nights are also saved in `site_settings` under a key made from a **hash** of the feed URL (`feed_nights:` + 16 characters; the URL itself is never stored, logged or emailed). A cold instance can therefore learn that a feed used to have bookings from the database; without it (table missing, database error) it only knows what it has seen itself, so the guard may not trigger until that instance has read a non-empty feed. The alert is a lease (`feed_alert:` + hash): once per episode across instances, retried if sending fails. Trade-off: one small write when a feed's nights change; and a genuine mass cancellation keeps those dates paused until a platform event appears or the nights pass, unless the saved `feed_nights:` key is deleted.
   - **Manual check (optional).** It needs a calendar you control that you can switch between "one booking" and "empty". Add it to Preview `ICAL_FEEDS`, redeploy, read it once with a booking in it (any `GET /api/availability/`), switch it to empty, wait 6 minutes (the 5-minute reuse window), and check the dates stay blocked, a checkout for them gives 503, and one email arrives. Otherwise rely on `test/empty-feed.test.js` (all four cases: turns empty, always empty, recovery, failed feed).
5. Restore the real Preview `ICAL_FEEDS` (take out the failing or test URL), remove any `FEED_MAX_AGE_MINUTES` change, redeploy.

## 6. Floor check (preview WITHOUT the override)

The override skips the floor, so run this with `TEST_PRICE_OVERRIDE` unset (remove it and redeploy first).

1. 2 bedrooms, 7 or more nights, outside peak season (for example 1 to 8 Mar 2027). List price ₦110,000, weekly discount −10%: about **₦99,000 a night**, under the ₦105,000 floor. Submit the form. *Expect:* 409 `below_floor`, the page shows "We cannot take this booking online at that price...", no redirect, no new row, and the displayed quote is unchanged.
2. Master suite (₦60,000 list). *Expect:* it is **not** refused by the floor (the checkout proceeds to Paystack as normal; do not pay, or pay only with the test card if you also want a row).

## 7. Rollback

1. **Remove `TEST_PRICE_OVERRIDE` from Preview** after the test, and redeploy.
2. Remove any temporary `ICAL_FEEDS` or `FEED_MAX_AGE_MINUTES` changes.
3. Put the Paystack TEST webhook back to whatever J had.
4. To undo this branch's **migrations** on the preview branch (rarely needed; resetting the branch from `main` is simpler), use the rollback SQL in section 4 of `docs/deploy-runbook-booking-safety.md`, in the order given there, **after** rolling the preview deployment back. Dropping `bookings_no_overlap` while this code is live makes checkout answer 503 (that is the guard working).

## 8. Cleanup of test rows (preview Neon branch only)

First inspect:
```sql
SELECT id, status, amount, check_in, check_out, notes FROM bookings WHERE notes LIKE '%TEST PRICE%' OR status = 'refund_due' ORDER BY id;
```
Then, only on the preview branch and only for the rows listed:
```sql
UPDATE bookings SET status = 'released' WHERE id IN (/* ids from the SELECT above */) RETURNING id, status;
```
Or reset the whole preview branch from `main`, which is cleaner. Test guest invites and ID uploads follow the normal deletion rules; there should be none.

## 9. Production cleanup proposal: RUN ONLY WITH J'S APPROVAL. DO NOT RUN.

Two **expired** production `pending_payment` rows are left over from earlier checkouts:

| id | stay | dates | amount | hold_until (UTC) |
|---|---|---|---|---|
| 3 | entire home | 22–24 Dec 2026 | ₦402,000 | 2026-12-15 14:42 |
| 5 | entire home | 24–26 Dec 2026 | ₦438,000 | 2026-12-15 14:49 |

Expired holds **already do not block dates** (the blocking rule requires `hold_until > now()`), so this is tidiness, not a fix. Prefer releasing over deleting, which keeps an audit trail.

**Do not touch id 4** (1–3 Jun 2027, ₦1,000, paid).

1. Inspect first:
   ```sql
   SELECT id, stay_option, check_in, check_out, amount, status, hold_until, notes
   FROM bookings WHERE id IN (3, 4, 5) ORDER BY id;
   ```
   *Expect:* 3 and 5 are `pending_payment` with `hold_until` in the past; 4 is `paid`.
2. Guarded release (only if step 1 matches exactly):
   ```sql
   UPDATE bookings SET status = 'released'
   WHERE id IN (3, 5)
     AND status = 'pending_payment'
     AND hold_until < now()
     AND check_in IN ('2026-12-22', '2026-12-24')
   RETURNING id, status, check_in, check_out, amount;
   ```
   *Expect:* exactly 2 rows returned (ids 3 and 5).
3. Verify:
   ```sql
   SELECT id, status, check_in, amount FROM bookings WHERE id IN (3, 4, 5) ORDER BY id;
   ```
   *Expect:* 3 and 5 `released`; 4 still `paid`, unchanged.
