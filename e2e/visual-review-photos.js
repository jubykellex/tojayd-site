/**
 * Visual capture script for review photos PR.
 * Run with: node e2e/visual-review-photos.js
 * Saves screenshots to /opt/cursor/artifacts/
 */
'use strict';
const { chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4199;
const ARTIFACTS = '/opt/cursor/artifacts';
if (!fs.existsSync(ARTIFACTS)) fs.mkdirSync(ARTIFACTS, { recursive: true });

/* ---- Fake JPEG for mock photos (1×1 pixel JPEG base64) ---- */
const TINY_JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVIP/2Q==';

/* ---- A richer fake review list with photos and stay tags ---- */
const MOCK_REVIEWS = [
  {
    name: 'Ngozi',
    rating: 4.5,
    text: 'Homely. Beautiful\u2026 You are a great host.',
    stay: 'Family stay',
    stayMonth: 'December 2026',
    source: 'Via WhatsApp',
    scoreLabel: '9/10',
    stayOption: null,
    verifiedStay: false,
    photos: [],
  },
  {
    name: 'Fatima',
    rating: 5,
    text: 'The house was absolutely spotless and well-stocked. Loved every moment of our stay.',
    stayMonth: 'November 2026',
    source: 'Website',
    stayOption: 'entire',
    verifiedStay: true,
    photos: [
      { id: 1, url: '/api/reviews/?photo=1', width: 800, height: 600, mime: 'image/jpeg' },
      { id: 2, url: '/api/reviews/?photo=2', width: 800, height: 600, mime: 'image/jpeg' },
    ],
  },
  {
    name: 'Chidi',
    rating: 5,
    text: 'Very calm and peaceful. The solar power meant no interruptions at all during our trip.',
    stayMonth: 'October 2026',
    source: 'Website',
    stayOption: 'two',
    verifiedStay: false,
    photos: [
      { id: 3, url: '/api/reviews/?photo=3', width: 800, height: 600, mime: 'image/jpeg' },
    ],
  },
];

/* ---- Minimal static + mock API server ---- */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  /* Mock /api/reviews/ */
  if (url.pathname === '/api/reviews/') {
    const photoId = parseInt(url.searchParams.get('photo') || '', 10);
    if (photoId) {
      const buf = Buffer.from(TINY_JPEG_B64, 'base64');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public,max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.end(buf);
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ reviews: MOCK_REVIEWS }));
  }
  /* Static files */
  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT) || /(^|[\\/])(\.git|node_modules|api|test)([\\/]|$)/.test(path.relative(ROOT, file))) {
    res.writeHead(404); return res.end('Not found');
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});

async function capture() {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  console.log('Server on http://127.0.0.1:' + PORT);

  const browser = await chromium.launch({ headless: true });
  const errors = [];

  const desktopVP = { width: 1440, height: 900 };
  const mobileVP = { width: 375, height: 812 };

  async function shot(label, url, fn) {
    for (const [vpLabel, vp] of [['desktop', desktopVP], ['mobile', mobileVP]]) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      try {
        await page.goto(url, { waitUntil: 'networkidle' });
        if (fn) await fn(page, vpLabel);
        const file = path.join(ARTIFACTS, `review-photos-${label}-${vpLabel}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`  Saved: ${file}`);
      } catch (e) {
        console.error(`  Error on ${label} ${vpLabel}:`, e.message);
        errors.push(`${label}-${vpLabel}: ${e.message}`);
      } finally {
        await ctx.close();
      }
    }
  }

  /* 1. /review/ form – photo upload, stay-size, private improve label */
  await shot('review-form', `http://127.0.0.1:${PORT}/review/`, async (page) => {
    /* Scroll to the photo section */
    await page.waitForSelector('[data-photo-drop]', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => {
      const el = document.querySelector('[data-photo-drop]');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
  });

  /* 2. /review/ 4-5★ thank-you screen: simulate a completed 5-star review */
  {
    for (const [vpLabel, vp] of [['desktop', desktopVP], ['mobile', mobileVP]]) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      try {
        await page.goto(`http://127.0.0.1:${PORT}/review/`, { waitUntil: 'networkidle' });
        /* Choose 5 stars */
        await page.click('[data-star="5"]');
        /* Fill text */
        await page.fill('[name="text"]', 'The house was absolutely stunning and very clean throughout.');
        /* Fill name */
        await page.fill('[name="name"]', 'Fatima');
        /* Fill month */
        const isoMonth = new Date().toISOString().slice(0, 7);
        await page.fill('[name="stay_month"]', isoMonth);
        /* Check consent */
        await page.check('[name="consent"]');
        /* Intercept the fetch to fake a 5★ response */
        await page.route('/api/reviews/', async route => {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, thankYou: 'google' }) });
        });
        await page.click('[type="submit"]');
        await page.waitForSelector('[data-thanks-google]', { state: 'visible', timeout: 5000 }).catch(() => {});
        const file = path.join(ARTIFACTS, `review-photos-thankyou-${vpLabel}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`  Saved: ${file}`);
      } catch (e) {
        console.error(`  Error on thankyou ${vpLabel}:`, e.message);
        errors.push(`thankyou-${vpLabel}: ${e.message}`);
      } finally {
        await ctx.close();
      }
    }
  }

  /* 3. Homepage review cards with photos + stay tags */
  await shot('homepage-reviews', `http://127.0.0.1:${PORT}/`, async (page) => {
    await page.waitForFunction(() => {
      const revs = document.querySelector('[data-revs]');
      return revs && revs.children.length > 0;
    }, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => {
      const sec = document.querySelector('[data-reviews]');
      if (sec) sec.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(500);
  });

  await browser.close();
  server.close();
  if (errors.length) {
    console.error('\nVisual check errors:', errors);
    process.exit(1);
  } else {
    console.log('\nAll visual checks completed successfully.');
  }
}

capture().catch(e => { console.error(e); process.exit(1); });
