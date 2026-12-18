'use strict';
// N4: a platform guest registers for dates a settled website booking already holds. bookings_no_overlap refuses the business row (23P01).
// The registration itself is saved and the guest still gets 200, but J must now SEE the clash: a flag on the invite (guest_invites.details,
// no migration needed) that admin lists, plus an email alert.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { fakeFetch } = require('./helpers');
const A = require('../api/_lib/agreement');

const TOKEN = 'T'.repeat(24);
let calls, errors, realErr, mode;
beforeEach(() => {
  realErr = console.error; errors = []; console.error = (...a) => errors.push(a.join(' '));
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.ADMIN_PASSWORD = 'admin-password-for-tests';
  global.fetch = fakeFetch(); mode = {};
  calls = { flag: [], submit: 0, bookingInsert: 0 };
  const invite = () => ({ id: 5, token: TOKEN, status: 'sent', stay_option: 'entire', channel: 'airbnb', check_in: '2027-03-01', check_out: '2027-03-04', booking_id: mode.bookingId || null, created_by: 'owner', guest_name_hint: null, fee_text: null, deposit_text: null });
  global.__TOJAYD_DB = async (text, p) => {
    if (/SELECT \* FROM guest_invites WHERE token/.test(text)) return [invite()];
    if (/FROM guest_files WHERE invite_id/.test(text)) return [{ id: 1, kind: 'passport', mime: 'image/png', filename: 'a.png', size: 10 }];
    if (/UPDATE guest_invites SET status='submitted'/.test(text)) { calls.submit++; return []; }
    if (/INSERT INTO bookings/.test(text)) {
      calls.bookingInsert++;
      const e = new Error(mode.errorMessage || 'conflicting key value violates exclusion constraint "bookings_no_overlap"'); e.code = mode.errorCode || '23P01'; throw e;
    }
    if (/UPDATE guest_invites SET details = /.test(text)) { if (mode.flagFails) throw new Error('write failed'); calls.flag.push({ text, params: p }); return []; }
    if (/UPDATE bookings SET guest_name/.test(text)) return [];
    if (/FROM guest_invites i ORDER BY i.created_at DESC/.test(text) || /FROM guest_invites i\s+ORDER/.test(text)) { calls.list = text; return [{ id: 5, token: TOKEN, stay_option: 'entire', channel: 'airbnb', check_in: '2027-03-01', check_out: '2027-03-04', status: 'submitted', overlap_flag: true, files: 1 }]; }
    throw new Error('unexpected SQL: ' + text.slice(0, 70));
  };
});
afterEach(() => { console.error = realErr; delete global.__TOJAYD_DB; delete global.fetch; });

const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(400, 1)]).toString('base64');
function submission() {
  const agree = {}; A.HOUSE_POINTS.forEach((_, i) => { agree['a' + (i + 1)] = true; });
  return { action: 'submit', details: { name: 'Ada Guest', ng: 'yes', dob: '1990-01-01', phone: '08000000000', email: 'ada@example.com', address: '1 Test Road', adults: 1, children: 0, visitors: 'no', purpose: 'Leisure', ecName: 'Kin', ecPhone: '08011111111' },
    agree, sign: { name: 'Ada Guest', png: PNG } };
}
async function post(body) {
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  await require('../api/guest')({ method: 'POST', url: '/api/guest/?b=' + TOKEN, headers: { 'user-agent': 'test' }, socket: { remoteAddress: '127.0.0.1' }, body }, res);
  return res;
}
const alertMails = () => global.fetch.calls.emails.filter(e => e.to === 'owner@example.com');

test('23P01 on the registration sync: still 200, the invite is flagged with a clear note, and J is emailed once', async () => {
  const res = await post(submission());
  assert.equal(res.statusCode, 200); assert.equal(res.body.ok, true); assert.equal(res.body.ref, 'TJ-5');
  assert.equal(calls.submit, 1, 'the registration itself is saved');
  assert.equal(calls.flag.length, 1);
  const patch = JSON.parse(calls.flag[0].params[1]);
  assert.equal(patch.overlap_flag, true); assert.match(patch.overlap_note, /overlap/i);
  assert.equal(alertMails().length, 1);
  assert.match(alertMails()[0].subject, /double booking|overlap|clash/i);
  assert.match(alertMails()[0].html, /TJ-5/);
  assert.ok(!errors.some(e => /ada@example\.com|Ada Guest/.test(e)), 'no personal data in the log');
});
test('the flag is written with a jsonb merge, so the answers the guest signed are kept', async () => {
  await post(submission());
  assert.match(calls.flag[0].text, /coalesce\(details, '\{\}'::jsonb\) \|\| \$2::jsonb/);
});
test('a different database error is NOT flagged as an overlap and sends no alert', async () => {
  mode.errorCode = '08006'; mode.errorMessage = 'connection lost';
  const res = await post(submission());
  assert.equal(res.statusCode, 200); assert.equal(calls.flag.length, 0); assert.equal(alertMails().length, 0);
});
test('if writing the flag fails the guest still gets 200 and J is still emailed', async () => {
  mode.flagFails = true;
  const res = await post(submission());
  assert.equal(res.statusCode, 200); assert.equal(alertMails().length, 1);
});
test('if the email fails the guest still gets 200 and the flag is still written', async () => {
  const real = global.fetch, f = async (u, i) => String(u).startsWith('https://api.resend.com') ? { ok: false, status: 500, text: async () => 'down', json: async () => ({}) } : real(u, i); f.calls = real.calls; global.fetch = f;
  const res = await post(submission());
  assert.equal(res.statusCode, 200); assert.equal(calls.flag.length, 1);
});
test('a website guest (invite already has a booking) never reaches the insert, so nothing is flagged', async () => {
  mode.bookingId = 42;
  const res = await post(submission());
  assert.equal(res.statusCode, 200); assert.equal(calls.bookingInsert, 0); assert.equal(calls.flag.length, 0);
});

test('admin list returns overlap_flag for each invite', async () => {
  const res = { setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  // The portal uses session cookies; the test-only injection stands in for a signed-in owner.
  const nodeEnv = process.env.NODE_ENV; process.env.NODE_ENV = 'test'; global.__TOJAYD_TEST_ADMIN = true;
  try { await require('../api/admin')({ method: 'GET', url: '/api/admin/?action=list', headers: {}, body: {} }, res); }
  finally { delete global.__TOJAYD_TEST_ADMIN; if (nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = nodeEnv; }
  assert.equal(res.statusCode, 200);
  assert.match(calls.list, /overlap_flag/);
  assert.equal(res.body.invites[0].overlap_flag, true);
});
