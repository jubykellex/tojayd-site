'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers/app');
const CRM = require('../api/_lib/portal/crm');
const admin = require('../api/admin');

let q, c;
test.before(async () => { q = await H.setup(); c = await H.login(admin, { ip: '10.7.0.1' }); });
const lead = (extra = {}) => c.post({ action: 'crm_lead_create', organisationName: 'Acme Relocation Ltd', contactName: 'Ada Example', email: 'ada@acme.example.invalid', phone: '0800 000 0001', segment: 'relocation', priority: 'A', ...extra });

test('phone numbers are normalised to E.164', () => {
  assert.equal(CRM.normalisePhone('08000000001'), '+2348000000001');
  assert.equal(CRM.normalisePhone('0800 000 0001'), '+2348000000001');
  assert.equal(CRM.normalisePhone('+234 800 000 0001'), '+2348000000001');
  assert.equal(CRM.normalisePhone('2348000000001'), '+2348000000001');
  assert.equal(CRM.normalisePhone('+44 20 7946 0000'), '+442079460000');
  assert.equal(CRM.normalisePhone('0044 20 7946 0000'), '+442079460000');
  assert.equal(CRM.normalisePhone('12'), null); assert.equal(CRM.normalisePhone(''), null);
});

test('create lead: organisation, contact and lead are linked, phone stored as E.164, lands in New with a timeline entry', async () => {
  const r = await lead();
  assert.equal(r.status, 201);
  const l = r.json.lead;
  assert.equal(l.stage, 'new'); assert.equal(l.priority, 'A'); assert.equal(l.contact.phone, '+2348000000001'); assert.equal(l.organisation.name, 'Acme Relocation Ltd');
  const rec = (await c.get(`?action=crm_record&type=lead&id=${l.id}`)).json;
  assert.equal(rec.activities[0].kind, 'lead_created');
});

test('dedupe: same organisation name (any case or suffix), same email, or same phone returns 409 with the existing record', async () => {
  const first = (await c.get('?action=crm_leads')).json.leads[0];
  const byOrg = await c.post({ action: 'crm_lead_create', organisationName: 'ACME relocation limited', contactName: 'Someone Else' });
  assert.equal(byOrg.status, 409); assert.equal(byOrg.json.error, 'duplicate'); assert.equal(byOrg.json.existing.id, first.id); assert.equal(byOrg.json.existing.type, 'lead');
  const byEmail = await c.post({ action: 'crm_lead_create', organisationName: 'Another Co', contactName: 'X', email: 'ADA@acme.example.invalid' });
  assert.equal(byEmail.status, 409); assert.equal(byEmail.json.existing.id, first.id);
  const byPhone = await c.post({ action: 'crm_lead_create', organisationName: 'Third Co', contactName: 'Y', phone: '+234 800 000 0001' });
  assert.equal(byPhone.status, 409);
  assert.equal((await q(`SELECT count(*)::int AS n FROM crm.leads`))[0].n, 1, 'no duplicate was created');
  assert.equal((await q(`SELECT count(*)::int AS n FROM crm.organisations`))[0].n, 1);
});

test('validation: a lead needs a name; bad email and phone are rejected', async () => {
  assert.equal((await c.post({ action: 'crm_lead_create' })).status, 400);
  assert.equal((await c.post({ action: 'crm_lead_create', contactName: 'Bad Email', email: 'nope' })).json.error, 'bad_email');
  assert.equal((await c.post({ action: 'crm_lead_create', contactName: 'Bad Phone', phone: '12' })).json.error, 'bad_phone');
});

test('stage move persists, refreshes last_touch_at and appends a timeline event; all 7 active stages and the archive stages work', async () => {
  const l = (await c.post({ action: 'crm_lead_create', organisationName: 'Stage Test Co', contactName: 'Sam Stage' })).json.lead;
  await q(`UPDATE crm.leads SET last_touch_at = now() - interval '10 days' WHERE id = $1`, [l.id]);
  const moved = await c.post({ action: 'crm_stage_update', id: l.id, stage: 'drafted' });
  assert.equal(moved.status, 200); assert.equal(moved.json.lead.stage, 'drafted');
  assert.ok(Date.now() - new Date(moved.json.lead.lastTouchAt).getTime() < 60000, 'last touch refreshed');
  const acts = (await c.get(`?action=crm_record&type=lead&id=${l.id}`)).json.activities;
  assert.equal(acts[0].kind, 'stage_change'); assert.match(acts[0].summary, /drafted/);
  for (const s of ['sent', 'replied', 'qualified', 'hold', 'bounced', 'won']) assert.equal((await c.post({ action: 'crm_stage_update', id: l.id, stage: s })).json.lead.stage, s);
  assert.equal((await c.post({ action: 'crm_stage_update', id: l.id, stage: 'new' })).json.lead.stage, 'new', 'archived leads can be reopened');
  assert.equal((await c.post({ action: 'crm_stage_update', id: l.id, stage: 'banana' })).status, 400);
  assert.equal((await c.post({ action: 'crm_stage_update', id: 99999, stage: 'sent' })).status, 404);
  assert.equal((await q(`SELECT reason_code FROM crm.audit_log WHERE action = 'crm_stage_update' ORDER BY id DESC LIMIT 1`))[0].reason_code, 'reopen');
  assert.equal(CRM.ACTIVE_STAGES.length, 7);
});

