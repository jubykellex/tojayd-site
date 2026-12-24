'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const admin = require('../api/admin');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function missing(name) { const e = new Error('relation "' + name + '" does not exist'); e.code = '42P01'; return e; }

function fakeInsightsDb(state) {
  state = state || {};
  return async function q(text) {
    if (/FROM bookings/.test(text)) {
      if (state.noBookings) throw missing('bookings');
      return (state.bookings || []).map(b => ({ ...b }));
    }
    if (/FROM calendar_blocks/.test(text)) {
      if (state.noBlocks) throw missing('calendar_blocks');
      return (state.blocks || []).map(b => ({ ...b }));
    }
    if (/FROM crm\.enquiries e/.test(text)) {
      if (state.noCrm) throw missing('crm.enquiries');
      return (state.enquiries || []).map(e => ({ ...e }));
    }
    if (/FROM crm\.v_portal_leads/.test(text)) {
      if (state.noCrm) throw missing('crm.v_portal_leads');
      return (state.leads || []).map(l => ({ ...l }));
    }
    throw new Error('unexpected SQL: ' + text.slice(0, 120));
  };
}

function emojiRe() {
  return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
}

beforeEach(() => { process.env.ADMIN_PASSWORD = 'admin-password-for-tests'; });
afterEach(() => { delete global.__TOJAYD_DB; delete process.env.ADMIN_PASSWORD; });

