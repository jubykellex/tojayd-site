'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const MODIFIED = [
  'faq/index.html',
  'faq/faq.js',
  'policies/index.html',
  'policies/jump.js',
  'privacy/index.html',
  'privacy/jump.js',
  'turnover/index.html',
  'turnover/turnover.js',
  'turnover/turnover.css',
  'style.css',
];

const BANNED = [
  new RegExp('\\b' + 'lux' + 'ury\\b', 'i'),
  new RegExp('\\b' + 'prem' + 'ium\\b', 'i'),
  new RegExp('\\b' + 'exquis' + 'ite\\b', 'i'),
  new RegExp('\\b' + 'gener' + 'ator\\b', 'i'),
  new RegExp('\\b' + 'gat' + 'ed\\b', 'i'),
  new RegExp('\\b' + 'care' + 'taker\\b', 'i'),
  /Mbps/i,
  new RegExp('uninter' + 'rupted', 'i'),
  /\+44/,
  /\b\d+\s*(minutes?|mins?)\s+from\b/i,
];

test('FAQ loads icons, motion, live search and category pills', () => {
  const html = read('faq/index.html');
  const js = read('faq/faq.js');
  assert.match(html, /\/assets\/motion\.js/);
  assert.match(html, /\/assets\/icons\.svg#i-chevron/);
  assert.match(html, /\/faq\/faq\.js/);
  assert.match(html, /placeholder="Search questions\.\.\."/);
  assert.match(html, /data-faq-search/);
  assert.match(html, />All</);
  assert.match(html, /Booking &amp; payment/);
  assert.match(html, /Power &amp; amenities/);
  assert.match(html, /Check-in &amp; rules/);
  assert.match(html, /Corporate &amp; long stays/);
  assert.match(html, /data-faq-count/);
  assert.match(html, /data-faq-empty/);
  assert.match(html, /wa\.me\/2347070069822/);
  assert.match(html, /WhatsApp \+234 707 006 9822/);
  assert.match(js, /prefers-reduced-motion/);
  assert.match(js, /200/);
  assert.match(read('style.css'), /\.faq-page \.faq \.faq-chevron/);
  assert.match(read('style.css'), /rotate\(180deg\)/);
});

test('policies and privacy keep NDPA wording and add icons plus a jump bar', () => {
  const policies = read('policies/index.html');
  const privacy = read('privacy/index.html');
  for (const html of [policies, privacy]) {
    assert.match(html, /\/assets\/motion\.js/);
    assert.match(html, /\/assets\/icons\.svg#i-/);
    assert.match(html, /class="jump-bar"/);
    assert.match(html, /data-jump/);
  }
  assert.match(policies, /href="#cancellation"/);
  assert.match(policies, /href="#deposit"/);
  assert.match(policies, /href="#id"/);
  assert.match(policies, /We delete copies of ID 30 days after check-out/);
  assert.match(privacy, /Nigeria Data Protection Act 2023/);
  assert.match(privacy, /We delete copies of ID 30 days after check-out/);
  assert.match(privacy, /We keep booking and payment records for six years after the end of the booking/);
  assert.match(read('policies/jump.js'), /data-jump/);
  assert.match(read('privacy/jump.js'), /data-jump/);
});

test('turnover keeps the approved palette, fields and adds a completion bar', () => {
  const html = read('turnover/index.html');
  const css = read('turnover/turnover.css');
  const js = read('turnover/turnover.js');
  assert.match(css, /#173226/);
  assert.match(css, /#F6F2EA/);
  assert.match(css, /#B69358/);
  assert.match(html, /data-complete-bar/);
  assert.match(html, /checks completed/);
  assert.match(html, /data-complete-fill/);
  assert.match(html, /name="guestName"/);
  assert.match(html, /data-photo-input/);
  assert.match(html, /name="videoSent"/);
  assert.match(html, /data-turnover-form/);
  assert.match(js, /\/api\/turnover\//);
  assert.match(js, /action:'submit'|action:action/);
  assert.match(js, /scaleX/);
  assert.match(js, /checks completed/);
  assert.match(js, /showToast/);
  assert.match(css, /150ms/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(html, /stroke-width="1.5"/);
  assert.match(css, /\.sec-i\{width:16px;height:16px/);
});

test('style.css still has zero var(--plum uses', () => {
  const css = read('style.css');
  assert.equal(css.includes('var(--plum'), false);
  assert.match(css, /--ivory:#F6F1E8/);
  assert.match(css, /--white:#FFFDF8/);
  assert.match(css, /--ivory-2:#EFE8DC/);
  assert.match(css, /--ink:#1C1A22/);
  assert.match(css, /--gold:#B08D57/);
});

test('calendar-feed tests pin the mock clock to noon UTC', () => {
  assert.match(read('test/empty-feed.test.js'), /2026-06-15T12:00:00Z/);
  assert.match(read('test/feeds.test.js'), /2026-06-15T12:00:00Z/);
});

test('Wave 5A modified files stay free of banned claims', () => {
  for (const f of MODIFIED) {
    const t = read(f);
    for (const re of BANNED) assert.doesNotMatch(t, re, f + ' ' + re);
  }
});
