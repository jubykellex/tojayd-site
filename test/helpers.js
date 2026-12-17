'use strict';
// Test stand-ins: an in-memory bookings "database" and a fake fetch. No network, no real database.
const iso = d => d.toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));
const ds = v => String(v).slice(0, 10);

function fakeDb(state) {
  state.bookings = state.bookings || []; state.invites = state.invites || []; state.sql = [];
  const find = id => state.bookings.find(b => b.id === id);
  const blocking = b => ['paid', 'confirmed', 'registered'].includes(b.status) || (b.status === 'pending_payment' && b.hold_until > Date.now());
  let nextId = 100;
  return async function q(text, p = []) {
    state.sql.push(text);
    if (/FROM bookings WHERE pay_ref = \$1/.test(text)) return state.bookings.filter(b => b.pay_ref === p[0]).map(b => ({ ...b }));
    if (/FROM bookings WHERE link_token = \$1/.test(text)) return state.bookings.filter(b => b.link_token === p[0]).map(b => ({ ...b }));
    if (/SELECT check_in::text AS a, check_out::text AS b FROM bookings/.test(text))
      return state.bookings.filter(b => blocking(b) && b.id !== p[0]).map(b => ({ a: ds(b.check_in), b: ds(b.check_out) }));
    if (/SELECT id, check_in::text AS a, check_out::text AS b FROM bookings/.test(text))
      return state.bookings.filter(b => blocking(b)).map(b => ({ id: b.id, a: ds(b.check_in), b: ds(b.check_out) }));
    if (/SELECT count\(\*\)::int AS n FROM bookings/.test(text)) return [{ n: 0 }];
    if (/SELECT 1 FROM bookings WHERE id < \$1/.test(text))
      return state.bookings.filter(b => b.id < p[0] && blocking(b) && ds(b.check_in) < p[2] && ds(b.check_out) > p[1]).map(() => ({ one: 1 }));
    if (/INSERT INTO bookings/.test(text)) {
      const row = { id: nextId++, channel: 'website', stay_option: p[0], guest_name: p[1], check_in: p[2], check_out: p[3], guests: p[4], amount: p[5],
        deposit: p[6], status: 'pending_payment', notes: p[7], email: p[8], phone: p[9], pay_ref: p[10], hold_until: Date.now() + 30 * 60e3 };
      state.bookings.push(row); return [{ id: row.id }];
    }
    if (/SELECT id, paid_at FROM bookings/.test(text))   // paid-type bookings overlapping [p[1], p[2]), excluding p[0]
      return state.bookings.filter(b => b.id !== p[0] && ['paid', 'confirmed', 'registered'].includes(b.status) && ds(b.check_in) < p[2] && ds(b.check_out) > p[1]).map(b => ({ id: b.id, paid_at: b.paid_at || null }));
    if (/UPDATE bookings SET status = 'refund_due'.*AND status = 'paid'/s.test(text)) {   // demote a just-settled booking
      const b = find(p[0]); if (!b || b.status !== 'paid') return [];
      b.status = 'refund_due'; b.notes = (b.notes || '') + p[1]; return [{ id: b.id }];
    }
    if (/UPDATE bookings SET status = 'refund_due'/.test(text)) {
      const b = find(p[0]); if (!b || ['paid', 'refund_due'].includes(b.status)) return [];
      b.status = 'refund_due'; b.paid_at = new Date(); b.notes = (b.notes || '') + p[1]; return [{ id: b.id }];
    }
    if (/UPDATE bookings SET status = 'paid'/.test(text)) {
      const b = find(p[0]); if (!b || ['paid', 'refund_due', 'released', 'cancelled'].includes(b.status)) return [];
      b.status = 'paid'; b.paid_at = new Date(); return [{ id: b.id, paid_at: b.paid_at }];
    }
    if (/UPDATE bookings SET status = 'released'/.test(text)) { const b = find(p[0]); if (b) b.status = 'released'; return []; }
    if (/UPDATE bookings SET notes = coalesce/.test(text)) { const b = find(p[0]); b.notes = (b.notes || '') + p[1]; return []; }
    if (/SELECT status FROM bookings WHERE id = \$1/.test(text)) return [{ status: find(p[0]).status }];
    if (/UPDATE bookings SET pay_ref/.test(text)) { const b = find(p[0]); Object.assign(b, { pay_ref: p[1], email: p[2], phone: p[3], guest_name: p[4] }); return []; }
    if (/SELECT token FROM guest_invites/.test(text)) return state.invites.filter(i => i.booking_id === p[0]).map(i => ({ token: i.token }));
    if (/INSERT INTO guest_invites/.test(text)) { state.invites.push({ token: p[0], booking_id: p[1] }); return []; }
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
