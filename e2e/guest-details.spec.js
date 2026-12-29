/* Guest registration, end to end, on a phone and a desktop viewport.
   Every /api call is mocked: nothing here writes a real registration. */
const { test, expect } = require('./fixtures');
const fs = require('node:fs');
const path = require('node:path');

const TOKEN = 'A'.repeat(24);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABNAAEBAAAAAAAAAAAAAAAAAAAABgEBAQEAAAAAAAAAAAAAAAAAAAYHEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAQABAAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AiwEo38AAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/9k=', 'base64');
const ARTIFACTS = '/opt/cursor/artifacts';

const AGREEMENT = {
  owner: 'Oluwafunke Aderinde, trading as Tojayd Stays',
  housePoints: [],
  agreement: [{ t: 'p', text: 'Long-stay agreement for the test.' }],
};

function shot(page, name) {
  if (!fs.existsSync(ARTIFACTS)) return Promise.resolve();
  const width = page.viewportSize() && page.viewportSize().width;
  if (width && width !== 390) return Promise.resolve();
  return page.screenshot({ path: path.join(ARTIFACTS, name), fullPage: true });
}

async function mockGuestApi(page, opts = {}) {
  const state = { files: [], started: 0, submitted: null };
  await page.route('**/api/document/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF }));
  await page.route('**/api/guest/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (opts.offline) return route.abort();
    if (req.method() === 'GET' && url.searchParams.get('agreement') != null) {
      return route.fulfill({ json: AGREEMENT });
    }
    if (req.method() === 'GET') {
      if (opts.expired) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      return route.fulfill({ json: { status: 'sent', stay: 'entire', stayLabel: 'Entire home (4 bedrooms)', channel: 'agent', checkIn: '2026-12-29', checkOut: '2027-01-01', nights: 3, long: false, files: state.files } });
    }
    const body = req.postDataJSON() || {};
    if (opts.hangSubmit && body.action === 'submit') {
      await new Promise((r) => setTimeout(r, 25000));
      return route.fulfill({ json: { ok: true, ref: 'TJ-9', document: '/api/document/?b=' + TOKEN } });
    }
    if (opts.networkSubmit && body.action === 'submit') return route.abort();
    if (opts.submitStatus && body.action === 'submit') {
      return route.fulfill({ status: opts.submitStatus, json: { error: opts.submitError || 'server_error' } });
    }
    if (body.action === 'start') {
      state.started += 1;
      return route.fulfill({ json: { token: TOKEN } });
    }
    if (body.action === 'upload') {
      const file = { id: state.files.length + 1, kind: body.kind, filename: body.name || 'photo.jpg', size: 1200 };
      state.files.push(file);
      return route.fulfill({ json: { file } });
    }
    if (body.action === 'remove') {
      state.files = state.files.filter((f) => f.id !== body.id);
      return route.fulfill({ json: { ok: true } });
    }
    if (body.action === 'submit') {
      state.submitted = body;
      return route.fulfill({ json: { ok: true, ref: 'TJ-42', document: '/api/document/?b=' + TOKEN } });
    }
    return route.fulfill({ status: 400, json: { error: 'bad_action' } });
  });
  return state;
}

async function drawSignature(page) {
  const pad = page.locator('[data-sig]');
  await expect(pad).toBeVisible();
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  await page.mouse.move(box.x + 24, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 90, { steps: 8 });
  await page.mouse.up();
}

async function next(page) {
  await page.locator('[data-step-next]').click();
}

async function fillStay(page, { stay = 'Entire home', via = 'Through an agent', agent = 'TestAgent', arrive = '2026-12-29', depart = '2027-01-01' } = {}) {
  await page.locator('select[name=stay]').selectOption(stay);
  await page.locator('select[name=via]').selectOption(via);
  if (via === 'Through an agent') await page.locator('input[name=agent]').fill(agent);
  await page.locator('input[name=arrive]').fill(arrive);
  await page.locator('input[name=depart]').fill(depart);
  await next(page);
}

async function fillAbout(page, { name = 'Ada Testguest', ng = 'yes', nationality = '' } = {}) {
  await page.locator('input[name=name]').fill(name);
  await page.locator(`input[name=ng][value="${ng}"]`).check();
  if (ng === 'no') await page.locator('input[name=nationality]').fill(nationality || 'Ghanaian');
  await page.locator('input[name=dob]').fill('1990-01-15');
  await page.locator('input[name=phone]').fill('+2348000000000');
  await page.locator('input[name=email]').fill('ada.testguest@example.com');
  await page.locator('textarea[name=address]').fill('1 Fake Street, Lagos');
  await next(page);
}

