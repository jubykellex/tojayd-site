'use strict';
// Test stand-ins: an in-memory bookings "database" and a fake fetch. No network, no real database.
const iso = d => d.toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));
const ds = v => String(v).slice(0, 10);

function fakeDb(state) {
  state.bookings = state.bookings || []; state.invites = state.invites || []; state.sql = [];
  const find = id => state.bookings.find(b => b.id === id);
  const blocking = b => ['paid', 'confirmed', 'registered'].includes(b.status) || (b.status === 'pending_payment' && b.hold_until > Date.now());
  const SETTLED = ['paid', 'confirmed', 'registered'];
  let nextId = 100;
  return async function q(text, p = []) {
    state.sql.push(text);
    // N1 runtime guard: does bookings_no_overlap exist? Present unless state.noConstraint; state.constraintCheckFails simulates a failing lookup.
    if (/FROM pg_constraint WHERE conname = 'bookings_no_overlap'/.test(text)) {
      state.guardChecks = (state.guardChecks || 0) + 1;
      if (state.constraintCheckFails) throw new Error('connection terminated');
      return state.noConstraint ? [] : [{ one: 1 }];
    }
    if (/FROM bookings WHERE pay_ref = \$1/.test(text)) return state.bookings.filter(b => b.pay_ref === p[0]).map(b => ({ ...b }));
    if (/FROM bookings WHERE link_token = \$1/.test(text)) return state.bookings.filter(b => b.link_token === p[0]).map(b => ({ ...b }));
    if (/FROM calendar_blocks/.test(text)) {
      if (state.noBlocksTable) { const e = new Error('relation "calendar_blocks" does not exist'); e.code = '42P01'; throw e; }
      return (state.blocks || []).filter(b => !b.released_at).map(b => ({ id: b.id, a: ds(b.check_in), b: ds(b.check_out), check_in: ds(b.check_in), check_out: ds(b.check_out) }));
    }
    if (/SELECT check_in::text AS a, check_out::text AS b FROM bookings/.test(text))
      return state.bookings.filter(b => blocking(b) && b.id !== p[0]).map(b => ({ a: ds(b.check_in), b: ds(b.check_out) }));
    if (/SELECT id, check_in::text AS a, check_out::text AS b FROM bookings/.test(text))
      return state.bookings.filter(b => blocking(b)).map(b => ({ id: b.id, a: ds(b.check_in), b: ds(b.check_out) }));
    if (/SELECT count\(\*\)::int AS n FROM bookings/.test(text)) return [{ n: 0 }];
    if (/SELECT 1 FROM bookings WHERE id < \$1/.test(text))
      return state.bookings.filter(b => b.id < p[0] && blocking(b) && ds(b.check_in) < p[2] && ds(b.check_out) > p[1]).map(() => ({ one: 1 }));
    // F6 fallback: is there an already-settled stay overlapping ours? Same predicate as the constraint below: id <> $1, settled statuses, [check_in, check_out), house-wide.
    if (/SELECT 1 FROM bookings\s+WHERE id <> \$1/.test(text) && /daterange\(check_in, check_out, '\[\)'\) && daterange\(\$2::date, \$3::date, '\[\)'\)/.test(text)) {
      if (state.overlapLookupError) throw state.overlapLookupError;
      return state.bookings.filter(o => o.id !== p[0] && SETTLED.includes(o.status) && ds(o.check_in) < ds(p[2]) && ds(o.check_out) > ds(p[1])).slice(0, 1).map(() => ({ '?column?': 1 }));
    }
    if (/INSERT INTO bookings/.test(text)) {
      const row = { id: nextId++, channel: 'website', stay_option: p[0], guest_name: p[1], check_in: p[2], check_out: p[3], guests: p[4], amount: p[5],
        deposit: p[6], status: 'pending_payment', notes: p[7], email: p[8], phone: p[9], pay_ref: p[10], hold_until: Date.now() + 30 * 60e3 };
      state.bookings.push(row); return [{ id: row.id }];
    }
    if (/UPDATE bookings SET status = 'refund_due'/.test(text)) {
      const b = find(p[0]); if (!b || SETTLED.concat('refund_due').includes(b.status)) return [];
      b.status = 'refund_due'; b.paid_at = new Date(); b.notes = (b.notes || '') + p[1]; if (p[2]) b.pay_ref = p[2]; return [{ id: b.id }];
    }
    if (/UPDATE bookings SET status = 'paid'/.test(text)) {
      const b = find(p[0]); if (!b || SETTLED.concat('refund_due', 'released', 'cancelled').includes(b.status)) return [];
      if (state.beforePaid) state.beforePaid(b);
      // The database exclusion constraint bookings_no_overlap: house-wide (any stay option), paid/confirmed/registered only, [check_in, check_out).
      if (!state.noConstraint && state.bookings.some(o => o.id !== b.id && SETTLED.includes(o.status) && ds(o.check_in) < ds(b.check_out) && ds(o.check_out) > ds(b.check_in))) {
        const e = new Error('conflicting key value violates exclusion constraint "bookings_no_overlap"'); e.code = '23P01'; e.constraint = 'bookings_no_overlap'; throw e;
      }
      b.status = 'paid'; b.paid_at = new Date(); if (p[1]) b.pay_ref = p[1]; return [{ id: b.id }];
    }
    // Alert claims are leases: state.skewMs moves the fake database clock forward (a crashed claim becomes re-claimable after 10 minutes).
    const nowMs = () => Date.now() + (state.skewMs || 0);
    const noDone = col => { if (state.noDoneColumn) { const e = new Error(`column "${col}" does not exist`); e.code = '42703'; throw e; } };
    const leaseFree = (claimed, done) => !done && (!claimed || claimed < nowMs() - 10 * 60e3);
    if (/UPDATE bookings SET refund_alert_sent_at = now\(\)/.test(text)) {
      if (state.noAlertColumn) { const e = new Error('column "refund_alert_sent_at" does not exist'); e.code = '42703'; throw e; }
      const b = find(p[0]);
      if (/refund_alert_done_at/.test(text)) {
        noDone('refund_alert_done_at');
        if (!b || b.status !== 'refund_due' || !leaseFree(b.refund_alert_sent_at, b.refund_alert_done_at)) return [];
      } else if (!b || b.status !== 'refund_due' || b.refund_alert_sent_at) return [];
      b.refund_alert_sent_at = nowMs(); return [{ id: b.id }];
    }
    if (/UPDATE bookings SET refund_alert_sent_at = NULL/.test(text)) { const b = find(p[0]); if (b) b.refund_alert_sent_at = null; return []; }
    if (/UPDATE bookings SET refund_alert_done_at = now\(\)/.test(text)) { noDone('refund_alert_done_at'); const b = find(p[0]); if (b) b.refund_alert_done_at = nowMs(); return []; }
    // site_settings key/value store (empty-feed guard: hashed feed id -> last nights, and its alert lease). state.noSettings = table unavailable (42P01).
    if (/site_settings/.test(text) && !/'calendar_key'/.test(text)) {
      if (state.noSettings) { const e = new Error('relation "site_settings" does not exist'); e.code = '42P01'; throw e; }
      const kv = state.settings = state.settings || new Map();
      state.settingsSql = (state.settingsSql || []).concat(text);
      if (/^\s*SELECT value FROM site_settings WHERE key = \$1/.test(text)) return kv.has(p[0]) ? [{ value: kv.get(p[0]) }] : [];
      if (/^\s*DELETE FROM site_settings/.test(text)) { kv.delete(p[0]); return []; }
      if (/^\s*UPDATE site_settings SET value = \$2 WHERE key = \$1/.test(text)) { if (kv.has(p[0])) kv.set(p[0], p[1]); return []; }
      if (/RETURNING key/.test(text)) {   // lease claim: insert, or take over a claim older than the lease (p[2] = cutoff in ms)
        const cur = kv.get(p[0]);
        if (cur === undefined || (cur.startsWith('claim:') && Number(cur.slice(6)) < p[2])) { kv.set(p[0], p[1]); return [{ key: p[0] }]; }
        return [];
      }
      if (/^\s*INSERT INTO site_settings/.test(text)) { kv.set(p[0], p[1]); return []; }
    }
    // N2 confirmation lease (migration 2026-12-17c_confirmation_sent.sql): confirmation_sent_at = claim time, confirmation_done_at = both emails out.
    // state.noConfirmationColumns = migration not applied (42703 on any statement that names them); state.failDoneMark = the done write fails.
    if (/confirmation_(sent|done)_at/.test(text)) {
      if (state.noConfirmationColumns) { const e = new Error('column "confirmation_sent_at" does not exist'); e.code = '42703'; throw e; }
      if (/^\s*SELECT \* FROM bookings WHERE channel = 'website'/.test(text)) {   // the cleanup cron's backfill query
        const cut = nowMs() - 7 * 864e5;
        return state.bookings.filter(b => b.channel === 'website' && SETTLED.includes(b.status) && b.paid_at && +new Date(b.paid_at) > cut && /^TJW-/.test(b.pay_ref || '')
          && leaseFree(b.confirmation_sent_at, b.confirmation_done_at)).map(b => ({ ...b }));
      }
      const b = find(p[0]);
      if (/SET confirmation_sent_at = now\(\)/.test(text)) {
        if (!b || !SETTLED.includes(b.status)) return [];
        if (/confirmation_done_at IS NULL/.test(text) ? !leaseFree(b.confirmation_sent_at, b.confirmation_done_at) : b.confirmation_sent_at) return [];
        b.confirmation_sent_at = nowMs(); return [{ id: b.id }];
      }
      if (/SET confirmation_sent_at = NULL/.test(text)) { if (b) b.confirmation_sent_at = null; return []; }
      if (/SET confirmation_done_at = now\(\)/.test(text)) { if (state.failDoneMark) throw new Error('write failed'); if (b) b.confirmation_done_at = nowMs(); return []; }
    }
    if (/UPDATE bookings SET status = 'released'/.test(text)) { const b = find(p[0]); if (b) b.status = 'released'; return []; }
    if (/UPDATE bookings SET notes = coalesce/.test(text)) { const b = find(p[0]); b.notes = (b.notes || '') + p[1]; return []; }
    if (/SELECT status, pay_ref FROM bookings WHERE id = \$1/.test(text)) { if (state.beforeReread) state.beforeReread(find(p[0])); const b = find(p[0]); return [{ status: b.status, pay_ref: b.pay_ref }]; }
    const noTable = () => { const e = new Error('relation "booking_pay_refs" does not exist'); e.code = '42P01'; return e; };
    if (/INSERT INTO booking_pay_refs/.test(text)) {
      if (state.noPayRefsTable) throw noTable();
      state.payRefs = state.payRefs || []; if (!state.payRefs.some(r => r.ref === p[0])) state.payRefs.push({ ref: p[0], booking_id: p[1], duplicate_flagged_at: null }); return [];
    }
    if (/FROM booking_pay_refs/.test(text) && /JOIN bookings/.test(text)) {
      if (state.noPayRefsTable) throw noTable();
      const r = (state.payRefs || []).find(x => x.ref === p[0]); const b = r && find(r.booking_id); return b ? [{ ...b }] : [];
    }
    if (/UPDATE booking_pay_refs SET duplicate_flagged_at = now\(\)/.test(text)) {
      const r = (state.payRefs || []).find(x => x.ref === p[0]);
      if (/duplicate_alert_done_at/.test(text)) { noDone('duplicate_alert_done_at'); if (!r || !leaseFree(r.duplicate_flagged_at, r.duplicate_alert_done_at)) return []; }
      else if (!r || r.duplicate_flagged_at) return [];
      r.duplicate_flagged_at = nowMs(); return [{ ref: r.ref }];
    }
    if (/UPDATE booking_pay_refs SET duplicate_flagged_at = NULL/.test(text)) { const r = (state.payRefs || []).find(x => x.ref === p[0]); if (r) r.duplicate_flagged_at = null; return []; }
    if (/UPDATE booking_pay_refs SET duplicate_alert_done_at = now\(\)/.test(text)) { noDone('duplicate_alert_done_at'); const r = (state.payRefs || []).find(x => x.ref === p[0]); if (r) r.duplicate_alert_done_at = nowMs(); return []; }
    if (/UPDATE bookings SET pay_ref/.test(text)) { const b = find(p[0]); Object.assign(b, { pay_ref: p[1], email: p[2], phone: p[3], guest_name: p[4] }); return []; }
    if (/SELECT token FROM guest_invites/.test(text)) return state.invites.filter(i => i.booking_id === p[0]).map(i => ({ token: i.token }));
    if (/INSERT INTO guest_invites/.test(text)) {
      // Unique index guest_invites(booking_id) WHERE booking_id IS NOT NULL (migration 2026-12-17b_guest_invites_unique_booking.sql).
      // With ON CONFLICT DO NOTHING the second insert does nothing; a plain INSERT would raise 23505. state.noInviteIndex = migration not applied yet.
      if (!state.noInviteIndex && state.invites.some(i => i.booking_id === p[1])) {
        if (/ON CONFLICT DO NOTHING/.test(text)) return [];
        const e = new Error('duplicate key value violates unique constraint'); e.code = '23505'; throw e;
      }
      state.invites.push({ token: p[0], booking_id: p[1] }); return [];
    }
    throw new Error('fakeDb: unexpected SQL: ' + text.slice(0, 80));
  };
}