test('insights aggregates 12 months, 30 occupancy nights and 5 stages, and leaves paid test booking 4 out', async () => {
  const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const inTwo = new Date(Date.parse(today + 'T00:00:00Z') + 2 * 864e5).toISOString().slice(0, 10);
  const inFour = new Date(Date.parse(today + 'T00:00:00Z') + 4 * 864e5).toISOString().slice(0, 10);
  const inSix = new Date(Date.parse(today + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
  const inEight = new Date(Date.parse(today + 'T00:00:00Z') + 8 * 864e5).toISOString().slice(0, 10);
  const out = await admin.computeInsights(fakeInsightsDb({
    bookings: [
      { id: 4, channel: 'website', stay_option: 'master', check_in: '2027-06-01', check_out: '2027-06-03', amount: 1000, status: 'paid', notes: '', paid_at: today, created_at: today },
      { id: 21, channel: 'website', stay_option: 'entire', check_in: inTwo, check_out: inFour, amount: 350000, status: 'paid', notes: '', paid_at: today, created_at: today },
      { id: 22, channel: 'website', stay_option: 'two', check_in: inSix, check_out: inEight, amount: 220000, status: 'pending_payment', notes: '', paid_at: null, created_at: today, hold_until: new Date(Date.now() + 20 * 60e3).toISOString() }
    ],
    blocks: [{ id: 3, check_in: inEight, check_out: new Date(Date.parse(inEight + 'T00:00:00Z') + 2 * 864e5).toISOString().slice(0, 10), block_type: 'maintenance', notes: 'Paint' }],
    enquiries: [
      { id: 1, source: 'website', channel: 'website', status: 'new', full_name: 'Ada Guest', phone_e164: '+2348000000000', email_norm: 'ada@example.com', check_in: '2027-04-05', check_out: '2027-04-08', unit_size: 'entire', outcome_raw: 'Needs invoice', received_at: today },
      { id: 2, source: 'whatsapp', channel: 'whatsapp', status: 'quoted', full_name: 'Bola Guest', phone_e164: '+2348000000001', email_norm: 'bola@example.com', check_in: '2027-04-10', check_out: '2027-04-12', unit_size: 'two', outcome_raw: '', received_at: today }
    ],
    leads: [
      { id: 9, contact_name: 'Chi Partner', org_name: 'Chi Ltd', contact_email: 'chi@example.com', contact_phone: '', stage: 'sent', channel: 'email', fit_notes: 'Corporate', updated_at: today, created_at: today }
    ]
  }));

  assert.equal(out.excludedTestBookingId, 4);
  assert.equal(out.monthly.length, 12);
  assert.ok(out.monthly.every(m => /^\d{4}-\d{2}$/.test(m.month)));
  const thisMonth = out.monthly.find(m => m.month === month);
  assert.ok(thisMonth);
  assert.equal(thisMonth.paidCount, 1);
  assert.equal(thisMonth.revenueNgn, 350000);
  assert.equal(out.monthly.reduce((s, m) => s + m.revenueNgn, 0), 350000);

  assert.equal(out.occupancy.length, 30);
  assert.equal(out.occupancy[0].date, today);
  const bookedNight = out.occupancy.find(n => n.date === inTwo);
  assert.equal(bookedNight.state, 'booked');
  assert.equal(bookedNight.staySize, 'entire');
  const heldNight = out.occupancy.find(n => n.date === inSix);
  assert.equal(heldNight.state, 'held');
  const blockedNight = out.occupancy.find(n => n.date === inEight);
  assert.equal(blockedNight.state, 'blocked');
  assert.equal(blockedNight.reason, 'maintenance');
  const june = out.occupancy.find(n => n.date === '2027-06-01');
  if (june) assert.notEqual(june.state, 'booked');

  assert.deepEqual(out.funnel.map(s => s.label), ['New', 'Contacted', 'Quoted', 'Booked', 'Lost']);
  assert.equal(out.funnel.find(s => s.stage === 'new').count, 1);
  assert.equal(out.funnel.find(s => s.stage === 'contacted').count, 1);
  assert.equal(out.funnel.find(s => s.stage === 'quoted').count, 1);
  assert.equal(out.mix.channel.paystack.count, 1);
  assert.equal(out.mix.stay.entire.count, 1);

  const blob = JSON.stringify(out);
  assert.doesNotMatch(blob, /Ada Guest|Bola Guest|Chi Partner|ada@example.com|\+2348000000000/);
  assert.doesNotMatch(blob, /"id":4/);
});

test('insights endpoint requires admin auth and does not add a serverless function', async () => {
  const src = read('api/admin.js');
  assert.match(src, /action === 'insights'/);
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.ok(files.length <= 12, 'api functions: ' + files.join(', '));
  assert.equal(files.length, 11);

  global.__TOJAYD_DB = fakeInsightsDb({ bookings: [], blocks: [], enquiries: [], leads: [] });
  const denied = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=insights', headers: {}, body: {} }, denied);
  assert.equal(denied.statusCode, 401);

  const ok = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await admin({ method: 'GET', url: '/api/admin/?action=insights', headers: { 'x-admin-key': 'admin-password-for-tests' }, body: {} }, ok);
  assert.equal(ok.statusCode, 200);
  const body = JSON.parse(ok.body);
  assert.equal(body.monthly.length, 12);
  assert.equal(body.occupancy.length, 30);
  assert.equal(body.funnel.length, 5);
});

test('staff portal has the inline icon sprite, charts, palette and drawer, with no emojis or arrows', () => {
  const html = read('admin/index.html');
  const adminJs = read('admin/admin.js');
  const ops = read('admin/ops.js');
  const charts = read('admin/charts.js');
  const css = read('admin/ops.css');
  assert.match(html, /<svg[^>]*style="display:none"/);
  ['layout-dashboard', 'columns-3', 'list-checks', 'clipboard-check', 'globe', 'tag', 'link', 'calendar', 'percent', 'message-circle', 'clipboard-list', 'users', 'log-out', 'plus', 'download', 'copy', 'search', 'x', 'chevron-right'].forEach(id => {
    assert.match(html, new RegExp('id="i-' + id + '"'));
  });
  assert.match(html, /data-palette/);
  assert.match(html, /data-drawer/);
  assert.match(html, /data-open-palette/);
  assert.match(html, /⌘K/);
  assert.match(html, /\/admin\/charts\.js/);
  assert.match(ops, /action=insights|\?action=insights/);
  assert.match(ops, /Draft — not sent/);
  assert.match(ops, /Move to/);
  assert.match(charts, /Show figures/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /safe-area-inset-bottom/);
  const ui = html + adminJs + ops + charts + read('admin/revenue.js');
  assert.doesNotMatch(ui, emojiRe());
  assert.doesNotMatch(adminJs, /→/);
  assert.doesNotMatch(ui, /→/);
  assert.doesNotMatch(ui, /luxury/i);
  assert.match(ops, /never sends|Nothing is sent|not sent/);
});
