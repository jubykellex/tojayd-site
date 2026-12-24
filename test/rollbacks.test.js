'use strict';
// N5: every migration has a re-runnable rollback in db/rollbacks/, and the deploy runbook repeats each one word for word, in reverse apply order.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..'), MIG = path.join(ROOT, 'db', 'migrations'), RB = path.join(ROOT, 'db', 'rollbacks');
// The production apply order from docs/deploy-runbook-booking-safety.md (alert_leases must come after pay_refs and refund_alert_sent).
const APPLY_ORDER = ['2026-12-17_bookings_no_overlap', '2026-12-17_booking_pay_refs', '2026-12-17b_guest_invites_unique_booking',
  '2026-12-17_refund_alert_sent', '2026-12-17b_alert_leases', '2026-12-17c_confirmation_sent', '20261223_phase1_booking_automation', '20261223_turnover_checks', '20261223_portal_users', '20261224_ops_portal'];
const migrations = fs.readdirSync(MIG).filter(f => f.endsWith('.sql')).map(f => f.replace(/\.sql$/, ''));
const runbookPath = path.join(ROOT, 'docs', 'deploy-runbook-booking-safety.md');
const runbook = fs.existsSync(runbookPath) ? fs.readFileSync(runbookPath, 'utf8') : '';
const rollbackSql = name => fs.readFileSync(path.join(RB, name + '.rollback.sql'), 'utf8');
// The statements only: comment lines and blank lines removed, so the runbook copy can be compared exactly.
const body = sql => sql.split('\n').filter(l => l.trim() && !l.trim().startsWith('--')).join('\n').trim();

test('the documented apply order covers every migration exactly once', () => {
  assert.deepEqual(APPLY_ORDER.slice().sort(), migrations.slice().sort());
});
test('every migration has a rollback named <migration>.rollback.sql, and there are no orphans', () => {
  for (const m of migrations) assert.ok(fs.existsSync(path.join(RB, m + '.rollback.sql')), 'missing rollback for ' + m);
  for (const f of fs.readdirSync(RB)) assert.ok(migrations.includes(f.replace(/\.rollback\.sql$/, '')), 'orphan rollback ' + f);
});
test('rollbacks are re-runnable and careful: every DROP uses IF EXISTS; no extension, row delete or unexpected table is dropped', () => {
  for (const m of migrations) {
    const sql = body(rollbackSql(m));
    assert.ok(sql.length > 20, m + ' rollback is empty');
    for (const line of sql.split('\n')) if (/\bDROP\b/i.test(line)) assert.match(line, /IF EXISTS/i, m + ': ' + line.trim());
    assert.ok(!/DROP EXTENSION/i.test(sql), m + ' must not drop an extension');
    assert.ok(!/\bDROP TABLE(?! IF EXISTS (?:booking_pay_refs|scheduled_guest_messages|beds24_sync_log|turnover_pin_attempts|turnover_checks|portal_users|whatsapp_inbox|crm_booking_terms|crm_followup_drafts|crm_lead_events|crm_leads|calendar_blocks))/i.test(sql), m + ' drops an unexpected table');
    assert.ok(!/\bDELETE\b|\bTRUNCATE\b/i.test(sql), m + ' must not delete rows');
  }
});
test('the runbook repeats every rollback exactly, in reverse apply order, under "Rollback SQL"', () => {
  assert.ok(runbook.length > 1000, 'the runbook exists');
  let from = runbook.indexOf('Rollback SQL');
  assert.ok(from >= 0, 'runbook has a Rollback SQL section');
  for (const m of APPLY_ORDER.slice().reverse()) {
    const sql = body(rollbackSql(m)), at = runbook.indexOf(sql, from);
    assert.ok(at >= 0, 'runbook is missing (or has out of order) the rollback for ' + m);
    from = at + sql.length;
  }
});
test('the runbook lists the apply order, marks every production step "J approval required", and covers N1 and N10', () => {
  let from = runbook.indexOf('Apply order');
  assert.ok(from >= 0, 'runbook has an Apply order section');
  for (const m of APPLY_ORDER) { const at = runbook.indexOf(m + '.sql', from); assert.ok(at >= 0, 'apply order mentions ' + m); from = at; }
  assert.ok((runbook.match(/J approval required/g) || []).length >= 6);
  assert.match(runbook, /outside (checkout )?peak/i);
  assert.match(runbook, /ACCESS EXCLUSIVE/);
  assert.match(runbook, /503/);
});
