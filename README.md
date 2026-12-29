# TOJAYD Stays website

Static site for https://tojaydlagos.com, hosted on Vercel (Valore team). Settings live in `config.js` (WhatsApp number, Airbnb links, Beds24 IDs). Every push to `main` deploys.

## City photographs (area page)

Licensed under the Unsplash License (free for commercial use, no permission needed; credited anyway). They show Lagos, never the house, and every caption says so. Location checked on each photo's Unsplash page on 13 Dec 2026.

| File | Shows | Photographer | Source |
|---|---|---|---|
| `img/area-lekki-civic-*` | Civic Centre Towers and the lagoon | Nupo Deyon Daniel | https://unsplash.com/photos/9ySEZ-ugtJA |
| `img/area-link-bridge-*` | Lekki–Ikoyi Link Bridge at night | Opeyemi Adisa | https://unsplash.com/photos/Ww2j734hEcA |
| `img/area-vi-aerial-*` | Victoria Island from above | Malik Buraimoh | https://unsplash.com/photos/EMjpo0YjHPw |
| `img/area-lagos-shore-*` | The Lagos shoreline | Gbenga Onalaja | https://unsplash.com/photos/bZC_VAVhoQE |

## Guest reviews

Approved guest reviews with consent load from `/api/reviews/` and appear in "What guests say" on the home page and stay pages. `REVIEWS` in `config.js` is only a fallback of real reviews, copied word for word. Guests send a review at `/review/`. Nothing is published until it is approved in `/admin/` (Reviews). See `docs/reviews.md`.

## Database migrations and the Postgres integration test

Production deploy order, prechecks, locking notes, smoke checks and rollback SQL: **`docs/deploy-runbook-booking-safety.md`**. Every migration has a rollback in `db/rollbacks/`.

`db/migrations/*.sql` are applied by hand by the owner (Neon console), preview branch first, production only with J's approval. They are all safe to re-run.
Run `db/precheck_bookings_overlap.sql` (read-only) before `2026-12-17_bookings_no_overlap.sql`, which needs the `btree_gist` extension and must be applied **before or with** the code deploy:
the code refuses checkout and payment confirmation (503 `booking_unavailable`) while that constraint is missing. The other migrations are optional for the code to run but should all be applied.
Apply in the order given in the runbook (overlap constraint, pay-refs, guest-invite index, refund-alert, alert-leases, confirmation-sent). `2026-12-17b_guest_invites_unique_booking.sql` has a read-only duplicate check in its header; `2026-12-17b_alert_leases.sql` documents the 10-minute alert lease; `2026-12-17c_confirmation_sent.sql` marks existing paid bookings as already confirmed so deploying re-sends nothing.
With a Neon pooled connection string the integration test sets `search_path` per transaction (`SET LOCAL`), because the pooler resets session settings and rejects it as a startup option.

`npm run test:integration` runs real concurrency tests against Postgres. It is not part of `npm test`. Point it at a throwaway Neon branch, never production:
`TEST_DATABASE_URL="..." TEST_DB_BRANCH_OK=1 npm run test:integration`. It works in its own temporary schema and drops it afterwards. Without the URL it skips.
Before it writes anything it refuses if the URL equals `DATABASE_URL`, if the host is the production Neon endpoint, or if the server reports the production endpoint or branch id or cannot prove it is not production (a local Postgres needs `TEST_DB_ALLOW_NON_NEON=1`). It never prints the URL.

## End-to-end tests (Playwright)

Browser tests of the booking page and the guest registration form, on a 390px phone viewport and on desktop Chromium. They cover the quote, the fail-closed checkout, the nightly-floor refusal, the Paystack redirect and the "not confirmed" page, plus guest registration: a single guest, a group of 10, a foreign guest, a long stay, ID upload or WhatsApp, missing signature, mismatched sign name, a hidden-step invalid field, API and network failures, and the offline WhatsApp fallback. **Paystack and `/api/guest/` are always mocked**: every `/api/**` call and every Paystack host is intercepted, and a test fails if any request escapes the mocks. Nothing here touches a database or takes a payment.

Locally:

```sh
npm install
npx playwright install chromium
npm run test:e2e
```

This starts a small static server (`e2e/static-server.js`) on port 4173 and runs the specs in `e2e/`. `npm test` (the unit tests) is separate and does not run these.

Against the pull request preview, set `BASE_URL` to the preview host (no trailing path):

```sh
BASE_URL=https://<preview-host> npm run test:e2e
```

If the preview is protected by Vercel, there are two ways in:

1. A Vercel share link, opened once in a browser. That sets a cookie in your own browser, so it is for the manual test plan; the Playwright browser does not share it. Do not commit the link or paste it into chat.
2. The automation bypass secret, which is what the Playwright run needs. Read it from your shell and never commit it:
   `VERCEL_AUTOMATION_BYPASS_SECRET="..." BASE_URL=https://<preview-host> npm run test:e2e`
   The tests send it as the `x-vercel-protection-bypass` header to the preview host only.

Previews use a preview database, and the tests never reach it or Paystack. The manual ₦1,000 test booking is in `docs/test-plan-booking.md`.
