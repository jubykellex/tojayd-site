'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const V = require('../assets/visualiser.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const PAGES = [
  'index.html',
  'book/index.html',
  'stays/entire-home/index.html',
  'stays/three-bedrooms/index.html',
  'stays/two-bedrooms/index.html',
  'stays/master-suite/index.html',
];

const PUBLIC_SCAN = PAGES.concat([
  'style.css',
  'assets/visualiser.js',
  'stays/page.js',
  'main.js',
]);

test('no schematic floor plan SVG remains in the public site', () => {
  for (const f of PUBLIC_SCAN) {
    const t = read(f);
    assert.doesNotMatch(t, /Schematic of the house/, f);
    assert.doesNotMatch(t, /viz-plan/, f);
    assert.doesNotMatch(t, /viz-schematic/, f);
    assert.doesNotMatch(t, /data-plan/, f);
    assert.doesNotMatch(t, /data-room=/, f);
    assert.doesNotMatch(t, /viewBox="0 0 640 360"/, f);
    assert.doesNotMatch(t, /not a floor plan and not to scale/, f);
  }
  const walk = dir => {
    for (const name of fs.readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git' || name === 'test' || name === 'tests' || name === 'e2e') continue;
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.(html|js|css)$/.test(name)) {
        const t = fs.readFileSync(p, 'utf8');
        assert.doesNotMatch(t, /Schematic of the house/, p);
        assert.doesNotMatch(t, /viewBox="0 0 640 360"/, p);
      }
    }
  };
  walk(ROOT);
});

test('showcase photographs are real house files already on disk', () => {
  const stays = ['entire', 'three', 'two', 'master'];
  for (const stay of stays) {
    const photos = V.photosFor(stay);
    assert.equal(photos.length, 4, stay);
    for (const photo of photos) {
      assert.doesNotMatch(photo.key, /^area-/, photo.key);
      for (const file of [
        photo.key + '-480.webp',
        photo.key + '-960.webp',
        photo.key + '-1600.webp',
        photo.key + '-960.jpg',
        photo.key + '-1600.jpg',
      ]) {
        const p = path.join(ROOT, 'img', file);
        assert.equal(fs.existsSync(p), true, p);
      }
    }
  }
});

test('every showcase page references existing photo files and the four stay tabs', () => {
  for (const f of PAGES) {
    const html = read(f);
    assert.match(html, /data-showcase/, f);
    assert.match(html, /data-cap-pill/, f);
    assert.match(html, /data-nights-pick="2"/, f);
    assert.match(html, /data-nights-pick="7"/, f);
    assert.match(html, /role="tablist"/, f);
    assert.match(html, /aria-selected="true"/, f);
    const refs = html.match(/\/img\/[a-z0-9-]+\.(?:jpg|webp)/g) || [];
    for (const ref of refs) {
      const p = path.join(ROOT, ref.slice(1));
      assert.equal(fs.existsSync(p), true, f + ' ' + ref);
    }
  }
  assert.match(read('stays/entire-home/index.html'), /data-stay="entire"[\s\S]*aria-selected="true"/);
  assert.match(read('stays/three-bedrooms/index.html'), /id="viz-tab-three"[^>]*aria-selected="true"/);
  assert.match(read('stays/two-bedrooms/index.html'), /id="viz-tab-two"[^>]*aria-selected="true"/);
  assert.match(read('stays/master-suite/index.html'), /id="viz-tab-master"[^>]*aria-selected="true"/);
});

test('showcase copy stays within published claims and icon rules', () => {
  const js = read('assets/visualiser.js');
  assert.match(js, /24\/7 solar power/);
  assert.match(js, /Secure private compound/);
  assert.match(js, /prefers-reduced-motion/);
  assert.doesNotMatch(js, /i-clock/);
  assert.doesNotMatch(js, /keypad/i);
  assert.doesNotMatch(js, /generator/i);
  assert.doesNotMatch(js, /inverter/i);
  for (const f of PAGES) {
    const html = read(f);
    assert.doesNotMatch(html, /icons\.svg#i-clock[\s\S]{0,80}viz/, f);
    assert.match(html, /icons\.svg#i-sun/, f);
    assert.match(html, /icons\.svg#i-shield/, f);
  }
});
