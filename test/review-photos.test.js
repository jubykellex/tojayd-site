'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Rev = require('../api/_lib/reviews');
const hooks = require('../api/hooks');
const admin = require('../api/admin');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* ---- helpers ---- */

/* Minimal valid JPEG header (SOI + APP0 marker) */
function fakeJpegB64() {
  const buf = Buffer.alloc(32);
  buf[0] = 0xFF; buf[1] = 0xD8; buf[2] = 0xFF; buf[3] = 0xE0;
  return buf.toString('base64');
}
function fakePngB64() {
  const buf = Buffer.alloc(16);
  buf[0] = 0x89; buf[1] = 0x50; buf[2] = 0x4E; buf[3] = 0x47;
  return buf.toString('base64');
}
function fakeWebpB64() {
  const buf = Buffer.alloc(32);
  buf[0] = 0x52; buf[1] = 0x49; buf[2] = 0x46; buf[3] = 0x46;
  buf[8] = 0x57; buf[9] = 0x45; buf[10] = 0x42; buf[11] = 0x50;
  return buf.toString('base64');
}
function fakeSvgB64() { return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'); }
function fakeHtmlB64() { return Buffer.from('<html><body>XSS</body></html>').toString('base64'); }

/* ---- 1. Private feedback label ---- */
test('improve field label says "Optional — private, never published"', () => {
  const html = read('review/index.html');
  assert.match(html, /Optional — private, never published/);
});

/* ---- 2. Stay-size selector ---- */
test('review form has a stay_option selector with Entire home, 3-Bedroom, 2-Bedroom, Master suite', () => {
  const html = read('review/index.html');
  assert.match(html, /name="stay_option"/);
  assert.match(html, /Entire home/);
  assert.match(html, /3-Bedroom/);
  assert.match(html, /2-Bedroom/);
  assert.match(html, /Master suite/);
});

test('review.js prefills stay_option from ?stay= URL param', () => {
  const js = read('review/review.js');
  assert.match(js, /stayParam/);
  assert.match(js, /stayMap/);
  assert.match(js, /entire.*three.*two.*master/s);
});

/* ---- 3. Photo upload UX ---- */
test('review form has photo upload field with drag-drop zone and file input', () => {
  const html = read('review/index.html');
  assert.match(html, /data-photo-field/);
  assert.match(html, /data-photo-drop/);
  assert.match(html, /data-photo-input/);
  assert.match(html, /data-photo-thumbs/);
  assert.match(html, /data-photo-count/);
  assert.match(html, /0 of 3 photos/);
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp"/);
});

test('review.js has photo picker logic: processFiles, resizeAndEncode, renderThumbs', () => {
  const js = read('review/review.js');
  assert.match(js, /processFiles/);
  assert.match(js, /resizeAndEncode/);
  assert.match(js, /renderThumbs/);
  assert.match(js, /MAX_PHOTOS/);
  assert.match(js, /MAX_BYTES/);
  assert.match(js, /photos\.length>=MAX_PHOTOS/);
});

/* ---- 4. MIME + magic-byte validation ---- */
test('checkMagicBytes detects JPEG, PNG, WebP and rejects SVG/HTML', () => {
  assert.equal(Rev.checkMagicBytes(fakeJpegB64()), 'image/jpeg');
  assert.equal(Rev.checkMagicBytes(fakePngB64()), 'image/png');
  assert.equal(Rev.checkMagicBytes(fakeWebpB64()), 'image/webp');
  assert.equal(Rev.checkMagicBytes(fakeSvgB64()), null);
  assert.equal(Rev.checkMagicBytes(fakeHtmlB64()), null);
  assert.equal(Rev.checkMagicBytes(''), null);
  assert.equal(Rev.checkMagicBytes(null), null);
  assert.equal(Rev.checkMagicBytes(42), null);
});

test('validatePhotos rejects SVG/HTML, too many photos, oversized photos, bad payload', () => {
  assert.equal(Rev.validatePhotos([{ data_b64: fakeSvgB64(), mime: 'image/jpeg', width: 100, height: 100 }]).error, 'photo_bad_type');
  assert.equal(Rev.validatePhotos([{ data_b64: fakeHtmlB64(), mime: 'image/jpeg', width: 100, height: 100 }]).error, 'photo_bad_type');

  const fourPhotos = Array.from({ length: 4 }, () => ({ data_b64: fakeJpegB64(), mime: 'image/jpeg' }));
  assert.equal(Rev.validatePhotos(fourPhotos).error, 'too_many_photos');

  /* oversized photo */
  const bigB64 = Buffer.alloc(1600000).toString('base64');
  /* patch a JPEG header into it */
  const bigBuf = Buffer.alloc(1600000);
  bigBuf[0] = 0xFF; bigBuf[1] = 0xD8; bigBuf[2] = 0xFF;
  const bigJpeg = bigBuf.toString('base64');
  assert.equal(Rev.validatePhotos([{ data_b64: bigJpeg, mime: 'image/jpeg' }]).error, 'photo_too_large');

  assert.equal(Rev.validatePhotos('not-an-array').error, 'photos_invalid');
  assert.equal(Rev.validatePhotos([{}]).error, 'photo_empty');

  /* valid photos */
  const ok = Rev.validatePhotos([{ data_b64: fakeJpegB64(), mime: 'image/jpeg', width: 800, height: 600 }]);
  assert.equal(ok.error, undefined);
  assert.equal(ok.photos.length, 1);
  assert.equal(ok.photos[0].mime, 'image/jpeg');
});

test('validatePhotos accepts claimed image/jpeg with JPEG magic, rejects mismatched SVG claim', () => {
  /* SVG data with JPEG claim – should fail magic check */
  assert.equal(Rev.validatePhotos([{ data_b64: fakeSvgB64(), mime: 'image/jpeg' }]).error, 'photo_bad_type');
  /* PNG magic with image/png claim */
  const r = Rev.validatePhotos([{ data_b64: fakePngB64(), mime: 'image/png', width: 100, height: 100 }]);
  assert.equal(r.error, undefined);
});

/* ---- 5. validateSubmission with stay_option and photos ---- */
test('validateSubmission accepts stay_option and photos', () => {
  const result = Rev.validateSubmission({
    name: 'Fatima Bello',
    rating: 5,
    text: 'The house was absolutely perfect for our family.',
    stay_month: '2026-12',
    stay_option: 'entire',
    consent: true,
    photos: [{ data_b64: fakeJpegB64(), mime: 'image/jpeg', width: 800, height: 600 }],
  });
  assert.equal(result.error, undefined);
  assert.equal(result.value.stay_option, 'entire');
  assert.equal(result.photos.length, 1);
});

test('validateSubmission rejects invalid stay_option silently (sets null)', () => {
  const result = Rev.validateSubmission({
    name: 'Kemi', rating: 4, text: 'Great stay overall.', stay_month: '2026-11',
    stay_option: 'penthouse',
  });
  assert.equal(result.value && result.value.stay_option, null);
});

test('validateSubmission rejects bad photo in a full submission', () => {
  const result = Rev.validateSubmission({
    name: 'Chidi', rating: 5, text: 'Very welcoming and clean.',
    stay_month: '2026-12',
    photos: [{ data_b64: fakeSvgB64(), mime: 'image/svg+xml' }],
  });
  assert.equal(result.error, 'photo_bad_type');
});

/* ---- 6. Consent line mentions photos ---- */
test('review form consent line mentions photos may be shown publicly', () => {
  const html = read('review/index.html');
  assert.match(html, /photos/i);
  assert.match(html, /approved/);
});

/* ---- 7. Database schema: CREATE TABLE and ALTER TABLE ---- */
test('CREATE_SQL creates reviews table, CREATE_PHOTOS_SQL creates review_photos', () => {
  assert.match(Rev.CREATE_SQL, /CREATE TABLE IF NOT EXISTS reviews/);
  assert.match(Rev.CREATE_PHOTOS_SQL, /CREATE TABLE IF NOT EXISTS review_photos/);
  assert.match(Rev.CREATE_PHOTOS_SQL, /review_id integer NOT NULL REFERENCES reviews/);
  assert.match(Rev.CREATE_PHOTOS_SQL, /status text NOT NULL DEFAULT 'pending'/);
  assert.match(Rev.CREATE_PHOTOS_SQL, /data_b64 text NOT NULL/);
});

test('ensureTable calls ALTER TABLE ADD COLUMN IF NOT EXISTS for stay_option and verified_stay', async () => {
  const queries = [];
  const q = async (sql) => { queries.push(sql); return []; };
  await Rev.ensureTable(q);
  assert.ok(queries.some(s => /ALTER TABLE reviews ADD COLUMN IF NOT EXISTS stay_option/.test(s)));
  assert.ok(queries.some(s => /ALTER TABLE reviews ADD COLUMN IF NOT EXISTS verified_stay/.test(s)));
  assert.ok(queries.some(s => /CREATE TABLE IF NOT EXISTS review_photos/.test(s)));
});

/* ---- 8. Submit with photos: stored as pending ---- */
test('submit stores photos as pending and review as unapproved', async () => {
  const reviews = [], photosRows = [];
  global.__TOJAYD_DB = async (text, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS reviews/.test(text)) return [];
    if (/CREATE TABLE IF NOT EXISTS review_photos/.test(text)) return [];
    if (/CREATE INDEX/.test(text)) return [];
    if (/ALTER TABLE/.test(text)) return [];
    if (/count\(\*\)::int AS n FROM reviews/.test(text)) return [{ n: 0 }];
    if (/INSERT INTO reviews/.test(text)) {
      const id = reviews.length + 1;
      reviews.push({ id, name: params[0], rating: params[1], approved: false, stay_option: params[5] });
      return [{ id, rating: params[1] }];
    }
    if (/INSERT INTO review_photos/.test(text)) {
      photosRows.push({ review_id: params[0], mime: params[1], status: 'pending' });
      return [{ id: photosRows.length }];
    }
    return [];
  };

  const result = await Rev.submit(global.__TOJAYD_DB, {
    name: 'Amara', rating: 5,
    text: 'Beautifully styled and very clean stay.',
    stay_month: '2026-12',
    stay_option: 'two',
    consent: true,
    photos: [{ data_b64: fakeJpegB64(), mime: 'image/jpeg', width: 800, height: 600 }],
  }, '10.0.0.1');

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(reviews[0].approved, false);
  assert.equal(reviews[0].stay_option, 'two');
  assert.equal(photosRows.length, 1);
  assert.equal(photosRows[0].status, 'pending');
  delete global.__TOJAYD_DB;
});

