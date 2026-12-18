// The guest-registration features of the old /admin/ page must survive behind the new session auth:
// invite links, ID upload viewing, countersigning, PDF, delete ID copies, cancel, website bookings and payment links.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const H = require('./helpers/app');
const A = require('../api/_lib/agreement');
const admin = require('../api/admin');
const guest = require('../api/guest');
const document = require('../api/document');
const pay = require('../api/pay');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.8.0.1' }); });

// A small valid PNG, so the signature embeds in the PDF.
function png() {
  const w = 40, h = 40, raw = require('node:crypto').randomBytes((w * 4 + 1) * h);   // noise, so it stays above the 200-byte minimum
  for (let y = 0; y < h; y++) raw[y * (w * 4 + 1)] = 0;
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
const guestCall = (token, body) => H.call(guest, { method: 'POST', url: '/api/guest/?b=' + token, body });
let inv;

test('create a booking link (owner), the guest registers: upload ID, sign and submit', async () => {
  const r = await c.post({ action: 'create', stay: 'entire', channel: 'direct', checkIn: '2027-02-02', checkOut: '2027-02-05', guestName: 'Registration Test', fee: '₦525,000' });
  assert.equal(r.status, 200); assert.match(r.json.link, /^\/guest-details\/\?b=/);
  inv = { id: r.json.id, token: r.json.token };
  assert.equal((await H.call(guest, { url: '/api/guest/?b=' + inv.token })).status, 200);
  const up = await guestCall(inv.token, { action: 'upload', kind: 'passport', mime: 'image/jpeg', name: 'passport.jpg', data: jpeg.toString('base64') });
  assert.equal(up.status, 200);
  const agree = Object.fromEntries(A.HOUSE_POINTS.map((_, i) => ['a' + (i + 1), true]));
  const sub = await guestCall(inv.token, { action: 'submit', agree, sign: { name: 'Test Guest', png: png().toString('base64') }, details: {
    name: 'Test Guest', ng: 'yes', dob: '1990-01-01', phone: '+2348000000003', email: 'guest@example.invalid', address: '1 Test Street', adults: 1, children: 0, visitors: 'no',
    purpose: 'Leisure', ecName: 'Test Contact', ecPhone: '+2348000000004' } });
  assert.equal(sub.status, 200, JSON.stringify(sub.json));
});

test('admin list and get show the registration with its ID files', async () => {
  const list = (await c.get('?action=list')).json.invites;
  const row = list.find(i => i.id === inv.id);
  assert.equal(row.status, 'submitted'); assert.equal(row.files, 1); assert.equal(row.guest_name, 'Test Guest');
  const one = (await c.get('?action=get&id=' + inv.id)).json;
  assert.equal(one.invite.details.name, 'Test Guest'); assert.equal(one.invite.signature_png, undefined, 'the signature image is not sent to the list view');
  inv.fileId = one.files[0].id; assert.equal(one.files.length, 1);
});

test('ID upload viewing: the file endpoint returns the original bytes, private and uncached, and only to a signed-in owner', async () => {
  const r = await c.get('?action=file&id=' + inv.fileId);
  assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.equal(r.headers['cache-control'], 'private, no-store');
  assert.deepEqual(Buffer.from(r.buffer), jpeg);
  assert.equal((await H.call(admin, { url: '/api/admin/?action=file&id=' + inv.fileId })).status, 401);
});

test('signed agreement PDF is generated and downloadable', async () => {
  const r = await H.call(document, { url: '/api/document/?b=' + inv.token + '&dl=1' });
  assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'application/pdf');
  assert.match(r.headers['content-disposition'], /^attachment; filename="Tojayd-agreement-TJ-\d+\.pdf"$/);
  assert.equal(Buffer.from(r.buffer).subarray(0, 5).toString(), '%PDF-');
});

test('countersign marks the registration verified, once, and needs a name', async () => {
  assert.equal((await c.post({ action: 'countersign', id: inv.id })).status, 400);
  assert.equal((await c.post({ action: 'countersign', id: inv.id, name: 'Oluwafunke Aderinde' })).status, 200);
  assert.equal((await c.get('?action=get&id=' + inv.id)).json.invite.status, 'verified');
  assert.equal((await c.post({ action: 'countersign', id: inv.id, name: 'Oluwafunke Aderinde' })).status, 409);
});

test('delete ID copies removes the files and stamps the time', async () => {
  assert.equal((await c.post({ action: 'delete_ids', id: inv.id })).status, 200);
  const one = (await c.get('?action=get&id=' + inv.id)).json;
  assert.equal(one.files.length, 0); assert.ok(one.invite.ids_deleted_at);
  assert.equal((await c.get('?action=file&id=' + inv.fileId)).status, 404);
});

