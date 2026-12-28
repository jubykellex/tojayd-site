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

const VALID_STAY_OPTIONS = ['entire', 'three', 'two', 'master'];
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1572864; /* 1.5 MB */
const MAX_TOTAL_PAYLOAD_BYTES = 4194304; /* 4 MB – safely under Vercel 4.5 MB limit */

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

/* ---- Magic-byte MIME validation ---- */
function checkMagicBytes(b64) {
  if (!b64 || typeof b64 !== 'string') return null;
  let buf;
  try { buf = Buffer.from(b64.slice(0, 16), 'base64'); } catch (e) { return null; }
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
    // RIFF – could be WEBP; check bytes 8-11
    const tail = Buffer.from(b64.slice(0, 24), 'base64');
    if (tail[8] === 0x57 && tail[9] === 0x45 && tail[10] === 0x42 && tail[11] === 0x50) return 'image/webp';
  }
  return null;
}

function validatePhotos(raw) {
  if (!raw) return { photos: [] };
  if (!Array.isArray(raw)) return { error: 'photos_invalid' };
  if (raw.length > MAX_PHOTOS) return { error: 'too_many_photos' };
  const photos = [];
  let totalSize = 0;
  for (const p of raw) {
    if (!p || typeof p !== 'object') return { error: 'photo_invalid' };
    const b64 = typeof p.data_b64 === 'string' ? p.data_b64.trim() : '';
    if (!b64) return { error: 'photo_empty' };
    const size = Math.round(b64.length * 0.75);
    if (size > MAX_PHOTO_BYTES) return { error: 'photo_too_large' };
    totalSize += size;
    if (totalSize > MAX_TOTAL_PAYLOAD_BYTES) return { error: 'payload_too_large' };
    const detectedMime = checkMagicBytes(b64);
    if (!detectedMime) return { error: 'photo_bad_type' };
    const claimedMime = typeof p.mime === 'string' ? p.mime.toLowerCase().trim() : '';
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(claimedMime)) return { error: 'photo_bad_type' };
    const w = Number.isInteger(p.width) && p.width > 0 ? p.width : null;
    const h = Number.isInteger(p.height) && p.height > 0 ? p.height : null;
    photos.push({ data_b64: b64, mime: detectedMime, width: w, height: h, size, filename: 'photo.jpg' });
  }
  return { photos };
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
  const rawStayOption = S.str(raw.stay_option || raw.stayOption, 10);
  const stay_option = rawStayOption && VALID_STAY_OPTIONS.includes(rawStayOption) ? rawStayOption : null;
  if (!name) return { error: 'name', status: 400 };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'rating', status: 400 };
  if (text.length < 8) return { error: 'text', status: 400 };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(stayMonth)) return { error: 'stay_month', status: 400 };
  const photosResult = validatePhotos(raw.photos);
  if (photosResult.error) return { error: photosResult.error, status: 400 };
  return {
    value: {
      name,
      rating,
      text,
      improve: improve || null,
      stay_month: stayMonth,
      stay_option,
      consent,
      source: 'Website',
    },
    photos: photosResult.photos,
  };
}

function publicReview(row, photoMeta) {
  if (!row || row.approved !== true || row.consent !== true) return null;
  const text = S.str(row.text, LIMITS.text);
  const name = firstName(row.name);
  const rating = Number(row.rating);
  if (!text || !name || !Number.isFinite(rating) || rating < 1 || rating > 5) return null;
  const photos = (photoMeta || []).map(p => ({
    id: p.id,
    url: '/api/reviews/?photo=' + encodeURIComponent(p.id),
    width: p.width || null,
    height: p.height || null,
    mime: p.mime || 'image/jpeg',
  }));
  return {
    name,
    rating,
    text,
    stay: S.str(row.stay, LIMITS.stay),
    stayMonth: monthLabel(row.stay_month) || S.str(row.stay_month, 40),
    source: S.str(row.source, LIMITS.source) || 'Website',
    scoreLabel: S.str(row.score_label, LIMITS.score),
    stayOption: row.stay_option || null,
    verifiedStay: row.verified_stay === true || row.verified_stay === 't',
    photos,
  };
}

