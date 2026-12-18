'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const AU = require('../api/_lib/portal/audit');
const admin = require('../api/admin');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.6.0.1' }); });

// Synthetic sentinels: if any of these appears anywhere in crm.audit_log, the log is leaking request content.
const SENTINELS = ['SENTINEL-SECRET-7731', 'sk_live_SENTINELKEY', 'sentinel.person@leak.invalid', '+2348000000777', '08000000777', 'Sentinel Personname', 'Sentinelco', 'https://secret.invalid/ical.ics', 'SENTINELNOTE'];

test('no request content reaches crm.audit_log, whichever action wrote it', async () => {
  const S = SENTINELS;
  const mb = await c.post({ action: 'manual_booking_create', stay: 'entire', checkIn: '2030-01-05', checkOut: '2030-01-08', guests: 2, guestName: S[5], guestEmail: S[2], guestPhone: S[3], agentCode: 'agentx',
    customRoomTotalNgn: 300000, floorOverrideReason: `${S[0]} ${S[1]} call ${S[4]} ${S[2]}`, minNightsOverrideReason: S[0], notes: S[8] });
  assert.equal(mb.status, 201, 'the booking was created, so its audit row exists');
  const lead = await c.post({ action: 'crm_lead_create', organisationName: S[6], contactName: S[5], email: S[2], phone: S[3], fitNotes: S[8] + S[7] });
  assert.equal(lead.status, 201);
  await c.post({ action: 'crm_lead_update', id: lead.json.lead.id, fitNotes: S[0], channel: S[1] });
  await c.post({ action: 'crm_stage_update', id: lead.json.lead.id, stage: 'sent', note: S[0] });
  await c.post({ action: 'crm_touch_add', entityType: 'lead', entityId: lead.json.lead.id, kind: 'note', summary: S[8], body: S[0] + S[7] });
  await c.post({ action: 'crm_saved_view_save', objectType: 'leads', name: S[8], filters: { search: S[2] } });
  await c.post({ action: 'calendar_block_create', checkIn: '2030-02-01', checkOut: '2030-02-04', notes: S[0] + S[7] });
  await c.post({ action: 'whatsapp_handoff', text: 'Hello ' + S[5], phone: S[3], leadId: lead.json.lead.id });
  await H.call(admin, { method: 'POST', url: '/api/admin/', headers: { origin: 'https://' + H.HOST }, body: { action: 'login', password: S[0] }, ip: '10.6.0.9' });

  const rows = await q(`SELECT * FROM crm.audit_log ORDER BY id`);
  assert.ok(rows.length >= 8, 'the actions above were audited');
  assert.ok(rows.some(r => r.action === 'manual_booking_create'));
  const dump = JSON.stringify(rows);
  for (const s of S) assert.equal(dump.includes(s), false, 'leaked: ' + s);
  assert.equal(dump.toLowerCase().includes('sentinel'), false);
  const attempts = JSON.stringify(await q(`SELECT * FROM crm.admin_login_attempts`));
  for (const s of S) assert.equal(attempts.includes(s), false);
});

test('audit rows hold only the allowed columns and numeric or boolean metadata', async () => {
  const rows = await q(`SELECT * FROM crm.audit_log`);
  const allowed = new Set(['id', 'created_at', 'actor', 'action', 'entity_type', 'entity_id', 'reason_code', 'metadata']);
  for (const r of rows) {
    for (const k of Object.keys(r)) assert.ok(allowed.has(k), k);
    assert.ok(['owner', 'system'].includes(r.actor));
    for (const v of Object.values(r.metadata)) assert.ok(typeof v === 'number' || typeof v === 'boolean');
    if (r.entity_id) assert.match(r.entity_id, /^[A-Za-z0-9_-]{1,40}$/);
  }
  const floor = rows.find(r => r.action === 'manual_booking_create');
  assert.equal(floor.reason_code, 'floor_override');
  assert.equal(floor.metadata.below_floor, true);
});

test('the writer drops anything outside the allowlist, even if a caller passes it', () => {
  const clean = AU.sanitise({ actor: 'someone@x.invalid', action: 'bad action; DROP', entityType: 'lead', entityId: 'a@b.c', reasonCode: 'secret text', metadata: { nights: 3, email: 'a@b.c', below_floor: true, note: 'x', count: '5' } });
  assert.deepEqual(clean, { actor: 'system', action: 'unknown', entityType: 'lead', entityId: null, reasonCode: null, metadata: { nights: 3, below_floor: true } });
});

test('owner overrides are logged by reason code, not by reason text', async () => {
  const b = await c.post({ action: 'manual_booking_create', stay: 'entire', checkIn: '2030-03-05', checkOut: '2030-03-07', guests: 2, guestName: 'Override Test', customRoomTotalNgn: 150000, floorOverrideReason: 'Partner rate', minNightsOverrideReason: 'x' });
  assert.equal(b.status, 201);
  const a = (await q(`SELECT reason_code, metadata FROM crm.audit_log WHERE action = 'manual_booking_create' AND entity_id = $1`, [String(b.json.booking.id)]))[0];
  assert.equal(a.reason_code, 'floor_override');
  assert.ok(a.metadata.reason_length > 0);
});
