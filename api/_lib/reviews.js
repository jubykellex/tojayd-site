// Website guest reviews. Public list and submit live on /api/hooks/?kind=reviews
// (rewritten from /api/reviews/) so the Hobby plan stays within 12 functions.
// Only approved rows with consent are public. Improve text is never public.
'use strict';
const crypto = require('crypto');
const S = require('./server');
const N = require('./notify');

const GOOGLE_REVIEW = 'https://search.google.com/local/writereview?placeid=ChIJCxTGGy_1OxARDAwgCqNXuPI';
const LIMITS = { name: 40, text: 600, improve: 600, stay: 40, source: 40, score: 12 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX = 5;
const hits = new Map();

const NGOZI = {
  name: 'Ngozi',
  rating: 4.5,
  text: 'Homely. Beautiful… You are a great host.',
  stay: 'Family stay',
  stay_month: '2026-12',
  consent: true,
  approved: true,
  source: 'Via WhatsApp',
  score_label: '9/10',
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function firstName(v) {
  return S.str(v, LIMITS.name).replace(/\s+/g, ' ').split(' ')[0] || '';
}

function monthLabel(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return S.str(ym, 40);
  const i = Number(m[2]) - 1;
  if (i < 0 || i > 11) return '';
  return MONTHS[i] + ' ' + m[1];
}

function thankYou(rating) {
  return Number(rating) >= 4 ? 'google' : 'followup';
}

function asBool(v) {
  return v === true || v === 'true' || v === 'on' || v === 1 || v === '1';
}

function validateSubmission(body) {
  const raw = body && typeof body === 'object' ? body : {};
  if (S.str(raw.company_website || raw.website, 80)) return { spam: true };
  const name = firstName(raw.name);
  const rating = Number(raw.rating);
  const text = S.str(raw.text, LIMITS.text);
  const improve = S.str(raw.improve, LIMITS.improve);
  const stayMonth = S.str(raw.stay_month || raw.stayMonth, 7);
  const consent = asBool(raw.consent);
  if (!name) return { error: 'name', status: 400 };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'rating', status: 400 };
  if (text.length < 8) return { error: 'text', status: 400 };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(stayMonth)) return { error: 'stay_month', status: 400 };
  return {
    value: {
      name,
      rating,
      text,
      improve: improve || null,
      stay_month: stayMonth,
      consent,
      source: 'Website',
    },
  };
}

function publicReview(row) {
  if (!row || row.approved !== true || row.consent !== true) return null;
  const text = S.str(row.text, LIMITS.text);
  const name = firstName(row.name);
  const rating = Number(row.rating);
  if (!text || !name || !Number.isFinite(rating) || rating < 1 || rating > 5) return null;
  return {
    name,
    rating,
    text,
    stay: S.str(row.stay, LIMITS.stay),
    stayMonth: monthLabel(row.stay_month) || S.str(row.stay_month, 40),
    source: S.str(row.source, LIMITS.source) || 'Website',
    scoreLabel: S.str(row.score_label, LIMITS.score),
  };
}

function publicList(rows) {
  return (rows || []).map(publicReview).filter(Boolean);
}

function ipHash(ip) {
  return crypto.createHash('sha256').update('tojayd-review|' + String(ip || 'unknown')).digest('hex').slice(0, 32);
}

