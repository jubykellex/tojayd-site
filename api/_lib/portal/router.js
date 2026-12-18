// Portal route table for /api/admin. Each handler gets { q, req, qs, b, host, actor } and returns [status, body].
// Legacy guest-registration actions stay inline in api/admin.js; everything new is routed from here.
'use strict';
const B = require('../booking');
const CRM = require('./crm');
const CAL = require('./calendar');
const PR = require('./pricing');
const CP = require('./compliance');
const PL = require('./paystack-link');
const A = require('./audit');
const { HttpError, bad, str, int, isDate, nightsBetween, ds } = require('./util');

const idOf = v => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const must = v => { const n = idOf(v); if (!n) throw bad('bad_id'); return n; };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (s, n) => B.addDays(s, n);

function envInfo() {
  const env = process.env.VERCEL_ENV || (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  return { env, production: env === 'production', payments: PL.paymentMode(), target: process.env.CRM_TARGET_BRANCH || null };
}

const GET = {
  async session() { return [200, { authenticated: true, ...envInfo(), phase2: { agents: 'Scheduled agents arrive in phase 2. Nothing runs automatically.' } }]; },
  async dashboard({ q }) {
    const d = await CRM.dashboard(q), from = today(), to = addDays(from, 14);
    const f = await CAL.feed(q, from, to, []);
    return [200, { ...d, occupancy: { from, to, bookings: f.bookings, blocks: f.blocks } }];
  },
  async crm_stages({ q }) { return [200, { stages: await CRM.stages(q) }]; },
  async crm_leads({ q, qs }) { return [200, { leads: await CRM.listLeads(q, Object.fromEntries(qs.entries())) }]; },
  async crm_contacts({ q, qs }) { return [200, { contacts: await CRM.listContacts(q, Object.fromEntries(qs.entries())) }]; },
  async crm_record({ q, qs }) { return [200, await CRM.getRecord(q, qs.get('type') || 'lead', must(qs.get('id')))]; },
  async crm_saved_views({ q, qs }) { return [200, { views: await CRM.listViews(q, qs.get('objectType') || null) }]; },
  async calendar_feed({ q, qs }) {
    const from = qs.get('from') || today().slice(0, 8) + '01', to = qs.get('to') || addDays(from, 62);
    let ota = [];
    try { ota = [...(await B.feedNights(q)).nights]; } catch (e) { /* platform feeds are optional */ }
    return [200, await CAL.feed(q, from, to, ota)];
  },
  async booking_status({ q, qs }) { return [200, await PL.bookingStatus(q, must(qs.get('id')))]; },
};

const POST = {
  async crm_lead_create({ q, b, actor }) { return [201, { lead: await CRM.createLead(q, actor, b) }]; },
  async crm_lead_update({ q, b, actor }) { return [200, { lead: await CRM.updateLead(q, actor, must(b.id), b) }]; },
  async crm_stage_update({ q, b, actor }) { return [200, { lead: await CRM.moveStage(q, actor, must(b.id), str(b.stage, 20)) }]; },
  async crm_touch_add({ q, b, actor }) { return [201, await CRM.addTouch(q, actor, b)]; },
  async crm_saved_view_save({ q, b, actor }) { return [200, { view: await CRM.saveView(q, actor, b) }]; },
  async crm_saved_view_delete({ q, b, actor }) { return [200, await CRM.deleteView(q, actor, must(b.id))]; },
  async calendar_block_create({ q, b, actor }) { return [201, { block: await CAL.createBlock(q, actor, b) }]; },
  async calendar_block_release({ q, b, actor }) { return [200, await CAL.releaseBlock(q, actor, must(b.id))]; },
  async quote_calc({ q, b }) {
    const r = await PL.quote(q, b);
    // Availability only when the dates are valid; the quote itself still prices either way.
    const availability = r.evaluation.ok ? await CAL.availability(q, r.input.checkIn, r.input.checkOut) : null;
    return [200, { evaluation: r.evaluation, availability, payment: { mode: r.mode } }];
  },
  async manual_booking_create({ q, b, actor, host }) { return [201, await PL.createManualBooking(q, actor, b, host)]; },
  async compliance_check({ q, b }) { return [200, await CP.checkDraft(q, { text: str(b.text, 4000), bookingId: b.bookingId }) ]; },
  // Opens the wa.me handoff only for a draft that passed every check. Nothing is sent: the owner presses Send in WhatsApp.
  async whatsapp_handoff({ q, b, actor }) {
    let text = str(b.text, 4000);
    const bookingId = idOf(b.bookingId);
    const paid = await CP.bookingIsPaid(q, bookingId);
    if (/\{\{address\}\}/.test(text)) {
      const addr = process.env.PROPERTY_ADDRESS || '';
      if (!paid || !addr) throw new HttpError(422, 'address_locked');
      text = text.replace(/\{\{address\}\}/g, addr);
    }
    const phone = require('./crm').normalisePhone(b.phone);
    if (!phone) throw bad('bad_phone');
    const r = CP.scan(text, paid);
    if (!r.ok) throw new HttpError(422, 'compliance_failed', { checks: r.checks });
    const leadId = idOf(b.leadId);
    if (leadId) await CRM.addActivity(q, actor, { entityType: 'lead', entityId: leadId, kind: 'whatsapp_handoff_opened', summary: 'WhatsApp opened with a prefilled message (not sent yet)' });
    if (bookingId) await CRM.addActivity(q, actor, { entityType: 'booking', entityId: bookingId, kind: 'whatsapp_handoff_opened', summary: 'WhatsApp opened with a prefilled message (not sent yet)' });
    await A.write(q, { actor, action: 'whatsapp_handoff_open', entityType: leadId ? 'lead' : 'booking', entityId: leadId || bookingId, reasonCode: 'create' });
    return [200, { ok: true, url: CP.whatsappUrl(phone, text), checks: r.checks }];
  },
  async whatsapp_mark_sent({ q, b, actor }) {
    const leadId = idOf(b.leadId), bookingId = idOf(b.bookingId);
    if (!leadId && !bookingId) throw bad('bad_id');
    const entityType = leadId ? 'lead' : 'booking';
    await CRM.addActivity(q, actor, { entityType, entityId: leadId || bookingId, kind: 'whatsapp_marked_sent', summary: 'Marked as sent in WhatsApp' });
    return [200, { ok: true }];
  },
};

module.exports = { GET, POST, envInfo };
