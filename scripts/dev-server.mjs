#!/usr/bin/env node
// Local preview of the admin portal for development and screenshots. NOT deployed (see .vercelignore).
// Uses an in-process throwaway Postgres (PGlite) with synthetic data. It never reads DATABASE_URL and never touches Neon.
//   node scripts/dev-server.mjs   ->  http://localhost:4010/admin/   password: dev-password-123
import http from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const { makeDb } = require('../test/helpers/app.js');

process.env.NODE_ENV = 'development';
process.env.VERCEL_ENV = process.env.VERCEL_ENV || 'preview';            // shows the Preview banner
process.env.ADMIN_PASSWORD = 'dev-password-123';
process.env.PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || 'sk_test_local_dev_only';
delete process.env.DATABASE_URL;

const q = await makeDb();
global.__TOJAYD_DB = q;

// ---- synthetic seed ----
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const orgs = [['Lekki Relocation Partners', 'agent', 'A', 'Ada Okafor', 'ada@lekki-relocation.example.invalid', '+2348000000101', 'qualified', -1], ['Harbour Film Services', 'film_production', 'A', 'Tunde Bello', 'tunde@harbour-film.example.invalid', '+2348000000102', 'replied', -2],
  ['Atlantic Corporate Housing', 'corporate', 'B', 'Chioma Eze', 'chioma@atlantic-housing.example.invalid', '+2348000000103', 'sent', -4], ['Northgate Expat Network', 'expat', 'B', 'Sam Hartley', 'sam@northgate.example.invalid', '+2348000000104', 'drafted', -6],
  ['Sangotedo Diaspora Club', 'diaspora', 'C', 'Ngozi Adams', 'ngozi@diaspora-club.example.invalid', '+2348000000105', 'new', -9], ['Marina Events Co', 'other', 'C', 'Femi Thomas', 'femi@marina-events.example.invalid', '+2348000000106', 'hold', -12],
  ['Victoria Island Stays', 'agent', 'A', 'Kemi Ade', 'kemi@vi-stays.example.invalid', '+2348000000107', 'new', -1], ['Eko Relocations', 'relocation', 'B', 'Femi Ojo', 'femi@eko-relocations.example.invalid', '+2348000000108', 'sent', -3], ['Bounce Test Ltd', 'other', 'C', 'Old Contact', 'old@bounce-test.example.invalid', '+2348000000109', 'bounced', -20]];
for (const [org, seg, pri, contact, email, phone, stage, touch] of orgs) {
  const o = (await q(`INSERT INTO crm.organisations (name, name_norm, segment) VALUES ($1,$2,$3) RETURNING id`, [org, org.toLowerCase().replace(/[^a-z0-9 ]/g, ''), seg]))[0].id;
  const c = (await q(`INSERT INTO crm.contacts (organisation_id, full_name, email, email_norm, phone_e164) VALUES ($1,$2,$3,$3,$4) RETURNING id`, [o, contact, email, phone]))[0].id;
  const l = (await q(`INSERT INTO crm.leads (organisation_id, contact_id, stage, segment, priority, channel, fit_notes, next_follow_up_on, last_touch_at) VALUES ($1,$2,$3,$4,$5,'WhatsApp','Synthetic fit note for local preview.', $6, now() + ($7 || ' days')::interval) RETURNING id`, [o, c, stage, seg, pri, day(touch === -1 ? -1 : 3), String(touch)]))[0].id;
  await q(`INSERT INTO crm.activities (entity_type, entity_id, kind, summary) VALUES ('lead',$1,'lead_created','Lead created'), ('lead',$1,'note','Spoke about December and January dates')`, [l]);
}
const bk = (stay, name, a, b, status, extra = []) => q(`INSERT INTO bookings (channel, stay_option, guest_name, check_in, check_out, guests, amount, status, hold_until, link_token) VALUES ('website',$1,$2,$3,$4,2,$5,$6,$7,$8)`, [stay, name, day(a), day(b), 525000, status, status === 'pending_payment' ? new Date(Date.now() + 36e5) : null, extra[0] || null]);
await bk('entire', 'Sample Guest One', 3, 6, 'paid'); await bk('entire', 'Sample Guest Two', 9, 12, 'registered'); await bk('entire', 'Sample Hold', 15, 18, 'pending_payment', ['seed-token-aaaaaaaaaaaa']);
await q(`INSERT INTO public.calendar_blocks (check_in, check_out, block_type, notes) VALUES ($1,$2,'maintenance','Solar check')`, [day(21), day(23)]);
await q(`INSERT INTO guest_invites (token, stay_option, channel, check_in, check_out, guest_name_hint, status, created_by, details, signed_name, signed_at) VALUES ('seedtokenseedtokenseed1','entire','direct',$1,$2,'Sample Guest One','submitted','owner',$3::jsonb,'Sample Guest One', now())`,
  [day(3), day(6), JSON.stringify({ name: 'Sample Guest One', ng: 'yes', dob: '1990-01-01', phone: '+2348000000201', email: 'guest@example.invalid', address: '1 Example Street', adults: 2, children: 0, visitors: 'no', purpose: 'Leisure', ecName: 'Example Contact', ecPhone: '+2348000000202' })]);
await q(`INSERT INTO crm.saved_views (object_type, name, view_kind, filters, pinned) VALUES ('leads','Priority A agents','table','{"priority":"A","segment":"agent"}', true)`);

// ---- http ----
const handlers = { admin: require('../api/admin.js'), guest: require('../api/guest.js'), availability: require('../api/availability.js'), pay: require('../api/pay.js'), document: require('../api/document.js') };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = /^\/api\/(\w+)\/?$/.exec(url.pathname);
  if (m && handlers[m[1]]) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = undefined; }
    return handlers[m[1]](req, res);
  }
  let p = url.pathname === '/admin' ? '/admin/' : url.pathname;
  if (p.endsWith('/')) p += 'index.html';
  const file = normalize(join(root, p));
  if (!file.startsWith(root) || /\/(api|test|scripts|node_modules|admin-app)\//.test(p)) { res.statusCode = 404; return res.end('not found'); }
  try { const data = await readFile(file); res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream'); res.end(data); }
  catch { res.statusCode = 404; res.end('not found'); }
}).listen(4010, () => console.log('Admin preview: http://localhost:4010/admin/  (password dev-password-123, synthetic data, throwaway database)'));