test('cancel a link: status cancelled and the guest can no longer open it', async () => {
  const n = (await c.post({ action: 'create', stay: 'two', checkIn: '2027-04-02', checkOut: '2027-04-05' })).json;
  assert.equal((await c.post({ action: 'cancel', id: n.id })).status, 200);
  assert.equal((await H.call(guest, { url: '/api/guest/?b=' + n.token })).status, 404);
});

test('create rejects bad stays and dates', async () => {
  assert.equal((await c.post({ action: 'create', stay: 'castle', checkIn: '2027-04-02', checkOut: '2027-04-05' })).status, 400);
  assert.equal((await c.post({ action: 'create', stay: 'two', checkIn: '2027-04-05', checkOut: '2027-04-02' })).status, 400);
});

test('legacy payment link, website bookings list and the calendar link still work', async () => {
  const p = await c.post({ action: 'paylink', stay: 'entire', checkIn: '2027-06-10', checkOut: '2027-06-13', name: 'Link Guest', amountNgn: 525000, note: 'Agreed rate' });
  assert.equal(p.status, 200); assert.match(p.json.url, /^https:\/\/portal\.test\/pay\/\?b=/);
  const list = (await c.get('?action=bookings')).json;
  assert.ok(list.bookings.some(b => b.status === 'payment_link' && b.guest_name === 'Link Guest'));
  assert.match(list.calendar, /^https:\/\/portal\.test\/api\/availability\/\?ics=[0-9a-f]{32}$/);
  assert.equal((await c.post({ action: 'paylink', stay: 'entire', checkIn: '2027-06-10', checkOut: '2027-06-13', amountNgn: 5 })).status, 400);
});

test('legacy actions now need the session and CSRF like everything else', async () => {
  for (const body of [{ action: 'create', stay: 'two', checkIn: '2027-04-02', checkOut: '2027-04-05' }, { action: 'delete_ids', id: 1 }, { action: 'countersign', id: 1, name: 'x' }, { action: 'cancel', id: 1 }, { action: 'paylink' }, { action: 'test_email' }]) {
    assert.equal((await H.call(admin, { method: 'POST', url: '/api/admin/', headers: { origin: 'https://' + H.HOST }, body })).status, 401, body.action);
    assert.equal((await c.post(body, { 'x-csrf-token': 'wrong-wrong-wrong-token' })).status, 403, body.action);
  }
});

test('test email action responds with Resend status (no key configured here, so nothing is sent)', async () => {
  const keep = process.env.RESEND_API_KEY; delete process.env.RESEND_API_KEY;
  const r = await c.post({ action: 'test_email', to: 'nobody@example.invalid' });
  assert.equal(r.status, 200); assert.equal(r.json.ok, false);
  if (keep) process.env.RESEND_API_KEY = keep;
});

test('manual bookings created in the portal work with the existing /pay/ link page', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_synthetic';
  try {
    const m = await c.post({ action: 'manual_booking_create', stay: 'entire', checkIn: '2027-07-06', checkOut: '2027-07-09', guests: 2, guestName: 'Manual Pay', guestPhone: '08000000020', agentCode: 'agent-z' });
    assert.equal(m.status, 201); assert.equal(m.json.payment.mode, 'test'); assert.equal(m.json.payment.ready, true);
    assert.match(m.json.booking.url, /^https:\/\/portal\.test\/pay\/\?b=/);
    const token = m.json.booking.url.split('b=')[1];
    const v = await H.call(pay, { url: '/api/pay/?link=' + token });
    assert.equal(v.status, 200); assert.equal(v.json.amountNgn, 525000); assert.equal(v.json.paid, false);
    assert.doesNotMatch(JSON.stringify(m.json), /sk_test_synthetic/);
    const st = await c.get('?action=booking_status&id=' + m.json.booking.id);
    assert.equal(st.json.paid, false);
    await q(`UPDATE bookings SET status = 'paid' WHERE id = $1`, [m.json.booking.id]);
    assert.equal((await c.get('?action=booking_status&id=' + m.json.booking.id)).json.paid, true);
  } finally { delete process.env.PAYSTACK_SECRET_KEY; }
});

test('when Paystack is off the manual booking still saves but says the link is not ready', async () => {
  const m = await c.post({ action: 'manual_booking_create', stay: 'entire', checkIn: '2027-08-06', checkOut: '2027-08-09', guestName: 'No Key' });
  assert.equal(m.status, 201); assert.equal(m.json.payment.mode, 'off'); assert.equal(m.json.payment.ready, false);
});
