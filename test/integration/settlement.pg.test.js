'use strict';
// Real-Postgres integration test for settlement: the exclusion constraint, concurrent confirmations, H1 and the H2 reference lookup.
// NOT part of "npm test". Run with: TEST_DATABASE_URL=... TEST_DB_BRANCH_OK=1 npm run test:integration
//
// Safety:
//   * TEST_DATABASE_URL is read from the environment only and never printed. Without it the whole file is skipped.
//   * TEST_DB_BRANCH_OK=1 must ALSO be set, to confirm the URL points at a throwaway branch and not production. Without it the run is refused.
//   * Production guard (N3, test/integration/prod-guard.js), BEFORE any write, extension or schema creation: refuse if TEST_DATABASE_URL equals
//     DATABASE_URL or its host contains the production Neon endpoint id; then ask the server (neon.endpoint_id / neon.branch_id) and refuse if it is
//     the production endpoint or branch, or if neither id is known (cannot prove it is not production) unless TEST_DB_ALLOW_NON_NEON=1 (local Postgres).
//   * Everything happens inside a private schema (tojayd_it_<random>) that is dropped at the end, so no existing table or row is touched.
//     The one thing created outside it is the btree_gist extension (in "public"), which the constraint needs and which is harmless.
//   * Isolation does NOT rely on session state. Neon's pooled (pgbouncer, transaction mode) endpoint hands each statement to any server
//     connection and resets session settings, and pg does not wait for an async 'connect' listener. So EVERY statement, from the
//     application and from the test, runs through run(): BEGIN; SET LOCAL search_path TO <private schema>, pg_catalog; check current_schema();
//     the statement; COMMIT. "public" is not on the path, so a statement that would have reached a public table fails with 42P01 instead.
//   * Tripwire: before the first write a fingerprint (row count + md5) of public.bookings, guest_invites, booking_pay_refs and site_settings is taken; after the
//     run it must be identical, otherwise the suite fails loudly. Leftover tojayd_it_<8 hex> schemas from earlier runs are dropped at the start.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const GUARD = require('./prod-guard');
const URL_ENV = process.env.TEST_DATABASE_URL, OK = process.env.TEST_DB_BRANCH_OK === '1';
const SKIP = !URL_ENV ? 'TEST_DATABASE_URL is not set: skipping the Postgres integration test (set it, plus TEST_DB_BRANCH_OK=1, to a throwaway Neon branch).' : false;
if (SKIP) console.log('# ' + SKIP);
if (URL_ENV && !OK) { console.error('REFUSING to run: set TEST_DB_BRANCH_OK=1 to confirm TEST_DATABASE_URL is a throwaway branch, not production.'); process.exitCode = 1; }
const URL_REFUSAL = URL_ENV ? GUARD.urlRefusal(URL_ENV, process.env.DATABASE_URL) : null;
if (URL_REFUSAL) { console.error('REFUSING to run: ' + URL_REFUSAL); process.exitCode = 1; }
const RUN = !SKIP && OK && !URL_REFUSAL;

const { fakeFetch } = require('../helpers');
const ROOT = path.join(__dirname, '..', '..');
const SCHEMA = 'tojayd_it_' + crypto.randomBytes(4).toString('hex');
let raw, pool, B, q;   // raw = the real pg Pool (only schema-qualified or catalog statements); pool = isolated wrapper; q = application adapter
let fingerprintBefore = null;

