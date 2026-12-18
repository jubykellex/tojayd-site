// Website changes from the Instagram reels: multi-step enquiry form, privacy draft, C1 to C3.
const { test, expect } = require('@playwright/test');

const AVAIL = { blocked: [], payOnline: false, holdMinutes: 30, testMode: false };
async function mockApi(page) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(AVAIL) }));
}
async function stubOpen(page) {
  await page.addInitScript(() => { window.__opened = []; window.open = (u, t, f) => { window.__opened.push(u); return null; }; });
}
const DATES = '/book/?stay=entire&checkin=2027-03-09&checkout=2027-03-12&guests=4';
const SMALL = { width: 375, height: 812 };

test.describe('multi-step enquiry form on /book/', () => {
  test.use({ viewport: SMALL });
  test.beforeEach(async ({ page }) => { await mockApi(page); await stubOpen(page); await page.goto(DATES); await page.locator('summary', { hasText: 'Prefer a form?' }).click(); });

  test('shows Step 1 of 3 with only the name question', async ({ page }) => {
    await expect(page.locator('[data-nf-step]')).toHaveText(/Step 1 of 3/);
    await expect(page.locator('#nf input[name=name]')).toBeVisible();
    await expect(page.locator('#nf textarea[name=message]')).toBeHidden();
    await expect(page.locator('#nf input[name=phone]')).toBeHidden();
    await expect(page.locator('#nf input[name=name]')).toHaveAttribute('autocomplete', 'name');
  });

  test('cannot advance with an empty name; shows an inline error and focuses the field', async ({ page }) => {
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('[data-nf-step]')).toHaveText(/Step 1 of 3/);
    await expect(page.locator('#nf [data-nf-err]:visible')).toContainText(/name/i);
    await expect(page.locator('#nf input[name=name]')).toBeFocused();
    await expect(page.locator('#nf input[name=name]')).toHaveAttribute('aria-invalid', 'true');
  });

  test('Enter advances to the next step instead of submitting', async ({ page }) => {
    await page.fill('#nf input[name=name]', 'Ada Obi');
    await page.press('#nf input[name=name]', 'Enter');
    await expect(page.locator('[data-nf-step]')).toHaveText(/Step 2 of 3/);
    expect(await page.evaluate(() => window.__opened.length)).toBe(0);
  });

  test('Back keeps what was typed', async ({ page }) => {
    await page.fill('#nf input[name=name]', 'Ada Obi');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await page.fill('#nf textarea[name=message]', 'Late arrival');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('[data-nf-step]')).toHaveText(/Step 3 of 3/);
    await page.locator('#nf').getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('#nf textarea[name=message]')).toHaveValue('Late arrival');
    await page.locator('#nf').getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('#nf input[name=name]')).toHaveValue('Ada Obi');
    await expect(page.locator('#nf').getByRole('button', { name: 'Back' })).toBeHidden();
  });

  test('name error and aria-invalid clear as soon as a valid name is typed', async ({ page }) => {
    const name = page.locator('#nf input[name=name]');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#nf [data-nf-err]:visible')).toContainText(/name/i);
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.pressSequentially('Ada Obi');
    await expect(page.locator('#nf [data-nf-err]:visible')).toHaveCount(0);
    await expect(name).not.toHaveAttribute('aria-invalid', /.*/);
    await expect(name).not.toHaveAttribute('aria-describedby', /.*/);
  });

  test('phone and email errors clear as soon as the value is valid', async ({ page }) => {
    await page.fill('#nf input[name=name]', 'Ada Obi');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    const phone = page.locator('#nf input[name=phone]'), email = page.locator('#nf input[name=email]');
    const send = page.locator('#nf').getByRole('button', { name: 'Send on WhatsApp' });
    await send.click();
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    await phone.pressSequentially('0803 000 0000');
    await expect(page.locator('#nf [data-nf-err]:visible')).toHaveCount(0);
    await expect(phone).not.toHaveAttribute('aria-invalid', /.*/);
    await email.fill('not-an-email');
    await send.click();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await email.fill('ada@example.com');
    await expect(page.locator('#nf [data-nf-err]:visible')).toHaveCount(0);
    await expect(email).not.toHaveAttribute('aria-invalid', /.*/);
    // clearing an optional email never raises an error by itself
    await email.fill('');
    await expect(page.locator('#nf [data-nf-err]:visible')).toHaveCount(0);
  });

  test('last step: phone is required, email is optional and must be valid when given', async ({ page }) => {
    await page.fill('#nf input[name=name]', 'Ada Obi');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    const phone = page.locator('#nf input[name=phone]'), email = page.locator('#nf input[name=email]');
    await expect(phone).toHaveAttribute('type', 'tel');
    await expect(phone).toHaveAttribute('autocomplete', 'tel');
    await expect(phone).toHaveAttribute('inputmode', 'tel');
    await expect(email).toHaveAttribute('autocomplete', 'email');
    await expect(page.locator('#nf label:has(input[name=email])')).toContainText('(optional)');
    const send = page.locator('#nf').getByRole('button', { name: 'Send on WhatsApp' });
    await send.click();
    await expect(page.locator('#nf [data-nf-err]:visible')).toContainText(/number/i);
    await expect(phone).toBeFocused();
    expect(await page.evaluate(() => window.__opened.length)).toBe(0);
    await phone.fill('+234 803 000 0000');
    await email.fill('not-an-email');
    await send.click();
    await expect(page.locator('#nf [data-nf-err]:visible')).toContainText(/email/i);
    await expect(email).toBeFocused();
    expect(await page.evaluate(() => window.__opened.length)).toBe(0);
  });

  test('send opens WhatsApp with name, phone, email and the dates; the email line is left out when blank', async ({ page }) => {
    await page.fill('#nf input[name=name]', 'Ada Obi');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await page.fill('#nf textarea[name=message]', 'Late arrival');
    await page.locator('#nf').getByRole('button', { name: 'Next' }).click();
    await page.fill('#nf input[name=phone]', '+234 803 000 0000');
    await page.locator('#nf').getByRole('button', { name: 'Send on WhatsApp' }).click();
    let u = await page.evaluate(() => window.__opened[0]);
    expect(u).toMatch(/^https:\/\/wa\.me\/2347070069822\?text=/);
    let t = decodeURIComponent(u.split('?text=')[1]);
    expect(t).toContain('Name: Ada Obi');
    expect(t).toContain('Phone: +234 803 000 0000');
    expect(t).toContain('Check-in: 2027-03-09');
    expect(t).toContain('Check-out: 2027-03-12');
    expect(t).toContain('Guests: 4');
    expect(t).toContain('Note: Late arrival');
    expect(t).not.toMatch(/Email:/);
    await page.fill('#nf input[name=email]', 'ada@example.com');
    await page.locator('#nf').getByRole('button', { name: 'Send on WhatsApp' }).click();
    u = await page.evaluate(() => window.__opened[1]);
    t = decodeURIComponent(u.split('?text=')[1]);
    expect(t).toContain('Email: ada@example.com');
  });

  test('buttons are at least 44px tall', async ({ page }) => {
    for (const n of ['Next']) { const b = await page.locator('#nf').getByRole('button', { name: n }).boundingBox(); expect(b.height).toBeGreaterThanOrEqual(44); }
  });
});

