// Audit entries hold ONLY: actor, action, entity_type, entity_id, reason_code and numeric/boolean metadata.
// Request bodies, names, phone numbers, emails, tokens, free text and SQL errors are never written.
'use strict';

const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const SAFE_NAME = /^[a-z][a-z0-9_.]{0,63}$/;
const META_KEYS = new Set(['nights', 'below_floor', 'reason_length', 'commission_rate_bps', 'files', 'count', 'from_stage_position', 'to_stage_position', 'repeat_guest', 'min_stay_override', 'custom_price', 'availability_override']);
const REASON_CODES = new Set(['floor_override', 'min_stay_override', 'floor_and_min_stay_override', 'availability_override', 'stage_move', 'reopen', 'release', 'create', 'update']);

// Whatever goes in, only allowlisted shapes come out.
function sanitise(e) {
  const meta = {};
  for (const [k, v] of Object.entries(e.metadata || {})) {
    if (!META_KEYS.has(k)) continue;
    if (typeof v === 'boolean') meta[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) meta[k] = Math.round(v);
  }
  return {
    actor: e.actor === 'owner' ? 'owner' : 'system',
    action: SAFE_NAME.test(e.action || '') ? e.action : 'unknown',
    entityType: SAFE_NAME.test(e.entityType || '') ? e.entityType : null,
    entityId: e.entityId != null && SAFE_ID.test(String(e.entityId)) ? String(e.entityId) : null,
    reasonCode: REASON_CODES.has(e.reasonCode) ? e.reasonCode : null,
    metadata: meta,
  };
}

async function write(q, entry) {
  const a = sanitise(entry);
  await q(`INSERT INTO crm.audit_log (actor, action, entity_type, entity_id, reason_code, metadata) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [a.actor, a.action, a.entityType, a.entityId, a.reasonCode, JSON.stringify(a.metadata)]);
}

// For use inside a single statement or transaction: returns { text, params } for an INSERT that takes its entity id from a CTE column.
// `idExpr` is a SQL expression such as "ins.id::text" evaluated in the same statement.
function cteInsert(entry, startIndex, fromCte, idExpr) {
  const a = sanitise({ ...entry, entityId: null }), n = startIndex;
  return { text: `INSERT INTO crm.audit_log (actor, action, entity_type, entity_id, reason_code, metadata) SELECT $${n}::text, $${n + 1}::text, $${n + 2}::text, ${idExpr}, $${n + 3}::text, $${n + 4}::jsonb FROM ${fromCte}`,
    params: [a.actor, a.action, a.entityType, a.reasonCode, JSON.stringify(a.metadata)] };
}

module.exports = { write, sanitise, cteInsert };