// Every statement runs in its own transaction on ONE checked-out client, with the search_path set (awaited) inside that transaction.
async function run(text, params) {
  const c = await raw.connect();
  try {
    const head = await c.query(`BEGIN; SET LOCAL search_path TO ${SCHEMA}, pg_catalog; SELECT current_schema() AS s`);
    const cs = head[head.length - 1].rows[0].s;
    if (cs !== SCHEMA) throw new Error('ISOLATION FAILURE: current_schema is ' + cs + ', expected ' + SCHEMA);
    const res = await c.query(text, params || []);
    await c.query('COMMIT');
    return res;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}
// Fingerprint (row count + md5 of every row) of the two public tables the application owns; null where the table does not exist.
async function fingerprint() {
  const out = {};
  for (const t of GUARD.FINGERPRINT_TABLES) {
    const ex = await raw.query(`SELECT to_regclass('public.${t}') AS r`);
    out[t] = ex.rows[0].r === null ? null : (await raw.query(`SELECT count(*)::int AS n, coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM public.${t} x`)).rows[0];
  }
  return JSON.stringify(out);
}

// A promise-based gate: pause a query just before it runs, so tests can force an interleaving.
function gate(base, re) {
  const g = {}; g.reached = new Promise(r => { g.reach = r; }); g.open = new Promise(r => { g.release = r; });
  const wrapped = async (text, p) => { if (re.test(text)) { g.reach(); await g.open; } return base(text, p); };
  wrapped.gate = g; return wrapped;
}
const PAID = /UPDATE bookings SET status = 'paid'/;
const day = n => new Date(Date.UTC(2040, 0, 1) + n * 864e5).toISOString().slice(0, 10);
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const REF = () => 'TJW-' + crypto.randomBytes(6).toString('hex').toUpperCase();
let nextWindow = 0;
const window = (len = 3) => { const a = nextWindow; nextWindow += len + 5; return [day(a), day(a + len)]; };

async function insert(over) {
  const [ci, co] = window();
  const b = Object.assign({ stay_option: 'entire', check_in: ci, check_out: co, status: 'pending_payment', amount: 525000, pay_ref: REF(), expired: true, name: 'Test Guest' }, over);
  const r = await pool.query(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, currency, deposit, status, notes, email, phone, pay_ref, hold_until)
    VALUES ('website',$1,$2,$3,$4,2,$5,'NGN',100000,$6,'it',$7,'08000000000',$8, now() + ($9 || ' minutes')::interval) RETURNING id`,
    [b.stay_option, b.name, b.check_in, b.check_out, b.amount, b.status, b.email || 'it@example.com', b.pay_ref, b.expired ? '-5' : '30']);
  return Object.assign(b, { id: Number(r.rows[0].id) });
}
const status = async id => (await pool.query('SELECT status FROM bookings WHERE id = $1', [id])).rows[0].status;
const settledCount = async ids => (await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE id = ANY($1) AND status = 'paid'`, [ids])).rows[0].n;
const invites = async ids => (await pool.query('SELECT booking_id FROM guest_invites WHERE booking_id = ANY($1)', [ids])).rows.map(r => Number(r.booking_id));
const emails = () => global.fetch.calls.emails;
const refundMails = () => emails().filter(e => /refund/i.test(e.subject));
async function code(promise) { try { await promise; return null; } catch (e) { return e.code || e.message; } }

