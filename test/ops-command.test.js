'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Pipe = require('../admin/pipeline');
const admin = require('../api/admin');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }

function fakeOverviewDb(state) {
  state = state || {};
  return async function q(text) {
    if (state.missingAll) throw missing('bookings');
    if (/FROM bookings/.test(text) && /amount/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    if (/FROM crm\.enquiries e/.test(text)) {
      if (state.noCrm) throw missing('crm.enquiries');
      return (state.enquiries || []).map(e => ({ ...e }));
    }
    if (/FROM crm\.v_portal_leads/.test(text)) {
      if (state.noCrm) throw missing('crm.v_portal_leads');
      return (state.leads || []).map(l => ({ ...l }));
    }
    if (/FROM crm\.v_drafts_awaiting_review/.test(text)) {
      if (state.noDraftView) throw missing('crm.v_drafts_awaiting_review');
      return (state.drafts || []).map(d => ({ ...d }));
    }
    if (/FROM crm\.message_drafts/.test(text)) {
      if (state.noCrm) throw missing('crm.message_drafts');
      return (state.drafts || []).map(d => ({ draft_id: d.draft_id || d.id, template_key: d.template_key, status: d.status || 'draft' }));
    }
    if (/FROM guest_invites i/.test(text)) {
      if (state.noInvites) throw missing('guest_invites');
      return (state.invites || []).map(i => ({ ...i }));
    }
    if (/FROM turnover_checks/.test(text)) {
      if (state.noTurnover) throw missing('turnover_checks');
      return (state.turnover || []).map(r => ({ ...r }));
    }
    if (/FROM crm\.enquiries e LEFT JOIN crm\.guests/.test(text) && /WHERE e\.id/.test(text)) {
      return (state.enquiries || []).filter(e => e.id === 1);
    }
    throw new Error('unexpected SQL: ' + text.slice(0, 90));
  };
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('pipeline helpers map CRM stages onto the hospitality board and filter by search and source', () => {
  assert.deepEqual(Pipe.STAGES.map(s => s[0]), ['new', 'contacted', 'quoted', 'booked', 'lost']);
  assert.equal(Pipe.enquiryStage('drafted'), 'contacted');
  assert.equal(Pipe.enquiryStage('quoted'), 'quoted');
  assert.equal(Pipe.enquiryStage('booked'), 'booked');
  assert.equal(Pipe.leadStage('sent'), 'contacted');
  assert.equal(Pipe.leadStage('qualified'), 'quoted');
  assert.equal(Pipe.leadStage('bounced'), 'lost');
  assert.equal(Pipe.nextStage('new'), 'contacted');
  assert.equal(Pipe.nextStage('quoted'), 'booked');
  assert.equal(Pipe.nextStage('booked'), null);
  assert.equal(Pipe.sourceBucket('website_form', 'form'), 'website');
  assert.equal(Pipe.sourceBucket('whatsapp', 'whatsapp'), 'whatsapp');
  assert.equal(Pipe.sourceBucket('gmail', 'email'), 'gmail');
  assert.equal(Pipe.sourceBucket('admin', 'direct'), 'manual');
  const cards = [
    { name: 'Ada Guest', phone: '08000000000', email: 'ada@example.com', notes: 'Wants entire home', source: 'website', channel: 'website', stage: 'new' },
    { name: 'Bola Partner', phone: '', email: 'bola@example.com', notes: 'Corporate', source: 'gmail', channel: 'email', stage: 'quoted' }
  ];
  assert.equal(Pipe.filterCards(cards, { q: 'ada', source: 'all' }).length, 1);
  assert.equal(Pipe.filterCards(cards, { q: '', source: 'gmail' })[0].name, 'Bola Partner');
  assert.equal(Pipe.matchesSearch(cards[0], 'entire'), true);
});

test('WhatsApp drafts and quote messages stay on brand and never send an address or a UK number', () => {
  const draft = Pipe.whatsappDraft({ name: 'Ada Guest', stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08' });
  const quote = Pipe.quoteMessage({ name: 'Ada Guest', stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08', totalNgn: 525000, url: 'https://tojaydlagos.com/pay/?b=abc' });
  for (const text of [draft, quote, admin.quoteMessage({ name: 'Ada Guest', stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08', totalNgn: 525000, url: 'https://tojaydlagos.com/pay/?b=abc' })]) {
    assert.match(text, /Tojayd Stays/);
    assert.match(text, /\+234 707 006 9822/);
    assert.doesNotMatch(text, /luxury/i);
    assert.doesNotMatch(text, /\+44/);
    assert.doesNotMatch(text, /Adetona|Bayo Adetona/i);
    assert.doesNotMatch(text, /drive time|minutes from/i);
  }
  assert.match(quote, /₦525,000/);
  assert.match(quote, /pay\/\?b=abc/);
  assert.match(quote, /day before you arrive/);
});

test('overview stays at zero when optional tables are missing', async () => {
  const empty = await admin.computeOverview(fakeOverviewDb({ missingAll: true }));
  assert.equal(empty.kpis.revenueAllNgn, 0);
  assert.equal(empty.kpis.paidBookings, 0);
  assert.equal(empty.kpis.pipelineCount, 0);
  assert.equal(empty.kpis.pendingDrafts, 0);
  assert.equal(empty.kpis.upcomingCheckins, 0);
  assert.equal(empty.kpis.openTurnoverIssues, 0);
  assert.equal(empty.queue.length, 0);
});

test('overview counts paid revenue, pipeline value, drafts and leaves paid test booking 4 out of revenue', async () => {
  const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
  const inTen = new Date(Date.parse(today + 'T00:00:00Z') + 10 * 864e5).toISOString().slice(0, 10);
  const out = await admin.computeOverview(fakeOverviewDb({
    bookings: [
      { id: 4, channel: 'website', stay_option: 'master', guest_name: 'Test Guest', check_in: '2027-01-10', check_out: '2027-01-12', amount: 1000, status: 'paid', notes: '', paid_at: today, created_at: today },
      { id: 12, channel: 'website', stay_option: 'entire', guest_name: 'Ada Guest', check_in: inTen, check_out: inTen, amount: 525000, status: 'paid', notes: 'Website booking', paid_at: today, created_at: today },
      { id: 13, channel: 'direct', stay_option: 'two', guest_name: 'Manual Guest', check_in: inTen, check_out: inTen, amount: 220000, status: 'registered', notes: '', paid_at: null, created_at: today }
    ],
    enquiries: [
      { id: 1, source: 'website', channel: 'website', status: 'quoted', full_name: 'Ada Guest', phone_e164: '+2348000000000', email_norm: 'ada@example.com', check_in: '2027-04-05', check_out: '2027-04-08', unit_size: 'entire', outcome_raw: 'Needs invoice' }
    ],
    leads: [],
    drafts: [{ draft_id: 9, template_key: 'day3', status: 'draft', due_on: today }],
    invites: [{ id: 7, stay_option: 'entire', check_in: inTen, check_out: inTen, status: 'submitted', guest_name: 'Ada Guest', files: 1 }],
    turnover: []
  }));
  assert.equal(out.kpis.paidBookings, 2);
  assert.equal(out.kpis.revenueAllNgn, 745000);
  assert.equal(out.mix.channel.paystack.count, 1);
  assert.equal(out.mix.channel.manual.count, 1);
  assert.equal(out.mix.stay.entire.count, 1);
  assert.equal(out.kpis.pipelineCount, 1);
  assert.ok(out.kpis.pipelineValueNgn > 0);
  assert.equal(out.kpis.pendingDrafts, 1);
  assert.equal(out.kpis.upcomingCheckins, 2);
  assert.ok(out.queue.some(i => i.type === 'draft'));
  assert.ok(out.queue.some(i => i.type === 'id'));
  assert.equal(out.excludedTestBookingId, 4);
});

test('overview endpoint requires admin auth and returns live metrics', async () => {
  global.__TOJAYD_DB = fakeOverviewDb({ bookings: [], enquiries: [], leads: [], drafts: [], invites: [], turnover: [] });
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=overview', headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 401);

  const ok = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=overview', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, ok);
  assert.equal(ok.statusCode, 200);
  const body = JSON.parse(ok.body);
  assert.equal(body.kpis.paidBookings, 0);
  assert.ok(body.mix.channel.paystack);
});

test('staff portal opens on Overview and keeps login, pipeline tools and draft-only copy', () => {
  const html = read('admin/index.html'), ops = read('admin/ops.js'), css = read('admin/ops.css');
  assert.match(html, /data-login-form/);
  assert.match(html, /data-tab="overview"/);
  assert.match(html, /data-view="overview"/);
  assert.match(html, /data-pipe-q/);
  assert.match(html, /data-source="whatsapp"/);
  assert.match(html, /data-pipe-view="kanban"/);
  assert.match(html, /data-lead-modal/);
  assert.match(html, /Step 1 of 3/);
  assert.match(html, /Create a payment link/);
  assert.match(ops, /Copy WhatsApp draft/);
  assert.match(ops, /Quote and pay link/);
  assert.match(ops, /never sends|Nothing is sent|not sent/);
  assert.match(css, /#173226/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(html + ops + read('admin/pipeline.js') + read('api/admin.js'), /luxury/i);
  assert.doesNotMatch(html + ops, /\+44\s*7/);
  assert.doesNotMatch(html + ops, /Adetona|Bayo Adetona/i);
});

test('price save and paylink responses can carry a WhatsApp quote without a new serverless function', () => {
  const src = read('api/admin.js');
  assert.match(src, /action === 'overview'/);
  assert.match(src, /whatsappDraft: quoteMessage/);
  assert.match(src, /enquiry_move/);
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.ok(files.length <= 12, 'api functions: ' + files.join(', '));
});
