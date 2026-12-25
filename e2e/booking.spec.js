/* Booking safety, end to end, on a phone viewport. Everything server-side is mocked:
   the fixtures in ./fixtures.js fail any test whose page reaches a real /api route or a Paystack host. */
const { test, expect, mockAvailability, mockPay } = require('./fixtures');
const P = require('../pricing.js');

const naira = (n) => '₦' + n.toLocaleString('en-GB');
// Mon 1 Mar 2027 is outside the 15 Dec to 5 Jan peak season, so weekday nights are the plain list price.
const IN = '2027-03-01';
const OUT_2 = '2027-03-03';
const OUT_7 = '2027-03-08';

async function choose(page, { stay = 'entire', checkIn = IN, checkOut = OUT_2, guests } = {}) {
  await page.goto('/book/');
  await page.locator(`[data-visualiser] [role="tab"][data-stay="${stay}"]`).click();
  await page.locator('input[name=checkin]').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, checkIn);
  await page.locator('input[name=checkout]').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, checkOut);
  if (guests) await page.locator('select[name=guests]').selectOption(String(guests));
}

async function openDetailsForm(page) {
  await page.getByRole('button', { name: /^Book and pay/ }).click();
  const form = page.locator('[data-pf]');
  await expect(form).toBeVisible();
  await form.locator('input[name=name]').fill('Test Guest');
  await form.locator('input[name=email]').fill('test.guest@example.com');
  await form.locator('input[name=phone]').fill('+2340000000000');
  await form.locator('input[name=agree]').check();
  return form;
}

test.describe('quote', () => {
  test('entire home, 2 weekday nights shows 2 nights and ₦350,000', async ({ page }) => {
    await mockAvailability(page);
    await choose(page);
    const quote = page.locator('[data-quote]');
    await expect(quote).toContainText('2 nights');
    await expect(quote.locator('tr.tot')).toContainText('₦350,000');
    // Same figure pricing.js produces, so the page and the server rule cannot drift apart unnoticed.
    expect(P.quote('entire', IN, OUT_2, 2).totalNgn).toBe(350000);
  });

  test('7 nights gets the weekly 10% discount, same total as pricing.js', async ({ page }) => {
    await mockAvailability(page);
    await choose(page, { stay: 'two', checkOut: OUT_7 });
    const expected = P.quote('two', IN, OUT_7, 2);
    expect(expected.discountPct).toBe(0.1);
    const quote = page.locator('[data-quote]');
    await expect(quote).toContainText('7 nights');
    await expect(quote.locator('tr.disc')).toContainText('Weekly');
    await expect(quote.locator('tr.tot')).toContainText(naira(expected.totalNgn));
  });
});

test.describe('checkout safety', () => {
  // The server returns the SAME 503 availability_unconfirmed for "an iCal feed is down" and for
  // "an iCal feed is stale", so one browser test covers both cases.
  for (const cause of ['feed down', 'feed stale']) {
    test(`fails closed when availability is unconfirmed (${cause})`, async ({ page }) => {
      await mockAvailability(page);
      const posts = await mockPay(page, 503, {
        error: 'availability_unconfirmed',
        message: "We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp.",
      });
      await choose(page);
      const form = await openDetailsForm(page);
      const payUrl = page.url();
      await form.locator('[data-paybtn]').click();

      await expect(form.locator('[data-perr]')).toBeVisible();
      await expect(form.locator('[data-perr]')).toContainText("We can't confirm availability");
      await expect(form.locator('[data-paybtn]')).toBeEnabled();
      expect(page.url()).toBe(payUrl);
      expect(posts).toHaveLength(1);
    });
  }

  test('booking unavailable (safety guard): clear message, no redirect, button usable again', async ({ page }) => {
    await mockAvailability(page);
    const posts = await mockPay(page, 503, { error: 'booking_unavailable', message: 'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.' });
    await choose(page);
    const form = await openDetailsForm(page);
    const payUrl = page.url();
    await form.locator('[data-paybtn]').click();

    await expect(form.locator('[data-perr]')).toContainText('Online booking is briefly unavailable');
    await expect(form.locator('[data-perr]')).toContainText('No payment has been taken');
    await expect(form.locator('[data-paybtn]')).toBeEnabled();
    expect(page.url()).toBe(payUrl);
    expect(posts).toHaveLength(1);
  });

  test('below the nightly floor: refused online, no redirect, displayed price unchanged', async ({ page }) => {
    await mockAvailability(page);
    const posts = await mockPay(page, 409, { error: 'below_floor' });
    await choose(page);
    const quote = page.locator('[data-quote]');
    await expect(quote.locator('tr.tot')).toContainText('₦350,000');
    const before = await quote.innerText();
    const form = await openDetailsForm(page);
    const payUrl = page.url();
    await form.locator('[data-paybtn]').click();

    await expect(form.locator('[data-perr]')).toContainText('We cannot take this booking online at that price');
    await expect(form.locator('[data-paybtn]')).toBeEnabled();
    expect(page.url()).toBe(payUrl);
    expect(await quote.innerText()).toBe(before);
    expect(posts).toHaveLength(1);
  });

  test('success: sends no amount and navigates to the (mocked) Paystack page', async ({ page }) => {
    await mockAvailability(page);
    const posts = await mockPay(page, 200, { url: 'https://checkout.paystack.com/e2e-mock', ref: 'TJW-000000000000', holdMinutes: 30 });
    // A more specific route than the fixture's Paystack guard, so only this one mock URL is allowed through.
    await page.route('https://checkout.paystack.com/e2e-mock', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Paystack stub</title><h1>Paystack stub</h1>' }));
    await choose(page, { guests: 2 });
    const form = await openDetailsForm(page);
    await form.locator('[data-paybtn]').click();

    await page.waitForURL('https://checkout.paystack.com/e2e-mock');
    await expect(page.getByRole('heading', { name: 'Paystack stub' })).toBeVisible();
    expect(posts).toHaveLength(1);
    const body = posts[0];
    expect(Object.keys(body).sort()).toEqual(['agree', 'checkIn', 'checkOut', 'email', 'guests', 'name', 'phone', 'stay']);
    expect(body).toMatchObject({ stay: 'entire', checkIn: IN, checkOut: OUT_2, guests: 2, agree: true });
    for (const k of Object.keys(body)) expect(k.toLowerCase()).not.toMatch(/amount|price|total/);
  });
});

test.describe('confirmed page', () => {
  test('refund_due says the booking is not confirmed', async ({ page }) => {
    await page.route(/\/api\/pay\/\?ref=/, (route) =>
      route.fulfill({ json: { paid: false, refundDue: true, state: 'refund_due' } }));
    await page.goto('/book/confirmed/?reference=TJW-ABCDEF012345');
    await expect(page.locator('[data-card]')).toContainText('not confirmed');
    await expect(page.locator('[data-h]')).toContainText('not confirmed');
  });
});