before(async () => {
  if (!RUN) return;
  const { Pool, types } = require('pg');
  types.setTypeParser(1082, v => v);   // DATE as 'YYYY-MM-DD' (the application expects text or UTC dates, not local-midnight Date objects)
  raw = new Pool({ connectionString: URL_ENV, max: 12 });
  // N3: ask the server who it is BEFORE anything is written. Read-only.
  const who = await raw.query(`SELECT current_setting('neon.endpoint_id', true) AS ep, current_setting('neon.branch_id', true) AS br`);
  const refusal = GUARD.serverRefusal(who.rows[0], process.env.TEST_DB_ALLOW_NON_NEON === '1');
  if (refusal) { await raw.end(); raw = null; process.exitCode = 1; throw new Error('REFUSING to run: ' + refusal); }
  fingerprintBefore = await fingerprint();
  // Clear schemas left behind by earlier runs that died before cleanup.
  const old = await raw.query(`SELECT nspname FROM pg_namespace WHERE nspname ~ '^tojayd_it_[0-9a-f]{8}$'`);
  for (const r of old.rows) await raw.query(`DROP SCHEMA "${r.nspname}" CASCADE`);
  await raw.query('CREATE EXTENSION IF NOT EXISTS btree_gist SCHEMA public');
  await raw.query(`CREATE SCHEMA ${SCHEMA}`);
  pool = { query: run };
  // The bookings table is created outside this repo; stand in for it with the columns the application uses.
  // id is serial (integer) like production's bookings.id (N8), so the migrations' foreign keys are tested against the real type.
  await pool.query(`CREATE TABLE bookings (id serial PRIMARY KEY, channel text, stay_option text, guest_name text, check_in date, check_out date, guests int,
    amount numeric, currency text, deposit numeric, status text, notes text, link_token text, created_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query('CREATE TABLE site_settings (key text PRIMARY KEY, value text NOT NULL)');   // exists in production already (calendar_key); stand-in for the empty-feed guard
  await pool.query(fs.readFileSync(path.join(ROOT, 'api', '_lib', 'schema.sql'), 'utf8'));
  const dir = path.join(ROOT, 'db', 'migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await pool.query(sql); await pool.query(sql);   // every migration must be re-runnable
  }
  q = async (text, params) => (await pool.query(text, params || [])).rows;
  global.__TOJAYD_DB = q;
  B = require('../../api/_lib/booking');
});
after(async () => {
  delete global.__TOJAYD_DB; delete global.fetch;
  if (!raw) return;
  let leaked = null;
  try {
    await raw.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);   // also runs when before() failed half way
    if (fingerprintBefore !== null && await fingerprint() !== fingerprintBefore) leaked = 'ISOLATION FAILURE: a public application table (bookings, guest_invites, booking_pay_refs or site_settings) changed during the run';
  } finally { await raw.end(); }
  if (leaked) { process.exitCode = 1; throw new Error(leaked); }
});
beforeEach(async () => {
  if (!RUN) return;
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_TO = 'owner@example.com'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
  delete process.env.ICAL_FEEDS; delete process.env.VERCEL_ENV; B._resetFeeds();
  global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
  await pool.query('TRUNCATE guest_invites, booking_pay_refs, bookings, site_settings RESTART IDENTITY CASCADE');
  nextWindow = 0;
});

// A refused run skips every test (the non-zero exit code is already set above), so no test touches the missing pool.
const opts = { skip: SKIP || (!OK && 'refused: TEST_DB_BRANCH_OK=1 is not set') || (URL_REFUSAL ? 'refused by the production URL guard' : false) };

// ---- the constraint itself ----
test('migrations created the constraint and it is house-wide', opts, async () => {
  const r = await pool.query(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'bookings_no_overlap'`);
  assert.equal(r.rows.length, 1);
  assert.ok(!/stay_option/.test(r.rows[0].d), 'stay_option must not be part of the constraint');
});
test('constraint: overlapping paid rows are refused across different stay options', opts, async () => {
  const a = await insert({ status: 'paid', stay_option: 'master' });
  const clash = await insert({ stay_option: 'entire', check_in: a.check_in, check_out: a.check_out });
  assert.equal(await code(pool.query(`UPDATE bookings SET status = 'paid' WHERE id = $1`, [clash.id])), '23P01');
  assert.equal(await status(clash.id), 'pending_payment');
  const inside = await insert({ stay_option: 'two', check_in: shift(a.check_in, 1), check_out: a.check_out });   // overlaps the tail of the first stay
  assert.equal(await code(pool.query(`UPDATE bookings SET status = 'confirmed' WHERE id = $1`, [inside.id])), '23P01');
});
test('constraint: registered and confirmed rows block too, adjacent stays are allowed', opts, async () => {
  const a = await insert({ status: 'registered' });
  // Neighbours are built from the inserted row's own dates, never from fixed days (those can fall inside the moving window).
  const next = await insert({ check_in: a.check_out, check_out: shift(a.check_out, 3) });      // starts the day the first leaves
  assert.equal(await code(pool.query(`UPDATE bookings SET status = 'paid' WHERE id = $1`, [next.id])), null);
  const before = await insert({ check_in: shift(a.check_in, -3), check_out: a.check_in });     // ends the day the first arrives
  assert.equal(await code(pool.query(`UPDATE bookings SET status = 'confirmed' WHERE id = $1`, [before.id])), null);
  const over = await insert({ check_in: a.check_in, check_out: a.check_out });
  assert.equal(await code(pool.query(`UPDATE bookings SET status = 'paid' WHERE id = $1`, [over.id])), '23P01');
});
test('constraint: refund_due, released, cancelled, pending and payment_link rows never clash with a paid row', opts, async () => {
  const a = await insert({ status: 'paid' });
  for (const s of ['refund_due', 'released', 'cancelled', 'pending_payment', 'payment_link']) {
    const r = await insert({ status: s, check_in: a.check_in, check_out: a.check_out });
    assert.equal(await status(r.id), s);
  }
  assert.equal(await settledCount([a.id]), 1);
});