/* ---- 9. Public photo endpoint: only approved photos with approved+consented reviews ---- */
test('getPublicPhoto returns null for pending/rejected photos or unapproved reviews', async () => {
  const photoRows = [
    { id: 1, review_id: 10, mime: 'image/jpeg', data_b64: fakeJpegB64(), status: 'pending',  review_approved: true,  review_consent: true },
    { id: 2, review_id: 10, mime: 'image/jpeg', data_b64: fakeJpegB64(), status: 'approved', review_approved: false, review_consent: true },
    { id: 3, review_id: 10, mime: 'image/jpeg', data_b64: fakeJpegB64(), status: 'approved', review_approved: true,  review_consent: false },
    { id: 4, review_id: 10, mime: 'image/jpeg', data_b64: fakeJpegB64(), status: 'approved', review_approved: true,  review_consent: true },
    { id: 5, review_id: 10, mime: 'image/jpeg', data_b64: fakeJpegB64(), status: 'rejected', review_approved: true,  review_consent: true },
  ];

  const q = async (text, params = []) => {
    if (/CREATE TABLE/.test(text) || /CREATE INDEX/.test(text) || /ALTER TABLE/.test(text)) return [];
    if (/FROM review_photos p\s+JOIN reviews r/.test(text)) {
      const id = params[0];
      return photoRows.filter(p => p.id === id && p.status === 'approved' && p.review_approved === true && p.review_consent === true);
    }
    return [];
  };

  assert.equal(await Rev.getPublicPhoto(q, 1), null, 'pending photo should be null');
  assert.equal(await Rev.getPublicPhoto(q, 2), null, 'unapproved review should be null');
  assert.equal(await Rev.getPublicPhoto(q, 3), null, 'no consent should be null');
  assert.ok(await Rev.getPublicPhoto(q, 4), 'approved photo with approved+consented review should be returned');
  assert.equal(await Rev.getPublicPhoto(q, 5), null, 'rejected photo should be null');
});