const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });

// Fake fetch routed by URL. opts.verify: Paystack verify data. opts.feeds: { url: icsText | Error | { status } }
function fakeFetch(opts = {}) {
  const calls = { paystack: [], emails: [], feeds: [] };
  const f = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith('https://api.paystack.co')) {
      calls.paystack.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (url.includes('/transaction/verify/')) return json({ status: true, data: opts.verify || {} });
      return json({ status: true, data: { authorization_url: 'https://checkout.paystack.test/x' } });
    }
    if (url.startsWith('https://api.resend.com')) { const b = JSON.parse(init.body); calls.emails.push({ to: b.to[0], subject: b.subject, html: b.html }); return json({ id: 'e' }); }
    calls.feeds.push(url);
    const r = (opts.feeds || {})[url];
    if (r instanceof Error) throw r;
    if (r && typeof r === 'object') return { ok: false, status: r.status, text: async () => '' };
    return { ok: true, status: 200, text: async () => (r == null ? '' : r) };
  };
  f.calls = calls; return f;
}

function freshBooking(over) {
  return Object.assign({ id: 1, channel: 'website', stay_option: 'entire', guest_name: 'Test Guest', email: 'g@example.com', phone: '08000000000',
    check_in: plus(30), check_out: plus(33), amount: 525000, deposit: 100000, status: 'pending_payment', notes: 'Website booking, 3 nights',
    pay_ref: 'TJW-AAAAAAAAAAAA', hold_until: Date.now() + 1e6 }, over);
}
module.exports = { fakeDb, fakeFetch, freshBooking, plus, iso };