async function fillWho(page, { adults = 1, children = 0, others = '' } = {}) {
  await page.locator('input[name=adults]').fill(String(adults));
  await page.locator('input[name=children]').fill(String(children));
  if (adults + children > 1) await page.locator('textarea[name=others]').fill(others || Array.from({ length: adults + children - 1 }, (_, i) => 'Guest ' + (i + 2)).join('\n'));
  await page.locator('input[name=visitors][value=no]').check();
  await next(page);
}

async function fillRest(page, { foreign = false, long = false, id = 'whatsapp', sign = 'Ada Testguest', draw = true } = {}) {
  await page.locator('select[name=purpose]').selectOption('Holiday or visiting family');
  if (foreign) await page.locator('input[name=been][value=yes]').check();
  await next(page);
  if (long) {
    await expect(page.locator('[data-step-label]')).toContainText('Longer stays');
    await page.locator('select[name=payer]').selectOption('I am paying myself');
    await page.locator('input[name=job]').fill('Teacher');
    await next(page);
  }
  await page.locator('input[name=ecName]').fill('Kin Test, sister');
  await page.locator('input[name=ecPhone]').fill('+2348000000001');
  await next(page);
  if (id === 'whatsapp') {
    const wa = page.locator('input[name=idOnWhatsApp]');
    if (await wa.count()) await wa.check();
  } else if (id === 'upload') {
    const kinds = foreign ? ['passport', 'visa', 'selfie'] : ['photo_id', 'selfie'];
    for (const kind of kinds) {
      await page.locator(`input[type=file][data-kind="${kind}"]`).setInputFiles({ name: kind + '.jpg', mimeType: 'image/jpeg', buffer: JPEG });
      await expect(page.locator(`[data-drop="${kind}"] .st`)).toHaveText('Uploaded');
    }
  }
  await next(page);
  for (const n of ['a1', 'a2', 'a3', 'a4', 'a5']) await page.locator(`input[name=${n}]`).check();
  await next(page);
  if (long) {
    await page.locator('input[name=along]').check();
    await next(page);
  }
  await page.locator('input[name=sign]').fill(sign);
  if (draw && await page.locator('[data-sig]').isVisible()) await drawSignature(page);
}

async function openForm(page, query = '?stay=entire&in=2026-12-29&out=2027-01-01&via=agent&agent=TestAgent') {
  await page.goto('/guest-details/' + query);
  await expect(page.locator('#gd')).toBeVisible();
  await expect(page.locator('[data-step-label]')).toContainText('Your stay');
}

async function completeHappy(page, opts = {}) {
  await fillStay(page, opts.stay);
  await fillAbout(page, opts.about);
  await fillWho(page, opts.who);
  await fillRest(page, opts.rest);
}