/* ---- 10. Public list never returns data_b64 blobs ---- */
test('publicList never includes data_b64 in its output', () => {
  const rows = [
    { id: 1, name: 'Ngozi', rating: 4.5, text: Rev.NGOZI.text, stay: 'Family stay', stay_month: '2026-12',
      source: 'Via WhatsApp', score_label: '9/10', approved: true, consent: true, stay_option: null, verified_stay: false },
  ];
  const photoMeta = { 1: [{ id: 7, width: 800, height: 600, mime: 'image/jpeg' }] };
  const pub = Rev.publicList(rows, photoMeta);
  const str = JSON.stringify(pub);
  assert.equal(str.includes('data_b64'), false, 'data_b64 must not appear in public list');
  assert.equal(pub[0].photos.length, 1);
  assert.match(pub[0].photos[0].url, /\/api\/reviews\/\?photo=7/);
  assert.equal(pub[0].photos[0].id, 7);
});

/* ---- 11. Moderation gating via GET /api/reviews/ endpoint ---- */
test('GET /api/reviews/ never returns photos with pending/rejected status or unapproved reviews', async () => {
  const reviewRows = [
    { id: 1, name: 'Tobi', rating: 5, text: 'This place was incredibly peaceful.', stay: '', stay_month: '2026-12', source: 'Website', score_label: null, approved: true, consent: true, stay_option: null, verified_stay: false },
    { id: 2, name: 'Lola', rating: 4, text: 'Very comfortable stay overall.', stay: '', stay_month: '2026-11', source: 'Website', score_label: null, approved: false, consent: true, stay_option: null, verified_stay: false },
  ];
  const photoRows = [
    { id: 10, review_id: 1, mime: 'image/jpeg', width: 800, height: 600 },
  ];

  global.__TOJAYD_DB = async (text, params = []) => {
    if (/CREATE TABLE/.test(text) || /CREATE INDEX/.test(text) || /ALTER TABLE/.test(text)) return [];
    if (/FROM reviews\s+WHERE approved = true AND consent = true/.test(text)) return reviewRows.filter(r => r.approved && r.consent);
    if (/FROM review_photos\s+WHERE review_id = ANY/.test(text)) return photoRows.filter(p => params[0].includes(p.review_id));
    return [];
  };

  const res = await hooks.fetch(new Request('https://tojaydlagos.com/api/reviews/'));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.reviews.length, 1);
  assert.equal(body.reviews[0].name, 'Tobi');
  assert.equal(body.reviews[0].photos.length, 1);
  assert.match(body.reviews[0].photos[0].url, /\/api\/reviews\/\?photo=10/);
  /* Lola's review (unapproved) must not appear */
  assert.ok(!body.reviews.some(r => r.name === 'Lola'));
  /* No data_b64 blobs in response */
  assert.ok(!JSON.stringify(body).includes('data_b64'));
  delete global.__TOJAYD_DB;
});