// ---- concurrent confirmations through the real confirm() ----
test('two overlapping settlements in parallel, several rounds: exactly one paid, one refund_due, one invite, one refund alert', opts, async () => {
  for (let round = 0; round < 8; round++) {
    await pool.query('TRUNCATE guest_invites, bookings RESTART IDENTITY CASCADE');
    global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
    const a = await insert({ stay_option: 'entire' });
    const b = await insert({ stay_option: 'master', email: 'b@example.com', check_in: shift(a.check_in, 1), check_out: shift(a.check_out, 1) });
    const [ra, rb] = await Promise.all([B.confirm(q, a.pay_ref), B.confirm(q, b.pay_ref)]);
    const paidCount = [ra, rb].filter(r => r.body && r.body.paid === true).length, refunded = [ra, rb].filter(r => r.body && r.body.refundDue).length;
    assert.equal(paidCount, 1, 'round ' + round); assert.equal(refunded, 1, 'round ' + round);
    assert.equal(await settledCount([a.id, b.id]), 1);
    assert.equal((await invites([a.id, b.id])).length, 1);
    assert.equal(refundMails().length, 1);
  }
});
test('B1 ordering: the higher id settles first and the lower id second; the second is refund_due', opts, async () => {
  const lo = await insert({ email: 'lo@example.com' });
  const hi = await insert({ check_in: lo.check_in, check_out: lo.check_out });
  const qHi = gate(q, PAID), qLo = gate(q, PAID);
  const pHi = B.confirm(qHi, hi.pay_ref), pLo = B.confirm(qLo, lo.pay_ref);
  await Promise.all([qHi.gate.reached, qLo.gate.reached]);
  qHi.gate.release(); const rHi = await pHi;
  qLo.gate.release(); const rLo = await pLo;
  assert.equal(rHi.body.paid, true); assert.equal(rLo.body.refundDue, true);
  assert.equal(await status(hi.id), 'paid'); assert.equal(await status(lo.id), 'refund_due');
  assert.deepEqual(await invites([lo.id, hi.id]), [hi.id]);
  assert.equal(emails().filter(e => e.to === 'lo@example.com').length, 0);
  await B.confirm(q, lo.pay_ref);   // repeat delivery
  assert.equal(refundMails().length, 1);
});
// F5: releasing both gates together makes the two settlement UPDATEs hit the exclusion-constraint check at the same instant, which is when Postgres
// can abort one with a deadlock (40P01) instead of 23P01. confirm() retries it once, so neither call may reject (a rejection is a 500 for the guest),
// and the loser must get the refund reply and the owner alert straight away. Many rounds, so the timing is actually hit.
test('simultaneous release of both gates, many rounds: neither call throws, exactly one paid, the other refund_due with its refund reply, one invite, one refund alert', opts, async () => {
  const ROUNDS = 35;
  for (let round = 0; round < ROUNDS; round++) {
    await pool.query('TRUNCATE guest_invites, bookings RESTART IDENTITY CASCADE');
    global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
    const a = await insert({ email: 'a@example.com' }), b = await insert({ email: 'b@example.com', check_in: a.check_in, check_out: a.check_out });
    const qa = gate(q, PAID), qb = gate(q, PAID);
    const pa = B.confirm(qa, a.pay_ref), pb = B.confirm(qb, b.pay_ref);
    await Promise.all([qa.gate.reached, qb.gate.reached]);
    qa.gate.release(); qb.gate.release();
    const [ra, rb] = await Promise.all([pa, pb]);   // a rejection here is the bug: the guest would see a 500
    const msg = 'round ' + round;
    assert.equal(ra.status, 200, msg); assert.equal(rb.status, 200, msg);
    const rs = [ra, rb], winners = rs.filter(r => r.body.paid === true), losers = rs.filter(r => r.body.refundDue === true);
    assert.equal(winners.length, 1, msg); assert.equal(losers.length, 1, msg);
    const loseRef = winners[0] === ra ? b.pay_ref : a.pay_ref;
    const [winId, loseId] = winners[0] === ra ? [a.id, b.id] : [b.id, a.id];
    assert.deepEqual(losers[0].body, { paid: false, refundDue: true, state: 'refund_due', ref: loseRef }, msg);
    assert.equal(await status(winId), 'paid', msg); assert.equal(await status(loseId), 'refund_due', msg);
    assert.equal(await settledCount([a.id, b.id]), 1, msg);
    assert.deepEqual(await invites([a.id, b.id]), [winId], msg);
    assert.equal(refundMails().length, 1, msg);
  }
});
// F6: with 3 or more settlements released together, a deadlock victim's single retry can hit another deadlock while the others still resolve theirs.
// confirm() now makes up to 5 attempts with a short jittered pause, so no call may reject or answer 503, the losers must all get their refund reply,
// and every owner alert must go out straight away (not wait for a Paystack redelivery).
async function simultaneous(n, rounds) {
  for (let round = 0; round < rounds; round++) {
    await pool.query('TRUNCATE guest_invites, bookings RESTART IDENTITY CASCADE');
    global.fetch = fakeFetch({ verify: { status: 'success', currency: 'NGN', amount: 525000 * 100 } });
    const first = await insert({ email: 'g0@example.com' }), bks = [first];
    for (let i = 1; i < n; i++) bks.push(await insert({ email: `g${i}@example.com`, check_in: first.check_in, check_out: first.check_out }));
    const qs = bks.map(() => gate(q, PAID));
    const ps = bks.map((b, i) => B.confirm(qs[i], b.pay_ref));
    await Promise.all(qs.map(x => x.gate.reached));
    qs.forEach(x => x.gate.release());   // all settlement UPDATEs reach the constraint check at the same instant
    const rs = await Promise.all(ps);    // a rejection here is the bug: the guest would see a 500
    const msg = `${n}-way round ${round}`, ids = bks.map(b => b.id);
    rs.forEach(r => assert.equal(r.status, 200, msg + ': no 503 settlement_pending'));
    const winners = rs.filter(r => r.body.paid === true), losers = rs.filter(r => r.body.refundDue === true);
    assert.equal(winners.length, 1, msg); assert.equal(losers.length, n - 1, msg);
    const wi = rs.indexOf(winners[0]);
    rs.forEach((r, i) => { if (i !== wi) assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: bks[i].pay_ref }, msg); });
    assert.equal(await status(bks[wi].id), 'paid', msg);
    for (let i = 0; i < n; i++) if (i !== wi) assert.equal(await status(bks[i].id), 'refund_due', msg);
    assert.equal(await settledCount(ids), 1, msg);
    assert.deepEqual(await invites(ids), [bks[wi].id], msg);
    assert.equal(refundMails().length, n - 1, msg + ': every refund alert sent immediately, without waiting for a redelivery');
  }
}
test('F6: 3 overlapping settlements released together, many rounds: none throws or answers 503, one paid, two refund_due with their refund reply, one invite, two refund alerts', opts, async () => {
  await simultaneous(3, 30);
});
test('F6: 4 overlapping settlements released together, many rounds: none throws or answers 503, one paid, three refund_due with their refund reply, one invite, three refund alerts', opts, async () => {
  await simultaneous(4, 25);
});
// F6: a real 40P01 with NO overlapping booking. A temporary BEFORE UPDATE trigger (in the private schema) makes the settlement UPDATE wait on an advisory
// lock, after it already holds the row lock. A second connection holds that advisory lock and then updates the same row: a genuine deadlock cycle.
// Postgres aborts the settlement UPDATE (it started waiting first), confirm() retries, and once the other connection finishes the retry succeeds.
test('F6: an unrelated real deadlock (no overlapping booking) is retried and the booking ends paid: 200 paid:true, one invite, no refund alert', opts, async () => {
  const KEY = 1000000 + crypto.randomBytes(2).readUInt16BE(0);   // advisory lock key, small enough that pg_locks.objid is the key itself
  const a = await insert({ email: 'dead@example.com' });
  await pool.query(`CREATE FUNCTION ${SCHEMA}.it_hold_lock() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN PERFORM pg_advisory_xact_lock(${KEY}); END IF;
      RETURN NEW;
    END $f$`);
  await pool.query(`CREATE TRIGGER it_hold_lock BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION ${SCHEMA}.it_hold_lock()`);
  let other = null, otherUpdate = null, attempts = 0;
  try {
    other = await raw.connect();
    await other.query(`BEGIN; SET LOCAL search_path TO ${SCHEMA}, pg_catalog`);
    await other.query(`SELECT pg_advisory_xact_lock(${KEY})`);   // held until this connection commits or rolls back
    const counting = async (t, p) => { if (PAID.test(t)) attempts++; return q(t, p); };
    const settling = B.confirm(counting, a.pay_ref);
    // wait until the settlement UPDATE holds the row lock and is waiting on the advisory lock, then close the cycle from the other side
    for (let i = 0; ; i++) {
      const w = await raw.query('SELECT 1 FROM pg_locks WHERE locktype = $1 AND objid = $2 AND NOT granted', ['advisory', KEY]);
      if (w.rows.length) break;
      assert.ok(i < 200, 'the settlement UPDATE never waited on the advisory lock');
      await new Promise(r => setTimeout(r, 25));
    }
    otherUpdate = other.query('UPDATE bookings SET notes = coalesce(notes, $2) WHERE id = $1', [a.id, 'x']);
    await otherUpdate;   // returns once Postgres has aborted the settlement UPDATE (40P01) and released its row lock
    otherUpdate = null;
    await other.query('COMMIT');   // releases the advisory lock and the row lock: the retry can now go through
    other.release(); other = null;
    const r = await settling;
    assert.equal(r.status, 200); assert.equal(r.body.paid, true);
    assert.ok(attempts >= 2, 'the settlement UPDATE was aborted and retried, attempts: ' + attempts);
    assert.equal(await status(a.id), 'paid');
    assert.deepEqual(await invites([a.id]), [a.id]);
    assert.equal(refundMails().length, 0);
  } finally {
    if (otherUpdate) await otherUpdate.catch(() => {});
    if (other) { await other.query('ROLLBACK').catch(() => {}); other.release(); }
    await pool.query('DROP TRIGGER IF EXISTS it_hold_lock ON bookings');
    await pool.query(`DROP FUNCTION IF EXISTS ${SCHEMA}.it_hold_lock()`);
  }
});
test('B2: a crash after the UPDATE (invite step) then a retry: the retry settles the same booking, the rival stays refunded', opts, async () => {
  const a = await insert(), b = await insert({ check_in: a.check_in, check_out: a.check_out });
  let boom = true;
  const flaky = async (t, p) => { if (boom && /INSERT INTO guest_invites/.test(t)) { boom = false; throw new Error('function timed out'); } return q(t, p); };
  await assert.rejects(B.confirm(flaky, a.pay_ref), /timed out/);
  assert.equal(await status(a.id), 'paid');
  assert.equal((await B.confirm(flaky, b.pay_ref)).body.refundDue, true);
  assert.equal((await B.confirm(flaky, a.pay_ref)).body.paid, true);
  assert.equal(await settledCount([a.id, b.id]), 1);
  assert.deepEqual(await invites([a.id, b.id]), [a.id]);
});
test('H1: released between the read and the UPDATE: refund_due, never paid:true', opts, async () => {
  const a = await insert({ expired: false });
  const g = gate(q, PAID), p = B.confirm(g, a.pay_ref); await g.gate.reached;
  await pool.query(`UPDATE bookings SET status = 'released' WHERE id = $1`, [a.id]);
  g.gate.release();
  const r = await p;
  assert.deepEqual(r.body, { paid: false, refundDue: true, state: 'refund_due', ref: a.pay_ref });
  assert.equal(await status(a.id), 'refund_due');
  assert.equal((await invites([a.id])).length, 0);
  assert.equal(refundMails().length, 1);
});

