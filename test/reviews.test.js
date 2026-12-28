'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Rev = require('../api/_lib/reviews');
const hooks = require('../api/hooks');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('review validation accepts a complete website review and rejects short or invalid input', () => {
  const ok = Rev.validateSubmission({
    name: 'Adaeze Okonkwo',
    rating: 5,
    text: 'The house was calm and well kept.',
    improve: '',
    stay_month: '2026-12',
    consent: true,
  });
  assert.equal(ok.value.name, 'Adaeze');
  assert.equal(ok.value.rating, 5);
  assert.equal(ok.value.consent, true);

  assert.equal(Rev.validateSubmission({ name: '', rating: 5, text: 'Lovely stay here.', stay_month: '2026-12' }).error, 'name');
  assert.equal(Rev.validateSubmission({ name: 'Ada', rating: 4.5, text: 'Lovely stay here.', stay_month: '2026-12' }).error, 'rating');
  assert.equal(Rev.validateSubmission({ name: 'Ada', rating: 6, text: 'Lovely stay here.', stay_month: '2026-12' }).error, 'rating');
  assert.equal(Rev.validateSubmission({ name: 'Ada', rating: 4, text: 'Short', stay_month: '2026-12' }).error, 'text');
  assert.equal(Rev.validateSubmission({ name: 'Ada', rating: 4, text: 'Lovely stay here.', stay_month: 'December' }).error, 'stay_month');
  assert.equal(Rev.validateSubmission({ name: 'Ada', rating: 4, text: 'Lovely stay here.', stay_month: '2026-12', company_website: 'http://spam.test' }).spam, true);
});

test('public list returns only approved reviews with consent, and never improve text', () => {
  const rows = [
    { name: 'Ngozi', rating: 4.5, text: Rev.NGOZI.text, improve: 'secret note', stay: 'Family stay', stay_month: '2026-12', source: 'Via WhatsApp', score_label: '9/10', approved: true, consent: true },
    { name: 'Pending', rating: 5, text: 'Should stay private for now.', improve: 'also private', stay_month: '2026-11', source: 'Website', approved: false, consent: true },
    { name: 'NoConsent', rating: 5, text: 'Should stay private for now.', improve: 'also private', stay_month: '2026-11', source: 'Website', approved: true, consent: false },
  ];
  const pub = Rev.publicList(rows);
  assert.equal(pub.length, 1);
  assert.deepEqual(pub[0], {
    name: 'Ngozi',
    rating: 4.5,
    text: 'Homely. Beautiful… You are a great host.',
    stay: 'Family stay',
    stayMonth: 'December 2026',
    source: 'Via WhatsApp',
    scoreLabel: '9/10',
    stayOption: null,
    verifiedStay: false,
    photos: [],
  });
  assert.equal(JSON.stringify(pub).includes('secret note'), false);
  assert.equal(JSON.stringify(pub).includes('improve'), false);
});

test('thank-you branch sends 4 and 5 to Google and 3 or below to a personal follow-up', () => {
  assert.equal(Rev.thankYou(5), 'google');
  assert.equal(Rev.thankYou(4), 'google');
  assert.equal(Rev.thankYou(3), 'followup');
  assert.equal(Rev.thankYou(1), 'followup');
  const page = read('review/index.html') + read('review/review.js');
  assert.match(page, /Open Google Reviews|Share it on Google too|Copy review.*share on Google/i);
  assert.match(page, /search\.google\.com\/local\/writereview\?placeid=ChIJCxTGGy_1OxARDAwgCqNXuPI/);
  assert.match(page, /Jubril will personally follow up/);
  assert.match(read('review/index.html'), /noindex/);
  assert.match(read('review/review.js'), /rating>=4\?'google':'followup'/);
  assert.match(read('review/review.js'), /if\(n<1\)/);
  assert.match(read('style.css'), /\.review-wrap\{max-width:40rem;padding:var\(--s8\) var\(--gut\) var\(--s9\)\}/);
  assert.match(read('review/index.html'), /class="wrap review-wrap"/);
});

