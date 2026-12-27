# tojayd-site: rules for any AI tool (Claude, Cursor, Codex, Grok, Antigravity)

This is the website for **Tojayd Stays**, J's solar-powered 4-bedroom shortlet in Sangotedo, Lagos: https://tojaydlagos.com.
Full business context lives in the ops repo `jubykellex/tojayd-hq`: read `docs/CLAUDE-CONTEXT.md` and `docs/handover.md` there first.

## Before you edit
1. `git pull` first. Several tools push to this repo; check `git log -10` for what changed since you last looked.
2. **Pushing to `main` publishes the live site** (Vercel auto-deploys). Work on a branch, which gives a preview URL, and only merge or push to `main` with J's explicit yes.
3. Never force-push. Never rewrite `main` history.

## Claims: every claim must be provable
- Allowed: "24/7 solar power", "quiet day and night", "every bedroom en suite", "secure private compound", "self check-in with a keypad".
- Never: "power never goes off", "uninterrupted", any Wi-Fi speed figure, the word "luxury".
- Never invent bed sizes, distances, a CAC number, add-on prices, a floor plan, reviews, ratings or guest counts. If a fact is missing, leave it out and ask J.
- Stock photos are never presented as the house. Credit each one on the page and in `README.md`, and say it is not the house.
- Never publish the street address. Guests get it the day before arrival.
- British spelling, plain English, sentence case. No tracked capitals or "eyebrow" labels.

## Facts you may use
- One business number everywhere: **+234 707 006 9822** (`https://wa.me/2347070069822`). The +44 number is retired.
- Check-in from 2pm, check-out by 11am, minimum 2 nights.
- Prices come from `pricing.js` only; don't hard-code new ones. From a night: entire home £100 / ₦175,000 (sleeps 8), 3 bedrooms £80 / ₦140,000 (6), 2 bedrooms £60 / ₦110,000 (4), master suite £35 / ₦60,000 (2).
- Reviews: only real reviews given with permission. The site shows approved rows from `/api/reviews/`. `config.js` `REVIEWS` may hold those same real reviews as a fallback, never samples.

## Brand and design system
- Colours (tokens in `style.css` `:root`; never write raw hex in rules):
  - plum `--plum` #3A2148 (main buttons and bands)
  - gold `--gold` #B08D57 (hairlines; never small text on ivory, use `--gold-text` #7A5A2B instead)
  - light gold #D9BE8C, ivory `--ivory` #F6F1E8, ink `--ink` #1C1A22
- Fonts: Cormorant Garamond for headings, Montserrat for body. Both self-hosted in `/fonts/`.
- Type scale tokens: `--fs-display`, `--fs-h2`, `--fs-h3`, `--fs-lead`, `--fs-body`, `--fs-meta`, `--fs-ui`. Use them; don't add one-off font sizes.
- Plain HTML, CSS and JS: no framework, no build step. Components from React libraries (21st.dev, shadcn) must be rebuilt in plain HTML and CSS.
- Motion: `transform` and `opacity` only. Every animation needs a `prefers-reduced-motion` fallback, and content must stay visible without JavaScript.
- Every page: one `<h1>`, visible `:focus-visible`, image `width` and `height` set, `-480/-960/-1600` WebP and JPG sizes in `/img/`.

## Guest registration (`/api`, `/admin`, `/guest-details`)
- Guests upload ID and sign online. ID copies are deleted 30 days after check-out unless there is a claim, by the daily cron at `/api/cleanup/`. Don't weaken this.
- Never log, print or copy guest details, ID images, `DATABASE_URL`, `ADMIN_PASSWORD` or `CRON_SECRET`. They live only in Vercel (Production, Sensitive).
- Test only with obviously fake data, then delete the test rows.

## Direct booking and payment (`/book`, `book.js`, `/api/availability`, `/api/pay`, `/api/paystack`)
- Availability = Booking.com, Vrbo and Airbnb iCal exports (`ICAL_FEEDS` in Vercel) plus website bookings in Neon `bookings`. The house is one unit: any booking blocks every stay option.
- The server prices every stay with `pricing.js` and charges naira through Paystack (`PAYSTACK_SECRET_KEY` in Vercel; `sk_test_` = test mode). Never trust a price from the browser.
- A checkout holds the dates for 30 minutes. A payment is only confirmed by asking Paystack (`/transaction/verify`), on return or by the signed webhook.
- Website bookings are published at `/api/availability/?ics=KEY` (link shown in /admin/, "Website bookings") for the platforms to import.
- Emails go through Resend (`RESEND_API_KEY`, `MAIL_FROM`, `NOTIFY_TO` in Vercel); without the key nothing is sent. On payment: J and the guest. Daily 7am Lagos (`/api/cleanup/`): reminders to unregistered website guests 2 days out, and J's arrivals summary.
- Payment links (`/pay/?b=`) charge an amount J sets in /admin/. The calendar feed key lives in Neon `site_settings`.
- Without a Paystack key the site falls back to the WhatsApp request. Never remove that fallback.

## Privacy and safety
- Never store or repeat passwords, bank details, ID numbers or sign-in codes.
- No personal data in URLs. Decline non-essential cookies on third-party sites.
- Purchases, publishing and sending messages need J's explicit yes.

## When you finish
Add a dated line to `docs/handover.md` in `tojayd-hq` saying what you changed and which commit.