test.describe('enquiry form without JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: SMALL });
  test('every field is visible', async ({ page }) => {
    await page.goto('/book/');
    await page.locator('summary', { hasText: 'Prefer a form?' }).click();
    for (const n of ['name', 'email', 'phone']) await expect(page.locator(`#nf [name=${n}]`)).toBeVisible();
    await expect(page.locator('#nf textarea[name=message]')).toBeVisible();
    await expect(page.locator('[data-nf-step]')).toBeHidden();
  });
});

test.describe('privacy draft', () => {
  for (const vp of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    test(`floating WhatsApp button never covers the privacy text at ${vp.width}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await mockApi(page);
      await page.goto('/privacy/');
      await expect(page.locator('.wa-float')).toBeHidden();
      await expect(page.locator('header a[href*="wa.me"]').first()).toBeAttached();
    });
  }

  test('page is noindex, shows the draft notice, the ID sentence and the unresolved placeholders', async ({ page }) => {
    await page.goto('/privacy/');
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex,nofollow');
    await expect(page.locator('main')).toContainText('Draft, awaiting approval. This privacy notice is not yet approved and will not be published until it is.');
    await expect(page.locator('main')).toContainText('a photo of your passport or ID');
    await expect(page.locator('main')).toContainText('We delete copies of ID 30 days after check-out, unless they are needed for a damage or deposit claim, in which case we delete them once it is settled.');
    await expect(page.locator('.unresolved')).toHaveCount(3);
    await expect(page.locator('.unresolved').nth(0)).toHaveText('[For J to confirm: how long booking records are kept.]');
    await expect(page.locator('.unresolved').nth(1)).toHaveText('[For J to confirm the wording about rights under Nigerian data protection law.]');
    await expect(page.locator('main')).toContainText('Last updated: [date of publication]');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('a[href*="privacy"]')).toHaveCount(0);
  });
  // Until J approves the text, nothing on the live site may lead to the draft.
  for (const u of ['/', '/book/', '/corporate-stays/', '/guest-details/', '/stays/entire-home/', '/faq/', '/policies/', '/privacy/']) {
    test(`no link to the privacy draft on ${u}`, async ({ page }) => {
      await mockApi(page); await page.goto(u);
      await expect(page.locator('a[href*="privacy"]')).toHaveCount(0);
      await expect(page.locator('footer li:empty')).toHaveCount(0);
    });
  }
  test('no link on the enquiry form, guest details or the booking details form', async ({ page }) => {
    await mockApi(page); await page.goto('/book/');
    await page.locator('summary', { hasText: 'Prefer a form?' }).click();
    await expect(page.locator('#nf a[href*="privacy"]')).toHaveCount(0);
    await expect(page.locator('#nf')).not.toContainText('How we use your details');
    await page.goto('/guest-details/');
    await expect(page.locator('main a[href*="privacy"]')).toHaveCount(0);
    await expect(page.locator('main')).toContainText('Signing here is as binding as signing on paper.');
  });
  test('no link on the booking details form when online payment is on', async ({ page }) => {
    await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...AVAIL, payOnline: true }) }));
    await page.goto(DATES);
    await page.getByRole('button', { name: /Book and pay/ }).click();
    await expect(page.locator('.pay-f')).toBeVisible();
    await expect(page.locator('.pay-f a[href*="privacy"]')).toHaveCount(0);
  });
});

test.describe('home sticky bar quotes the lowest rate', () => {
  test.use({ viewport: SMALL });
  test('says From £35 a night, like the hero', async ({ page }) => {
    await mockApi(page); await page.goto('/');
    await expect(page.locator('.mbar .t')).toHaveText(/From\s*£35 a night/);
  });
});

// Sticky bar vs the enquiry form: the focused field and the Next button must sit fully above the bar,
// also on a short viewport (the keyboard-open stand-in) and a standard small phone.
for (const vp of [{ width: 375, height: 560 }, { width: 375, height: 667 }]) {
  test.describe(`enquiry form clear of the sticky bar at ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp });
    test.beforeEach(async ({ page }) => {
      await mockApi(page); await page.goto(DATES);
      await page.locator('summary', { hasText: 'Prefer a form?' }).click();
      await page.waitForTimeout(300);
    });
    async function clearOfBar(page) {
      const bar = await page.evaluate(() => { const r = document.querySelector('.mbar').getBoundingClientRect(); return { top: r.top, vh: innerHeight }; });
      const f = await page.locator('#nf input[name=name]').boundingBox();
      const n = await page.locator('#nf [data-nf-next]').boundingBox();
      const limit = bar.top < bar.vh ? bar.top : bar.vh; // bar tucked away => viewport edge
      expect(f.y + f.height, 'name field bottom above the bar').toBeLessThanOrEqual(limit);
      expect(f.y, 'name field top inside the viewport').toBeGreaterThanOrEqual(0);
      expect(n.y + n.height, 'Next button bottom above the bar').toBeLessThanOrEqual(limit);
    }
    test('focused name field and the Next button are fully above the bar', async ({ page }) => {
      await page.locator('#nf input[name=name]').focus();
      await page.waitForTimeout(600);
      await clearOfBar(page);
    });
    test('after tapping into the field by touch the layout is the same', async ({ page }) => {
      await page.locator('#nf input[name=name]').click();
      await page.waitForTimeout(600);
      await clearOfBar(page);
    });
  });
}