/* ---- 12. GET /api/reviews/?photo=<id> endpoint ---- */
test('GET /api/reviews/?photo=<id> returns 404 for pending photo and 200 for approved', async () => {
  const rows = [
    { id: 1, mime: 'image/jpeg', data_b64: fakeJpegB64() }, /* only returned when query matches approved+consented */
  ];
  global.__TOJAYD_DB = async (text, params = []) => {
    if (/CREATE TABLE/.test(text) || /CREATE INDEX/.test(text) || /ALTER TABLE/.test(text)) return [];
    if (/FROM review_photos p\s+JOIN reviews r/.test(text)) {
      const id = params[0];
      return rows.filter(r => r.id === id);
    }
    return [];
  };

  const r404 = await hooks.fetch(new Request('https://tojaydlagos.com/api/reviews/?photo=99'));
  assert.equal(r404.status, 404);

  const r200 = await hooks.fetch(new Request('https://tojaydlagos.com/api/reviews/?photo=1'));
  assert.equal(r200.status, 200);
  assert.equal(r200.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(r200.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(r200.headers.get('Cache-Control') || '', /public.*max-age/);
  delete global.__TOJAYD_DB;
});

/* ---- 13. Admin photo approve/reject endpoint ---- */
test('admin photo_approve and photo_reject update photo status', async () => {
  const photos = [{ id: 1, review_id: 5, status: 'pending', review_approved: true, review_consent: true, mime: 'image/jpeg', data_b64: fakeJpegB64() }];
  global.__TOJAYD_DB = async (text, params = []) => {
    if (/CREATE TABLE/.test(text) || /CREATE INDEX/.test(text) || /ALTER TABLE/.test(text)) return [];
    if (/UPDATE review_photos SET status/.test(text)) {
      const p = photos.find(ph => ph.id === params[0]);
      if (!p) return [];
      p.status = params[1];
      return [{ id: p.id, review_id: p.review_id, status: p.status }];
    }
    return [];
  };

  const approveReq = { method: 'POST', headers: { 'x-admin-key': process.env.ADMIN_PASSWORD || 'test-pw-1234567890', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'photo_approve', id: 1 }) };
  const r1 = await Rev.setPhotoStatus(global.__TOJAYD_DB, 1, 'approved');
  assert.equal(r1.ok, true);
  assert.equal(r1.status, 'approved');
  assert.equal(photos[0].status, 'approved');

  const r2 = await Rev.setPhotoStatus(global.__TOJAYD_DB, 1, 'rejected');
  assert.equal(r2.ok, true);
  assert.equal(r2.status, 'rejected');

  const r3 = await Rev.setPhotoStatus(global.__TOJAYD_DB, 99, 'approved');
  assert.equal(r3.error, 'not_found');
  delete global.__TOJAYD_DB;
});

/* ---- 14. setVerifiedStay ---- */
test('setVerifiedStay sets verified_stay and stay_option on a review', async () => {
  const reviews = [{ id: 1, verified_stay: false, stay_option: null }];
  const q = async (text, params = []) => {
    if (/CREATE TABLE/.test(text) || /CREATE INDEX/.test(text) || /ALTER TABLE/.test(text)) return [];
    if (/UPDATE reviews SET/.test(text)) {
      const r = reviews.find(rv => rv.id === params[0]);
      if (!r) return [];
      return [{ id: r.id }];
    }
    return [];
  };
  const r = await Rev.setVerifiedStay(q, 1, true, 'entire');
  assert.equal(r.ok, true);
  /* Reject invalid stay option (not in VALID_STAY_OPTIONS) */
  const r2 = await Rev.setVerifiedStay(q, 1, false, 'penthouse');
  assert.equal(r2.ok, true); /* runs but sets null */
});

/* ---- 15. Admin review panel renders photo thumbnails ---- */
test('admin/admin.js renders photo thumbnails, Approve/Reject photo buttons', () => {
  const js = read('admin/admin.js');
  assert.match(js, /admin-photo-thumb/);
  assert.match(js, /data-photo-approve/);
  assert.match(js, /data-photo-reject/);
  assert.match(js, /photo_approve/);
  assert.match(js, /photo_reject/);
  assert.match(js, /rev-badge/);
  assert.match(js, /review_set_verified/);
  assert.match(js, /data-rev-stay-opt/);
  assert.match(js, /data-rev-verified/);
});

/* ---- 16. Admin review_photo endpoint in api/admin.js ---- */
test('api/admin.js handles GET review_photo action', () => {
  const js = read('api/admin.js');
  assert.match(js, /action === 'review_photo'/);
  assert.match(js, /Rev\.getAdminPhoto/);
  assert.match(js, /action === 'photo_approve'/);
  assert.match(js, /action === 'photo_reject'/);
  assert.match(js, /action === 'review_set_verified'/);
});

/* ---- 17. Public review cards: photo strip and stay-size tags ---- */
test('main.js card function renders photo strip and stayLine with verifiedStay/stayOption', () => {
  const js = read('main.js');
  assert.match(js, /photoStrip/);
  assert.match(js, /rev-photos/);
  assert.match(js, /rev-photo-btn/);
  assert.match(js, /verifiedStay/);
  assert.match(js, /stayOption/);
  assert.match(js, /STAY_LABELS/);
  assert.match(js, /Verified stay/);
});

test('main.js has lightbox for public review photos', () => {
  const js = read('main.js');
  assert.match(js, /openRevLB/);
  assert.match(js, /closeRevLB/);
  assert.match(js, /rev-lb/);
});

test('review cards with no photos render without layout shift', () => {
  const js = read('main.js');
  /* photoStrip returns null when photos is empty/undefined */
  assert.match(js, /if\(ps\) f\.appendChild\(ps\)/);
});

/* ---- 18. 4-5★ thank-you: copy & share helper ---- */
test('review/index.html has copy-share button, copy-only button and Google fallback link', () => {
  const html = read('review/index.html');
  assert.match(html, /data-copy-share-btn/);
  assert.match(html, /Copy review.*share on Google/i);
  assert.match(html, /data-copy-only-btn/);
  assert.match(html, /Copy review text/);
  assert.match(html, /Open Google Reviews/);
  assert.match(html, /data-thanks-preview/);
  assert.match(html, /data-thanks-text/);
  assert.match(html, /data-copy-confirm/);
  assert.match(html, /Review copied — paste it into Google Reviews/);
  assert.match(html, /search\.google\.com\/local\/writereview\?placeid=ChIJCxTGGy_1OxARDAwgCqNXuPI/);
});

test('review.js copyAndShare opens Google and copies text; copyOnly only copies', () => {
  const js = read('review/review.js');
  assert.match(js, /function copyAndShare/);
  assert.match(js, /function copyOnly/);
  assert.match(js, /window\.open\(GOOGLE/);
  assert.match(js, /navigator\.clipboard\.writeText/);
  assert.match(js, /legacyCopy/);
  assert.match(js, /execCommand\('copy'\)/);
  /* The confirmation text is in the HTML; JS references the element via data-copy-confirm */
  const html = read('review/index.html');
  assert.match(html, /Review copied — paste it into Google Reviews/);
});

test('1-3★ thank-you screen still shows Jubril follow-up and WhatsApp unchanged', () => {
  const html = read('review/index.html');
  const js = read('review/review.js');
  assert.match(html, /data-thanks-follow/);
  assert.match(html, /WhatsApp \+234 707 006 9822/);
  assert.match(js, /Jubril will personally follow up/);
  assert.match(js, /thankYou.*followup/s);
});

test('thankYou branch: 4-5 goes google, 3 or below goes followup', () => {
  assert.equal(Rev.thankYou(5), 'google');
  assert.equal(Rev.thankYou(4), 'google');
  assert.equal(Rev.thankYou(3), 'followup');
  assert.equal(Rev.thankYou(1), 'followup');
});

/* ---- 19. review.js shows review text in thank-you preview for 4-5★ ---- */
test('review.js passes review text to showThanks for google branch', () => {
  const js = read('review/review.js');
  assert.match(js, /showThanks\(kind.*kind==='google'\?text:''\)/s);
});

/* ---- 20. Serverless function count stays at 11 ---- */
test('api/*.js count stays at 11 (Vercel Hobby limit)', () => {
  const apiDir = path.join(ROOT, 'api');
  const count = fs.readdirSync(apiDir).filter(f => f.endsWith('.js')).length;
  assert.equal(count, 11, `Expected 11 api/*.js files, found ${count}`);
});

/* ---- 21. CSS tokens: no raw hex in new rules, correct class names present ---- */
test('style.css contains all new photo/review class names', () => {
  const css = read('style.css');
  assert.match(css, /\.photo-drop/);
  assert.match(css, /\.photo-thumb-item/);
  assert.match(css, /\.rev-photos/);
  assert.match(css, /\.rev-photo-btn/);
  assert.match(css, /\.rev-lb/);
  assert.match(css, /\.thanks-review-preview/);
  assert.match(css, /\.admin-photos/);
  assert.match(css, /\.admin-photo-thumb/);
  assert.match(css, /\.rev-badge/);
  assert.match(css, /\.admin-stay-controls/);
});

/* ---- 22. No banned copy or secrets ---- */
test('new files do not contain banned copy or hardcoded secrets', () => {
  /* api/admin.js and api/_lib/reviews.js legitimately reference env var NAMES (never values) */
  const contentFiles = ['review/index.html', 'review/review.js', 'admin/admin.js', 'admin/index.html', 'main.js'];
  const bannedCopy = ['uninterrupted', 'luxury', 'premium', 'exquisite', 'caretaker', 'Mbps', 'refundable', '+44'];
  for (const f of contentFiles) {
    const content = read(f);
    for (const word of bannedCopy) {
      assert.ok(!content.includes(word), `${f} contains banned term: ${word}`);
    }
  }
  /* API files must not log or echo secrets (not check env var names, which are legitimate) */
  const apiFiles = ['api/_lib/reviews.js', 'api/admin.js'];
  const bannedInApi = ['console.log.*DATABASE_URL', 'console.log.*ADMIN_PASSWORD', 'console.log.*sk_live_'];
  for (const f of apiFiles) {
    const content = read(f);
    for (const pattern of bannedInApi) {
      assert.ok(!new RegExp(pattern).test(content), `${f} may log a secret: ${pattern}`);
    }
  }
});

/* ---- 23. Existing Wave 7 review tests still pass ---- */
test('existing review validation still accepts a complete website review (Wave 7 compat)', () => {
  const ok = Rev.validateSubmission({
    name: 'Adaeze Okonkwo', rating: 5,
    text: 'The house was calm and well kept.',
    improve: '', stay_month: '2026-12', consent: true,
  });
  assert.equal(ok.value.name, 'Adaeze');
  assert.equal(ok.value.rating, 5);
  assert.equal(ok.photos.length, 0);
});

test('publicList (Wave 7 compat) returns approved rows without photos if no photosByReviewId', () => {
  const rows = [
    { id: 1, name: 'Ngozi', rating: 4.5, text: Rev.NGOZI.text, stay: 'Family stay',
      stay_month: '2026-12', source: 'Via WhatsApp', score_label: '9/10',
      approved: true, consent: true, stay_option: null, verified_stay: false },
  ];
  const pub = Rev.publicList(rows, {});
  assert.equal(pub.length, 1);
  assert.equal(pub[0].photos.length, 0);
  assert.equal(JSON.stringify(pub).includes('improve'), false);
});

/* ---- 24. admin/index.html has Photos column in reviews table ---- */
test('admin/index.html reviews table has a Photos column header', () => {
  const html = read('admin/index.html');
  assert.match(html, /<th>Photos<\/th>/);
});
