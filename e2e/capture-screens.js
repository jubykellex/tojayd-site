/* Visual check, not a test: screenshots of the UI that this branch changed, at 375px (phone) and 1280px (desktop).
   Run:  node e2e/capture-screens.js [outDir]      (default /tmp/fbs/screenshots, outside the repo, never committed)
   Everything server-side is mocked; nothing real is contacted. */
const { chromium } = require('@playwright/test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const OUT = process.argv[2] || '/tmp/fbs/screenshots';
const PORT = 4199, BASE = 'http://127.0.0.1:' + PORT;
const SIZES = [['375', { width: 375, height: 812 }], ['1280', { width: 1280, height: 900 }]];

const INVITES = [
  { id: 5, token: 'T'.repeat(24), stay_option: 'entire', channel: 'airbnb', check_in: '2027-03-01', check_out: '2027-03-04', status: 'submitted', guest_name: 'Ada Guest', files: 1, overlap_flag: true, long: false },
  { id: 4, token: 'U'.repeat(24), stay_option: 'two', channel: 'direct', check_in: '2027-02-10', check_out: '2027-02-13', status: 'sent', guest_name: null, guest_name_hint: 'Test Guest', files: 0, overlap_flag: false, long: false },
];
const DETAIL = { invite: Object.assign({}, INVITES[0], { created_by: 'owner', signed_name: 'Ada Guest', signed_at: '2026-12-18T10:00:00Z', ids_deleted_at: null,
  details: { name: 'Ada Guest', ng: 'yes', adults: 1, children: 0, phone: '08000000000', email: 'ada@example.com', overlap_flag: true,
    overlap_note: 'These dates overlap a booking that is already paid or confirmed. The registration is saved, but no booking row was created. Check for a double booking.' } }), files: [] };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn(process.execPath, [path.join(__dirname, 'static-server.js')], { env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }), stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  try {
    for (const [label, viewport] of SIZES) {
      const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      await page.addInitScript(() => sessionStorage.setItem('tojayd_admin', 'test-password'));
      await page.route('**/api/admin/**', (route) => {
        const a = new URL(route.request().url()).searchParams.get('action');
        return route.fulfill({ json: a === 'get' ? DETAIL : { invites: INVITES } });
      });
      await page.goto(BASE + '/admin/'); await page.waitForSelector('[data-rows] tr[data-id]');
      await page.screenshot({ path: path.join(OUT, `admin-list-flagged-${label}.png`), fullPage: true });
      await page.locator('[data-rows] tr[data-id="5"]').click(); await page.waitForSelector('[data-detail] .flag-card');
      await page.screenshot({ path: path.join(OUT, `admin-detail-flagged-${label}.png`), fullPage: true });

      await page.route('**/api/availability/', (route) => route.fulfill({ json: { blocked: [], payOnline: true, holdMinutes: 30, testMode: true } }));
      await page.route('**/api/pay/', (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 503, json: { error: 'booking_unavailable', message: 'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.' } })
        : route.fallback());
      await page.goto(BASE + '/book/');
      await page.locator('label:has(input[name=stay][value=entire])').click();
      await page.locator('input[name=checkin]').fill('2027-03-01'); await page.locator('input[name=checkout]').fill('2027-03-03');
      await page.getByRole('button', { name: /^Book and pay/ }).click();
      const form = page.locator('[data-pf]');
      await form.locator('input[name=name]').fill('Test Guest'); await form.locator('input[name=email]').fill('test.guest@example.com');
      await form.locator('input[name=phone]').fill('+2340000000000'); await form.locator('input[name=agree]').check();
      await form.locator('[data-paybtn]').click(); await page.waitForSelector('[data-perr]:not([hidden])');
      await form.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(OUT, `book-unavailable-${label}.png`), fullPage: false });
      await ctx.close();
    }
    console.log('saved to ' + OUT);
  } finally { await browser.close(); server.kill(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