// ---- H2 against the real table ----
test('H2: pay on the first payment-link reference after a second attempt; an extra payment on the second is flagged once', opts, async () => {
  const token = 'L'.repeat(24);
  const [ci, co] = window();
  const r0 = await pool.query(`INSERT INTO bookings (channel, stay_option, check_in, check_out, amount, currency, status, notes, link_token)
    VALUES ('website','entire',$1,$2,525000,'NGN','payment_link','Payment link',$3) RETURNING id`, [ci, co, token]);
  const id = Number(r0.rows[0].id);
  const go = async () => { const r = await B.startLink(q, { link: token, name: 'Link Guest', email: 'g@example.com', phone: '08000000000', agree: true }, 'https://x.test'); assert.equal(r.status, 200); return r.body.ref; };
  const ref1 = await go(), ref2 = await go();
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM booking_pay_refs WHERE booking_id = $1', [id])).rows[0].n, 2);
  assert.equal((await B.confirm(q, ref1)).body.paid, true);
  assert.equal(await status(id), 'paid');
  assert.equal((await B.confirm(q, ref2)).body.paid, true);
  await B.confirm(q, ref2);
  assert.equal(await status(id), 'paid');
  assert.equal(refundMails().length, 1);
  assert.equal((await invites([id])).length, 1);
});
// ---- one invite per booking (unique index guest_invites_booking_unique) ----
test('the unique index on guest_invites(booking_id) exists and refuses a second invite for a booking', opts, async () => {
  const a = await insert({ status: 'paid' });
  const ins = () => pool.query(`INSERT INTO guest_invites (token, booking_id, stay_option, check_in, check_out) VALUES ($1,$2,'entire',$3,$4)`, [crypto.randomBytes(12).toString('hex'), a.id, a.check_in, a.check_out]);
  assert.equal(await code(ins()), null);
  assert.equal(await code(ins()), '23505');
  const free = () => pool.query(`INSERT INTO guest_invites (token, stay_option, check_in, check_out) VALUES ($1,'entire',$2,$3)`, [crypto.randomBytes(12).toString('hex'), a.check_in, a.check_out]);
  assert.equal(await code(free()), null); assert.equal(await code(free()), null);   // invites with no booking are not limited
});
test('two deliveries of the same paid reference, both paused after reading "no invite": exactly one invite, the same link, one guest email', opts, async () => {
  const a = await insert({ expired: false, email: 'guest@example.com' });
  const INV = /INSERT INTO guest_invites/;
  const g1 = gate(q, INV), g2 = gate(q, INV);
  const p1 = B.confirm(g1, a.pay_ref), p2 = B.confirm(g2, a.pay_ref);
  await Promise.all([g1.gate.reached, g2.gate.reached]);   // both have read "no invite yet"
  g1.gate.release(); g2.gate.release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.body.paid, true); assert.equal(r2.body.paid, true);
  assert.deepEqual(await invites([a.id]), [a.id]);
  assert.equal(r1.body.register, r2.body.register);
  assert.equal(emails().filter(e => e.to === 'guest@example.com').length, 1);
});
test('five parallel deliveries of the same paid reference: exactly one invite', opts, async () => {
  const a = await insert({ expired: false });
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => B.confirm(q, a.pay_ref)));
  assert.ok(rs.every(r => r.body.paid === true));
  assert.deepEqual(await invites([a.id]), [a.id]);
  assert.equal(new Set(rs.map(r => r.body.register)).size, 1);
});

