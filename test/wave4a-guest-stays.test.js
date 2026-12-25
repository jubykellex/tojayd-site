'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const STAYS = [
  'stays/entire-home/index.html',
  'stays/three-bedrooms/index.html',
  'stays/two-bedrooms/index.html',
  'stays/master-suite/index.html',
];

const MODIFIED = [
  'guest-details/index.html',
  'guest-details/form.js',
  'guest-details/prefill.js',
  'guide/index.html',
  'style.css',
  'stays/page.js',
  ...STAYS,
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

test('Pocket Concierge Guide PDF is hosted and linked', () => {
  const pdf = fs.readFileSync(path.join(ROOT, 'assets/TOJAYD_Concierge_Guide.pdf'));
  assert.ok(pdf.length > 1000, 'PDF is empty or too small');
  assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
  const guide = read('guide/index.html');
  const guest = read('guest-details/index.html');
  assert.match(guide, /href="\/assets\/TOJAYD_Concierge_Guide\.pdf"/);
  assert.match(guide, /Download Pocket Concierge Guide \(PDF\)/);
  assert.match(guide, /download/);
  assert.match(guide, /data-print-guide/);
  assert.match(guest, /href="\/assets\/TOJAYD_Concierge_Guide\.pdf"/);
  assert.match(guest, /Download Pocket Concierge Guide \(PDF\)/);
});

test('guest details keeps ID upload, 30-day deletion wording and the readiness rail', () => {
  const html = read('guest-details/index.html');
  const js = read('guest-details/form.js');
  assert.match(html, /data-uploads/);
  assert.match(html, /Upload a clear photo or PDF of each one/);
  assert.match(html, /I would rather send my ID as photos on WhatsApp after I sign/);
  assert.match(html, /We delete copies of your ID 30 days after you check out, unless they are needed for a damage or deposit claim/);
  assert.match(html, /data-ready-rail/);
  assert.match(html, /1\. Booking Reference/);
  assert.match(html, /2\. Guest &amp; ID Details/);
  assert.match(html, /3\. Arrival Time &amp; Preferences/);
  assert.match(html, /4\. Ready for Check-in/);
  assert.match(html, /\/assets\/motion\.js/);
  assert.match(html, /icons\.svg#i-check/);
  assert.match(html, /Jubril sends the check-in access details personally once registration is verified/);
  assert.match(html, /24\/7 solar power/);
  assert.match(html, /High-speed Wi-Fi/);
  assert.match(html, /wa\.me\/2347070069822/);
  assert.match(js, /\/api\/guest\//);
  assert.match(js, /action:'upload'/);
  assert.match(js, /updateReady/);
  assert.match(js, /idOnWhatsApp/);
});

test('every stay page loads the shared icons, motion and visualiser', () => {
  for (const f of STAYS) {
    const html = read(f);
    assert.match(html, /\/assets\/icons\.svg#i-/, f);
    assert.match(html, /\/assets\/motion\.js/, f);
    assert.match(html, /\/assets\/visualiser\.js/, f);
    assert.match(html, /data-visualiser/, f);
    assert.match(html, /data-showcase/, f);
    assert.match(html, /role="tablist"/, f);
    assert.match(html, /No listing-site guest service fee/, f);
    assert.match(html, /Check dates for this stay/, f);
    assert.doesNotMatch(html, /Schematic of the house/, f);
    assert.match(html, /\/book\/\?stay=/, f);
    assert.doesNotMatch(html, /<ul class="incl ic"><li><svg viewBox/, f);
    assert.doesNotMatch(html, /M9 8h\.01M12 8h\.01M15 8h\.01/, f);
  }
  assert.match(read('stays/entire-home/index.html'), /\/book\/\?stay=entire-home/);
  assert.match(read('stays/three-bedrooms/index.html'), /data-stay="three"/);
  assert.match(read('stays/two-bedrooms/index.html'), /data-stay="two"/);
  assert.match(read('stays/master-suite/index.html'), /data-stay="master"/);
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

test('Wave 4A modified pages stay free of banned claims', () => {
  for (const f of MODIFIED) {
    const t = read(f);
    for (const re of BANNED) assert.doesNotMatch(t, re, f + ' ' + re);
  }
});