for (const [label, url, bar] of [['home', '/', '.mbar'], ['/book/', '/book/', '.mbar'], ['corporate', '/corporate-stays/', '.mbar']]) {
  test.describe(`C1 mobile access on ${label}`, () => {
    test.use({ viewport: SMALL });
    test.beforeEach(async ({ page }) => { await mockApi(page); await page.goto(url); await page.waitForTimeout(300); });

    test('header WhatsApp link is visible, fits at 375px and does not overflow', async ({ page }) => {
      const wa = page.locator('.hdr .hdr-wa');
      await expect(wa).toBeVisible();
      await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/2347070069822/);
      const [w, cta, menu, logo] = await Promise.all(['.hdr .hdr-wa', '.hdr .cta', '.hdr .menu', '.hdr .logo'].map((s) => page.locator(s).boundingBox()));
      expect(w.width).toBeGreaterThanOrEqual(44); expect(w.height).toBeGreaterThanOrEqual(44);
      expect(logo.x + logo.width).toBeLessThanOrEqual(w.x); expect(w.x + w.width).toBeLessThanOrEqual(cta.x + 0.5); expect(cta.x + cta.width).toBeLessThanOrEqual(menu.x + 0.5);
      expect(menu.x + menu.width).toBeLessThanOrEqual(375);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });

    test('sticky bar shows a WhatsApp action and does not collide with the floating button', async ({ page }) => {
      await page.evaluate(() => window.scrollTo(0, 1400)); await page.waitForTimeout(500);
      const b = page.locator(bar).first();
      await expect(b).toBeVisible();
      const r = await b.boundingBox();
      expect(r.y + r.height).toBeGreaterThan(800);
      await expect(b.locator('a[href^="https://wa.me/2347070069822"]')).toBeVisible();
      await expect(b.locator('.btn').first()).toBeVisible();
      const fl = page.locator('.wa-float');
      if (await fl.isVisible()) { const f = await fl.boundingBox(); expect(f.y + f.height <= r.y || f.y >= r.y + r.height).toBe(true); }
    });
  });
}

