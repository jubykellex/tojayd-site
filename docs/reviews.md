# Guest reviews

Guests send a review at https://tojaydlagos.com/review/. A first name can be prefilled with `/review/?name=Ngozi`. Nothing is published automatically.

The homepage "What guests say" section shows only rows in Neon `public.reviews` where `approved = true` and `consent = true`. Private "could be better" notes never appear on the site.

## Approve or hide in the staff portal

1. Open https://tojaydlagos.com/admin/ and sign in.
2. Open **Reviews**.
3. **Approve** publishes a review that has consent. Approve stays unavailable when consent is missing.
4. **Hide** takes a published review off the website.

## SQL fallback

Approve one review that has consent:

```sql
UPDATE reviews SET approved = true WHERE id = 1 AND consent = true;
```

Hide a review:

```sql
UPDATE reviews SET approved = false WHERE id = 1;
```

Replace `1` with the review id from the portal or from `SELECT id, name, approved, consent FROM reviews ORDER BY id;`.

## Seeded review

The only seeded review is Ngozi, Family stay, December 2026, 9/10 shown as 4.5 stars, source Via WhatsApp: `Homely. Beautiful… You are a great host.`

Do not add sample or placeholder reviews.
