'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('../pricing.js');
const V = require('../assets/visualiser.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const ICONS = [
  'i-calendar', 'i-users', 'i-bed', 'i-bath', 'i-sun', 'i-wifi', 'i-snowflake', 'i-car',
  'i-clock', 'i-message', 'i-check', 'i-chevron', 'i-arrow-left', 'i-arrow-right', 'i-x',
  'i-expand', 'i-printer', 'i-map-pin', 'i-receipt', 'i-shield', 'i-utensils',
];

const SCOPED = [
  'index.html', 'book/index.html', 'guide/index.html', 'corporate-stays/index.html',
  'style.css', 'main.js', 'book.js', 'assets/icons.svg', 'assets/motion.js', 'assets/visualiser.js',
];

test('sprite sheet exposes the Wave 3A hairline symbols', () => {
  const svg = read('assets/icons.svg');
  for (const id of ICONS) {
    assert.match(svg, new RegExp('id="' + id + '"'), id);
  }
  assert.match(svg, /stroke-width="1.5"/);
});

test('style.css has zero var(--plum uses after the ink restyle', () => {
  const css = read('style.css');
  assert.equal(css.includes('var(--plum'), false);
  assert.match(css, /--ivory:#F6F1E8/);
  assert.match(css, /--white:#FFFDF8/);
  assert.match(css, /--ivory-2:#EFE8DC/);
  assert.match(css, /--ink:#1C1A22/);
  assert.match(css, /--gold:#B08D57/);
});

test('homepage keypad amenity keeps the words and drops the keypad icon', () => {
  const html = read('index.html');
  assert.match(html, /Self check-in with a keypad/);
  assert.match(html, /icons\.svg#i-clock/);
  assert.doesNotMatch(html, /M9 8h\.01M12 8h\.01M15 8h\.01/);
  assert.doesNotMatch(html, /<rect x="5" y="3" width="14" height="18"/);
});

test('Wave 3A public files stay free of banned claims', () => {
  const banned = [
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
  for (const f of SCOPED) {
    const t = read(f);
    for (const re of banned) assert.doesNotMatch(t, re, f + ' ' + re);
  }
});

test('visualiser quotes match pricing.js for every stay', () => {
  const stays = ['entire', 'three', 'two', 'master'];
  const checkIn = '2027-03-01';
  const checkOut = '2027-03-08';
  for (const stay of stays) {
    const from = V.priceFrom(P, stay);
    assert.equal(from.gbp, P.STAYS[stay].gbp);
    assert.equal(from.ngn, P.STAYS[stay].ngn);
    assert.equal(from.guests, P.STAYS[stay].guests);
    const a = V.quoteStay(P, stay, checkIn, checkOut, 2);
    const b = P.quote(stay, checkIn, checkOut, 2);
    assert.equal(a.ok, true);
    assert.equal(a.total, b.total);
    assert.equal(a.totalNgn, b.totalNgn);
    assert.equal(a.nights, b.nights);
    assert.equal(a.discount, b.discount);
    assert.equal(a.deposit, b.deposit);
    assert.equal(a.depositNgn, b.depositNgn);
  }
});

test('homepage and book page include the photo stay showcase and fee line', () => {
  for (const f of ['index.html', 'book/index.html']) {
    const html = read(f);
    assert.match(html, /data-visualiser/);
    assert.match(html, /data-showcase/);
    assert.match(html, /role="tablist"/);
    assert.match(html, /No listing-site guest service fee/);
    assert.match(html, /Reserve entire home/);
    assert.match(html, /\/book\/\?stay=entire-home/);
    assert.doesNotMatch(html, /Schematic of the house/);
    assert.doesNotMatch(html, /\blocked\b/i);
  }
});

test('motion.js stays small and honours reduced motion', () => {
  const js = read('assets/motion.js');
  assert.ok(js.length < 4096, 'motion.js is ' + js.length + ' bytes');
  assert.match(js, /prefers-reduced-motion/);
  assert.match(js, /scaleX/);
});