test.describe('C1 home: nothing is covered by the floating WhatsApp button at 375px', () => {
  test.use({ viewport: SMALL });
  test('check-out field, See prices and the bar actions stay clear of it', async ({ page }) => {
    await mockApi(page); await page.goto('/'); await page.waitForTimeout(1300);
    const clear = async () => {
      const fl = page.locator('.wa-float'); if (!(await fl.isVisible())) return true;
      const f = await fl.boundingBox();
      for (const s of ['.qbar input[name=checkout]', '.qbar input[name=checkin]', '.qbar button[type=submit]', '.qbar select[name=guests]']) {
        const b = await page.locator(s).boundingBox(); if (!b) continue;
        const hit = f.x < b.x + b.width && f.x + f.width > b.x && f.y < b.y + b.height && f.y + f.height > b.y;
        if (hit) return false;
      }
      return true;
    };
    for (const y of [0, 200, 350, 500, 700]) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(350); expect(await clear(), 'scrollY ' + y).toBe(true); }
  });
});

test.describe('C1 desktop header', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('WhatsApp link with text sits next to Book', async ({ page }) => {
    await mockApi(page); await page.goto('/book/');
    await expect(page.locator('.hdr .hdr-wa')).toBeVisible();
    await expect(page.locator('.hdr .hdr-wa')).toContainText('WhatsApp');
  });
});

test.describe('C2 platform wording', () => {
  test.beforeEach(async ({ page }) => { await mockApi(page); });
  test('stay page and /book/ say "Also listed on Airbnb · Booking.com", with no Prefer a platform or Vrbo', async ({ page }) => {
    for (const u of ['/stays/entire-home/', '/book/']) {
      await page.goto(u);
      await expect(page.locator('[data-also]')).toBeVisible();
      await expect(page.locator('[data-also]')).toHaveText('Also listed on Airbnb · Booking.com');
      await expect(page.locator('[data-also] .btn')).toHaveCount(0);
      const body = await page.locator('body').innerText();
      expect(body).not.toContain('Prefer a platform');
      expect(body).not.toMatch(/vrbo/i);
    }
  });
  test('a stay with no platform listing (master suite) shows no platform line', async ({ page }) => {
    await page.goto('/stays/master-suite/');
    await expect(page.locator('[data-also]')).toBeHidden();
  });
  test('/book/ shows payment reassurance beside the actions', async ({ page }) => {
    await page.goto('/book/');
    const box = page.locator('.bw');
    await expect(box).toContainText('Pay through the Tojayd Paystack link or business account only');
    await expect(box).toContainText('Guests pay the Tojayd business account directly.');
  });
});

test.describe('C3 home headline', () => {
  test('H1 says what and where, and the hero stays visible at 1280x800', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page); await page.goto('/'); await page.waitForTimeout(1500);
    await expect(page.locator('h1')).toHaveText('4-bedroom shortlet in Sangotedo, Lagos');
    const h = await page.locator('h1').boundingBox(), p = await page.locator('.hero6-in p').boundingBox(), q = await page.locator('.qbar button').boundingBox();
    expect(h.y).toBeGreaterThanOrEqual(80);
    expect(p.y + p.height).toBeLessThanOrEqual(800); expect(q.y + q.height).toBeLessThanOrEqual(800);
  });
  test('wraps inside 375px', async ({ page }) => {
    await page.setViewportSize(SMALL); await mockApi(page); await page.goto('/'); await page.waitForTimeout(1500);
    const h = await page.locator('h1').boundingBox();
    expect(h.x).toBeGreaterThanOrEqual(0); expect(h.x + h.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

test('home trust line is unchanged', async ({ page }) => {
  await mockApi(page); await page.goto('/');
  const li = page.locator('.trust li', { hasText: 'Every guest registered' });
  await expect(li).toHaveText(/Every guest registered\s*ID checked before the address and door code are sent/);
});