test.describe('guest details', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    if (testInfo.project.name === 'mobile-chromium') await page.setViewportSize({ width: 390, height: 844 });
  });

  test('a single guest can sign, get a reference, and open the PDF', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page, '?stay=entire&in=2026-12-29&out=2027-01-01&via=direct');
    await completeHappy(page, { stay: { via: 'Directly with Tojayd (WhatsApp or website)' }, rest: { id: 'whatsapp' } });
    await page.locator('[data-submit]').click();
    const done = page.locator('[data-done-online]');
    await expect(done).toBeVisible();
    await expect(done.locator('[data-ref]')).toHaveText('TJ-42');
    const pdf = done.locator('[data-pdf]');
    await expect(pdf).toHaveAttribute('href', /\/api\/document\/\?b=/);
    const pdfCheck = await page.evaluate(async (href) => {
      const r = await fetch(href);
      const buf = await r.arrayBuffer();
      return { ok: r.ok, type: r.headers.get('content-type') || '', size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf).slice(0, 4)) };
    }, await pdf.getAttribute('href'));
    expect(pdfCheck.ok).toBeTruthy();
    expect(pdfCheck.type).toContain('pdf');
    expect(pdfCheck.head).toBe('%PDF');
    await shot(page, 'guest_done_screen.png');
  });

  test('a group of 10 on an agent booking can sign and send', async ({ page }) => {
    const api = await mockGuestApi(page);
    await openForm(page);
    await completeHappy(page, { who: { adults: 10 }, rest: { id: 'whatsapp' } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-done-online]')).toBeVisible();
    await expect(page.locator('[data-ref]')).toHaveText('TJ-42');
    expect(api.submitted.details.adults).toBe('10');
    expect(api.submitted.details.idOnWhatsApp).toBe(true);
    const pdf = page.locator('[data-pdf]');
    const pdfCheck = await page.evaluate(async (href) => {
      const r = await fetch(href);
      const buf = await r.arrayBuffer();
      return { ok: r.ok, type: r.headers.get('content-type') || '', head: String.fromCharCode(...new Uint8Array(buf).slice(0, 4)) };
    }, await pdf.getAttribute('href'));
    expect(pdfCheck.ok).toBeTruthy();
    expect(pdfCheck.type).toContain('pdf');
    expect(pdfCheck.head).toBe('%PDF');
    await shot(page, 'guest_success_group10.png');
  });

  test('ID photos can be uploaded instead of WhatsApp', async ({ page }) => {
    const api = await mockGuestApi(page);
    await openForm(page, '?stay=entire&in=2026-12-29&out=2027-01-01&via=direct');
    await completeHappy(page, { stay: { via: 'Directly with Tojayd (WhatsApp or website)' }, rest: { id: 'upload' } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-done-online]')).toBeVisible();
    expect(api.submitted.details.idOnWhatsApp).toBe(false);
    expect(api.files.map((f) => f.kind).sort()).toEqual(['photo_id', 'selfie']);
  });

  test('a foreign guest can register', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page, '?stay=entire&in=2026-12-29&out=2027-01-01&via=direct');
    await completeHappy(page, {
      stay: { via: 'Directly with Tojayd (WhatsApp or website)' },
      about: { ng: 'no', nationality: 'Ghanaian' },
      rest: { foreign: true, id: 'whatsapp' },
    });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-done-online]')).toBeVisible();
  });

  test('a long stay asks the extra questions and can be signed', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page, '?stay=entire&in=2027-03-01&out=2027-03-29&via=direct');
    await completeHappy(page, {
      stay: { via: 'Directly with Tojayd (WhatsApp or website)', arrive: '2027-03-01', depart: '2027-03-29' },
      rest: { long: true, id: 'whatsapp' },
    });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-done-online]')).toBeVisible();
  });

  test('a missing signature shows an error and stays on the form', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await completeHappy(page, { rest: { id: 'whatsapp', draw: false } });
    await page.locator('[data-submit]').click();
    const err = page.locator('[data-err]');
    await expect(err).toBeVisible();
    await expect(err).toContainText('Please draw your signature');
    await expect(page.locator('[data-done-online]')).toBeHidden();
    await shot(page, 'guest_error_missing_signature.png');
  });

  test('a mismatched sign name shows an error', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await completeHappy(page, { rest: { id: 'whatsapp', sign: 'Different Name' } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-err]')).toContainText('same as in "About you"');
    await expect(page.locator('input[name=sign]')).toBeFocused();
  });

  test('an invalid field on a hidden step jumps back and shows the error', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await completeHappy(page, { who: { adults: 10 }, rest: { id: 'whatsapp' } });
    await page.evaluate(() => {
      const others = document.querySelector('[name=others]');
      others.value = '';
      others.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-step-label]')).toContainText('Who is staying');
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-err]')).toContainText('Full names of everyone else staying');
    await expect(page.locator('textarea[name=others]')).toBeVisible();
    await shot(page, 'guest_error_hidden_step.png');
  });

  test('Next no longer skips an empty required step', async ({ page }) => {
    await mockGuestApi(page);
    await page.goto('/guest-details/');
    await expect(page.locator('[data-step-label]')).toContainText('Your stay');
    await page.locator('[data-step-next]').click();
    await expect(page.locator('[data-step-label]')).toContainText('Your stay');
    await expect(page.locator('[data-err]')).toBeVisible();
  });

  test('an API 500 shows a clear error and leaves the button usable', async ({ page }) => {
    await mockGuestApi(page, { submitStatus: 500, submitError: 'server_error' });
    await openForm(page);
    await completeHappy(page, { rest: { id: 'whatsapp' } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-err]')).toContainText('Something went wrong saving your form');
    await expect(page.locator('[data-submit]')).toHaveText('Sign and send');
    await expect(page.locator('[data-submit]')).toBeEnabled();
    await shot(page, 'guest_error_api_500.png');
  });

  test('a network failure on submit shows a connection error', async ({ page }) => {
    await mockGuestApi(page, { networkSubmit: true });
    await openForm(page);
    await completeHappy(page, { rest: { id: 'whatsapp' } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-err]')).toContainText('could not reach the booking system');
  });

  test('an expired link shows a clear error', async ({ page }) => {
    await mockGuestApi(page, { expired: true });
    await page.goto('/guest-details/?b=' + TOKEN);
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-err]')).toContainText('expired or been cancelled');
  });

  test('the stepper jumps back to an earlier step', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await fillAbout(page);
    await expect(page.locator('[data-step-label]')).toContainText('Who is staying');
    if (page.viewportSize().width <= 719) {
      await expect(page.locator('[data-stepper-list]')).toBeHidden();
      await shot(page, 'guest_stepper_collapsed.png');
      await page.locator('[data-stepper-toggle]').click();
      await expect(page.locator('[data-stepper-list]')).toBeVisible();
      await shot(page, 'guest_stepper_expanded.png');
    }
    await page.locator('[data-jump="0"]').click();
    await expect(page.locator('[data-step-label]')).toContainText('Your stay');
    await expect(page.locator('select[name=stay]')).toBeVisible();
    await shot(page, 'guest_jump_back.png');
  });

  test('a forward jump stops on the first invalid step and shows the error', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await fillAbout(page);
    await expect(page.locator('[data-step-label]')).toContainText('Who is staying');
    if (page.viewportSize().width <= 719) await page.locator('[data-stepper-toggle]').click();
    await page.locator('[data-jump="4"]').click();
    await expect(page.locator('[data-step-label]')).toContainText('Who is staying');
    await expect(page.locator('[data-err]')).toBeVisible();
    await expect(page.locator('[data-stepper-list] button.is-error')).toContainText('Who is staying');
    await shot(page, 'guest_jump_blocked.png');
  });

  test('answers persist after a refresh, apart from ID files and the signature', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await page.locator('input[name=name]').fill('Ada Testguest');
    await page.reload();
    await expect(page.locator('[data-step-label]')).toContainText('About you');
    await expect(page.locator('input[name=name]')).toHaveValue('Ada Testguest');
    await expect(page.locator('select[name=stay]')).toHaveValue('Entire home');
    await page.locator('[data-step-back]').click();
    await page.locator('[data-step-next]').click();
    await page.locator('input[name=dob]').fill('1990-01-15');
    await page.reload();
    await expect(page.locator('input[name=dob]')).toHaveValue('');
  });

  test('a short or letter phone number is refused with an inline error', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await page.locator('input[name=name]').fill('Ada Testguest');
    await page.locator('input[name=ng][value=yes]').check();
    await page.locator('input[name=dob]').fill('1990-01-15');
    await page.locator('input[name=phone]').fill('abc');
    await page.locator('input[name=email]').fill('ada.testguest@example.com');
    await page.locator('textarea[name=address]').fill('1 Fake Street, Lagos');
    await page.locator('[data-step-next]').click();
    await expect(page.locator('[data-step-label]')).toContainText('About you');
    await expect(page.locator('[data-err-for=phone]')).toBeVisible();
    await page.locator('input[name=phone]').fill('08000000000');
    await expect(page.locator('[data-err-for=phone]')).toBeHidden();
    await expect(page.locator('input[name=phone]')).toHaveValue('+2348000000000');
  });

  test('a future date of birth is refused', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await page.locator('input[name=name]').fill('Ada Testguest');
    await page.locator('input[name=ng][value=yes]').check();
    await page.locator('input[name=dob]').fill('2030-01-01');
    await page.locator('input[name=phone]').fill('+2348000000000');
    await page.locator('input[name=email]').fill('ada.testguest@example.com');
    await page.locator('textarea[name=address]').fill('1 Fake Street, Lagos');
    await page.locator('[data-step-next]').click();
    await expect(page.locator('[data-step-label]')).toContainText('About you');
    await expect(page.locator('[data-err]')).toContainText(/date of birth/i);
  });

  test('10 guests need a name for every other guest', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    await fillAbout(page);
    await page.locator('input[name=adults]').fill('10');
    await page.locator('textarea[name=others]').fill('Guest Two');
    await page.locator('input[name=visitors][value=no]').check();
    await page.locator('[data-step-next]').click();
    await expect(page.locator('[data-step-label]')).toContainText('Who is staying');
    await expect(page.locator('[data-err]')).toContainText('every other guest');
  });

  test('Next scrolls the step heading clear of the sticky header', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await fillStay(page);
    const top = await page.locator('[data-stepper]').evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(70);
  });

  test('a short stay shows 8 steps and a long online stay shows 10', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await expect(page.locator('[data-step-label]')).toContainText('of 8');
    await page.goto('/guest-details/?stay=entire&in=2027-03-01&out=2027-03-29&via=direct');
    await expect(page.locator('[data-step-label]')).toContainText('of 10');
    if (page.viewportSize().width <= 719) await page.locator('[data-stepper-toggle]').click();
    await expect(page.locator('[data-stepper-list] button')).toHaveCount(10);
    await expect(page.locator('[data-stepper-list]')).toContainText('Longer stays');
    await expect(page.locator('[data-stepper-list]')).toContainText('Long-stay agreement');
  });

  test('conditional fields show and hide for agent, foreign guest, visitors and purpose Other', async ({ page }) => {
    await mockGuestApi(page);
    await page.goto('/guest-details/');
    await page.locator('select[name=stay]').selectOption('Entire home');
    await page.locator('select[name=via]').selectOption('Through an agent');
    await expect(page.locator('input[name=agent]')).toBeVisible();
    await page.locator('input[name=arrive]').fill('2026-12-29');
    await page.locator('input[name=depart]').fill('2027-01-01');
    await page.locator('[data-step-next]').click();
    await page.locator('input[name=ng][value=no]').check();
    await expect(page.locator('input[name=nationality]')).toBeVisible();
    await page.locator('input[name=name]').fill('Ada Testguest');
    await page.locator('input[name=nationality]').fill('Ghanaian');
    await page.locator('input[name=dob]').fill('1990-01-15');
    await page.locator('input[name=phone]').fill('+2348000000000');
    await page.locator('input[name=email]').fill('ada.testguest@example.com');
    await page.locator('textarea[name=address]').fill('1 Fake Street, Lagos');
    await page.locator('[data-step-next]').click();
    await page.locator('input[name=adults]').fill('2');
    await expect(page.locator('textarea[name=others]')).toBeVisible();
    await page.locator('textarea[name=others]').fill('Guest Two');
    await page.locator('input[name=visitors][value=yes]').check();
    await expect(page.locator('textarea[name=visitorsWho]')).toBeVisible();
    await page.locator('textarea[name=visitorsWho]').fill('A cousin, Saturday afternoon');
    await page.locator('[data-step-next]').click();
    await page.locator('select[name=purpose]').selectOption('Other');
    await expect(page.locator('input[name=purposeOther]')).toBeVisible();
    await expect(page.locator('input[name=been][value=yes]')).toBeVisible();
  });

  test('the signature pad can be drawn, cleared, and kept after a resize', async ({ page }) => {
    await mockGuestApi(page);
    await openForm(page);
    await completeHappy(page, { rest: { id: 'whatsapp', draw: true } });
    const before = await page.locator('[data-sig]').evaluate((c) => c.toDataURL());
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator('[data-sig]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const after = await page.locator('[data-sig]').evaluate((c) => c.toDataURL());
    expect(after).not.toBe(before);
    const ink = await page.locator('[data-sig]').evaluate((c) => {
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      return d.some((v, i) => i % 4 === 3 && v > 0);
    });
    expect(ink).toBeTruthy();
    await page.locator('[data-sig-clear]').click();
    const cleared = await page.locator('[data-sig]').evaluate((c) => {
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      return d.some((v, i) => i % 4 === 3 && v > 0);
    });
    expect(cleared).toBeFalsy();
  });

  test('offline mode sends the details on WhatsApp', async ({ page }) => {
    await mockGuestApi(page, { offline: true });
    await page.addInitScript(() => { window.open = () => ({ closed: false }); });
    await page.goto('/guest-details/?stay=entire&in=2026-12-29&out=2027-01-01&via=agent&agent=TestAgent');
    await expect(page.locator('[data-submit]')).toHaveText('Send my details on WhatsApp');
    await completeHappy(page, { rest: { id: 'none', draw: false } });
    await page.locator('[data-submit]').click();
    await expect(page.locator('[data-done]')).toBeVisible();
    await expect(page.locator('[data-done]')).toContainText('Nearly done');
    await shot(page, 'guest_success_offline.png');
  });
});