// ---- alert leases ----
test('refund alert lease: a claim that never finished is re-claimed after 10 minutes and sent once; a done alert is never repeated', opts, async () => {
  const a = await insert({ status: 'refund_due' });
  await pool.query(`UPDATE bookings SET refund_alert_sent_at = now() WHERE id = $1`, [a.id]);            // claimed just now, process "died" before sending
  await B.confirm(q, a.pay_ref);
  assert.equal(refundMails().length, 0, 'inside the lease');
  await pool.query(`UPDATE bookings SET refund_alert_sent_at = now() - interval '11 minutes' WHERE id = $1`, [a.id]);
  await Promise.all([B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref)]);
  assert.equal(refundMails().length, 1, 'taken again after the lease, by one caller only');
  assert.ok((await pool.query('SELECT refund_alert_done_at FROM bookings WHERE id = $1', [a.id])).rows[0].refund_alert_done_at);
  await pool.query(`UPDATE bookings SET refund_alert_sent_at = now() - interval '2 hours' WHERE id = $1`, [a.id]);
  await B.confirm(q, a.pay_ref);
  assert.equal(refundMails().length, 1, 'a successful send is never repeated');
});
test('L5: the refund alert is claimed once in the database', opts, async () => {
  const a = await insert({ status: 'released' });
  await Promise.all([B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref)]);
  assert.equal(refundMails().length, 1);
  assert.ok((await pool.query('SELECT refund_alert_sent_at FROM bookings WHERE id = $1', [a.id])).rows[0].refund_alert_sent_at);
});

