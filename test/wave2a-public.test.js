'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CHANGED = [
  'corporate-stays/index.html',
  'book/index.html',
  'book.js',
  'guide/index.html',
  'main.js',
  'style.css',
];

test('Wave 2A public files stay free of banned claims and contact details', () => {
  for (const f of CHANGED) {
    const t = read(f);
    assert.doesNotMatch(t, new RegExp('uninter' + 'rupted', 'i'), f);
    assert.doesNotMatch(t, new RegExp('\\b' + 'lux' + 'ury\\b', 'i'), f);
    assert.doesNotMatch(t, /\+44\s*7/, f);
    assert.doesNotMatch(t, new RegExp('Ade' + 'tona|Bayo ' + 'Ade' + 'tona', 'i'), f);
    assert.doesNotMatch(t, /\b\d+\s*(minutes?|mins?|hours?)\s+(drive|from)\b/i, f);
    assert.doesNotMatch(t, /high-speed Wi-?Fi/i, f);
  }
});

test('email template assets from PR 8 are present and look like real images', () => {
  const files = [
    'email/bedroom.jpg', 'email/btn-whatsapp.png', 'email/button.png', 'email/footer.png',
    'email/h-corporate.png', 'email/h-followup.png', 'email/h-guest.png', 'email/h-hiring.png',
    'email/headline.png', 'email/headshot.jpg', 'email/hero.jpg', 'email/icon.png',
    'email/master.jpg', 'email/masthead.png',
  ];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(ROOT, f));
    assert.ok(buf.length > 1000, f + ' is too small');
    const jpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    assert.ok(jpeg || png, f + ' is not a JPEG or PNG');
    const text = buf.toString('latin1');
    assert.doesNotMatch(text, /\+44\s*7/);
    assert.doesNotMatch(text, new RegExp('Ade' + 'tona|Bayo ' + 'Ade' + 'tona', 'i'));
  }
  assert.equal(read('robots.txt').includes('Disallow: /email/'), false);
});

test('corporate stays page has a 3-step enquiry that posts to the shared hooks endpoint', () => {
  const html = read('corporate-stays/index.html');
  const js = read('main.js');
  assert.match(html, /<h1[^>]*>Corporate and relocation stays<\/h1>/);
  assert.match(html, /single company invoice/i);
  assert.match(html, /Multi-week and monthly/);
  assert.match(html, /24\/7 solar power/);
  assert.match(html, /Wi-Fi for remote work/);
  assert.match(html, /secure private compound/);
  assert.match(html, /1 to 4 bedroom/);
  assert.match(html, /data-cf-step="1"/);
  assert.match(html, /data-cf-step="3"/);
  assert.match(html, /Company and contact/);
  assert.match(html, /Stay length, dates and rooms/);
  assert.match(html, /name="staylength"/);
  assert.match(html, /Invoice, relocation needs and submit/);
  assert.match(js, /\/api\/hooks\/\?kind=enquiry/);
  assert.match(js, /source:'corporate-stays'/);
  assert.match(js, /namedItem\(n\)/);
  assert.doesNotMatch(js, /cf\.elements\.length/);
  assert.doesNotMatch(html, /high-speed/i);
});

test('book and guide offer optional concierge requests without adding fees', () => {
  const book = read('book/index.html');
  const guide = read('guide/index.html');
  assert.match(book, /Concierge requests \(optional\)/);
  assert.match(book, /Early check-in \/ late check-out request/);
  assert.match(book, /Airport transfer coordination/);
  assert.match(book, /Grocery pre-stocking/);
  assert.match(book, /Private chef referral/);
  assert.match(book, /Nothing extra is added to the Paystack total/);
  assert.match(guide, /Early check-in \/ late check-out/);
  assert.match(guide, /Airport transfer coordination/);
  assert.match(guide, /Grocery pre-stocking/);
  assert.match(guide, /Private chef referral/);
  assert.match(read('main.js'), /Concierge requests \(no extra charge added\)/);
  assert.match(read('book.js'), /kind=enquiry/);
});

test('first-party attribution is stored in sessionStorage and sent with enquiries', () => {
  const js = read('main.js');
  assert.match(js, /sessionStorage\.setItem\('tjAttr'/);
  assert.match(js, /utm_source/);
  assert.match(js, /utm_medium/);
  assert.match(js, /utm_campaign/);
  assert.match(js, /referrer/);
  assert.match(js, /landing/);
  assert.doesNotMatch(js, /document\.cookie/);
  assert.match(js, /tojaydEnquiryPayload/);
});

test('API folder still has 11 top-level functions and Wave 2A did not add one', () => {
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js')).sort();
  assert.equal(files.length, 11, files.join(', '));
  assert.deepEqual(files, [
    'admin.js', 'availability.js', 'cleanup.js', 'cron-booking-flow.js', 'document.js',
    'guest.js', 'hooks.js', 'pay.js', 'paystack.js', 'portal-login.js', 'turnover.js',
  ]);
});