function publicList(rows, photosByReviewId) {
  const pm = photosByReviewId || {};
  return (rows || []).map(r => publicReview(r, pm[r.id] || [])).filter(Boolean);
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

const CREATE_PHOTOS_SQL = `CREATE TABLE IF NOT EXISTS review_photos (
  id serial PRIMARY KEY,
  review_id integer NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  mime text NOT NULL,
  filename text NOT NULL DEFAULT 'photo.jpg',
  size integer NOT NULL DEFAULT 0,
  width integer,
  height integer,
  data_b64 text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  moderated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

async function ensureTable(q) {
  await q(CREATE_SQL);
  await q('CREATE INDEX IF NOT EXISTS reviews_public ON reviews (approved, consent, created_at DESC)');
  await q('CREATE INDEX IF NOT EXISTS reviews_ip_created ON reviews (ip_hash, created_at DESC)');
  /* Idempotent column additions */
  await q(`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS stay_option text`).catch(() => {});
  await q(`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS verified_stay boolean NOT NULL DEFAULT false`).catch(() => {});
  await q(CREATE_PHOTOS_SQL);
  await q('CREATE INDEX IF NOT EXISTS review_photos_review ON review_photos (review_id, status)').catch(() => {});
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
    `SELECT id, name, rating, text, stay, stay_month, source, score_label, approved, consent, stay_option, verified_stay
     FROM reviews
     WHERE approved = true AND consent = true
     ORDER BY created_at DESC
     LIMIT 50`
  );
  if (!rows.length) return publicList([]);
  /* Fetch approved photos for these reviews only */
  const ids = rows.map(r => r.id);
  let photoRows = [];
  try {
    photoRows = await q(
      `SELECT id, review_id, mime, width, height
       FROM review_photos
       WHERE review_id = ANY($1) AND status = 'approved'
       ORDER BY created_at ASC`,
      [ids]
    );
  } catch (e) { /* photos table may not exist yet */ }
  const photosByReviewId = {};
  photoRows.forEach(p => {
    if (!photosByReviewId[p.review_id]) photosByReviewId[p.review_id] = [];
    photosByReviewId[p.review_id].push(p);
  });
  return publicList(rows, photosByReviewId);
}

async function listAdmin(q) {
  await ensureTable(q);
  const reviews = await q(
    `SELECT id, name, rating, text, improve, stay_month, stay, stay_option, verified_stay, consent, approved, source, score_label, created_at
     FROM reviews
     ORDER BY approved ASC, created_at DESC
     LIMIT 200`
  );
  /* Attach photo summaries (no data_b64) */
  let photoRows = [];
  if (reviews.length) {
    const ids = reviews.map(r => r.id);
    try {
      photoRows = await q(
        `SELECT id, review_id, mime, width, height, size, status, moderated_at, created_at
         FROM review_photos
         WHERE review_id = ANY($1)
         ORDER BY created_at ASC`,
        [ids]
      );
    } catch (e) {}
  }
  const photosByReviewId = {};
  photoRows.forEach(p => {
    if (!photosByReviewId[p.review_id]) photosByReviewId[p.review_id] = [];
    photosByReviewId[p.review_id].push(p);
  });
  return reviews.map(r => Object.assign({}, r, { photos: photosByReviewId[r.id] || [] }));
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

async function setPhotoStatus(q, photoId, status) {
  await ensureTable(q);
  const rows = await q(
    `UPDATE review_photos SET status = $2, moderated_at = now() WHERE id = $1 RETURNING id, review_id, status`,
    [photoId, status]
  );
  if (!rows[0]) return { error: 'not_found', status: 404 };
  return { ok: true, id: rows[0].id, review_id: rows[0].review_id, status: rows[0].status };
}

async function setVerifiedStay(q, id, verified, stay_option) {
  await ensureTable(q);
  const opts = {};
  if (verified !== undefined) opts.verified_stay = !!verified;
  if (stay_option !== undefined) {
    opts.stay_option = (stay_option && VALID_STAY_OPTIONS.includes(stay_option)) ? stay_option : null;
  }
  if (!Object.keys(opts).length) return { error: 'nothing_to_set', status: 400 };
  const setClauses = Object.keys(opts).map((k, i) => `${k} = $${i + 2}`).join(', ');
  const values = [id, ...Object.values(opts)];
  const rows = await q(`UPDATE reviews SET ${setClauses} WHERE id = $1 RETURNING id`, values);
  if (!rows[0]) return { error: 'not_found', status: 404 };
  return { ok: true, id: rows[0].id };
}

async function getAdminPhoto(q, photoId) {
  await ensureTable(q);
  const rows = await q(
    `SELECT p.id, p.review_id, p.mime, p.data_b64, p.status,
            r.approved AS review_approved, r.consent AS review_consent
     FROM review_photos p
     JOIN reviews r ON r.id = p.review_id
     WHERE p.id = $1`,
    [photoId]
  );
  if (!rows[0]) return null;
  return rows[0];
}

async function getPublicPhoto(q, photoId) {
  await ensureTable(q);
  /* Only serve when BOTH photo and parent review are approved+consented */
  const rows = await q(
    `SELECT p.id, p.mime, p.data_b64
     FROM review_photos p
     JOIN reviews r ON r.id = p.review_id
     WHERE p.id = $1 AND p.status = 'approved' AND r.approved = true AND r.consent = true`,
    [photoId]
  );
  if (!rows[0]) return null;
  return rows[0];
}

async function tooManyFromIp(q, hash) {
  const rows = await q(
    `SELECT count(*)::int AS n FROM reviews
     WHERE ip_hash = $1 AND created_at > now() - interval '1 hour'`,
    [hash]
  );
  return (rows[0] && rows[0].n) >= RATE_MAX;
}

async function notifyOwner(row, photoCount) {
  if (!N.on()) return;
  const lines = [
    row.name + ' sent a review and rated the stay ' + row.rating + ' out of 5.',
    row.text,
    row.improve ? 'Could be better: ' + row.improve : '',
    'Stay month: ' + (monthLabel(row.stay_month) || row.stay_month) + '.',
    row.stay_option ? 'Stay size: ' + row.stay_option + '.' : '',
    photoCount ? photoCount + ' photo' + (photoCount === 1 ? '' : 's') + ' attached.' : '',
    row.consent
      ? 'They agreed that Tojayd may show their first name, review and any approved photos on the website and social media.'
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

async function savePhotos(q, reviewId, photos) {
  for (const p of photos) {
    await q(
      `INSERT INTO review_photos (review_id, mime, filename, size, width, height, data_b64, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
      [reviewId, p.mime, p.filename || 'photo.jpg', p.size, p.width || null, p.height || null, p.data_b64]
    );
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
    `INSERT INTO reviews (name, rating, text, improve, stay_month, stay_option, consent, approved, source, ip_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, false, 'Website', $8)
     RETURNING id, rating`,
    [v.name, v.rating, v.text, v.improve, v.stay_month, v.stay_option, v.consent, hash]
  );
  const reviewId = rows[0] && rows[0].id;
  if (reviewId && checked.photos && checked.photos.length) {
    try { await savePhotos(q, reviewId, checked.photos); } catch (e) { console.error('review photos save', e && e.message); }
  }
  await notifyOwner(v, checked.photos ? checked.photos.length : 0);
  return {
    status: 200,
    body: { ok: true, thankYou: thankYou(v.rating), googleUrl: thankYou(v.rating) === 'google' ? GOOGLE_REVIEW : undefined },
    id: reviewId,
  };
}

async function handlePublic(request) {
  const q = S.db();
  if (!q) return json(503, { error: 'not_configured' });
  try {
    const url = new URL(request.url, 'http://x');
    const photoId = parseInt(url.searchParams.get('photo') || '', 10) || 0;

    if (request.method === 'GET' && photoId) {
      const photo = await getPublicPhoto(q, photoId);
      if (!photo) {
        return new Response(null, {
          status: 404,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        });
      }
      const buf = Buffer.from(photo.data_b64, 'base64');
      return new Response(buf, {
        status: 200,
        headers: {
          'Content-Type': photo.mime,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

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
  CREATE_PHOTOS_SQL,
  VALID_STAY_OPTIONS,
  firstName,
  monthLabel,
  thankYou,
  asBool,
  checkMagicBytes,
  validatePhotos,
  validateSubmission,
  publicReview,
  publicList,
  ipHash,
  ensureTable,
  seedNgozi,
  listPublic,
  listAdmin,
  setApproved,
  setPhotoStatus,
  setVerifiedStay,
  getAdminPhoto,
  getPublicPhoto,
  savePhotos,
  submit,
  handlePublic,
};