// ---- N5: rollbacks run twice without error, remove what the migrations added, and the migrations apply again afterwards ----
test('N5: every rollback is re-runnable, undoes its migration, and the migrations can be applied again', opts, async () => {
  const ORDER = ['2026-12-17_bookings_no_overlap', '2026-12-17_booking_pay_refs', '2026-12-17b_guest_invites_unique_booking',
    '2026-12-17_refund_alert_sent', '2026-12-17b_alert_leases', '2026-12-17c_confirmation_sent'];
  const read = (dir, f) => fs.readFileSync(path.join(ROOT, 'db', dir, f), 'utf8');
  for (const m of ORDER.slice().reverse()) { const sql = read('rollbacks', m + '.rollback.sql'); await pool.query(sql); await pool.query(sql); }
  const has = async sqlText => (await pool.query(sqlText)).rows.length;
  assert.equal(await has(`SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'`), 0);
  assert.equal(await has(`SELECT to_regclass('booking_pay_refs') AS t WHERE to_regclass('booking_pay_refs') IS NOT NULL`), 0);
  assert.equal(await has(`SELECT 1 FROM pg_indexes WHERE indexname = 'guest_invites_booking_unique' AND schemaname = current_schema()`), 0);
  assert.equal(await has(`SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'bookings' AND column_name IN ('refund_alert_sent_at','refund_alert_done_at','confirmation_sent_at','confirmation_done_at')`), 0);
  for (const m of ORDER) await pool.query(read('migrations', m + '.sql'));   // restore for the tests that follow
  assert.equal(await has(`SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'`), 1);
});

// ---- empty-feed guard: the site_settings state and alert lease against real SQL ----
test('empty feed: nights are saved under a hashed key, a cold instance sees the feed as suspect, and the alert goes out once across instances', opts, async () => {
  const FEED = 'https://feed.test/integration.ics', n1 = shift(new Date().toISOString().slice(0, 10), 30), n2 = shift(n1, 2);
  const cal = ev => ['BEGIN:VCALENDAR', 'VERSION:2.0'].concat(...ev.map(([s, e]) => ['BEGIN:VEVENT', 'DTSTART;VALUE=DATE:' + s.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + e.replace(/-/g, ''), 'END:VEVENT'])).concat('END:VCALENDAR').join('\r\n');
  process.env.ICAL_FEEDS = FEED;
  const real = Date.now; let skew = 0; Date.now = () => real() + skew;
  try {
    global.fetch = fakeFetch({ feeds: { [FEED]: cal([[n1, n2]]) } }); B._resetFeeds();
    assert.ok((await B.blockedNights(q)).set.has(n1));
    const keys = (await pool.query('SELECT key, value FROM site_settings')).rows;
    assert.ok(keys.some(k => /^feed_nights:[0-9a-f]{16}$/.test(k.key)));
    assert.ok(!JSON.stringify(keys).includes('feed.test'), 'the URL is never stored');
    const alertMails = [];
    for (let i = 0; i < 3; i++) {   // three cold instances in a row, each reading an empty calendar
      skew += 6 * 60e3; B._resetFeeds(); global.fetch = fakeFetch({ feeds: { [FEED]: cal([]) } });
      const v = await B.blockedNights(q);
      assert.ok(v.set.has(n1) && v.suspect.has(n1), 'previous night stays blocked and is suspect');
      alertMails.push(...global.fetch.calls.emails.filter(e => /calendar/i.test(e.subject)));
    }
    assert.equal(alertMails.length, 1, 'one alert across all instances');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM site_settings WHERE key LIKE 'feed_alert:%' AND value LIKE 'done:%'")).rows[0].n, 1, 'one done alert lease');
  } finally { Date.now = real; delete process.env.ICAL_FEEDS; B._resetFeeds(); }
});

