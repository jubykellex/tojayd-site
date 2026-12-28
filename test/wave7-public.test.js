'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('../pricing.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const STAYS = [
  'stays/entire-home/index.html',
  'stays/three-bedrooms/index.html',
  'stays/two-bedrooms/index.html',
  'stays/master-suite/index.html',
];

const LISTING = ['index.html'].concat(STAYS);

const PROOF_PAGES = [
  'book/index.html',
  'corporate-stays/index.html',
].concat(STAYS);

const EXCLUDED = [
  'admin/index.html',
  'review/index.html',
  'guest-details/index.html',
  'turnover/index.html',
  'pay/index.html',
  'book/confirmed/index.html',
];

const PUBLIC = LISTING.concat(PROOF_PAGES, [
  'style.css',
  'main.js',
  'assets/quote-bar.js',
  'config.js',
]);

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
  /keypad/i,
  /Bayo Adetona/i,
];

const PRERENDER = [
  '/book/',
  '/stays/entire-home/',
  '/stays/three-bedrooms/',
  '/stays/two-bedrooms/',
  '/stays/master-suite/',
];

function speculation(html) {
  const m = html.match(/<script type="speculationrules">\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(m, 'speculation rules block missing');
  return JSON.parse(m[1]);
}

test('home and stay listing pages prerender book and stay URLs on moderate eagerness', () => {
  for (const f of LISTING) {
    const rules = speculation(read(f));
    assert.ok(Array.isArray(rules.prerender) && rules.prerender.length, f);
    const block = rules.prerender[0];
    assert.equal(block.eagerness, 'moderate', f);
    assert.deepEqual(block.urls, PRERENDER, f);
    const blob = JSON.stringify(rules);
    for (const banned of ['/admin', '/api', '/review', '/guest-details', '/turnover', '/pay', 'paystack']) {
      assert.equal(blob.toLowerCase().includes(banned), false, f + ' ' + banned);
    }
  }
});

test('speculation rules stay off admin, review, guest-details, turnover and payment pages', () => {
  for (const f of EXCLUDED) {
    assert.doesNotMatch(read(f), /speculationrules/, f);
  }
});

test('booking CTAs reuse the approved homepage review, rating and true count', () => {
  const home = read('index.html');
  assert.match(home, /4\.5 from 1 guest review/);
  assert.match(home, /Homely\. Beautiful… You are a great host\./);
  for (const f of PROOF_PAGES) {
    const html = read(f);
    assert.match(html, /data-review-proof/, f);
    assert.match(html, /data-proof-avg/, f);
    assert.match(html, /data-proof-quote/, f);
    assert.match(html, /4\.5 from 1 guest review/, f);
    assert.match(html, /Homely\. Beautiful… You are a great host\./, f);
    assert.doesNotMatch(html, /5\.0 from/, f);
    assert.doesNotMatch(html, /from 2 guest reviews/, f);
  }
  for (const f of STAYS) {
    const html = read(f);
    assert.match(html, /stay-hero-cta/, f);
    assert.match(html, /data-ev="stay_hero_book"/, f);
    const hero = html.split('stay-hero-cta')[1].split('</section>')[0];
    assert.match(hero, /data-review-proof/, f);
  }
  const book = read('book/index.html');
  const afterActions = book.split('data-req')[1];
  assert.match(afterActions, /data-review-proof/);
  const corp = read('corporate-stays/index.html');
  assert.match(corp.split('Send a company enquiry')[1], /data-review-proof/);
});

test('review proof uses the same approved source and hides when there are no reviews', () => {
  const js = read('main.js');
  assert.match(js, /data-review-proof/);
  assert.match(js, /\/api\/reviews\//);
  assert.match(js, /C\.REVIEWS/);
  assert.match(js, /box\.hidden=true/);
  assert.match(js, /Math\.round\(\(sum\/n\)\*10\)\/10/);
  assert.doesNotMatch(js, /Math\.ceil/);
  assert.match(read('config.js'), /Homely\. Beautiful… You are a great host\./);
  assert.equal((read('config.js').match(/quote:/g) || []).length, 1);
});

test('home dates band shows a live total path and keeps WhatsApp secondary', () => {
  const html = read('index.html');
  assert.match(html, /data-quote-bar/);
  assert.match(html, /\/assets\/quote-bar\.js/);
  assert.doesNotMatch(html, /We reply on WhatsApp with availability and the full price/);
  assert.match(html, /Pick a stay and your dates to see the full price, then book and pay, or message us on WhatsApp/);
  assert.match(html, /data-close-price/);
  const actions = html.split('id="close-h"')[1].split('class="actions"')[1].split('</div>')[0];
  const bookAt = actions.indexOf('Book and pay');
  const waAt = actions.indexOf('Message us on WhatsApp');
  assert.ok(bookAt >= 0 && waAt > bookAt, 'Book and pay should come before WhatsApp');
  assert.match(actions, /data-close-book/);
  assert.match(actions, /btn ghost-dark wa-link/);
  const js = read('assets/quote-bar.js');
  assert.match(js, /TojaydPricing/);
  assert.match(js, /data-close-price/);
  assert.match(js, /P\.quote/);
  assert.match(js, /totalNgn/);
  assert.match(js, /close6/);
  const q = P.quote('entire', '2027-03-01', '2027-03-03', 2);
  assert.equal(q.ok, true);
  assert.equal(q.totalNgn, 350000);
});

test('Wave 7 public files stay free of banned claims and plum tokens', () => {
  const css = read('style.css');
  assert.equal(css.includes('var(--plum'), false);
  assert.match(css, /#F6F1E8/);
  assert.match(css, /#FFFDF8/);
  assert.match(css, /#EFE8DC/);
  assert.match(css, /#1C1A22/);
  assert.match(css, /#B08D57/);
  assert.match(css, /\.rev-proof/);
  assert.match(css, /\.book-sum\{position:static/);
  assert.match(read('assets/quote-bar.js'), /close6/);
  for (const f of PUBLIC) {
    const t = read(f);
    for (const re of BANNED) assert.doesNotMatch(t, re, f + ' ' + re);
  }
  assert.match(read('index.html'), /24\/7 solar power/);
  assert.match(read('index.html'), /Secure private compound/);
  assert.match(read('book/index.html'), /caution deposit/i);
});

test('Lane A did not add a serverless function or touch admin, api or turnover', () => {
  const api = fs.readdirSync(path.join(ROOT, 'api')).filter(n => n.endsWith('.js'));
  assert.equal(api.length, 11);
  assert.doesNotMatch(read('admin/index.html'), /speculationrules|data-review-proof|data-close-price/);
  assert.doesNotMatch(read('turnover/index.html'), /speculationrules|data-review-proof/);
});
