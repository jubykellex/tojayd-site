'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const S = require('./helpers/seed');
const CP = require('../api/_lib/portal/compliance');
const admin = require('../api/admin');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.4.0.1' }); });

const failed = text => CP.scan(text, false).checks.filter(x => !x.ok).map(x => x.code);

test('clean copy with the business number passes', () => {
  const r = CP.scan('Hello Ada, the entire home is free 2 to 5 Feb. Quiet day and night, 24/7 solar power. WhatsApp 0707 006 9822.', false);
  assert.equal(r.ok, true);
});

test('banned wording is caught, case-insensitively, without naming the word in the result', () => {
  assert.deepEqual(failed('We also have a Generator on site'), ['power_wording']);
  assert.deepEqual(failed('Power never goes off here'), ['power_wording']);
  assert.deepEqual(failed('uninterrupted supply'), ['power_wording']);
  assert.deepEqual(failed('A LUXURY stay'), ['house_claims']);
  assert.deepEqual(failed('our premium suite'), ['house_claims']);
  assert.deepEqual(failed('an exquisite home'), ['house_claims']);
  assert.deepEqual(failed('We are CAC registered'), ['registration_claims']);
  assert.deepEqual(failed('a gated estate'), ['registration_claims']);
  assert.deepEqual(failed('with a caretaker'), ['registration_claims']);
  assert.deepEqual(failed('rate of ₦3.2m'), ['superseded_rate']);
  const out = JSON.stringify(CP.scan('generator luxury', false));
  assert.doesNotMatch(out, /generator|luxury/i);
});

test('ordinary words that merely contain a banned word do not trip the scanner', () => {
  assert.equal(CP.scan('The cache and the cactus are fine. Your accommodation is ready.', false).ok, true);
});

test('the retired personal number is caught in every common format', () => {
  for (const t of ['+44 7000 000000', '+447000000000', '07000 000000', '0044 7000 000 000', 'call 7000-000-000', '+44 (0) 7000 000000', 'x​+44 7000 000000'])
    assert.deepEqual(failed(t), ['retired_number'], t);
  assert.equal(CP.scan('0707 006 9822', false).ok, true);
});

test('the street address is blocked until the server finds the booking paid', async () => {
  const text = 'Your address is 10 Redactedstreet Close, Sangotedo.';
  const unpaid = await S.booking(q, { checkIn: '2027-05-01', checkOut: '2027-05-04', status: 'pending_payment', holdUntil: new Date(Date.now() + 36e5) });
  const paid = await S.booking(q, { checkIn: '2027-06-01', checkOut: '2027-06-04', status: 'paid' });
  const r1 = await c.post({ action: 'compliance_check', text, bookingId: unpaid });
  assert.equal(r1.json.ok, false); assert.equal(r1.json.addressReleased, false);
  const r2 = await c.post({ action: 'compliance_check', text, bookingId: paid });
  assert.equal(r2.json.ok, true); assert.equal(r2.json.addressReleased, true);
  assert.equal((await c.post({ action: 'compliance_check', text })).json.ok, false, 'no booking at all');
  assert.equal((await c.post({ action: 'compliance_check', text, bookingId: 999999 })).json.ok, false, 'unknown booking');
});

test('client-supplied paid flags are ignored', async () => {
  const unpaid = await S.booking(q, { checkIn: '2027-07-01', checkOut: '2027-07-04', status: 'payment_link' });
  const r = await c.post({ action: 'compliance_check', text: 'We are at 10 Redactedstreet close', bookingId: unpaid, paid: true, isPaid: true, status: 'paid', addressReleased: true });
  assert.equal(r.json.ok, false);
});

test('whatsapp handoff: refuses a failing draft, opens wa.me for a clean one, and logs "opened" not "sent"', async () => {
  const lead = (await c.post({ action: 'crm_lead_create', organisationName: 'Handoff Co', contactName: 'Hana Test', phone: '08000000010' })).json.lead;
  const bad = await c.post({ action: 'whatsapp_handoff', text: 'We have a generator', phone: '08000000010', leadId: lead.id });
  assert.equal(bad.status, 422); assert.equal(bad.json.error, 'compliance_failed');
  const good = await c.post({ action: 'whatsapp_handoff', text: 'Hello Hana, the home is free 2 to 5 Feb.\nTotal ₦525,000', phone: '08000000010', leadId: lead.id });
  assert.equal(good.status, 200);
  assert.match(good.json.url, /^https:\/\/wa\.me\/2348000000010\?text=/);
  assert.equal(decodeURIComponent(good.json.url.split('text=')[1]), 'Hello Hana, the home is free 2 to 5 Feb.\nTotal ₦525,000');
  let kinds = (await q(`SELECT kind FROM crm.activities WHERE entity_type = 'lead' AND entity_id = $1`, [lead.id])).map(r => r.kind);
  assert.ok(kinds.includes('whatsapp_handoff_opened')); assert.ok(!kinds.includes('whatsapp_marked_sent'));
  await c.post({ action: 'whatsapp_mark_sent', leadId: lead.id });
  kinds = (await q(`SELECT kind FROM crm.activities WHERE entity_type = 'lead' AND entity_id = $1`, [lead.id])).map(r => r.kind);
  assert.ok(kinds.includes('whatsapp_marked_sent'));
});

test('the address placeholder only resolves for a paid booking', async () => {
  process.env.PROPERTY_ADDRESS = '1 Test Road';   // synthetic, never the real street
  try {
    const unpaid = await S.booking(q, { checkIn: '2027-08-01', checkOut: '2027-08-04', status: 'payment_link' });
    const r = await c.post({ action: 'whatsapp_handoff', text: 'See you. {{address}}', phone: '08000000011', bookingId: unpaid });
    assert.equal(r.status, 422); assert.equal(r.json.error, 'address_locked');
    const paid = await S.booking(q, { checkIn: '2027-09-01', checkOut: '2027-09-04', status: 'paid' });
    const ok = await c.post({ action: 'whatsapp_handoff', text: 'See you. {{address}}', phone: '08000000011', bookingId: paid });
    assert.equal(ok.status, 200); assert.match(decodeURIComponent(ok.json.url), /1 Test Road/);
  } finally { delete process.env.PROPERTY_ADDRESS; }
});
