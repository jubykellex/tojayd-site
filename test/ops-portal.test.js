'use strict';
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const B = require('../api/_lib/booking');
const O = require('../api/_lib/ops');
const W = require('../api/_lib/whatsapp');
const { fakeDb, fakeFetch, plus } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

beforeEach(() => { delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds(); });
afterEach(() => { delete global.fetch; delete global.__TOJAYD_DB; delete process.env.ICAL_FEEDS; B._resetFeeds();
  delete process.env.WHATSAPP_VERIFY_TOKEN; delete process.env.WHATSAPP_APP_SECRET;
  delete process.env.CONCIERGE_GUIDE_KEY; delete process.env.CONCIERGE_GUIDE_PDF_B64; });

test('privacy page is published with the approved retention wording', () => {
  const html = read('privacy/index.html');
  assert.match(html, /<h1>Privacy notice<\/h1>/);
  assert.match(html, /six years after the end of the booking/);
  assert.match(html, /Nigeria Data Protection Act 2023/);
  assert.match(html, /30 days after check-out/);
  assert.match(html, /Last updated: 27 December 2026/);
  assert.match(html, /Guest reviews:/);
  assert.doesNotMatch(html, /Draft, awaiting approval/);
  assert.doesNotMatch(html, /\[For J to confirm/);
  assert.match(read('sitemap.xml'), /\/privacy\//);
  assert.match(read('book/index.html'), /href="\/privacy\/"/);
});

test('enquiry form is stepped and still opens WhatsApp', () => {
  const html = read('book/index.html'), js = read('main.js');
  assert.match(html, /data-step="1"/);
  assert.match(html, /data-step="3"/);
  assert.match(html, /WhatsApp or phone number/);
  assert.match(js, /Step '\+\(i\+1\)\+' of '/);
  assert.match(js, /window\.open\(waUrl\(t\)/);
  assert.match(js, /\/api\/enquiry\//);
});

test('admin portal keeps email sign-in and guest ID review, and adds operations views', () => {
  const html = read('admin/index.html');
  assert.match(html, /data-login-form/);
  assert.match(html, /name="email"/);
  assert.match(html, /Delete ID copies|Guest registrations/);
  assert.match(html, /data-tab="pipeline"/);
  assert.match(html, /data-tab="calendar"/);
  assert.match(html, /data-tab="commissions"/);
  assert.match(html, /data-tab="followups"/);
  assert.match(read('admin/ops.css'), /375px/);
  assert.doesNotMatch(html, /letter-spacing:\s*\.?[0-9]+em/);
});

test('public pages and portal files do not contain the retired UK number or a street address', () => {
  const files = ['privacy/index.html', 'admin/index.html', 'admin/ops.js', 'admin/admin.js', 'book/index.html'];
  for (const f of files) {
    const t = read(f);
    assert.doesNotMatch(t, /\+44\s*7/);
    assert.doesNotMatch(t, /Adetona|Bayo Adetona/i);
  }
});

test('own calendar feed URLs and own UIDs are recognised', () => {
  assert.equal(B.isOwnFeed('https://tojaydlagos.com/api/availability/?ics=abc'), true);
  assert.equal(B.isOwnFeed('https://feed.test/a.ics'), false);
  assert.equal(B.isOwnUid('tojayd-4@tojaydlagos.com'), true);
  assert.equal(B.isOwnUid('airbnb-123'), false);
});

test('exported calendar includes website bookings, owner blocks and imported OTA stays, and skips our own feed', async () => {
  const own = 'https://tojaydlagos.com/api/availability/?ics=secret';
  const ota = 'https://feed.test/airbnb.ics';
  process.env.ICAL_FEEDS = own + ',' + ota;
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:airbnb-stay-1', 'DTSTART;VALUE=DATE:20270110', 'DTEND;VALUE=DATE:20270113', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:tojayd-9@tojaydlagos.com', 'DTSTART;VALUE=DATE:20270120', 'DTEND;VALUE=DATE:20270122', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  global.fetch = fakeFetch({ feeds: { [ota]: ics, [own]: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270203\r\nEND:VEVENT\r\nEND:VCALENDAR' } });
  const state = { bookings: [{ id: 12, channel: 'website', status: 'paid', check_in: plus(40), check_out: plus(43) }],
    blocks: [{ id: 3, check_in: plus(50), check_out: plus(52) }] };
  const q = fakeDb(state);
  const out = await B.ics(q);
  assert.match(out, /UID:tojayd-12@tojaydlagos.com/);
  assert.match(out, /UID:tojayd-block-3@tojaydlagos.com/);
  assert.match(out, /DTSTART;VALUE=DATE:20270110/);
  assert.doesNotMatch(out, /20270120/);
  assert.doesNotMatch(out, /20270201/);
  assert.equal(global.fetch.calls.feeds.includes(own), false);
});

test('owner blocks close those nights for the shared house', async () => {
  const state = { bookings: [], blocks: [{ id: 1, check_in: '2027-03-01', check_out: '2027-03-04' }] };
  const { set } = await B.blockedNights(fakeDb(state));
  assert.equal(set.has('2027-03-01'), true);
  assert.equal(set.has('2027-03-03'), true);
  assert.equal(set.has('2027-03-04'), false);
});

test('custom price keeps the 2-night minimum and 105000 naira net floor', () => {
  const short = O.quoteCustom({ stay: 'entire', checkIn: '2027-04-01', checkOut: '2027-04-02', amountNgn: 200000 });
  assert.equal(short.ok, false); assert.equal(short.error, 'min_nights');
  const low = O.quoteCustom({ stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08', amountNgn: 200000, agent: 'AG1' });
  assert.equal(low.ok, true); assert.equal(low.floorBreach, true); assert.equal(low.needsFloorReason, true);
  const ok = O.quoteCustom({ stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08', amountNgn: 525000, agent: 'AG1' });
  assert.equal(ok.commissionRateBps, 1000);
  const repeat = O.quoteCustom({ stay: 'entire', checkIn: '2027-04-05', checkOut: '2027-04-08', amountNgn: 525000, agent: 'AG1', repeatGuest: true });
  assert.equal(repeat.commissionRateBps, 500);
});

test('admin CRM reads the tojayd-hq schema and does not keep a second lead pipeline', () => {
  const ops = read('api/_lib/ops.js') + read('api/_lib/whatsapp.js') + read('db/migrations/20261224_ops_portal.sql');
  assert.match(ops, /crm\.v_portal_leads/);
  assert.match(ops, /crm\.enquiries/);
  assert.match(ops, /crm\.message_drafts/);
  assert.match(ops, /crm\.webhook_events/);
  assert.match(ops, /crm\.stage_history/);
  assert.doesNotMatch(ops, /crm_leads|crm_lead_events|crm_followup_drafts|whatsapp_inbox|crm_booking_terms/);
  assert.match(read('db/migrations/20261224_ops_portal.sql'), /CREATE TABLE IF NOT EXISTS calendar_blocks/);
  assert.match(read('db/migrations/20261224_ops_portal.sql'), /CREATE TABLE IF NOT EXISTS booking_terms/);
});

test('WhatsApp webhook fails closed without credentials and never sends', () => {
  assert.equal(W.configured(), false);
  const v = W.verifyChallenge(new URLSearchParams('hub.mode=subscribe&hub.verify_token=x&hub.challenge=1'));
  assert.equal(v.ok, false); assert.equal(v.status, 503);
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify-token-value';
  process.env.WHATSAPP_APP_SECRET = 'app-secret-value';
  assert.equal(W.configured(), true);
  const raw = Buffer.from('{"entry":[]}');
  assert.equal(W.signatureOk(raw, 'sha256=deadbeef'), false);
  const good = 'sha256=' + require('crypto').createHmac('sha256', 'app-secret-value').update(raw).digest('hex');
  assert.equal(W.signatureOk(raw, good), true);
  const src = read('api/hooks.js') + read('api/_lib/whatsapp.js') + read('api/_lib/message-transport.js');
  assert.match(src, /Never send|never send|draft/);
  assert.match(src, /readRawBody/);
  assert.match(src, /arrayBuffer/);
  assert.match(src, /raw_body_unavailable/);
  assert.equal(process.env.MESSAGE_DISPATCH_MODE === 'live', false);
  assert.notEqual(process.env.BEDS24_SYNC_MODE, 'live');
});

test('WhatsApp raw body reader uses bytes and refuses a parsed object', async () => {
  const { EventEmitter } = require('events');
  const raw = Buffer.from('{"object":"whatsapp_business_account"}');
  const streamed = new EventEmitter();
  const pending = W.readRawBody(streamed);
  streamed.emit('data', raw);
  streamed.emit('end');
  assert.deepEqual(await pending, raw);
  assert.equal(await W.readRawBody({ body: { object: 'whatsapp_business_account' } }), null);
  assert.deepEqual(await W.readRawBody({ body: raw.toString('utf8') }), raw);
  assert.deepEqual(await W.readRawBody({ rawBody: raw }), raw);
});

// Vercel Node helpers expose request.body as a lazy getter. The first access parses
// application/json and consumes the stream, so the original signed bytes are gone.
function vercelLazyJsonRequest(raw, extra = {}) {
  const { Readable } = require('stream');
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  const req = Readable.from([bytes]);
  req.method = extra.method || 'POST';
  req.url = extra.url || '/api/hooks/?kind=whatsapp';
  req.headers = Object.assign({ 'content-type': 'application/json' }, extra.headers || {});
  let parsed, accessed = false;
  Object.defineProperty(req, 'body', {
    configurable: true,
    enumerable: true,
    get() {
      accessed = true;
      if (parsed !== undefined) return parsed;
      req.resume();
      parsed = JSON.parse(bytes.toString('utf8'));
      return parsed;
    },
  });
  req.bodyAccessed = () => accessed;
  return req;
}

test('WhatsApp raw body reader keeps original bytes when Vercel lazily parses JSON', async () => {
  const raw = Buffer.from('{ "object" : "whatsapp_business_account", "entry" : [] }');
  const req = vercelLazyJsonRequest(raw);
  const got = await W.readRawBody(req);
  assert.equal(req.bodyAccessed(), false);
  assert.deepEqual(got, raw);
});

test('WhatsApp handler verifies HMAC of original bytes when Vercel lazily parses JSON', async () => {
  const crypto = require('crypto');
  const hooks = require('../api/hooks');
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify-token-value';
  process.env.WHATSAPP_APP_SECRET = 'app-secret-value';
  const raw = Buffer.from('{ "object" : "whatsapp_business_account", "entry" : [] }');
  const resigned = Buffer.from(JSON.stringify(JSON.parse(raw.toString('utf8'))));
  assert.notDeepEqual(raw, resigned);
  const good = 'sha256=' + crypto.createHmac('sha256', 'app-secret-value').update(raw).digest('hex');

  const req = vercelLazyJsonRequest(raw, { headers: { 'x-hub-signature-256': good } });
  const fromNode = await W.readRawBody(req);
  assert.equal(req.bodyAccessed(), false);
  assert.deepEqual(fromNode, raw);
  assert.equal(W.signatureOk(fromNode, good), true);

  global.__TOJAYD_DB = async () => [];
  const res = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=whatsapp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': good },
    body: raw,
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  const bad = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=whatsapp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', 'app-secret-value').update(resigned).digest('hex'),
    },
    body: raw,
  }));
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error, 'bad_signature');

  delete global.__TOJAYD_DB;
  const noDb = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=whatsapp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': good },
    body: raw,
  }));
  assert.equal(noDb.status, 503);
  assert.equal((await noDb.json()).error, 'not_configured');
});

test('WhatsApp GET challenge still works, and enquiry plus concierge stay on the shared hooks function', async () => {
  const hooks = require('../api/hooks');
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify-token-value';
  process.env.WHATSAPP_APP_SECRET = 'app-secret-value';
  const challengeRes = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=whatsapp&hub.mode=subscribe&hub.verify_token=verify-token-value&hub.challenge=challenge-ok'));
  assert.equal(challengeRes.status, 200);
  assert.equal(await challengeRes.text(), 'challenge-ok');

  global.__TOJAYD_DB = async text => {
    if (/FROM crm\.v_portal_leads/.test(text)) return [{ one: 1 }];
    if (/count\(\*\)::int AS n FROM crm\.enquiries/.test(text)) return [{ n: 0 }];
    if (/FROM crm\.guests WHERE email_norm/.test(text)) return [];
    if (/FROM crm\.guests WHERE phone_e164/.test(text)) return [];
    if (/INSERT INTO crm\.guests/.test(text)) return [{ id: 7 }];
    if (/INSERT INTO crm\.enquiries/.test(text)) return [{ id: 11 }];
    return [];
  };
  const enquiryRes = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=enquiry', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test Guest', phone: '08000000000', email: 'guest@example.com' }),
  }));
  assert.equal(enquiryRes.status, 200);
  assert.deepEqual(await enquiryRes.json(), { ok: true, id: 11 });

  const conciergeRes = await hooks.fetch(new Request('https://tojaydlagos.com/api/hooks/?kind=concierge'));
  assert.equal(conciergeRes.status, 404);
  assert.equal((await conciergeRes.json()).error, 'not_found');
  delete global.__TOJAYD_DB;
});

test('concierge hosting fails closed without a key and PDF, and no public URL is invented', () => {
  const src = read('api/hooks.js');
  assert.match(src, /CONCIERGE_GUIDE_KEY/);
  assert.match(src, /404/);
  assert.doesNotMatch(read('guide/index.html'), /\/api\/concierge/);
  assert.doesNotMatch(read('sitemap.xml'), /concierge/);
});

test('safe defaults stay dry_run and draft', () => {
  const env = read('.env.example');
  assert.match(env, /BEDS24_SYNC_MODE=dry_run/);
  assert.match(env, /MESSAGE_DISPATCH_MODE=draft/);
});

test('Hobby plan function count stays at or under 12', () => {
  const files = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));
  assert.ok(files.length <= 12, 'api functions: ' + files.join(', '));
  assert.match(read('vercel.json'), /\/api\/hooks\/\?kind=whatsapp/);
});