test('public reviews endpoint lists approved rows and stores a new review unpublished', async () => {
  const stored = [];
  global.__TOJAYD_DB = async (text, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS reviews/.test(text) || /CREATE INDEX IF NOT EXISTS reviews_/.test(text)) return [];
    if (/FROM reviews\s+WHERE approved = true AND consent = true/.test(text)) {
      return stored.filter(r => r.approved && r.consent);
    }
    if (/count\(\*\)::int AS n FROM reviews/.test(text)) return [{ n: stored.filter(r => r.ip_hash === params[0]).length }];
    if (/INSERT INTO reviews/.test(text)) {
      const row = {
        id: stored.length + 1,
        name: params[0], rating: params[1], text: params[2], improve: params[3],
        stay_month: params[4], consent: params[5], approved: false, source: 'Website', ip_hash: params[6],
      };
      stored.push(row);
      return [{ id: row.id, rating: row.rating }];
    }
    return [];
  };

  stored.push({
    name: 'Ngozi', rating: 4.5, text: Rev.NGOZI.text, stay: 'Family stay', stay_month: '2026-12',
    source: 'Via WhatsApp', score_label: '9/10', approved: true, consent: true,
  });

  const listed = await hooks.fetch(new Request('https://tojaydlagos.com/api/reviews/'));
  assert.equal(listed.status, 200);
  const body = await listed.json();
  assert.equal(body.reviews.length, 1);
  assert.equal(body.reviews[0].name, 'Ngozi');
  assert.equal(body.reviews[0].text, Rev.NGOZI.text);

  const posted = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=reviews', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
    body: JSON.stringify({
      name: 'Test Guest',
      rating: 5,
      text: 'TEST REVIEW please ignore this note.',
      improve: 'TEST improve',
      stay_month: '2026-12',
      consent: true,
    }),
  }));
  assert.equal(posted.status, 200);
  const postedBody = await posted.json();
  assert.equal(postedBody.ok, true);
  assert.equal(postedBody.thankYou, 'google');
  assert.equal(stored[1].approved, false);

  const listedAgain = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=reviews'));
  const again = await listedAgain.json();
  assert.equal(again.reviews.length, 1);
  assert.equal(again.reviews.some(r => r.name === 'Test'), false);

  const low = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=reviews', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
    body: JSON.stringify({
      name: 'Test Low',
      rating: 3,
      text: 'TEST REVIEW with a lower score.',
      stay_month: '2026-12',
      consent: false,
    }),
  }));
  assert.equal((await low.json()).thankYou, 'followup');
  delete global.__TOJAYD_DB;
});

test('approve is refused without consent, and hide unpublishes', async () => {
  const rows = [
    { id: 1, consent: true, approved: false },
    { id: 2, consent: false, approved: false },
  ];
  const q = async (text, params = []) => {
    if (/CREATE TABLE IF NOT EXISTS reviews/.test(text) || /CREATE INDEX IF NOT EXISTS reviews_/.test(text)) return [];
    if (/UPDATE reviews SET approved = true WHERE id = \$1 AND consent = true/.test(text)) {
      const row = rows.find(r => r.id === params[0] && r.consent);
      if (!row) return [];
      row.approved = true;
      return [{ id: row.id, approved: true, consent: true }];
    }
    if (/SELECT id, consent FROM reviews WHERE id = \$1/.test(text)) {
      const row = rows.find(r => r.id === params[0]);
      return row ? [{ id: row.id, consent: row.consent }] : [];
    }
    if (/UPDATE reviews SET approved = false WHERE id = \$1/.test(text)) {
      const row = rows.find(r => r.id === params[0]);
      if (!row) return [];
      row.approved = false;
      return [{ id: row.id, approved: false }];
    }
    return [];
  };
  assert.equal((await Rev.setApproved(q, 2, true)).error, 'consent_required');
  assert.equal((await Rev.setApproved(q, 1, true)).approved, true);
  assert.equal((await Rev.setApproved(q, 1, false)).approved, false);
});

test('FAQ, llms.txt and homepage no longer say there are no reviews, and the seed quote is exact', () => {
  const faq = read('faq/index.html');
  const llms = read('llms.txt');
  const home = read('index.html');
  assert.match(faq, /Yes\. Reviews from our guests are on our homepage, shared with each guest's permission\./);
  assert.doesNotMatch(faq, /there are no guest reviews to show/);
  assert.doesNotMatch(faq, /newly listed/);
  assert.match(llms, /Reviews from our guests are on the homepage/);
  assert.doesNotMatch(llms, /There are no published guest reviews/);
  assert.match(home, /Homely\. Beautiful… You are a great host\./);
  assert.match(home, /Ngozi/);
  assert.match(home, /Via WhatsApp/);
  assert.match(read('config.js'), /Homely\. Beautiful… You are a great host\./);
  assert.equal((read('config.js').match(/quote:/g) || []).length, 1);
  assert.doesNotMatch(home + faq + llms + read('review/index.html'), /generator/i);
  assert.doesNotMatch(home + faq + read('review/index.html'), /refundable/i);
  assert.match(read('vercel.json'), /\/api\/reviews\//);
  assert.equal(fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js')).length, 11);
});