// ---- N2: the confirmation emails (owner alert + guest email) as one lease on bookings.confirmation_sent_at / confirmation_done_at ----
const ownerMails = () => emails().filter(e => e.to === 'owner@example.com' && /New paid booking/.test(e.subject));
const guestMails = to => emails().filter(e => e.to === to && /confirmed/.test(e.subject));
const doneAt = async id => (await pool.query('SELECT confirmation_sent_at, confirmation_done_at FROM bookings WHERE id = $1', [id])).rows[0];
test('N2: a paid booking sends one owner alert and one guest email, marks them done, and concurrent deliveries do not double-send', opts, async () => {
  const a = await insert({ expired: false, email: 'guest@example.com' });
  const rs = await Promise.all([1, 2, 3, 4].map(() => B.confirm(q, a.pay_ref)));
  assert.ok(rs.every(r => r.body.paid === true));
  assert.equal(ownerMails().length, 1); assert.equal(guestMails('guest@example.com').length, 1);
  assert.ok((await doneAt(a.id)).confirmation_done_at);
  await B.confirm(q, a.pay_ref); assert.equal(ownerMails().length, 1);
});
test('N2: a crash after "paid" is repaired by the retry, once', opts, async () => {
  const a = await insert({ expired: false, email: 'guest@example.com' });
  let boom = true;
  const flaky = async (t, p) => { if (boom && /INSERT INTO guest_invites/.test(t)) { boom = false; throw new Error('function timed out'); } return q(t, p); };
  await assert.rejects(B.confirm(flaky, a.pay_ref), /timed out/);
  assert.equal(emails().length, 0);
  await B.confirm(q, a.pay_ref); await B.confirm(q, a.pay_ref);
  assert.equal(ownerMails().length, 1); assert.equal(guestMails('guest@example.com').length, 1);
});
test('N2: a lease claimed 11 minutes ago is taken again by exactly one of several callers', opts, async () => {
  const a = await insert({ status: 'paid', email: 'guest@example.com' });
  await pool.query('UPDATE bookings SET paid_at = now(), confirmation_sent_at = now() WHERE id = $1', [a.id]);
  await B.confirm(q, a.pay_ref); assert.equal(ownerMails().length, 0, 'inside the lease');
  await pool.query("UPDATE bookings SET confirmation_sent_at = now() - interval '11 minutes' WHERE id = $1", [a.id]);
  await Promise.all([B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref), B.confirm(q, a.pay_ref)]);
  assert.equal(ownerMails().length, 1);
});
test('N2: the cron backfill sends only for website bookings paid in the last 7 days, never refund_due or older rows', opts, async () => {
  const recent = await insert({ status: 'paid', email: 'recent@example.com' }), old = await insert({ status: 'paid', email: 'old@example.com' });
  const refund = await insert({ status: 'refund_due', email: 'refund@example.com' }), doneAlready = await insert({ status: 'paid', email: 'done@example.com' });
  await pool.query("UPDATE bookings SET paid_at = now() - interval '1 day' WHERE id = ANY($1)", [[recent.id, refund.id, doneAlready.id]]);
  await pool.query("UPDATE bookings SET paid_at = now() - interval '9 days' WHERE id = $1", [old.id]);
  await pool.query('UPDATE bookings SET confirmation_sent_at = now(), confirmation_done_at = now() WHERE id = $1', [doneAlready.id]);
  assert.equal(await B.backfillConfirmations(q), 1);
  assert.equal(guestMails('recent@example.com').length, 1);
  assert.equal(emails().filter(e => ['old@example.com', 'refund@example.com', 'done@example.com'].includes(e.to)).length, 0);
  assert.equal(await B.backfillConfirmations(q), 0);
});
test('N2: the migration backfills existing paid rows as done (no re-send on deploy) and a re-run never marks a pending one done', opts, async () => {
  const sql = fs.readFileSync(path.join(ROOT, 'db', 'migrations', '2026-12-17c_confirmation_sent.sql'), 'utf8');
  await pool.query('ALTER TABLE bookings DROP COLUMN confirmation_sent_at, DROP COLUMN confirmation_done_at');   // the state before the migration
  const old = await insert({ status: 'paid' }), unpaid = await insert({ status: 'pending_payment' });
  await pool.query("UPDATE bookings SET paid_at = now() - interval '2 days' WHERE id = $1", [old.id]);
  await pool.query(sql);
  const r = await doneAt(old.id);
  assert.ok(r.confirmation_done_at && r.confirmation_sent_at, 'existing paid row marked done');
  assert.equal((await doneAt(unpaid.id)).confirmation_done_at, null, 'an unpaid row is untouched');
  const fresh = await insert({ status: 'paid' });                      // paid after the migration, confirmation still pending
  await pool.query(sql);                                               // re-run
  assert.equal((await doneAt(fresh.id)).confirmation_done_at, null, 're-running the migration does not mark a pending confirmation done');
});
