'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const DP = require('../assets/datepicker.js');
const P = require('../pricing.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const DATE_PAGES = [
  'index.html',
  'book/index.html',
  'stays/entire-home/index.html',
  'stays/three-bedrooms/index.html',
  'stays/two-bedrooms/index.html',
  'stays/master-suite/index.html',
];

const STAYS = [
  'stays/entire-home/index.html',
  'stays/three-bedrooms/index.html',
  'stays/two-bedrooms/index.html',
  'stays/master-suite/index.html',
];

const PUBLIC = DATE_PAGES.concat([
  'corporate-stays/index.html',
  'faq/index.html',
  'guest-details/index.html',
  'guest-details/form.js',
  'style.css',
  'main.js',
  'book.js',
  'assets/datepicker.js',
  'assets/quote-bar.js',
  'assets/visualiser.js',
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
  /refundable deposit/i,
  /refundable caution/i,
  /₦3\.2m/i,
  /locked[- ]room/i,
];

test('datepicker formats UK and Nigerian dates and keeps ISO values', () => {
  assert.equal(DP.formatDisplay('2027-01-14'), '14 Jan 2027');
  assert.equal(DP.formatUk('2027-01-14'), '14/01/2027');
  assert.equal(DP.nightsBetween('2027-03-01', '2027-03-03'), 2);
  assert.equal(DP.addDays('2027-03-01', 2), '2027-03-03');
  const q = P.quote('entire', '2027-03-01', '2027-03-03', 2);
  assert.equal(q.ok, true);
  assert.equal(q.totalNgn, 350000);
});

test('datepicker.js is dependency-free and supports sheet, popover, past dates and reduced motion', () => {
  const js = read('assets/datepicker.js');
  assert.match(js, /DD MMM YYYY|formatDisplay/);
  assert.match(js, /max-width: 640px/);
  assert.match(js, /is-sheet/);
  assert.match(js, /is-pop/);
  assert.match(js, /blockPast/);
  assert.match(js, /prefers-reduced-motion/);
  assert.doesNotMatch(js, /cdn\.|unpkg|jsdelivr|flatpickr|pikaday/i);
  const css = read('style.css');
  assert.match(css, /\.dp-sheet\.is-sheet/);
  assert.match(css, /\.dp-d\.is-in/);
  assert.match(css, /#B08D57/);
  assert.match(css, /#EFE8DC/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test('native date inputs are gone from home, book and stay pages, with ISO fields kept', () => {
  for (const f of DATE_PAGES) {
    const html = read(f);
    assert.doesNotMatch(html, /<input[^>]*type="date"/, f);
    assert.match(html, /name="checkin"/, f);
    assert.match(html, /name="checkout"/, f);
    assert.match(html, /\/assets\/datepicker\.js/, f);
  }
  const book = read('book/index.html');
  assert.match(book, /type="hidden" name="checkin"/);
  assert.match(book, /stay=|name="stay"/);
});

test('book page has one stay chooser and keeps the stepped rail', () => {
  const html = read('book/index.html');
  assert.match(html, /data-visualiser/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-book-steps/);
  assert.match(html, /Step 1 of 3/);
  assert.doesNotMatch(html, /<fieldset class="seg">/);
  assert.match(html, /data-stay-sync/);
  assert.match(html, /Your dates/);
});

test('stay and corporate pages open with a real house photograph hero', () => {
  const photos = {
    'stays/entire-home/index.html': '/img/living-1-960.jpg',
    'stays/three-bedrooms/index.html': '/img/bedroom-small-960.jpg',
    'stays/two-bedrooms/index.html': '/img/bed2-1-960.jpg',
    'stays/master-suite/index.html': '/img/master-bed-2-960.jpg',
    'corporate-stays/index.html': '/img/living-1-960.jpg',
  };
  for (const [f, img] of Object.entries(photos)) {
    const html = read(f);
    assert.match(html, /class="stay-hero"/, f);
    assert.match(html, new RegExp(img.replace(/\//g, '\\/')), f);
    assert.equal(fs.existsSync(path.join(ROOT, img.slice(1))), true, img);
    const h1 = html.match(/<h1[\s>]/g) || [];
    assert.equal(h1.length, 1, f + ' h1 count');
    assert.doesNotMatch(html, /area-lekki|unsplash/i, f);
  }
});

test('sticky live-quote bar is on home and stay pages and uses TojaydPricing', () => {
  const js = read('assets/quote-bar.js');
  assert.match(js, /TojaydPricing/);
  assert.match(js, /totalNgn/);
  assert.match(js, /max-width: 640px/);
  assert.match(read('index.html'), /data-quote-bar/);
  assert.match(read('index.html'), /\/assets\/quote-bar\.js/);
  for (const f of STAYS) {
    const html = read(f);
    assert.match(html, /data-quote-bar/, f);
    assert.match(html, /data-qb-cta/, f);
    assert.match(html, /\/book\/\?stay=/, f);
    assert.match(html, /\/assets\/quote-bar\.js/, f);
  }
  const css = read('style.css');
  assert.match(css, /\.quote-bar/);
  assert.match(css, /body\.qb-on/);
});

test('home page uses a photo proof bento, a booking rail and a balanced close', () => {
  const html = read('index.html');
  assert.match(html, /class="proof"/);
  assert.match(html, /proof-ph tall/);
  assert.match(html, /24\/7 solar power/);
  assert.match(html, /Secure private compound/);
  assert.match(html, /Every bedroom en suite/);
  assert.match(html, /Self check-in/);
  assert.doesNotMatch(html, /<ul class="amen">/);
  assert.match(html, /steps6 rail/);
  assert.match(html, /close6-in/);
  assert.match(html, /close6-ph/);
  assert.match(html, /data-vt="entire"/);
  assert.match(html, /data-vt="master"/);
});

test('guest ID upload is tap, drop, preview and WhatsApp toggle, with 30-day deletion kept', () => {
  const html = read('guest-details/index.html');
  const js = read('guest-details/form.js');
  assert.match(html, /Upload a clear photo or PDF of each one/);
  assert.match(html, /I would rather send my ID as photos on WhatsApp after I sign/);
  assert.match(html, /We delete copies of your ID 30 days after you check out/);
  assert.match(js, /image\/\*,\.pdf/);
  assert.match(js, /it\.kind==='selfie'\?'image\/\*'/);
  assert.match(js, /Tap to photograph or drop a file/);
  assert.match(js, /data-drop/);
  assert.match(js, /up-preview/);
  assert.match(js, /2\.5 MB/);
  assert.match(js, /idOnWhatsApp/);
});

test('view transitions are progressive and respect reduced motion', () => {
  const css = read('style.css');
  assert.match(css, /@view-transition\s*\{\s*navigation:\s*auto/);
  assert.match(css, /view-transition-name:\s*stay-entire/);
  assert.match(css, /view-transition-name:\s*stay-three/);
  assert.match(css, /view-transition-name:\s*stay-two/);
  assert.match(css, /view-transition-name:\s*stay-master/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /navigation:\s*none/);
  for (const f of STAYS) {
    assert.match(read(f), /stay-hero" data-vt=/, f);
  }
});

test('Wave 6A public files stay free of banned claims, keypad copy and plum tokens', () => {
  const css = read('style.css');
  assert.equal(css.includes('var(--plum'), false);
  for (const f of PUBLIC) {
    const t = read(f);
    for (const re of BANNED) assert.doesNotMatch(t, re, f + ' ' + re);
  }
  assert.match(read('faq/index.html'), /Self check-in/);
  assert.match(read('index.html'), /"Self check-in"/);
  for (const f of STAYS) {
    assert.match(read(f), /Self check-in/, f);
    assert.doesNotMatch(read(f), /keypad/i, f);
  }
});

test('Lane A did not add a serverless function', () => {
  const api = fs.readdirSync(path.join(ROOT, 'api')).filter(n => n.endsWith('.js'));
  assert.equal(api.length, 11);
});
