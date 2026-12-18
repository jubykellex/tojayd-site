/* Payment-link page (/pay/?b=<token>) error handling, F4. Everything server-side is mocked:
   the fixtures in ./fixtures.js fail any test whose page reaches a real /api route or a Paystack host. */
const { test, expect, mockPay } = require('./fixtures');

const TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa';   // 28 chars, matches the page's token pattern; not a real link
const LINK_VIEW = { stay: 'Entire home', checkIn: '2027-03-01', checkOut: '2027-03-03', amountNgn: 350000, name: 'Test Guest', note: '', paid: false };

// The same wording as book.js, so a guest sees one message wherever they book.
const MESSAGES = {
  availability_unconfirmed: "We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp.",
  booking_unavailable: 'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.',
};

async function openLink(page) {
  await page.route('**/api/pay/?link=*', (route) => route.fulfill({ json: LINK_VIEW }));
  await page.goto('/pay/?b=' + TOKEN);
  const form = page.locator('form.pay-f');
  await expect(form).toBeVisible();
  await form.locator('input[name=name]').fill('Test Guest');
  await form.locator('input[name=email]').fill('test.guest@example.com');
  await form.locator('input[name=phone]').fill('+2340000000000');
  await form.locator('input[name=agree]').check();
  return form;
}

test.describe('payment link: 503 safety errors fall back to WhatsApp', () => {
  for (const code of Object.keys(MESSAGES)) {
    test(`${code}: shows the WhatsApp fallback, button usable again, no redirect`, async ({ page }) => {
      const form = await openLink(page);
      // The server also sends its own message; the page must show the book.js wording for the code, not the generic error.
      const posts = await mockPay(page, 503, { error: code, message: MESSAGES[code] });
      const payUrl = page.url();
      await form.locator('button[type=submit]').click();

      const err = form.locator('.err');
      await expect(err).toBeVisible();
      await expect(err).toHaveAttribute('role', 'alert');
      await expect(err).toHaveText(MESSAGES[code]);
      await expect(err).not.toContainText('Something went wrong');
      await expect(form.locator('button[type=submit]')).toBeEnabled();
      await expect(form.locator('button[type=submit]')).toContainText('Pay ₦350,000 securely');
      expect(page.url()).toBe(payUrl);
      expect(posts).toHaveLength(1);
    });
  }

  test('an unknown error still shows the generic message', async ({ page }) => {
    const form = await openLink(page);
    await mockPay(page, 500, { error: 'something_else' });
    await form.locator('button[type=submit]').click();
    await expect(form.locator('.err')).toHaveText('Something went wrong. Please try again.');
    await expect(form.locator('button[type=submit]')).toBeEnabled();
  });
});
