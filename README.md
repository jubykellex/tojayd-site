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

Add real reviews to `REVIEWS` in `config.js`, word for word and with the guest's permission. The "What guests say" block on the home page and every stay page stays hidden while the list is empty.

## Database migrations and the Postgres integration test

`db/migrations/*.sql` are applied by hand by the owner (Neon console), preview branch first, production only with J's approval. They are all safe to re-run.
Run `db/precheck_bookings_overlap.sql` (read-only) before `2026-12-17_bookings_no_overlap.sql`, which needs the `btree_gist` extension. The code copes with the
pay-refs, refund-alert, alert-lease and guest-invite-index migrations being absent, but without the overlap constraint the double-payment race is not closed.
Apply in file-name order (`2026-12-17b_*` last). `2026-12-17b_guest_invites_unique_booking.sql` has a read-only duplicate check in its header; `2026-12-17b_alert_leases.sql` documents the 10-minute alert lease.
With a Neon pooled connection string the integration test sets `search_path` per connection (the pooler rejects it as a startup option).

`npm run test:integration` runs real concurrency tests against Postgres. It is not part of `npm test`. Point it at a throwaway Neon branch, never production:
`TEST_DATABASE_URL="..." TEST_DB_BRANCH_OK=1 npm run test:integration`. It works in its own temporary schema and drops it afterwards. Without the URL it skips.

## End-to-end tests (Playwright)

Browser tests of the booking page on a phone-sized viewport (Pixel 7, Chromium). They cover the quote, the fail-closed checkout, the nightly-floor refusal, the Paystack redirect and the "not confirmed" page. **Paystack is always mocked**: every `/api/**` call and every Paystack host is intercepted, and a test fails if any request escapes the mocks. Nothing here touches a database or takes a payment.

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
