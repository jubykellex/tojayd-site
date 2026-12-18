#!/usr/bin/env node
// Applies api/_lib/migrations/*.sql to the Neon crm-dev branch ONLY.
//   CRM_TARGET_BRANCH=crm-dev CRM_DATABASE_URL=... node scripts/migrate-crm-dev.mjs [--dry-run]
// Refuses anything that is not branch crm-dev on endpoint ep-summer-boat-bj0cc66v (fail closed). Never prints the connection string.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { assertCrmDevTarget } = require('../api/_lib/portal/target-guard.js');
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'api', '_lib', 'migrations');

// Statements are separated by a semicolon at the end of a line; the migration files avoid $$ bodies.
export const splitSql = text => text.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);

async function main() {
  const dry = process.argv.includes('--dry-run');
  const url = process.env.CRM_DATABASE_URL || process.env.DATABASE_URL;
  const target = assertCrmDevTarget(process.env, url);   // throws unless crm-dev
  const files = readdirSync(dir).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
  const stmts = files.flatMap(f => splitSql(readFileSync(join(dir, f), 'utf8')));
  console.log(`Target OK: branch ${target.branch}, endpoint ${target.endpoint}. ${files.length} file(s), ${stmts.length} statement(s).`);
  if (dry) { console.log('Dry run: nothing executed.'); return; }
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(url);
  await sql.transaction(stmts.map(s => sql.query(s)));
  console.log('Migration applied to crm-dev.');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