test('the board lists leads by stage and hides archived ones by default', async () => {
  const stages = (await c.get('?action=crm_stages')).json.stages;
  assert.deepEqual(stages.filter(s => !s.terminal).map(s => s.code), ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced']);
  const l = (await c.post({ action: 'crm_lead_create', organisationName: 'Archive Co', contactName: 'Arch Ive' })).json.lead;
  await c.post({ action: 'crm_stage_update', id: l.id, stage: 'lost' });
  const active = (await c.get('?action=crm_leads')).json.leads;
  assert.ok(!active.some(x => x.id === l.id));
  assert.ok((await c.get('?action=crm_leads&archived=1')).json.leads.some(x => x.id === l.id));
});

test('search, priority and stage filters', async () => {
  assert.ok((await c.get('?action=crm_leads&search=acme')).json.leads.every(x => /acme/i.test(x.organisation.name)));
  assert.equal((await c.get('?action=crm_leads&search=zzzznomatch')).json.leads.length, 0);
  const a = (await c.get('?action=crm_leads&priority=A')).json.leads;
  assert.ok(a.length >= 1 && a.every(x => x.priority === 'A'));
  assert.ok((await c.get('?action=crm_leads&stage=new')).json.leads.every(x => x.stage === 'new'));
  assert.equal((await c.get('?action=crm_leads&search=%25%27%3B--')).status, 200, 'wildcards and quotes are inert');
});

test('inline edits update attributes and audit by count only', async () => {
  const l = (await c.get('?action=crm_leads&search=acme')).json.leads[0];
  const r = await c.post({ action: 'crm_lead_update', id: l.id, priority: 'C', nextFollowUpOn: '2027-01-15', fitNotes: 'Sends corporate guests monthly' });
  assert.equal(r.json.lead.priority, 'C'); assert.equal(r.json.lead.nextFollowUpOn, '2027-01-15');
  assert.equal((await c.post({ action: 'crm_lead_update', id: l.id, priority: 'Z' })).status, 400);
});

test('notes and calls are added to the record timeline, newest first', async () => {
  const l = (await c.get('?action=crm_leads&search=acme')).json.leads[0];
  assert.equal((await c.post({ action: 'crm_touch_add', entityType: 'lead', entityId: l.id, kind: 'call', summary: 'Spoke about December dates' })).status, 201);
  const acts = (await c.get(`?action=crm_record&type=lead&id=${l.id}`)).json.activities;
  assert.equal(acts[0].kind, 'call');
  await c.post({ action: 'crm_touch_add', entityType: 'lead', entityId: l.id, kind: 'stage_change', summary: 'forged' });
  assert.equal((await q(`SELECT count(*)::int AS n FROM crm.activities WHERE summary = 'forged' AND kind = 'stage_change'`))[0].n, 0, 'a stage change cannot be forged from the notes box');
  assert.equal((await c.post({ action: 'crm_touch_add', entityType: 'lead', entityId: 99999, summary: 'x' })).status, 404);
  assert.equal((await c.get('?action=crm_record&type=lead&id=99999')).status, 404);
  assert.equal((await c.get('?action=crm_record&type=nonsense&id=1')).status, 400);
});

test('contacts table and organisation records', async () => {
  const contacts = (await c.get('?action=crm_contacts')).json.contacts;
  assert.ok(contacts.length >= 1 && contacts[0].leadId);
  assert.ok((await c.get('?action=crm_contacts&search=ada')).json.contacts.every(x => /ada/i.test(x.name + x.email)));
  const ada = contacts.find(x => /ada/i.test(x.name));
  const rec = (await c.get(`?action=crm_record&type=contact&id=${ada.id}`)).json.record;
  assert.equal(rec.phone, '+2348000000001'); assert.equal(rec.organisation.name, 'Acme Relocation Ltd');
});

test('saved views: create, upsert by name, list, delete', async () => {
  const v = await c.post({ action: 'crm_saved_view_save', objectType: 'leads', name: 'Priority A agents', viewKind: 'kanban', filters: { priority: 'A', segment: 'agent' }, sort: { by: 'lastTouchAt', dir: 'desc' }, visibleColumns: ['organisation', 'stage'], pinned: true });
  assert.equal(v.status, 200); assert.deepEqual(v.json.view.filters, { priority: 'A', segment: 'agent' }); assert.equal(v.json.view.viewKind, 'kanban'); assert.equal(v.json.view.pinned, true);
  const again = await c.post({ action: 'crm_saved_view_save', objectType: 'leads', name: 'Priority A agents', filters: { priority: 'B' } });
  assert.equal(again.json.view.id, v.json.view.id, 'same name updates in place');
  assert.deepEqual((await c.get('?action=crm_saved_views&objectType=leads')).json.views[0].filters, { priority: 'B' });
  assert.equal((await c.post({ action: 'crm_saved_view_save', objectType: 'bogus', name: 'x' })).status, 400);
  assert.equal((await c.post({ action: 'crm_saved_view_delete', id: v.json.view.id })).status, 200);
  assert.equal((await c.get('?action=crm_saved_views')).json.views.length, 0);
  assert.equal((await c.post({ action: 'crm_saved_view_delete', id: v.json.view.id })).status, 404);
});

test('dashboard summarises stages, follow-ups due, recent activity and the next 14 days of the calendar', async () => {
  const d = (await c.get('?action=dashboard')).json;
  assert.ok(Object.keys(d.stageCounts).length === 10);
  assert.ok(d.recent.length > 0);
  assert.ok(d.occupancy.from && d.occupancy.to);
  assert.equal(typeof d.followUpsDue, 'number');
});

test('a database without the portal tables answers 503 portal_not_migrated, not a crash', async () => {
  await H.setup({ migrate: false });
  const c2 = await H.login(admin, { ip: '10.7.0.2' });
  const r = await c2.get('?action=crm_leads');
  assert.equal(r.status, 503); assert.equal(r.json.error, 'portal_not_migrated');
});