function rateLimited(ip) {
  const key = ipHash(ip);
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now - rec.start > RATE_WINDOW_MS) {
    hits.set(key, { start: now, n: 1 });
    return false;
  }
  rec.n += 1;
  return rec.n > RATE_MAX;
}

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS reviews (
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
)`;

async function ensureTable(q) {
  await q(CREATE_SQL);
  await q('CREATE INDEX IF NOT EXISTS reviews_public ON reviews (approved, consent, created_at DESC)');
  await q('CREATE INDEX IF NOT EXISTS reviews_ip_created ON reviews (ip_hash, created_at DESC)');
}

async function seedNgozi(q) {
  await q(
    `INSERT INTO reviews (name, rating, text, improve, stay_month, stay, consent, approved, source, score_label)
     SELECT $1, $2, $3, NULL, $4, $5, true, true, $6, $7
     WHERE NOT EXISTS (
       SELECT 1 FROM reviews WHERE name = $1 AND source = $6 AND text = $3
     )`,
    [NGOZI.name, NGOZI.rating, NGOZI.text, NGOZI.stay_month, NGOZI.stay, NGOZI.source, NGOZI.score_label]
  );
}

async function listPublic(q) {
  await ensureTable(q);
  const rows = await q(
    `SELECT name, rating, text, stay, stay_month, source, score_label, approved, consent
     FROM reviews
     WHERE approved = true AND consent = true
     ORDER BY created_at DESC
     LIMIT 50`
  );
  return publicList(rows);
}

async function listAdmin(q) {
  await ensureTable(q);
  return q(
    `SELECT id, name, rating, text, improve, stay_month, stay, consent, approved, source, score_label, created_at
     FROM reviews
     ORDER BY approved ASC, created_at DESC
     LIMIT 200`
  );
}

async function setApproved(q, id, approved) {
  await ensureTable(q);
  if (approved) {
    const rows = await q(
      'UPDATE reviews SET approved = true WHERE id = $1 AND consent = true RETURNING id, approved, consent',
      [id]
    );
    if (!rows[0]) {
      const found = await q('SELECT id, consent FROM reviews WHERE id = $1', [id]);
      if (!found[0]) return { error: 'not_found', status: 404 };
      return { error: 'consent_required', status: 400 };
    }
    return { ok: true, id: rows[0].id, approved: true };
  }
  const rows = await q('UPDATE reviews SET approved = false WHERE id = $1 RETURNING id, approved', [id]);
  if (!rows[0]) return { error: 'not_found', status: 404 };
  return { ok: true, id: rows[0].id, approved: false };
}

async function tooManyFromIp(q, hash) {
  const rows = await q(
    `SELECT count(*)::int AS n FROM reviews
     WHERE ip_hash = $1 AND created_at > now() - interval '1 hour'`,
    [hash]
  );
  return (rows[0] && rows[0].n) >= RATE_MAX;
}

async function notifyOwner(row) {
  if (!N.on()) return;
  const lines = [
    row.name + ' sent a review and rated the stay ' + row.rating + ' out of 5.',
    row.text,
    row.improve ? 'Could be better: ' + row.improve : '',
    'Stay month: ' + (monthLabel(row.stay_month) || row.stay_month) + '.',
    row.consent
      ? 'They agreed that Tojayd may show their first name and review on the website and social media.'
      : 'They did not give permission to publish. This review cannot be approved for the website.',
    'Nothing is published until you approve it in the staff portal, Reviews.',
  ].filter(Boolean);
  try {
    await N.send(N.OWNER_TO(), 'New guest review from ' + row.name, {
      heading: 'A guest sent a review',
      lines,
    });
  } catch (e) {
    console.error('review email', e && e.message);
  }
}

async function submit(q, body, ip) {
  const checked = validateSubmission(body);
  if (checked.spam) return { status: 200, body: { ok: true, thankYou: 'followup' } };
  if (checked.error) return { status: checked.status, body: { error: checked.error } };
  if (rateLimited(ip)) return { status: 429, body: { error: 'rate_limited' } };
  await ensureTable(q);
  const hash = ipHash(ip);
  if (await tooManyFromIp(q, hash)) return { status: 429, body: { error: 'rate_limited' } };
  const v = checked.value;
  const rows = await q(
    `INSERT INTO reviews (name, rating, text, improve, stay_month, consent, approved, source, ip_hash)
     VALUES ($1, $2, $3, $4, $5, $6, false, 'Website', $7)
     RETURNING id, rating`,
    [v.name, v.rating, v.text, v.improve, v.stay_month, v.consent, hash]
  );
  await notifyOwner(v);
  return {
    status: 200,
    body: { ok: true, thankYou: thankYou(v.rating), googleUrl: thankYou(v.rating) === 'google' ? GOOGLE_REVIEW : undefined },
    id: rows[0] && rows[0].id,
  };
}

async function handlePublic(request) {
  const q = S.db();
  if (!q) return json(503, { error: 'not_configured' });
  try {
    if (request.method === 'GET') {
      const reviews = await listPublic(q);
      return json(200, { reviews });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    let body = {};
    try { body = JSON.parse(await request.text() || '{}'); } catch (e) { body = {}; }
    const ip = String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64);
    const result = await submit(q, body, ip);
    return json(result.status, result.body);
  } catch (e) {
    console.error('reviews', e && e.code || 'error');
    return json(500, { error: 'server_error' });
  }
}

module.exports = {
  GOOGLE_REVIEW,
  NGOZI,
  CREATE_SQL,
  firstName,
  monthLabel,
  thankYou,
  validateSubmission,
  publicReview,
  publicList,
  ipHash,
  ensureTable,
  seedNgozi,
  listPublic,
  listAdmin,
  setApproved,
  submit,
  handlePublic,
};
