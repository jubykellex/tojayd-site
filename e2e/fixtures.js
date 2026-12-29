/* Shared fixtures. Every test gets a page where:
   - every /api/** request is caught: an unmocked one is recorded and answered 501, so a real API is never hit;
   - every request to Paystack hosts is caught the same way (a test may fulfil one specific mock URL on top);
   - the Vercel protection-bypass header (from VERCEL_AUTOMATION_BYPASS_SECRET, only when set) goes to the
     BASE_URL origin only, never to third parties. The secret is never written anywhere. */
const base = require('@playwright/test');

const PAYSTACK = /^https?:\/\/([^/]+\.)?paystack\.(co|com)(\/|$)/i;
const AVAIL_OK = { blocked: [], payOnline: true, holdMinutes: 30, testMode: true };

const test = base.test.extend({
  violations: async ({}, use) => { await use([]); },
  page: async ({ page, context, baseURL, violations }, use) => {
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    if (secret && baseURL) {
      const origin = new URL(baseURL).origin;
      await context.route(origin + '/**', (route) => {
        route.continue({ headers: { ...route.request().headers(), 'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true' } });
      });
    }
    // Registered first = lowest priority: later page.route calls in a test win.
    await page.route(/\/api\//, (route) => {
      const r = route.request();
      violations.push(`unmocked ${r.method()} ${new URL(r.url()).pathname}`);
      return route.fulfill({ status: 501, contentType: 'application/json', body: '{"error":"unmocked_in_e2e"}' });
    });
    await page.route((url) => PAYSTACK.test(url.href), (route) => {
      violations.push(`real Paystack request ${route.request().method()} ${new URL(route.request().url()).hostname}`);
      return route.abort();
    });
    // Pages load these on their own. Tests that care can still override them.
    await page.route(/\/api\/reviews\//, (route) => route.fulfill({ json: { reviews: [] } }));
    await page.route(/\/api\/portal-login\//, (route) => route.fulfill({ json: { ok: false } }));
    await use(page);
    base.expect(violations, 'requests that escaped the mocks').toEqual([]);
  },
});

/** Mock GET /api/availability/ (the calendar and the "Book and pay" button need it). */
async function mockAvailability(page, body = AVAIL_OK) {
  await page.route('**/api/availability/', (route) => route.fulfill({ json: body }));
}

/** Mock POST /api/pay/ and record every request body. Returns the list. */
async function mockPay(page, status, json) {
  const posts = [];
  await page.route('**/api/pay/', (route) => {
    const r = route.request();
    if (r.method() !== 'POST') return route.fallback();
    posts.push(JSON.parse(r.postData() || '{}'));
    return route.fulfill({ status, json });
  });
  return posts;
}

module.exports = { test, expect: base.expect, mockAvailability, mockPay, AVAIL_OK };
