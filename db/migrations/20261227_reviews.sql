-- Website guest reviews (public.reviews). Separate from crm.reviews, which is the ops CRM.
-- Safe to run more than once. New website reviews stay unpublished until approved.
-- Seed is the one real review J supplied: Ngozi, family stay, December 2026.

CREATE TABLE IF NOT EXISTS reviews (
  id serial PRIMARY KEY,
  name text NOT NULL,
  rating numeric(3,1) NOT NULL CHECK (rating >= 1 AND rating <= 5),
  text text NOT NULL,
  improve text,
  stay_month text NOT NULL,
  stay text,
  consent boolean NOT NULL DEFAULT false,
  approved boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'Website',
  score_label text,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reviews_public ON reviews (approved, consent, created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_ip_created ON reviews (ip_hash, created_at DESC);

INSERT INTO reviews (name, rating, text, improve, stay_month, stay, consent, approved, source, score_label)
SELECT 'Ngozi', 4.5, 'Homely. Beautiful… You are a great host.', NULL, '2026-12', 'Family stay', true, true, 'Via WhatsApp', '9/10'
WHERE NOT EXISTS (
  SELECT 1 FROM reviews
  WHERE name = 'Ngozi'
    AND source = 'Via WhatsApp'
    AND text = 'Homely. Beautiful… You are a great host.'
);
