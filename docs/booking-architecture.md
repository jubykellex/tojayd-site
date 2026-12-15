# Direct booking

One 4-bedroom house in Sangotedo, sold as the whole home or by size. Every size includes the master suite, so a paid or held booking closes those nights for every size. The nightly rates stay in `pricing.js`. The amount a guest pays is calculated again on the server. The browser does not send an amount.

```mermaid
sequenceDiagram
  participant Guest
  participant Site
  participant Quote as /api/quote
  participant Pay as /api/checkout
  participant Neon
  participant Paystack
  participant Hook as /api/paystack-webhook
  participant Mail
  Guest->>Site: Dates, stay, guests, optional private code
  Site->>Quote: No amount
  Quote->>Neon: Blocking bookings and holds
  Quote->>Quote: Rates, length reduction if enabled, floor
  Quote-->>Site: Breakdown
  Guest->>Pay: Name, email, phone
  Pay->>Neon: Pending booking
  Pay->>Paystack: Test transaction, reference in metadata
  Paystack-->>Guest: Card, bank transfer, USSD, Apple Pay where Paystack shows it
  Paystack->>Hook: charge.success
  Hook->>Hook: Check HMAC SHA512
  Hook->>Paystack: Verify amount and status
  Hook->>Neon: Paid, once, and a guest link
  Hook->>Mail: Confirmation, or a log if Resend is unset
  Guest->>Site: /guest-details/?token=…
  Site->>Neon: ID in private storage, status id_submitted
```

## Price

Weekend and festive uplifts come from `pricing.js`.

The longer-stay reduction lives only in `promo.js`, behind `lengthOfStay.enabled`. It is **off** until J sets that to `true`. The tiers are:

| Length | Reduction |
|---|---|
| 7 nights or more | 10% |
| 28 nights or more | 20% |

There is no 3-night tier. Nights from 24 December to 2 January count toward the length and are not discounted. The two tiers do not stack: 28 nights takes 20%.

After every discount, the server will not charge less than **₦105,000 a night**. If the rate card for that size is already below ₦105,000 (the master suite), the rate card stands and the reduction is not applied. The price is not raised to the floor.

A private code, if one is listed in `promo.js`, is checked on the server. An empty list means no code works. The field is not a public offer.

The header line is shown only while `lengthOfStay.enabled` is true. It does not compare this site with a booking site, and it has no countdown.

## Status

`pending_payment` → `paid` → `id_submitted` → `verified`

A pending booking holds the dates for 30 minutes. Paid, ID submitted, verified, and older registered rows block the dates. The door code is not stored and is not shown. After you mark a booking verified in `/admin/`, you send the code yourself.

ID files go to Vercel Blob with private access when `BLOB_READ_WRITE_TOKEN` is set. The database keeps the path. The daily cron `GET /api/cleanup/` deletes those files 30 days after check-out. Without the blob token, uploads stay in the database as before, and the same cron deletes them.

## Environment variables

Set these in Vercel. Names match `.env.example`. Use Paystack **test** keys only. A key starting with `sk_live_` is refused.

| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Neon connection string |
| `PAYSTACK_SECRET_KEY` | Yes, for payment | Test secret, `sk_test_…` |
| `PAYSTACK_PUBLIC_KEY` | No | Test public key, `pk_test_…` |
| `RESEND_API_KEY` | No | Confirmation email. If empty, the message is logged |
| `RESEND_FROM` | With Resend | Verified sender address |
| `ADMIN_PASSWORD` | Yes, for `/admin/` | At least 10 characters |
| `CRON_SECRET` | Yes, in production | Bearer token for `/api/cleanup/` |
| `BLOB_READ_WRITE_TOKEN` | For private ID storage | Vercel Blob |
| `AVAILABILITY_ICS_URL` | No | Extra blocked nights. If it is set and the feed fails, booking stops |
| `SITE_URL` | Yes | `https://tojaydlagos.com` |

Run `db/migrations/20261215_direct_booking.sql` on the Neon database before taking a payment. It adds columns and is safe to run more than once.

## Paystack

Register this webhook in the Paystack **test** dashboard:

`https://tojaydlagos.com/api/paystack-webhook`

Event: `charge.success`.

The function reads the raw body and checks `x-paystack-signature` with HMAC SHA512 of that body, using the test secret. It then calls Paystack's verify endpoint and accepts the payment only when the amount in kobo matches the booking. A second delivery does not create a second guest link or a second email.

Channels requested: card, bank transfer, and USSD. Apple Pay appears on Paystack's page where the device supports it.

The guest returns to `/book/confirmed/?reference=…`. That page does not reveal the guest-details token. The token is only in the email: `/guest-details/?token=…`.

## Test plan

```bash
npm test
```

The tests cover the ₦105,000 floor, the switched-off 7-night and 28-night tiers, the 24 December to 2 January exclusion, a private code, the webhook signature, a repeated `charge.success`, and a wrong amount.

Before going live, with test keys:

1. Set `lengthOfStay.enabled` to `true` in `promo.js` only when J wants the 10% and 20% reductions on quotes.
2. Quote a 2-night stay, a 6-night stay, a 7-night stay, and a stay that includes 24 December. Check the breakdown.
3. Pay with a Paystack test card, then with a test bank transfer. Confirm one row moves to `paid`, one email or one log line, and the dates are blocked for every size.
4. Open the guest link, upload an ID, and confirm the booking moves to `id_submitted`.
5. In `/admin/`, open the file and mark the booking verified. Confirm no door code is shown.
6. Send the webhook again and confirm nothing is duplicated.
