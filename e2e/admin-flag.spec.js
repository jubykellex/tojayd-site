/* N4 in the browser: /admin/ shows a registration whose dates overlap a paid stay. Every /api/admin call is mocked. */
const { test, expect } = require('./fixtures');

const INVITE = { id: 5, token: 'T'.repeat(24), stay_option: 'entire', channel: 'airbnb', check_in: '2027-03-01', check_out: '2027-03-04', status: 'submitted',
  created_by: 'owner', guest_name: 'Ada Guest', guest_name_hint: null, files: 1, long: false, overlap_flag: true, ids_deleted_at: null };
const DETAIL = { invite: Object.assign({}, INVITE, { details: { name: 'Ada Guest', ng: 'yes', adults: 1, children: 0, overlap_flag: true,
  overlap_note: 'These dates overlap a booking that is already paid or confirmed. The registration is saved, but no booking row was created. Check for a double booking.' },
  signed_name: 'Ada Guest', signed_at: '2026-12-18T10:00:00Z' }), files: [] };

async function openAdmin(page, invites = [INVITE]) {
  await page.addInitScript(() => sessionStorage.setItem('tojayd_admin', 'test-password'));
  await page.route('**/api/admin/**', (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.get('action') === 'get') return route.fulfill({ json: DETAIL });
    return route.fulfill({ json: { invites } });
  });
  await page.goto('/admin/');
  const listTab = page.locator('[data-tab="list"]:visible');
  if (await listTab.count()) await listTab.first().click();
  else {
    await page.getByRole('button', { name: 'More' }).click();
    await page.locator('[data-tab="list"]:visible').first().click();
  }
}

test('the list marks a registration whose dates overlap a paid stay', async ({ page }) => {
  await openAdmin(page);
  const row = page.locator('[data-rows] tr[data-id="5"]');
  await expect(row).toContainText('Overlap: check');
});
test('an unflagged registration shows no overlap marker', async ({ page }) => {
  await openAdmin(page, [Object.assign({}, INVITE, { overlap_flag: false })]);
  await expect(page.locator('[data-rows] tr[data-id="5"]')).toBeVisible();
  await expect(page.locator('[data-rows]')).not.toContainText('overlap');
});
test('the detail view opens with a double-booking notice', async ({ page }) => {
  await openAdmin(page);
  await page.locator('[data-rows] tr[data-id="5"]').click();
  const notice = page.locator('[data-detail] .flag-card');
  await expect(notice).toContainText('Check for a double booking');
  await expect(notice).toContainText('no booking row was created');
});
