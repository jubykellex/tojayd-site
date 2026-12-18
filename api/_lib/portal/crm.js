// CRM: leads, contacts, organisations, de-duplication, the 7-stage pipeline, saved views and record timelines.
'use strict';
const A = require('./audit');
const { HttpError, bad, str, num, ds, isDate, isPgCode } = require('./util');

const ACTIVE_STAGES = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced'];
const TERMINAL_STAGES = ['won', 'lost', 'do_not_contact'];
const STAGES = ACTIVE_STAGES.concat(TERMINAL_STAGES);
const PRIORITIES = ['A', 'B', 'C'];
const SEGMENTS = ['agent', 'corporate', 'film_production', 'diaspora', 'expat', 'relocation', 'other'];
const KINDS = ['note', 'call', 'email', 'website_enquiry', 'booking', 'agent_note', 'stage_change', 'lead_created', 'whatsapp_handoff_opened', 'whatsapp_marked_sent'];
const MANUAL_KINDS = ['note', 'call', 'email', 'website_enquiry', 'agent_note', 'whatsapp_marked_sent'];
const ENTITY = { lead: 'lead', contact: 'contact', organisation: 'organisation', booking: 'booking' };

// ---- normalisation ----
function normalisePhone(raw) {
  const s = String(raw || '').trim(); if (!s) return null;
  let d = s.replace(/\D/g, '');
  if (s.startsWith('+')) { /* already international */ }
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 11) d = '234' + d.slice(1);
  else if (d.length === 10 && /^[789]/.test(d)) d = '234' + d;
  return d.length >= 8 && d.length <= 15 ? '+' + d : null;
}
const normEmail = e => { const v = String(e || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null; };
const normName = n => String(n || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(ltd|limited|plc|llc|inc|co|company|nigeria)\b/g, ' ').replace(/\s+/g, ' ').trim();

const mapLead = r => ({
  id: num(r.id), stage: r.stage, segment: r.segment || '', priority: r.priority, channel: r.channel || '', fitNotes: r.fit_notes || '',
  nextFollowUpOn: ds(r.next_follow_up_on), lastTouchAt: r.last_touch_at || null, createdAt: r.created_at,
  organisation: r.organisation_id ? { id: num(r.organisation_id), name: r.org_name } : null,
  contact: r.contact_id ? { id: num(r.contact_id), name: r.contact_name, email: r.contact_email || '', phone: r.contact_phone || '' } : null,
});
const LEAD_SELECT = `SELECT l.*, o.name AS org_name, c.full_name AS contact_name, c.email AS contact_email, c.phone_e164 AS contact_phone
  FROM crm.leads l LEFT JOIN crm.organisations o ON o.id = l.organisation_id LEFT JOIN crm.contacts c ON c.id = l.contact_id`;

// ---- leads ----
async function findDuplicate(q, { orgNorm, emailNorm, phone }) {
  if (emailNorm || phone) {
    const c = (await q(`SELECT id, organisation_id FROM crm.contacts WHERE ($1::text IS NOT NULL AND email_norm = $1) OR ($2::text IS NOT NULL AND phone_e164 = $2) LIMIT 1`, [emailNorm, phone]))[0];
    if (c) {
      const l = (await q(`SELECT id FROM crm.leads WHERE contact_id = $1 ORDER BY id DESC LIMIT 1`, [c.id]))[0];
      return { type: l ? 'lead' : 'contact', id: num(l ? l.id : c.id), matchedOn: 'contact' };
    }
  }
  if (orgNorm) {
    const o = (await q(`SELECT id FROM crm.organisations WHERE name_norm = $1`, [orgNorm]))[0];
    if (o) {
      const l = (await q(`SELECT id FROM crm.leads WHERE organisation_id = $1 ORDER BY id DESC LIMIT 1`, [o.id]))[0];
      return { type: l ? 'lead' : 'organisation', id: num(l ? l.id : o.id), matchedOn: 'organisation' };
    }
  }
  return null;
}

async function createLead(q, actor, input) {
  const orgName = str(input.organisationName, 160), contactName = str(input.contactName, 160);
  if (!orgName && !contactName) throw bad('missing_name');
  const email = str(input.email, 160), phoneRaw = str(input.phone, 40);
  const emailNorm = email ? normEmail(email) : null, phone = phoneRaw ? normalisePhone(phoneRaw) : null;
  if (email && !emailNorm) throw bad('bad_email');
  if (phoneRaw && !phone) throw bad('bad_phone');
  const priority = PRIORITIES.includes(input.priority) ? input.priority : 'B';
  const segment = SEGMENTS.includes(input.segment) ? input.segment : null;
  const orgNorm = orgName ? normName(orgName) : null;
  const dup = await findDuplicate(q, { orgNorm, emailNorm, phone });
  if (dup) throw new HttpError(409, 'duplicate', { existing: dup });
  const followUp = isDate(input.nextFollowUpOn) ? input.nextFollowUpOn : null;
  try {
    let orgId = null, contactId = null;
    if (orgName) orgId = (await q(`INSERT INTO crm.organisations (name, name_norm, segment) VALUES ($1,$2,$3) RETURNING id`, [orgName, orgNorm, segment]))[0].id;
    if (contactName || email || phone) {
      contactId = (await q(`INSERT INTO crm.contacts (organisation_id, full_name, email, email_norm, phone_e164, role_title) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [orgId, contactName || orgName, emailNorm ? email : null, emailNorm, phone, str(input.roleTitle, 100) || null]))[0].id;
    }
    const lead = (await q(`INSERT INTO crm.leads (organisation_id, contact_id, segment, priority, channel, fit_notes, next_follow_up_on, last_touch_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now()) RETURNING id`,
      [orgId, contactId, segment, priority, str(input.channel, 40) || null, str(input.fitNotes, 1000) || null, followUp]))[0];
    await addActivity(q, actor, { entityType: 'lead', entityId: num(lead.id), kind: 'lead_created', summary: 'Lead created' });
    await A.write(q, { actor, action: 'crm_lead_create', entityType: 'lead', entityId: num(lead.id), reasonCode: 'create' });
    return getLead(q, num(lead.id));
  } catch (e) {
    if (isPgCode(e, '23505')) throw new HttpError(409, 'duplicate', { existing: await findDuplicate(q, { orgNorm, emailNorm, phone }) });
    throw e;
  }
}

async function getLead(q, id) {
  const r = (await q(`${LEAD_SELECT} WHERE l.id = $1`, [id]))[0];
  return r ? mapLead(r) : null;
}

async function listLeads(q, f) {
  const where = [], params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', '$' + params.length)); };
  if (f.stage && STAGES.includes(f.stage)) add('l.stage = ?', f.stage);
  if (f.archived === '1' || f.archived === true) where.push(`l.stage IN ('won','lost','do_not_contact')`);
  else if (!f.stage) where.push(`l.stage NOT IN ('won','lost','do_not_contact')`);
  if (f.priority && PRIORITIES.includes(f.priority)) add('l.priority = ?', f.priority);
  if (f.segment && SEGMENTS.includes(f.segment)) add('l.segment = ?', f.segment);
  if (f.followUpDue === '1') where.push(`l.next_follow_up_on <= current_date`);
  const s = str(f.search, 80).toLowerCase();
  if (s) add(`(lower(o.name) LIKE ? OR lower(c.full_name) LIKE ? OR lower(coalesce(c.email,'')) LIKE ? OR coalesce(c.phone_e164,'') LIKE ?)`.replace(/\?/g, '$' + (params.length + 1)), '%' + s.replace(/[%_]/g, '') + '%');
  const rows = await q(`${LEAD_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.last_touch_at DESC NULLS LAST, l.id DESC LIMIT 500`, params);
  return rows.map(mapLead);
}

async function updateLead(q, actor, id, input) {
  const cur = await getLead(q, id); if (!cur) throw new HttpError(404, 'not_found');
  const sets = [], params = [id];
  const set = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
  if ('priority' in input) { if (!PRIORITIES.includes(input.priority)) throw bad('bad_priority'); set('priority', input.priority); }
  if ('segment' in input) { if (input.segment && !SEGMENTS.includes(input.segment)) throw bad('bad_segment'); set('segment', input.segment || null); }
  if ('channel' in input) set('channel', str(input.channel, 40) || null);
  if ('fitNotes' in input) set('fit_notes', str(input.fitNotes, 1000) || null);
  if ('nextFollowUpOn' in input) { if (input.nextFollowUpOn && !isDate(input.nextFollowUpOn)) throw bad('bad_date'); set('next_follow_up_on', input.nextFollowUpOn || null); }
  if (!sets.length) return cur;
  await q(`UPDATE crm.leads SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
  await A.write(q, { actor, action: 'crm_lead_update', entityType: 'lead', entityId: id, reasonCode: 'update', metadata: { count: sets.length } });
  return getLead(q, id);
}

// Moving a lead logs a stage_change on its timeline and refreshes last_touch_at. Terminal stages can be reopened.
async function moveStage(q, actor, id, toStage) {
  if (!STAGES.includes(toStage)) throw bad('bad_stage');
  const cur = (await q(`SELECT stage FROM crm.leads WHERE id = $1`, [id]))[0];
  if (!cur) throw new HttpError(404, 'not_found');
  if (cur.stage === toStage) return getLead(q, id);
  await q(`UPDATE crm.leads SET stage = $2, last_touch_at = now(), updated_at = now() WHERE id = $1`, [id, toStage]);
  const reopen = TERMINAL_STAGES.includes(cur.stage) && !TERMINAL_STAGES.includes(toStage);
  await addActivity(q, actor, { entityType: 'lead', entityId: id, kind: 'stage_change', summary: `Moved from ${cur.stage.replace(/_/g, ' ')} to ${toStage.replace(/_/g, ' ')}`, metadata: { from: cur.stage, to: toStage } });
  await A.write(q, { actor, action: 'crm_stage_update', entityType: 'lead', entityId: id, reasonCode: reopen ? 'reopen' : 'stage_move',
    metadata: { from_stage_position: STAGES.indexOf(cur.stage) + 1, to_stage_position: STAGES.indexOf(toStage) + 1 } });
  return getLead(q, id);
}

// ---- timeline ----
async function addActivity(q, actor, a) {
  if (!ENTITY[a.entityType]) throw bad('bad_entity');
  if (!KINDS.includes(a.kind)) throw bad('bad_kind');
  const summary = str(a.summary, 200); if (!summary) throw bad('missing_summary');
  const meta = a.metadata && typeof a.metadata === 'object' ? a.metadata : {};
  const r = await q(`INSERT INTO crm.activities (entity_type, entity_id, kind, summary, body, metadata, actor) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) RETURNING id, created_at`,
    [a.entityType, a.entityId, a.kind, summary, str(a.body, 2000) || null, JSON.stringify(meta), actor === 'owner' ? 'owner' : 'system']);
  if (a.entityType === 'lead' && a.kind !== 'lead_created') await q(`UPDATE crm.leads SET last_touch_at = now() WHERE id = $1`, [a.entityId]);
  return { id: num(r[0].id), createdAt: r[0].created_at };
}
// A note added by the owner from the record page.
async function addTouch(q, actor, input) {
  const kind = MANUAL_KINDS.includes(input.kind) ? input.kind : 'note';
  const id = Number(input.entityId);
  if (!Number.isInteger(id) || id <= 0) throw bad('bad_id');
  const exists = (await q(`SELECT 1 FROM crm.${input.entityType === 'lead' ? 'leads' : input.entityType === 'contact' ? 'contacts' : 'organisations'} WHERE id = $1`, [id]))[0];
  if (!['lead', 'contact', 'organisation'].includes(input.entityType) || !exists) throw new HttpError(404, 'not_found');
  const r = await addActivity(q, actor, { entityType: input.entityType, entityId: id, kind, summary: str(input.summary, 200), body: input.body });
  await A.write(q, { actor, action: 'crm_touch_add', entityType: input.entityType, entityId: id, reasonCode: 'create' });
  return r;
}

async function getRecord(q, type, id) {
  if (!['lead', 'contact', 'organisation'].includes(type) || !Number.isInteger(id) || id <= 0) throw bad('bad_record');
  let record;
  if (type === 'lead') record = await getLead(q, id);
  else if (type === 'contact') {
    const c = (await q(`SELECT c.*, o.name AS org_name FROM crm.contacts c LEFT JOIN crm.organisations o ON o.id = c.organisation_id WHERE c.id = $1`, [id]))[0];
    record = c && { id: num(c.id), name: c.full_name, email: c.email || '', phone: c.phone_e164 || '', roleTitle: c.role_title || '', organisation: c.organisation_id ? { id: num(c.organisation_id), name: c.org_name } : null };
  } else {
    const o = (await q(`SELECT * FROM crm.organisations WHERE id = $1`, [id]))[0];
    record = o && { id: num(o.id), name: o.name, segment: o.segment || '', website: o.website || '', notes: o.notes || '' };
  }
  if (!record) throw new HttpError(404, 'not_found');
  const acts = await q(`SELECT id, kind, summary, body, metadata, actor, created_at FROM crm.activities WHERE entity_type = $1 AND entity_id = $2 ORDER BY created_at DESC, id DESC LIMIT 200`, [type, id]);
  const bookings = type === 'lead' ? (await q(`SELECT t.booking_id, t.agreed_room_total_ngn, b.status, b.check_in, b.check_out, b.stay_option FROM crm.booking_terms t JOIN public.bookings b ON b.id = t.booking_id WHERE t.lead_id = $1 ORDER BY b.check_in DESC`, [id]))
    .map(r => ({ id: num(r.booking_id), status: r.status, stay: r.stay_option, checkIn: ds(r.check_in), checkOut: ds(r.check_out), agreedRoomTotalNgn: num(r.agreed_room_total_ngn) })) : [];
  return { type, record, bookings, activities: acts.map(a => ({ id: num(a.id), kind: a.kind, summary: a.summary, body: a.body || '', actor: a.actor, createdAt: a.created_at })) };
}

async function listContacts(q, f) {
  const s = str(f.search, 80).toLowerCase(), params = [];
  let where = '';
  if (s) { params.push('%' + s.replace(/[%_]/g, '') + '%'); where = `WHERE lower(c.full_name) LIKE $1 OR lower(coalesce(c.email,'')) LIKE $1 OR coalesce(c.phone_e164,'') LIKE $1 OR lower(coalesce(o.name,'')) LIKE $1`; }
  const rows = await q(`SELECT c.id, c.full_name, c.email, c.phone_e164, c.role_title, c.organisation_id, o.name AS org_name,
    (SELECT id FROM crm.leads WHERE contact_id = c.id ORDER BY id DESC LIMIT 1) AS lead_id
    FROM crm.contacts c LEFT JOIN crm.organisations o ON o.id = c.organisation_id ${where} ORDER BY c.created_at DESC LIMIT 500`, params);
  return rows.map(r => ({ id: num(r.id), name: r.full_name, email: r.email || '', phone: r.phone_e164 || '', roleTitle: r.role_title || '', organisation: r.organisation_id ? { id: num(r.organisation_id), name: r.org_name } : null, leadId: r.lead_id ? num(r.lead_id) : null }));
}

// ---- saved views ----
const mapView = r => ({ id: num(r.id), objectType: r.object_type, name: r.name, viewKind: r.view_kind, filters: r.filters || {}, sort: r.sort || {}, visibleColumns: r.visible_columns || [], pinned: !!r.pinned });
async function listViews(q, objectType) {
  const rows = await q(`SELECT * FROM crm.saved_views ${objectType ? 'WHERE object_type = $1' : ''} ORDER BY pinned DESC, name`, objectType ? [objectType] : []);
  return rows.map(mapView);
}
async function saveView(q, actor, input) {
  const objectType = ['leads', 'contacts', 'organisations'].includes(input.objectType) ? input.objectType : null;
  const name = str(input.name, 60); if (!objectType || !name) throw bad('bad_view');
  const kind = input.viewKind === 'kanban' ? 'kanban' : 'table';
  const asJson = (v, d) => JSON.stringify(v && typeof v === 'object' ? v : d);
  const r = await q(`INSERT INTO crm.saved_views (object_type, name, view_kind, filters, sort, visible_columns, pinned) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7)
    ON CONFLICT (object_type, name) DO UPDATE SET view_kind = EXCLUDED.view_kind, filters = EXCLUDED.filters, sort = EXCLUDED.sort, visible_columns = EXCLUDED.visible_columns, pinned = EXCLUDED.pinned RETURNING *`,
  [objectType, name, kind, asJson(input.filters, {}), asJson(input.sort, {}), asJson(input.visibleColumns, []), !!input.pinned]);
  await A.write(q, { actor, action: 'crm_saved_view_save', entityType: 'saved_view', entityId: num(r[0].id), reasonCode: 'update' });
  return mapView(r[0]);
}
async function deleteView(q, actor, id) {
  const r = await q(`DELETE FROM crm.saved_views WHERE id = $1 RETURNING id`, [id]);
  if (!r.length) throw new HttpError(404, 'not_found');
  await A.write(q, { actor, action: 'crm_saved_view_delete', entityType: 'saved_view', entityId: id, reasonCode: 'update' });
  return { id };
}

async function dashboard(q) {
  const stages = await q(`SELECT stage, count(*)::int AS n FROM crm.leads GROUP BY stage`);
  const due = await q(`SELECT count(*)::int AS n FROM crm.leads WHERE next_follow_up_on <= current_date AND stage NOT IN ('won','lost','do_not_contact')`);
  const recent = await q(`SELECT id, entity_type, entity_id, kind, summary, created_at FROM crm.activities ORDER BY created_at DESC, id DESC LIMIT 8`);
  const counts = Object.fromEntries(STAGES.map(s => [s, 0])); stages.forEach(r => { counts[r.stage] = Number(r.n); });
  return { stageCounts: counts, followUpsDue: Number(due[0].n), recent: recent.map(a => ({ id: num(a.id), entityType: a.entity_type, entityId: num(a.entity_id), kind: a.kind, summary: a.summary, createdAt: a.created_at })) };
}

async function stages(q) {
  return (await q(`SELECT code, label, position, is_terminal FROM crm.pipeline_stages ORDER BY position`)).map(r => ({ code: r.code, label: r.label, position: Number(r.position), terminal: !!r.is_terminal }));
}

module.exports = { normalisePhone, normEmail, normName, createLead, listLeads, updateLead, moveStage, addActivity, addTouch, getRecord, getLead, listContacts, listViews, saveView, deleteView, dashboard, stages, ACTIVE_STAGES, STAGES, SEGMENTS };
